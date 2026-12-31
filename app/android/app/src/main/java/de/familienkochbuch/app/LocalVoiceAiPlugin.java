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
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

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
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Executors;

/**
 * Optionales, strikt lokales Sprach- und Sprachausgabe-Plugin für das Familienkochbuch.
 *
 * Datenschutzgarantien:
 * - Verwendet auf Android 12+ (API 31+) AUSSCHLIESSLICH
 *   SpeechRecognizer.createOnDeviceSpeechRecognizer(context).
 * - Fällt NIEMALS stillschweigend auf createSpeechRecognizer(...) oder eine Cloud-Erkennung zurück.
 * - Prüft auf Android 13+ (API 33+) über checkRecognitionSupport(), ob das deutsche Offline-Sprachpaket
 *   tatsächlich installiert ist.
 * - Optionale Sprachausgabe (TextToSpeech) verwendet AUSSCHLIESSLICH nachweislich lokal installierte
 *   Offline-Stimmen (!voice.isNetworkConnectionRequired() und nicht KEY_FEATURE_NOT_INSTALLED).
 * - Fordert RECORD_AUDIO erst bei ausdrücklicher Benutzeraktion (Mikrofon-Button) an.
 * - Keine Hintergrundaufnahme: stoppt sofort bei Pause, Destroy oder explizitem Stopp.
 * - Speichert keine Sprachaufnahmen auf dem Gerät.
 * - whisper.cpp ist in diesem Build bewusst nicht gebündelt und wird ehrlich als nicht installiert gemeldet.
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

    private static final String DEFAULT_LOCALE_TAG = "de-DE";
    private static final int MAX_TTS_TEXT_LENGTH = 1200;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer activeRecognizer = null;
    private PluginCall pendingListenCall = null;
    private boolean isListening = false;
    private String pendingLocale = DEFAULT_LOCALE_TAG;

    private TextToSpeech ttsEngine = null;
    private boolean ttsInitializing = false;
    private boolean ttsReady = false;
    private final List<Runnable> pendingTtsCallbacks = new ArrayList<>();

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        Context context = getContext();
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

        final boolean finalOnDeviceAvailable = onDeviceSpeechAvailable;
        checkGermanOfflinePackStatus(context, finalOnDeviceAvailable, germanPackStatus ->
            ensureTtsInitialized(context, ttsOk -> {
                Voice offlineVoice = ttsOk ? findBestOfflineVoice(DEFAULT_LOCALE_TAG) : null;
                boolean offlineTtsAvailable = offlineVoice != null;
                String offlineTtsVoiceName = offlineVoice != null ? safeVoiceName(offlineVoice) : "";
                String offlineTtsVoiceLocale = offlineVoice != null && offlineVoice.getLocale() != null
                    ? offlineVoice.getLocale().toLanguageTag()
                    : "";

                JSObject result = buildBaseCapabilities(
                    context,
                    sdkInt,
                    supportsOnDeviceApi,
                    finalOnDeviceAvailable,
                    germanPackStatus,
                    offlineTtsAvailable,
                    offlineTtsVoiceName,
                    offlineTtsVoiceLocale
                );
                call.resolve(result);
            })
        );
    }

    private JSObject buildBaseCapabilities(
        Context context,
        int sdkInt,
        boolean supportsOnDeviceApi,
        boolean onDeviceSpeechAvailable,
        String germanPackStatus,
        boolean offlineTtsAvailable,
        String offlineTtsVoiceName,
        String offlineTtsVoiceLocale
    ) {
        JSObject result = new JSObject();
        PermissionState micState = getPermissionState("microphone");
        String micPermissionStatus = micState == PermissionState.GRANTED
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

        // Ehrlicher Live-Status der LiteRT-LM-Modelldatei im privaten App-Speicher.
        boolean liteRtModelPresent = isLocalLlmModelFilePresent(context);

        result.put("platform", "android");
        result.put("sdkInt", sdkInt);
        result.put("supportsOnDeviceSpeechApi", supportsOnDeviceApi);
        result.put("onDeviceSpeechAvailable", onDeviceSpeechAvailable);
        result.put("germanOfflinePackStatus", germanPackStatus);
        result.put("cloudFallbackForbidden", true);
        result.put("microphonePermission", micPermissionStatus);
        result.put("whisperCppBundled", false);
        result.put("whisperCppModelInstalled", false);
        result.put("liteRtLmBundled", true);
        result.put("liteRtLmModelInstalled", liteRtModelPresent);
        result.put("offlineTtsAvailable", offlineTtsAvailable);
        result.put("offlineTtsVoiceName", offlineTtsVoiceName);
        result.put("offlineTtsVoiceLocale", offlineTtsVoiceLocale);
        result.put("totalRamMb", totalRamMb);
        result.put("freeStorageMb", freeStorageMb);
        result.put("cpuCores", cpuCores);
        result.put("supportedAbis", abis);
        result.put("estimatedLiteRtLmSuitable", totalRamMb >= 4096 && freeStorageMb >= 2500);
        return result;
    }

    private boolean isLocalLlmModelFilePresent(Context context) {
        if (context == null) return false;
        File modelFile = new File(
            new File(context.getFilesDir(), LocalLlmPlugin.MODELS_SUBDIR),
            LocalLlmPlugin.DEFAULT_MODEL_FILENAME
        );
        return modelFile.exists()
            && modelFile.isFile()
            && modelFile.length() == LocalLlmPlugin.DEFAULT_EXPECTED_SIZE_BYTES;
    }

    private interface StringCallback {
        void onResult(String value);
    }

    private interface BoolCallback {
        void onResult(boolean ok);
    }

    /**
     * Prüft ab Android 13 (API 33+) über SpeechRecognizer.checkRecognitionSupport(),
     * ob ein deutsches Offline-Sprachpaket installiert ist.
     * Auf Android 12 (API 31–32) steht diese API noch nicht bereit -> "unknown".
     */
    private void checkGermanOfflinePackStatus(
        Context context,
        boolean onDeviceSpeechAvailable,
        StringCallback callback
    ) {
        if (context == null || !onDeviceSpeechAvailable || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            callback.onResult("missing");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            callback.onResult("unknown");
            return;
        }

        mainHandler.post(() -> {
            SpeechRecognizer probe = null;
            try {
                probe = SpeechRecognizer.createOnDeviceSpeechRecognizer(context);
                final SpeechRecognizer finalProbe = probe;
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, DEFAULT_LOCALE_TAG);
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);

                probe.checkRecognitionSupport(
                    intent,
                    Executors.newSingleThreadExecutor(),
                    new RecognitionSupportCallback() {
                        @Override
                        public void onSupportResult(RecognitionSupport recognitionSupport) {
                            String status = "missing";
                            try {
                                List<String> installed = recognitionSupport.getInstalledOnDeviceLanguages();
                                if (installed != null) {
                                    for (String lang : installed) {
                                        if (isGermanLocaleTag(lang)) {
                                            status = "installed";
                                            break;
                                        }
                                    }
                                }
                            } catch (Exception ignored) {
                                status = "unknown";
                            }
                            final String finalStatus = status;
                            mainHandler.post(() -> {
                                try {
                                    finalProbe.destroy();
                                } catch (Exception ignored) {
                                }
                                callback.onResult(finalStatus);
                            });
                        }

                        @Override
                        public void onError(int error) {
                            mainHandler.post(() -> {
                                try {
                                    finalProbe.destroy();
                                } catch (Exception ignored) {
                                }
                                callback.onResult("unknown");
                            });
                        }
                    }
                );
            } catch (Exception ignored) {
                if (probe != null) {
                    try {
                        probe.destroy();
                    } catch (Exception ignoredDestroy) {
                    }
                }
                callback.onResult("unknown");
            }
        });
    }

    private boolean isGermanLocaleTag(String rawTag) {
        if (rawTag == null) return false;
        String norm = rawTag.trim().toLowerCase(Locale.ROOT).replace('_', '-');
        return norm.equals("de") || norm.startsWith("de-");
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
        String requestedLocale = call.getString("locale", DEFAULT_LOCALE_TAG);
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
                payload.put("processedLocally", true);
                existing.resolve(payload);
            }
            call.resolve();
        });
    }

    // -------------------------------------------------------------------------
    // Strikte Offline-Sprachausgabe (Android TextToSpeech, NUR lokale Stimmen)
    // -------------------------------------------------------------------------

    @PluginMethod
    public void getOfflineTtsStatus(PluginCall call) {
        Context context = getContext();
        ensureTtsInitialized(context, ok -> {
            Voice best = ok ? findBestOfflineVoice(DEFAULT_LOCALE_TAG) : null;
            int offlineCount = ok ? countOfflineVoices(DEFAULT_LOCALE_TAG) : 0;

            JSObject res = new JSObject();
            res.put("available", best != null);
            res.put("offlineVoicesCount", offlineCount);
            res.put("voiceName", best != null ? safeVoiceName(best) : "");
            res.put("voiceLocale", best != null && best.getLocale() != null ? best.getLocale().toLanguageTag() : "");
            res.put("cloudVoicesBlocked", true);
            res.put(
                "reason",
                best != null
                    ? ""
                    : "Keine nachweislich lokal installierte deutsche Offline-Stimme gefunden. Es wird keine Online-Sprachsynthese verwendet."
            );
            call.resolve(res);
        });
    }

    @PluginMethod
    public void speakOffline(PluginCall call) {
        String rawText = call.getString("text", "");
        String text = rawText != null ? rawText.trim() : "";
        String localeTag = call.getString("locale", DEFAULT_LOCALE_TAG);
        if (localeTag == null || localeTag.trim().isEmpty()) {
            localeTag = DEFAULT_LOCALE_TAG;
        }
        if (text.isEmpty()) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("errorCode", "EMPTY_TEXT");
            res.put("errorMessage", "Kein Text zum Vorlesen vorhanden.");
            call.resolve(res);
            return;
        }
        if (text.length() > MAX_TTS_TEXT_LENGTH) {
            text = text.substring(0, MAX_TTS_TEXT_LENGTH);
        }

        final String finalText = text;
        final String finalLocale = localeTag.trim();
        Context context = getContext();

        ensureTtsInitialized(context, ok -> {
            if (!ok || ttsEngine == null) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("errorCode", "OFFLINE_TTS_UNAVAILABLE");
                res.put("errorMessage", "Die lokale Android-Sprachausgabe konnte nicht gestartet werden.");
                call.resolve(res);
                return;
            }

            Voice offlineVoice = findBestOfflineVoice(finalLocale);
            if (offlineVoice == null) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("errorCode", "OFFLINE_VOICE_MISSING");
                res.put(
                    "errorMessage",
                    "Auf diesem Gerät ist keine nachweislich offline verfügbare deutsche Stimme installiert. Online-Stimmen werden aus Datenschutzgründen blockiert."
                );
                call.resolve(res);
                return;
            }

            try {
                // Doppelte Sicherheit: explizit geprüfte Offline-Stimme setzen
                if (offlineVoice.isNetworkConnectionRequired()) {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("errorCode", "CLOUD_VOICE_BLOCKED");
                    res.put("errorMessage", "Die ausgewählte Stimme benötigt eine Netzwerkverbindung und wurde blockiert.");
                    call.resolve(res);
                    return;
                }

                ttsEngine.setVoice(offlineVoice);
                String utteranceId = UUID.randomUUID().toString();
                Bundle params = new Bundle();
                params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);

                int status = ttsEngine.speak(finalText, TextToSpeech.QUEUE_FLUSH, params, utteranceId);
                if (status != TextToSpeech.SUCCESS) {
                    JSObject res = new JSObject();
                    res.put("ok", false);
                    res.put("errorCode", "TTS_SPEAK_FAILED");
                    res.put("errorMessage", "Der Text konnte lokal nicht vorgelesen werden.");
                    call.resolve(res);
                    return;
                }

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("voiceName", safeVoiceName(offlineVoice));
                res.put("voiceLocale", offlineVoice.getLocale() != null ? offlineVoice.getLocale().toLanguageTag() : finalLocale);
                res.put("processedLocally", true);
                call.resolve(res);
            } catch (Exception ex) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("errorCode", "TTS_SPEAK_FAILED");
                res.put("errorMessage", "Die lokale Sprachausgabe hat einen Fehler gemeldet.");
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        mainHandler.post(() -> {
            stopTtsSilently();
            notifyTtsState("idle");
            call.resolve();
        });
    }

    private void ensureTtsInitialized(Context context, BoolCallback callback) {
        mainHandler.post(() -> {
            if (context == null) {
                callback.onResult(false);
                return;
            }
            if (ttsReady && ttsEngine != null) {
                callback.onResult(true);
                return;
            }
            pendingTtsCallbacks.add( () -> callback.onResult(ttsReady && ttsEngine != null) );
            if (ttsInitializing) {
                return;
            }
            ttsInitializing = true;
            try {
                ttsEngine = new TextToSpeech(context.getApplicationContext(), status ->
                    mainHandler.post(() -> {
                        ttsInitializing = false;
                        ttsReady = (status == TextToSpeech.SUCCESS && ttsEngine != null);
                        if (ttsReady && ttsEngine != null) {
                            attachTtsListener(ttsEngine);
                        }
                        List<Runnable> callbacks = new ArrayList<>(pendingTtsCallbacks);
                        pendingTtsCallbacks.clear();
                        for (Runnable r : callbacks) {
                            r.run();
                        }
                    })
                );
            } catch (Exception ignored) {
                ttsInitializing = false;
                ttsReady = false;
                ttsEngine = null;
                List<Runnable> callbacks = new ArrayList<>(pendingTtsCallbacks);
                pendingTtsCallbacks.clear();
                for (Runnable r : callbacks) {
                    r.run();
                }
            }
        });
    }

    private void attachTtsListener(TextToSpeech engine) {
        engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
                notifyTtsState("speaking");
            }

            @Override
            public void onDone(String utteranceId) {
                notifyTtsState("idle");
            }

            @Override
            @Deprecated
            public void onError(String utteranceId) {
                notifyTtsState("idle");
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                notifyTtsState("idle");
            }

            @Override
            public void onStop(String utteranceId, boolean interrupted) {
                notifyTtsState("idle");
            }
        });
    }

    private Voice findBestOfflineVoice(String requestedLocaleTag) {
        if (ttsEngine == null) return null;
        try {
            Set<Voice> voices = ttsEngine.getVoices();
            if (voices == null || voices.isEmpty()) return null;

            String wantedTag = requestedLocaleTag != null
                ? requestedLocaleTag.trim().toLowerCase(Locale.ROOT).replace('_', '-')
                : "de-de";
            String wantedLang = wantedTag.contains("-") ? wantedTag.substring(0, wantedTag.indexOf('-')) : wantedTag;

            Voice exactMatch = null;
            Voice langMatch = null;

            for (Voice voice : voices) {
                if (!isProvablyOfflineVoice(voice)) continue;
                Locale loc = voice.getLocale();
                if (loc == null) continue;
                String voiceTag = loc.toLanguageTag().toLowerCase(Locale.ROOT).replace('_', '-');
                String voiceLang = loc.getLanguage().toLowerCase(Locale.ROOT);
                if (voiceTag.equals(wantedTag)) {
                    exactMatch = voice;
                    break;
                }
                if (langMatch == null && voiceLang.equals(wantedLang)) {
                    langMatch = voice;
                }
            }
            return exactMatch != null ? exactMatch : langMatch;
        } catch (Exception ignored) {
            return null;
        }
    }

    private int countOfflineVoices(String requestedLocaleTag) {
        if (ttsEngine == null) return 0;
        try {
            Set<Voice> voices = ttsEngine.getVoices();
            if (voices == null) return 0;
            String wantedTag = requestedLocaleTag != null
                ? requestedLocaleTag.trim().toLowerCase(Locale.ROOT).replace('_', '-')
                : "de-de";
            String wantedLang = wantedTag.contains("-") ? wantedTag.substring(0, wantedTag.indexOf('-')) : wantedTag;
            int count = 0;
            for (Voice voice : voices) {
                if (!isProvablyOfflineVoice(voice)) continue;
                Locale loc = voice.getLocale();
                if (loc != null && loc.getLanguage().toLowerCase(Locale.ROOT).equals(wantedLang)) {
                    count++;
                }
            }
            return count;
        } catch (Exception ignored) {
            return 0;
        }
    }

    private boolean isProvablyOfflineVoice(Voice voice) {
        if (voice == null) return false;
        if (voice.isNetworkConnectionRequired()) return false;
        Set<String> features = voice.getFeatures();
        if (features != null && features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) {
            return false;
        }
        return true;
    }

    private String safeVoiceName(Voice voice) {
        String name = voice.getName();
        return name != null ? name : "Lokale Stimme";
    }

    private void stopTtsSilently() {
        if (ttsEngine != null) {
            try {
                ttsEngine.stop();
            } catch (Exception ignored) {
            }
        }
    }

    private void shutdownTtsSilently() {
        if (ttsEngine != null) {
            try {
                ttsEngine.stop();
                ttsEngine.shutdown();
            } catch (Exception ignored) {
            }
            ttsEngine = null;
        }
        ttsReady = false;
        ttsInitializing = false;
        pendingTtsCallbacks.clear();
    }

    private void notifyTtsState(String state) {
        JSObject data = new JSObject();
        data.put("state", state);
        notifyListeners("ttsState", data);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        // Datenschutz: Keine Hintergrundaufnahme oder laufende Sprachausgabe beim Verlassen der App.
        mainHandler.post(() -> {
            cancelAndReleaseSilently();
            stopTtsSilently();
            notifyTtsState("idle");
        });
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        mainHandler.post(() -> {
            cancelAndReleaseSilently();
            shutdownTtsSilently();
        });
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
            payload.put("processedLocally", true);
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

            // Vorherige Sitzung sauber beenden & TTS stoppen, damit das Mikrofon sich nicht selbst aufnimmt.
            cancelAndReleaseSilently();
            stopTtsSilently();
            notifyTtsState("idle");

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
