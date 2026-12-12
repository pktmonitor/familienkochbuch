package de.familienkochbuch.app;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.EOFException;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.security.PrivateKey;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.KeyManager;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLServerSocket;
import javax.net.ssl.SSLServerSocketFactory;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509ExtendedKeyManager;
import javax.net.ssl.X509TrustManager;

@CapacitorPlugin(
    name = "LanSync",
    permissions = {
        @Permission(
            strings = { Manifest.permission.CAMERA },
            alias = "camera"
        ),
        @Permission(
            strings = { "android.permission.ACCESS_LOCAL_NETWORK" },
            alias = "localNetwork"
        )
    }
)
public class LanSyncPlugin extends Plugin {

    private static final String SERVICE_TYPE = "_famkochbuch._tcp.";
    private static final int MAX_FRAME_BYTES = 32 * 1024 * 1024;
    private static final int DEFAULT_PORT = 41891;
    private static final String[] TLS_12_PFS_SUITES = new String[] {
        "TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384",
        "TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256"
    };

    private static final String ACCESS_LOCAL_NETWORK_PERM = "android.permission.ACCESS_LOCAL_NETWORK";

    private final ExecutorService serverExecutor = Executors.newCachedThreadPool();
    private final ExecutorService clientExecutor = Executors.newCachedThreadPool();
    private final ExecutorService nsdResolveExecutor = Executors.newSingleThreadExecutor();

    private final Set<String> authorizedSpkiPins = ConcurrentHashMap.newKeySet();
    private final Map<String, CompletableFuture<String>> pendingResponses = new ConcurrentHashMap<>();

    private volatile LanIdentityKeyStore.IdentityMaterial identity;
    private volatile String activePairingSessionId;
    private volatile long activePairingExpiresAtMs = 0L;

    private volatile SSLServerSocket serverSocket;
    private volatile Thread acceptThread;
    private volatile int listeningPort = DEFAULT_PORT;

    private NsdManager nsdManager;
    private NsdManager.RegistrationListener registrationListener;
    private NsdManager.DiscoveryListener discoveryListener;
    private WifiManager.MulticastLock multicastLock;
    private volatile boolean discovering = false;
    private volatile String expectedGroupHash = "";

    @PluginMethod
    public void getWifiStatus(PluginCall call) {
        call.resolve(buildWifiStatus());
    }

