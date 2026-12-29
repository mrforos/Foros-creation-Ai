package com.foroscreation.ai.ui.screens

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.FolderOpen
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.ai.llm.LlmEngineState
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.models.ModelCatalogEntry
import com.foroscreation.ai.models.ModelCategory
import com.foroscreation.ai.models.ModelCompatibilityReport

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ModelsScreen(
    viewModel: ModelsViewModel,
    onOpenDrawer: () -> Unit,
    onOpenDownloads: () -> Unit,
) {
    val hardware by viewModel.hardware.collectAsStateWithLifecycle()
    val reports by viewModel.catalogReports.collectAsStateWithLifecycle()
    val installedModels by viewModel.installedModels.collectAsStateWithLifecycle()
    val llmState by viewModel.llmState.collectAsStateWithLifecycle()
    val notice by viewModel.notice.collectAsStateWithLifecycle()

    var pendingConfirmEntry by remember { mutableStateOf<ModelCatalogEntry?>(null) }
    var pendingSideLoadEntry by remember { mutableStateOf<ModelCatalogEntry?>(null) }

    val fileImportLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri ->
        val target = pendingSideLoadEntry
        if (uri != null && target != null) {
            viewModel.importOfflineModel(uri, target, licenseAccepted = true)
        }
        pendingSideLoadEntry = null
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onOpenDrawer) {
                        Icon(Icons.Outlined.Menu, contentDescription = "Open navigation menu")
                    }
                },
                title = { Text("Smart Model Manager") },
                actions = {
                    IconButton(onClick = { viewModel.refreshHardware() }) {
                        Icon(Icons.Outlined.Refresh, contentDescription = "Refresh hardware inspection")
                    }
                    TextButton(onClick = onOpenDownloads) {
                        Text("Downloads")
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                if (!notice.isNullOrBlank()) {
                    Surface(
                        color = MaterialTheme.colorScheme.secondaryContainer,
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(notice!!, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                            TextButton(onClick = { viewModel.dismissNotice() }) { Text("OK") }
                        }
                    }
                }
            }

            item {
                HardwareProfileCard(hardware = hardware)
            }

            item {
                Text(
                    text = "Compatible Local Model Registry",
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }

            items(reports, key = { it.entry.id }) { report ->
                val installed = installedModels.firstOrNull { it.modelId == report.entry.id }
                val isActiveLoaded = (llmState as? LlmEngineState.Ready)?.modelId == report.entry.id

                ModelRegistryCard(
                    report = report,
                    isInstalled = installed != null,
                    installedSha = installed?.sha256Hex,
                    isLoadedInRam = isActiveLoaded,
                    onRequestDownload = { pendingConfirmEntry = report.entry },
                    onSideLoad = {
                        pendingSideLoadEntry = report.entry
                        fileImportLauncher.launch(arrayOf("*/*"))
                    },
                    onLoad = {
                        if (installed != null) viewModel.loadLlmModel(installed)
                    },
                    onUnload = { viewModel.unloadLlmModel() },
                    onRemove = { viewModel.removeInstalledModel(report.entry.id) },
                )
            }

            item { Spacer(modifier = Modifier.height(16.dp)) }
        }
    }

    if (pendingConfirmEntry != null) {
        val entry = pendingConfirmEntry!!
        var customUrl by remember(entry.id) { mutableStateOf(entry.defaultDownloadUrl) }
        var accepted by remember(entry.id) { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { pendingConfirmEntry = null },
            title = { Text("Confirm Model Download") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${entry.name} (${entry.sizeMb} MB)", fontWeight = FontWeight.SemiBold)
                    Text("License: ${entry.licenseName}", style = MaterialTheme.typography.labelMedium)
                    Text(entry.licenseNotice, style = MaterialTheme.typography.bodyMedium)
                    OutlinedTextField(
                        value = customUrl,
                        onValueChange = { customUrl = it },
                        label = { Text("HTTPS Package URL") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = accepted, onCheckedChange = { accepted = it })
                        Text(
                            text = "I accept the ${entry.licenseName} license terms and confirm this download.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = accepted && customUrl.startsWith("https://", ignoreCase = true),
                    onClick = {
                        pendingConfirmEntry = null
                        viewModel.startConfirmedDownload(entry, customUrl, accepted)
                    },
                ) {
                    Text("Download")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingConfirmEntry = null }) {
                    Text("Cancel")
                }
            },
        )
    }
}

