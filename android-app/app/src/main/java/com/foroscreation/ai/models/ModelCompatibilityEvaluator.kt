package com.foroscreation.ai.models

import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.hardware.ThermalState

enum class CompatibilityStatus(val label: String) {
    COMPATIBLE("Compatible"),
    THERMAL_CAUTION("Compatible (Thermal Caution)"),
    INCOMPATIBLE_ABI("Unsupported CPU Architecture"),
    INCOMPATIBLE_RAM("Insufficient RAM"),
    INCOMPATIBLE_STORAGE("Insufficient Storage"),
}

data class ModelCompatibilityReport(
    val entry: ModelCatalogEntry,
    val status: CompatibilityStatus,
    val reason: String,
    val isRecommended: Boolean,
) {
    val canRunOnDevice: Boolean
        get() = status == CompatibilityStatus.COMPATIBLE || status == CompatibilityStatus.THERMAL_CAUTION
}

/**
 * Pure Kotlin capability evaluator enforcing strict RAM, storage, ABI, and thermal gates
 * so incompatible models cannot crash the app with OOM errors.
 */
object ModelCompatibilityEvaluator {

    private const val STORAGE_SAFETY_MARGIN_BYTES = 256L * 1024L * 1024L

    fun evaluate(
        entry: ModelCatalogEntry,
        hardware: DeviceHardwareProfile,
        alreadyInstalled: Boolean = false,
    ): ModelCompatibilityReport {
        val abiMatch = entry.requiredAbis.any { it in hardware.supportedAbis }
        if (!abiMatch) {
            return ModelCompatibilityReport(
                entry = entry,
                status = CompatibilityStatus.INCOMPATIBLE_ABI,
                reason = "Requires ${entry.requiredAbis.joinToString("/")} CPU, device runs ${hardware.primaryAbi}.",
                isRecommended = false,
            )
        }

        if (hardware.totalRamMb < entry.minTotalRamMb) {
            return ModelCompatibilityReport(
                entry = entry,
                status = CompatibilityStatus.INCOMPATIBLE_RAM,
                reason = "Requires at least ${entry.minTotalRamMb} MB total RAM (device has ${hardware.totalRamMb} MB).",
                isRecommended = false,
            )
        }

        if (hardware.isLowMemorySystem || hardware.availableRamMb < (entry.minAvailableRamMb * 65L) / 100L) {
            return ModelCompatibilityReport(
                entry = entry,
                status = CompatibilityStatus.INCOMPATIBLE_RAM,
                reason = "Available RAM is low (${hardware.availableRamMb} MB free; needs ${entry.minAvailableRamMb} MB).",
                isRecommended = false,
            )
        }

        val requiredStorageMb = ((entry.sizeBytes + STORAGE_SAFETY_MARGIN_BYTES) / (1024L * 1024L))
        if (!alreadyInstalled && hardware.availableStorageMb < requiredStorageMb) {
            return ModelCompatibilityReport(
                entry = entry,
                status = CompatibilityStatus.INCOMPATIBLE_STORAGE,
                reason = "Needs ${requiredStorageMb} MB free internal storage (${hardware.availableStorageMb} MB available).",
                isRecommended = false,
            )
        }

        if (hardware.thermalState == ThermalState.SEVERE || hardware.thermalState == ThermalState.CRITICAL) {
            return ModelCompatibilityReport(
                entry = entry,
                status = CompatibilityStatus.THERMAL_CAUTION,
                reason = "Device temperature is ${hardware.thermalState.label}; heavy inference may throttle or pause.",
                isRecommended = false,
            )
        }

        return ModelCompatibilityReport(
            entry = entry,
            status = CompatibilityStatus.COMPATIBLE,
            reason = if (entry.prefersGpu && !hardware.gpuDelegateSupported) {
                "Runs on CPU fallback (no compatible GPU delegate detected; slower token rate)."
            } else {
                "Verified compatible with ${hardware.primaryAbi} and ${hardware.totalRamMb} MB RAM."
            },
            isRecommended = false,
        )
    }

    fun recommendBestLlm(
        entries: List<ModelCatalogEntry>,
        hardware: DeviceHardwareProfile,
    ): ModelCatalogEntry? {
        val candidates = entries
            .filter { it.category == ModelCategory.LLM_CHAT }
            .filter { evaluate(it, hardware).canRunOnDevice }
            .sortedByDescending { it.minTotalRamMb }
        return candidates.firstOrNull()
    }

    fun evaluateCatalog(
        entries: List<ModelCatalogEntry>,
        hardware: DeviceHardwareProfile,
        installedIds: Set<String>,
    ): List<ModelCompatibilityReport> {
        val recommendedId = recommendBestLlm(entries, hardware)?.id
        return entries.map { entry ->
            val report = evaluate(entry, hardware, alreadyInstalled = entry.id in installedIds)
            report.copy(isRecommended = entry.id == recommendedId && report.canRunOnDevice)
        }
    }
}
