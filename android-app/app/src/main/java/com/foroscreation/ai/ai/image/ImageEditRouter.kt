package com.foroscreation.ai.ai.image

import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import com.foroscreation.ai.integrations.OptionalCloudState
import com.foroscreation.ai.models.ModelCatalog
import com.foroscreation.ai.models.ModelCatalogEntry
import com.foroscreation.ai.models.ModelCategory
import com.foroscreation.ai.models.ModelCompatibilityEvaluator

enum class ImageOperation(val displayName: String) {
    BACKGROUND_REMOVAL("Background Removal"),
    OBJECT_REMOVAL("Object Removal"),
    INPAINTING("Image Inpainting"),
    ENHANCEMENT("Image Enhancement"),
    UPSCALING("Image Upscaling"),
    RESTORATION("Image Restoration"),
    DENOISING("Image Denoising"),
    COLOR_CORRECTION("Color Correction"),
    SEGMENTATION("Image Segmentation"),
    NATURAL_LANGUAGE_EDIT("Natural-Language Editing"),
    IMAGE_GENERATION("Image Generation"),
    FORMAT_CONVERSION("Format Conversion"),
}

sealed interface RoutingDecision {
    data class LocalNeuralModel(
        val operation: ImageOperation,
        val entry: ModelCatalogEntry,
        val installed: InstalledModelEntity,
        val rationale: String,
    ) : RoutingDecision

    data class BuiltInOpenCv(
        val operation: ImageOperation,
        val engineLabel: String,
        val rationale: String,
    ) : RoutingDecision

    data class OptionalCloudOptIn(
        val operation: ImageOperation,
        val providerLabel: String,
        val rationale: String,
    ) : RoutingDecision

    data class Unavailable(
        val operation: ImageOperation,
        val missingModelNames: List<String>,
        val explanation: String,
    ) : RoutingDecision
}

/**
 * Selects the optimal local-first model or deterministic engine for any image-editing operation
 * using device RAM, thermal limits, compatibility status, and model quality rank.
 */
object ImageEditRouter {

    fun classifyInstruction(instruction: String): ImageOperation {
        val q = instruction.trim().lowercase()
        return when {
            q.contains("remove background") || q.contains("transparent") || q.contains("cutout") ->
                ImageOperation.BACKGROUND_REMOVAL
            q.contains("segment") || q.contains("mask person") || q.contains("foreground mask") ->
                ImageOperation.SEGMENTATION
            q.contains("remove object") || q.contains("erase") ->
                ImageOperation.OBJECT_REMOVAL
            q.contains("inpaint") || q.contains("fill mask") ->
                ImageOperation.INPAINTING
            q.contains("upscale") || q.contains("super resolution") || q.contains("hd") || q.contains("4k") ->
                ImageOperation.UPSCALING
            q.contains("restore") || q.contains("old photo") || q.contains("fix blur") || q.contains("unblur") ->
                ImageOperation.RESTORATION
            q.contains("denoise") || q.contains("grain") || q.contains("noise") ->
                ImageOperation.DENOISING
            q.contains("color") || q.contains("white balance") || q.contains("warm") || q.contains("vibrant") ->
                ImageOperation.COLOR_CORRECTION
            q.contains("enhance") || q.contains("clarity") || q.contains("sharpen") ->
                ImageOperation.ENHANCEMENT
            q.contains("convert") || q.contains("webp") || q.contains("jpeg") || q.contains("png") ->
                ImageOperation.FORMAT_CONVERSION
            q.contains("generate image") || q.contains("create image from scratch") ->
                ImageOperation.IMAGE_GENERATION
            else -> ImageOperation.NATURAL_LANGUAGE_EDIT
        }
    }

