package com.foroscreation.ai.ui.screens

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.foroscreation.ai.AppContainer
import com.foroscreation.ai.ai.llm.LlmEngineState
import com.foroscreation.ai.ai.llm.LlmLoadConfig
import com.foroscreation.ai.data.db.DownloadTaskEntity
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.data.prefs.AppSettings
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.models.ModelCatalog
import com.foroscreation.ai.models.ModelCatalogEntry
import com.foroscreation.ai.models.ModelCompatibilityEvaluator
import com.foroscreation.ai.models.ModelCompatibilityReport
import com.foroscreation.ai.models.ModelDownloadWorker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.util.UUID

class ModelsViewModel(
    application: Application,
    private val container: AppContainer,
) : AndroidViewModel(application) {

    private val workManager = WorkManager.getInstance(application)

    private val _hardware = MutableStateFlow(container.capabilityManager.inspectHardware())
    val hardware: StateFlow<DeviceHardwareProfile> = _hardware.asStateFlow()

    private val _notice = MutableStateFlow<String?>(null)
    val notice: StateFlow<String?> = _notice.asStateFlow()

    val installedModels: StateFlow<List<InstalledModelEntity>> = container.repository.installedModels
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val downloads: StateFlow<List<DownloadTaskEntity>> = container.repository.downloadTasks
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val settings: StateFlow<AppSettings> = container.settingsRepository.settingsFlow
        .stateIn(viewModelScope, SharingStarted.Eagerly, AppSettings())

    val llmState: StateFlow<LlmEngineState> = container.llmEngine.state

    val catalogReports: StateFlow<List<ModelCompatibilityReport>> = combine(
        _hardware,
        installedModels,
    ) { hw, installed ->
        val ids = installed.map { it.modelId }.toSet()
        ModelCompatibilityEvaluator.evaluateCatalog(ModelCatalog.allEntries(), hw, ids)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    fun refreshHardware() {
        _hardware.value = container.capabilityManager.inspectHardware()
    }

    fun dismissNotice() {
        _notice.value = null
    }

    fun startConfirmedDownload(entry: ModelCatalogEntry, customUrl: String, licenseAccepted: Boolean) {
        if (!licenseAccepted) {
            _notice.value = "You must confirm the model license terms before downloading."
            return
        }
        val targetUrl = customUrl.trim().ifBlank { entry.defaultDownloadUrl }
        if (!targetUrl.startsWith("https://", ignoreCase = true)) {
            _notice.value = "Provide a valid HTTPS model download URL or side-load a local file."
            return
        }

        refreshHardware()
        val report = ModelCompatibilityEvaluator.evaluate(entry, _hardware.value, alreadyInstalled = false)
        if (!report.canRunOnDevice) {
            _notice.value = "Blocked incompatible download: ${report.reason}"
            return
        }

        val networkType = if (settings.value.requireWifiForModelDownloads) {
            NetworkType.UNMETERED
        } else {
            NetworkType.CONNECTED
        }

        val input = Data.Builder()
            .putString(ModelDownloadWorker.KEY_MODEL_ID, entry.id)
            .putString(ModelDownloadWorker.KEY_DOWNLOAD_URL, targetUrl)
            .build()

        val request = OneTimeWorkRequestBuilder<ModelDownloadWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(networkType).build())
            .setInputData(input)
            .addTag("model_${entry.id}")
            .build()

        workManager.enqueueUniqueWork(
            "download_${entry.id}",
            ExistingWorkPolicy.KEEP,
            request,
        )
        _notice.value = "Queued ${entry.name} download. Check Downloads for live progress."
    }

    fun cancelDownload(workId: String) {
        runCatching { UUID.fromString(workId) }.getOrNull()?.let { uuid ->
            workManager.cancelWorkById(uuid)
        }
    }

    fun clearFinishedDownloads() {
        viewModelScope.launch {
            container.repository.clearFinishedDownloads()
        }
    }

    fun importOfflineModel(uri: Uri, entry: ModelCatalogEntry, licenseAccepted: Boolean) {
        viewModelScope.launch {
            refreshHardware()
            val report = ModelCompatibilityEvaluator.evaluate(entry, _hardware.value, alreadyInstalled = false)
            if (!report.canRunOnDevice) {
                _notice.value = "Cannot install incompatible model: ${report.reason}"
                return@launch
            }
            container.modelStorageManager.importLocalModelUri(uri, entry, licenseAccepted)
                .onSuccess { installed ->
                    val check = container.integrationValidator.validateInstalledModel(installed.modelId)
                    _notice.value = if (check.validationPassed) {
                        "Installed & verified ${installed.name} (${check.inferenceTimeMs}ms)."
                    } else {
                        "Installed ${installed.name}, test warning: ${check.errorMessage}"
                    }
                }
                .onFailure { err ->
                    _notice.value = err.message ?: "Offline import failed."
                }
        }
    }

    fun loadLlmModel(installed: InstalledModelEntity) {
        viewModelScope.launch {
            refreshHardware()
            val entry = ModelCatalog.findById(installed.modelId)
            if (entry != null) {
                val report = ModelCompatibilityEvaluator.evaluate(entry, _hardware.value, alreadyInstalled = true)
                if (!report.canRunOnDevice) {
                    _notice.value = "Prevented incompatible model load: ${report.reason}"
                    return@launch
                }
            }
            val cfg = LlmLoadConfig(
                modelId = installed.modelId,
                modelName = installed.name,
                modelPath = installed.localFilePath,
                maxTokens = settings.value.maxTokens,
                topK = settings.value.topK,
                temperature = settings.value.temperature,
                preferGpu = settings.value.preferGpuWhenCompatible,
            )
            container.llmEngine.loadModel(cfg)
                .onSuccess {
                    container.settingsRepository.setActiveLlmModelId(installed.modelId)
                    _notice.value = "Loaded ${installed.name} into memory."
                }
                .onFailure { err ->
                    _notice.value = err.message ?: "Model load failed."
                }
        }
    }

    fun unloadLlmModel() {
        viewModelScope.launch {
            container.llmEngine.unloadModel()
            _notice.value = "Unloaded active language model from RAM."
        }
    }

    fun removeInstalledModel(modelId: String) {
        viewModelScope.launch {
            val active = (llmState.value as? LlmEngineState.Ready)?.modelId
            if (active == modelId) {
                container.llmEngine.unloadModel()
            }
            container.modelStorageManager.removeModel(modelId)
            if (settings.value.activeLlmModelId == modelId) {
                container.settingsRepository.setActiveLlmModelId(null)
            }
            _notice.value = "Removed model package from private device storage."
        }
    }

    class Factory(
        private val application: Application,
        private val container: AppContainer,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return ModelsViewModel(application, container) as T
        }
    }
}
