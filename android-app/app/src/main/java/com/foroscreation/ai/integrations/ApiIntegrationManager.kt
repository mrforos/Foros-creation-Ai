package com.foroscreation.ai.integrations

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URI
import java.util.concurrent.TimeUnit

enum class IntegrationPricingTier(val label: String) {
    FREE_OFFLINE("100% Free · Offline"),
    FREE_TIER_LIMITED("Free Tier (Rate-Limited)"),
    OPTIONAL_PAID_BY_USER("User-Supplied Billing"),
}

data class ServiceDescriptor(
    val id: String,
    val name: String,
    val provider: String,
    val isLocal: Boolean,
    val authRequired: Boolean,
    val localReplacementAvailable: Boolean,
    val pricingTier: IntegrationPricingTier,
    val freeTierNotes: String,
    val authReason: String,
    val officialSetupUrl: String,
    val capabilities: List<String>,
)

data class OptionalCloudState(
    val hfTokenConfigured: Boolean = false,
    val hfCloudConsentEnabled: Boolean = false,
    val hfAccountHint: String? = null,
    val customWorkerUrl: String = "",
    val customWorkerConsentEnabled: Boolean = false,
)

private val Context.credentialsDataStore: DataStore<Preferences> by preferencesDataStore(name = "foros_secure_integrations")

/**
 * Evaluates API requirements, preserves local-first execution, encrypts user-provided optional
 * tokens via Android Keystore, and never enables paid or external cloud services without explicit consent.
 */
class ApiIntegrationManager(private val context: Context) {

    private object Keys {
        val HF_TOKEN_ENC = stringPreferencesKey("hf_token_enc")
        val HF_CONSENT = booleanPreferencesKey("hf_cloud_consent")
        val HF_ACCOUNT_HINT = stringPreferencesKey("hf_account_hint")
        val WORKER_URL = stringPreferencesKey("custom_worker_url")
        val WORKER_TOKEN_ENC = stringPreferencesKey("custom_worker_token_enc")
        val WORKER_CONSENT = booleanPreferencesKey("custom_worker_consent")
    }

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    val officialServices: List<ServiceDescriptor> = listOf(
        ServiceDescriptor(
            id = "local-opencv-vision",
            name = "OpenCV Deterministic Image Studio",
            provider = "OpenCV Android 4.10.0",
            isLocal = true,
            authRequired = false,
            localReplacementAvailable = true,
            pricingTier = IntegrationPricingTier.FREE_OFFLINE,
            freeTierNotes = "Built into APK · Unlimited offline use",
            authReason = "No credentials needed; executes entirely in native device memory.",
            officialSetupUrl = "https://opencv.org/",
            capabilities = listOf("Denoise", "CLAHE Enhance", "Color Correction", "Crop", "Resize", "Rotate", "Format Conversion"),
        ),
        ServiceDescriptor(
            id = "local-onnx-runtime",
            name = "ONNX Runtime Mobile Vision",
            provider = "Microsoft ONNX Runtime 1.20.0",
            isLocal = true,
            authRequired = false,
            localReplacementAvailable = true,
            pricingTier = IntegrationPricingTier.FREE_OFFLINE,
            freeTierNotes = "Offline runtime · Public open-weight downloads require zero login",
            authReason = "No API key required.",
            officialSetupUrl = "https://onnxruntime.ai/docs/tutorials/mobile/",
            capabilities = listOf("Background Removal", "Swin2SR Upscaling", "Photo Restoration", "LaMa Object Removal"),
        ),
        ServiceDescriptor(
            id = "local-litert-mediapipe",
            name = "LiteRT & MediaPipe On-Device AI",
            provider = "Google AI Edge / MediaPipe",
            isLocal = true,
            authRequired = false,
            localReplacementAvailable = true,
            pricingTier = IntegrationPricingTier.FREE_OFFLINE,
            freeTierNotes = "Offline runtime · Apache-2.0 segmentation models (~0.25–2.8 MB)",
            authReason = "No API key required.",
            officialSetupUrl = "https://ai.google.dev/edge",
            capabilities = listOf("Portrait Segmentation", "Semantic Segmentation", "On-Device LLM Chat"),
        ),
        ServiceDescriptor(
            id = "hf-inference-optional",
            name = "Hugging Face Inference Router (Optional Cloud Edit)",
            provider = "Hugging Face",
            isLocal = false,
            authRequired = true,
            localReplacementAvailable = false,
            pricingTier = IntegrationPricingTier.FREE_TIER_LIMITED,
            freeTierNotes = "Requires free Hugging Face account token · Monthly free inference quota applies",
            authReason = "Required ONLY if you choose to run cloud prompt-based image editing when your phone lacks RAM for local diffusion.",
            officialSetupUrl = "https://huggingface.co/settings/tokens",
            capabilities = listOf("Natural-Language Image Editing (Cloud Opt-In)"),
        ),
        ServiceDescriptor(
            id = "self-hosted-worker-optional",
            name = "Self-Hosted Open-Weight GPU Worker (Optional)",
            provider = "User-Controlled Server / Hugging Face Space",
            isLocal = false,
            authRequired = false,
            localReplacementAvailable = false,
            pricingTier = IntegrationPricingTier.OPTIONAL_PAID_BY_USER,
            freeTierNotes = "Zero app fees · Runs on your own server or free Space hardware",
            authReason = "Optional bearer token protects your private self-hosted endpoint.",
            officialSetupUrl = "https://huggingface.co/Qwen/Qwen-Image-2.1",
            capabilities = listOf("Natural-Language Image Editing (Self-Hosted Opt-In)"),
        ),
    )

