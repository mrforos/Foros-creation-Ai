package com.foroscreation.ai.ai.image

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import com.foroscreation.ai.data.db.ForosDatabase
import com.foroscreation.ai.data.db.ImageEditHistoryEntity
import com.foroscreation.ai.hardware.DeviceCapabilityManager
import com.foroscreation.ai.integrations.ApiIntegrationManager
import com.foroscreation.ai.models.ModelCatalog
import com.foroscreation.ai.models.ModelRuntime
import com.foroscreation.ai.models.ModelStorageManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import org.opencv.android.OpenCVLoader
import org.opencv.android.Utils
import org.opencv.core.Core
import org.opencv.core.CvType
import org.opencv.core.Mat
import org.opencv.core.Scalar
import org.opencv.core.Size
import org.opencv.imgproc.Imgproc
import org.opencv.photo.Photo
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID

enum class ExportImageFormat(val extension: String, val mimeType: String, val compressFormat: Bitmap.CompressFormat) {
    PNG("png", "image/png", Bitmap.CompressFormat.PNG),
    JPEG("jpg", "image/jpeg", Bitmap.CompressFormat.JPEG),
    WEBP("webp", "image/webp", Bitmap.CompressFormat.WEBP_LOSSY),
}

data class ImageEditResult(
    val outputFile: File,
    val operationLabel: String,
    val engineUsed: String,
    val isGenerativeAi: Boolean,
    val width: Int,
    val height: Int,
)

data class AdjustmentParams(
    val brightness: Float = 0f,
    val contrast: Float = 1f,
    val saturation: Float = 1f,
    val sharpness: Float = 0f,
)

/**
 * Unified local-first Image Editing Engine powered by ImageEditRouter, ONNX Runtime Mobile,
 * LiteRT, OpenCV 4.10.0, and strictly opt-in external inference fallback.
 */
