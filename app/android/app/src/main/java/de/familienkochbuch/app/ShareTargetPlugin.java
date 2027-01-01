package de.familienkochbuch.app;

import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Natives Capacitor-Plugin für Android „Teilen → Familienkochbuch“ (ACTION_SEND / ACTION_VIEW)
 * sowie benutzergesteuerten, abgesicherten Einzelabruf von Rezept-URLs direkt vom Smartphone.
 */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {

    private static final int CONNECT_TIMEOUT_MS = 8_000;
    private static final int READ_TIMEOUT_MS = 12_000;
    private static final int MAX_REDIRECTS = 5;
    private static final int MAX_RECIPE_HTML_BYTES = 2 * 1024 * 1024;
    private static final int MAX_RECIPE_IMAGE_BYTES = 5 * 1024 * 1024;
    private static final String USER_AGENT = "Familienkochbuch/1.3 (Lokaler Rezeptimport)";

    private static final Pattern HTTP_URL_PATTERN = Pattern.compile(
        "https?://[^\\s<>\"'\\]\\)]+",
        Pattern.CASE_INSENSITIVE
    );

    private static final Object PENDING_LOCK = new Object();
    private static JSObject pendingSharePayload = null;
    private static ShareTargetPlugin activeInstance = null;

    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, HttpURLConnection> activeConnections =
        new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Boolean> cancelledRequests =
        new ConcurrentHashMap<>();

    @Override
    public void load() {
        super.load();
        synchronized (PENDING_LOCK) {
            activeInstance = this;
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        synchronized (PENDING_LOCK) {
            if (activeInstance == this) {
                activeInstance = null;
            }
        }
        for (HttpURLConnection conn : activeConnections.values()) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
                // Verbindung bereits beendet
            }
        }
        activeConnections.clear();
        cancelledRequests.clear();
        ioExecutor.shutdownNow();
    }

    /**
     * Wird von MainActivity in onCreate (Kaltstart) und onNewIntent (Warmstart) aufgerufen.
     */
    public static void captureIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (action == null) return;

        // Bereits verarbeiteten Intent nicht erneut auslösen (z. B. bei Display-Rotation)
        if (intent.getBooleanExtra("de.familienkochbuch.SHARE_CONSUMED", false)) {
            return;
        }

        String rawText = null;
        String source = null;

        if (Intent.ACTION_SEND.equals(action)) {
            String mimeType = intent.getType();
            if (mimeType == null || mimeType.startsWith("text/")) {
                CharSequence shared = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if (shared == null) {
                    shared = intent.getStringExtra(Intent.EXTRA_TEXT);
                }
                if (shared != null) {
                    rawText = shared.toString().trim();
                    source = "action_send";
                }
            }
        } else if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null) {
                String scheme = data.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                    rawText = data.toString().trim();
                    source = "action_view";
                }
            }
        }

        if (rawText == null || rawText.isEmpty()) {
            return;
        }

        intent.putExtra("de.familienkochbuch.SHARE_CONSUMED", true);

        String extractedUrl = extractFirstHttpUrl(rawText);
        JSObject payload = new JSObject();
        payload.put("id", UUID.randomUUID().toString());
        payload.put("text", rawText);
        payload.put("url", extractedUrl != null ? extractedUrl : "");
        payload.put("source", source);
        payload.put("receivedAt", System.currentTimeMillis());

        ShareTargetPlugin instanceToNotify;
        synchronized (PENDING_LOCK) {
            pendingSharePayload = payload;
            instanceToNotify = activeInstance;
        }

        if (instanceToNotify != null) {
            instanceToNotify.notifyListeners("sharedIntentReceived", payload, true);
        }
    }

    @PluginMethod
    public void getPendingShare(PluginCall call) {
        JSObject result = new JSObject();
        synchronized (PENDING_LOCK) {
            if (pendingSharePayload != null) {
                result.put("share", pendingSharePayload);
            } else {
                result.put("share", JSObject.NULL);
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void consumePendingShare(PluginCall call) {
        JSObject result = new JSObject();
        synchronized (PENDING_LOCK) {
            if (pendingSharePayload != null) {
                result.put("share", pendingSharePayload);
                pendingSharePayload = null;
            } else {
                result.put("share", JSObject.NULL);
            }
        }
        call.resolve(result);
    }

    @PluginMethod
    public void clearPendingShare(PluginCall call) {
        synchronized (PENDING_LOCK) {
            pendingSharePayload = null;
        }
        call.resolve();
    }

    @PluginMethod
    public void cancelFetch(PluginCall call) {
        String requestId = call.getString("requestId");
        if (requestId != null && !requestId.trim().isEmpty()) {
            String key = requestId.trim();
            cancelledRequests.put(key, Boolean.TRUE);
            HttpURLConnection conn = activeConnections.remove(key);
            if (conn != null) {
                ioExecutor.execute(() -> {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                        // Verbindung bereits beendet
                    }
                });
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void fetchRecipeUrl(PluginCall call) {
        String rawUrl = call.getString("url");
        String requestId = call.getString("requestId");
        if (requestId == null || requestId.trim().isEmpty()) {
            requestId = UUID.randomUUID().toString();
        }
        final String reqKey = requestId.trim();

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Es wurde keine Rezept-URL übergeben.", "INVALID_URL");
            return;
        }

        final String startUrl = rawUrl.trim();
        ioExecutor.execute(() -> {
            try {
                FetchResult res = fetchWithValidation(
                    startUrl,
                    reqKey,
                    MAX_RECIPE_HTML_BYTES,
                    "text/html,application/xhtml+xml,application/ld+json,application/json,text/plain;q=0.8",
                    false
                );

                Charset charset = extractCharset(res.contentType);
                String bodyText = new String(res.bytes, charset);

                JSObject out = new JSObject();
                out.put("ok", res.status >= 200 && res.status < 300);
                out.put("finalUrl", res.finalUrl);
                out.put("httpStatus", res.status);
                out.put("contentType", res.contentType);
                out.put("body", bodyText);
                call.resolve(out);
            } catch (CancelledException e) {
                call.reject("Der Download wurde abgebrochen.", "CANCELLED");
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "BLOCKED_URL");
            } catch (IllegalArgumentException e) {
                call.reject(e.getMessage(), "INVALID_URL");
            } catch (IllegalStateException e) {
                call.reject(e.getMessage(), "RESPONSE_TOO_LARGE");
            } catch (java.net.SocketTimeoutException e) {
                call.reject("Zeitüberschreitung beim Laden der Rezeptseite.", "TIMEOUT");
            } catch (Exception e) {
                String msg = e.getMessage();
                call.reject(
                    msg != null && !msg.isEmpty()
                        ? "Die Rezeptseite konnte nicht geladen werden: " + msg
                        : "Die Rezeptseite konnte nicht geladen werden.",
                    "FETCH_ERROR"
                );
            } finally {
                activeConnections.remove(reqKey);
                cancelledRequests.remove(reqKey);
            }
        });
    }

    @PluginMethod
    public void fetchRecipeImageToCache(PluginCall call) {
        String rawUrl = call.getString("imageUrl");
        String requestId = call.getString("requestId");
        if (requestId == null || requestId.trim().isEmpty()) {
            requestId = UUID.randomUUID().toString();
        }
        final String reqKey = requestId.trim();

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Bild-URL fehlt.", "INVALID_URL");
            return;
        }

        final String startUrl = rawUrl.trim();
        ioExecutor.execute(() -> {
            try {
                FetchResult res = fetchWithValidation(
                    startUrl,
                    reqKey,
                    MAX_RECIPE_IMAGE_BYTES,
                    "image/jpeg,image/png,image/webp",
                    true
                );

                if (res.status < 200 || res.status >= 300) {
                    call.reject("Rezeptbild konnte nicht geladen werden (HTTP " + res.status + ").", "IMAGE_HTTP_ERROR");
                    return;
                }

                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(res.bytes, 0, res.bytes.length, bounds);
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outMimeType == null) {
                    call.reject("Die geladene Datei ist kein gültiges Bild.", "INVALID_IMAGE");
                    return;
                }

                String ext = "jpg";
                if ("image/png".equalsIgnoreCase(bounds.outMimeType)) {
                    ext = "png";
                } else if ("image/webp".equalsIgnoreCase(bounds.outMimeType)) {
                    ext = "webp";
                }

                File cacheDir = new File(getContext().getCacheDir(), "recipe_import_cache");
                if (!cacheDir.exists() && !cacheDir.mkdirs()) {
                    throw new IllegalStateException("Temporärer Bildspeicher konnte nicht angelegt werden.");
                }
                File cacheFile = new File(cacheDir, "recipe_" + UUID.randomUUID() + "." + ext);
                try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                    fos.write(res.bytes);
                }

                JSObject out = new JSObject();
                out.put("fileUri", Uri.fromFile(cacheFile).toString());
                out.put("mimeType", bounds.outMimeType);
                out.put("finalUrl", res.finalUrl);
                call.resolve(out);
            } catch (CancelledException e) {
                call.reject("Der Bild-Download wurde abgebrochen.", "CANCELLED");
            } catch (SecurityException e) {
                call.reject(e.getMessage(), "BLOCKED_URL");
            } catch (Exception e) {
                String msg = e.getMessage();
                call.reject(
                    msg != null && !msg.isEmpty()
                        ? "Rezeptbild konnte nicht geladen werden: " + msg
                        : "Rezeptbild konnte nicht geladen werden.",
                    "IMAGE_FETCH_ERROR"
                );
            } finally {
                activeConnections.remove(reqKey);
                cancelledRequests.remove(reqKey);
            }
        });
    }

    @PluginMethod
    public void deleteTempCacheFile(PluginCall call) {
        String fileUri = call.getString("fileUri");
        if (fileUri != null && !fileUri.trim().isEmpty()) {
            try {
                Uri parsed = Uri.parse(fileUri.trim());
                if ("file".equalsIgnoreCase(parsed.getScheme()) && parsed.getPath() != null) {
                    File target = new File(parsed.getPath()).getCanonicalFile();
                    File baseDir = new File(getContext().getCacheDir(), "recipe_import_cache").getCanonicalFile();
                    String basePrefix = baseDir.getPath() + File.separator;
                    if (target.getPath().startsWith(basePrefix) && target.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        target.delete();
                    }
                }
            } catch (Exception ignored) {
                // Aufräumfehler blockieren den Hauptablauf nicht
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        String title = call.getString("title", "Rezept teilen");
        String text = call.getString("text");
        if (text == null || text.trim().isEmpty()) {
            call.reject("Kein Text zum Teilen übergeben.", "INVALID_INPUT");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType("text/plain");
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : "Rezept");
                sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                Intent chooser = Intent.createChooser(sendIntent, title != null ? title : "Rezept teilen");
                getActivity().startActivity(chooser);
                call.resolve();
            } catch (Exception e) {
                call.reject("Android-Teilen-Menü konnte nicht geöffnet werden.", "SHARE_ERROR");
            }
        });
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String title = call.getString("title", "Datei teilen");
        String text = call.getString("text", "");
        String rawFilename = call.getString("filename");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String base64Data = call.getString("base64Data");

        if (rawFilename == null || rawFilename.trim().isEmpty() || base64Data == null || base64Data.isEmpty()) {
            call.reject("Dateiname oder Dateiinhalt fehlt.", "INVALID_INPUT");
            return;
        }

        final String safeName = sanitizeShareFilename(rawFilename);
        final String safeMime = (mimeType != null && !mimeType.trim().isEmpty())
            ? mimeType.trim()
            : "application/octet-stream";

        ioExecutor.execute(() -> {
            try {
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (bytes.length == 0 || bytes.length > 25 * 1024 * 1024) {
                    call.reject("Ungültige Dateigröße zum Teilen.", "INVALID_SIZE");
                    return;
                }

                File shareDir = new File(getContext().getCacheDir(), "share_out").getCanonicalFile();
                if (!shareDir.exists() && !shareDir.mkdirs()) {
                    throw new IllegalStateException("Temporärer Freigabeordner konnte nicht erstellt werden.");
                }
                cleanupOldShareFiles(shareDir);

                File target = new File(shareDir, safeName).getCanonicalFile();
                if (!target.getPath().startsWith(shareDir.getPath() + File.separator)) {
                    throw new SecurityException("Ungültiger Dateiname für die Freigabe.");
                }

                try (FileOutputStream fos = new FileOutputStream(target)) {
                    fos.write(bytes);
                }

                String authority = getContext().getPackageName() + ".fileprovider";
                Uri contentUri = FileProvider.getUriForFile(getContext(), authority, target);

                getActivity().runOnUiThread(() -> {
                    try {
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType(safeMime);
                        sendIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, title != null ? title : safeName);
                        if (text != null && !text.trim().isEmpty()) {
                            sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                        }
                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(sendIntent, title != null ? title : "Teilen");
                        getActivity().startActivity(chooser);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("Android-Teilen-Menü konnte nicht geöffnet werden.", "SHARE_ERROR");
                    }
                });
            } catch (Exception e) {
                call.reject(
                    e.getMessage() != null && !e.getMessage().isEmpty()
                        ? e.getMessage()
                        : "Datei konnte nicht zum Teilen vorbereitet werden.",
                    "SHARE_FILE_ERROR"
                );
            }
        });
    }

    private static String sanitizeShareFilename(String raw) {
        String base = raw.trim().replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) base = base.substring(slash + 1);
        base = base.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (base.isEmpty() || ".".equals(base) || "..".equals(base)) {
            return "familienkochbuch.pdf";
        }
        return base.length() > 120 ? base.substring(base.length() - 120) : base;
    }

    private static void cleanupOldShareFiles(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        long cutoff = System.currentTimeMillis() - 3_600_000L;
        for (File f : files) {
            if (f.isFile() && f.lastModified() < cutoff) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
    }

    private FetchResult fetchWithValidation(
        String initialUrl,
        String requestId,
        int maxBytes,
        String acceptHeader,
        boolean expectImage
    ) throws Exception {
        String currentUrl = initialUrl;

        for (int redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount++) {
            if (Boolean.TRUE.equals(cancelledRequests.get(requestId))) {
                throw new CancelledException();
            }

            URL validated = validateAndCheckPublicUrl(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) validated.openConnection();
            activeConnections.put(requestId, conn);

            try {
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
                conn.setReadTimeout(READ_TIMEOUT_MS);
                conn.setInstanceFollowRedirects(false);
                conn.setUseCaches(false);
                conn.setDoInput(true);
                conn.setRequestProperty("Accept", acceptHeader);
                conn.setRequestProperty("Accept-Language", "de-DE,de;q=0.9,en;q=0.5");
                conn.setRequestProperty("User-Agent", USER_AGENT);
                // Keine Cookies oder Zugangsdaten senden
                conn.setRequestProperty("Cookie", "");

                int status = conn.getResponseCode();
                if (Boolean.TRUE.equals(cancelledRequests.get(requestId))) {
                    throw new CancelledException();
                }

                if (status == HttpURLConnection.HTTP_MOVED_PERM
                    || status == HttpURLConnection.HTTP_MOVED_TEMP
                    || status == HttpURLConnection.HTTP_SEE_OTHER
                    || status == 307
                    || status == 308) {
                    if (redirectCount >= MAX_REDIRECTS) {
                        throw new SecurityException("Zu viele Weiterleitungen (max. " + MAX_REDIRECTS + ").");
                    }
                    String location = conn.getHeaderField("Location");
                    if (location == null || location.trim().isEmpty()) {
                        throw new SecurityException("Weiterleitung ohne gültige Ziel-URL wurde blockiert.");
                    }
                    URI baseUri = validated.toURI();
                    currentUrl = baseUri.resolve(location.trim()).toString();
                    continue;
                }

                String contentType = conn.getContentType();
                String normalizedType = contentType == null ? "" : contentType.toLowerCase(Locale.ROOT);
                if (!expectImage && status >= 200 && status < 300 && !normalizedType.isEmpty()) {
                    boolean allowedText = normalizedType.contains("text/html")
                        || normalizedType.contains("application/xhtml+xml")
                        || normalizedType.contains("application/ld+json")
                        || normalizedType.contains("application/json")
                        || normalizedType.contains("text/plain");
                    if (!allowedText) {
                        throw new SecurityException("Nicht unterstützter Inhaltstyp: " + contentType);
                    }
                }
                if (expectImage && status >= 200 && status < 300 && !normalizedType.isEmpty()) {
                    boolean allowedImage = normalizedType.startsWith("image/jpeg")
                        || normalizedType.startsWith("image/png")
                        || normalizedType.startsWith("image/webp");
                    if (!allowedImage) {
                        throw new SecurityException("Nicht unterstütztes Bildformat: " + contentType);
                    }
                }

                long contentLength = conn.getContentLengthLong();
                if (contentLength > maxBytes) {
                    throw new IllegalStateException("Antwort überschreitet zulässige Größe.");
                }

                InputStream stream = status >= 200 && status < 400
                    ? conn.getInputStream()
                    : conn.getErrorStream();

                byte[] bytes = stream == null
                    ? new byte[0]
                    : readBounded(stream, maxBytes, requestId);

                return new FetchResult(status, validated.toString(), contentType != null ? contentType : "", bytes);
            } finally {
                conn.disconnect();
                activeConnections.remove(requestId, conn);
            }
        }

        throw new SecurityException("Zu viele Weiterleitungen.");
    }

    private byte[] readBounded(InputStream input, int maxBytes, String requestId) throws Exception {
        try (InputStream in = input; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                if (Boolean.TRUE.equals(cancelledRequests.get(requestId))) {
                    throw new CancelledException();
                }
                total += read;
                if (total > maxBytes) {
                    throw new IllegalStateException("Antwort überschreitet zulässige Größe.");
                }
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        }
    }

    private static URL validateAndCheckPublicUrl(String rawUrl) throws Exception {
        URI uri;
        try {
            uri = new URI(rawUrl.trim());
        } catch (Exception e) {
            throw new IllegalArgumentException("Die URL ist ungültig.");
        }

        String scheme = uri.getScheme();
        if (scheme == null || (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))) {
            throw new SecurityException("Nur HTTP- und HTTPS-URLs sind erlaubt.");
        }

        if (uri.getRawUserInfo() != null && !uri.getRawUserInfo().isEmpty()) {
            throw new SecurityException("URLs mit eingebetteten Zugangsdaten sind nicht erlaubt.");
        }

        String host = uri.getHost();
        if (host == null || host.trim().isEmpty()) {
            throw new IllegalArgumentException("Die URL enthält keinen gültigen Hostnamen.");
        }

        String lowerHost = host.toLowerCase(Locale.ROOT);
        if (lowerHost.startsWith("[") && lowerHost.endsWith("]")) {
            lowerHost = lowerHost.substring(1, lowerHost.length() - 1);
        }

        if ("localhost".equals(lowerHost)
            || lowerHost.endsWith(".localhost")
            || lowerHost.endsWith(".local")
            || lowerHost.endsWith(".internal")) {
            throw new SecurityException("Lokale und interne Adressen werden aus Sicherheitsgründen blockiert.");
        }

        InetAddress[] addresses = InetAddress.getAllByName(host);
        if (addresses.length == 0) {
            throw new IllegalArgumentException("Hostname konnte nicht aufgelöst werden.");
        }

        for (InetAddress addr : addresses) {
            if (isBlockedAddress(addr)) {
                throw new SecurityException("Lokale oder private IP-Adressen werden aus Sicherheitsgründen blockiert.");
            }
        }

        return uri.toURL();
    }

    private static boolean isBlockedAddress(InetAddress addr) {
        if (addr.isAnyLocalAddress()
            || addr.isLoopbackAddress()
            || addr.isLinkLocalAddress()
            || addr.isSiteLocalAddress()
            || addr.isMulticastAddress()) {
            return true;
        }

        byte[] raw = addr.getAddress();
        if (addr instanceof Inet4Address && raw.length == 4) {
            int b0 = raw[0] & 0xFF;
            int b1 = raw[1] & 0xFF;
            // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10 (CGNAT), 127.0.0.0/8
            if (b0 == 0 || b0 == 10 || b0 == 127) return true;
            if (b0 == 100 && b1 >= 64 && b1 <= 127) return true;
            // 169.254.0.0/16 (Link-local / Metadata)
            if (b0 == 169 && b1 == 254) return true;
            // 172.16.0.0/12
            if (b0 == 172 && b1 >= 16 && b1 <= 31) return true;
            // 192.168.0.0/16
            if (b0 == 192 && b1 == 168) return true;
            // 224.0.0.0/4 Multicast & 240.0.0.0/4 Reserved
            if (b0 >= 224) return true;
            return false;
        }

        if (addr instanceof Inet6Address && raw.length == 16) {
            int b0 = raw[0] & 0xFF;
            int b1 = raw[1] & 0xFF;
            // Unique Local fc00::/7
            if ((b0 & 0xFE) == 0xFC) return true;
            // Link-local fe80::/10
            if (b0 == 0xFE && (b1 & 0xC0) == 0x80) return true;
            // IPv4-mapped IPv6 ::ffff:a.b.c.d
            boolean isV4Mapped = true;
            for (int i = 0; i < 10; i++) {
                if (raw[i] != 0) {
                    isV4Mapped = false;
                    break;
                }
            }
            if (isV4Mapped && (raw[10] & 0xFF) == 0xFF && (raw[11] & 0xFF) == 0xFF) {
                try {
                    InetAddress v4 = InetAddress.getByAddress(
                        new byte[] { raw[12], raw[13], raw[14], raw[15] }
                    );
                    return isBlockedAddress(v4);
                } catch (Exception e) {
                    return true;
                }
            }
        }

        return false;
    }

    private static Charset extractCharset(String contentType) {
        if (contentType != null) {
            String lower = contentType.toLowerCase(Locale.ROOT);
            int idx = lower.indexOf("charset=");
            if (idx >= 0) {
                String cs = contentType.substring(idx + 8).trim();
                int semi = cs.indexOf(';');
                if (semi >= 0) cs = cs.substring(0, semi).trim();
                cs = cs.replace("\"", "").replace("'", "");
                try {
                    if (Charset.isSupported(cs)) {
                        return Charset.forName(cs);
                    }
                } catch (Exception ignored) {
                    // Fallback UTF-8
                }
            }
        }
        return StandardCharsets.UTF_8;
    }

    private static String extractFirstHttpUrl(String text) {
        Matcher matcher = HTTP_URL_PATTERN.matcher(text);
        if (!matcher.find()) return null;
        String candidate = matcher.group();
        while (candidate.endsWith(".")
            || candidate.endsWith(",")
            || candidate.endsWith(";")
            || candidate.endsWith(":")
            || candidate.endsWith(")")
            || candidate.endsWith("]")) {
            candidate = candidate.substring(0, candidate.length() - 1);
        }
        try {
            URI parsed = new URI(candidate);
            String scheme = parsed.getScheme();
            if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
                return parsed.toString();
            }
        } catch (Exception ignored) {
            return null;
        }
        return null;
    }

    private static final class FetchResult {
        final int status;
        final String finalUrl;
        final String contentType;
        final byte[] bytes;

        FetchResult(int status, String finalUrl, String contentType, byte[] bytes) {
            this.status = status;
            this.finalUrl = finalUrl;
            this.contentType = contentType;
            this.bytes = bytes;
        }
    }

    private static final class CancelledException extends Exception {}
}
