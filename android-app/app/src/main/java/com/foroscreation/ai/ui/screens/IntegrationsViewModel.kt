package com.foroscreation.ai.ui.screens

import android.app.Application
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
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.data.db.IntegrationVerificationEntity
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.integrations.OptionalCloudState
import com.foroscreation.ai.integrations.ServiceDescriptor
import com.foroscreation.ai.models.DiscoveryResult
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

class IntegrationsViewModel(
    application: Application,
    private val container: AppContainer,
) : AndroidViewModel(application) {

    private val workManager = WorkManager.getInstance(application)

    private val _hardware = MutableStateFlow(container.capabilityManager.inspectHardware())
    val hardware: StateFlow<DeviceHardwareProfile> = _hardware.asStateFlow()

    private val _catalogTick = MutableStateFlow(0)
    private val _isDiscovering = MutableStateFlow(false)
    val isDiscovering: StateFlow<Boolean> = _isDiscovering.asStateFlow()

    private val _testingTargetId = MutableStateFlow<String?>(null)
    val testingTargetId: StateFlow<String?> = _testingTargetId.asStateFlow()

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private val _discoverySummary = MutableStateFlow<DiscoveryResult?>(null)
    val discoverySummary: StateFlow<DiscoveryResult?> = _discoverySummary.asStateFlow()

    val services: List<ServiceDescriptor> = container.apiIntegrationManager.officialServices

    val cloudState: StateFlow<OptionalCloudState> = container.apiIntegrationManager.cloudStateFlow
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), OptionalCloudState())

    val installedModels: StateFlow<List<InstalledModelEntity>> = container.repository.installedModels
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val verifications: StateFlow<Map<String, IntegrationVerificationEntity>> = container.repository.verifications
        .combine(_catalogTick) { list, _ -> list.associateBy { it.integrationId } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyMap())

    val modelReports: StateFlow<List<ModelCompatibilityReport>> = combine(
        _hardware,
        installedModels,
        _catalogTick,
    ) { hw, installed, _ ->
        val ids = installed.map { it.modelId }.toSet()
        ModelCompatibilityEvaluator.evaluateCatalog(ModelCatalog.allEntries(), hw, ids)
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    fun dismissBanner() {
        _statusBanner.value = null
    }

    fun runLiveDiscovery() {
        if (_isDiscovering.value) return
        viewModelScope.launch {
            _isDiscovering.value = true
            _hardware.value = container.capabilityManager.inspectHardware()
            val result = container.discoveryEngine.discoverCompatibleModels(_hardware.value)
            ModelCatalog.registerDynamic(result.mergedCatalog)
            _catalogTick.value += 1
            _discoverySummary.value = result
            _statusBanner.value = if (result.warning != null) {
                result.warning
            } else {
                "Checked ${result.checkedSources.size} official repositories · ${result.newlyDiscoveredCount} new ONNX model(s) discovered."
            }
            _isDiscovering.value = false
        }
    }

    fun installModelConfirmed(entry: ModelCatalogEntry) {
        _hardware.value = container.capabilityManager.inspectHardware()
        val compat = ModelCompatibilityEvaluator.evaluate(entry, _hardware.value, alreadyInstalled = false)
        if (!compat.canRunOnDevice) {
            _statusBanner.value = "Blocked incompatible install: ${compat.reason}"
            return
        }
        val input = Data.Builder()
            .putString(ModelDownloadWorker.KEY_MODEL_ID, entry.id)
            .putString(ModelDownloadWorker.KEY_DOWNLOAD_URL, entry.defaultDownloadUrl)
            .build()
        val request = OneTimeWorkRequestBuilder<ModelDownloadWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setInputData(input)
            .build()
        workManager.enqueueUniqueWork("download_${entry.id}", ExistingWorkPolicy.KEEP, request)
        _statusBanner.value = "Started verified download for ${entry.name}. Validation test will run automatically when download finishes."
    }

    fun testModelIntegration(modelId: String) {
        viewModelScope.launch {
            _testingTargetId.value = modelId
            val record = container.integrationValidator.validateInstalledModel(modelId)
            _testingTargetId.value = null
            _statusBanner.value = if (record.validationPassed) {
                "Verified ${record.targetName}: ${record.outputSummary}"
            } else {
                "Validation failed for ${record.targetName}: ${record.errorMessage}"
            }
        }
    }

    fun removeInstalledModel(modelId: String) {
        viewModelScope.launch {
            container.modelStorageManager.removeModel(modelId)
            container.database.integrationVerificationDao().deleteById(modelId)
            _statusBanner.value = "Removed model package and cleared verification record."
        }
    }

    fun testService(serviceId: String) {
        viewModelScope.launch {
            _testingTargetId.value = serviceId
            val record = container.integrationValidator.validateServiceIntegration(serviceId)
            _testingTargetId.value = null
            _statusBanner.value = if (record.validationPassed) {
                "Verified ${record.targetName}: ${record.outputSummary}"
            } else {
                "${record.targetName}: ${record.errorMessage ?: record.outputSummary}"
            }
        }
    }

    fun connectHuggingFace(token: String, consentCloudUpload: Boolean) {
        viewModelScope.launch {
            container.apiIntegrationManager.saveHuggingFaceToken(token, consentCloudUpload)
                .onSuccess { account ->
                    container.integrationValidator.validateServiceIntegration("hf-inference-optional")
                    _statusBanner.value = "Connected Hugging Face ($account). Encrypted in Android Keystore."
                }
                .onFailure { err ->
                    _statusBanner.value = err.message ?: "Failed to verify Hugging Face token."
                }
        }
    }

    fun disconnectHuggingFace() {
        viewModelScope.launch {
            container.apiIntegrationManager.revokeHuggingFaceToken()
            container.database.integrationVerificationDao().deleteById("hf-inference-optional")
            _statusBanner.value = "Disconnected Hugging Face token and disabled cloud image editing."
        }
    }

    fun connectCustomWorker(url: String, token: String, consentEnabled: Boolean) {
        viewModelScope.launch {
            container.apiIntegrationManager.saveCustomWorkerConfig(url, token, consentEnabled)
                .onSuccess {
                    container.integrationValidator.validateServiceIntegration("self-hosted-worker-optional")
                    _statusBanner.value = "Saved self-hosted GPU worker configuration."
                }
                .onFailure { err ->
                    _statusBanner.value = err.message ?: "Invalid worker URL."
                }
        }
    }

    fun disconnectCustomWorker() {
        viewModelScope.launch {
            container.apiIntegrationManager.revokeCustomWorkerConfig()
            container.database.integrationVerificationDao().deleteById("self-hosted-worker-optional")
            _statusBanner.value = "Disconnected self-hosted GPU worker."
        }
    }

    class Factory(
        private val application: Application,
        private val container: AppContainer,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return IntegrationsViewModel(application, container) as T
        }
    }
}
