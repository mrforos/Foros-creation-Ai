package com.foroscreation.ai

import com.foroscreation.ai.integrations.ApiIntegrationManager
import com.foroscreation.ai.integrations.IntegrationPricingTier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

@RunWith(RobolectricTestRunner::class)
class ApiIntegrationManagerTest {

    @Test
    fun officialServicesListIncludesFreeLocalRuntimesWithNoAuthRequired() {
        val manager = ApiIntegrationManager(RuntimeEnvironment.getApplication())
        val locals = manager.officialServices.filter { it.isLocal }
        assertTrue(locals.size >= 3)
        assertTrue(locals.all { !it.authRequired && it.pricingTier == IntegrationPricingTier.FREE_OFFLINE })
    }

    @Test
    fun optionalCloudServicesNeverPretendToBeLocal() {
        val manager = ApiIntegrationManager(RuntimeEnvironment.getApplication())
        val hf = manager.officialServices.first { it.id == "hf-inference-optional" }
        assertFalse(hf.isLocal)
        assertTrue(hf.authRequired)
        assertEquals(IntegrationPricingTier.FREE_TIER_LIMITED, hf.pricingTier)
    }

    @Test
    fun ssrfGuardRejectsHttpLocalhostAndLinkLocalMetadataHosts() {
        val badUrls = listOf(
            "http://worker.example.com",
            "https://169.254.169.254/latest/meta-data",
            "https://metadata.google.internal",
            "https://localhost:8080",
            "https://127.0.0.1:7860",
        )
        for (url in badUrls) {
            var threw = false
            try {
                ApiIntegrationManager.validateSafeExternalWorkerUrl(url)
            } catch (_: IllegalArgumentException) {
                threw = true
            }
            assertTrue("Expected SSRF validation failure for $url", threw)
        }

        ApiIntegrationManager.validateSafeExternalWorkerUrl("https://my-foros-worker.hf.space")
    }
}