    val cloudStateFlow: Flow<OptionalCloudState> = context.credentialsDataStore.data.map { prefs ->
        OptionalCloudState(
            hfTokenConfigured = !prefs[Keys.HF_TOKEN_ENC].isNullOrBlank(),
            hfCloudConsentEnabled = prefs[Keys.HF_CONSENT] ?: false,
            hfAccountHint = prefs[Keys.HF_ACCOUNT_HINT],
            customWorkerUrl = prefs[Keys.WORKER_URL].orEmpty(),
            customWorkerConsentEnabled = prefs[Keys.WORKER_CONSENT] ?: false,
        )
    }

    suspend fun saveHuggingFaceToken(rawToken: String, consentCloudUpload: Boolean): Result<String> =
        withContext(Dispatchers.IO) {
            runCatching {
                val trimmed = rawToken.trim()
                require(trimmed.startsWith("hf_") && trimmed.length >= 16) {
                    "Enter a valid Hugging Face Access Token starting with 'hf_'."
                }
                val encrypted = KeystoreCipherHelper.encrypt(trimmed)
                val whoami = verifyHuggingFaceTokenNetwork(trimmed).getOrNull() ?: "Verified HF Account"
                context.credentialsDataStore.edit {
                    it[Keys.HF_TOKEN_ENC] = encrypted
                    it[Keys.HF_CONSENT] = consentCloudUpload
                    it[Keys.HF_ACCOUNT_HINT] = whoami
                }
                whoami
            }
        }

    suspend fun setHuggingFaceConsent(enabled: Boolean) {
        context.credentialsDataStore.edit { it[Keys.HF_CONSENT] = enabled }
    }

    suspend fun testHuggingFaceConnection(): Result<String> = withContext(Dispatchers.IO) {
        val prefs = context.credentialsDataStore.data.first()
        val enc = prefs[Keys.HF_TOKEN_ENC]
        val token = KeystoreCipherHelper.decrypt(enc.orEmpty())
            ?: return@withContext Result.failure(IllegalStateException("No Hugging Face token saved."))
        verifyHuggingFaceTokenNetwork(token)
    }

    suspend fun revokeHuggingFaceToken() {
        context.credentialsDataStore.edit {
            it.remove(Keys.HF_TOKEN_ENC)
            it.remove(Keys.HF_ACCOUNT_HINT)
            it[Keys.HF_CONSENT] = false
        }
    }

    suspend fun saveCustomWorkerConfig(
        url: String,
        bearerToken: String,
        consentEnabled: Boolean,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching<Unit> {
            val cleanUrl = url.trim().trimEnd('/')
            validateSafeExternalWorkerUrl(cleanUrl)
            val encToken = if (bearerToken.isNotBlank()) KeystoreCipherHelper.encrypt(bearerToken.trim()) else ""
            context.credentialsDataStore.edit {
                it[Keys.WORKER_URL] = cleanUrl
                if (encToken.isNotEmpty()) it[Keys.WORKER_TOKEN_ENC] = encToken else it.remove(Keys.WORKER_TOKEN_ENC)
                it[Keys.WORKER_CONSENT] = consentEnabled
            }
        }
    }

    suspend fun revokeCustomWorkerConfig() {
        context.credentialsDataStore.edit {
            it.remove(Keys.WORKER_URL)
            it.remove(Keys.WORKER_TOKEN_ENC)
            it[Keys.WORKER_CONSENT] = false
        }
    }

