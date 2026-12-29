package com.foroscreation.ai.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.foroscreation.ai.BuildConfig
import com.foroscreation.ai.ForosApp
import com.foroscreation.ai.ui.components.ForosBrandMark

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AboutScreen(
    onOpenDrawer: () -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as ForosApp
    val hardware = remember { app.container.capabilityManager.inspectHardware() }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onOpenDrawer) {
                        Icon(Icons.Outlined.Menu, contentDescription = "Open navigation menu")
                    }
                },
                title = { Text("About Foros Creation AI") },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            ForosBrandMark(iconSize = 42.dp)
            Text(
                text = "Version ${BuildConfig.VERSION_NAME} (Code ${BuildConfig.VERSION_CODE})",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )

            InfoCard(
                title = "On-Device Privacy Architecture",
                body = "Foros Creation AI executes chat models and vision pipelines directly on your Android hardware. " +
                    "Conversations, preferences, and edited photos are stored strictly in private device Room/DataStore storage with zero mandatory cloud servers or API keys.",
            )

            InfoCard(
                title = "Integrated Local Engines",
                body = "• Chat LLM Runtime: MediaPipe Tasks GenAI (.task / .bin)\n" +
                    "• Neural Vision Runtime: ONNX Runtime Mobile & LiteRT\n" +
                    "• Deterministic Image Engine: OpenCV Android (${if (app.container.imageEngine.openCvReady) "Initialized" else "On-Demand"})\n" +
                    "• Storage & Scheduling: Room Database, DataStore, WorkManager, Storage Access Framework",
            )

            InfoCard(
                title = "Detected Hardware Snapshot",
                body = "${hardware.deviceSummary}\n" +
                    "Cores: ${hardware.cpuCoreCount} · RAM: ${hardware.totalRamMb} MB (${hardware.availableRamMb} MB free)\n" +
                    "Free Storage: ${hardware.availableStorageMb} MB · Thermal: ${hardware.thermalState.label}",
            )

            InfoCard(
                title = "Known Hardware & Model Limitations",
                body = "• Actual inference speed and maximum context length depend on device RAM, SoC thermal limits, and battery saver state.\n" +
                    "• Large model weights are kept outside the APK and require user confirmation + checksum verification.\n" +
                    "• Generative natural-language image editing remains disabled unless a verified local generative bundle compatible with your device RAM is installed.",
            )
        }
    }
}

@Composable
private fun InfoCard(title: String, body: String) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(body, style = MaterialTheme.typography.bodyMedium)
        }
    }
}
