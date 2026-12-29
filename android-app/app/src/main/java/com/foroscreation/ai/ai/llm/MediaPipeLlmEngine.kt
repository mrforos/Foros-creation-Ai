package com.foroscreation.ai.ai.llm

import android.content.Context
import com.foroscreation.ai.hardware.DeviceCapabilityManager
import com.google.mediapipe.tasks.core.OutputHandler
import com.google.mediapipe.tasks.genai.llminference.LlmInference
import com.google.mediapipe.tasks.genai.llminference.LlmInferenceSession
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class MediaPipeLlmEngine(
    private val context: Context,
    private val capabilityManager: DeviceCapabilityManager,
) : OnDeviceLlmEngine {

    private val stateFlow = MutableStateFlow<LlmEngineState>(LlmEngineState.Unloaded)
    override val state: StateFlow<LlmEngineState> = stateFlow.asStateFlow()

    private val mutex = Mutex()
    private val workerExecutor = Executors.newSingleThreadExecutor()

    private var inference: LlmInference? = null
    private var loadedConfig: LlmLoadConfig? = null

    @Volatile
    private var currentSession: LlmInferenceSession? = null

    @Volatile
    private var chunkListener: ((String, Boolean) -> Unit)? = null

    @Volatile
    private var failureListener: ((String) -> Unit)? = null

    private val stopped = AtomicBoolean(false)

    override suspend fun loadModel(config: LlmLoadConfig): Result<Unit> = withContext(Dispatchers.IO) {
        mutex.withLock {
            runCatching {
                val file = File(config.modelPath)
                require(file.exists() && file.isFile && file.length() > 1024L) {
                    "Local model file missing: ${file.name}."
                }
                val profile = capabilityManager.inspectHardware()
                if (profile.isLowMemorySystem || profile.availableRamMb < 450L) {
                    error("Low memory (${profile.availableRamMb} MB available). Cannot load ${config.modelName}.")
                }

                closeLoadedResources()
                stateFlow.value = LlmEngineState.Loading(config.modelName)

                val cappedTokens = capabilityManager.recommendedMaxTokens(profile, config.maxTokens)
                val options = LlmInference.LlmInferenceOptions.builder()
                    .setModelPath(file.absolutePath)
                    .setMaxTokens(cappedTokens)
                    .setMaxTopK(config.topK.coerceIn(1, 100))
                    .setResultListener(
                        OutputHandler.ProgressListener<String> { partial, finished ->
                            chunkListener?.invoke(partial, finished)
                        },
                    )
                    .setErrorListener { ex ->
                        failureListener?.invoke(ex.message ?: "LLM inference error")
                    }
                    .build()

                inference = LlmInference.createFromOptions(context.applicationContext, options)
                loadedConfig = config
                val delegateLabel = if (config.preferGpu && profile.gpuDelegateSupported) {
                    "MediaPipe GenAI (GPU)"
                } else {
                    "MediaPipe GenAI (CPU)"
                }
                stateFlow.value = LlmEngineState.Ready(
                    modelId = config.modelId,
                    modelName = config.modelName,
                    backendLabel = delegateLabel,
                )
            }.onFailure { err ->
                closeLoadedResources()
                stateFlow.value = LlmEngineState.Error(
                    message = err.message ?: "Unable to initialize model runtime.",
                    modelId = config.modelId,
                )
            }
        }
    }

    override fun generateStream(
        prompt: String,
        maxTokens: Int,
        topK: Int,
        temperature: Float,
    ): Flow<LlmStreamEvent> = callbackFlow {
        val engine = inference
        val config = loadedConfig
        if (engine == null || config == null) {
            trySend(LlmStreamEvent.Failed("No on-device language model is loaded. Install and load one in AI Models."))
            close()
            return@callbackFlow
        }

        val profile = capabilityManager.inspectHardware()
        if (profile.isLowMemorySystem) {
            trySend(LlmStreamEvent.Failed("Low memory warning active (${profile.availableRamMb} MB free). Generation halted safely."))
            close()
            return@callbackFlow
        }

        stopped.set(false)
        val t0 = System.currentTimeMillis()
        val accumulated = StringBuilder()
        stateFlow.value = LlmEngineState.Generating(config.modelId, config.modelName)

        chunkListener = { piece, done ->
            if (!stopped.get()) {
                if (piece.isNotEmpty()) {
                    accumulated.append(piece)
                    trySend(LlmStreamEvent.Token(piece))
                }
                if (done) {
                    val elapsed = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
                    trySend(LlmStreamEvent.Completed(accumulated.toString(), elapsed))
                    close()
                }
            }
        }
        failureListener = { msg ->
            if (!stopped.get()) {
                trySend(LlmStreamEvent.Failed(msg))
            }
            close()
        }

        val task = workerExecutor.submit {
            try {
                val sOpts = LlmInferenceSession.LlmInferenceSessionOptions.builder()
                    .setTopK(topK.coerceIn(1, 100))
                    .setTemperature(temperature.coerceIn(0f, 1.5f))
                    .setRandomSeed(42)
                    .build()
                val session = LlmInferenceSession.createFromOptions(engine, sOpts)
                currentSession = session
                session.addQueryChunk(prompt)
                val fullText = session.generateResponseAsync().get()
                if (stopped.get()) {
                    trySend(LlmStreamEvent.Cancelled)
                } else if (accumulated.isEmpty() && !fullText.isNullOrBlank()) {
                    accumulated.append(fullText)
                    trySend(LlmStreamEvent.Token(fullText))
                    val elapsed = (System.currentTimeMillis() - t0).coerceAtLeast(1L)
                    trySend(LlmStreamEvent.Completed(accumulated.toString(), elapsed))
                }
            } catch (t: Throwable) {
                if (stopped.get()) {
                    trySend(LlmStreamEvent.Cancelled)
                } else {
                    trySend(LlmStreamEvent.Failed(t.message ?: "Local inference aborted."))
                }
            } finally {
                runCatching { currentSession?.close() }
                currentSession = null
                chunkListener = null
                failureListener = null
                val cfg = loadedConfig
                if (inference != null && cfg != null) {
                    stateFlow.value = LlmEngineState.Ready(cfg.modelId, cfg.modelName, "MediaPipe GenAI")
                }
                close()
            }
        }

        awaitClose {
            stopped.set(true)
            task.cancel(true)
            chunkListener = null
            failureListener = null
        }
    }

    override fun cancelGeneration() {
        stopped.set(true)
        runCatching { currentSession?.close() }
        currentSession = null
    }

    override suspend fun unloadModel() = withContext(Dispatchers.IO) {
        mutex.withLock {
            cancelGeneration()
            closeLoadedResources()
            stateFlow.value = LlmEngineState.Unloaded
        }
    }

    private fun closeLoadedResources() {
        runCatching { currentSession?.close() }
        currentSession = null
        runCatching { inference?.close() }
        inference = null
        loadedConfig = null
    }
}
