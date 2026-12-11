package de.familienkochbuch.app;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.math.BigInteger;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Verwaltet die nicht exportierbare Geräteschlüssel-Identität (EC P-256)
 * sowie das Keystore-Wrapping des Gruppen-Epochenschlüssels.
 */
public final class LanIdentityKeyStore {

    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String IDENTITY_ALIAS = "de.familienkochbuch.app.sync.identity.p256.v1";
    private static final int GCM_IV_LEN = 12;
    private static final int GCM_TAG_BITS = 128;

    private static final byte[] OID_ECDSA_SHA256 = new byte[] {
        0x06, 0x08, 0x2A, (byte) 0x86, 0x48, (byte) 0xCE, 0x3D, 0x04, 0x03, 0x02
    };
    private static final byte[] OID_COMMON_NAME = new byte[] {
        0x06, 0x03, 0x55, 0x04, 0x03
    };
    private static final byte[] OID_BASIC_CONSTRAINTS = new byte[] {
        0x06, 0x03, 0x55, 0x1D, 0x13
    };
    private static final byte[] OID_KEY_USAGE = new byte[] {
        0x06, 0x03, 0x55, 0x1D, 0x0F
    };

    private LanIdentityKeyStore() {}

    public static final class IdentityMaterial {
        public final PrivateKey privateKey;
        public final X509Certificate certificate;
        public final String spkiSha256;
        public final String publicKeyB64;
        public final String certPem;

        public IdentityMaterial(
            PrivateKey privateKey,
            X509Certificate certificate,
            String spkiSha256,
            String publicKeyB64,
            String certPem
        ) {
            this.privateKey = privateKey;
            this.certificate = certificate;
            this.spkiSha256 = spkiSha256;
            this.publicKeyB64 = publicKeyB64;
            this.certPem = certPem;
        }
    }

