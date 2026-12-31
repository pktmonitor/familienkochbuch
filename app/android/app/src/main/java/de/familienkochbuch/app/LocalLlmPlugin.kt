package de.familienkochbuch.app

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.SamplerConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * Natives Capacitor-Plugin für die strikt lokale LLM-Ausführung und Modellverwaltung
 * über Google LiteRT-LM.
 *
 * Sicherheits- und Datenschutzregeln:
 * - Einzige erlaubte externe Verbindung: vom Benutzer ausdrücklich gestarteter HTTPS-Download
 *   der offiziellen Modelldatei (Standard: nur über WLAN).
 * - Keine Cloud-APIs, keine Übertragung von Prompts, Sprachaufnahmen oder Familiendaten.
 * - Lädt und speichert Modelle AUSSCHLIESSLICH im privaten App-Speicher
 *   (context.filesDir/local_ai/models/). Niemals in öffentlichen Downloads oder SQLCipher.
 * - Unvollständige oder per SHA-256 fehlgeschlagene Downloads werden niemals als installiert markiert.
 * - Sämtliche Downloads, Prüfungen, Initialisierung und Inferenz laufen asynchron auf Dispatchers.IO.
 */
@CapacitorPlugin(name = "LocalLlm")
class LocalLlmPlugin : Plugin() {

    companion object {
        const val RUNTIME_NAME = "LiteRT-LM"
        const val RUNTIME_VERSION = "0.21.0"
        const val DEFAULT_MODEL_ID = "qwen3-1.7b-wi4b32"
        const val DEFAULT_MODEL_NAME = "Qwen3-1.7B"
        const val DEFAULT_MODEL_VERSION = "1.0"
        const val DEFAULT_MODEL_QUANTIZATION = "Dynamic INT4 (wi4b32_afp32)"
        const val DEFAULT_MODEL_FILENAME = "qwen3-1.7b-wi4b32.litertlm"
        const val DEFAULT_MODEL_LICENSE = "Apache 2.0 (Runtime & Modell)"
        const val DEFAULT_MIN_ANDROID_LABEL = "Android 7.0+ (API 24+), 64-Bit (arm64-v8a)"
        const val DEFAULT_DOWNLOAD_URL =
            "https://huggingface.co/litert-community/Qwen3-1.7B/resolve/main/Qwen3-1.7B_dynamic_wi4b32_afp32.litertlm"
        const val DEFAULT_EXPECTED_SIZE_BYTES = 977_184_032L // Exakte HF-LFS-Größe (~931,92 MiB)
        const val DEFAULT_EXPECTED_SHA256 =
            "2a72330b504a6596d53a2c00923c57173b10f1b83e6a541213ffec08d1fc5de8"

        const val MODELS_SUBDIR = "local_ai/models"
        const val CACHE_SUBDIR = "litert_lm"
        const val PARTIAL_SUFFIX = ".part"
        const val MANIFEST_FILENAME = "manifest.json"

        // Sicherheitsgrenzen
        const val MIN_TOTAL_RAM_MB = 4096L
        const val MIN_AVAILABLE_RAM_MB = 1800L
        const val MIN_FREE_STORAGE_MB = 256L
        const val DOWNLOAD_SAFETY_BUFFER_BYTES = 512L * 1024L * 1024L
        const val MIN_VALID_MODEL_BYTES = 1_048_576L
        const val MAX_PROMPT_LENGTH = 16_000
        const val MAX_SYSTEM_LENGTH = 4_000
        const val MAX_REDIRECTS = 5
        const val DOWNLOAD_BUFFER_BYTES = 64 * 1024
        const val PROGRESS_EMIT_INTERVAL_MS = 250L
    }

    private val pluginScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val engineMutex = Mutex()
    private val downloadMutex = Mutex()

    @Volatile
    private var engine: Engine? = null

    @Volatile
    private var activeConversation: Conversation? = null

    @Volatile
    private var activeGenerationJob: Job? = null

    @Volatile
    private var activeRequestId: String? = null

    @Volatile
    private var activeDownloadJob: Job? = null

    @Volatile
    private var downloadCancelRequested = false

    @Volatile
    private var currentState: String = "unloaded" // unloaded | initializing | ready | generating | error

    @Volatile
    private var activeBackend: String = "none" // none | cpu | gpu

    @Volatile
    private var loadedModelFile: File? = null

    @Volatile
    private var loadedAtIso: String? = null

    @Volatile
    private var lastErrorCode: String? = null

    @Volatile
    private var lastErrorMessage: String? = null

    @Volatile
    private var downloadState: String = "idle" // idle | downloading | verifying | paused | completed | error

    @Volatile
    private var currentDownloadedBytes: Long = 0L

    @Volatile
    private var downloadErrorCode: String? = null

    @Volatile
    private var downloadErrorMessage: String? = null

    private var memoryCallbackRegistered = false

