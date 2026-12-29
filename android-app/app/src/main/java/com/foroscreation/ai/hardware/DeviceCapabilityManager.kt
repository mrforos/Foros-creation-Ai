package com.foroscreation.ai.hardware

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import org.tensorflow.lite.gpu.CompatibilityList
import java.io.File

/**
 * Inspects real Android hardware capabilities (RAM, storage, CPU ABIs, GPU/Vulkan/NNAPI delegates,
 * battery state, and thermal status) without assuming GPU or NPU acceleration is available.
 */
class DeviceCapabilityManager(private val context: Context) {

    fun inspectHardware(): DeviceHardwareProfile {
        val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        activityManager?.getMemoryInfo(memInfo)

        val totalRamMb = memInfo.totalMem / (1024L * 1024L)
        val availableRamMb = memInfo.availMem / (1024L * 1024L)

        val filesDir: File = context.filesDir
        val statFs = StatFs(filesDir.absolutePath)
        val availableStorageMb = statFs.availableBytes / (1024L * 1024L)
        val totalStorageMb = statFs.totalBytes / (1024L * 1024L)

        val glEsVersion = activityManager?.deviceConfigurationInfo?.glEsVersion ?: "Unknown"

        val vulkanFeature = context.packageManager.systemAvailableFeatures
            .firstOrNull { it.name == PackageManager.FEATURE_VULKAN_HARDWARE_VERSION }
        val hasVulkan = vulkanFeature != null
        val vulkanVersionName = vulkanFeature?.let { feature ->
            val v = feature.version
            val major = (v ushr 22) and 0x3FF
            val minor = (v ushr 12) and 0x3FF
            "Vulkan $major.$minor"
        }

        val gpuDelegateSupported = runCatching {
            CompatibilityList().use { list -> list.isDelegateSupportedOnThisDevice }
        }.getOrDefault(false)

        val delegates = buildList {
            add(AccelerationDelegate.CPU_XNNPACK)
            if (gpuDelegateSupported) {
                add(AccelerationDelegate.GPU_LITERT)
            }
            if (hasVulkan) {
                add(AccelerationDelegate.GPU_VULKAN)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 && Build.VERSION.SDK_INT <= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                add(AccelerationDelegate.NNAPI)
                add(AccelerationDelegate.ONNX_NNAPI)
            }
        }

        val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val batteryPct = if (level >= 0 && scale > 0) (level * 100) / scale else -1
        val plugged = batteryIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val isCharging = plugged != 0

        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isPowerSave = powerManager?.isPowerSaveMode ?: false
        val thermalState = detectThermalState(powerManager)

        val abis = Build.SUPPORTED_ABIS?.toList().orEmpty()
        return DeviceHardwareProfile(
            androidVersion = Build.VERSION.RELEASE ?: "Unknown",
            sdkInt = Build.VERSION.SDK_INT,
            manufacturer = Build.MANUFACTURER.replaceFirstChar { it.uppercase() },
            modelName = Build.MODEL ?: "Android Device",
            supportedAbis = abis,
            primaryAbi = abis.firstOrNull() ?: "unknown",
            cpuCoreCount = Runtime.getRuntime().availableProcessors().coerceAtLeast(1),
            totalRamMb = totalRamMb,
            availableRamMb = availableRamMb,
            isLowMemorySystem = memInfo.lowMemory,
            availableStorageMb = availableStorageMb,
            totalStorageMb = totalStorageMb,
            glEsVersion = glEsVersion,
            hasVulkanSupport = hasVulkan,
            vulkanVersionName = vulkanVersionName,
            gpuDelegateSupported = gpuDelegateSupported,
            supportedDelegates = delegates,
            batteryPercent = batteryPct,
            isCharging = isCharging,
            isBatterySaverEnabled = isPowerSave,
            thermalState = thermalState,
        )
    }

    private fun detectThermalState(powerManager: PowerManager?): ThermalState {
        if (powerManager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return ThermalState.UNSUPPORTED
        }
        return when (powerManager.currentThermalStatus) {
            PowerManager.THERMAL_STATUS_NONE -> ThermalState.NONE
            PowerManager.THERMAL_STATUS_LIGHT -> ThermalState.LIGHT
            PowerManager.THERMAL_STATUS_MODERATE -> ThermalState.MODERATE
            PowerManager.THERMAL_STATUS_SEVERE -> ThermalState.SEVERE
            PowerManager.THERMAL_STATUS_CRITICAL,
            PowerManager.THERMAL_STATUS_EMERGENCY,
            PowerManager.THERMAL_STATUS_SHUTDOWN -> ThermalState.CRITICAL
            else -> ThermalState.UNSUPPORTED
        }
    }

    fun recommendedThreadCount(profile: DeviceHardwareProfile): Int {
        val base = (profile.cpuCoreCount / 2).coerceIn(2, 6)
        return when {
            profile.thermalState.isThrottled -> 2
            profile.isBatterySaverEnabled -> 2
            else -> base
        }
    }

    fun recommendedMaxTokens(profile: DeviceHardwareProfile, userCap: Int): Int {
        val thermalCap = when {
            profile.thermalState == ThermalState.CRITICAL -> 128
            profile.thermalState == ThermalState.SEVERE -> 256
            profile.isBatterySaverEnabled -> 384
            profile.availableRamMb < 1200 -> 384
            else -> userCap
        }
        return thermalCap.coerceAtMost(userCap).coerceAtLeast(64)
    }
}
