package com.foroscreation.ai.ai.image

import ai.onnxruntime.NodeInfo
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.graphics.Bitmap
import android.graphics.Color
import com.foroscreation.ai.hardware.AccelerationDelegate
import com.foroscreation.ai.hardware.DeviceHardwareProfile
import kotlinx.coroutines.ensureActive
import java.io.File
import java.nio.FloatBuffer
import kotlin.coroutines.coroutineContext

/**
 * Executes local ONNX Runtime Mobile vision models (.onnx) for background removal,
 * tiled super-resolution upscaling, and mask inpainting without cloud calls.
 */
class OnnxImageModelRunner {

    private fun openSession(
        env: OrtEnvironment,
        modelFile: File,
        hardware: DeviceHardwareProfile,
    ): OrtSession {
        require(modelFile.exists() && modelFile.isFile) {
            "Model file does not exist: ${modelFile.name}"
        }
        val opts = OrtSession.SessionOptions().apply {
            setIntraOpNumThreads((hardware.cpuCoreCount / 2).coerceIn(2, 4))
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.BASIC_OPT)
            if (AccelerationDelegate.ONNX_NNAPI in hardware.supportedDelegates &&
                !hardware.thermalState.isThrottled
            ) {
                runCatching { addNnapi() }
            }
        }
        return env.createSession(modelFile.absolutePath, opts)
    }

    suspend fun removeBackground(
        source: Bitmap,
        modelFile: File,
        hardware: DeviceHardwareProfile,
    ): Bitmap {
        val env = OrtEnvironment.getEnvironment()
        openSession(env, modelFile, hardware).use { session ->
            val inputName = session.inputNames.firstOrNull() ?: error("ONNX model has no inputs.")
            val targetSize = inferSquareSize(session.inputInfo[inputName], defaultSize = 320)
            val scaled = Bitmap.createScaledBitmap(source, targetSize, targetSize, true)

            val inputArray = bitmapToNormalizedNchw(
                bitmap = scaled,
                mean = floatArrayOf(0.485f, 0.456f, 0.406f),
                std = floatArrayOf(0.229f, 0.224f, 0.225f),
            )
            val shape = longArrayOf(1L, 3L, targetSize.toLong(), targetSize.toLong())

            coroutineContext.ensureActive()
            val alphaMaskSmall = OnnxTensor.createTensor(env, FloatBuffer.wrap(inputArray), shape).use { tensor ->
                session.run(mapOf(inputName to tensor)).use { results ->
                    val outputValue = results[0].value
                    extractSaliencyAlpha(outputValue, targetSize, targetSize)
                }
            }
            if (scaled != source) scaled.recycle()

            val fullAlpha = Bitmap.createScaledBitmap(alphaMaskSmall, source.width, source.height, true)
            alphaMaskSmall.recycle()
            return applyAlphaMask(source, fullAlpha).also { fullAlpha.recycle() }
        }
    }

    suspend fun upscaleTiled(
        source: Bitmap,
        modelFile: File,
        hardware: DeviceHardwareProfile,
        tileSize: Int = 128,
    ): Bitmap {
        val env = OrtEnvironment.getEnvironment()
        openSession(env, modelFile, hardware).use { session ->
            val inputName = session.inputNames.firstOrNull() ?: error("Upscaler model has no inputs.")
            val inputInfo = session.inputInfo[inputName]?.info as? TensorInfo
            val shapeDims = inputInfo?.shape
            val fixedH = shapeDims?.getOrNull(2)?.toInt()?.takeIf { it > 0 } ?: tileSize
            val fixedW = shapeDims?.getOrNull(3)?.toInt()?.takeIf { it > 0 } ?: tileSize

            // Detect scale factor using a probe tile
            val sampleTile = Bitmap.createBitmap(
                source,
                0,
                0,
                source.width.coerceAtMost(fixedW),
                source.height.coerceAtMost(fixedH),
            )
            val paddedSample = if (sampleTile.width != fixedW || sampleTile.height != fixedH) {
                Bitmap.createScaledBitmap(sampleTile, fixedW, fixedH, true).also { sampleTile.recycle() }
            } else {
                sampleTile
            }

            val probeTensorData = bitmapToZeroOneNchw(paddedSample)
            val probeShape = longArrayOf(1L, 3L, fixedH.toLong(), fixedW.toLong())
            var scaleFactor = 2
            OnnxTensor.createTensor(env, FloatBuffer.wrap(probeTensorData), probeShape).use { tensor ->
                session.run(mapOf(inputName to tensor)).use { results ->
                    val outTensor = results[0] as OnnxTensor
                    val outH = outTensor.info.shape.getOrNull(2)?.toInt() ?: (fixedH * 2)
                    scaleFactor = (outH / fixedH).coerceIn(2, 4)
                }
            }
            paddedSample.recycle()

            val outWidth = source.width * scaleFactor
            val outHeight = source.height * scaleFactor
            val resultBitmap = Bitmap.createBitmap(outWidth, outHeight, Bitmap.Config.ARGB_8888)

            var y = 0
            while (y < source.height) {
                var x = 0
                while (x < source.width) {
                    coroutineContext.ensureActive()
                    val cropW = (source.width - x).coerceAtMost(fixedW)
                    val cropH = (source.height - y).coerceAtMost(fixedH)
                    val rawCrop = Bitmap.createBitmap(source, x, y, cropW, cropH)
                    val tile = if (cropW != fixedW || cropH != fixedH) {
                        Bitmap.createScaledBitmap(rawCrop, fixedW, fixedH, true).also { rawCrop.recycle() }
                    } else {
                        rawCrop
                    }

                    val data = bitmapToZeroOneNchw(tile)
                    tile.recycle()
                    val tileBitmap = OnnxTensor.createTensor(env, FloatBuffer.wrap(data), probeShape).use { tensor ->
                        session.run(mapOf(inputName to tensor)).use { results ->
                            val outTensor = results[0] as OnnxTensor
                            val outH = outTensor.info.shape[2].toInt()
                            val outW = outTensor.info.shape[3].toInt()
                            nchwFloatBufferToBitmap(outTensor.floatBuffer, outW, outH)
                        }
                    }

                    val targetW = cropW * scaleFactor
                    val targetH = cropH * scaleFactor
                    val croppedOut = if (tileBitmap.width != targetW || tileBitmap.height != targetH) {
                        Bitmap.createScaledBitmap(tileBitmap, targetW, targetH, true).also { tileBitmap.recycle() }
                    } else {
                        tileBitmap
                    }

                    val pixels = IntArray(targetW * targetH)
                    croppedOut.getPixels(pixels, 0, targetW, 0, 0, targetW, targetH)
                    resultBitmap.setPixels(pixels, 0, targetW, x * scaleFactor, y * scaleFactor, targetW, targetH)
                    croppedOut.recycle()
                    x += fixedW
                }
                y += fixedH
            }
            return resultBitmap
        }
    }

    suspend fun inpaintWithLama(
        source: Bitmap,
        mask: Bitmap,
        modelFile: File,
        hardware: DeviceHardwareProfile,
    ): Bitmap {
        val env = OrtEnvironment.getEnvironment()
        openSession(env, modelFile, hardware).use { session ->
            val inputNames = session.inputNames.toList()
            require(inputNames.size >= 2) {
                "LaMa ONNX model requires image and mask inputs (found ${inputNames.size})."
            }
            val imageName = inputNames.firstOrNull { it.contains("image", ignoreCase = true) } ?: inputNames[0]
            val maskName = inputNames.firstOrNull { it.contains("mask", ignoreCase = true) } ?: inputNames[1]
            val modelSize = inferSquareSize(session.inputInfo[imageName], defaultSize = 512)

            val scaledImg = Bitmap.createScaledBitmap(source, modelSize, modelSize, true)
            val scaledMask = Bitmap.createScaledBitmap(mask, modelSize, modelSize, false)
            val imgFloat = bitmapToZeroOneNchw(scaledImg)
            val maskFloat = bitmapToBinaryMaskTensor(scaledMask)
            scaledImg.recycle()
            scaledMask.recycle()

            val imgShape = longArrayOf(1L, 3L, modelSize.toLong(), modelSize.toLong())
            val maskShape = longArrayOf(1L, 1L, modelSize.toLong(), modelSize.toLong())

            coroutineContext.ensureActive()
            val outSmall = OnnxTensor.createTensor(env, FloatBuffer.wrap(imgFloat), imgShape).use { imgTensor ->
                OnnxTensor.createTensor(env, FloatBuffer.wrap(maskFloat), maskShape).use { maskTensor ->
                    session.run(mapOf(imageName to imgTensor, maskName to maskTensor)).use { results ->
                        val outTensor = results[0] as OnnxTensor
                        nchwFloatBufferToBitmap(outTensor.floatBuffer, modelSize, modelSize, autoScale255 = true)
                    }
                }
            }

            return Bitmap.createScaledBitmap(outSmall, source.width, source.height, true)
                .also { outSmall.recycle() }
        }
    }

    private fun inferSquareSize(nodeInfo: NodeInfo?, defaultSize: Int): Int {
        val tensorInfo = nodeInfo?.info as? TensorInfo ?: return defaultSize
        val h = tensorInfo.shape.getOrNull(2)?.toInt() ?: defaultSize
        return if (h in 128..1024) h else defaultSize
    }

    private fun bitmapToNormalizedNchw(bitmap: Bitmap, mean: FloatArray, std: FloatArray): FloatArray {
        val w = bitmap.width
        val h = bitmap.height
        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
        val out = FloatArray(3 * w * h)
        val hw = w * h
        for (i in 0 until hw) {
            val c = pixels[i]
            out[i] = ((Color.red(c) / 255f) - mean[0]) / std[0]
            out[hw + i] = ((Color.green(c) / 255f) - mean[1]) / std[1]
            out[2 * hw + i] = ((Color.blue(c) / 255f) - mean[2]) / std[2]
        }
        return out
    }

    private fun bitmapToZeroOneNchw(bitmap: Bitmap): FloatArray {
        val w = bitmap.width
        val h = bitmap.height
        val pixels = IntArray(w * h)
        bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
        val out = FloatArray(3 * w * h)
        val hw = w * h
        for (i in 0 until hw) {
            val c = pixels[i]
            out[i] = Color.red(c) / 255f
            out[hw + i] = Color.green(c) / 255f
            out[2 * hw + i] = Color.blue(c) / 255f
        }
        return out
    }

    private fun bitmapToBinaryMaskTensor(mask: Bitmap): FloatArray {
        val w = mask.width
        val h = mask.height
        val pixels = IntArray(w * h)
        mask.getPixels(pixels, 0, w, 0, 0, w, h)
        return FloatArray(w * h) { i ->
            val p = pixels[i]
            if (Color.alpha(p) > 40 || Color.red(p) > 120) 1f else 0f
        }
    }

    @Suppress("UNCHECKED_CAST")
    private fun extractSaliencyAlpha(outputValue: Any?, width: Int, height: Int): Bitmap {
        val flat = FloatArray(width * height)
        when (outputValue) {
            is Array<*> -> {
                val batch = outputValue as Array<Array<Array<FloatArray>>>
                val plane = batch[0][0]
                for (y in 0 until height) {
                    for (x in 0 until width) {
                        flat[y * width + x] = plane[y][x]
                    }
                }
            }
            is FloatBuffer -> {
                outputValue.rewind()
                outputValue.get(flat, 0, flat.size.coerceAtMost(outputValue.remaining()))
            }
            else -> error("Unsupported ONNX segmentation output format.")
        }

        var minVal = Float.MAX_VALUE
        var maxVal = -Float.MAX_VALUE
        for (v in flat) {
            if (v < minVal) minVal = v
            if (v > maxVal) maxVal = v
        }
        val span = (maxVal - minVal).takeIf { it > 1e-5f } ?: 1f

        val pixels = IntArray(width * height) { idx ->
            val norm = ((flat[idx] - minVal) / span).coerceIn(0f, 1f)
            val a = (norm * 255f).toInt().coerceIn(0, 255)
            Color.argb(a, 255, 255, 255)
        }
        return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
    }

    private fun nchwFloatBufferToBitmap(
        buffer: FloatBuffer,
        width: Int,
        height: Int,
        autoScale255: Boolean = false,
    ): Bitmap {
        buffer.rewind()
        val hw = width * height
        val raw = FloatArray(3 * hw)
        buffer.get(raw, 0, raw.size.coerceAtMost(buffer.remaining()))
        var maxSample = 1f
        if (autoScale255) {
            for (i in 0 until hw.coerceAtMost(256)) {
                if (raw[i] > maxSample) maxSample = raw[i]
            }
        }
        val divisor = if (maxSample > 2f) 255f else 1f
        val pixels = IntArray(hw)
        for (i in 0 until hw) {
            val r = ((raw[i] / divisor).coerceIn(0f, 1f) * 255f).toInt()
            val g = ((raw[hw + i] / divisor).coerceIn(0f, 1f) * 255f).toInt()
            val b = ((raw[2 * hw + i] / divisor).coerceIn(0f, 1f) * 255f).toInt()
            pixels[i] = Color.rgb(r, g, b)
        }
        return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
    }

    private fun applyAlphaMask(source: Bitmap, alphaMask: Bitmap): Bitmap {
        val w = source.width
        val h = source.height
        val srcPixels = IntArray(w * h)
        val maskPixels = IntArray(w * h)
        source.getPixels(srcPixels, 0, w, 0, 0, w, h)
        alphaMask.getPixels(maskPixels, 0, w, 0, 0, w, h)
        for (i in srcPixels.indices) {
            val a = Color.alpha(maskPixels[i])
            val c = srcPixels[i]
            srcPixels[i] = Color.argb(a, Color.red(c), Color.green(c), Color.blue(c))
        }
        return Bitmap.createBitmap(srcPixels, w, h, Bitmap.Config.ARGB_8888)
    }
}
