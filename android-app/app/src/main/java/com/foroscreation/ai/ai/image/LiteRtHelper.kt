package com.foroscreation.ai.ai.image

import com.foroscreation.ai.hardware.DeviceHardwareProfile
import org.tensorflow.lite.Interpreter
import org.tensorflow.lite.gpu.GpuDelegate
import java.io.Closeable
import java.io.File

/**
 * Hardware-aware LiteRT (.tflite) interpreter wrapper configuring CPU threads or GPU delegate
 * strictly based on verified DeviceHardwareProfile capabilities.
 */
class LiteRtSession(
    modelFile: File,
    hardware: DeviceHardwareProfile,
    preferGpu: Boolean,
) : Closeable {

    private var gpuDelegate: GpuDelegate? = null
    val interpreter: Interpreter
    val activeDelegateName: String

    init {
        require(modelFile.exists() && modelFile.isFile) {
            "LiteRT model file missing: ${modelFile.name}"
        }
        val options = Interpreter.Options().apply {
            setNumThreads((hardware.cpuCoreCount / 2).coerceIn(2, 4))
            if (preferGpu && hardware.gpuDelegateSupported) {
                val createdGpu = runCatching { GpuDelegate() }.getOrNull()
                if (createdGpu != null) {
                    gpuDelegate = createdGpu
                    addDelegate(createdGpu)
                }
            }
        }
        interpreter = Interpreter(modelFile, options)
        activeDelegateName = if (gpuDelegate != null) "LiteRT GPU Delegate" else "LiteRT CPU/XNNPACK"
    }

    override fun close() {
        runCatching { interpreter.close() }
        runCatching { gpuDelegate?.close() }
        gpuDelegate = null
    }
}