class ImageProcessingEngine(
    private val context: Context,
    private val db: ForosDatabase,
    private val capabilityManager: DeviceCapabilityManager,
    private val modelStorageManager: ModelStorageManager,
    private val apiManager: ApiIntegrationManager,
) {
    val onnxRunner = OnnxImageModelRunner()

    @Volatile
    var openCvReady: Boolean = false
        private set

    fun initOpenCv(): Boolean {
        if (!openCvReady) {
            openCvReady = runCatching { OpenCVLoader.initLocal() }.getOrDefault(false)
        }
        return openCvReady
    }

    suspend fun loadBitmapSafely(uri: Uri, maxEdgePx: Int = 2048): Bitmap = withContext(Dispatchers.IO) {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            ?: error("Unable to read selected image.")

        var sampleSize = 1
        while ((bounds.outWidth / sampleSize) > maxEdgePx || (bounds.outHeight / sampleSize) > maxEdgePx) {
            sampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = sampleSize
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        context.contentResolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, decodeOpts)
        } ?: error("Failed to decode image into memory.")
    }

    suspend fun executeRoutedOperation(
        source: Bitmap,
        operation: ImageOperation,
        maskBitmap: Bitmap?,
        instruction: String?,
        sourceLabel: String,
    ): Result<ImageEditResult> = withContext(Dispatchers.Default) {
        val hw = capabilityManager.inspectHardware()
        val installed = db.installedModelDao().getAllSnapshot()
        val cloudState = apiManager.cloudStateFlow.first()
        val decision = ImageEditRouter.selectBestRoute(operation, hw, installed, cloudState)

        when (decision) {
            is RoutingDecision.LocalNeuralModel -> {
                val file = File(decision.installed.localFilePath)
                runCatching {
                    when (decision.operation) {
                        ImageOperation.BACKGROUND_REMOVAL -> {
                            val out = onnxRunner.removeBackground(source, file, hw)
                            persistEditResult(out, sourceLabel, "Background Removal", decision.entry.name, isGenerative = false)
                        }
                        ImageOperation.SEGMENTATION -> {
                            val out = if (decision.entry.runtime == ModelRuntime.LITERT) {
                                runLiteRtSegmentation(source, file, hw)
                            } else {
                                onnxRunner.removeBackground(source, file, hw)
                            }
                            persistEditResult(out, sourceLabel, "Subject Segmentation", decision.entry.name, isGenerative = false)
                        }
                        ImageOperation.UPSCALING, ImageOperation.RESTORATION -> {
                            if (hw.isLowMemorySystem || hw.availableRamMb < 550L) {
                                error("Low memory (${hw.availableRamMb} MB free). Upscaling paused safely.")
                            }
                            val bounded = if (source.width > 768 || source.height > 768) {
                                val s = 768f / maxOf(source.width, source.height)
                                Bitmap.createScaledBitmap(source, (source.width * s).toInt(), (source.height * s).toInt(), true)
                            } else {
                                source
                            }
                            val out = onnxRunner.upscaleTiled(bounded, file, hw, tileSize = 64)
                            if (bounded !== source) bounded.recycle()
                            persistEditResult(out, sourceLabel, decision.operation.displayName, decision.entry.name, isGenerative = false)
                        }
                        ImageOperation.OBJECT_REMOVAL, ImageOperation.INPAINTING -> {
                            val mask = maskBitmap ?: error("Paint a selection mask over the object to remove first.")
                            val out = onnxRunner.inpaintWithLama(source, mask, file, hw)
                            persistEditResult(out, sourceLabel, "Object Removal (LaMa)", decision.entry.name, isGenerative = false)
                        }
                        else -> error("Installed bundle ${decision.entry.name} has no active local prompt-edit graph.")
                    }
                }
            }

            is RoutingDecision.BuiltInOpenCv -> {
                when (decision.operation) {
                    ImageOperation.ENHANCEMENT -> applyDeterministicEnhance(source, sourceLabel)
                    ImageOperation.DENOISING -> applyDenoise(source, sourceLabel)
                    ImageOperation.COLOR_CORRECTION -> applyColorCorrection(source, sourceLabel)
                    ImageOperation.OBJECT_REMOVAL, ImageOperation.INPAINTING -> {
                        val mask = maskBitmap ?: return@withContext Result.failure(
                            IllegalArgumentException("Paint a mask over the target object first."),
                        )
                        removeObjectClassical(source, mask, sourceLabel)
                    }
                    ImageOperation.FORMAT_CONVERSION -> runDeterministic(
                        source,
                        sourceLabel,
                        "Prepared for Format Export",
                    ) { it.copy(Bitmap.Config.ARGB_8888, false) }
                    else -> Result.failure(IllegalStateException(decision.rationale))
                }
            }

            is RoutingDecision.OptionalCloudOptIn -> {
                runCatching {
                    val prompt = instruction?.takeIf { it.isNotBlank() }
                        ?: error("Provide a natural-language editing prompt.")
                    val baos = ByteArrayOutputStream()
                    source.compress(Bitmap.CompressFormat.PNG, 100, baos)
                    val outBytes = apiManager.runOptionalCloudImageEdit(baos.toByteArray(), prompt).getOrThrow()
                    val decoded = BitmapFactory.decodeByteArray(outBytes, 0, outBytes.size)
                        ?: error("Could not decode cloud image output.")
                    persistEditResult(decoded, sourceLabel, "Cloud Natural-Language Edit", decision.providerLabel, isGenerative = true)
                }
            }

            is RoutingDecision.Unavailable -> Result.failure(IllegalStateException(decision.explanation))
        }
    }

    suspend fun applyRotate90(source: Bitmap, sourceLabel: String): Result<ImageEditResult> =
        runDeterministic(source, sourceLabel, "Rotate 90°") { bmp ->
            val m = Matrix().apply { postRotate(90f) }
            Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
        }

    suspend fun applyCropCenterFraction(
        source: Bitmap,
        widthFraction: Float,
        heightFraction: Float,
        sourceLabel: String,
    ): Result<ImageEditResult> = runDeterministic(source, sourceLabel, "Crop") { bmp ->
        val wf = widthFraction.coerceIn(0.2f, 1f)
        val hf = heightFraction.coerceIn(0.2f, 1f)
        val cropW = (bmp.width * wf).toInt().coerceAtLeast(16)
        val cropH = (bmp.height * hf).toInt().coerceAtLeast(16)
        val x = ((bmp.width - cropW) / 2).coerceAtLeast(0)
        val y = ((bmp.height - cropH) / 2).coerceAtLeast(0)
        Bitmap.createBitmap(bmp, x, y, cropW, cropH)
    }

    suspend fun applyResize(
        source: Bitmap,
        targetWidth: Int,
        targetHeight: Int,
        sourceLabel: String,
    ): Result<ImageEditResult> = runDeterministic(source, sourceLabel, "Resize ${targetWidth}x$targetHeight") { bmp ->
        Bitmap.createScaledBitmap(bmp, targetWidth.coerceIn(64, 4096), targetHeight.coerceIn(64, 4096), true)
    }

    suspend fun applyAdjustments(
        source: Bitmap,
        params: AdjustmentParams,
        sourceLabel: String,
    ): Result<ImageEditResult> = runDeterministic(source, sourceLabel, "Color & Tone Adjustments") { bmp ->
        initOpenCv()
        val rgba = Mat()
        Utils.bitmapToMat(bmp, rgba)
        val rgb = Mat()
        Imgproc.cvtColor(rgba, rgb, Imgproc.COLOR_RGBA2RGB)

        val adjusted = Mat()
        rgb.convertTo(adjusted, -1, params.contrast.toDouble(), params.brightness.toDouble())

        if (kotlin.math.abs(params.saturation - 1f) > 0.02f) {
            val hsv = Mat()
            Imgproc.cvtColor(adjusted, hsv, Imgproc.COLOR_RGB2HSV)
            val channels = ArrayList<Mat>(3)
            Core.split(hsv, channels)
            Core.multiply(channels[1], Scalar(params.saturation.toDouble()), channels[1])
            Core.merge(channels, hsv)
            Imgproc.cvtColor(hsv, adjusted, Imgproc.COLOR_HSV2RGB)
            channels.forEach { it.release() }
            hsv.release()
        }

        if (params.sharpness > 0.05f) {
            val blurred = Mat()
            Imgproc.GaussianBlur(adjusted, blurred, Size(0.0, 0.0), 1.5)
            Core.addWeighted(adjusted, 1.0 + params.sharpness, blurred, -params.sharpness.toDouble(), 0.0, adjusted)
            blurred.release()
        }

        val outRgba = Mat()
        Imgproc.cvtColor(adjusted, outRgba, Imgproc.COLOR_RGB2RGBA)
        val outBmp = Bitmap.createBitmap(bmp.width, bmp.height, Bitmap.Config.ARGB_8888)
        Utils.matToBitmap(outRgba, outBmp)

        rgba.release()
        rgb.release()
        adjusted.release()
        outRgba.release()
        outBmp
    }

    suspend fun applyDeterministicEnhance(source: Bitmap, sourceLabel: String): Result<ImageEditResult> =
        runDeterministic(source, sourceLabel, "Enhance (OpenCV CLAHE + Denoise)") { bmp ->
            initOpenCv()
            val rgba = Mat()
            Utils.bitmapToMat(bmp, rgba)
            val bgr = Mat()
            Imgproc.cvtColor(rgba, bgr, Imgproc.COLOR_RGBA2BGR)

            val denoised = Mat()
            Imgproc.bilateralFilter(bgr, denoised, 5, 35.0, 35.0)

            val lab = Mat()
            Imgproc.cvtColor(denoised, lab, Imgproc.COLOR_BGR2Lab)
            val channels = ArrayList<Mat>(3)
            Core.split(lab, channels)
            Imgproc.createCLAHE(2.0, Size(8.0, 8.0)).apply(channels[0], channels[0])
            Core.merge(channels, lab)

            val enhancedBgr = Mat()
            Imgproc.cvtColor(lab, enhancedBgr, Imgproc.COLOR_Lab2BGR)
            val blurred = Mat()
            Imgproc.GaussianBlur(enhancedBgr, blurred, Size(0.0, 0.0), 1.2)
            Core.addWeighted(enhancedBgr, 1.25, blurred, -0.25, 0.0, enhancedBgr)

            val outRgba = Mat()
            Imgproc.cvtColor(enhancedBgr, outRgba, Imgproc.COLOR_BGR2RGBA)
            val outBmp = Bitmap.createBitmap(bmp.width, bmp.height, Bitmap.Config.ARGB_8888)
            Utils.matToBitmap(outRgba, outBmp)

            rgba.release()
            bgr.release()
            denoised.release()
            lab.release()
            channels.forEach { it.release() }
            enhancedBgr.release()
            blurred.release()
            outRgba.release()
            outBmp
        }

    suspend fun applyDenoise(source: Bitmap, sourceLabel: String): Result<ImageEditResult> =
        runDeterministic(source, sourceLabel, "Denoise (OpenCV Non-Local Means)") { bmp ->
            initOpenCv()
            val rgba = Mat()
            Utils.bitmapToMat(bmp, rgba)
            val rgb = Mat()
            Imgproc.cvtColor(rgba, rgb, Imgproc.COLOR_RGBA2RGB)
            val denoised = Mat()
            Photo.fastNlMeansDenoisingColored(rgb, denoised, 5f, 5f, 7, 21)
            val outRgba = Mat()
            Imgproc.cvtColor(denoised, outRgba, Imgproc.COLOR_RGB2RGBA)
            val outBmp = Bitmap.createBitmap(bmp.width, bmp.height, Bitmap.Config.ARGB_8888)
            Utils.matToBitmap(outRgba, outBmp)
            rgba.release()
            rgb.release()
            denoised.release()
            outRgba.release()
            outBmp
        }

    suspend fun applyColorCorrection(source: Bitmap, sourceLabel: String): Result<ImageEditResult> =
        runDeterministic(source, sourceLabel, "Auto Color Correction (OpenCV Gray-World)") { bmp ->
            initOpenCv()
            val rgba = Mat()
            Utils.bitmapToMat(bmp, rgba)
            val rgb = Mat()
            Imgproc.cvtColor(rgba, rgb, Imgproc.COLOR_RGBA2RGB)

            val mean = Core.mean(rgb).`val`
            val avg = ((mean[0] + mean[1] + mean[2]) / 3.0).coerceAtLeast(1.0)
            val channels = ArrayList<Mat>(3)
            Core.split(rgb, channels)
            for (c in 0..2) {
                val gain = (avg / mean[c].coerceAtLeast(1.0)).coerceIn(0.75, 1.35)
                Core.multiply(channels[c], Scalar(gain), channels[c])
            }
            Core.merge(channels, rgb)
            val outRgba = Mat()
            Imgproc.cvtColor(rgb, outRgba, Imgproc.COLOR_RGB2RGBA)
            val outBmp = Bitmap.createBitmap(bmp.width, bmp.height, Bitmap.Config.ARGB_8888)
            Utils.matToBitmap(outRgba, outBmp)

            rgba.release()
            rgb.release()
            channels.forEach { it.release() }
            outRgba.release()
            outBmp
        }

    suspend fun removeBackgroundLocal(source: Bitmap, sourceLabel: String): Result<ImageEditResult> =
        executeRoutedOperation(source, ImageOperation.BACKGROUND_REMOVAL, null, null, sourceLabel)

    suspend fun upscaleLocal(source: Bitmap, sourceLabel: String): Result<ImageEditResult> =
        executeRoutedOperation(source, ImageOperation.UPSCALING, null, null, sourceLabel)

    suspend fun removeObjectWithMask(
        source: Bitmap,
        maskBitmap: Bitmap,
        sourceLabel: String,
    ): Result<ImageEditResult> =
        executeRoutedOperation(source, ImageOperation.OBJECT_REMOVAL, maskBitmap, null, sourceLabel)

    suspend fun naturalLanguageGenerativeEdit(source: Bitmap, instruction: String): Result<ImageEditResult> {
        val op = ImageEditRouter.classifyInstruction(instruction)
        return executeRoutedOperation(source, op, null, instruction, "instruction_edit")
    }

    private suspend fun removeObjectClassical(
        source: Bitmap,
        maskBitmap: Bitmap,
        sourceLabel: String,
    ): Result<ImageEditResult> = runDeterministic(source, sourceLabel, "Object Fill (Classical Non-Generative)") { bmp ->
        initOpenCv()
        val rgba = Mat()
        Utils.bitmapToMat(bmp, rgba)
        val rgb = Mat()
        Imgproc.cvtColor(rgba, rgb, Imgproc.COLOR_RGBA2RGB)

        val scaledMask = if (maskBitmap.width != bmp.width || maskBitmap.height != bmp.height) {
            Bitmap.createScaledBitmap(maskBitmap, bmp.width, bmp.height, false)
        } else {
            maskBitmap
        }
        val maskMat = Mat()
        Utils.bitmapToMat(scaledMask, maskMat)
        val grayMask = Mat(bmp.height, bmp.width, CvType.CV_8UC1)
        Imgproc.cvtColor(maskMat, grayMask, Imgproc.COLOR_RGBA2GRAY)
        Imgproc.threshold(grayMask, grayMask, 20.0, 255.0, Imgproc.THRESH_BINARY)

        val inpainted = Mat()
        Photo.inpaint(rgb, grayMask, inpainted, 5.0, Photo.INPAINT_TELEA)

        val outRgba = Mat()
        Imgproc.cvtColor(inpainted, outRgba, Imgproc.COLOR_RGB2RGBA)
        val outBmp = Bitmap.createBitmap(bmp.width, bmp.height, Bitmap.Config.ARGB_8888)
        Utils.matToBitmap(outRgba, outBmp)

        if (scaledMask !== maskBitmap) scaledMask.recycle()
        rgba.release()
        rgb.release()
        maskMat.release()
        grayMask.release()
        inpainted.release()
        outRgba.release()
        outBmp
    }

    private fun runLiteRtSegmentation(
        source: Bitmap,
        modelFile: File,
        hardware: com.foroscreation.ai.hardware.DeviceHardwareProfile,
    ): Bitmap {
        LiteRtSession(modelFile, hardware, preferGpu = true).use { session ->
            val inShape = session.interpreter.getInputTensor(0).shape()
            val h = inShape.getOrNull(1)?.coerceIn(128, 513) ?: 256
            val w = inShape.getOrNull(2)?.coerceIn(128, 513) ?: 256
            val scaled = Bitmap.createScaledBitmap(source, w, h, true)
            val inputBuf = ByteBuffer.allocateDirect(4 * 3 * w * h).order(ByteOrder.nativeOrder())
            val pixels = IntArray(w * h)
            scaled.getPixels(pixels, 0, w, 0, 0, w, h)
            for (c in pixels) {
                inputBuf.putFloat(Color.red(c) / 255f)
                inputBuf.putFloat(Color.green(c) / 255f)
                inputBuf.putFloat(Color.blue(c) / 255f)
            }
            inputBuf.rewind()
            scaled.recycle()

            val outShape = session.interpreter.getOutputTensor(0).shape()
            val outCount = outShape.fold(1) { acc, v -> acc * v.coerceAtLeast(1) }
            val outBuf = ByteBuffer.allocateDirect(outCount * 4).order(ByteOrder.nativeOrder())
            session.interpreter.run(inputBuf, outBuf)
            outBuf.rewind()

            val outH = outShape.getOrNull(1) ?: h
            val outW = outShape.getOrNull(2) ?: w
            val channels = outShape.getOrNull(3) ?: 1
            val maskPixels = IntArray(outW * outH)
            for (i in 0 until outW * outH) {
                var fgProb = 0f
                if (channels == 1) {
                    fgProb = outBuf.float.coerceIn(0f, 1f)
                } else {
                    val bg = outBuf.float
                    var maxOther = -Float.MAX_VALUE
                    for (ch in 1 until channels) {
                        val v = outBuf.float
                        if (v > maxOther) maxOther = v
                    }
                    fgProb = if (maxOther > bg) 1f else 0f
                }
                val a = (fgProb * 255f).toInt().coerceIn(0, 255)
                maskPixels[i] = Color.argb(a, 255, 255, 255)
            }
            val smallAlpha = Bitmap.createBitmap(maskPixels, outW, outH, Bitmap.Config.ARGB_8888)
            val fullAlpha = Bitmap.createScaledBitmap(smallAlpha, source.width, source.height, true)
            smallAlpha.recycle()

            val srcPixels = IntArray(source.width * source.height)
            val alphaPixels = IntArray(source.width * source.height)
            source.getPixels(srcPixels, 0, source.width, 0, 0, source.width, source.height)
            fullAlpha.getPixels(alphaPixels, 0, source.width, 0, 0, source.width, source.height)
            fullAlpha.recycle()
            for (i in srcPixels.indices) {
                val c = srcPixels[i]
                srcPixels[i] = Color.argb(Color.alpha(alphaPixels[i]), Color.red(c), Color.green(c), Color.blue(c))
            }
            return Bitmap.createBitmap(srcPixels, source.width, source.height, Bitmap.Config.ARGB_8888)
        }
    }

    suspend fun exportBitmapToStream(bitmap: Bitmap, format: ExportImageFormat, out: OutputStream): Boolean =
        withContext(Dispatchers.IO) {
            val quality = if (format == ExportImageFormat.PNG) 100 else 95
            bitmap.compress(format.compressFormat, quality, out)
        }

    private suspend fun runDeterministic(
        source: Bitmap,
        sourceLabel: String,
        operationLabel: String,
        transform: (Bitmap) -> Bitmap,
    ): Result<ImageEditResult> = withContext(Dispatchers.Default) {
        runCatching {
            val outBmp = transform(source)
            persistEditResult(
                bitmap = outBmp,
                sourceLabel = sourceLabel,
                operationLabel = operationLabel,
                engineUsed = "Deterministic OpenCV / Android Bitmap (Non-Generative)",
                isGenerative = false,
            )
        }
    }

    private suspend fun persistEditResult(
        bitmap: Bitmap,
        sourceLabel: String,
        operationLabel: String,
        engineUsed: String,
        isGenerative: Boolean,
    ): ImageEditResult = withContext(Dispatchers.IO) {
        val id = UUID.randomUUID().toString()
        val outFile = File(modelStorageManager.editedImagesDir, "foros_edit_$id.png")
        outFile.outputStream().use { stream ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
        }
        db.imageEditHistoryDao().upsert(
            ImageEditHistoryEntity(
                id = id,
                sourceImagePath = sourceLabel,
                outputImagePath = outFile.absolutePath,
                operationType = operationLabel,
                engineUsed = engineUsed,
                isGenerativeAi = isGenerative,
                promptText = null,
                createdAt = System.currentTimeMillis(),
            ),
        )
        ImageEditResult(
            outputFile = outFile,
            operationLabel = operationLabel,
            engineUsed = engineUsed,
            isGenerativeAi = isGenerative,
            width = bitmap.width,
            height = bitmap.height,
        )
    }
}
