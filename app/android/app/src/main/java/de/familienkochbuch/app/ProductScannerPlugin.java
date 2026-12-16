package de.familienkochbuch.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "ProductScanner",
    permissions = {
        @Permission(
            strings = { Manifest.permission.CAMERA },
            alias = "camera"
        )
    }
)
public class ProductScannerPlugin extends Plugin {

    private static final String OPEN_FOOD_FACTS_USER_AGENT =
        "Familienkochbuch/1.3.0-beta.1 (Android; offline-first)";
    private static final int MAX_HTTP_JSON_BYTES = 2 * 1024 * 1024;
    private static final int MAX_HTTP_IMAGE_BYTES = 10 * 1024 * 1024;
    private static final int HTTP_TIMEOUT_MS = 10_000;

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void scanLiveBarcode(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "handleCameraPermissionResult");
            return;
        }
        launchScannerActivity(call);
    }

    @PermissionCallback
    private void handleCameraPermissionResult(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            launchScannerActivity(call);
        } else {
            call.reject("Kameraberechtigung wird für den Barcode-Scanner benötigt.", "PERMISSION_DENIED");
        }
    }

    private void launchScannerActivity(PluginCall call) {
        Intent intent = new Intent(getContext(), ProductBarcodeScannerActivity.class);
        startActivityForResult(call, intent, "handleLiveBarcodeResult");
    }

    @ActivityCallback
    private void handleLiveBarcodeResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject payload = new JSObject();
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            payload.put("cancelled", true);
            call.resolve(payload);
            return;
        }
        Intent data = result.getData();
        String rawValue = data.getStringExtra(ProductBarcodeScannerActivity.EXTRA_RAW_VALUE);
        String format = data.getStringExtra(ProductBarcodeScannerActivity.EXTRA_FORMAT);
        if (rawValue == null || rawValue.trim().isEmpty()) {
            payload.put("cancelled", true);
            call.resolve(payload);
            return;
        }
        payload.put("cancelled", false);
        payload.put("rawValue", rawValue.trim());
        payload.put("format", format != null ? format : "UNKNOWN");
        call.resolve(payload);
    }

    @PluginMethod
    public void scanBarcodeFromImage(PluginCall call) {
        String sourceUri = call.getString("sourceUri");
        if (sourceUri == null || sourceUri.trim().isEmpty()) {
            call.reject("Bildquelle fehlt.", "INVALID_INPUT");
            return;
        }

        ioExecutor.execute(() -> {
            InputImage image;
            try {
                image = buildInputImage(sourceUri.trim());
            } catch (Exception e) {
                call.reject("Bild konnte nicht geladen werden: " + e.getMessage(), "IMAGE_LOAD_ERROR");
                return;
            }

            BarcodeScannerOptions options = new BarcodeScannerOptions.Builder()
                .setBarcodeFormats(
                    Barcode.FORMAT_EAN_13,
                    Barcode.FORMAT_EAN_8,
                    Barcode.FORMAT_UPC_A,
                    Barcode.FORMAT_UPC_E,
                    Barcode.FORMAT_QR_CODE
                )
                .build();
            BarcodeScanner scanner = BarcodeScanning.getClient(options);

            scanner.process(image)
                .addOnSuccessListener(barcodes -> {
                    JSArray list = new JSArray();
                    if (barcodes != null) {
                        for (Barcode barcode : barcodes) {
                            String raw = barcode.getRawValue();
                            if (raw != null && !raw.trim().isEmpty()) {
                                JSObject item = new JSObject();
                                item.put("rawValue", raw.trim());
                                item.put("format", ProductBarcodeScannerActivity.mapFormat(barcode.getFormat()));
                                list.put(item);
                            }
                        }
                    }
                    JSObject res = new JSObject();
                    res.put("barcodes", list);
                    call.resolve(res);
                })
                .addOnFailureListener(e ->
                    call.reject("Barcode-Erkennung fehlgeschlagen: " + e.getMessage(), "SCAN_FAILED")
                )
                .addOnCompleteListener(task -> scanner.close());
        });
    }

    @PluginMethod
    public void recognizeTextFromImage(PluginCall call) {
        String sourceUri = call.getString("sourceUri");
        if (sourceUri == null || sourceUri.trim().isEmpty()) {
            call.reject("Bildquelle fehlt.", "INVALID_INPUT");
            return;
        }

        ioExecutor.execute(() -> {
            InputImage image;
            try {
                image = buildInputImage(sourceUri.trim());
            } catch (Exception e) {
                call.reject("Bild konnte nicht geladen werden: " + e.getMessage(), "IMAGE_LOAD_ERROR");
                return;
            }

            TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
            recognizer.process(image)
                .addOnSuccessListener(visionText -> {
                    JSArray blocksArray = new JSArray();
                    JSArray allLinesArray = new JSArray();
                    for (Text.TextBlock block : visionText.getTextBlocks()) {
                        JSObject blockObj = new JSObject();
                        blockObj.put("text", block.getText());
                        JSArray linesArr = new JSArray();
                        for (Text.Line line : block.getLines()) {
                            String lineText = line.getText();
                            linesArr.put(lineText);
                            allLinesArray.put(lineText);
                        }
                        blockObj.put("lines", linesArr);
                        blocksArray.put(blockObj);
                    }
                    JSObject res = new JSObject();
                    res.put("text", visionText.getText() != null ? visionText.getText() : "");
                    res.put("lines", allLinesArray);
                    res.put("blocks", blocksArray);
                    call.resolve(res);
                })
                .addOnFailureListener(e ->
                    call.reject("Texterkennung fehlgeschlagen: " + e.getMessage(), "OCR_FAILED")
                )
                .addOnCompleteListener(task -> recognizer.close());
        });
    }

    /**
     * Führt ausschließlich auf ausdrückliche Benutzeraktion einen HTTPS-GET-Abruf
     * der Open Food Facts API v3 für genau die erkannte Barcode-Nummer durch.
     * Es werden niemals Fotos oder Gerätedaten hochgeladen.
     */
    @PluginMethod
    public void fetchOpenFoodFactsProduct(PluginCall call) {
        String barcode = call.getString("barcode");
        if (barcode == null || !barcode.trim().matches("^[0-9]{8,14}$")) {
            call.reject("Ungültiger Barcode für Produktabruf.", "INVALID_BARCODE");
            return;
        }
        String cleanBarcode = barcode.trim();

        ioExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String fields = "code,product_name,product_name_de,generic_name,generic_name_de,"
                    + "brands,quantity,categories,categories_tags,ingredients_text,ingredients_text_de,"
                    + "allergens,allergens_tags,nutriments,nutrition_grades,"
                    + "image_front_url,image_front_small_url";
                URL url = new URL(
                    "https://world.openfoodfacts.org/api/v3/product/"
                    + cleanBarcode
                    + "?fields="
                    + fields
                );
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(HTTP_TIMEOUT_MS);
                conn.setReadTimeout(HTTP_TIMEOUT_MS);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("User-Agent", OPEN_FOOD_FACTS_USER_AGENT);
                conn.setRequestProperty("Accept", "application/json");

                int status = conn.getResponseCode();
                InputStream stream = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                String body = "";
                if (stream != null) {
                    byte[] rawBytes = readBounded(stream, MAX_HTTP_JSON_BYTES);
                    body = new String(rawBytes, StandardCharsets.UTF_8);
                }

                JSObject res = new JSObject();
                res.put("ok", status >= 200 && status < 300);
                res.put("httpStatus", status);
                res.put("bodyJson", body);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Online-Abruf fehlgeschlagen: " + e.getMessage(), "NETWORK_ERROR");
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void downloadOpenFoodFactsImageToCache(PluginCall call) {
        String imageUrl = call.getString("imageUrl");
        if (imageUrl == null || imageUrl.trim().isEmpty()) {
            call.reject("Bild-URL fehlt.", "INVALID_INPUT");
            return;
        }
        String trimmed = imageUrl.trim();
        ioExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL parsed = new URL(trimmed);
                String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase(Locale.ROOT);
                if (!"https".equalsIgnoreCase(parsed.getProtocol())
                    || (!"images.openfoodfacts.org".equals(host) && !"world.openfoodfacts.org".equals(host))) {
                    call.reject("Nur HTTPS-Bilder von Open Food Facts sind zulässig.", "DISALLOWED_HOST");
                    return;
                }

                conn = (HttpURLConnection) parsed.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(HTTP_TIMEOUT_MS);
                conn.setReadTimeout(HTTP_TIMEOUT_MS);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("User-Agent", OPEN_FOOD_FACTS_USER_AGENT);

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("Produktbild konnte nicht geladen werden (HTTP " + status + ").", "IMAGE_HTTP_ERROR");
                    return;
                }

                byte[] bytes;
                try (InputStream in = conn.getInputStream()) {
                    bytes = readBounded(in, MAX_HTTP_IMAGE_BYTES);
                }

                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outMimeType == null) {
                    call.reject("Heruntergeladene Datei ist kein gültiges Bild.", "INVALID_IMAGE");
                    return;
                }

                File cacheFile = new File(
                    getContext().getCacheDir(),
                    "off_product_" + UUID.randomUUID() + ".img"
                );
                try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                    fos.write(bytes);
                }

                JSObject res = new JSObject();
                res.put("fileUri", Uri.fromFile(cacheFile).toString());
                res.put("mimeType", bounds.outMimeType);
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Produktbild konnte nicht gespeichert werden: " + e.getMessage(), "IMAGE_DOWNLOAD_ERROR");
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void deleteTempCacheFile(PluginCall call) {
        String fileUri = call.getString("fileUri");
        if (fileUri == null || fileUri.trim().isEmpty()) {
            call.resolve();
            return;
        }
        try {
            Uri uri = Uri.parse(fileUri.trim());
            if ("file".equals(uri.getScheme()) && uri.getPath() != null) {
                File target = new File(uri.getPath()).getCanonicalFile();
                File cacheRoot = getContext().getCacheDir().getCanonicalFile();
                if (target.getPath().startsWith(cacheRoot.getPath() + File.separator) && target.exists()) {
                    target.delete();
                }
            }
        } catch (Exception ignored) {
            // Aufräumen im Cache ist best-effort.
        }
        call.resolve();
    }

    private InputImage buildInputImage(String sourceUri) throws Exception {
        if (sourceUri.startsWith("data:image/")) {
            int commaIdx = sourceUri.indexOf(',');
            if (commaIdx < 0) {
                throw new IllegalArgumentException("Ungültige Data-URL.");
            }
            String b64 = sourceUri.substring(commaIdx + 1);
            byte[] decoded = Base64.decode(b64, Base64.DEFAULT);
            Bitmap bitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            if (bitmap == null) {
                throw new IllegalArgumentException("Bilddaten konnten nicht dekodiert werden.");
            }
            return InputImage.fromBitmap(bitmap, 0);
        }

        Uri uri = Uri.parse(sourceUri);
        String scheme = uri.getScheme();
        if (!"content".equals(scheme) && !"file".equals(scheme)) {
            throw new IllegalArgumentException("Nicht unterstützte Bildquelle.");
        }
        return InputImage.fromFilePath(getContext(), uri);
    }

    private static byte[] readBounded(InputStream input, int maxBytes) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int total = 0;
        int read;
        while ((read = input.read(buffer)) != -1) {
            total += read;
            if (total > maxBytes) {
                throw new IllegalStateException("Antwort überschreitet zulässige Größe.");
            }
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        ioExecutor.shutdownNow();
    }
}
