package com.foroscreation.ai.ui.screens

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.foroscreation.ai.AppContainer
import com.foroscreation.ai.ai.llm.LlmEngineState
import com.foroscreation.ai.ai.llm.LlmLoadConfig
import com.foroscreation.ai.ai.llm.LlmStreamEvent
import com.foroscreation.ai.data.db.ConversationEntity
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.data.db.MessageEntity
import com.foroscreation.ai.data.prefs.AppSettings
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.models.ModelCatalog
import com.foroscreation.ai.models.ModelCategory
import com.foroscreation.ai.models.ModelCompatibilityEvaluator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.UUID

data class ChatAttachmentPreview(
    val sourceUri: Uri,
    val cachedPath: String,
    val displayName: String,
)

@OptIn(ExperimentalCoroutinesApi::class)
class ChatViewModel(
    application: Application,
    private val container: AppContainer,
) : AndroidViewModel(application) {

    private val searchQuery = MutableStateFlow("")
    val searchQueryFlow: StateFlow<String> = searchQuery.asStateFlow()

    private val _activeConversationId = MutableStateFlow<String?>(null)
    val activeConversationId: StateFlow<String?> = _activeConversationId.asStateFlow()

    private val _pendingAttachment = MutableStateFlow<ChatAttachmentPreview?>(null)
    val pendingAttachment: StateFlow<ChatAttachmentPreview?> = _pendingAttachment.asStateFlow()

    private val _streamingContent = MutableStateFlow<String?>(null)
    val streamingContent: StateFlow<String?> = _streamingContent.asStateFlow()

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private val _hardwareProfile = MutableStateFlow(container.capabilityManager.inspectHardware())
    val hardwareProfile: StateFlow<DeviceHardwareProfile> = _hardwareProfile.asStateFlow()

    val settings: StateFlow<AppSettings> = container.settingsRepository.settingsFlow
        .stateIn(viewModelScope, SharingStarted.Eagerly, AppSettings())

    val conversations: StateFlow<List<ConversationEntity>> = container.repository
        .searchConversations(searchQuery)
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val installedModels: StateFlow<List<InstalledModelEntity>> = container.repository.installedModels
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val llmState: StateFlow<LlmEngineState> = container.llmEngine.state

    val messages: StateFlow<List<MessageEntity>> = _activeConversationId
        .flatMapLatest { convId ->
            if (convId == null) flowOf(emptyList()) else container.repository.observeMessages(convId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val isLocalVoiceSupported: Boolean
        get() = container.speechInputHelper.isLocalVoiceAvailable()

    private var generationJob: Job? = null

    fun refreshHardware() {
        _hardwareProfile.value = container.capabilityManager.inspectHardware()
    }

    fun updateSearchQuery(query: String) {
        searchQuery.value = query
    }

    fun selectConversation(id: String) {
        if (generationJob?.isActive == true) stopGeneration()
        _activeConversationId.value = id
    }

    fun startNewChat() {
        if (generationJob?.isActive == true) stopGeneration()
        _activeConversationId.value = null
        _pendingAttachment.value = null
        _statusBanner.value = null
    }

    fun renameConversation(id: String, newTitle: String) {
        viewModelScope.launch {
            container.repository.renameConversation(id, newTitle)
        }
    }

    fun deleteConversation(id: String) {
        viewModelScope.launch {
            container.repository.deleteConversation(id)
            if (_activeConversationId.value == id) {
                _activeConversationId.value = null
            }
        }
    }

    fun attachImageFromUri(uri: Uri, displayName: String) {
        viewModelScope.launch {
            val cached = withContext(Dispatchers.IO) {
                val dir = File(getApplication<Application>().filesDir, "chat_attachments").apply {
                    if (!exists()) mkdirs()
                }
                val dest = File(dir, "att_${System.currentTimeMillis()}.jpg")
                getApplication<Application>().contentResolver.openInputStream(uri)?.use { input ->
                    dest.outputStream().use { out -> input.copyTo(out) }
                }
                dest
            }
            if (cached.exists() && cached.length() > 0L) {
                _pendingAttachment.value = ChatAttachmentPreview(
                    sourceUri = uri,
                    cachedPath = cached.absolutePath,
                    displayName = displayName,
                )
            } else {
                _statusBanner.value = "Could not read attached image."
            }
        }
    }

    fun clearAttachment() {
        _pendingAttachment.value = null
    }

    fun dismissBanner() {
        _statusBanner.value = null
    }

    fun reportStatus(message: String) {
        _statusBanner.value = message
    }

    fun loadSavedOrRecommendedModel() {
        viewModelScope.launch {
            refreshHardware()
            val hw = _hardwareProfile.value
            val installedLlms = installedModels.value.filter { it.category == ModelCategory.LLM_CHAT.name }
            val chosen = installedLlms.firstOrNull { it.modelId == settings.value.activeLlmModelId }
                ?: installedLlms.firstOrNull()
            if (chosen == null) {
                _statusBanner.value = "No on-device chat model is installed yet. Open AI Models to install one."
                return@launch
            }

            val catalogEntry = ModelCatalog.findById(chosen.modelId)
            if (catalogEntry != null) {
                val report = ModelCompatibilityEvaluator.evaluate(catalogEntry, hw, alreadyInstalled = true)
                if (!report.canRunOnDevice) {
                    _statusBanner.value = report.reason
                    return@launch
                }
            }

            val cfg = LlmLoadConfig(
                modelId = chosen.modelId,
                modelName = chosen.name,
                modelPath = chosen.localFilePath,
                maxTokens = settings.value.maxTokens,
                topK = settings.value.topK,
                temperature = settings.value.temperature,
                preferGpu = settings.value.preferGpuWhenCompatible,
            )
            container.llmEngine.loadModel(cfg).onSuccess {
                container.settingsRepository.setActiveLlmModelId(chosen.modelId)
                _statusBanner.value = null
            }.onFailure { err ->
                _statusBanner.value = err.message ?: "Failed to load model."
            }
        }
    }

    fun sendMessage(rawPrompt: String) {
        val text = rawPrompt.trim()
        val attachment = _pendingAttachment.value
        if (text.isEmpty() && attachment == null) return
        if (generationJob?.isActive == true) return

        generationJob = viewModelScope.launch {
            refreshHardware()
            val hw = _hardwareProfile.value
            val convId = _activeConversationId.value ?: container.repository.createConversation(
                title = text.ifEmpty { "Image Question" }.take(42),
                modelId = settings.value.activeLlmModelId,
            ).also { _activeConversationId.value = it.id }.id

            val userMsg = MessageEntity(
                id = UUID.randomUUID().toString(),
                conversationId = convId,
                role = "user",
                content = text.ifEmpty { "Attached an image." },
                attachmentImagePath = attachment?.cachedPath,
                createdAt = System.currentTimeMillis(),
            )
            container.repository.saveMessage(userMsg, updateTitleIfDefault = userMsg.content)
            _pendingAttachment.value = null

            // Auto-load saved model if needed
            if (llmState.value is LlmEngineState.Unloaded || llmState.value is LlmEngineState.Error) {
                val installedLlms = installedModels.value.filter { it.category == ModelCategory.LLM_CHAT.name }
                val candidate = installedLlms.firstOrNull { it.modelId == settings.value.activeLlmModelId }
                    ?: installedLlms.firstOrNull()
                if (candidate != null) {
                    val cfg = LlmLoadConfig(
                        modelId = candidate.modelId,
                        modelName = candidate.name,
                        modelPath = candidate.localFilePath,
                        maxTokens = settings.value.maxTokens,
                        topK = settings.value.topK,
                        temperature = settings.value.temperature,
                        preferGpu = settings.value.preferGpuWhenCompatible,
                    )
                    container.llmEngine.loadModel(cfg)
                }
            }

            runInferenceForConversation(convId, hw)
        }
    }

    fun regenerateLastResponse() {
        val convId = _activeConversationId.value ?: return
        if (generationJob?.isActive == true) return

        generationJob = viewModelScope.launch {
            refreshHardware()
            val snapshot = container.repository.getMessagesSnapshot(convId)
            val lastAssistant = snapshot.lastOrNull { it.role == "assistant" }
            if (lastAssistant != null) {
                container.repository.deleteMessageById(lastAssistant.id)
            }
            runInferenceForConversation(convId, _hardwareProfile.value)
        }
    }

    fun stopGeneration() {
        container.llmEngine.cancelGeneration()
        generationJob?.cancel()
        generationJob = null
        val partial = _streamingContent.value
        val convId = _activeConversationId.value
        _streamingContent.value = null
        if (!partial.isNullOrBlank() && convId != null) {
            viewModelScope.launch {
                container.repository.saveMessage(
                    MessageEntity(
                        id = UUID.randomUUID().toString(),
                        conversationId = convId,
                        role = "assistant",
                        content = "$partial\n\n_(Generation stopped by user)_",
                        modelName = (llmState.value as? LlmEngineState.Ready)?.modelName,
                        createdAt = System.currentTimeMillis(),
                    ),
                )
            }
        }
    }

    private suspend fun runInferenceForConversation(convId: String, hw: DeviceHardwareProfile) {
        val readyState = llmState.value as? LlmEngineState.Ready
        if (readyState == null) {
            val installedCount = installedModels.value.count { it.category == ModelCategory.LLM_CHAT.name }
            val notice = if (installedCount == 0) {
                "No local language model is installed yet.\n\n" +
                    "Go to **AI Models** in the sidebar to download or side-load a compatible MediaPipe model " +
                    "(e.g. SmolLM2 360M or Qwen 2.5 1.5B) based on your ${hw.totalRamMb} MB RAM."
            } else {
                val errText = (llmState.value as? LlmEngineState.Error)?.message
                    ?: "Local model could not be loaded on this hardware."
                "On-device inference unavailable: $errText"
            }
            container.repository.saveMessage(
                MessageEntity(
                    id = UUID.randomUUID().toString(),
                    conversationId = convId,
                    role = "assistant",
                    content = notice,
                    isError = true,
                    createdAt = System.currentTimeMillis(),
                ),
            )
            return
        }

        val history = container.repository.getMessagesSnapshot(convId).takeLast(8)
        val promptBuilder = StringBuilder()
        history.forEach { msg ->
            val label = if (msg.role == "user") "User" else "Assistant"
            promptBuilder.append("$label: ${msg.content}\n")
        }
        promptBuilder.append("Assistant:")

        val effectiveMaxTokens = if (settings.value.thermalThrottleEnabled) {
            container.capabilityManager.recommendedMaxTokens(hw, settings.value.maxTokens)
        } else {
            settings.value.maxTokens
        }

        _streamingContent.value = ""
        val sb = StringBuilder()
        var completedSaved = false

        container.llmEngine.generateStream(
            prompt = promptBuilder.toString(),
            maxTokens = effectiveMaxTokens,
            topK = settings.value.topK,
            temperature = settings.value.temperature,
        ).collect { event ->
            when (event) {
                is LlmStreamEvent.Token -> {
                    sb.append(event.chunk)
                    _streamingContent.value = sb.toString()
                }
                is LlmStreamEvent.Completed -> {
                    completedSaved = true
                    _streamingContent.value = null
                    val finalText = event.fullText.ifBlank { sb.toString() }.ifBlank { "(Empty model output)" }
                    container.repository.saveMessage(
                        MessageEntity(
                            id = UUID.randomUUID().toString(),
                            conversationId = convId,
                            role = "assistant",
                            content = finalText,
                            modelName = readyState.modelName,
                            inferenceMillis = event.elapsedMillis,
                            createdAt = System.currentTimeMillis(),
                        ),
                    )
                }
                is LlmStreamEvent.Failed -> {
                    completedSaved = true
                    _streamingContent.value = null
                    container.repository.saveMessage(
                        MessageEntity(
                            id = UUID.randomUUID().toString(),
                            conversationId = convId,
                            role = "assistant",
                            content = "Inference failed: ${event.reason}",
                            modelName = readyState.modelName,
                            isError = true,
                            createdAt = System.currentTimeMillis(),
                        ),
                    )
                }
                LlmStreamEvent.Cancelled -> {
                    _streamingContent.value = null
                }
            }
        }

        if (!completedSaved && sb.isNotEmpty()) {
            _streamingContent.value = null
            container.repository.saveMessage(
                MessageEntity(
                    id = UUID.randomUUID().toString(),
                    conversationId = convId,
                    role = "assistant",
                    content = sb.toString(),
                    modelName = readyState.modelName,
                    createdAt = System.currentTimeMillis(),
                ),
            )
        }
    }

    class Factory(
        private val application: Application,
        private val container: AppContainer,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return ChatViewModel(application, container) as T
        }
    }
}