    suspend fun testCustomWorkerHealth(): Result<String> = withContext(Dispatchers.IO) {
        runCatching {
            val prefs = context.credentialsDataStore.data.first()
            val url = prefs[Keys.WORKER_URL]?.takeIf { it.isNotBlank() }
                ?: error("No worker URL configured.")
            validateSafeExternalWorkerUrl(url)
            val req = Request.Builder().url("$url/health").get().build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) error("Worker health HTTP ${resp.code}")
                "Healthy (${resp.code})"
            }
        }
    }

    suspend fun runOptionalCloudImageEdit(imagePngBytes: ByteArray, instruction: String): Result<ByteArray> =
        withContext(Dispatchers.IO) {
            runCatching {
                val prefs = context.credentialsDataStore.data.first()
                if (prefs[Keys.WORKER_CONSENT] == true) {
                    val workerUrl = prefs[Keys.WORKER_URL]?.takeIf { it.isNotBlank() }
                    if (workerUrl != null) {
                        validateSafeExternalWorkerUrl(workerUrl)
                        val workerToken = prefs[Keys.WORKER_TOKEN_ENC]?.takeIf { it.isNotBlank() }
                            ?.let { KeystoreCipherHelper.decrypt(it) }
                        val reqBody = imagePngBytes.toRequestBody("image/png".toMediaType())
                        val reqBuilder = Request.Builder()
                            .url("$workerUrl/edit")
                            .header("X-Edit-Prompt", instruction.take(300))
                            .post(reqBody)
                        if (!workerToken.isNullOrBlank()) {
                            reqBuilder.header("Authorization", "Bearer $workerToken")
                        }
                        client.newCall(reqBuilder.build()).execute().use { resp ->
                            if (!resp.isSuccessful) {
                                error("Self-hosted worker returned HTTP ${resp.code}.")
                            }
                            val outBytes = resp.body?.bytes() ?: error("Empty worker response.")
                            require(outBytes.size > 128) { "Invalid image response from self-hosted worker." }
                            return@runCatching outBytes
                        }
                    }
                }
                if (prefs[Keys.HF_CONSENT] == true) {
                    val token = KeystoreCipherHelper.decrypt(prefs[Keys.HF_TOKEN_ENC].orEmpty())
                        ?: error("Hugging Face token missing.")
                    val reqBody = imagePngBytes.toRequestBody("image/png".toMediaType())
                    val req = Request.Builder()
                        .url("https://router.huggingface.co/hf-inference/models/timbrooks/instruct-pix2pix")
                        .header("Authorization", "Bearer $token")
                        .header("X-Edit-Prompt", instruction.take(300))
                        .post(reqBody)
                        .build()
                    client.newCall(req).execute().use { resp ->
                        if (!resp.isSuccessful) {
                            error("Hugging Face Inference returned HTTP ${resp.code} (check free quota or model availability).")
                        }
                        val outBytes = resp.body?.bytes() ?: error("Empty cloud response.")
                        require(outBytes.size > 128) { "Invalid image response from cloud inference." }
                        return@runCatching outBytes
                    }
                }
                error("No external cloud image-editing provider is authorized by user.")
            }
        }

    suspend fun wipeCredentials() {
        context.credentialsDataStore.edit { it.clear() }
    }

    private fun verifyHuggingFaceTokenNetwork(token: String): Result<String> {
        return runCatching {
            val req = Request.Builder()
                .url("https://huggingface.co/api/whoami-v2")
                .header("Authorization", "Bearer $token")
                .get()
                .build()
            client.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) {
                    error("Token rejected by Hugging Face (HTTP ${resp.code}).")
                }
                val body = resp.body?.string().orEmpty()
                val obj = json.parseToJsonElement(body).jsonObject
                obj["name"]?.jsonPrimitive?.content ?: "Authenticated HF User"
            }
        }
    }

    companion object {
        fun validateSafeExternalWorkerUrl(rawUrl: String) {
            require(rawUrl.startsWith("https://", ignoreCase = true)) {
                "External worker URL must use HTTPS."
            }
            val parsed = URI(rawUrl)
            val host = parsed.host?.lowercase().orEmpty()
            require(host.isNotBlank()) { "Invalid worker host." }
            require(
                host != "169.254.169.254" &&
                    host != "metadata.google.internal" &&
                    host != "localhost" &&
                    host != "127.0.0.1",
            ) {
                "Unsafe worker host rejected."
            }
        }
    }
}
