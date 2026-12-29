package com.foroscreation.ai.hardware

enum class ThermalState(val label: String, val isThrottled: Boolean) {
    NONE("Cool", false),
    LIGHT("Warm", false),
    MODERATE("Moderate Load", false),
    SEVERE("Hot — Reducing Load", true),
    CRITICAL("Critical — Pause Heavy AI", true),
    UNSUPPORTED("Sensor Unavailable", false),
}

enum class AccelerationDelegate(val displayName: String) {
    CPU_XNNPACK("CPU (XNNPACK)"),
    GPU_LITERT("GPU Delegate (OpenGL/OpenCL)"),
    GPU_VULKAN("Vulkan GPU"),
    NNAPI("Android NNAPI"),
    ONNX_NNAPI("ONNX NNAPI"),
}

data class DeviceHardwareProfile(
    val androidVersion: String,
    val sdkInt: Int,
    val manufacturer: String,
    val modelName: String,
    val supportedAbis: List<String>,
    val primaryAbi: String,
    val cpuCoreCount: Int,
    val totalRamMb: Long,
    val availableRamMb: Long,
    val isLowMemorySystem: Boolean,
    val availableStorageMb: Long,
    val totalStorageMb: Long,
    val glEsVersion: String,
    val hasVulkanSupport: Boolean,
    val vulkanVersionName: String?,
    val gpuDelegateSupported: Boolean,
    val supportedDelegates: List<AccelerationDelegate>,
    val batteryPercent: Int,
    val isCharging: Boolean,
    val isBatterySaverEnabled: Boolean,
    val thermalState: ThermalState,
    val capturedAtMillis: Long = System.currentTimeMillis(),
) {
    val deviceSummary: String
        get() = "$manufacturer $modelName · Android $androidVersion (API $sdkInt) · $primaryAbi"

    val memoryPressureRatio: Float
        get() = if (totalRamMb <= 0L) 1f else 1f - (availableRamMb.toFloat() / totalRamMb.toFloat())
}