    fun selectBestRoute(
        operation: ImageOperation,
        hardware: DeviceHardwareProfile,
        installedModels: List<InstalledModelEntity>,
        cloudState: OptionalCloudState,
    ): RoutingDecision {
        val desiredCategories = when (operation) {
            ImageOperation.BACKGROUND_REMOVAL -> listOf(ModelCategory.BG_REMOVAL)
            ImageOperation.SEGMENTATION -> listOf(ModelCategory.SEGMENTATION, ModelCategory.BG_REMOVAL)
            ImageOperation.OBJECT_REMOVAL, ImageOperation.INPAINTING -> listOf(ModelCategory.INPAINT)
            ImageOperation.UPSCALING -> listOf(ModelCategory.UPSCALE, ModelCategory.RESTORATION)
            ImageOperation.RESTORATION -> listOf(ModelCategory.RESTORATION, ModelCategory.UPSCALE)
            ImageOperation.NATURAL_LANGUAGE_EDIT, ImageOperation.IMAGE_GENERATION -> listOf(ModelCategory.IMAGE_EDIT_GEN)
            ImageOperation.ENHANCEMENT,
            ImageOperation.DENOISING,
            ImageOperation.COLOR_CORRECTION,
            ImageOperation.FORMAT_CONVERSION -> emptyList()
        }

        val matchingInstalled = installedModels
            .mapNotNull { inst -> ModelCatalog.findById(inst.modelId)?.let { it to inst } }
            .filter { (entry, _) -> entry.category in desiredCategories }
            .filter { (entry, _) ->
                ModelCompatibilityEvaluator.evaluate(entry, hardware, alreadyInstalled = true).canRunOnDevice
            }
            .sortedWith(
                compareByDescending<Pair<ModelCatalogEntry, InstalledModelEntity>> { (entry, _) ->
                    // Under thermal throttling or tight RAM, favor lighter models; otherwise favor qualityRank
                    if (hardware.thermalState.isThrottled || hardware.availableRamMb < 1400L) {
                        -entry.sizeMb.toInt()
                    } else {
                        entry.qualityRank
                    }
                },
            )

        val chosen = matchingInstalled.firstOrNull()
        if (chosen != null) {
            return RoutingDecision.LocalNeuralModel(
                operation = operation,
                entry = chosen.first,
                installed = chosen.second,
                rationale = "Selected local ${chosen.first.runtime.displayName}: ${chosen.first.name}.",
            )
        }

        return when (operation) {
            ImageOperation.ENHANCEMENT -> RoutingDecision.BuiltInOpenCv(
                operation = operation,
                engineLabel = "OpenCV CLAHE + Bilateral",
                rationale = "Deterministic on-device OpenCV enhancement (no extra weights needed).",
            )
            ImageOperation.DENOISING -> RoutingDecision.BuiltInOpenCv(
                operation = operation,
                engineLabel = "OpenCV Non-Local Means Denoiser",
                rationale = "Deterministic on-device OpenCV noise reduction.",
            )
            ImageOperation.COLOR_CORRECTION -> RoutingDecision.BuiltInOpenCv(
                operation = operation,
                engineLabel = "OpenCV Auto White-Balance & Tone",
                rationale = "Deterministic on-device Lab/RGB color calibration.",
            )
            ImageOperation.FORMAT_CONVERSION -> RoutingDecision.BuiltInOpenCv(
                operation = operation,
                engineLabel = "Android Native Codec (PNG/JPEG/WebP)",
                rationale = "Lossless or high-quality local format conversion.",
            )
            ImageOperation.OBJECT_REMOVAL, ImageOperation.INPAINTING -> RoutingDecision.BuiltInOpenCv(
                operation = operation,
                engineLabel = "OpenCV Telea Inpaint (Classical Fallback)",
                rationale = "LaMa ONNX is not installed; falling back explicitly to classical non-generative Telea fill.",
            )
            ImageOperation.NATURAL_LANGUAGE_EDIT, ImageOperation.IMAGE_GENERATION -> {
                if (cloudState.customWorkerConsentEnabled && cloudState.customWorkerUrl.isNotBlank()) {
                    RoutingDecision.OptionalCloudOptIn(
                        operation = operation,
                        providerLabel = "Self-Hosted Open-Weight GPU Worker (User URL)",
                        rationale = "Local generative model unavailable; routing via user-authorized self-hosted worker.",
                    )
                } else if (cloudState.hfCloudConsentEnabled && cloudState.hfTokenConfigured) {
                    RoutingDecision.OptionalCloudOptIn(
                        operation = operation,
                        providerLabel = "Hugging Face Inference Router (User Token)",
                        rationale = "Local generative model unavailable; routing via user-authorized Hugging Face token.",
                    )
                } else {
                    RoutingDecision.Unavailable(
                        operation = operation,
                        missingModelNames = listOf("Mobile Natural-Language Image Editor (ONNX Bundle)"),
                        explanation = "No local generative editing model is installed, and optional cloud/worker inference is disabled. " +
                            "Side-load a verified mobile diffusion bundle or authorize an optional provider in Integrations.",
                    )
                }
            }
            else -> {
                val suggested = ModelCatalog.allEntries()
                    .filter { it.category in desiredCategories }
                    .map { it.name }
                    .take(3)
                RoutingDecision.Unavailable(
                    operation = operation,
                    missingModelNames = suggested,
                    explanation = "No compatible local model installed for ${operation.displayName}. " +
                        "Install ${suggested.firstOrNull() ?: "a compatible model"} in AI Models or Integrations.",
                )
            }
        }
    }
}