@Composable
private fun HardwareProfileCard(hardware: DeviceHardwareProfile) {
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(Icons.Outlined.Memory, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Text("Device Capability Profile", style = MaterialTheme.typography.titleMedium)
            }
            Text(hardware.deviceSummary, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold)
            Text(
                text = "CPU: ${hardware.cpuCoreCount} cores · RAM: ${hardware.availableRamMb}/${hardware.totalRamMb} MB free",
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                text = "Storage Free: ${hardware.availableStorageMb} MB · GL ES ${hardware.glEsVersion}" +
                    (hardware.vulkanVersionName?.let { " · $it" } ?: ""),
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                text = "Delegates: ${hardware.supportedDelegates.joinToString { it.displayName }}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Text(
                text = "Battery: ${if (hardware.batteryPercent >= 0) "${hardware.batteryPercent}%" else "Unknown"} " +
                    "${if (hardware.isCharging) "(Charging)" else ""} · Thermal: ${hardware.thermalState.label}",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ModelRegistryCard(
    report: ModelCompatibilityReport,
    isInstalled: Boolean,
    installedSha: String?,
    isLoadedInRam: Boolean,
    onRequestDownload: () -> Unit,
    onSideLoad: () -> Unit,
    onLoad: () -> Unit,
    onUnload: () -> Unit,
    onRemove: () -> Unit,
) {
    val entry = report.entry
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(entry.name, style = MaterialTheme.typography.titleMedium)
                    Text(
                        text = "${entry.category.displayName} · ${entry.sizeMb} MB · ${entry.licenseName}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (isInstalled) {
                    Icon(
                        Icons.Outlined.Verified,
                        contentDescription = "Installed and verified",
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
            }

            Text(entry.summary, style = MaterialTheme.typography.bodyMedium)

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                AssistChip(
                    onClick = {},
                    label = { Text(report.status.label) },
                )
                if (report.isRecommended) {
                    AssistChip(
                        onClick = {},
                        leadingIcon = { Icon(Icons.Outlined.CheckCircle, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        label = { Text("Recommended") },
                    )
                }
                AssistChip(
                    onClick = {},
                    label = { Text("Min RAM ${entry.minTotalRamMb} MB") },
                )
            }

            Text(
                text = report.reason,
                style = MaterialTheme.typography.labelMedium,
                color = if (report.canRunOnDevice) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
            )

            if (!installedSha.isNullOrBlank()) {
                Text(
                    text = "Installed SHA-256: ${installedSha.take(16)}… (Verified)",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (!isInstalled) {
                    if (entry.defaultDownloadUrl.isNotBlank()) {
                        Button(
                            enabled = report.canRunOnDevice,
                            onClick = onRequestDownload,
                        ) {
                            Icon(Icons.Outlined.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.size(6.dp))
                            Text("Download")
                        }
                    }
                    OutlinedButton(
                        enabled = report.canRunOnDevice,
                        onClick = onSideLoad,
                    ) {
                        Icon(Icons.Outlined.FolderOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.size(6.dp))
                        Text("Import File")
                    }
                } else {
                    if (entry.category == ModelCategory.LLM_CHAT) {
                        if (isLoadedInRam) {
                            OutlinedButton(onClick = onUnload) { Text("Unload RAM") }
                        } else {
                            Button(enabled = report.canRunOnDevice, onClick = onLoad) {
                                Text("Load into RAM")
                            }
                        }
                    }
                    OutlinedButton(onClick = onRemove) {
                        Icon(Icons.Outlined.DeleteOutline, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.size(4.dp))
                        Text("Remove")
                    }
                }
            }
        }
    }
}
