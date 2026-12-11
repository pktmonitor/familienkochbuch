package de.familienkochbuch.app;

import android.graphics.BitmapFactory;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import javax.crypto.KeyGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "MediaVault")
public class MediaVaultPlugin extends Plugin {

    private static final String KEY_ALIAS =
        "de.familienkochbuch.app.media.aesgcm.v1";

    private static final byte[] FILE_MAGIC =
        new byte[] { 'F', 'K', 'M', 1 };

    private static final int IV_LENGTH = 12;
    private static final int TAG_LENGTH_BITS = 128;
    private static final int ENCRYPTION_VERSION = 1;

    private static final int MAX_IMAGE_BYTES = 25 * 1024 * 1024;
    private static final int MAX_CHUNK_BYTES = 262_144;
    private static final long MAX_PIXEL_COUNT = 40_000_000L;

    private static final class StagingSession {
        final String mediaId;
        final String mimeType;
        final int totalBytes;
        final String expectedPlainSha256;

        StagingSession(String mediaId, String mimeType, int totalBytes, String expectedPlainSha256) {
            this.mediaId = mediaId;
            this.mimeType = mimeType;
            this.totalBytes = totalBytes;
            this.expectedPlainSha256 = expectedPlainSha256;
        }
    }

    private final ExecutorService executor =
        Executors.newSingleThreadExecutor();
    private final Map<String, StagingSession> stagingSessions =
        new ConcurrentHashMap<>();

    @PluginMethod
    public void storeEncryptedPhoto(PluginCall call) {
        String sourceUri = call.getString("sourceUri");
        String mediaId = call.getString("mediaId");

        if (sourceUri == null || mediaId == null) {
            call.reject("Fotoquelle oder Medien-ID fehlt.", "INVALID_INPUT");
            return;
        }

        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] plain = null;
            byte[] envelope = null;

            try {
                Uri uri = Uri.parse(sourceUri);
                String scheme = uri.getScheme();

                if (!"content".equals(scheme) && !"file".equals(scheme)) {
                    throw new Exception("Nicht unterstützte Fotoquelle.");
                }

                try (InputStream input =
                         getContext().getContentResolver().openInputStream(uri)) {
                    if (input == null) {
                        throw new Exception("Fotoquelle nicht lesbar.");
                    }
                    plain = readBounded(input, MAX_IMAGE_BYTES);
                }

                String mimeType = validateImage(plain);
                String plainSha256 = sha256(plain);

                SecretKey key = getOrCreateKey();

                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key);
                cipher.updateAAD(aad(mediaId));

                byte[] encrypted = cipher.doFinal(plain);
                byte[] iv = cipher.getIV();

                if (iv == null || iv.length != IV_LENGTH) {
                    throw new Exception("Ungültiger Verschlüsselungs-IV.");
                }

                envelope = ByteBuffer.allocate(
                    FILE_MAGIC.length + IV_LENGTH + encrypted.length
                )
                    .put(FILE_MAGIC)
                    .put(iv)
                    .put(encrypted)
                    .array();

                File directory = getMediaDirectory(true);
                File target = new File(directory, mediaId + ".fkm");
                File temporary = new File(directory, mediaId + ".tmp");

                if (target.exists()) {
                    throw new Exception("Medien-ID bereits vorhanden.");
                }

                if (temporary.exists() && !temporary.delete()) {
                    throw new Exception("Temporäre Datei nicht entfernbar.");
                }

                try (FileOutputStream output = new FileOutputStream(temporary)) {
                    output.write(envelope);
                    output.flush();
                    output.getFD().sync();
                }

                if (!temporary.renameTo(target)) {
                    temporary.delete();
                    throw new Exception("Datei konnte nicht aktiviert werden.");
                }

                JSObject result = new JSObject();
                result.put("mediaId", mediaId);
                result.put("relativePath", "recipe_media/" + mediaId + ".fkm");
                result.put("mimeType", mimeType);
                result.put("byteSize", target.length());
                result.put("sha256", sha256(envelope));
                result.put("plainSha256", plainSha256);
                result.put("encryptionVersion", ENCRYPTION_VERSION);

