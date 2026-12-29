package com.foroscreation.ai.ui.screens

import android.app.Application
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.ForosApp
import com.foroscreation.ai.data.prefs.AppSettings
import com.foroscreation.ai.data.prefs.ThemePreference
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    onOpenDrawer: () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as ForosApp
    val scope = rememberCoroutineScope()
    val settings by app.container.settingsRepository.settingsFlow.collectAsStateWithLifecycle(initialValue = AppSettings())

    var statusNote by remember { mutableStateOf<String?>(null) }
    var showDeleteDialog by remember { mutableStateOf(false) }
    var alsoDeleteModels by remember { mutableStateOf(false) }

    val exportLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/json"),
    ) { uri: Uri? ->
        if (uri != null) {
            scope.launch {
                runCatching {
                    val json = app.container.repository.exportUserDataJson()
                    context.contentResolver.openOutputStream(uri)?.use { out ->
                        out.write(json.toByteArray(Charsets.UTF_8))
                    } ?: error("Cannot write to export destination.")
                }.onSuccess {
                    statusNote = "Exported local chat and image history JSON successfully."
                }.onFailure { err ->
                    statusNote = err.message ?: "Export failed."
                }
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onOpenDrawer) {
                        Icon(Icons.Outlined.Menu, contentDescription = "Open navigation menu")
                    }
                },
                title = { Text("Settings & Data Control") },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            if (!statusNote.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(statusNote!!, modifier = Modifier.padding(12.dp))
                }
            }

            Text("Appearance", style = MaterialTheme.typography.titleMedium)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ThemePreference.entries.forEach { pref ->
                    FilterChip(
                        selected = settings.theme == pref,
                        onClick = { scope.launch { app.container.settingsRepository.setTheme(pref) } },
                        label = { Text(pref.name.lowercase().replaceFirstChar { it.uppercase() }) },
                    )
                }
            }

            HorizontalDivider()

            Text("On-Device Inference Limits", style = MaterialTheme.typography.titleMedium)
            Text("Max Output Tokens: ${settings.maxTokens}", style = MaterialTheme.typography.bodyMedium)
            Slider(
                value = settings.maxTokens.toFloat(),
                onValueChange = { value ->
                    scope.launch {
                        app.container.settingsRepository.setGenerationParams(
                            maxTokens = value.toInt(),
                            temperature = settings.temperature,
                            topK = settings.topK,
                        )
                    }
                },
                valueRange = 128f..2048f,
            )

            Text("Temperature: ${"%.2f".format(settings.temperature)}", style = MaterialTheme.typography.bodyMedium)
            Slider(
                value = settings.temperature,
                onValueChange = { value ->
                    scope.launch {
                        app.container.settingsRepository.setGenerationParams(
                            maxTokens = settings.maxTokens,
                            temperature = value,
                            topK = settings.topK,
                        )
                    }
                },
                valueRange = 0.1f..1.3f,
            )

            Text("Top-K: ${settings.topK}", style = MaterialTheme.typography.bodyMedium)
            Slider(
                value = settings.topK.toFloat(),
                onValueChange = { value ->
                    scope.launch {
                        app.container.settingsRepository.setGenerationParams(
                            maxTokens = settings.maxTokens,
                            temperature = settings.temperature,
                            topK = value.toInt(),
                        )
                    }
                },
                valueRange = 10f..80f,
            )

            HorizontalDivider()

            Text("Hardware & Safety Guards", style = MaterialTheme.typography.titleMedium)
            ToggleRow(
                title = "Thermal Throttling Guard",
                subtitle = "Reduce threads and token cap when device becomes warm or hot",
                checked = settings.thermalThrottleEnabled,
                onCheckedChange = { checked ->
                    scope.launch {
                        app.container.settingsRepository.setSafetyToggles(
                            thermalThrottleEnabled = checked,
                            autoUnloadOnLowMemory = settings.autoUnloadOnLowMemory,
                            preferGpuWhenCompatible = settings.preferGpuWhenCompatible,
                            requireWifiForModelDownloads = settings.requireWifiForModelDownloads,
                        )
                    }
                },
            )
            ToggleRow(
                title = "Auto-Unload LLM on Low Memory",
                subtitle = "Release native model memory when Android sends memory pressure warnings",
                checked = settings.autoUnloadOnLowMemory,
                onCheckedChange = { checked ->
                    scope.launch {
                        app.container.settingsRepository.setSafetyToggles(
                            thermalThrottleEnabled = settings.thermalThrottleEnabled,
                            autoUnloadOnLowMemory = checked,
                            preferGpuWhenCompatible = settings.preferGpuWhenCompatible,
                            requireWifiForModelDownloads = settings.requireWifiForModelDownloads,
                        )
                    }
                },
            )
            ToggleRow(
                title = "Prefer GPU Delegate When Supported",
                subtitle = "Automatically falls back to CPU if GPU or Vulkan compatibility fails",
                checked = settings.preferGpuWhenCompatible,
                onCheckedChange = { checked ->
                    scope.launch {
                        app.container.settingsRepository.setSafetyToggles(
                            thermalThrottleEnabled = settings.thermalThrottleEnabled,
                            autoUnloadOnLowMemory = settings.autoUnloadOnLowMemory,
                            preferGpuWhenCompatible = checked,
                            requireWifiForModelDownloads = settings.requireWifiForModelDownloads,
                        )
                    }
                },
            )
            ToggleRow(
                title = "Wi-Fi Only Model Downloads",
                subtitle = "Prevent large model package downloads on metered cellular data",
                checked = settings.requireWifiForModelDownloads,
                onCheckedChange = { checked ->
                    scope.launch {
                        app.container.settingsRepository.setSafetyToggles(
                            thermalThrottleEnabled = settings.thermalThrottleEnabled,
                            autoUnloadOnLowMemory = settings.autoUnloadOnLowMemory,
                            preferGpuWhenCompatible = settings.preferGpuWhenCompatible,
                            requireWifiForModelDownloads = checked,
                        )
                    }
                },
            )

            HorizontalDivider()

            Text("Local Privacy & Data Management", style = MaterialTheme.typography.titleMedium)
            OutlinedButton(
                onClick = {
                    exportLauncher.launch("foros_creation_ai_backup_${System.currentTimeMillis()}.json")
                },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Export Conversations & Edit History (JSON)")
            }

            Button(
                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                onClick = { showDeleteDialog = true },
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Delete All Local User Data")
            }

            Spacer(modifier = Modifier.height(16.dp))
        }
    }

    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = { Text("Delete All Local Data?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("This permanently clears all Room conversations, messages, and edited image records from this device.")
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = alsoDeleteModels, onCheckedChange = { alsoDeleteModels = it })
                        Text("Also delete installed local AI model weights")
                    }
                }
            },
            confirmButton = {
                Button(
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                    onClick = {
                        showDeleteDialog = false
                        scope.launch {
                            app.container.llmEngine.unloadModel()
                            app.container.repository.deleteAllUserData(alsoDeleteModels)
                            statusNote = if (alsoDeleteModels) {
                                "Cleared all local conversations, edited images, and installed models."
                            } else {
                                "Cleared all local conversations and edited image history."
                            }
                        }
                    },
                ) {
                    Text("Delete")
                }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteDialog = false }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun ToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, style = MaterialTheme.typography.bodyLarge)
            Text(subtitle, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