    public static synchronized IdentityMaterial ensureIdentity(
        Context context,
        String deviceId
    ) throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);

        PrivateKey privateKey;
        PublicKey publicKey;

        Key existing = ks.getKey(IDENTITY_ALIAS, null);
        if (existing instanceof PrivateKey) {
            privateKey = (PrivateKey) existing;
            java.security.cert.Certificate ksCert = ks.getCertificate(IDENTITY_ALIAS);
            if (ksCert == null) {
                throw new IllegalStateException("Öffentlicher Geräteschlüssel fehlt im Keystore.");
            }
            publicKey = ksCert.getPublicKey();
        } else {
            KeyPairGenerator kpg = KeyPairGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_EC,
                ANDROID_KEYSTORE
            );
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                IDENTITY_ALIAS,
                KeyProperties.PURPOSE_SIGN | KeyProperties.PURPOSE_VERIFY
            )
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build();
            kpg.initialize(spec);
            KeyPair kp = kpg.generateKeyPair();
            privateKey = kp.getPrivate();
            publicKey = kp.getPublic();
        }

        File dir = new File(context.getNoBackupFilesDir(), "sync_identity");
        if (!dir.exists() && !dir.mkdirs() && !dir.isDirectory()) {
            throw new IllegalStateException("Identitätsverzeichnis konnte nicht angelegt werden.");
        }
        File certFile = new File(dir, "device_" + sanitizeFileName(deviceId) + ".der");

        X509Certificate cert = null;
        if (certFile.isFile()) {
            try (FileInputStream fis = new FileInputStream(certFile)) {
                byte[] der = readAll(fis, 32 * 1024);
                X509Certificate loaded = (X509Certificate) CertificateFactory
                    .getInstance("X.509")
                    .generateCertificate(new ByteArrayInputStream(der));
                if (Arrays.equals(loaded.getPublicKey().getEncoded(), publicKey.getEncoded())) {
                    cert = loaded;
                }
            } catch (Exception ignored) {
                cert = null;
            }
        }

        if (cert == null) {
            byte[] der = buildSelfSignedCertificateDer(privateKey, publicKey, deviceId);
            cert = (X509Certificate) CertificateFactory
                .getInstance("X.509")
                .generateCertificate(new ByteArrayInputStream(der));
            File tmp = new File(dir, "device_" + sanitizeFileName(deviceId) + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write(der);
                fos.flush();
                fos.getFD().sync();
            }
            if (certFile.exists()) {
                certFile.delete();
            }
            if (!tmp.renameTo(certFile)) {
                tmp.delete();
                throw new IllegalStateException("Zertifikat konnte nicht gespeichert werden.");
            }
        }

        byte[] spkiBytes = publicKey.getEncoded();
        String spkiSha256 = sha256Hex(spkiBytes);
        String publicKeyB64 = Base64.encodeToString(spkiBytes, Base64.NO_WRAP);
        String certPem = "-----BEGIN CERTIFICATE-----\n" +
            Base64.encodeToString(cert.getEncoded(), Base64.NO_WRAP) +
            "\n-----END CERTIFICATE-----";

        return new IdentityMaterial(privateKey, cert, spkiSha256, publicKeyB64, certPem);
    }

    public static String sha256Hex(byte[] data) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder sb = new StringBuilder(digest.length * 2);
        for (byte b : digest) {
            sb.append(String.format(Locale.US, "%02x", b & 0xFF));
        }
        return sb.toString();
    }

    public static byte[] signPayload(PrivateKey privateKey, byte[] data) throws Exception {
        Signature sig = Signature.getInstance("SHA256withECDSA");
        sig.initSign(privateKey);
        sig.update(data);
        return sig.sign();
    }

    public static String wrapSecret(String alias, String plainB64) throws Exception {
        SecretKey key = getOrCreateWrapKey(alias);
        byte[] plain = Base64.decode(plainB64, Base64.NO_WRAP);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            cipher.updateAAD(alias.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(plain);
            byte[] iv = cipher.getIV();
            byte[] out = ByteBuffer.allocate(iv.length + encrypted.length)
                .put(iv)
                .put(encrypted)
                .array();
            return Base64.encodeToString(out, Base64.NO_WRAP);
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    public static String unwrapSecret(String alias, String wrappedB64) throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        Key key = ks.getKey(alias, null);
        if (!(key instanceof SecretKey)) {
            throw new IllegalStateException("Schlüssel zum Entpacken fehlt.");
        }
        byte[] all = Base64.decode(wrappedB64, Base64.NO_WRAP);
        if (all.length < GCM_IV_LEN + 16) {
            throw new IllegalArgumentException("Ungültiges wrapped Secret.");
        }
        byte[] iv = Arrays.copyOfRange(all, 0, GCM_IV_LEN);
        byte[] encrypted = Arrays.copyOfRange(all, GCM_IV_LEN, all.length);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, (SecretKey) key, new GCMParameterSpec(GCM_TAG_BITS, iv));
        cipher.updateAAD(alias.getBytes(StandardCharsets.UTF_8));
        byte[] plain = cipher.doFinal(encrypted);
        try {
            return Base64.encodeToString(plain, Base64.NO_WRAP);
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
    }

    private static SecretKey getOrCreateWrapKey(String alias) throws Exception {
        KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
        ks.load(null);
        Key existing = ks.getKey(alias, null);
        if (existing instanceof SecretKey) {
            return (SecretKey) existing;
        }
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build();
        kg.init(spec);
        return kg.generateKey();
    }

    private static byte[] buildSelfSignedCertificateDer(
        PrivateKey privateKey,
        PublicKey publicKey,
        String deviceId
    ) throws Exception {
        byte[] versionField = derExplicit(0, derInteger(BigInteger.valueOf(2)));

        byte[] serialBytes = new byte[15];
        new SecureRandom().nextBytes(serialBytes);
        BigInteger serial = new BigInteger(1, serialBytes).add(BigInteger.ONE);
        byte[] serialField = derInteger(serial);

        byte[] sigAlg = derSequence(OID_ECDSA_SHA256, null);

        String cn = "fk-" + deviceId.replaceAll("[^a-zA-Z0-9-]", "");
        if (cn.length() > 48) {
            cn = cn.substring(0, 48);
        }
        byte[] rdnAttr = derSequence(OID_COMMON_NAME, derUtf8String(cn));
        byte[] rdn = derSet(rdnAttr);
        byte[] name = derSequence(rdn);

        long now = System.currentTimeMillis();
        Date notBefore = new Date(now - 60_000L);
        Date notAfter = new Date(now + 10L * 365L * 86_400_000L);
        byte[] validity = derSequence(derGeneralizedTime(notBefore), derGeneralizedTime(notAfter));

        byte[] spki = publicKey.getEncoded();

        byte[] basicConstraints = derSequence(
            OID_BASIC_CONSTRAINTS,
            derBoolean(true),
            derOctetString(derSequence())
        );
        byte[] keyUsage = derSequence(
            OID_KEY_USAGE,
            derBoolean(true),
            derOctetString(new byte[] { 0x03, 0x02, 0x07, (byte) 0x80 })
        );
        byte[] extensions = derExplicit(3, derSequence(basicConstraints, keyUsage));

        byte[] tbs = derSequence(
            versionField,
            serialField,
            sigAlg,
            name,
            validity,
            name,
            spki,
            extensions
        );

        byte[] signatureBytes = signPayload(privateKey, tbs);
        byte[] sigBitString = derBitString(signatureBytes);

        return derSequence(tbs, sigAlg, sigBitString);
    }

    private static byte[] derSequence(byte[]... items) throws Exception {
        ByteArrayOutputStream inner = new ByteArrayOutputStream();
        for (byte[] item : items) {
            if (item != null) {
                inner.write(item);
            }
        }
        return wrapTlv(0x30, inner.toByteArray());
    }

    private static byte[] derSet(byte[]... items) throws Exception {
        ByteArrayOutputStream inner = new ByteArrayOutputStream();
        for (byte[] item : items) {
            if (item != null) {
                inner.write(item);
            }
        }
        return wrapTlv(0x31, inner.toByteArray());
    }

    private static byte[] derExplicit(int tagNumber, byte[] content) throws Exception {
        return wrapTlv(0xA0 | (tagNumber & 0x1F), content);
    }

    private static byte[] derInteger(BigInteger value) throws Exception {
        return wrapTlv(0x02, value.toByteArray());
    }

    private static byte[] derBoolean(boolean val) throws Exception {
        return wrapTlv(0x01, new byte[] { val ? (byte) 0xFF : 0x00 });
    }

    private static byte[] derOctetString(byte[] content) throws Exception {
        return wrapTlv(0x04, content);
    }

    private static byte[] derUtf8String(String value) throws Exception {
        return wrapTlv(0x0C, value.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] derGeneralizedTime(Date date) throws Exception {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyyMMddHHmmss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return wrapTlv(0x18, fmt.format(date).getBytes(StandardCharsets.US_ASCII));
    }

    private static byte[] derBitString(byte[] bytes) throws Exception {
        byte[] content = new byte[bytes.length + 1];
        content[0] = 0x00;
        System.arraycopy(bytes, 0, content, 1, bytes.length);
        return wrapTlv(0x03, content);
    }

    private static byte[] wrapTlv(int tag, byte[] content) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(tag);
        int len = content.length;
        if (len < 128) {
            out.write(len);
        } else {
            byte[] lenBytes = BigInteger.valueOf(len).toByteArray();
            int start = (lenBytes.length > 1 && lenBytes[0] == 0) ? 1 : 0;
            int count = lenBytes.length - start;
            out.write(0x80 | count);
            out.write(lenBytes, start, count);
        }
        out.write(content);
        return out.toByteArray();
    }

    private static String sanitizeFileName(String raw) {
        return raw.replaceAll("[^a-zA-Z0-9_-]", "_");
    }

    private static byte[] readAll(FileInputStream fis, int maxBytes) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int total = 0;
        int n;
        while ((n = fis.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) {
                throw new IllegalArgumentException("Datei zu groß.");
            }
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }
}
