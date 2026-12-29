package com.foroscreation.ai.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import com.foroscreation.ai.data.prefs.ThemePreference

private val LightColors = lightColorScheme(
    primary = ForosTealPrimary,
    onPrimary = Color.White,
    primaryContainer = ForosTealContainerLight,
    onPrimaryContainer = ForosTealOnContainerLight,
    secondary = Color(0xFF0F766E),
    background = ForosSurfaceLight,
    onBackground = Color(0xFF0F172A),
    surface = ForosCardLight,
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFF1F5F9),
    onSurfaceVariant = Color(0xFF475569),
    outline = ForosBorderLight,
    error = ForosCrimsonError,
)

private val DarkColors = darkColorScheme(
    primary = ForosTealLight,
    onPrimary = Color(0xFF042F2E),
    primaryContainer = Color(0xFF134E4A),
    onPrimaryContainer = Color(0xFFCCFBF1),
    secondary = Color(0xFF5EEAD4),
    background = ForosNavyDark,
    onBackground = Color(0xFFF1F5F9),
    surface = ForosSlateSurfaceDark,
    onSurface = Color(0xFFF1F5F9),
    surfaceVariant = ForosSlateCardDark,
    onSurfaceVariant = Color(0xFF94A3B8),
    outline = ForosBorderDark,
    error = Color(0xFFF87171),
)

@Composable
fun ForosCreationTheme(
    themePreference: ThemePreference,
    content: @Composable () -> Unit,
) {
    val darkTheme = when (themePreference) {
        ThemePreference.LIGHT -> false
        ThemePreference.DARK -> true
        ThemePreference.SYSTEM -> isSystemInDarkTheme()
    }
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        typography = ForosTypography,
        content = content,
    )
}
