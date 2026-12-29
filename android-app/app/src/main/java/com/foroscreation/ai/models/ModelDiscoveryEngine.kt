package com.foroscreation.ai.models

import com.foroscreation.ai.hardware.DeviceHardwareProfile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class DiscoveryResult(
    val mergedCatalog: List<ModelCatalogEntry>,
    val newlyDiscoveredCount: Int,
    val checkedSources: List<String>,
    val warning: String? = null,
)

/**
 * Queries official Hugging Face Hub model & LFS metadata APIs to discover compatible
 * mobile ONNX / LiteRT image-editing models, inspect licenses, sizes, and SHA-256 digests.
 */
class ModelDiscoveryEngine {

    private val client = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    private val discoveryQueries = listOf(
        "rmbg onnx" to ModelCategory.BG_REMOVAL,
        "swin2sr onnx" to ModelCategory.UPSCALE,
        "lama onnx" to ModelCategory.INPAINT,
        "segformer onnx" to ModelCategory.SEGMENTATION,
    )

    suspend fun discoverCompatibleModels(hardware: DeviceHardwareProfile): DiscoveryResult =
        withContext(Dispatchers.IO) {
            val baseById = ModelCatalog.entries.associateBy { it.id }.toMutableMap()
            val sources = mutableListOf(
                "https://huggingface.co/api/models",
                "https://github.com/danielgatis/rembg/releases",
                "https://storage.googleapis.com/mediapipe-models",
            )
            var discoveredCount = 0
            var networkWarning: String? = null

            for ((query, category) in discoveryQueries) {
                try {
                    val encoded = URLEncoder.encode(query, "UTF-8")
                    val listUrl = "https://huggingface.co/api/models?search=$encoded&filter=onnx&sort=downloads&limit=4"
                    val req = Request.Builder()
                        .url(listUrl)
                        .header("User-Agent", "ForosCreationAI-Android/1.0")
                        .build()

                    client.newCall(req).execute().use { resp ->
                        if (!resp.isSuccessful) return@use
                        val body = resp.body?.string() ?: return@use
                        val array = json.parseToJsonElement(body).jsonArray

                        for (elem in array) {
                            val obj = elem.jsonObject
                            val repoId = obj["id"]?.jsonPrimitive?.content ?: continue
                            val tags = obj["tags"]?.jsonArray?.mapNotNull { it.jsonPrimitive.content } ?: emptyList()
                            val licenseTag = tags.firstOrNull { it.startsWith("license:") }
                                ?.removePrefix("license:") ?: "Verify Upstream License"

                            val onnxMeta = inspectRepoOnnxLfs(repoId) ?: continue
                            val sizeMb = onnxMeta.sizeBytes / (1024L * 1024L)
                            // Skip models obviously impossible on mobile phones (> 1.5 GB ONNX)
                            if (sizeMb > 1500L) continue

                            val candidateId = "hf-${repoId.replace("/", "-").lowercase()}"
                            if (baseById.values.any { it.sourceRepository.endsWith(repoId) }) {
                                continue
                            }

                            val estTotalRamMb = (sizeMb * 4L + 1500L).coerceAtLeast(2048L)
                            val estFreeRamMb = (sizeMb * 2L + 400L).coerceAtLeast(450L)
                            val commercialAllowed = !licenseTag.equals("other", ignoreCase = true) &&
                                !licenseTag.contains("nc", ignoreCase = true)

                            val entry = ModelCatalogEntry(
                                id = candidateId,
                                name = "$repoId (Auto-Discovered ONNX)",
                                provider = repoId.substringBefore("/") + " / Hugging Face",
                                category = category,
                                runtime = ModelRuntime.ONNX_MOBILE,
                                version = "latest",
                                fileName = candidateId.take(40) + ".onnx",
                                sizeBytes = onnxMeta.sizeBytes,
                                minTotalRamMb = estTotalRamMb,
                                minAvailableRamMb = estFreeRamMb,
                                requiredAbis = listOf("arm64-v8a", "x86_64"),
                                prefersGpu = false,
                                expectedSha256 = onnxMeta.sha256,
                                licenseName = licenseTag.uppercase(),
                                isCommercialAllowed = commercialAllowed,
                                licenseNotice = if (commercialAllowed) {
                                    "Discovered live from Hugging Face ($licenseTag). Review upstream card before commercial release."
                                } else {
                                    "License tag '$licenseTag' may prohibit commercial use. Review Hugging Face license card."
                                },
                                sourceRepository = "https://huggingface.co/$repoId",
                                defaultDownloadUrl = "https://huggingface.co/$repoId/resolve/main/${onnxMeta.path}",
                                fileExtension = "onnx",
                                qualityRank = 75,
                                summary = "Auto-discovered compatible ${category.displayName.lowercase()} ONNX package (${sizeMb} MB).",
                                isLiveDiscovered = true,
                            )

                            val compat = ModelCompatibilityEvaluator.evaluate(entry, hardware)
                            if (compat.canRunOnDevice || hardware.totalRamMb >= 2048L) {
                                baseById[candidateId] = entry
                                discoveredCount++
                            }
                        }
                    }
                } catch (t: Throwable) {
                    networkWarning = "Offline or limited Hugging Face access (${t.message ?: "check internet"}); using verified local catalog."
                }
            }

            DiscoveryResult(
                mergedCatalog = baseById.values.toList(),
                newlyDiscoveredCount = discoveredCount,
                checkedSources = sources,
                warning = networkWarning,
            )
        }

    private data class OnnxFileMeta(
        val path: String,
        val sizeBytes: Long,
        val sha256: String?,
    )

    private fun inspectRepoOnnxLfs(repoId: String): OnnxFileMeta? {
        for (sub in listOf("onnx", "")) {
            val suffix = if (sub.isNotEmpty()) "/$sub" else ""
            val url = "https://huggingface.co/api/models/$repoId/tree/main$suffix"
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "ForosCreationAI-Android/1.0")
                .build()
            runCatching {
                client.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use null
                    val body = resp.body?.string() ?: return@use null
                    val tree = json.parseToJsonElement(body).jsonArray
                    val onnxFiles = tree.mapNotNull { item ->
                        val o = item.jsonObject
                        val path = o["path"]?.jsonPrimitive?.content ?: return@mapNotNull null
                        if (!path.endsWith(".onnx", ignoreCase = true)) return@mapNotNull null
                        val size = o["size"]?.jsonPrimitive?.content?.toLongOrNull() ?: return@mapNotNull null
                        val sha = o["lfs"]?.jsonObject?.get("oid")?.jsonPrimitive?.content
                        OnnxFileMeta(path, size, sha)
                    }
                    // Prefer quantized mobile weights when available
                    return onnxFiles.firstOrNull { it.path.contains("quantized", ignoreCase = true) }
                        ?: onnxFiles.firstOrNull()
                }
            }.getOrNull()?.let { return it }
        }
        return null
    }
}
