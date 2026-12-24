package de.familienkochbuch.app;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Optionales, strikt lokales Sprach- und KI-Plugin für das Familienkochbuch.
 *
 * Datenschutzgarantien:
 * - Verwendet auf Android 12+ (API 31+) AUSSCHLIESSLICH
 *   SpeechRecognizer.createOnDeviceSpeechRecognizer(context).
 * - Fällt NIEMALS stillschweigend auf createSpeechRecognizer(...) oder eine Cloud-Erkennung zurück.
 * - Fordert RECORD_AUDIO erst bei ausdrücklicher Benutzeraktion (Mikrofon-Button) an.
 * - Keine Hintergrundaufnahme: stoppt sofort bei Pause, Destroy oder explizitem Stopp.
 * - Speichert keine Sprachaufnahmen auf dem Gerät.
 * - whisper.cpp und LiteRT-LM sind in diesem Build bewusst nicht gebündelt und werden
 *   ehrlich als nicht installiert gemeldet.
 */
@CapacitorPlugin(
    name = "LocalVoiceAi",
    permissions = {
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO },
            alias = "microphone"
        )
    }
)
public class LocalVoiceAiPlugin extends Plugin {

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer activeRecognizer = null;
    private PluginCall pendingListenCall = null;
    private boolean isListening = false;
    private String pendingLocale = "de-DE";

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();

        int sdkInt = Build.VERSION.SDK_INT;
        boolean supportsOnDeviceApi = sdkInt >= Build.VERSION_CODES.S;
        boolean onDeviceSpeechAvailable = false;
        if (supportsOnDeviceApi && context != null) {
            try {
                onDeviceSpeechAvailable = SpeechRecognizer.isOnDeviceRecognitionAvailable(context);
            } catch (Exception ignored) {
                onDeviceSpeechAvailable = false;
            }
        }

        boolean micGranted = getPermissionState("microphone") == PermissionState.GRANTED;
        PermissionState micState = getPermissionState("microphone");
        String micPermissionStatus = micGranted
            ? "granted"
            : (micState == PermissionState.DENIED ? "denied" : "prompt");

        long totalRamMb = readTotalRamMb(context);
        long freeStorageMb = readFreeInternalStorageMb(context);
        int cpuCores = Runtime.getRuntime().availableProcessors();

        JSArray abis = new JSArray();
        if (Build.SUPPORTED_ABIS != null) {
            for (String abi : Build.SUPPORTED_ABIS) {
                abis.put(abi);
            }
        }

