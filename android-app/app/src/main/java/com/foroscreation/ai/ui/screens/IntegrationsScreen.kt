package com.foroscreation.ai.ui.screens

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
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Verified
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.data.db.IntegrationVerificationEntity
import com.foroscreation.ai.integrations.OptionalCloudState
import com.foroscreation.ai.integrations.ServiceDescriptor
import com.foroscreation.ai.models.ModelCatalogEntry
import com.foroscreation.ai.models.ModelCategory
import com.foroscreation.ai.models.ModelCompatibilityReport
import java.text.DateFormat
import java.util.Date

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun IntegrationsScreen(
    viewModel: IntegrationsViewModel,
    onOpenDrawer: () -> Unit,
) {
    val services = viewModel.services
    val cloudState by viewModel.cloudState.collectAsStateWithLifecycle()
    val installedModels by viewModel.installedModels.collectAsStateWithLifecycle()
    val verifications by viewModel.verifications.collectAsStateWithLifecycle()
    val reports by viewModel.modelReports.collectAsStateWithLifecycle()
    val isDiscovering by viewModel.isDiscovering.collectAsStateWithLifecycle()
    val testingId by viewModel.testingTargetId.collectAsStateWithLifecycle()
    val statusBanner by viewModel.statusBanner.collectAsStateWithLifecycle()

    var showHfDialog by remember { mutableStateOf(false) }
    var showWorkerDialog by remember { mutableStateOf(false) }
    var confirmInstallModel by remember { mutableStateOf<ModelCatalogEntry?>(null) }

    val imageReports = remember(reports) {
        reports.filter { it.entry.category != ModelCategory.LLM_CHAT }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onOpenDrawer) {
                        Icon(Icons.Outlined.Menu, contentDescription = "Open navigation menu")
                    }
                },
                title = { Text("Integrations & API Hub") },
                actions = {
                    TextButton(
                        enabled = !isDiscovering,
                        onClick = { viewModel.runLiveDiscovery() },
                    ) {
                        if (isDiscovering) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Outlined.Search, contentDescription = null, modifier = Modifier.size(18.dp))
                        }
                        Spacer(modifier = Modifier.size(4.dp))
                        Text("Discover Models")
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
            if (!statusBanner.isNullOrBlank()) {
                item {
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
                            Text(statusBanner!!, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
                            TextButton(onClick = { viewModel.dismissBanner() }) { Text("OK") }
                        }
                    }
                }
            }

            item {
                Text(
                    text = "Runtimes & Optional External APIs",
                    style = MaterialTheme.typography.titleMedium,
                )
            }

            items(services, key = { it.id }) { svc ->
                ServiceIntegrationCard(
                    service = svc,
                    cloudState = cloudState,
                    verification = verifications[svc.id],
                    isTesting = testingId == svc.id,
                    onTest = { viewModel.testService(svc.id) },
                    onConnect = {
                        when (svc.id) {
                            "hf-inference-optional" -> showHfDialog = true
                            "self-hosted-worker-optional" -> showWorkerDialog = true
                        }
                    },
                    onDisconnect = {
                        when (svc.id) {
                            "hf-inference-optional" -> viewModel.disconnectHuggingFace()
                            "self-hosted-worker-optional" -> viewModel.disconnectCustomWorker()
                        }
                    },
                )
            }

            item {
                Text(
                    text = "Image-Editing Models (Local-First Registry)",
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }

            items(imageReports, key = { it.entry.id }) { report ->
                val installed = installedModels.firstOrNull { it.modelId == report.entry.id }
                ModelIntegrationCard(
                    report = report,
                    isInstalled = installed != null,
                    verification = verifications[report.entry.id],
                    isTesting = testingId == report.entry.id,
                    onInstall = { confirmInstallModel = report.entry },
                    onTest = { viewModel.testModelIntegration(report.entry.id) },
                    onUpdate = { viewModel.runLiveDiscovery() },
                    onRemove = { viewModel.removeInstalledModel(report.entry.id) },
                )
            }

            item { Spacer(modifier = Modifier.height(16.dp)) }
        }
    }

    if (confirmInstallModel != null) {
        val entry = confirmInstallModel!!
        var accepted by remember(entry.id) { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { confirmInstallModel = null },
            title = { Text("Install ${entry.name}?") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Provider: ${entry.provider}")
                    Text("Source: ${entry.sourceRepository}", style = MaterialTheme.typography.labelMedium)
                    Text("Size: ${entry.sizeMb} MB · License: ${entry.licenseName}")
                    if (!entry.isCommercialAllowed) {
                        Text(
                            text = "Commercial Restriction: ${entry.licenseNotice}",
                            color = MaterialTheme.colorScheme.error,
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    } else {
                        Text(entry.licenseNotice, style = MaterialTheme.typography.bodyMedium)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = accepted, onCheckedChange = { accepted = it })
                        Text("Confirm storage allocation and license terms")
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = accepted,
                    onClick = {
                        confirmInstallModel = null
                        viewModel.installModelConfirmed(entry)
                    },
                ) {
                    Text("Install")
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmInstallModel = null }) { Text("Cancel") }
            },
        )
    }

    if (showHfDialog) {
        var tokenInput by remember { mutableStateOf("") }
        var consentCloud by remember { mutableStateOf(true) }
        AlertDialog(
            onDismissRequest = { showHfDialog = false },
            title = { Text("Connect Hugging Face Token") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = "Optional free-tier external inference for prompt edits when device RAM cannot run local diffusion. Create a read/inference token at https://huggingface.co/settings/tokens.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    OutlinedTextField(
                        value = tokenInput,
                        onValueChange = { tokenInput = it },
                        label = { Text("HF Access Token (hf_...)") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = consentCloud, onCheckedChange = { consentCloud = it })
                        Text("Allow sending edited photos to Hugging Face Inference when selected")
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = tokenInput.trim().startsWith("hf_"),
                    onClick = {
                        showHfDialog = false
                        viewModel.connectHuggingFace(tokenInput, consentCloud)
                    },
                ) {
                    Text("Verify & Encrypt")
                }
            },
            dismissButton = {
                TextButton(onClick = { showHfDialog = false }) { Text("Cancel") }
            },
        )
    }

    if (showWorkerDialog) {
        var urlInput by remember { mutableStateOf(cloudState.customWorkerUrl) }
        var bearerInput by remember { mutableStateOf("") }
        var consent by remember { mutableStateOf(true) }
        AlertDialog(
            onDismissRequest = { showWorkerDialog = false },
            title = { Text("Connect Self-Hosted Worker") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Provide your HTTPS GPU Space or worker URL (tokens are encrypted in Android Keystore).")
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text("HTTPS Worker URL") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = bearerInput,
                        onValueChange = { bearerInput = it },
                        label = { Text("Optional Bearer Token") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = consent, onCheckedChange = { consent = it })
                        Text("Enable self-hosted fallback when consented")
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = urlInput.startsWith("https://", ignoreCase = true),
                    onClick = {
                        showWorkerDialog = false
                        viewModel.connectCustomWorker(urlInput, bearerInput, consent)
                    },
                ) {
                    Text("Save & Test")
                }
            },
            dismissButton = {
                TextButton(onClick = { showWorkerDialog = false }) { Text("Cancel") }
            },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ServiceIntegrationCard(
    service: ServiceDescriptor,
    cloudState: OptionalCloudState,
    verification: IntegrationVerificationEntity?,
    isTesting: Boolean,
    onTest: () -> Unit,
    onConnect: () -> Unit,
    onDisconnect: () -> Unit,
) {
    val isConnected = when (service.id) {
        "hf-inference-optional" -> cloudState.hfTokenConfigured
        "self-hosted-worker-optional" -> cloudState.customWorkerUrl.isNotBlank()
        else -> true
    }

    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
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
                    Text(service.name, style = MaterialTheme.typography.titleMedium)
                    Text("${service.provider} · ${service.pricingTier.label}", style = MaterialTheme.typography.labelMedium)
                }
                if (verification?.validationPassed == true) {
                    Icon(Icons.Outlined.Verified, contentDescription = "Verified working", tint = MaterialTheme.colorScheme.primary)
                }
            }

            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                AssistChip(onClick = {}, label = { Text(if (service.isLocal) "Local On-Device" else "Cloud Opt-In") })
                AssistChip(onClick = {}, label = { Text(if (service.authRequired) "Auth Required" else "No Auth") })
                AssistChip(onClick = {}, label = { Text(if (isConnected) "Connected" else "Not Connected") })
            }

            Text(service.freeTierNotes, style = MaterialTheme.typography.bodyMedium)
            if (service.id == "hf-inference-optional" && !cloudState.hfAccountHint.isNullOrBlank()) {
                Text("Account: ${cloudState.hfAccountHint}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
            }
            Text("Setup reference: ${service.officialSetupUrl}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)

            VerificationStatusLine(verification = verification)

            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(enabled = !isTesting, onClick = onTest) {
                    if (isTesting) CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                    else Icon(Icons.Outlined.PlayArrow, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.size(4.dp))
                    Text("Test")
                }
                if (!service.isLocal) {
                    Button(onClick = onConnect) {
                        Icon(Icons.Outlined.Key, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.size(4.dp))
                        Text(if (isConnected) "Update" else "Connect")
                    }
                    if (isConnected) {
                        OutlinedButton(onClick = onDisconnect) {
                            Icon(Icons.Outlined.CloudOff, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.size(4.dp))
                            Text("Disconnect")
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ModelIntegrationCard(
    report: ModelCompatibilityReport,
    isInstalled: Boolean,
    verification: IntegrationVerificationEntity?,
    isTesting: Boolean,
    onInstall: () -> Unit,
    onTest: () -> Unit,
    onUpdate: () -> Unit,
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
                    Text("${entry.provider} · ${entry.category.displayName}", style = MaterialTheme.typography.labelMedium)
                }
                if (verification?.validationPassed == true) {
                    Icon(Icons.Outlined.Verified, contentDescription = "Verified working", tint = MaterialTheme.colorScheme.primary)
                }
            }

            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                AssistChip(onClick = {}, label = { Text("Local On-Device") })
                AssistChip(onClick = {}, label = { Text(if (isInstalled) "Installed" else "Not Installed") })
                AssistChip(onClick = {}, label = { Text(report.status.label) })
                AssistChip(onClick = {}, label = { Text("${entry.licenseName} · ${if (entry.isCommercialAllowed) "Free" else "Non-Commercial"}") })
            }

            Text(entry.summary, style = MaterialTheme.typography.bodyMedium)
            VerificationStatusLine(verification = verification)

            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!isInstalled && entry.defaultDownloadUrl.isNotBlank()) {
                    Button(enabled = report.canRunOnDevice, onClick = onInstall) {
                        Icon(Icons.Outlined.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.size(4.dp))
                        Text("Install (${entry.sizeMb} MB)")
                    }
                }
                if (isInstalled) {
                    Button(enabled = !isTesting, onClick = onTest) {
                        if (isTesting) CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                        else Icon(Icons.Outlined.PlayArrow, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.size(4.dp))
                        Text("Test")
                    }
                    OutlinedButton(onClick = onUpdate) {
                        Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.size(4.dp))
                        Text("Update")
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

@Composable
private fun VerificationStatusLine(verification: IntegrationVerificationEntity?) {
    if (verification == null) {
        Text(
            text = "Verification: Not tested yet",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    } else {
        val timeText = remember(verification.lastVerifiedAt) {
            DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(Date(verification.lastVerifiedAt))
        }
        val stateLabel = if (verification.validationPassed) "WORKING" else "FAILED"
        Text(
            text = "$stateLabel · Checked $timeText · ${verification.inferenceTimeMs}ms · Δ${"%.1f".format(verification.memoryDeltaMb)} MB — ${verification.errorMessage ?: verification.outputSummary}",
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Medium,
            color = if (verification.validationPassed) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
        )
    }
}
