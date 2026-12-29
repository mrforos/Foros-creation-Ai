package com.foroscreation.ai.ai.llm

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow

sealed interface LlmEngineState {
    data object Unloaded : LlmEngineState
    data class Loading(val modelName: String) : LlmEngineState
    data class Ready(
        val modelId: String,
        val modelName: String,
        val backendLabel: String,
    ) : LlmEngineState

    data class Generating(
        val modelId: String,
        val modelName: String,
    ) : LlmEngineState

    data class Error(
        val message: String,
        val modelId: String? = null,
    ) : LlmEngineState
}

sealed interface LlmStreamEvent {
    data class Token(val chunk: String) : LlmStreamEvent
    data class Completed(val fullText: String, val elapsedMillis: Long) : LlmStreamEvent
    data class Failed(val reason: String) : LlmStreamEvent
    data object Cancelled : LlmStreamEvent
}

data class LlmLoadConfig(
    val modelId: String,
    val modelName: String,
    val modelPath: String,
    val maxTokens: Int,
    val topK: Int,
    val temperature: Float,
    val preferGpu: Boolean,
)

interface OnDeviceLlmEngine {
    val state: StateFlow<LlmEngineState>

    suspend fun loadModel(config: LlmLoadConfig): Result<Unit>

    fun generateStream(
        prompt: String,
        maxTokens: Int,
        topK: Int,
        temperature: Float,
    ): Flow<LlmStreamEvent>

    fun cancelGeneration()

    suspend fun unloadModel()
}
