package com.foroscreation.ai

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.data.prefs.AppSettings
import com.foroscreation.ai.ui.navigation.ForosNavGraph
import com.foroscreation.ai.ui.theme.ForosCreationTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val app = application as ForosApp
        setContent {
            val settings by app.container.settingsRepository.settingsFlow
                .collectAsStateWithLifecycle(initialValue = AppSettings())

            ForosCreationTheme(themePreference = settings.theme) {
                ForosNavGraph()
            }
        }
    }
}