        // Ehrliche Meldung: weder whisper.cpp (JNI) noch LiteRT-LM (Kotlin 2.3+) sind in diesem Build gebündelt.
        result.put("platform", "android");
        result.put("sdkInt", sdkInt);
        result.put("supportsOnDeviceSpeechApi", supportsOnDeviceApi);
        result.put("onDeviceSpeechAvailable", onDeviceSpeechAvailable);
        result.put("cloudFallbackForbidden", true);
        result.put("microphonePermission", micPermissionStatus);
        result.put("whisperCppBundled", false);
        result.put("whisperCppModelInstalled", false);
        result.put("liteRtLmBundled", false);
        result.put("liteRtLmModelInstalled", false);
        result.put("totalRamMb", totalRamMb);
        result.put("freeStorageMb", freeStorageMb);
        result.put("cpuCores", cpuCores);
        result.put("supportedAbis", abis);
        result.put("estimatedLiteRtLmSuitable", totalRamMb >= 4096 && freeStorageMb >= 2500);
        call.resolve(result);
    }

    @PluginMethod
    public void requestMicrophonePermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            res.put("status", "granted");
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("microphone", call, "handleStandaloneMicPermission");
    }

    @PermissionCallback
    private void handleStandaloneMicPermission(PluginCall call) {
        boolean granted = getPermissionState("microphone") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        res.put("status", granted ? "granted" : "denied");
        call.resolve(res);
    }

    @PluginMethod
    public void startOnDeviceListening(PluginCall call) {
        String requestedLocale = call.getString("locale", "de-DE");
        if (requestedLocale == null || requestedLocale.trim().isEmpty()) {
            requestedLocale = Locale.GERMANY.toLanguageTag();
        }
        pendingLocale = requestedLocale.trim();

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            resolveListenError(
                call,
                "ON_DEVICE_UNAVAILABLE",
                "Android 12 (API 31) oder neuer ist für die geräteinterne Android-Spracherkennung erforderlich. Eine Cloud-Spracherkennung wird aus Datenschutzgründen nicht verwendet."
            );
            return;
        }

        Context context = getContext();
        if (context == null || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
            resolveListenError(
                call,
                "ON_DEVICE_UNAVAILABLE",
                "Auf diesem Gerät steht keine lokale Android-Spracherkennung bereit. Bitte nutze die Texteingabe oder installiere ein Offline-Sprachpaket in den Android-Systemeinstellungen."
            );
            return;
        }

        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "handleListenMicPermission");
            return;
        }

        beginOnDeviceRecognitionOnMainThread(call, pendingLocale);
    }

    @PermissionCallback
    private void handleListenMicPermission(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            resolveListenError(
                call,
                "PERMISSION_DENIED",
                "Mikrofonberechtigung wurde nicht erteilt. Du kannst weiterhin alle Befehle als Text eingeben."
            );
            return;
        }
        beginOnDeviceRecognitionOnMainThread(call, pendingLocale);
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        mainHandler.post(() -> {
            if (activeRecognizer != null && isListening) {
                try {
                    activeRecognizer.stopListening();
                } catch (Exception ignored) {
                    cleanupRecognizer();
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancelListening(PluginCall call) {
        mainHandler.post(() -> {
            PluginCall existing = pendingListenCall;
            pendingListenCall = null;
            cleanupRecognizer();
            if (existing != null) {
                JSObject payload = new JSObject();
                payload.put("cancelled", true);
                payload.put("transcript", "");
                payload.put("engine", "android-on-device");
                existing.resolve(payload);
            }
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        // Datenschutz: Keine Hintergrundaufnahme beim Verlassen der App.
        mainHandler.post(this::cancelAndReleaseSilently);
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        mainHandler.post(this::cancelAndReleaseSilently);
    }

    private void cancelAndReleaseSilently() {
        PluginCall existing = pendingListenCall;
        pendingListenCall = null;
        cleanupRecognizer();
        if (existing != null) {
            JSObject payload = new JSObject();
            payload.put("cancelled", true);
            payload.put("transcript", "");
            payload.put("engine", "android-on-device");
            existing.resolve(payload);
        }
    }

    private void beginOnDeviceRecognitionOnMainThread(PluginCall call, String localeTag) {
        mainHandler.post(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                resolveListenError(
                    call,
                    "ON_DEVICE_UNAVAILABLE",
                    "Geräteinterne Spracherkennung wird ab Android 12 (API 31) unterstützt."
                );
                return;
            }

            Context context = getContext();
            if (context == null || !SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
                resolveListenError(
                    call,
                    "ON_DEVICE_UNAVAILABLE",
                    "Geräteinterne Spracherkennung ist auf diesem Smartphone nicht verfügbar."
                );
                return;
            }

            // Vorherige Sitzung sauber beenden.
            cancelAndReleaseSilently();

            try {
                // WICHTIG: Niemals SpeechRecognizer.createSpeechRecognizer(...) als Fallback verwenden!
                activeRecognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
            } catch (Exception ex) {
                activeRecognizer = null;
                resolveListenError(
                    call,
                    "ON_DEVICE_UNAVAILABLE",
                    "Die lokale Spracherkennung konnte nicht gestartet werden."
                );
                return;
            }

            pendingListenCall = call;
            isListening = true;

            activeRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    notifyListeningState("listening", "");
                }

                @Override
                public void onBeginningOfSpeech() {
                    notifyListeningState("speaking", "");
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    // Keine Speicherung von Audiodaten.
                }

                @Override
                public void onBufferReceived(byte[] buffer) {
                    // Keine Speicherung oder Weiterleitung von Roh-Audiopuffern.
                }

                @Override
                public void onEndOfSpeech() {
                    notifyListeningState("processing", "");
                }

                @Override
                public void onError(int error) {
                    PluginCall target = pendingListenCall;
                    pendingListenCall = null;
                    cleanupRecognizer();
                    notifyListeningState("idle", "");
                    if (target == null) return;
                    mapAndResolveError(target, error);
                }

                @Override
                public void onResults(Bundle results) {
                    PluginCall target = pendingListenCall;
                    pendingListenCall = null;
                    cleanupRecognizer();
                    notifyListeningState("idle", "");
                    if (target == null) return;

                    ArrayList<String> matches = results != null
                        ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        : null;
                    String transcript = (matches != null && !matches.isEmpty() && matches.get(0) != null)
                        ? matches.get(0).trim()
                        : "";

                    JSArray alternatives = new JSArray();
                    if (matches != null) {
                        for (int i = 0; i < Math.min(matches.size(), 5); i++) {
                            if (matches.get(i) != null && !matches.get(i).trim().isEmpty()) {
                                alternatives.put(matches.get(i).trim());
                            }
                        }
                    }

                    JSObject payload = new JSObject();
                    payload.put("cancelled", false);
                    payload.put("transcript", transcript);
                    payload.put("alternatives", alternatives);
                    payload.put("engine", "android-on-device");
                    payload.put("processedLocally", true);
                    target.resolve(payload);
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    ArrayList<String> partials = partialResults != null
                        ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        : null;
                    if (partials != null && !partials.isEmpty() && partials.get(0) != null) {
                        notifyListeningState("speaking", partials.get(0).trim());
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {
                    // Kein Ereignis-Logging von Inhalten.
                }
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, localeTag);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            // Zusätzliche Absicherung: bevorzugter Offline-Modus.
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);

            try {
                activeRecognizer.startListening(intent);
                notifyListeningState("starting", "");
            } catch (Exception ex) {
                pendingListenCall = null;
                cleanupRecognizer();
                resolveListenError(
                    call,
                    "START_FAILED",
                    "Die lokale Spracheingabe konnte nicht gestartet werden."
                );
            }
        });
    }

    private void cleanupRecognizer() {
        isListening = false;
        if (activeRecognizer != null) {
            try {
                activeRecognizer.destroy();
            } catch (Exception ignored) {
                // Aufräumen darf nicht abstürzen.
            }
            activeRecognizer = null;
        }
    }

    private void notifyListeningState(String state, String partialText) {
        JSObject data = new JSObject();
        data.put("state", state);
        data.put("partialText", partialText != null ? partialText : "");
        notifyListeners("listeningState", data);
    }

    private void mapAndResolveError(PluginCall call, int errorCode) {
        String code;
        String message;
        switch (errorCode) {
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                code = "LANGUAGE_NOT_SUPPORTED";
                message = "Das lokale Offline-Sprachpaket für Deutsch ist noch nicht heruntergeladen. Bitte lade es in den Android-Systemeinstellungen oder nutze die Texteingabe.";
                break;
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                code = "PERMISSION_DENIED";
                message = "Mikrofonberechtigung fehlt. Bitte erlaube das Mikrofon oder gib den Befehl als Text ein.";
                break;
            case SpeechRecognizer.ERROR_NO_MATCH:
                code = "NO_MATCH";
                message = "Es wurde kein eindeutiger Sprachbefehl erkannt. Bitte versuche es noch einmal oder nutze die Texteingabe.";
                break;
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                code = "TIMEOUT";
                message = "Es wurde keine Sprache erkannt. Tippe erneut auf das Mikrofon, sobald du sprechen möchtest.";
                break;
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                code = "BUSY";
                message = "Die geräteinterne Spracherkennung ist gerade beschäftigt. Bitte versuche es kurz darauf erneut.";
                break;
            case SpeechRecognizer.ERROR_AUDIO:
                code = "AUDIO_ERROR";
                message = "Aufnahme über das Mikrofon war nicht möglich. Bitte prüfe, ob eine andere App das Mikrofon nutzt.";
                break;
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                code = "ON_DEVICE_UNAVAILABLE";
                message = "Die Erkennung hat eine Netzwerkverbindung angefordert und wurde zum Datenschutz blockiert. Bitte installiere ein lokales Offline-Sprachpaket.";
                break;
            default:
                code = "RECOGNITION_ERROR";
                message = "Die lokale Spracherkennung konnte nicht abgeschlossen werden (Code " + errorCode + ").";
                break;
        }
        resolveListenError(call, code, message);
    }

    private void resolveListenError(PluginCall call, String errorCode, String message) {
        JSObject payload = new JSObject();
        payload.put("cancelled", false);
        payload.put("transcript", "");
        payload.put("engine", "android-on-device");
        payload.put("errorCode", errorCode);
        payload.put("errorMessage", message);
        payload.put("processedLocally", true);
        call.resolve(payload);
    }

    private long readTotalRamMb(Context context) {
        if (context == null) return 0L;
        try {
            ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return 0L;
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(info);
            return info.totalMem / (1024L * 1024L);
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private long readFreeInternalStorageMb(Context context) {
        try {
            File target = context != null ? context.getFilesDir() : Environment.getDataDirectory();
            StatFs statFs = new StatFs(target.getPath());
            long bytes = statFs.getAvailableBlocksLong() * statFs.getBlockSizeLong();
            return bytes / (1024L * 1024L);
        } catch (Exception ignored) {
            return 0L;
        }
    }
}
