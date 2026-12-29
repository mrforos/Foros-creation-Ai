package com.foroscreation.ai

import com.foroscreation.ai.hardware.AccelerationDelegate
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.hardware.ThermalState
import com.foroscreation.ai.models.CompatibilityStatus
import com.foroscreation.ai.models.ModelCatalog
import com.foroscreation.ai.models.ModelCompatibilityEvaluator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ModelCompatibilityEvaluatorTest {

    private fun hardware(
        totalRamMb: Long = 8192L,
        availableRamMb: Long = 3500L,
        availableStorageMb: Long = 16384L,
        isLowMemory: Boolean = false,
        abis: List<String> = listOf("arm64-v8a", "armeabi-v7a"),
        thermal: ThermalState = ThermalState.NONE,
        gpuSupported: Boolean = true,
    ) = DeviceHardwareProfile(
        androidVersion = "14",
        sdkInt = 34,
        manufacturer = "Generic",
        modelName = "TestPhone",
        supportedAbis = abis,
        primaryAbi = abis.first(),
        cpuCoreCount = 8,
        totalRamMb = totalRamMb,
        availableRamMb = availableRamMb,
        isLowMemorySystem = isLowMemory,
        availableStorageMb = availableStorageMb,
        totalStorageMb = 128000L,
        glEsVersion = "3.2",
        hasVulkanSupport = true,
        vulkanVersionName = "Vulkan 1.3",
        gpuDelegateSupported = gpuSupported,
        supportedDelegates = listOf(AccelerationDelegate.CPU_XNNPACK, AccelerationDelegate.GPU_LITERT),
        batteryPercent = 82,
        isCharging = false,
        isBatterySaverEnabled = false,
        thermalState = thermal,
    )

    @Test
    fun flagshipDeviceAcceptsGemmaAndQwenModels() {
        val hw = hardware(totalRamMb = 8192L, availableRamMb = 3600L)
        val gemma = ModelCatalog.findById("gemma2-2b-it-gpu-int4")!!
        val report = ModelCompatibilityEvaluator.evaluate(gemma, hw)
        assertTrue(report.canRunOnDevice)
        assertEquals(CompatibilityStatus.COMPATIBLE, report.status)
    }

    @Test
    fun lowRamDeviceRejectsLargeModelAndRecommendsSmolLm() {
        val hw = hardware(totalRamMb = 3500L, availableRamMb = 1100L)
        val gemma = ModelCatalog.findById("gemma2-2b-it-gpu-int4")!!
        val report = ModelCompatibilityEvaluator.evaluate(gemma, hw)
        assertFalse(report.canRunOnDevice)
        assertEquals(CompatibilityStatus.INCOMPATIBLE_RAM, report.status)

        val recommended = ModelCompatibilityEvaluator.recommendBestLlm(ModelCatalog.entries, hw)
        assertNotNull(recommended)
        assertEquals("smollm2-360m-q4", recommended!!.id)
    }

    @Test
    fun lowStorageBlocksDownloadSafely() {
        val hw = hardware(availableStorageMb = 300L)
        val qwen = ModelCatalog.findById("qwen25-1.5b-it-int4")!!
        val report = ModelCompatibilityEvaluator.evaluate(qwen, hw, alreadyInstalled = false)
        assertFalse(report.canRunOnDevice)
        assertEquals(CompatibilityStatus.INCOMPATIBLE_STORAGE, report.status)
    }

    @Test
    fun severeThermalFlagsThermalCaution() {
        val hw = hardware(thermal = ThermalState.SEVERE)
        val smol = ModelCatalog.findById("smollm2-360m-q4")!!
        val report = ModelCompatibilityEvaluator.evaluate(smol, hw)
        assertTrue(report.canRunOnDevice)
        assertEquals(CompatibilityStatus.THERMAL_CAUTION, report.status)
    }
}
