package com.foroscreation.ai.data.prefs

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

enum class ThemePreference {
    SYSTEM,
    LIGHT,
    DARK,
}

data class AppSettings(
    val theme: ThemePreference = ThemePreference.SYSTEM,
    val activeLlmModelId: String? = null,
    val maxTokens: Int = 512,
    val temperature: Float = 0.6f,
    val topK: Int = 40,
    val thermalThrottleEnabled: Boolean = true,
    val autoUnloadOnLowMemory: Boolean = true,
    val preferGpuWhenCompatible: Boolean = true,
    val requireWifiForModelDownloads: Boolean = false,
)

private val Context.forosDataStore: DataStore<Preferences> by preferencesDataStore(name = "foros_settings")

class SettingsRepository(private val context: Context) {

    private object Keys {
        val THEME = stringPreferencesKey("theme")
        val ACTIVE_LLM = stringPreferencesKey("active_llm_model_id")
        val MAX_TOKENS = intPreferencesKey("max_tokens")
        val TEMPERATURE = floatPreferencesKey("temperature")
        val TOP_K = intPreferencesKey("top_k")
        val THERMAL_THROTTLE = booleanPreferencesKey("thermal_throttle")
        val AUTO_UNLOAD = booleanPreferencesKey("auto_unload_low_memory")
        val PREFER_GPU = booleanPreferencesKey("prefer_gpu")
        val WIFI_ONLY_DOWNLOAD = booleanPreferencesKey("wifi_only_download")
    }

    val settingsFlow: Flow<AppSettings> = context.forosDataStore.data.map { prefs ->
        val themeName = prefs[Keys.THEME] ?: ThemePreference.SYSTEM.name
        val theme = ThemePreference.entries.firstOrNull { it.name == themeName } ?: ThemePreference.SYSTEM
        AppSettings(
            theme = theme,
            activeLlmModelId = prefs[Keys.ACTIVE_LLM]?.takeIf { it.isNotBlank() },
            maxTokens = (prefs[Keys.MAX_TOKENS] ?: 512).coerceIn(64, 2048),
            temperature = (prefs[Keys.TEMPERATURE] ?: 0.6f).coerceIn(0f, 1.5f),
            topK = (prefs[Keys.TOP_K] ?: 40).coerceIn(1, 100),
            thermalThrottleEnabled = prefs[Keys.THERMAL_THROTTLE] ?: true,
            autoUnloadOnLowMemory = prefs[Keys.AUTO_UNLOAD] ?: true,
            preferGpuWhenCompatible = prefs[Keys.PREFER_GPU] ?: true,
            requireWifiForModelDownloads = prefs[Keys.WIFI_ONLY_DOWNLOAD] ?: false,
        )
    }

    suspend fun setTheme(theme: ThemePreference) {
        context.forosDataStore.edit { it[Keys.THEME] = theme.name }
    }

    suspend fun setActiveLlmModelId(modelId: String?) {
        context.forosDataStore.edit {
            if (modelId.isNullOrBlank()) it.remove(Keys.ACTIVE_LLM) else it[Keys.ACTIVE_LLM] = modelId
        }
    }

    suspend fun setGenerationParams(maxTokens: Int, temperature: Float, topK: Int) {
        context.forosDataStore.edit {
            it[Keys.MAX_TOKENS] = maxTokens.coerceIn(64, 2048)
            it[Keys.TEMPERATURE] = temperature.coerceIn(0f, 1.5f)
            it[Keys.TOP_K] = topK.coerceIn(1, 100)
        }
    }

    suspend fun setSafetyToggles(
        thermalThrottleEnabled: Boolean,
        autoUnloadOnLowMemory: Boolean,
        preferGpuWhenCompatible: Boolean,
        requireWifiForModelDownloads: Boolean,
    ) {
        context.forosDataStore.edit {
            it[Keys.THERMAL_THROTTLE] = thermalThrottleEnabled
            it[Keys.AUTO_UNLOAD] = autoUnloadOnLowMemory
            it[Keys.PREFER_GPU] = preferGpuWhenCompatible
            it[Keys.WIFI_ONLY_DOWNLOAD] = requireWifiForModelDownloads
        }
    }

    suspend fun clearAll() {
        context.forosDataStore.edit { it.clear() }
    }
}
