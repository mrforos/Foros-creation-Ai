package com.foroscreation.ai

import com.foroscreation.ai.ai.image.ImageEditRouter
import com.foroscreation.ai.ai.image.ImageOperation
import com.foroscreation.ai.ai.image.RoutingDecision
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.hardware.AccelerationDelegate
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.hardware.ThermalState
import com.foroscreation.ai.integrations.OptionalCloudState
import com.foroscreation.ai.models.ModelCatalog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ImageEditRouterTest {

    private fun hardware(
        totalRamMb: Long = 8192L,
        availableRamMb: Long = 3800L,
        thermal: ThermalState = ThermalState.NONE,
    ) = DeviceHardwareProfile(
        androidVersion = "14",
        sdkInt = 34,
        manufacturer = "Generic",
        modelName = "TestPhone",
        supportedAbis = listOf("arm64-v8a", "armeabi-v7a"),
        primaryAbi = "arm64-v8a",
        cpuCoreCount = 8,
        totalRamMb = totalRamMb,
        availableRamMb = availableRamMb,
        isLowMemorySystem = false,
        availableStorageMb = 16384L,
        totalStorageMb = 128000L,
        glEsVersion = "3.2",
        hasVulkanSupport = true,
        vulkanVersionName = "Vulkan 1.3",
        gpuDelegateSupported = true,
        supportedDelegates = listOf(AccelerationDelegate.CPU_XNNPACK, AccelerationDelegate.GPU_LITERT),
        batteryPercent = 85,
        isCharging = false,
        isBatterySaverEnabled = false,
        thermalState = thermal,
    )

    private fun installed(modelId: String, path: String = "/data/local/$modelId"): InstalledModelEntity {
        val entry = ModelCatalog.findById(modelId)!!
        return InstalledModelEntity(
            modelId = entry.id,
            name = entry.name,
            category = entry.category.name,
            runtime = entry.runtime.name,
            version = entry.version,
            localFilePath = path,
            sizeBytes = entry.sizeBytes,
            sha256Hex = entry.expectedSha256 ?: "0".repeat(64),
            checksumVerified = true,
            licenseName = entry.licenseName,
            licenseAccepted = true,
            installedAt = 1_700_000_000_000L,
        )
    }

    @Test
    fun classifiesAllTwelveImageOperationsAccurately() {
        assertEquals(ImageOperation.BACKGROUND_REMOVAL, ImageEditRouter.classifyInstruction("Remove background and make transparent"))
        assertEquals(ImageOperation.SEGMENTATION, ImageEditRouter.classifyInstruction("Segment person foreground mask"))
        assertEquals(ImageOperation.OBJECT_REMOVAL, ImageEditRouter.classifyInstruction("Remove object from beach"))
        assertEquals(ImageOperation.INPAINTING, ImageEditRouter.classifyInstruction("Inpaint and fill mask region"))
        assertEquals(ImageOperation.UPSCALING, ImageEditRouter.classifyInstruction("Upscale to HD 4K super resolution"))
        assertEquals(ImageOperation.RESTORATION, ImageEditRouter.classifyInstruction("Restore old photo and unblur faces"))
        assertEquals(ImageOperation.DENOISING, ImageEditRouter.classifyInstruction("Denoise low light grain"))
        assertEquals(ImageOperation.COLOR_CORRECTION, ImageEditRouter.classifyInstruction("Fix white balance and color"))
        assertEquals(ImageOperation.ENHANCEMENT, ImageEditRouter.classifyInstruction("Enhance clarity and sharpen details"))
        assertEquals(ImageOperation.FORMAT_CONVERSION, ImageEditRouter.classifyInstruction("Convert output to WebP"))
        assertEquals(ImageOperation.IMAGE_GENERATION, ImageEditRouter.classifyInstruction("Generate image from scratch"))
        assertEquals(ImageOperation.NATURAL_LANGUAGE_EDIT, ImageEditRouter.classifyInstruction("Turn daylight sky into golden sunset"))
    }

    @Test
    fun prefersHigherQualityModelWhenThermalsAndRamAreHealthy() {
        val hw = hardware(totalRamMb = 8192L, availableRamMb = 3600L, thermal = ThermalState.NONE)
        val installedList = listOf(
            installed("u2netp-bg-remove-onnx"),
            installed("ormbg-quantized-onnx"),
        )
        val decision = ImageEditRouter.selectBestRoute(
            operation = ImageOperation.BACKGROUND_REMOVAL,
            hardware = hw,
            installedModels = installedList,
            cloudState = OptionalCloudState(),
        )
        assertTrue(decision is RoutingDecision.LocalNeuralModel)
        assertEquals("ormbg-quantized-onnx", (decision as RoutingDecision.LocalNeuralModel).entry.id)
    }

    @Test
    fun switchesToLighterModelUnderThermalThrottlingOrLowAvailableRam() {
        val hotHw = hardware(totalRamMb = 8192L, availableRamMb = 1100L, thermal = ThermalState.SEVERE)
        val installedList = listOf(
            installed("u2netp-bg-remove-onnx"),
            installed("ormbg-quantized-onnx"),
        )
        val decision = ImageEditRouter.selectBestRoute(
            operation = ImageOperation.BACKGROUND_REMOVAL,
            hardware = hotHw,
            installedModels = installedList,
            cloudState = OptionalCloudState(),
        )
        assertTrue(decision is RoutingDecision.LocalNeuralModel)
        assertEquals("u2netp-bg-remove-onnx", (decision as RoutingDecision.LocalNeuralModel).entry.id)
    }

    @Test
    fun routesDeterministicOperationsToOpenCvWithoutModelsInstalled() {
        val hw = hardware()
        for (op in listOf(
            ImageOperation.ENHANCEMENT,
            ImageOperation.DENOISING,
            ImageOperation.COLOR_CORRECTION,
            ImageOperation.FORMAT_CONVERSION,
        )) {
            val decision = ImageEditRouter.selectBestRoute(op, hw, emptyList(), OptionalCloudState())
            assertTrue("Expected BuiltInOpenCv for $op", decision is RoutingDecision.BuiltInOpenCv)
        }
    }

    @Test
    fun refusesGenerativeEditUnlessAuthorizedOrLocallyInstalled() {
        val hw = hardware()
        val unavailable = ImageEditRouter.selectBestRoute(
            operation = ImageOperation.NATURAL_LANGUAGE_EDIT,
            hardware = hw,
            installedModels = emptyList(),
            cloudState = OptionalCloudState(hfTokenConfigured = true, hfCloudConsentEnabled = false),
        )
        assertTrue(unavailable is RoutingDecision.Unavailable)

        val hfAuthorized = ImageEditRouter.selectBestRoute(
            operation = ImageOperation.NATURAL_LANGUAGE_EDIT,
            hardware = hw,
            installedModels = emptyList(),
            cloudState = OptionalCloudState(hfTokenConfigured = true, hfCloudConsentEnabled = true),
        )
        assertTrue(hfAuthorized is RoutingDecision.OptionalCloudOptIn)

        val workerAuthorized = ImageEditRouter.selectBestRoute(
            operation = ImageOperation.NATURAL_LANGUAGE_EDIT,
            hardware = hw,
            installedModels = emptyList(),
            cloudState = OptionalCloudState(customWorkerUrl = "https://worker.example.com", customWorkerConsentEnabled = true),
        )
        assertTrue(workerAuthorized is RoutingDecision.OptionalCloudOptIn)
    }

    @Test
    fun catalogDistinguishesCommercialAndNonCommercialLicenses() {
        val ormbg = ModelCatalog.findById("ormbg-quantized-onnx")!!
        val rmbg = ModelCatalog.findById("rmbg-1.4-quantized-onnx")!!
        assertTrue(ormbg.isCommercialAllowed)
        assertFalse(rmbg.isCommercialAllowed)
        assertEquals(44_315_205L, ormbg.sizeBytes)
        assertEquals(44_403_226L, rmbg.sizeBytes)
    }
}