    @PluginMethod
    public void requestSyncPermissions(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback");
            return;
        }
        if (Build.VERSION.SDK_INT >= 36 && !hasPermissionString(ACCESS_LOCAL_NETWORK_PERM)) {
            requestPermissionForAlias("localNetwork", call, "localNetPermissionCallback");
            return;
        }
        call.resolve(buildWifiStatus());
    }

    @PermissionCallback
    private void cameraPermissionCallback(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 36 && !hasPermissionString(ACCESS_LOCAL_NETWORK_PERM)) {
            requestPermissionForAlias("localNetwork", call, "localNetPermissionCallback");
            return;
        }
        call.resolve(buildWifiStatus());
    }

    @PermissionCallback
    private void localNetPermissionCallback(PluginCall call) {
        call.resolve(buildWifiStatus());
    }

    @PluginMethod
    public void ensureDeviceIdentity(PluginCall call) {
        String deviceId = call.getString("deviceId");
        if (deviceId == null || deviceId.trim().isEmpty()) {
            call.reject("Geräte-ID fehlt.", "INVALID_INPUT");
            return;
        }
        clientExecutor.execute(() -> {
            try {
                LanIdentityKeyStore.IdentityMaterial mat = LanIdentityKeyStore.ensureIdentity(
                    getContext(),
                    deviceId.trim()
                );
                identity = mat;
                JSObject res = new JSObject();
                res.put("spkiSha256", mat.spkiSha256);
                res.put("publicKeyB64", mat.publicKeyB64);
                res.put("certPem", mat.certPem);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Geräteidentität konnte nicht erstellt werden.", "IDENTITY_ERROR");
            }
        });
    }

    @PluginMethod
    public void signCanonical(PluginCall call) {
        String payload = call.getString("payloadUtf8");
        if (payload == null) {
            call.reject("Nutzdaten fehlen.", "INVALID_INPUT");
            return;
        }
        LanIdentityKeyStore.IdentityMaterial mat = identity;
        if (mat == null) {
            call.reject("Geräteidentität nicht initialisiert.", "NO_IDENTITY");
            return;
        }
        clientExecutor.execute(() -> {
            try {
                byte[] sig = LanIdentityKeyStore.signPayload(
                    mat.privateKey,
                    payload.getBytes(StandardCharsets.UTF_8)
                );
                JSObject res = new JSObject();
                res.put("signatureB64", android.util.Base64.encodeToString(sig, android.util.Base64.NO_WRAP));
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Signatur fehlgeschlagen.", "SIGN_ERROR");
            }
        });
    }

    @PluginMethod
    public void setAuthorizedPeers(PluginCall call) {
        JSArray peers = call.getArray("peers", new JSArray());
        authorizedSpkiPins.clear();
        for (int i = 0; i < peers.length(); i++) {
            JSONObject obj = peers.optJSONObject(i);
            if (obj != null) {
                String pin = obj.optString("spkiSha256", "").trim().toLowerCase(Locale.ROOT);
                if (!pin.isEmpty()) {
                    authorizedSpkiPins.add(pin);
                }
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void setPairingSession(PluginCall call) {
        String sessionId = call.getString("sessionId");
        long expiresAtMs = call.getLong("expiresAtMs", 0L);
        if (sessionId == null || sessionId.trim().isEmpty() || expiresAtMs <= System.currentTimeMillis()) {
            call.reject("Ungültige Pairing-Sitzung.", "INVALID_PAIRING");
            return;
        }
        activePairingSessionId = sessionId.trim();
        activePairingExpiresAtMs = expiresAtMs;
        call.resolve();
    }

    @PluginMethod
    public void clearPairingSession(PluginCall call) {
        String sessionId = call.getString("sessionId");
        if (sessionId == null || sessionId.equals(activePairingSessionId)) {
            activePairingSessionId = null;
            activePairingExpiresAtMs = 0L;
        }
        call.resolve();
    }

    @PluginMethod
    public void wrapSecret(PluginCall call) {
        String alias = call.getString("alias");
        String plainB64 = call.getString("plainB64");
        if (alias == null || plainB64 == null) {
            call.reject("Parameter fehlen.", "INVALID_INPUT");
            return;
        }
        try {
            String wrapped = LanIdentityKeyStore.wrapSecret(alias, plainB64);
            JSObject res = new JSObject();
            res.put("wrappedB64", wrapped);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Schlüssel konnte nicht gesichert werden.", "WRAP_FAILED");
        }
    }

    @PluginMethod
    public void unwrapSecret(PluginCall call) {
        String alias = call.getString("alias");
        String wrappedB64 = call.getString("wrappedB64");
        if (alias == null || wrappedB64 == null) {
            call.reject("Parameter fehlen.", "INVALID_INPUT");
            return;
        }
        try {
            String plain = LanIdentityKeyStore.unwrapSecret(alias, wrappedB64);
            JSObject res = new JSObject();
            res.put("plainB64", plain);
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Schlüssel konnte nicht entschlüsselt werden.", "UNWRAP_FAILED");
        }
    }

    @PluginMethod
    public void startServer(PluginCall call) {
        String deviceId = call.getString("deviceId", "");
        String deviceName = call.getString("deviceName", "Familienkochbuch");
        String groupHash = call.getString("groupHash", "");
        int epoch = call.getInt("epoch", 1);
        String mode = call.getString("mode", "sync");
        int requestedPort = call.getInt("port", DEFAULT_PORT);

        if (deviceId.trim().isEmpty()) {
            call.reject("Geräte-ID fehlt.", "INVALID_INPUT");
            return;
        }

        serverExecutor.execute(() -> {
            try {
                WifiNetworkInfo wifi = findActiveWifiNetwork();
                if (wifi == null || wifi.localIpv4 == null) {
                    call.reject("Kein aktives lokales WLAN erkannt.", "NO_WIFI");
                    return;
                }

                if (identity == null) {
                    identity = LanIdentityKeyStore.ensureIdentity(getContext(), deviceId.trim());
                }

                stopServerInternal();

                SSLContext sslContext = buildSslContext(false);
                SSLServerSocketFactory factory = sslContext.getServerSocketFactory();
                SSLServerSocket srv = (SSLServerSocket) factory.createServerSocket();
                srv.setReuseAddress(true);
                try {
                    srv.bind(new InetSocketAddress(wifi.localIpv4, requestedPort), 16);
                } catch (Exception bindErr) {
                    srv.bind(new InetSocketAddress(wifi.localIpv4, 0), 16);
                }
                configureServerSocketTls(srv);

                listeningPort = srv.getLocalPort();
                serverSocket = srv;

                acceptThread = new Thread(() -> runAcceptLoop(srv), "LanSyncAccept");
                acceptThread.setDaemon(true);
                acceptThread.start();

                String serviceName = registerNsdService(deviceId, deviceName, groupHash, epoch, mode, listeningPort);

                JSObject res = new JSObject();
                res.put("port", listeningPort);
                res.put("host", wifi.localIpv4.getHostAddress());
                res.put("serviceName", serviceName);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Lokaler Sync-Server konnte nicht gestartet werden.", "SERVER_START_FAILED");
            }
        });
    }

    @PluginMethod
    public void stopServer(PluginCall call) {
        stopServerInternal();
        call.resolve();
    }

    @PluginMethod
    public void startDiscovery(PluginCall call) {
        expectedGroupHash = call.getString("groupHash", "");
        if (Build.VERSION.SDK_INT >= 36 && !hasPermissionString(ACCESS_LOCAL_NETWORK_PERM)) {
            call.reject("Berechtigung für lokales Netzwerk fehlt.", "NO_LOCAL_NET_PERMISSION");
            return;
        }
        WifiNetworkInfo wifi = findActiveWifiNetwork();
        if (wifi == null) {
            call.reject("Keine aktive WLAN-Verbindung vorhanden.", "NO_WIFI");
            return;
        }

        stopDiscoveryInternal();
        acquireMulticastLock();

        NsdManager mgr = getNsdManager();
        if (mgr == null) {
            call.reject("NSD-Dienst nicht verfügbar.", "NO_NSD");
            return;
        }

        discoveryListener = new NsdManager.DiscoveryListener() {
            @Override
            public void onDiscoveryStarted(String regType) {
                discovering = true;
            }

            @Override
            public void onServiceFound(NsdServiceInfo serviceInfo) {
                if (!SERVICE_TYPE.equals(serviceInfo.getServiceType())) {
                    return;
                }
                nsdResolveExecutor.execute(() -> {
                    try {
                        NsdManager m = getNsdManager();
                        if (m == null || !discovering) return;
                        CompletableFuture<Void> gate = new CompletableFuture<>();
                        m.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                            @Override
                            public void onResolveFailed(NsdServiceInfo info, int errorCode) {
                                gate.complete(null);
                            }

                            @Override
                            public void onServiceResolved(NsdServiceInfo resolved) {
                                try {
                                    emitPeerFound(resolved);
                                } finally {
                                    gate.complete(null);
                                }
                            }
                        });
                        gate.get(3, TimeUnit.SECONDS);
                    } catch (Exception ignored) {}
                });
            }

            @Override
            public void onServiceLost(NsdServiceInfo serviceInfo) {
                JSObject payload = new JSObject();
                payload.put("serviceName", serviceInfo.getServiceName());
                notifyListeners("peerLost", payload);
            }

            @Override
            public void onDiscoveryStopped(String serviceType) {
                discovering = false;
            }

            @Override
            public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                discovering = false;
                releaseMulticastLock();
            }

            @Override
            public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                discovering = false;
                releaseMulticastLock();
            }
        };

        try {
            mgr.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener);
            call.resolve();
        } catch (Exception e) {
            stopDiscoveryInternal();
            call.reject("Gerätesuche im WLAN fehlgeschlagen.", "DISCOVERY_FAILED");
        }
    }

    @PluginMethod
    public void stopDiscovery(PluginCall call) {
        stopDiscoveryInternal();
        call.resolve();
    }

    @PluginMethod
    public void connectAndExchange(PluginCall call) {
        String host = call.getString("host", "");
        int port = call.getInt("port", DEFAULT_PORT);
        String expectedSpki = call.getString("expectedSpkiSha256", "");
        boolean pairingMode = Boolean.TRUE.equals(call.getBoolean("pairingMode", false));
        int timeoutMs = call.getInt("timeoutMs", 8000);
        String frameJson = call.getString("frameJson");

        if (host.trim().isEmpty() || frameJson == null || identity == null) {
            call.reject("Verbindungsparameter unvollständig.", "INVALID_INPUT");
            return;
        }

        clientExecutor.execute(() -> {
            SSLSocket sslSocket = null;
            try {
                WifiNetworkInfo wifi = findActiveWifiNetwork();
                if (wifi == null) {
                    call.reject("Verbindung nur im lokalen WLAN erlaubt.", "NO_WIFI");
                    return;
                }

                InetAddress targetAddr = InetAddress.getByName(host.trim());
                if (!isPrivateLocalAddress(targetAddr)) {
                    call.reject("Externe oder öffentliche Zieladressen sind blockiert.", "FORBIDDEN_NON_LOCAL_IP");
                    return;
                }

                Socket rawSocket = new Socket();
                wifi.network.bindSocket(rawSocket);
                rawSocket.connect(new InetSocketAddress(targetAddr, port), timeoutMs);
                rawSocket.setSoTimeout(Math.max(timeoutMs, 15_000));

                SSLContext ctx = buildSslContext(pairingMode);
                SSLSocketFactory sf = ctx.getSocketFactory();
                sslSocket = (SSLSocket) sf.createSocket(rawSocket, targetAddr.getHostAddress(), port, true);
                configureClientSocketTls(sslSocket);
                sslSocket.startHandshake();

                java.security.cert.Certificate[] peerCerts = sslSocket.getSession().getPeerCertificates();
                if (peerCerts.length == 0) {
                    throw new SecurityException("Peer-Zertifikat fehlt.");
                }
                String actualSpki = LanIdentityKeyStore.sha256Hex(peerCerts[0].getPublicKey().getEncoded());

                if (!expectedSpki.trim().isEmpty()) {
                    if (!actualSpki.equalsIgnoreCase(expectedSpki.trim())) {
                        throw new SecurityException("Zertifikats-Pinning stimmt nicht überein.");
                    }
                } else if (!pairingMode && !authorizedSpkiPins.contains(actualSpki.toLowerCase(Locale.ROOT))) {
                    throw new SecurityException("Unbekanntes oder widerrufenes Familiengerät.");
                }

                DataOutputStream out = new DataOutputStream(sslSocket.getOutputStream());
                DataInputStream in = new DataInputStream(sslSocket.getInputStream());

                byte[] reqBytes = frameJson.getBytes(StandardCharsets.UTF_8);
                if (reqBytes.length > MAX_FRAME_BYTES) {
                    throw new IllegalArgumentException("Anfrage überschreitet Größenlimit.");
                }
                out.writeInt(reqBytes.length);
                out.write(reqBytes);
                out.flush();

                int respLen = in.readInt();
                if (respLen <= 0 || respLen > MAX_FRAME_BYTES) {
                    throw new IllegalStateException("Ungültige Antwortlänge.");
                }
                byte[] respBytes = new byte[respLen];
                in.readFully(respBytes);

                JSObject res = new JSObject();
                res.put("frameJson", new String(respBytes, StandardCharsets.UTF_8));
                res.put("peerSpkiSha256", actualSpki);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("WLAN-Verbindung fehlgeschlagen: " + e.getMessage(), "CONNECT_FAILED");
            } finally {
                if (sslSocket != null) {
                    try {
                        sslSocket.close();
                    } catch (Exception ignored) {}
                }
            }
        });
    }

    @PluginMethod
    public void respondToRequest(PluginCall call) {
        String requestId = call.getString("requestId");
        String frameJson = call.getString("frameJson");
        if (requestId == null || frameJson == null) {
            call.reject("Antwortdaten fehlen.", "INVALID_INPUT");
            return;
        }
        CompletableFuture<String> future = pendingResponses.remove(requestId);
        if (future != null) {
            future.complete(frameJson);
        }
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        stopDiscoveryInternal();
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        stopDiscoveryInternal();
        stopServerInternal();
        nsdResolveExecutor.shutdownNow();
        serverExecutor.shutdownNow();
        clientExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private void runAcceptLoop(SSLServerSocket srv) {
        while (!srv.isClosed()) {
            try {
                SSLSocket client = (SSLSocket) srv.accept();
                serverExecutor.execute(() -> handleAcceptedClient(client));
            } catch (Exception e) {
                if (srv.isClosed()) break;
            }
        }
    }

    private void handleAcceptedClient(SSLSocket socket) {
        try {
            socket.setSoTimeout(15_000);
            socket.startHandshake();

            java.security.cert.Certificate[] certs = socket.getSession().getPeerCertificates();
            if (certs.length == 0) {
                return;
            }
            String peerSpki = LanIdentityKeyStore.sha256Hex(certs[0].getPublicKey().getEncoded())
                .toLowerCase(Locale.ROOT);
            boolean isAuthorized = authorizedSpkiPins.contains(peerSpki);
            boolean pairingOpen = activePairingSessionId != null &&
                System.currentTimeMillis() <= activePairingExpiresAtMs;

            if (!isAuthorized && !pairingOpen) {
                return;
            }

            DataInputStream in = new DataInputStream(socket.getInputStream());
            DataOutputStream out = new DataOutputStream(socket.getOutputStream());

            int len = in.readInt();
            if (len <= 0 || len > MAX_FRAME_BYTES) {
                return;
            }
            byte[] buf = new byte[len];
            in.readFully(buf);

            String requestId = UUID.randomUUID().toString();
            CompletableFuture<String> future = new CompletableFuture<>();
            pendingResponses.put(requestId, future);

            JSObject ev = new JSObject();
            ev.put("requestId", requestId);
            ev.put("peerIp", socket.getInetAddress().getHostAddress());
            ev.put("peerSpkiSha256", peerSpki);
            ev.put("isPairingSocket", !isAuthorized);
            ev.put("frameJson", new String(buf, StandardCharsets.UTF_8));
            notifyListeners("incomingRequest", ev);

            String responseJson;
            try {
                responseJson = future.get(15, TimeUnit.SECONDS);
            } finally {
                pendingResponses.remove(requestId);
            }

            byte[] respBytes = responseJson.getBytes(StandardCharsets.UTF_8);
            out.writeInt(respBytes.length);
            out.write(respBytes);
            out.flush();
        } catch (EOFException ignored) {
        } catch (Exception ignored) {
        } finally {
            try {
                socket.close();
            } catch (Exception ignored) {}
        }
    }

    private SSLContext buildSslContext(boolean allowPairingHandshake) throws Exception {
        final LanIdentityKeyStore.IdentityMaterial mat = identity;
        if (mat == null) {
            throw new IllegalStateException("Geräteidentität fehlt.");
        }

        X509ExtendedKeyManager km = new X509ExtendedKeyManager() {
            @Override
            public String[] getClientAliases(String keyType, Principal[] issuers) {
                return new String[] { "fk-local" };
            }

            @Override
            public String chooseClientAlias(String[] keyType, Principal[] issuers, Socket socket) {
                return "fk-local";
            }

            @Override
            public String[] getServerAliases(String keyType, Principal[] issuers) {
                return new String[] { "fk-local" };
            }

            @Override
            public String chooseServerAlias(String keyType, Principal[] issuers, Socket socket) {
                return "fk-local";
            }

            @Override
            public X509Certificate[] getCertificateChain(String alias) {
                return new X509Certificate[] { mat.certificate };
            }

            @Override
            public PrivateKey getPrivateKey(String alias) {
                return mat.privateKey;
            }
        };

        X509TrustManager tm = new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                verifyPeerChain(chain, true);
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
                verifyPeerChain(chain, allowPairingHandshake);
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }

            private void verifyPeerChain(X509Certificate[] chain, boolean checkPairing) throws CertificateException {
                if (chain == null || chain.length == 0) {
                    throw new CertificateException("Peer-Zertifikat fehlt.");
                }
                try {
                    chain[0].checkValidity();
                    String pin = LanIdentityKeyStore.sha256Hex(chain[0].getPublicKey().getEncoded())
                        .toLowerCase(Locale.ROOT);
                    if (authorizedSpkiPins.contains(pin)) {
                        return;
                    }
                    boolean pairingValid = activePairingSessionId != null &&
                        System.currentTimeMillis() <= activePairingExpiresAtMs;
                    if (checkPairing && (pairingValid || allowPairingHandshake)) {
                        // Pairing-Verifizierung prüft den exakten SPKI-Fingerprint und SAS-Code auf Anwendungsebene.
                        return;
                    }
                } catch (CertificateException ce) {
                    throw ce;
                } catch (Exception e) {
                    throw new CertificateException("Zertifikatsprüfung fehlgeschlagen.", e);
                }
                throw new CertificateException("Peer nicht in der Familiengruppe autorisiert.");
            }
        };

        SSLContext ctx = SSLContext.getInstance(
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ? "TLSv1.3" : "TLSv1.2"
        );
        ctx.init(new KeyManager[] { km }, new TrustManager[] { tm }, null);
        return ctx;
    }

    private void configureServerSocketTls(SSLServerSocket srv) {
        srv.setNeedClientAuth(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            srv.setEnabledProtocols(new String[] { "TLSv1.3" });
        } else {
            srv.setEnabledProtocols(new String[] { "TLSv1.2" });
            srv.setEnabledCipherSuites(intersectSuites(srv.getSupportedCipherSuites(), TLS_12_PFS_SUITES));
        }
    }

    private void configureClientSocketTls(SSLSocket sock) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            sock.setEnabledProtocols(new String[] { "TLSv1.3" });
        } else {
            sock.setEnabledProtocols(new String[] { "TLSv1.2" });
            sock.setEnabledCipherSuites(intersectSuites(sock.getSupportedCipherSuites(), TLS_12_PFS_SUITES));
        }
    }

    private static String[] intersectSuites(String[] supported, String[] preferred) {
        List<String> sup = Arrays.asList(supported);
        List<String> out = new ArrayList<>();
        for (String p : preferred) {
            if (sup.contains(p)) out.add(p);
        }
        return out.isEmpty() ? supported : out.toArray(new String[0]);
    }

    private static final class WifiNetworkInfo {
        final Network network;
        final Inet4Address localIpv4;
        final String interfaceName;

        WifiNetworkInfo(Network network, Inet4Address localIpv4, String interfaceName) {
            this.network = network;
            this.localIpv4 = localIpv4;
            this.interfaceName = interfaceName;
        }
    }

    private WifiNetworkInfo findActiveWifiNetwork() {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return null;

        for (Network net : cm.getAllNetworks()) {
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                continue;
            }
            LinkProperties lp = cm.getLinkProperties(net);
            if (lp == null) continue;
            for (LinkAddress la : lp.getLinkAddresses()) {
                InetAddress addr = la.getAddress();
                if (addr instanceof Inet4Address && !addr.isLoopbackAddress() && isPrivateLocalAddress(addr)) {
                    return new WifiNetworkInfo(net, (Inet4Address) addr, lp.getInterfaceName());
                }
            }
        }
        return null;
    }

    private static boolean isPrivateLocalAddress(InetAddress addr) {
        if (addr.isLoopbackAddress()) return false;
        if (addr instanceof Inet4Address) {
            byte[] b = addr.getAddress();
            int b0 = b[0] & 0xFF;
            int b1 = b[1] & 0xFF;
            if (b0 == 10) return true;
            if (b0 == 172 && b1 >= 16 && b1 <= 31) return true;
            if (b0 == 192 && b1 == 168) return true;
            if (b0 == 169 && b1 == 254) return true;
            return false;
        }
        if (addr instanceof Inet6Address) {
            return addr.isLinkLocalAddress() || (addr.getAddress()[0] & 0xFE) == 0xFC;
        }
        return false;
    }

    private String registerNsdService(
        String deviceId,
        String deviceName,
        String groupHash,
        int epoch,
        String mode,
        int port
    ) {
        NsdManager mgr = getNsdManager();
        if (mgr == null) return null;
        unregisterNsdService();

        NsdServiceInfo info = new NsdServiceInfo();
        String shortId = deviceId.length() > 8 ? deviceId.substring(0, 8) : deviceId;
        String serviceName = "fk-" + shortId;
        info.setServiceName(serviceName);
        info.setServiceType(SERVICE_TYPE);
        info.setPort(port);
        info.setAttribute("v", "1");
        info.setAttribute("did", shortId);
        info.setAttribute("name", deviceName.length() > 28 ? deviceName.substring(0, 28) : deviceName);
        info.setAttribute("grp", groupHash);
        info.setAttribute("ep", String.valueOf(epoch));
        info.setAttribute("mode", mode);

        registrationListener = new NsdManager.RegistrationListener() {
            @Override
            public void onServiceRegistered(NsdServiceInfo info) {}

            @Override
            public void onRegistrationFailed(NsdServiceInfo info, int errorCode) {}

            @Override
            public void onServiceUnregistered(NsdServiceInfo info) {}

            @Override
            public void onUnregistrationFailed(NsdServiceInfo info, int errorCode) {}
        };
        mgr.registerService(info, NsdManager.PROTOCOL_DNS_SD, registrationListener);
        return serviceName;
    }

    private void emitPeerFound(NsdServiceInfo resolved) {
        InetAddress host = resolved.getHost();
        if (host == null || !isPrivateLocalAddress(host)) return;

        Map<String, byte[]> attrs = resolved.getAttributes();
        String did = attrString(attrs, "did");
        String grp = attrString(attrs, "grp");
        String mode = attrString(attrs, "mode");
        String name = attrString(attrs, "name");
        int ep = 1;
        try {
            String epStr = attrString(attrs, "ep");
            if (!epStr.isEmpty()) ep = Integer.parseInt(epStr);
        } catch (Exception ignored) {}

        if (!expectedGroupHash.isEmpty() && !"pair".equals(mode) && !expectedGroupHash.equals(grp)) {
            return;
        }

        JSObject ev = new JSObject();
        ev.put("serviceName", resolved.getServiceName());
        ev.put("host", host.getHostAddress());
        ev.put("port", resolved.getPort());
        ev.put("deviceIdPrefix", did);
        ev.put("deviceName", name.isEmpty() ? resolved.getServiceName() : name);
        ev.put("groupHash", grp);
        ev.put("mode", "pair".equals(mode) ? "pair" : "sync");
        ev.put("epoch", ep);
        notifyListeners("peerFound", ev);
    }

    private static String attrString(Map<String, byte[]> attrs, String key) {
        if (attrs == null) return "";
        byte[] val = attrs.get(key);
        return val == null ? "" : new String(val, StandardCharsets.UTF_8);
    }

    private void stopServerInternal() {
        unregisterNsdService();
        SSLServerSocket srv = serverSocket;
        serverSocket = null;
        if (srv != null) {
            try {
                srv.close();
            } catch (Exception ignored) {}
        }
        Thread t = acceptThread;
        acceptThread = null;
        if (t != null) {
            t.interrupt();
        }
    }

    private void unregisterNsdService() {
        NsdManager mgr = getNsdManager();
        NsdManager.RegistrationListener rl = registrationListener;
        registrationListener = null;
        if (mgr != null && rl != null) {
            try {
                mgr.unregisterService(rl);
            } catch (Exception ignored) {}
        }
    }

    private void stopDiscoveryInternal() {
        discovering = false;
        NsdManager mgr = getNsdManager();
        NsdManager.DiscoveryListener dl = discoveryListener;
        discoveryListener = null;
        if (mgr != null && dl != null) {
            try {
                mgr.stopServiceDiscovery(dl);
            } catch (Exception ignored) {}
        }
        releaseMulticastLock();
    }

    private void acquireMulticastLock() {
        try {
            WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                if (multicastLock == null) {
                    multicastLock = wm.createMulticastLock("familienkochbuch-nsd");
                    multicastLock.setReferenceCounted(false);
                }
                if (!multicastLock.isHeld()) {
                    multicastLock.acquire();
                }
            }
        } catch (Exception ignored) {}
    }

    private void releaseMulticastLock() {
        try {
            if (multicastLock != null && multicastLock.isHeld()) {
                multicastLock.release();
            }
        } catch (Exception ignored) {}
    }

    private NsdManager getNsdManager() {
        if (nsdManager == null) {
            nsdManager = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        }
        return nsdManager;
    }

    private boolean hasPermissionString(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private JSObject buildWifiStatus() {
        WifiNetworkInfo wifi = findActiveWifiNetwork();
        boolean localNetOk = Build.VERSION.SDK_INT < 36 || hasPermissionString(ACCESS_LOCAL_NETWORK_PERM);
        boolean cameraOk = getPermissionState("camera") == PermissionState.GRANTED;

        JSObject res = new JSObject();
        res.put("connectedToWifi", wifi != null);
        res.put("localIpv4", wifi != null && wifi.localIpv4 != null ? wifi.localIpv4.getHostAddress() : null);
        res.put("interfaceName", wifi != null ? wifi.interfaceName : null);
        res.put("hasLocalNetworkPermission", localNetOk);
        res.put("hasCameraPermission", cameraOk);
        res.put("sdkInt", Build.VERSION.SDK_INT);
        return res;
    }
}
