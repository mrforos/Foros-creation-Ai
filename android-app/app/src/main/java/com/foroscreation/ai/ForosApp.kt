package com.foroscreation.ai

import android.app.Application
import android.content.ComponentCallbacks2
import androidx.work.Configuration
import com.foroscreation.ai.ai.image.ImageProcessingEngine
import com.foroscreation.ai.ai.llm.MediaPipeLlmEngine
import com.foroscreation.ai.ai.llm.OnDeviceLlmEngine
import com.foroscreation.ai.ai.llm.SpeechInputHelper
import com.foroscreation.ai.data.db.ForosDatabase
import com.foroscreation.ai.data.prefs.SettingsRepository
import com.foroscreation.ai.data.repository.ForosRepository
import com.foroscreation.ai.hardware.DeviceCapabilityManager
import com.foroscreation.ai.integrations.ApiIntegrationManager
import com.foroscreation.ai.models.IntegrationValidator
import com.foroscreation.ai.models.ModelDiscoveryEngine
import com.foroscreation.ai.models.ModelStorageManager
import com.foroscreation.ai.terminal.LocalRuntimeManager
import com.foroscreation.ai.terminal.LocalTerminalEngine
import com.foroscreation.ai.terminal.RhinoSandboxExecutor
import com.foroscreation.ai.terminal.TerminalWorkspaceManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

class AppContainer(application: Application) {
    val database: ForosDatabase = ForosDatabase.build(application)
    val settingsRepository: SettingsRepository = SettingsRepository(application)
    val capabilityManager: DeviceCapabilityManager = DeviceCapabilityManager(application)
    val modelStorageManager: ModelStorageManager = ModelStorageManager(application, database)
    val apiIntegrationManager: ApiIntegrationManager = ApiIntegrationManager(application)
    val discoveryEngine: ModelDiscoveryEngine = ModelDiscoveryEngine()
    val repository: ForosRepository = ForosRepository(database, settingsRepository, modelStorageManager)
    val llmEngine: OnDeviceLlmEngine = MediaPipeLlmEngine(application, capabilityManager)
    val imageEngine: ImageProcessingEngine = ImageProcessingEngine(
        context = application,
        db = database,
        capabilityManager = capabilityManager,
        modelStorageManager = modelStorageManager,
        apiManager = apiIntegrationManager,
    )
    val integrationValidator: IntegrationValidator = IntegrationValidator(
        db = database,
        capabilityManager = capabilityManager,
        modelStorageManager = modelStorageManager,
        imageEngine = imageEngine,
        onnxRunner = imageEngine.onnxRunner,
        apiManager = apiIntegrationManager,
    )
    val speechInputHelper: SpeechInputHelper = SpeechInputHelper(application)
    val terminalWorkspace: TerminalWorkspaceManager = TerminalWorkspaceManager(application)
    val rhinoExecutor: RhinoSandboxExecutor = RhinoSandboxExecutor(terminalWorkspace)
    val localRuntimeManager: LocalRuntimeManager = LocalRuntimeManager(application, terminalWorkspace, rhinoExecutor)
    val terminalEngine: LocalTerminalEngine = LocalTerminalEngine(terminalWorkspace, localRuntimeManager, capabilityManager)
}

class ForosApp : Application(), Configuration.Provider {

    lateinit var container: AppContainer
        private set

    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            .setMinimumLoggingLevel(android.util.Log.INFO)
            .build()

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        appScope.launch {
            container.integrationValidator.validateBuiltInOpenCv()
            container.localRuntimeManager.probeAndVerifyAll()
        }
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL ||
            level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND
        ) {
            appScope.launch {
                val settings = container.settingsRepository.settingsFlow.first()
                if (settings.autoUnloadOnLowMemory) {
                    container.llmEngine.unloadModel()
                }
            }
        }
    }
}
