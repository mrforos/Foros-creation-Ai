package com.foroscreation.ai

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivitySmokeTest {

    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun launchesChatAndNavigatesToModelsAndSettingsViaDrawer() {
        composeRule.onNodeWithText("Foros Creation AI").assertIsDisplayed()

        composeRule.onNodeWithContentDescription("Open navigation menu").performClick()
        composeRule.onNodeWithText("Local Terminal").performClick()
        composeRule.onNodeWithText("Local Android Terminal").assertIsDisplayed()

        composeRule.onNodeWithContentDescription("Open navigation menu").performClick()
        composeRule.onNodeWithText("AI Models").performClick()
        composeRule.onNodeWithText("Smart Model Manager").assertIsDisplayed()

        composeRule.onNodeWithContentDescription("Open navigation menu").performClick()
        composeRule.onNodeWithText("Integrations & APIs").performClick()
        composeRule.onNodeWithText("Integrations & API Hub").assertIsDisplayed()

        composeRule.onNodeWithContentDescription("Open navigation menu").performClick()
        composeRule.onNodeWithText("Settings").performClick()
        composeRule.onNodeWithText("Settings & Data Control").assertIsDisplayed()
    }
}