                call.resolve(result);

            } catch (Exception e) {
                call.reject(
                    "Foto konnte nicht sicher gespeichert werden.",
                    "MEDIA_STORE_FAILED"
                );
            } finally {
                if (plain != null) {
                    Arrays.fill(plain, (byte) 0);
                }
                if (envelope != null) {
                    Arrays.fill(envelope, (byte) 0);
                }
            }
        });
    }

    @PluginMethod
    public void readEncryptedPhoto(PluginCall call) {
        String mediaId = call.getString("mediaId");

        if (mediaId == null) {
            call.reject("Medien-ID fehlt.", "INVALID_INPUT");
            return;
        }

        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] plain = null;
            try {
                DecryptedMedia decoded = readAndDecryptEnvelope(mediaId);
                plain = decoded.plain;

                JSObject result = new JSObject();
                result.put("mediaId", mediaId);
                result.put(
                    "data",
                    Base64.encodeToString(plain, Base64.NO_WRAP)
                );
                result.put("mimeType", decoded.mimeType);

                call.resolve(result);
            } catch (Exception e) {
                call.reject(
                    "Foto konnte nicht gelesen oder entschlüsselt werden.",
                    "MEDIA_READ_FAILED"
                );
            } finally {
                if (plain != null) {
                    Arrays.fill(plain, (byte) 0);
                }
            }
        });
    }

    @PluginMethod
    public void getEncryptedMediaInfo(PluginCall call) {
        String mediaId = call.getString("mediaId");
        if (mediaId == null) {
            call.reject("Medien-ID fehlt.", "INVALID_INPUT");
            return;
        }
        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] plain = null;
            try {
                File file = new File(getMediaDirectory(false), mediaId + ".fkm");
                if (!file.isFile()) {
                    JSObject missing = new JSObject();
                    missing.put("exists", false);
                    missing.put("mediaId", mediaId);
                    call.resolve(missing);
                    return;
                }

                DecryptedMedia decoded = readAndDecryptEnvelope(mediaId);
                plain = decoded.plain;

                JSObject result = new JSObject();
                result.put("exists", true);
                result.put("mediaId", mediaId);
                result.put("mimeType", decoded.mimeType);
                result.put("byteSize", file.length());
                result.put("plainSize", plain.length);
                result.put("sha256", decoded.envelopeSha256);
                result.put("plainSha256", sha256(plain));
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Medien-Metadaten nicht lesbar.", "MEDIA_INFO_FAILED");
            } finally {
                if (plain != null) {
                    Arrays.fill(plain, (byte) 0);
                }
            }
        });
    }

    @PluginMethod
    public void readDecryptedChunk(PluginCall call) {
        String mediaId = call.getString("mediaId");
        int offset = call.getInt("offset", 0);
        int length = call.getInt("length", 131_072);

        if (mediaId == null || offset < 0 || length <= 0 || length > MAX_CHUNK_BYTES) {
            call.reject("Ungültige Chunk-Parameter.", "INVALID_INPUT");
            return;
        }
        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] plain = null;
            byte[] slice = null;
            try {
                DecryptedMedia decoded = readAndDecryptEnvelope(mediaId);
                plain = decoded.plain;
                if (offset > plain.length) {
                    throw new Exception("Offset außerhalb der Dateigrenzen.");
                }
                int end = Math.min(plain.length, offset + length);
                slice = Arrays.copyOfRange(plain, offset, end);

                JSObject res = new JSObject();
                res.put("mediaId", mediaId);
                res.put("offset", offset);
                res.put("totalBytes", plain.length);
                res.put("mimeType", decoded.mimeType);
                res.put("plainSha256", sha256(plain));
                res.put("chunkB64", Base64.encodeToString(slice, Base64.NO_WRAP));
                res.put("eof", end >= plain.length);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Medien-Chunk konnte nicht gelesen werden.", "MEDIA_CHUNK_FAILED");
            } finally {
                if (plain != null) {
                    Arrays.fill(plain, (byte) 0);
                }
                if (slice != null) {
                    Arrays.fill(slice, (byte) 0);
                }
            }
        });
    }

    @PluginMethod
    public void beginMediaReceive(PluginCall call) {
        String mediaId = call.getString("mediaId");
        String mimeType = call.getString("mimeType");
        int totalBytes = call.getInt("totalBytes", 0);
        String expectedPlainSha256 = call.getString("expectedPlainSha256");
        boolean reset = Boolean.TRUE.equals(call.getBoolean("reset", false));

        if (
            mediaId == null ||
            mimeType == null ||
            totalBytes <= 0 ||
            totalBytes > MAX_IMAGE_BYTES ||
            expectedPlainSha256 == null ||
            !expectedPlainSha256.matches("^[0-9a-fA-F]{64}$") ||
            (!"image/jpeg".equals(mimeType) && !"image/png".equals(mimeType) && !"image/webp".equals(mimeType))
        ) {
            call.reject("Ungültige Medienempfangs-Parameter.", "INVALID_INPUT");
            return;
        }

        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] existingPlain = null;
            try {
                File target = new File(getMediaDirectory(false), mediaId + ".fkm");
                if (target.isFile()) {
                    try {
                        DecryptedMedia decoded = readAndDecryptEnvelope(mediaId);
                        existingPlain = decoded.plain;
                        String existingSha = sha256(existingPlain);
                        if (existingSha.equalsIgnoreCase(expectedPlainSha256)) {
                            JSObject dedup = new JSObject();
                            dedup.put("alreadyPresent", true);
                            dedup.put("mediaId", mediaId);
                            dedup.put("relativePath", "recipe_media/" + mediaId + ".fkm");
                            dedup.put("mimeType", decoded.mimeType);
                            dedup.put("byteSize", target.length());
                            dedup.put("sha256", decoded.envelopeSha256);
                            dedup.put("plainSha256", existingSha);
                            dedup.put("encryptionVersion", ENCRYPTION_VERSION);
                            call.resolve(dedup);
                            return;
                        }
                    } catch (Exception ignored) {
                        // Beschädigte Datei wird durch verifizierten Sync ersetzt.
                    } finally {
                        if (existingPlain != null) {
                            Arrays.fill(existingPlain, (byte) 0);
                            existingPlain = null;
                        }
                    }
                }

                File stagingDir = getStagingDirectory(true);
                File partFile = new File(stagingDir, mediaId + ".part");
                if (reset && partFile.exists() && !partFile.delete()) {
                    throw new Exception("Vorhandene Teilübertragung konnte nicht zurückgesetzt werden.");
                }
                if (partFile.exists() && partFile.length() > totalBytes) {
                    partFile.delete();
                }

                stagingSessions.put(
                    mediaId,
                    new StagingSession(mediaId, mimeType, totalBytes, expectedPlainSha256.toLowerCase())
                );

                JSObject res = new JSObject();
                res.put("alreadyPresent", false);
                res.put("existingBytes", partFile.exists() ? partFile.length() : 0L);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Medienempfang konnte nicht gestartet werden.", "MEDIA_BEGIN_FAILED");
            }
        });
    }

    @PluginMethod
    public void appendMediaChunk(PluginCall call) {
        String mediaId = call.getString("mediaId");
        int offset = call.getInt("offset", -1);
        String dataB64 = call.getString("dataB64");

        if (mediaId == null || offset < 0 || dataB64 == null) {
            call.reject("Ungültiger Medien-Chunk.", "INVALID_INPUT");
            return;
        }
        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] chunk = null;
            try {
                StagingSession session = stagingSessions.get(mediaId);
                if (session == null) {
                    throw new Exception("Keine aktive Empfangssitzung.");
                }
                chunk = Base64.decode(dataB64, Base64.DEFAULT);
                if (chunk.length == 0 || chunk.length > MAX_CHUNK_BYTES ||
                    (long) offset + chunk.length > session.totalBytes) {
                    throw new Exception("Chunk-Größe außerhalb der vereinbarten Grenzen.");
                }

                File partFile = new File(getStagingDirectory(true), mediaId + ".part");
                try (RandomAccessFile raf = new RandomAccessFile(partFile, "rw")) {
                    raf.seek(offset);
                    raf.write(chunk);
                    raf.getFD().sync();
                }

                JSObject res = new JSObject();
                res.put("mediaId", mediaId);
                res.put("offset", offset);
                res.put("writtenBytes", chunk.length);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Medien-Chunk konnte nicht gespeichert werden.", "MEDIA_APPEND_FAILED");
            } finally {
                if (chunk != null) {
                    Arrays.fill(chunk, (byte) 0);
                }
            }
        });
    }

    @PluginMethod
    public void finalizeMediaReceive(PluginCall call) {
        String mediaId = call.getString("mediaId");
        if (mediaId == null) {
            call.reject("Medien-ID fehlt.", "INVALID_INPUT");
            return;
        }
        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            byte[] plain = null;
            byte[] envelope = null;
            File partFile = null;
            try {
                StagingSession session = stagingSessions.remove(mediaId);
                if (session == null) {
                    throw new Exception("Keine aktive Empfangssitzung.");
                }

                partFile = new File(getStagingDirectory(false), mediaId + ".part");
                if (!partFile.isFile()) {
                    throw new Exception("Empfangene Mediendatei fehlt.");
                }

                try (InputStream input = new FileInputStream(partFile)) {
                    plain = readBounded(input, MAX_IMAGE_BYTES);
                }

                if (plain.length != session.totalBytes) {
                    throw new Exception("Dateigröße stimmt nicht überein.");
                }

                String actualSha = sha256(plain);
                if (!actualSha.equalsIgnoreCase(session.expectedPlainSha256)) {
                    throw new Exception("SHA-256-Prüfsumme der Mediendatei ungültig.");
                }

                String detectedMime = validateImage(plain);

                SecretKey key = getOrCreateKey();
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, key);
                cipher.updateAAD(aad(mediaId));

                byte[] encrypted = cipher.doFinal(plain);
                byte[] iv = cipher.getIV();
                if (iv == null || iv.length != IV_LENGTH) {
                    throw new Exception("Ungültiger Verschlüsselungs-IV.");
                }

                envelope = ByteBuffer.allocate(FILE_MAGIC.length + IV_LENGTH + encrypted.length)
                    .put(FILE_MAGIC)
                    .put(iv)
                    .put(encrypted)
                    .array();

                File directory = getMediaDirectory(true);
                File target = new File(directory, mediaId + ".fkm");
                File temporary = new File(directory, mediaId + ".tmp");

                if (temporary.exists() && !temporary.delete()) {
                    throw new Exception("Temporäre Datei nicht entfernbar.");
                }
                try (FileOutputStream output = new FileOutputStream(temporary)) {
                    output.write(envelope);
                    output.flush();
                    output.getFD().sync();
                }

                if (target.exists() && !target.delete()) {
                    temporary.delete();
                    throw new Exception("Vorhandene beschädigte Datei konnte nicht ersetzt werden.");
                }
                if (!temporary.renameTo(target)) {
                    temporary.delete();
                    throw new Exception("Datei konnte nicht aktiviert werden.");
                }

                JSObject result = new JSObject();
                result.put("mediaId", mediaId);
                result.put("relativePath", "recipe_media/" + mediaId + ".fkm");
                result.put("mimeType", detectedMime);
                result.put("byteSize", target.length());
                result.put("sha256", sha256(envelope));
                result.put("plainSha256", actualSha);
                result.put("encryptionVersion", ENCRYPTION_VERSION);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Empfangenes Foto konnte nicht verifiziert werden.", "MEDIA_FINALIZE_FAILED");
            } finally {
                if (partFile != null && partFile.exists()) {
                    partFile.delete();
                }
                if (plain != null) {
                    Arrays.fill(plain, (byte) 0);
                }
                if (envelope != null) {
                    Arrays.fill(envelope, (byte) 0);
                }
            }
        });
    }

    @PluginMethod
    public void abortMediaReceive(PluginCall call) {
        String mediaId = call.getString("mediaId");
        if (mediaId == null) {
            call.resolve();
            return;
        }
        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.resolve();
            return;
        }
        executor.execute(() -> {
            stagingSessions.remove(mediaId);
            try {
                File partFile = new File(getStagingDirectory(false), mediaId + ".part");
                if (partFile.exists()) {
                    partFile.delete();
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void deleteEncryptedPhoto(PluginCall call) {
        String mediaId = call.getString("mediaId");

        if (mediaId == null) {
            call.reject("Medien-ID fehlt.", "INVALID_INPUT");
            return;
        }

        try {
            validateMediaId(mediaId);
        } catch (Exception e) {
            call.reject("Ungültige Medien-ID.", "INVALID_MEDIA_ID");
            return;
        }

        executor.execute(() -> {
            try {
                File file = new File(
                    getMediaDirectory(false),
                    mediaId + ".fkm"
                );

                if (file.exists() && !file.delete()) {
                    throw new Exception("Foto konnte nicht entfernt werden.");
                }

                call.resolve();

            } catch (Exception e) {
                call.reject(
                    "Foto konnte nicht entfernt werden.",
                    "MEDIA_DELETE_FAILED"
                );
            }
        });
    }

    private static final class DecryptedMedia {
        final byte[] plain;
        final String mimeType;
        final String envelopeSha256;

        DecryptedMedia(byte[] plain, String mimeType, String envelopeSha256) {
            this.plain = plain;
            this.mimeType = mimeType;
            this.envelopeSha256 = envelopeSha256;
        }
    }

    private DecryptedMedia readAndDecryptEnvelope(String mediaId) throws Exception {
        byte[] envelope = null;
        byte[] encrypted = null;
        try {
            File file = new File(getMediaDirectory(false), mediaId + ".fkm");
            if (!file.isFile()) {
                throw new Exception("Foto nicht vorhanden.");
            }

            try (InputStream input = new FileInputStream(file)) {
                envelope = readBounded(input, MAX_IMAGE_BYTES + 128);
            }

            int minimumLength = FILE_MAGIC.length + IV_LENGTH + 16;
            if (envelope.length < minimumLength) {
                throw new Exception("Ungültiges Medienformat.");
            }

            for (int i = 0; i < FILE_MAGIC.length; i++) {
                if (envelope[i] != FILE_MAGIC[i]) {
                    throw new Exception("Unbekanntes Medienformat.");
                }
            }

            String envelopeSha = sha256(envelope);
            ByteBuffer buffer = ByteBuffer.wrap(envelope);
            buffer.position(FILE_MAGIC.length);

            byte[] iv = new byte[IV_LENGTH];
            buffer.get(iv);

            encrypted = new byte[buffer.remaining()];
            buffer.get(encrypted);

            SecretKey key = getExistingKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(
                Cipher.DECRYPT_MODE,
                key,
                new GCMParameterSpec(TAG_LENGTH_BITS, iv)
            );
            cipher.updateAAD(aad(mediaId));

            byte[] plain = cipher.doFinal(encrypted);
            String mimeType = validateImage(plain);
            return new DecryptedMedia(plain, mimeType, envelopeSha);
        } finally {
            if (envelope != null) {
                Arrays.fill(envelope, (byte) 0);
            }
            if (encrypted != null) {
                Arrays.fill(encrypted, (byte) 0);
            }
        }
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);

        Key existing = keyStore.getKey(KEY_ALIAS, null);

        if (existing != null) {
            if (!(existing instanceof SecretKey)) {
                throw new Exception("Ungültiger Medien-Schlüssel.");
            }
            return (SecretKey) existing;
        }

        // Niemals einen neuen Schlüssel erzeugen, wenn noch verschlüsselte
        // Mediendateien vorhanden sind, die zum alten Schlüssel gehören.
        File directory = getMediaDirectory(false);

        if (directory.exists()) {
            File[] files = directory.listFiles(
                (dir, name) -> name.endsWith(".fkm")
            );

            if (files == null) {
                throw new Exception("Medienbestand nicht prüfbar.");
            }

            if (files.length > 0) {
                throw new Exception("Vorhandener Medien-Schlüssel fehlt.");
            }
        }

        KeyGenerator generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            "AndroidKeyStore"
        );

        KeyGenParameterSpec spec =
            new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT |
                    KeyProperties.PURPOSE_DECRYPT
            )
                .setKeySize(256)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(
                    KeyProperties.ENCRYPTION_PADDING_NONE
                )
                .setRandomizedEncryptionRequired(true)
                .build();

        generator.init(spec);
        return generator.generateKey();
    }

    private SecretKey getExistingKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);

        Key key = keyStore.getKey(KEY_ALIAS, null);

        if (!(key instanceof SecretKey)) {
            throw new Exception("Medien-Schlüssel fehlt.");
        }

        return (SecretKey) key;
    }

    private File getMediaDirectory(boolean create) throws Exception {
        File directory = new File(
            getContext().getNoBackupFilesDir(),
            "recipe_media"
        );

        if (create && !directory.exists()) {
            if (!directory.mkdirs() && !directory.isDirectory()) {
                throw new Exception("Privater Medienordner nicht verfügbar.");
            }
        }

        return directory;
    }

    private File getStagingDirectory(boolean create) throws Exception {
        File directory = new File(
            getContext().getNoBackupFilesDir(),
            "recipe_media_staging"
        );

        if (create && !directory.exists()) {
            if (!directory.mkdirs() && !directory.isDirectory()) {
                throw new Exception("Temporärer Medienordner nicht verfügbar.");
            }
        }

        return directory;
    }

    private void validateMediaId(String mediaId) throws Exception {
        UUID parsed = UUID.fromString(mediaId);

        if (!parsed.toString().equalsIgnoreCase(mediaId)) {
            throw new Exception("Ungültige UUID.");
        }
    }

    private byte[] aad(String mediaId) {
        return ("familienkochbuch-media-v1:" + mediaId)
            .getBytes(StandardCharsets.UTF_8);
    }

    private byte[] readBounded(InputStream input, int maximum)
        throws Exception {

        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int count;

        while ((count = input.read(buffer)) != -1) {
            total += count;

            if (total > maximum) {
                throw new Exception("Datei überschreitet die Größenbegrenzung.");
            }

            output.write(buffer, 0, count);
        }

        return output.toByteArray();
    }

    private String validateImage(byte[] data) throws Exception {
        if (data == null || data.length < 12 ||
            data.length > MAX_IMAGE_BYTES) {
            throw new Exception("Ungültige Bildgröße.");
        }

        String mimeType;

        boolean jpeg =
            (data[0] & 0xFF) == 0xFF &&
            (data[1] & 0xFF) == 0xD8 &&
            (data[2] & 0xFF) == 0xFF;

        boolean png =
            (data[0] & 0xFF) == 0x89 &&
            data[1] == 'P' &&
            data[2] == 'N' &&
            data[3] == 'G';

        boolean webp =
            data[0] == 'R' &&
            data[1] == 'I' &&
            data[2] == 'F' &&
            data[3] == 'F' &&
            data[8] == 'W' &&
            data[9] == 'E' &&
            data[10] == 'B' &&
            data[11] == 'P';

        if (jpeg) {
            mimeType = "image/jpeg";
        } else if (png) {
            mimeType = "image/png";
        } else if (webp) {
            mimeType = "image/webp";
        } else {
            throw new Exception("Nicht unterstütztes Bildformat.");
        }

        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;

        BitmapFactory.decodeByteArray(data, 0, data.length, options);

        if (options.outWidth <= 0 || options.outHeight <= 0 ||
            (long) options.outWidth * options.outHeight > MAX_PIXEL_COUNT) {
            throw new Exception("Ungültige Bildabmessungen.");
        }

        return mimeType;
    }

    private String sha256(byte[] data) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
        StringBuilder result = new StringBuilder(digest.length * 2);

        for (byte value : digest) {
            result.append(String.format("%02x", value & 0xFF));
        }

        return result.toString();
    }
}
