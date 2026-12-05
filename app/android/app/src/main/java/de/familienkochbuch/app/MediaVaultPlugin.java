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
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import javax.crypto.KeyGenerator;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.UUID;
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
    private static final long MAX_PIXEL_COUNT = 40_000_000L;

    private final ExecutorService executor =
        Executors.newSingleThreadExecutor();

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
            byte[] envelope = null;
            byte[] plain = null;

            try {
                File file = new File(
                    getMediaDirectory(false),
                    mediaId + ".fkm"
                );

                if (!file.isFile()) {
                    throw new Exception("Foto nicht vorhanden.");
                }

                try (InputStream input = new FileInputStream(file)) {
                    envelope = readBounded(input, MAX_IMAGE_BYTES + 128);
                }

                int minimumLength =
                    FILE_MAGIC.length + IV_LENGTH + 16;

                if (envelope.length < minimumLength) {
                    throw new Exception("Ungültiges Medienformat.");
                }

                for (int i = 0; i < FILE_MAGIC.length; i++) {
                    if (envelope[i] != FILE_MAGIC[i]) {
                        throw new Exception("Unbekanntes Medienformat.");
                    }
                }

                ByteBuffer buffer = ByteBuffer.wrap(envelope);
                buffer.position(FILE_MAGIC.length);

                byte[] iv = new byte[IV_LENGTH];
                buffer.get(iv);

                byte[] encrypted = new byte[buffer.remaining()];
                buffer.get(encrypted);

                SecretKey key = getExistingKey();

                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(
                    Cipher.DECRYPT_MODE,
                    key,
                    new GCMParameterSpec(TAG_LENGTH_BITS, iv)
                );
                cipher.updateAAD(aad(mediaId));

                // Bei Manipulation oder falschem Schlüssel schlägt doFinal fehl.
                plain = cipher.doFinal(encrypted);

                String mimeType = validateImage(plain);

                JSObject result = new JSObject();
                result.put("mediaId", mediaId);
                result.put(
                    "data",
                    Base64.encodeToString(plain, Base64.NO_WRAP)
                );
                result.put("mimeType", mimeType);

                call.resolve(result);

                Arrays.fill(encrypted, (byte) 0);

            } catch (Exception e) {
                call.reject(
                    "Foto konnte nicht gelesen oder entschlüsselt werden.",
                    "MEDIA_READ_FAILED"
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
