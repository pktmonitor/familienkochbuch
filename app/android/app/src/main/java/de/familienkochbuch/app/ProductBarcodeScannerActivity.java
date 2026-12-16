package de.familienkochbuch.app;

import android.content.Intent;
import android.media.Image;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ExperimentalGetImage;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.Preview;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;

import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class ProductBarcodeScannerActivity extends AppCompatActivity {

    public static final String EXTRA_RAW_VALUE = "rawValue";
    public static final String EXTRA_FORMAT = "format";

    private PreviewView previewView;
    private Button torchButton;
    private ExecutorService cameraExecutor;
    private BarcodeScanner barcodeScanner;
    private Camera activeCamera;
    private boolean torchEnabled = false;
    private final AtomicBoolean completed = new AtomicBoolean(false);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_product_barcode_scanner);

        previewView = findViewById(R.id.product_scanner_preview);
        torchButton = findViewById(R.id.product_scanner_torch_btn);
        Button cancelButton = findViewById(R.id.product_scanner_cancel_btn);

        cancelButton.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });

        torchButton.setOnClickListener(v -> toggleTorch());

        BarcodeScannerOptions options = new BarcodeScannerOptions.Builder()
            .setBarcodeFormats(
                Barcode.FORMAT_EAN_13,
                Barcode.FORMAT_EAN_8,
                Barcode.FORMAT_UPC_A,
                Barcode.FORMAT_UPC_E,
                Barcode.FORMAT_QR_CODE
            )
            .build();
        barcodeScanner = BarcodeScanning.getClient(options);
        cameraExecutor = Executors.newSingleThreadExecutor();

        startCamera();
    }

    private void startCamera() {
        ListenableFuture<ProcessCameraProvider> providerFuture =
            ProcessCameraProvider.getInstance(this);

        providerFuture.addListener(() -> {
            try {
                ProcessCameraProvider cameraProvider = providerFuture.get();
                Preview preview = new Preview.Builder().build();
                preview.setSurfaceProvider(previewView.getSurfaceProvider());

                ImageAnalysis imageAnalysis = new ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build();

                imageAnalysis.setAnalyzer(cameraExecutor, this::analyzeImageProxy);

                cameraProvider.unbindAll();
                activeCamera = cameraProvider.bindToLifecycle(
                    this,
                    CameraSelector.DEFAULT_BACK_CAMERA,
                    preview,
                    imageAnalysis
                );

                if (activeCamera.getCameraInfo().hasFlashUnit()) {
                    torchButton.setVisibility(View.VISIBLE);
                    updateTorchButtonLabel();
                } else {
                    torchButton.setVisibility(View.GONE);
                }
            } catch (Exception e) {
                Toast.makeText(
                    this,
                    "Kamera konnte nicht gestartet werden.",
                    Toast.LENGTH_SHORT
                ).show();
                setResult(RESULT_CANCELED);
                finish();
            }
        }, ContextCompat.getMainExecutor(this));
    }

    @OptIn(markerClass = ExperimentalGetImage.class)
    private void analyzeImageProxy(@NonNull ImageProxy imageProxy) {
        if (completed.get()) {
            imageProxy.close();
            return;
        }
        Image mediaImage = imageProxy.getImage();
        if (mediaImage == null) {
            imageProxy.close();
            return;
        }

        InputImage inputImage = InputImage.fromMediaImage(
            mediaImage,
            imageProxy.getImageInfo().getRotationDegrees()
        );

        barcodeScanner.process(inputImage)
            .addOnSuccessListener(barcodes -> {
                if (completed.get() || barcodes == null || barcodes.isEmpty()) {
                    return;
                }
                for (Barcode barcode : barcodes) {
                    String raw = barcode.getRawValue();
                    if (raw != null && !raw.trim().isEmpty()) {
                        if (completed.compareAndSet(false, true)) {
                            Intent resultIntent = new Intent();
                            resultIntent.putExtra(EXTRA_RAW_VALUE, raw.trim());
                            resultIntent.putExtra(EXTRA_FORMAT, mapFormat(barcode.getFormat()));
                            setResult(RESULT_OK, resultIntent);
                            finish();
                        }
                        break;
                    }
                }
            })
            .addOnCompleteListener(task -> imageProxy.close());
    }

    private void toggleTorch() {
        if (activeCamera == null || !activeCamera.getCameraInfo().hasFlashUnit()) {
            return;
        }
        torchEnabled = !torchEnabled;
        activeCamera.getCameraControl().enableTorch(torchEnabled);
        updateTorchButtonLabel();
    }

    private void updateTorchButtonLabel() {
        torchButton.setText(torchEnabled ? "Licht aus" : "Licht an");
    }

    public static String mapFormat(int format) {
        switch (format) {
            case Barcode.FORMAT_EAN_13:
                return "EAN_13";
            case Barcode.FORMAT_EAN_8:
                return "EAN_8";
            case Barcode.FORMAT_UPC_A:
                return "UPC_A";
            case Barcode.FORMAT_UPC_E:
                return "UPC_E";
            case Barcode.FORMAT_QR_CODE:
                return "QR_CODE";
            default:
                return "UNKNOWN";
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (barcodeScanner != null) {
            barcodeScanner.close();
            barcodeScanner = null;
        }
        if (cameraExecutor != null) {
            cameraExecutor.shutdown();
            cameraExecutor = null;
        }
    }
}