    private val memoryCallbacks = object : ComponentCallbacks2 {
        override fun onConfigurationChanged(newConfig: Configuration) {}

        override fun onLowMemory() {
            handleMemoryPressure(
                "LOW_MEMORY",
                "Wenig Arbeitsspeicher verfügbar – lokales KI-Modell wurde zur Sicherheit entladen."
            )
        }

        override fun onTrimMemory(level: Int) {
            if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
                level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE
            ) {
                handleMemoryPressure(
                    "LOW_MEMORY",
                    "Kritischer Speicherdruck – lokales KI-Modell wurde entladen, damit die App stabil bleibt."
                )
            }
        }
    }

    override fun load() {
        super.load()
        val ctx = context ?: return
        if (!memoryCallbackRegistered) {
            ctx.registerComponentCallbacks(memoryCallbacks)
            memoryCallbackRegistered = true
        }
        val partialFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME + PARTIAL_SUFFIX)
        if (partialFile.exists() && partialFile.length() > 0L) {
            currentDownloadedBytes = partialFile.length()
            downloadState = "paused"
        }
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }
        call.resolve(buildStatusObject(ctx))
    }

    @PluginMethod
    fun downloadModel(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }

        val wifiOnly = call.getBoolean("wifiOnly", true) ?: true
        val forceRedownload = call.getBoolean("forceRedownload", false) ?: false

        if (activeDownloadJob?.isActive == true) {
            call.resolve(buildStatusObject(ctx))
            return
        }

        if (!isArm64Device()) {
            downloadState = "error"
            downloadErrorCode = "UNSUPPORTED_ABI"
            downloadErrorMessage =
                "Dieses Gerät unterstützt keine 64-Bit-ARM-Architektur (arm64-v8a). Der Download wurde nicht gestartet."
            emitStatus(ctx)
            call.resolve(buildStatusObject(ctx))
            return
        }

        val mem = readMemoryInfo(ctx)
        if (mem.totalRamMb in 1 until MIN_TOTAL_RAM_MB) {
            downloadState = "error"
            downloadErrorCode = "INSUFFICIENT_RAM"
            downloadErrorMessage =
                "Dieses Gerät hat ${mem.totalRamMb} MB RAM (mindestens ${MIN_TOTAL_RAM_MB} MB für Qwen3-1.7B empfohlen)."
            emitStatus(ctx)
            call.resolve(buildStatusObject(ctx))
            return
        }

        if (wifiOnly && !isWifiConnected(ctx)) {
            downloadState = "error"
            downloadErrorCode = "WIFI_REQUIRED"
            downloadErrorMessage =
                "Kein WLAN aktiv. Standardmäßig wird das KI-Modell (~932 MB) nur über WLAN heruntergeladen."
            emitStatus(ctx)
            call.resolve(buildStatusObject(ctx))
            return
        }

        if (!isAllowedHttpsUrl(DEFAULT_DOWNLOAD_URL)) {
            downloadState = "error"
            downloadErrorCode = "INVALID_SOURCE_URL"
            downloadErrorMessage = "Die Download-Quelle wurde aus Sicherheitsgründen abgewiesen."
            emitStatus(ctx)
            call.resolve(buildStatusObject(ctx))
            return
        }

        downloadCancelRequested = false
        downloadErrorCode = null
        downloadErrorMessage = null

        val job = pluginScope.launch {
            downloadMutex.withLock {
                val modelFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME)
                val partFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME + PARTIAL_SUFFIX)

                try {
                    if (forceRedownload) {
                        engineMutex.withLock {
                            cancelActiveGenerationInternal(ctx, emitEvent = true)
                            closeEngineLocked()
                            currentState = "unloaded"
                        }
                        if (modelFile.exists()) modelFile.delete()
                        if (partFile.exists()) partFile.delete()
                        deleteManifest(ctx)
                        currentDownloadedBytes = 0L
                    }

                    // Bereits vollständig & gültig installiert
                    if (!forceRedownload && isInstalledModelValid(ctx, modelFile)) {
                        currentDownloadedBytes = modelFile.length()
                        downloadState = "completed"
                        emitDownloadProgress(ctx, currentDownloadedBytes, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
                        emitStatus(ctx)
                        call.resolve(buildStatusObject(ctx))
                        return@withLock
                    }

                    var existingBytes = if (partFile.exists()) partFile.length() else 0L
                    if (existingBytes > DEFAULT_EXPECTED_SIZE_BYTES) {
                        // Ungültige übergroße Teildatei verwerfen
                        partFile.delete()
                        existingBytes = 0L
                    }

                    val neededBytes =
                        (DEFAULT_EXPECTED_SIZE_BYTES - existingBytes).coerceAtLeast(0L) + DOWNLOAD_SAFETY_BUFFER_BYTES
                    val freeBytes = readFreeInternalStorageBytes(ctx)
                    if (freeBytes in 1 until neededBytes) {
                        downloadState = "error"
                        downloadErrorCode = "INSUFFICIENT_STORAGE"
                        downloadErrorMessage =
                            "Zu wenig freier Speicherplatz. Bitte mindestens ${formatMb(neededBytes)} MB freimachen."
                        emitStatus(ctx)
                        call.resolve(buildStatusObject(ctx))
                        return@withLock
                    }

                    currentDownloadedBytes = existingBytes
                    downloadState = "downloading"
                    emitDownloadProgress(ctx, existingBytes, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
                    emitStatus(ctx)

                    // Falls Teildatei bereits exakt erwartete Größe hat → direkt prüfen & installieren
                    if (existingBytes == DEFAULT_EXPECTED_SIZE_BYTES) {
                        finalizeAndInstallPartFile(ctx, partFile, modelFile)
                        call.resolve(buildStatusObject(ctx))
                        return@withLock
                    }

                    val connResult = openHttpsConnectionWithRedirects(
                        urlString = DEFAULT_DOWNLOAD_URL,
                        resumeOffset = existingBytes
                    )

                    if (connResult == null) {
                        downloadState = if (existingBytes > 0L) "paused" else "error"
                        downloadErrorCode = "NETWORK_ERROR"
                        downloadErrorMessage = "Die Verbindung zur offiziellen Modellquelle konnte nicht aufgebaut werden."
                        emitStatus(ctx)
                        call.resolve(buildStatusObject(ctx))
                        return@withLock
                    }

                    val connection = connResult.connection
                    try {
                        val responseCode = connection.responseCode
                        val appendMode = when (responseCode) {
                            HttpURLConnection.HTTP_PARTIAL -> existingBytes > 0L
                            HttpURLConnection.HTTP_OK -> {
                                // Server ignoriert Range → sauber von Byte 0 neu starten
                                existingBytes = 0L
                                if (partFile.exists()) partFile.delete()
                                false
                            }
                            416 -> {
                                // Range Not Satisfiable → falls Größe passt, verifizieren, sonst neu starten
                                if (partFile.exists() && partFile.length() == DEFAULT_EXPECTED_SIZE_BYTES) {
                                    finalizeAndInstallPartFile(ctx, partFile, modelFile)
                                    call.resolve(buildStatusObject(ctx))
                                    return@withLock
                                } else {
                                    if (partFile.exists()) partFile.delete()
                                    currentDownloadedBytes = 0L
                                    downloadState = "error"
                                    downloadErrorCode = "RANGE_ERROR"
                                    downloadErrorMessage = "Die vorhandene Teildatei passte nicht mehr zur Serverdatei. Bitte Download neu starten."
                                    emitStatus(ctx)
                                    call.resolve(buildStatusObject(ctx))
                                    return@withLock
                                }
                            }
                            else -> {
                                downloadState = if (existingBytes > 0L) "paused" else "error"
                                downloadErrorCode = "HTTP_$responseCode"
                                downloadErrorMessage = "Die Modellquelle hat mit HTTP $responseCode geantwortet."
                                emitStatus(ctx)
                                call.resolve(buildStatusObject(ctx))
                                return@withLock
                            }
                        }

                        var downloaded = if (appendMode) existingBytes else 0L
                        val buffer = ByteArray(DOWNLOAD_BUFFER_BYTES)
                        var lastEmitTime = System.currentTimeMillis()
                        var bytesSinceEmit = 0L

                        BufferedInputStream(connection.inputStream, DOWNLOAD_BUFFER_BYTES).use { input ->
                            FileOutputStream(partFile, appendMode).use { output ->
                                while (true) {
                                    if (downloadCancelRequested) {
                                        output.flush()
                                        currentDownloadedBytes = downloaded
                                        downloadState = if (downloaded > 0L) "paused" else "idle"
                                        downloadErrorCode = null
                                        downloadErrorMessage = null
                                        emitDownloadProgress(ctx, downloaded, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
                                        emitStatus(ctx)
                                        call.resolve(buildStatusObject(ctx))
                                        return@withLock
                                    }

                                    // Bei aktivem WLAN-Zwang abbrechen, falls WLAN getrennt wurde
                                    if (wifiOnly && !isWifiConnected(ctx)) {
                                        output.flush()
                                        currentDownloadedBytes = downloaded
                                        downloadState = if (downloaded > 0L) "paused" else "error"
                                        downloadErrorCode = "WIFI_LOST"
                                        downloadErrorMessage =
                                            "WLAN-Verbindung unterbrochen. Der Download wurde pausiert und kann fortgesetzt werden."
                                        emitDownloadProgress(ctx, downloaded, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
                                        emitStatus(ctx)
                                        call.resolve(buildStatusObject(ctx))
                                        return@withLock
                                    }

                                    val read = input.read(buffer)
                                    if (read == -1) break

                                    output.write(buffer, 0, read)
                                    downloaded += read
                                    bytesSinceEmit += read

                                    val now = System.currentTimeMillis()
                                    val elapsed = now - lastEmitTime
                                    if (elapsed >= PROGRESS_EMIT_INTERVAL_MS) {
                                        val speed = (bytesSinceEmit * 1000L) / elapsed.coerceAtLeast(1L)
                                        currentDownloadedBytes = downloaded
                                        emitDownloadProgress(ctx, downloaded, DEFAULT_EXPECTED_SIZE_BYTES, speed)
                                        lastEmitTime = now
                                        bytesSinceEmit = 0L
                                    }
                                }
                                output.flush()
                            }
                        }

                        currentDownloadedBytes = downloaded
                        finalizeAndInstallPartFile(ctx, partFile, modelFile)
                        call.resolve(buildStatusObject(ctx))
                    } finally {
                        connection.disconnect()
                    }
                } catch (_: CancellationException) {
                    val saved = if (partFile.exists()) partFile.length() else 0L
                    currentDownloadedBytes = saved
                    downloadState = if (saved > 0L) "paused" else "idle"
                    emitDownloadProgress(ctx, saved, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
                    emitStatus(ctx)
                    call.resolve(buildStatusObject(ctx))
                } catch (ex: Throwable) {
                    val saved = if (partFile.exists()) partFile.length() else 0L
                    currentDownloadedBytes = saved
                    downloadState = if (saved > 0L) "paused" else "error"
                    downloadErrorCode = "DOWNLOAD_FAILED"
                    downloadErrorMessage = mapSafeErrorMessage(ex)
                    emitDownloadProgress(ctx, saved, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
                    emitStatus(ctx)
                    call.resolve(buildStatusObject(ctx))
                } finally {
                    activeDownloadJob = null
                }
            }
        }

        activeDownloadJob = job
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        val ctx = context
        val discardPartial = call.getBoolean("discardPartial", false) ?: false
        downloadCancelRequested = true
        activeDownloadJob?.cancel()
        if (ctx != null && discardPartial) {
            val partFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME + PARTIAL_SUFFIX)
            if (partFile.exists()) partFile.delete()
            currentDownloadedBytes = 0L
            downloadState = "idle"
            downloadErrorCode = null
            downloadErrorMessage = null
            emitStatus(ctx)
        }
        if (ctx != null) {
            call.resolve(buildStatusObject(ctx))
        } else {
            call.resolve(JSObject().put("downloadState", "paused"))
        }
    }

    @PluginMethod
    fun installModel(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }

        pluginScope.launch {
            downloadMutex.withLock {
                val modelFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME)
                val partFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME + PARTIAL_SUFFIX)

                if (isInstalledModelValid(ctx, modelFile)) {
                    downloadState = "completed"
                    currentDownloadedBytes = modelFile.length()
                    emitStatus(ctx)
                    call.resolve(buildStatusObject(ctx))
                    return@withLock
                }

                if (!partFile.exists() || partFile.length() == 0L) {
                    downloadState = "error"
                    downloadErrorCode = "NO_DOWNLOAD_FOUND"
                    downloadErrorMessage = "Es liegt keine heruntergeladene Modelldatei zum Installieren vor."
                    emitStatus(ctx)
                    call.resolve(buildStatusObject(ctx))
                    return@withLock
                }

                finalizeAndInstallPartFile(ctx, partFile, modelFile)
                call.resolve(buildStatusObject(ctx))
            }
        }
    }

    @PluginMethod
    fun deleteModel(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }

        pluginScope.launch {
            // 1. Laufenden Download & Inferenz abbrechen
            downloadCancelRequested = true
            activeDownloadJob?.cancel()
            activeDownloadJob = null

            engineMutex.withLock {
                cancelActiveGenerationInternal(ctx, emitEvent = true)
                closeEngineLocked()
                currentState = "unloaded"
                lastErrorCode = null
                lastErrorMessage = null
            }

            // 2. Private Modelldateien, Teildateien, Manifest & Cache löschen
            downloadMutex.withLock {
                val modelFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME)
                val partFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME + PARTIAL_SUFFIX)
                if (modelFile.exists()) modelFile.delete()
                if (partFile.exists()) partFile.delete()
                deleteManifest(ctx)

                val cacheDir = File(ctx.cacheDir, CACHE_SUBDIR)
                if (cacheDir.exists()) {
                    cacheDir.deleteRecursively()
                }

                currentDownloadedBytes = 0L
                downloadState = "idle"
                downloadErrorCode = null
                downloadErrorMessage = null
            }

            emitStatus(ctx)
            call.resolve(buildStatusObject(ctx))
        }
    }

    @PluginMethod
    fun testModel(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }

        val startMs = System.currentTimeMillis()
        pluginScope.launch {
            var localConv: Conversation? = null
            try {
                val readyEngine = engineMutex.withLock {
                    if (engine == null) {
                        val modelFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME)
                        val validationError = validateEnvironmentAndModel(ctx, modelFile)
                        if (validationError != null) {
                            lastErrorCode = validationError.first
                            lastErrorMessage = validationError.second
                            setState("error", ctx)
                            return@withLock null
                        }
                        setState("initializing", ctx)
                        val cacheDir = File(ctx.cacheDir, CACHE_SUBDIR).apply { mkdirs() }
                        val initResult = tryInitializeEngine(modelFile, cacheDir, preferGpu = false)
                        if (initResult.engine == null) {
                            lastErrorCode = initResult.errorCode ?: "INIT_FAILED"
                            lastErrorMessage = initResult.errorMessage ?: "Initialisierung fehlgeschlagen."
                            setState("error", ctx)
                            return@withLock null
                        }
                        engine = initResult.engine
                        activeBackend = initResult.backendName
                        loadedModelFile = modelFile
                        loadedAtIso = formatIsoNow()
                        setState("ready", ctx)
                    }
                    setState("generating", ctx)
                    engine
                }

                if (readyEngine == null) {
                    val res = JSObject().apply {
                        put("ok", false)
                        put("durationMs", System.currentTimeMillis() - startMs)
                        put("responseText", "")
                        put("errorCode", lastErrorCode ?: "MODEL_NOT_READY")
                        put("errorMessage", lastErrorMessage ?: "Das Modell konnte nicht geladen werden.")
                    }
                    call.resolve(res)
                    return@launch
                }

                val config = ConversationConfig(
                    systemInstruction = Contents.of("Antworte kurz auf Deutsch in einem Satz."),
                    samplerConfig = SamplerConfig(topK = 10, topP = 0.9, temperature = 0.1)
                )
                localConv = readyEngine.createConversation(config)
                activeConversation = localConv

                val sb = StringBuilder()
                localConv.sendMessageStream("Nenne genau zwei Zutaten für Kartoffelpüree. /no_think").collect { chunk ->
                    sb.append(chunk.toString())
                }

                val durationMs = System.currentTimeMillis() - startMs
                val cleanedText = sb.toString()
                    .replace(Regex("<think>[\\s\\S]*?</think>", RegexOption.IGNORE_CASE), "")
                    .trim()
                    .take(240)

                val testedAt = formatIsoNow()
                val summary = if (cleanedText.isNotEmpty()) {
                    "Offline-Test erfolgreich (${durationMs} ms)."
                } else {
                    "Offline-Test abgeschlossen, aber keine Textausgabe erhalten."
                }
                updateManifestField(ctx) { manifest ->
                    manifest.put("lastTestedAt", testedAt)
                    manifest.put("lastTestSummary", summary)
                }

                val res = JSObject().apply {
                    put("ok", cleanedText.isNotEmpty())
                    put("durationMs", durationMs)
                    put("responseText", cleanedText)
                    put("testedAt", testedAt)
                    put("backend", activeBackend)
                }
                call.resolve(res)
            } catch (ex: Throwable) {
                val msg = mapSafeErrorMessage(ex)
                lastErrorCode = "TEST_FAILED"
                lastErrorMessage = msg
                val res = JSObject().apply {
                    put("ok", false)
                    put("durationMs", System.currentTimeMillis() - startMs)
                    put("responseText", "")
                    put("errorCode", "TEST_FAILED")
                    put("errorMessage", msg)
                }
                call.resolve(res)
            } finally {
                if (activeConversation === localConv) activeConversation = null
                closeConversationSafely(localConv)
                if (currentState == "generating") {
                    setState(if (engine != null) "ready" else "unloaded", ctx)
                }
            }
        }
    }

    @PluginMethod
    fun initializeModel(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }

        val requestedFileName = sanitizeModelFileName(call.getString("modelFileName"))
        val preferGpu = call.getBoolean("preferGpu", false) ?: false

        pluginScope.launch {
            engineMutex.withLock {
                val targetFile = resolvePrivateFile(ctx, requestedFileName)
                if (engine != null && currentState == "ready" && loadedModelFile?.absolutePath == targetFile.absolutePath) {
                    call.resolve(buildStatusObject(ctx))
                    return@withLock
                }

                closeEngineLocked()
                lastErrorCode = null
                lastErrorMessage = null
                setState("initializing", ctx)

                try {
                    val validationError = validateEnvironmentAndModel(ctx, targetFile)
                    if (validationError != null) {
                        lastErrorCode = validationError.first
                        lastErrorMessage = validationError.second
                        setState("error", ctx)
                        call.resolve(buildStatusObject(ctx))
                        return@withLock
                    }

                    val cacheDir = File(ctx.cacheDir, CACHE_SUBDIR).apply { mkdirs() }
                    val initResult = tryInitializeEngine(targetFile, cacheDir, preferGpu)
                    if (initResult.engine == null) {
                        lastErrorCode = initResult.errorCode ?: "INIT_FAILED"
                        lastErrorMessage = initResult.errorMessage
                            ?: "Die lokale KI-Runtime konnte nicht initialisiert werden."
                        setState("error", ctx)
                        call.resolve(buildStatusObject(ctx))
                        return@withLock
                    }

                    engine = initResult.engine
                    activeBackend = initResult.backendName
                    loadedModelFile = targetFile
                    loadedAtIso = formatIsoNow()
                    lastErrorCode = null
                    lastErrorMessage = null
                    setState("ready", ctx)
                    call.resolve(buildStatusObject(ctx))
                } catch (_: OutOfMemoryError) {
                    closeEngineLocked()
                    lastErrorCode = "OUT_OF_MEMORY"
                    lastErrorMessage =
                        "Nicht genügend Arbeitsspeicher zum Laden des KI-Modells. Die übrigen App-Funktionen bleiben uneingeschränkt nutzbar."
                    setState("error", ctx)
                    call.resolve(buildStatusObject(ctx))
                } catch (ex: Throwable) {
                    closeEngineLocked()
                    lastErrorCode = "RUNTIME_ERROR"
                    lastErrorMessage = mapSafeErrorMessage(ex)
                    setState("error", ctx)
                    call.resolve(buildStatusObject(ctx))
                }
            }
        }
    }

    @PluginMethod
    fun generate(call: PluginCall) {
        val ctx = context
        if (ctx == null) {
            call.reject("Android-Kontext ist nicht verfügbar.")
            return
        }

        val rawPrompt = call.getString("prompt") ?: ""
        val prompt = rawPrompt.trim().take(MAX_PROMPT_LENGTH)
        if (prompt.isEmpty()) {
            val res = JSObject().apply {
                put("ok", false)
                put("errorCode", "INVALID_PROMPT")
                put("errorMessage", "Der Prompt darf nicht leer sein.")
                put("cancelled", false)
                put("text", "")
            }
            call.resolve(res)
            return
        }

        val systemInstruction = (call.getString("systemInstruction") ?: "").trim().take(MAX_SYSTEM_LENGTH)
        val temperature = (call.getDouble("temperature", 0.2) ?: 0.2).coerceIn(0.0, 1.5)
        val topP = (call.getDouble("topP", 0.9) ?: 0.9).coerceIn(0.1, 1.0)
        val topK = (call.getInt("topK", 20) ?: 20).coerceIn(1, 100)
        val requestId = call.getString("requestId")?.takeIf { it.isNotBlank() } ?: UUID.randomUUID().toString()
        val preferGpu = call.getBoolean("preferGpu", false) ?: false

        val thermal = readThermalStatus(ctx)
        if (isThermalCritical(thermal)) {
            val res = JSObject().apply {
                put("ok", false)
                put("requestId", requestId)
                put("cancelled", false)
                put("text", "")
                put("errorCode", "THERMAL_THROTTLING")
                put("errorMessage", "Das Gerät ist momentan zu warm. Bitte kurz abkühlen lassen und die lokale KI danach erneut starten.")
            }
            call.resolve(res)
            return
        }

        cancelActiveGenerationInternal(ctx, emitEvent = false)

        val job = pluginScope.launch {
            val startMs = System.currentTimeMillis()
            val accumulated = StringBuilder()
            var localConversation: Conversation? = null

            try {
                val readyEngine = engineMutex.withLock {
                    if (engine == null) {
                        val defaultFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME)
                        val validationError = validateEnvironmentAndModel(ctx, defaultFile)
                        if (validationError != null) {
                            lastErrorCode = validationError.first
                            lastErrorMessage = validationError.second
                            setState("error", ctx)
                            return@withLock null
                        }
                        setState("initializing", ctx)
                        val cacheDir = File(ctx.cacheDir, CACHE_SUBDIR).apply { mkdirs() }
                        val initResult = tryInitializeEngine(defaultFile, cacheDir, preferGpu)
                        if (initResult.engine == null) {
                            lastErrorCode = initResult.errorCode ?: "INIT_FAILED"
                            lastErrorMessage = initResult.errorMessage
                                ?: "Die lokale KI-Runtime konnte nicht initialisiert werden."
                            setState("error", ctx)
                            return@withLock null
                        }
                        engine = initResult.engine
                        activeBackend = initResult.backendName
                        loadedModelFile = defaultFile
                        loadedAtIso = formatIsoNow()
                    }
                    activeRequestId = requestId
                    setState("generating", ctx)
                    engine
                }

                if (readyEngine == null) {
                    val err = JSObject().apply {
                        put("ok", false)
                        put("requestId", requestId)
                        put("cancelled", false)
                        put("text", "")
                        put("errorCode", lastErrorCode ?: "MODEL_NOT_READY")
                        put("errorMessage", lastErrorMessage ?: "Das lokale KI-Modell ist nicht bereit.")
                    }
                    call.resolve(err)
                    return@launch
                }

                val conversationConfig = ConversationConfig(
                    systemInstruction = if (systemInstruction.isNotEmpty()) Contents.of(systemInstruction) else null,
                    samplerConfig = SamplerConfig(topK = topK, topP = topP, temperature = temperature)
                )

                localConversation = readyEngine.createConversation(conversationConfig)
                activeConversation = localConversation

                localConversation.sendMessageStream(prompt).collect { chunk ->
                    val tokenText = chunk.toString()
                    if (tokenText.isNotEmpty()) {
                        accumulated.append(tokenText)
                        val event = JSObject().apply {
                            put("requestId", requestId)
                            put("token", tokenText)
                            put("done", false)
                            put("cancelled", false)
                        }
                        notifyListeners("llmToken", event)
                    }
                }

                val durationMs = System.currentTimeMillis() - startMs
                notifyListeners(
                    "llmToken",
                    JSObject().apply {
                        put("requestId", requestId)
                        put("token", "")
                        put("done", true)
                        put("cancelled", false)
                    }
                )

                call.resolve(
                    JSObject().apply {
                        put("ok", true)
                        put("requestId", requestId)
                        put("cancelled", false)
                        put("text", accumulated.toString())
                        put("backend", activeBackend)
                        put("durationMs", durationMs)
                    }
                )
            } catch (_: CancellationException) {
                notifyListeners(
                    "llmToken",
                    JSObject().apply {
                        put("requestId", requestId)
                        put("token", "")
                        put("done", true)
                        put("cancelled", true)
                    }
                )
                call.resolve(
                    JSObject().apply {
                        put("ok", false)
                        put("requestId", requestId)
                        put("cancelled", true)
                        put("text", accumulated.toString())
                        put("errorCode", "CANCELLED")
                        put("errorMessage", "Generierung wurde abgebrochen.")
                    }
                )
            } catch (_: OutOfMemoryError) {
                handleMemoryPressure(
                    "OUT_OF_MEMORY",
                    "Nicht genügend Arbeitsspeicher während der Generierung. Das Modell wurde sicher entladen."
                )
                call.resolve(
                    JSObject().apply {
                        put("ok", false)
                        put("requestId", requestId)
                        put("cancelled", false)
                        put("text", "")
                        put("errorCode", "OUT_OF_MEMORY")
                        put("errorMessage", lastErrorMessage)
                    }
                )
            } catch (ex: Throwable) {
                val safeMsg = mapSafeErrorMessage(ex)
                lastErrorCode = "INFERENCE_FAILED"
                lastErrorMessage = safeMsg
                call.resolve(
                    JSObject().apply {
                        put("ok", false)
                        put("requestId", requestId)
                        put("cancelled", false)
                        put("text", "")
                        put("errorCode", "INFERENCE_FAILED")
                        put("errorMessage", safeMsg)
                    }
                )
            } finally {
                if (activeConversation === localConversation) activeConversation = null
                closeConversationSafely(localConversation)
                if (activeRequestId == requestId) {
                    activeRequestId = null
                    activeGenerationJob = null
                }
                if (currentState == "generating") {
                    setState(if (engine != null) "ready" else "unloaded", ctx)
                }
            }
        }

        activeGenerationJob = job
    }

    @PluginMethod
    fun cancelGeneration(call: PluginCall) {
        cancelActiveGenerationInternal(context, emitEvent = true)
        call.resolve(JSObject().put("cancelled", true))
    }

    @PluginMethod
    fun closeModel(call: PluginCall) {
        val ctx = context
        pluginScope.launch {
            engineMutex.withLock {
                cancelActiveGenerationInternal(ctx, emitEvent = true)
                closeEngineLocked()
                lastErrorCode = null
                lastErrorMessage = null
                if (ctx != null) setState("unloaded", ctx) else currentState = "unloaded"
            }
            if (ctx != null) call.resolve(buildStatusObject(ctx))
            else call.resolve(JSObject().put("state", "unloaded"))
        }
    }

    override fun handleOnPause() {
        super.handleOnPause()
        cancelActiveGenerationInternal(context, emitEvent = true)
    }

    override fun handleOnDestroy() {
        val ctx = context
        downloadCancelRequested = true
        activeDownloadJob?.cancel()
        cancelActiveGenerationInternal(ctx, emitEvent = false)
        try {
            val existing = engine
            engine = null
            activeBackend = "none"
            loadedModelFile = null
            loadedAtIso = null
            existing?.close()
        } catch (_: Throwable) {
        }
        if (ctx != null && memoryCallbackRegistered) {
            try {
                ctx.unregisterComponentCallbacks(memoryCallbacks)
            } catch (_: Throwable) {
            }
            memoryCallbackRegistered = false
        }
        pluginScope.cancel()
        super.handleOnDestroy()
    }

    private fun finalizeAndInstallPartFile(ctx: Context, partFile: File, modelFile: File) {
        downloadState = "verifying"
        emitDownloadProgress(ctx, partFile.length(), DEFAULT_EXPECTED_SIZE_BYTES, 0L)
        emitStatus(ctx)

        val actualSize = partFile.length()
        if (actualSize != DEFAULT_EXPECTED_SIZE_BYTES) {
            partFile.delete()
            currentDownloadedBytes = 0L
            downloadState = "error"
            downloadErrorCode = "SIZE_MISMATCH"
            downloadErrorMessage =
                "Dateigröße stimmt nicht überein (erhalten: $actualSize Bytes, erwartet: $DEFAULT_EXPECTED_SIZE_BYTES Bytes). Datei wurde verworfen."
            emitStatus(ctx)
            return
        }

        val sha256 = computeSha256Hex(partFile)
        if (!sha256.equals(DEFAULT_EXPECTED_SHA256, ignoreCase = true)) {
            partFile.delete()
            currentDownloadedBytes = 0L
            downloadState = "error"
            downloadErrorCode = "CHECKSUM_MISMATCH"
            downloadErrorMessage =
                "Die SHA-256-Prüfsumme stimmt nicht überein. Die heruntergeladene Datei wurde aus Sicherheitsgründen verworfen."
            emitStatus(ctx)
            return
        }

        if (modelFile.exists()) {
            modelFile.delete()
        }
        val renamed = partFile.renameTo(modelFile)
        if (!renamed) {
            downloadState = "error"
            downloadErrorCode = "INSTALL_FAILED"
            downloadErrorMessage = "Die geprüfte Modelldatei konnte nicht in den Zielordner verschoben werden."
            emitStatus(ctx)
            return
        }

        val manifest = JSONObject().apply {
            put("modelId", DEFAULT_MODEL_ID)
            put("modelName", DEFAULT_MODEL_NAME)
            put("modelVersion", DEFAULT_MODEL_VERSION)
            put("quantization", DEFAULT_MODEL_QUANTIZATION)
            put("fileName", DEFAULT_MODEL_FILENAME)
            put("sizeBytes", actualSize)
            put("sha256", sha256.lowercase(Locale.ROOT))
            put("sourceUrl", DEFAULT_DOWNLOAD_URL)
            put("license", DEFAULT_MODEL_LICENSE)
            put("installedAt", formatIsoNow())
        }
        writeManifest(ctx, manifest)

        currentDownloadedBytes = actualSize
        downloadState = "completed"
        downloadErrorCode = null
        downloadErrorMessage = null
        emitDownloadProgress(ctx, actualSize, DEFAULT_EXPECTED_SIZE_BYTES, 0L)
        emitStatus(ctx)
    }

    private data class RedirectConnection(val connection: HttpURLConnection)

    private fun openHttpsConnectionWithRedirects(
        urlString: String,
        resumeOffset: Long
    ): RedirectConnection? {
        var currentUrl = urlString
        for (attempt in 0..MAX_REDIRECTS) {
            if (!isAllowedHttpsUrl(currentUrl)) return null
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 20_000
                readTimeout = 30_000
                requestMethod = "GET"
                setRequestProperty("User-Agent", "Familienkochbuch/1.3.0-beta.1")
                if (resumeOffset > 0L) {
                    setRequestProperty("Range", "bytes=$resumeOffset-")
                }
            }
            conn.connect()
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val location = conn.getHeaderField("Location")
                conn.disconnect()
                if (location.isNullOrBlank()) return null
                currentUrl = URL(URL(currentUrl), location).toString()
                continue
            }
            return RedirectConnection(conn)
        }
        return null
    }

    private fun isAllowedHttpsUrl(rawUrl: String): Boolean {
        return try {
            val url = URL(rawUrl)
            if (!url.protocol.equals("https", ignoreCase = true)) return false
            val host = url.host.lowercase(Locale.ROOT)
            host == "huggingface.co" ||
                host.endsWith(".huggingface.co") ||
                host.endsWith(".hf.co") ||
                host.endsWith(".cloudfront.net") ||
                host.endsWith(".xethub.hf.co")
        } catch (_: Throwable) {
            false
        }
    }

    private fun isWifiConnected(ctx: Context): Boolean {
        return try {
            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val network = cm.activeNetwork ?: return false
                val caps = cm.getNetworkCapabilities(network) ?: return false
                caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
            } else {
                @Suppress("DEPRECATION")
                cm.activeNetworkInfo?.let { it.isConnected && it.type == ConnectivityManager.TYPE_WIFI } == true
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun computeSha256Hex(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(DOWNLOAD_BUFFER_BYTES)
        FileInputStream(file).use { input ->
            while (true) {
                val read = input.read(buffer)
                if (read == -1) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private fun readManifest(ctx: Context): JSONObject? {
        val file = resolvePrivateFile(ctx, MANIFEST_FILENAME)
        if (!file.exists()) return null
        return try {
            JSONObject(file.readText(Charsets.UTF_8))
        } catch (_: Throwable) {
            null
        }
    }

    private fun writeManifest(ctx: Context, json: JSONObject) {
        val file = resolvePrivateFile(ctx, MANIFEST_FILENAME)
        val tmp = resolvePrivateFile(ctx, "$MANIFEST_FILENAME.tmp")
        tmp.writeText(json.toString(2), Charsets.UTF_8)
        tmp.renameTo(file)
    }

    private fun updateManifestField(ctx: Context, updater: (JSONObject) -> Unit) {
        val current = readManifest(ctx) ?: JSONObject()
        updater(current)
        writeManifest(ctx, current)
    }

    private fun deleteManifest(ctx: Context) {
        val file = resolvePrivateFile(ctx, MANIFEST_FILENAME)
        val tmp = resolvePrivateFile(ctx, "$MANIFEST_FILENAME.tmp")
        if (file.exists()) file.delete()
        if (tmp.exists()) tmp.delete()
    }

    private fun isInstalledModelValid(ctx: Context, modelFile: File): Boolean {
        if (!modelFile.exists() || !modelFile.isFile) return false
        if (modelFile.length() != DEFAULT_EXPECTED_SIZE_BYTES) return false
        if (!isReadableNonZeroHeader(modelFile)) return false
        val manifest = readManifest(ctx) ?: return false
        val recordedSha = manifest.optString("sha256", "")
        return recordedSha.equals(DEFAULT_EXPECTED_SHA256, ignoreCase = true)
    }

    private fun emitDownloadProgress(
        ctx: Context,
        downloadedBytes: Long,
        totalBytes: Long,
        bytesPerSecond: Long
    ) {
        val percent = if (totalBytes > 0L) {
            ((downloadedBytes.toDouble() / totalBytes.toDouble()) * 100.0).coerceIn(0.0, 100.0)
        } else 0.0
        val payload = JSObject().apply {
            put("state", downloadState)
            put("downloadedBytes", downloadedBytes)
            put("totalBytes", totalBytes)
            put("percent", percent)
            put("bytesPerSecond", bytesPerSecond)
            put("errorCode", downloadErrorCode ?: JSObject.NULL)
            put("errorMessage", downloadErrorMessage ?: JSObject.NULL)
        }
        notifyListeners("llmDownloadProgress", payload)
    }

    private fun emitStatus(ctx: Context) {
        notifyListeners("llmStatus", buildStatusObject(ctx))
    }

    private fun handleMemoryPressure(code: String, message: String) {
        val ctx = context
        pluginScope.launch {
            engineMutex.withLock {
                cancelActiveGenerationInternal(ctx, emitEvent = true)
                closeEngineLocked()
                lastErrorCode = code
                lastErrorMessage = message
                if (ctx != null) setState("error", ctx) else currentState = "error"
            }
        }
    }

    private fun cancelActiveGenerationInternal(ctx: Context?, emitEvent: Boolean) {
        val reqId = activeRequestId
        val conv = activeConversation
        val job = activeGenerationJob
        activeConversation = null
        activeGenerationJob = null
        activeRequestId = null

        if (conv != null) {
            try { conv.cancelProcess() } catch (_: Throwable) {}
            closeConversationSafely(conv)
        }
        job?.cancel()

        if (emitEvent && reqId != null) {
            notifyListeners(
                "llmToken",
                JSObject().apply {
                    put("requestId", reqId)
                    put("token", "")
                    put("done", true)
                    put("cancelled", true)
                }
            )
        }
        if (currentState == "generating" && ctx != null) {
            setState(if (engine != null) "ready" else "unloaded", ctx)
        }
    }

    private fun closeEngineLocked() {
        val conv = activeConversation
        activeConversation = null
        closeConversationSafely(conv)
        val existing = engine
        engine = null
        activeBackend = "none"
        loadedModelFile = null
        loadedAtIso = null
        if (existing != null) {
            try { existing.close() } catch (_: Throwable) {}
        }
    }

    private fun closeConversationSafely(conv: Conversation?) {
        if (conv == null) return
        try { conv.close() } catch (_: Throwable) {}
    }

    private data class EngineInitResult(
        val engine: Engine?,
        val backendName: String,
        val errorCode: String? = null,
        val errorMessage: String? = null
    )

    private fun tryInitializeEngine(
        modelFile: File,
        cacheDir: File,
        preferGpu: Boolean
    ): EngineInitResult {
        if (preferGpu) {
            try {
                val gpuEngine = Engine(
                    EngineConfig(
                        modelPath = modelFile.absolutePath,
                        backend = Backend.GPU(),
                        cacheDir = cacheDir.absolutePath
                    )
                )
                gpuEngine.initialize()
                return EngineInitResult(gpuEngine, "gpu")
            } catch (_: Throwable) {
            }
        }
        return try {
            val cpuEngine = Engine(
                EngineConfig(
                    modelPath = modelFile.absolutePath,
                    backend = Backend.CPU(),
                    cacheDir = cacheDir.absolutePath
                )
            )
            cpuEngine.initialize()
            EngineInitResult(cpuEngine, "cpu")
        } catch (_: OutOfMemoryError) {
            EngineInitResult(null, "none", "OUT_OF_MEMORY", "Nicht genügend Arbeitsspeicher zum Initialisieren des lokalen Modells.")
        } catch (ex: Throwable) {
            EngineInitResult(null, "none", "INIT_FAILED", mapSafeErrorMessage(ex))
        }
    }

    private fun validateEnvironmentAndModel(ctx: Context, modelFile: File): Pair<String, String>? {
        if (!isArm64Device()) {
            return "UNSUPPORTED_ABI" to "Dieses Gerät nutzt keine 64-Bit-ARM-Architektur (arm64-v8a). Alle übrigen App-Funktionen funktionieren normal."
        }
        if (isThermalCritical(readThermalStatus(ctx))) {
            return "THERMAL_THROTTLING" to "Das Smartphone ist momentan zu warm. Bitte kurz abkühlen lassen."
        }
        if (!modelFile.name.lowercase(Locale.ROOT).endsWith(".litertlm")) {
            return "UNSUPPORTED_FORMAT" to "Ungültiges Modellformat. Erwartet wird eine .litertlm-Datei."
        }
        if (!modelFile.exists() || !modelFile.isFile) {
            return "MODEL_NOT_INSTALLED" to "Es ist noch kein lokales KI-Modell im privaten App-Speicher installiert."
        }
        if (!isInstalledModelValid(ctx, modelFile)) {
            return "INVALID_MODEL_FILE" to "Die installierte Modelldatei ist unvollständig oder beschädigt. Bitte erneut herunterladen."
        }
        val mem = readMemoryInfo(ctx)
        if (mem.totalRamMb in 1 until MIN_TOTAL_RAM_MB) {
            return "INSUFFICIENT_RAM" to "Dieses Gerät verfügt über ${mem.totalRamMb} MB RAM (empfohlen mindestens ${MIN_TOTAL_RAM_MB} MB)."
        }
        if (mem.lowMemory || mem.availableRamMb in 1 until MIN_AVAILABLE_RAM_MB) {
            return "INSUFFICIENT_RAM" to "Momentan ist zu wenig freier Arbeitsspeicher verfügbar (${mem.availableRamMb} MB frei)."
        }
        val freeStorageMb = readFreeInternalStorageBytes(ctx) / (1024L * 1024L)
        if (freeStorageMb in 1 until MIN_FREE_STORAGE_MB) {
            return "INSUFFICIENT_STORAGE" to "Zu wenig freier interner Speicher für den Modell-Cache (${freeStorageMb} MB frei)."
        }
        return null
    }

    private fun isReadableNonZeroHeader(file: File): Boolean {
        return try {
            FileInputStream(file).use { input ->
                val header = ByteArray(16)
                input.read(header) == header.size && header.any { it.toInt() != 0 }
            }
        } catch (_: Throwable) {
            false
        }
    }

    private fun sanitizeModelFileName(raw: String?): String {
        val candidate = raw?.trim().orEmpty()
        if (candidate.isEmpty() || candidate.contains("/") || candidate.contains("\\") || candidate.contains("..")) {
            return DEFAULT_MODEL_FILENAME
        }
        return candidate
    }

    private fun resolvePrivateFile(ctx: Context, fileName: String): File {
        val dir = File(ctx.filesDir, MODELS_SUBDIR)
        if (!dir.exists()) dir.mkdirs()
        val safeName = sanitizeModelFileName(fileName)
        val resolved = File(dir, safeName).canonicalFile
        val canonicalDir = dir.canonicalFile
        return if (resolved.path.startsWith(canonicalDir.path + File.separator)) {
            resolved
        } else {
            File(canonicalDir, DEFAULT_MODEL_FILENAME)
        }
    }

    private fun directorySizeBytes(dir: File): Long {
        if (!dir.exists()) return 0L
        var total = 0L
        dir.walkTopDown().forEach { f ->
            if (f.isFile) total += f.length()
        }
        return total
    }

    private fun setState(next: String, ctx: Context) {
        currentState = next
        emitStatus(ctx)
    }

    private fun buildStatusObject(ctx: Context): JSObject {
        val modelFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME)
        val partFile = resolvePrivateFile(ctx, DEFAULT_MODEL_FILENAME + PARTIAL_SUFFIX)
        val cacheDir = File(ctx.cacheDir, CACHE_SUBDIR)
        val manifest = readManifest(ctx)

        val fileExists = modelFile.exists() && modelFile.isFile
        val fileSize = if (fileExists) modelFile.length() else 0L
        val partialBytes = if (partFile.exists() && partFile.isFile) partFile.length() else 0L
        val modelValid = fileExists && isInstalledModelValid(ctx, modelFile)
        val cacheSize = directorySizeBytes(cacheDir)
        val totalStorageUsed = fileSize + partialBytes + cacheSize

        val effectiveDownloaded = when {
            modelValid -> fileSize
            downloadState == "downloading" || downloadState == "verifying" -> currentDownloadedBytes
            else -> partialBytes
        }
        val effectiveDownloadState = when {
            downloadState == "downloading" || downloadState == "verifying" -> downloadState
            modelValid -> "completed"
            partialBytes > 0L -> if (downloadState == "error") "error" else "paused"
            else -> if (downloadState == "error") "error" else "idle"
        }
        val percent = if (DEFAULT_EXPECTED_SIZE_BYTES > 0L) {
            ((effectiveDownloaded.toDouble() / DEFAULT_EXPECTED_SIZE_BYTES.toDouble()) * 100.0).coerceIn(0.0, 100.0)
        } else 0.0

        val mem = readMemoryInfo(ctx)
        val freeStorageMb = readFreeInternalStorageBytes(ctx) / (1024L * 1024L)
        val isArm64 = isArm64Device()
        val thermal = readThermalStatus(ctx)
        val abis = JSArray().apply { Build.SUPPORTED_ABIS?.forEach { put(it) } }
        val compatible = isArm64 &&
            (mem.totalRamMb == 0L || mem.totalRamMb >= MIN_TOTAL_RAM_MB) &&
            !isThermalCritical(thermal)

        return JSObject().apply {
            put("platform", "android")
            put("state", currentState)
            put("runtimeName", RUNTIME_NAME)
            put("runtimeVersion", RUNTIME_VERSION)
            put("modelId", DEFAULT_MODEL_ID)
            put("modelName", DEFAULT_MODEL_NAME)
            put("modelVersion", DEFAULT_MODEL_VERSION)
            put("quantization", DEFAULT_MODEL_QUANTIZATION)
            put("modelFileName", DEFAULT_MODEL_FILENAME)
            put("modelLicense", DEFAULT_MODEL_LICENSE)
            put("modelSourceUrl", DEFAULT_DOWNLOAD_URL)
            put("minAndroidLabel", DEFAULT_MIN_ANDROID_LABEL)
            put("expectedSizeBytes", DEFAULT_EXPECTED_SIZE_BYTES)
            put("expectedSha256", DEFAULT_EXPECTED_SHA256)
            put("modelInstalled", modelValid)
            put("modelFileCorrupt", fileExists && !modelValid)
            put("modelFileSizeBytes", fileSize)
            put("cacheSizeBytes", cacheSize)
            put("totalModelStorageBytes", totalStorageUsed)
            put("modelStorageScope", "app-private")
            put("modelPath", modelFile.absolutePath)
            put("activeBackend", activeBackend)
            put("downloadState", effectiveDownloadState)
            put("downloadedBytes", effectiveDownloaded)
            put("partialFileExists", partialBytes > 0L)
            put("downloadPercent", percent)
            put("wifiConnected", isWifiConnected(ctx))
            put("downloadErrorCode", downloadErrorCode ?: JSObject.NULL)
            put("downloadErrorMessage", downloadErrorMessage ?: JSObject.NULL)
            put("installedAt", manifest?.optString("installedAt", "")?.takeIf { it.isNotEmpty() } ?: JSObject.NULL)
            put("lastTestedAt", manifest?.optString("lastTestedAt", "")?.takeIf { it.isNotEmpty() } ?: JSObject.NULL)
            put("lastTestSummary", manifest?.optString("lastTestSummary", "")?.takeIf { it.isNotEmpty() } ?: JSObject.NULL)
            put("totalRamMb", mem.totalRamMb)
            put("availableRamMb", mem.availableRamMb)
            put("lowMemory", mem.lowMemory)
            put("freeStorageMb", freeStorageMb)
            put("supportedAbis", abis)
            put("isArm64", isArm64)
            put("isCompatible", compatible)
            put("thermalStatus", thermal)
            put("offlineReady", modelValid)
            put("loadedAt", loadedAtIso ?: JSObject.NULL)
            put("lastErrorCode", lastErrorCode ?: JSObject.NULL)
            put("lastErrorMessage", lastErrorMessage ?: JSObject.NULL)
        }
    }

    private data class MemorySnapshot(
        val totalRamMb: Long,
        val availableRamMb: Long,
        val lowMemory: Boolean
    )

    private fun readMemoryInfo(ctx: Context): MemorySnapshot {
        return try {
            val am = ctx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
                ?: return MemorySnapshot(0L, 0L, false)
            val info = ActivityManager.MemoryInfo()
            am.getMemoryInfo(info)
            MemorySnapshot(
                totalRamMb = info.totalMem / (1024L * 1024L),
                availableRamMb = info.availMem / (1024L * 1024L),
                lowMemory = info.lowMemory
            )
        } catch (_: Throwable) {
            MemorySnapshot(0L, 0L, false)
        }
    }

    private fun readFreeInternalStorageBytes(ctx: Context): Long {
        return try {
            val statFs = StatFs(ctx.filesDir.path)
            statFs.availableBlocksLong * statFs.blockSizeLong
        } catch (_: Throwable) {
            0L
        }
    }

    private fun isArm64Device(): Boolean {
        return Build.SUPPORTED_ABIS?.any { it.equals("arm64-v8a", ignoreCase = true) } == true
    }

    private fun readThermalStatus(ctx: Context): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return "unknown"
        return try {
            val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return "unknown"
            when (pm.currentThermalStatus) {
                PowerManager.THERMAL_STATUS_NONE -> "none"
                PowerManager.THERMAL_STATUS_LIGHT -> "light"
                PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
                PowerManager.THERMAL_STATUS_SEVERE -> "severe"
                PowerManager.THERMAL_STATUS_CRITICAL -> "critical"
                PowerManager.THERMAL_STATUS_EMERGENCY -> "emergency"
                PowerManager.THERMAL_STATUS_SHUTDOWN -> "shutdown"
                else -> "unknown"
            }
        } catch (_: Throwable) {
            "unknown"
        }
    }

    private fun isThermalCritical(status: String): Boolean {
        return status == "severe" || status == "critical" || status == "emergency" || status == "shutdown"
    }

    private fun formatMb(bytes: Long): Long = bytes / (1024L * 1024L)

    private fun mapSafeErrorMessage(ex: Throwable): String {
        val raw = ex.message.orEmpty().lowercase(Locale.ROOT)
        return when {
            raw.contains("out of memory") || raw.contains("oom") ->
                "Nicht genügend Arbeitsspeicher für das lokale KI-Modell."
            raw.contains("format") || raw.contains("magic") || raw.contains("corrupt") || raw.contains("flatbuffer") ->
                "Die Modelldatei hat ein nicht unterstütztes oder beschädigtes Format."
            raw.contains("permission") || raw.contains("eacces") ->
                "Kein Lesezugriff auf das private Modellverzeichnis."
            raw.contains("no space") || raw.contains("enospc") ->
                "Nicht genügend freier interner Speicher."
            raw.contains("timeout") || raw.contains("unable to resolve") || raw.contains("connection") ->
                "Netzwerkverbindung unterbrochen. Der Download kann später fortgesetzt werden."
            else ->
                "Die lokale KI-Runtime hat einen Fehler gemeldet. Alle übrigen App-Funktionen bleiben normal nutzbar."
        }
    }

    private fun formatIsoNow(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }
}
