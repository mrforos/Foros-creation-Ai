package com.foroscreation.ai.ui.screens

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.net.Uri
import androidx.compose.ui.geometry.Offset
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.foroscreation.ai.AppContainer
import com.foroscreation.ai.ai.image.AdjustmentParams
import com.foroscreation.ai.ai.image.ExportImageFormat
import com.foroscreation.ai.ai.image.ImageEditResult
import com.foroscreation.ai.ai.image.ImageEditRouter
import com.foroscreation.ai.ai.image.ImageOperation
import com.foroscreation.ai.data.db.ImageEditHistoryEntity
import com.foroscreation.ai.data.db.InstalledModelEntity
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class MaskStroke(
    val points: List<Offset>,
    val radiusFraction: Float = 0.045f,
)

class ImageEditorViewModel(
    application: Application,
    private val container: AppContainer,
) : AndroidViewModel(application) {

    private val _sourceBitmap = MutableStateFlow<Bitmap?>(null)
    val sourceBitmap: StateFlow<Bitmap?> = _sourceBitmap.asStateFlow()

    private val _editedBitmap = MutableStateFlow<Bitmap?>(null)
    val editedBitmap: StateFlow<Bitmap?> = _editedBitmap.asStateFlow()

    private val undoStack = ArrayDeque<Bitmap>()
    private val redoStack = ArrayDeque<Bitmap>()

    private val _canUndo = MutableStateFlow(false)
    val canUndo: StateFlow<Boolean> = _canUndo.asStateFlow()

    private val _canRedo = MutableStateFlow(false)
    val canRedo: StateFlow<Boolean> = _canRedo.asStateFlow()

    private val _sourceLabel = MutableStateFlow("selected_photo")
    private val _isProcessing = MutableStateFlow(false)
    val isProcessing: StateFlow<Boolean> = _isProcessing.asStateFlow()

    private val _statusMessage = MutableStateFlow<String?>(null)
    val statusMessage: StateFlow<String?> = _statusMessage.asStateFlow()

    private val _lastOperationBadge = MutableStateFlow<String?>(null)
    val lastOperationBadge: StateFlow<String?> = _lastOperationBadge.asStateFlow()

    private val _maskStrokes = MutableStateFlow<List<MaskStroke>>(emptyList())
    val maskStrokes: StateFlow<List<MaskStroke>> = _maskStrokes.asStateFlow()

    val installedModels: StateFlow<List<InstalledModelEntity>> = container.repository.installedModels
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val editHistory: StateFlow<List<ImageEditHistoryEntity>> = container.repository.imageHistory
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private var activeTask: Job? = null

    fun loadFromUri(uri: Uri) {
        viewModelScope.launch {
            _isProcessing.value = true
            _statusMessage.value = null
            runCatching {
                container.imageEngine.loadBitmapSafely(uri)
            }.onSuccess { bmp ->
                undoStack.clear()
                redoStack.clear()
                syncUndoRedoFlags()
                _sourceBitmap.value = bmp
                _editedBitmap.value = bmp
                _sourceLabel.value = uri.lastPathSegment ?: "photo"
                _maskStrokes.value = emptyList()
                _lastOperationBadge.value = "Original ${bmp.width}×${bmp.height}"
            }.onFailure { err ->
                _statusMessage.value = err.message ?: "Unable to decode selected image."
            }
            _isProcessing.value = false
        }
    }

    fun addMaskStroke(stroke: MaskStroke) {
        if (stroke.points.isNotEmpty()) {
            _maskStrokes.value = _maskStrokes.value + stroke
        }
    }

    fun clearMask() {
        _maskStrokes.value = emptyList()
    }

    fun undo() {
        val prev = undoStack.removeLastOrNull() ?: return
        _editedBitmap.value?.let { current -> redoStack.addLast(current) }
        _editedBitmap.value = prev
        _lastOperationBadge.value = "Undid edit (${prev.width}×${prev.height})"
        syncUndoRedoFlags()
    }

    fun redo() {
        val next = redoStack.removeLastOrNull() ?: return
        _editedBitmap.value?.let { current -> undoStack.addLast(current) }
        _editedBitmap.value = next
        _lastOperationBadge.value = "Redid edit (${next.width}×${next.height})"
        syncUndoRedoFlags()
    }

    fun resetToOriginal() {
        val src = _sourceBitmap.value ?: return
        _editedBitmap.value?.let { current ->
            if (current !== src) pushUndo(current)
        }
        _editedBitmap.value = src
        _maskStrokes.value = emptyList()
        _lastOperationBadge.value = "Reset to Original (${src.width}×${src.height})"
    }

    fun cancelActiveOperation() {
        activeTask?.cancel()
        activeTask = null
        _isProcessing.value = false
        _statusMessage.value = "Image operation cancelled."
    }

    fun rotate90() = runEdit { bmp ->
        container.imageEngine.applyRotate90(bmp, _sourceLabel.value)
    }

    fun cropCenter(fraction: Float) = runEdit { bmp ->
        container.imageEngine.applyCropCenterFraction(bmp, fraction, fraction, _sourceLabel.value)
    }

    fun resize(width: Int, height: Int) = runEdit { bmp ->
        container.imageEngine.applyResize(bmp, width, height, _sourceLabel.value)
    }

    fun applyAdjustments(params: AdjustmentParams) = runEdit { bmp ->
        container.imageEngine.applyAdjustments(bmp, params, _sourceLabel.value)
    }

    fun applyDeterministicEnhance() = runEdit { bmp ->
        container.imageEngine.applyDeterministicEnhance(bmp, _sourceLabel.value)
    }

    fun applyDenoise() = runEdit { bmp ->
        container.imageEngine.applyDenoise(bmp, _sourceLabel.value)
    }

    fun applyColorCorrection() = runEdit { bmp ->
        container.imageEngine.applyColorCorrection(bmp, _sourceLabel.value)
    }

    fun removeBackground() = runEdit { bmp ->
        container.imageEngine.removeBackgroundLocal(bmp, _sourceLabel.value)
    }

    fun segmentSubject() = runEdit { bmp ->
        container.imageEngine.executeRoutedOperation(
            bmp,
            ImageOperation.SEGMENTATION,
            null,
            null,
            _sourceLabel.value,
        )
    }

    fun upscale() = runEdit { bmp ->
        container.imageEngine.upscaleLocal(bmp, _sourceLabel.value)
    }

    fun restorePhoto() = runEdit { bmp ->
        container.imageEngine.executeRoutedOperation(
            bmp,
            ImageOperation.RESTORATION,
            null,
            null,
            _sourceLabel.value,
        )
    }

    fun removeMaskedObject() {
        val current = _editedBitmap.value ?: return
        val strokes = _maskStrokes.value
        if (strokes.isEmpty()) {
            _statusMessage.value = "Paint over the object on the canvas first to create a mask."
            return
        }
        val maskBmp = renderMaskBitmap(current.width, current.height, strokes)
        runEdit { bmp ->
            container.imageEngine.removeObjectWithMask(bmp, maskBmp, _sourceLabel.value)
                .also { maskBmp.recycle() }
        }
    }

    fun runNaturalLanguageEdit(instruction: String) {
        val current = _editedBitmap.value ?: return
        val op = ImageEditRouter.classifyInstruction(instruction)
        val maskBmp = if ((op == ImageOperation.OBJECT_REMOVAL || op == ImageOperation.INPAINTING) &&
            _maskStrokes.value.isNotEmpty()
        ) {
            renderMaskBitmap(current.width, current.height, _maskStrokes.value)
        } else {
            null
        }
        runEdit { bmp ->
            container.imageEngine.executeRoutedOperation(bmp, op, maskBmp, instruction, _sourceLabel.value)
                .also { maskBmp?.recycle() }
        }
    }

    fun exportToUri(uri: Uri, format: ExportImageFormat) {
        val bmp = _editedBitmap.value ?: return
        viewModelScope.launch {
            _statusMessage.value = null
            val ok = runCatching {
                getApplication<Application>().contentResolver.openOutputStream(uri)?.use { out ->
                    container.imageEngine.exportBitmapToStream(bmp, format, out)
                } ?: false
            }.getOrDefault(false)
            _statusMessage.value = if (ok) {
                "Saved edited image as ${format.extension.uppercase()}."
            } else {
                "Failed to write image to selected storage location."
            }
        }
    }

    private fun runEdit(block: suspend (Bitmap) -> Result<ImageEditResult>) {
        val current = _editedBitmap.value ?: run {
            _statusMessage.value = "Select a photo first."
            return
        }
        activeTask?.cancel()
        activeTask = viewModelScope.launch {
            _isProcessing.value = true
            _statusMessage.value = null
            block(current).onSuccess { result ->
                val decoded = BitmapFactory.decodeFile(result.outputFile.absolutePath)
                if (decoded != null) {
                    pushUndo(current)
                    _editedBitmap.value = decoded
                }
                val kindTag = if (result.isGenerativeAi) "Generative AI" else "Local Engine"
                _lastOperationBadge.value = "${result.operationLabel} · $kindTag (${result.engineUsed})"
                _maskStrokes.value = emptyList()
            }.onFailure { err ->
                _statusMessage.value = err.message ?: "Image edit failed."
            }
            _isProcessing.value = false
        }
    }

    private fun pushUndo(snapshot: Bitmap) {
        if (undoStack.size >= MAX_UNDO_STEPS) {
            undoStack.removeFirstOrNull()
        }
        undoStack.addLast(snapshot)
        redoStack.clear()
        syncUndoRedoFlags()
    }

    private fun syncUndoRedoFlags() {
        _canUndo.value = undoStack.isNotEmpty()
        _canRedo.value = redoStack.isNotEmpty()
    }

    private fun renderMaskBitmap(width: Int, height: Int, strokes: List<MaskStroke>): Bitmap {
        val mask = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(mask)
        canvas.drawColor(Color.BLACK)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val minDim = minOf(width, height).toFloat()
        strokes.forEach { stroke ->
            paint.strokeWidth = (stroke.radiusFraction * minDim).coerceAtLeast(8f)
            if (stroke.points.size == 1) {
                val p = stroke.points.first()
                paint.style = Paint.Style.FILL
                canvas.drawCircle(p.x * width, p.y * height, paint.strokeWidth / 2f, paint)
                paint.style = Paint.Style.STROKE
            } else {
                for (i in 0 until stroke.points.size - 1) {
                    val a = stroke.points[i]
                    val b = stroke.points[i + 1]
                    canvas.drawLine(a.x * width, a.y * height, b.x * width, b.y * height, paint)
                }
            }
        }
        return mask
    }

    class Factory(
        private val application: Application,
        private val container: AppContainer,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return ImageEditorViewModel(application, container) as T
        }
    }

    companion object {
        private const val MAX_UNDO_STEPS = 6
    }
}
