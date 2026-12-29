package com.foroscreation.ai.ui.screens

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Redo
import androidx.compose.material.icons.automirrored.outlined.Undo
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.Brush
import androidx.compose.material.icons.outlined.Compare
import androidx.compose.material.icons.outlined.Crop
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.LayersClear
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.RotateRight
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.ai.image.AdjustmentParams
import com.foroscreation.ai.ai.image.ExportImageFormat
import com.foroscreation.ai.models.ModelCategory
import com.foroscreation.ai.ui.components.BeforeAfterSlider

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ImageEditorScreen(
    viewModel: ImageEditorViewModel,
    initialImageUri: Uri?,
    onOpenDrawer: () -> Unit,
    onOpenModels: () -> Unit,
) {
    val sourceBitmap by viewModel.sourceBitmap.collectAsStateWithLifecycle()
    val editedBitmap by viewModel.editedBitmap.collectAsStateWithLifecycle()
    val canUndo by viewModel.canUndo.collectAsStateWithLifecycle()
    val canRedo by viewModel.canRedo.collectAsStateWithLifecycle()
    val isProcessing by viewModel.isProcessing.collectAsStateWithLifecycle()
    val statusMessage by viewModel.statusMessage.collectAsStateWithLifecycle()
    val operationBadge by viewModel.lastOperationBadge.collectAsStateWithLifecycle()
    val maskStrokes by viewModel.maskStrokes.collectAsStateWithLifecycle()
    val history by viewModel.editHistory.collectAsStateWithLifecycle()
    val installedModels by viewModel.installedModels.collectAsStateWithLifecycle()

    var selectedTab by remember { mutableIntStateOf(0) }
    var compareMode by remember { mutableStateOf(false) }
    var brushActive by remember { mutableStateOf(false) }
    var exportFormat by remember { mutableStateOf(ExportImageFormat.PNG) }

    LaunchedEffect(initialImageUri) {
        if (initialImageUri != null) {
            viewModel.loadFromUri(initialImageUri)
        }
    }

    val photoPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        if (uri != null) viewModel.loadFromUri(uri)
    }

    val exportLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument(exportFormat.mimeType),
    ) { uri ->
        if (uri != null) viewModel.exportToUri(uri, exportFormat)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onOpenDrawer) {
                        Icon(Icons.Outlined.Menu, contentDescription = "Open navigation menu")
                    }
                },
                title = { Text("Image Editing Studio") },
                actions = {
                    if (sourceBitmap != null && editedBitmap != null) {
                        IconButton(enabled = canUndo, onClick = { viewModel.undo() }) {
                            Icon(Icons.AutoMirrored.Outlined.Undo, contentDescription = "Undo edit")
                        }
                        IconButton(enabled = canRedo, onClick = { viewModel.redo() }) {
                            Icon(Icons.AutoMirrored.Outlined.Redo, contentDescription = "Redo edit")
                        }
                        IconButton(onClick = { compareMode = !compareMode }) {
                            Icon(Icons.Outlined.Compare, contentDescription = "Toggle before and after comparison")
                        }
                        IconButton(onClick = { viewModel.resetToOriginal() }) {
                            Icon(Icons.Outlined.Refresh, contentDescription = "Reset to original")
                        }
                        IconButton(
                            onClick = {
                                exportLauncher.launch("foros_edited_${System.currentTimeMillis()}.${exportFormat.extension}")
                            },
                        ) {
                            Icon(Icons.Outlined.Download, contentDescription = "Export edited image")
                        }
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Button(
                    onClick = {
                        photoPicker.launch(
                            PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                        )
                    },
                ) {
                    Icon(Icons.Outlined.PhotoLibrary, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.size(6.dp))
                    Text(if (sourceBitmap == null) "Select Photo" else "Change Photo")
                }

                if (editedBitmap != null) {
                    ExportImageFormat.entries.forEach { fmt ->
                        FilterChip(
                            selected = exportFormat == fmt,
                            onClick = { exportFormat = fmt },
                            label = { Text(fmt.extension.uppercase()) },
                        )
                    }
                }
            }

            if (!operationBadge.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = operationBadge!!,
                        style = MaterialTheme.typography.labelMedium,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    )
                }
            }

            if (!statusMessage.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.errorContainer,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = statusMessage!!,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        modifier = Modifier.padding(12.dp),
                    )
                }
            }

            if (isProcessing) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                        Text("Processing on-device…", style = MaterialTheme.typography.bodyMedium)
                    }
                    TextButton(onClick = { viewModel.cancelActiveOperation() }) {
                        Text("Cancel")
                    }
                }
            }

            if (sourceBitmap != null && editedBitmap != null) {
                if (compareMode) {
                    BeforeAfterSlider(
                        beforeBitmap = sourceBitmap!!,
                        afterBitmap = editedBitmap!!,
                    )
                } else {
                    MaskPaintablePreview(
                        bitmap = editedBitmap!!,
                        maskStrokes = maskStrokes,
                        brushEnabled = brushActive,
                        onAddStroke = { viewModel.addMaskStroke(it) },
                    )
                }
            } else {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(
                        modifier = Modifier.padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text("No image selected", style = MaterialTheme.typography.titleMedium)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Pick a photo to use automatic model routing (ONNX/LiteRT) or deterministic OpenCV adjustments.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            TabRow(selectedTabIndex = selectedTab) {
                Tab(selected = selectedTab == 0, onClick = { selectedTab = 0 }, text = { Text("Smart Router") })
                Tab(selected = selectedTab == 1, onClick = { selectedTab = 1 }, text = { Text("OpenCV Tools") })
                Tab(selected = selectedTab == 2, onClick = { selectedTab = 2 }, text = { Text("History") })
            }

            when (selectedTab) {
                0 -> {
                    val hasBgModel = installedModels.any { it.category == ModelCategory.BG_REMOVAL.name }
                    val hasSegModel = installedModels.any { it.category == ModelCategory.SEGMENTATION.name || it.category == ModelCategory.BG_REMOVAL.name }
                    val hasUpscaleModel = installedModels.any { it.category == ModelCategory.UPSCALE.name }
                    val hasRestoreModel = installedModels.any { it.category == ModelCategory.RESTORATION.name || it.category == ModelCategory.UPSCALE.name }
                    val hasLamaModel = installedModels.any { it.category == ModelCategory.INPAINT.name }
                    val hasGenEditModel = installedModels.any { it.category == ModelCategory.IMAGE_EDIT_GEN.name }

                    LocalAiModelsSection(
                        enabled = editedBitmap != null && !isProcessing,
                        hasBgModel = hasBgModel,
                        hasSegModel = hasSegModel,
                        hasUpscaleModel = hasUpscaleModel,
                        hasRestoreModel = hasRestoreModel,
                        hasLamaModel = hasLamaModel,
                        hasGenEditModel = hasGenEditModel,
                        brushActive = brushActive,
                        onToggleBrush = { brushActive = !brushActive },
                        onClearMask = { viewModel.clearMask() },
                        onRemoveBg = { viewModel.removeBackground() },
                        onSegment = { viewModel.segmentSubject() },
                        onUpscale = { viewModel.upscale() },
                        onRestore = { viewModel.restorePhoto() },
                        onRemoveObject = { viewModel.removeMaskedObject() },
                        onNaturalLanguageEdit = { viewModel.runNaturalLanguageEdit(it) },
                        onOpenModels = onOpenModels,
                    )
                }

                1 -> {
                    DeterministicOpenCvSection(
                        enabled = editedBitmap != null && !isProcessing,
                        currentWidth = editedBitmap?.width ?: 0,
                        currentHeight = editedBitmap?.height ?: 0,
                        onEnhance = { viewModel.applyDeterministicEnhance() },
                        onDenoise = { viewModel.applyDenoise() },
                        onColorCorrect = { viewModel.applyColorCorrection() },
                        onRotate = { viewModel.rotate90() },
                        onCrop = { viewModel.cropCenter(it) },
                        onResize = { w, h -> viewModel.resize(w, h) },
                        onApplyAdjustments = { viewModel.applyAdjustments(it) },
                    )
                }

                2 -> {
                    if (history.isEmpty()) {
                        Text(
                            text = "No edited images recorded yet.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    } else {
                        history.forEach { entry ->
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text(entry.operationType, fontWeight = FontWeight.SemiBold)
                                    Text(
                                        text = "${entry.engineUsed} · ${if (entry.isGenerativeAi) "Generative AI" else "Non-Generative"}",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MaskPaintablePreview(
    bitmap: android.graphics.Bitmap,
    maskStrokes: List<MaskStroke>,
    brushEnabled: Boolean,
    onAddStroke: (MaskStroke) -> Unit,
) {
    val activePoints = remember { mutableStateListOf<Offset>() }
    val aspect = (bitmap.width.toFloat() / bitmap.height.coerceAtLeast(1)).coerceIn(0.6f, 1.8f)

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(aspect)
            .clip(RoundedCornerShape(14.dp))
            .border(
                width = if (brushEnabled) 2.dp else 1.dp,
                color = if (brushEnabled) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
                shape = RoundedCornerShape(14.dp),
            )
            .background(MaterialTheme.colorScheme.surfaceVariant),
    ) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = "Edited photo preview",
            contentScale = ContentScale.Fit,
            modifier = Modifier.fillMaxSize(),
        )
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .then(
                    if (brushEnabled) {
                        Modifier.pointerInput(Unit) {
                            detectDragGestures(
                                onDragStart = { start ->
                                    activePoints.clear()
                                    activePoints.add(Offset(start.x / size.width, start.y / size.height))
                                },
                                onDrag = { change, _ ->
                                    change.consume()
                                    val pos = change.position
                                    activePoints.add(
                                        Offset(
                                            (pos.x / size.width).coerceIn(0f, 1f),
                                            (pos.y / size.height).coerceIn(0f, 1f),
                                        ),
                                    )
                                },
                                onDragEnd = {
                                    if (activePoints.isNotEmpty()) {
                                        onAddStroke(MaskStroke(activePoints.toList()))
                                    }
                                    activePoints.clear()
                                },
                            )
                        }
                    } else {
                        Modifier
                    },
                ),
        ) {
            val allStrokes = maskStrokes + if (activePoints.isNotEmpty()) listOf(MaskStroke(activePoints.toList())) else emptyList()
            allStrokes.forEach { stroke ->
                if (stroke.points.size >= 2) {
                    val path = Path().apply {
                        val first = stroke.points.first()
                        moveTo(first.x * size.width, first.y * size.height)
                        for (i in 1 until stroke.points.size) {
                            val p = stroke.points[i]
                            lineTo(p.x * size.width, p.y * size.height)
                        }
                    }
                    drawPath(
                        path = path,
                        color = Color(0x99EF4444),
                        style = Stroke(
                            width = stroke.radiusFraction * minOf(size.width, size.height),
                            cap = StrokeCap.Round,
                            join = StrokeJoin.Round,
                        ),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LocalAiModelsSection(
    enabled: Boolean,
    hasBgModel: Boolean,
    hasSegModel: Boolean,
    hasUpscaleModel: Boolean,
    hasRestoreModel: Boolean,
    hasLamaModel: Boolean,
    hasGenEditModel: Boolean,
    brushActive: Boolean,
    onToggleBrush: () -> Unit,
    onClearMask: () -> Unit,
    onRemoveBg: () -> Unit,
    onSegment: () -> Unit,
    onUpscale: () -> Unit,
    onRestore: () -> Unit,
    onRemoveObject: () -> Unit,
    onNaturalLanguageEdit: (String) -> Unit,
    onOpenModels: () -> Unit,
) {
    var instruction by remember { mutableStateOf("") }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Button(enabled = enabled && hasBgModel, onClick = onRemoveBg) {
                Icon(Icons.Outlined.LayersClear, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.size(6.dp))
                Text(if (hasBgModel) "Remove Background (ONNX)" else "BG Removal (Install Model)")
            }

            OutlinedButton(enabled = enabled && hasSegModel, onClick = onSegment) {
                Text(if (hasSegModel) "Segment Subject (LiteRT/ONNX)" else "Segment (Install Model)")
            }

            Button(enabled = enabled && hasUpscaleModel, onClick = onUpscale) {
                Icon(Icons.Outlined.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.size(6.dp))
                Text(if (hasUpscaleModel) "Upscale (Swin2SR)" else "Upscale (Install Model)")
            }

            OutlinedButton(enabled = enabled && hasRestoreModel, onClick = onRestore) {
                Text(if (hasRestoreModel) "Restore Photo (Neural)" else "Restore (Install Model)")
            }

            FilterChip(
                selected = brushActive,
                onClick = onToggleBrush,
                label = { Text(if (brushActive) "Mask Brush: ON" else "Paint Object Mask") },
                leadingIcon = { Icon(Icons.Outlined.Brush, contentDescription = null, modifier = Modifier.size(16.dp)) },
            )

            OutlinedButton(enabled = enabled, onClick = onRemoveObject) {
                Text(if (hasLamaModel) "Remove Object (LaMa ONNX)" else "Fill Mask (OpenCV Telea)")
            }

            TextButton(onClick = onClearMask) {
                Text("Clear Mask")
            }
        }

        if (!hasBgModel || !hasSegModel || !hasUpscaleModel || !hasLamaModel) {
            OutlinedButton(onClick = onOpenModels) {
                Text("Open AI Models to Install Missing Vision Packs")
            }
        }

        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
            Column(
                modifier = Modifier.padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = "Smart Natural-Language Router",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    text = if (hasGenEditModel) {
                        "Verified local generative bundle detected. Commands automatically route to local neural models or OpenCV first."
                    } else {
                        "Commands automatically route to installed local neural models (BG removal, Swin2SR, LaMa, LiteRT) or OpenCV (denoise, color, enhance). Pure generative edits require a local pack or explicit opt-in cloud worker."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedTextField(
                    value = instruction,
                    onValueChange = { instruction = it },
                    label = { Text("Editing instruction") },
                    placeholder = { Text("e.g., Remove background, upscale 2x, denoise photo, or color correct") },
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    enabled = enabled && instruction.isNotBlank(),
                    onClick = { onNaturalLanguageEdit(instruction) },
                ) {
                    Text("Route & Execute Edit")
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DeterministicOpenCvSection(
    enabled: Boolean,
    currentWidth: Int,
    currentHeight: Int,
    onEnhance: () -> Unit,
    onDenoise: () -> Unit,
    onColorCorrect: () -> Unit,
    onRotate: () -> Unit,
    onCrop: (Float) -> Unit,
    onResize: (Int, Int) -> Unit,
    onApplyAdjustments: (AdjustmentParams) -> Unit,
) {
    var brightness by remember { mutableFloatStateOf(0f) }
    var contrast by remember { mutableFloatStateOf(1f) }
    var saturation by remember { mutableFloatStateOf(1f) }
    var sharpness by remember { mutableFloatStateOf(0f) }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text = "Deterministic OpenCV Processing (Built-In Offline)",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.primary,
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedButton(enabled = enabled, onClick = onEnhance) {
                Icon(Icons.Outlined.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.size(6.dp))
                Text("Enhance (CLAHE)")
            }
            OutlinedButton(enabled = enabled, onClick = onDenoise) {
                Text("Denoise (NLM)")
            }
            OutlinedButton(enabled = enabled, onClick = onColorCorrect) {
                Text("Color Correct (Auto WB)")
            }
            OutlinedButton(enabled = enabled, onClick = onRotate) {
                Icon(Icons.Outlined.RotateRight, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.size(6.dp))
                Text("Rotate 90°")
            }
            OutlinedButton(enabled = enabled, onClick = { onCrop(0.8f) }) {
                Icon(Icons.Outlined.Crop, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.size(6.dp))
                Text("Crop 80%")
            }
            if (currentWidth > 0 && currentHeight > 0) {
                OutlinedButton(
                    enabled = enabled,
                    onClick = { onResize((currentWidth / 2).coerceAtLeast(128), (currentHeight / 2).coerceAtLeast(128)) },
                ) {
                    Text("Resize 50%")
                }
            }
        }

        Text("Brightness: ${brightness.toInt()}", style = MaterialTheme.typography.labelMedium)
        Slider(value = brightness, onValueChange = { brightness = it }, valueRange = -60f..60f)

        Text("Contrast: ${"%.2f".format(contrast)}", style = MaterialTheme.typography.labelMedium)
        Slider(value = contrast, onValueChange = { contrast = it }, valueRange = 0.6f..1.6f)

        Text("Saturation: ${"%.2f".format(saturation)}", style = MaterialTheme.typography.labelMedium)
        Slider(value = saturation, onValueChange = { saturation = it }, valueRange = 0f..1.8f)

        Text("Sharpness: ${"%.2f".format(sharpness)}", style = MaterialTheme.typography.labelMedium)
        Slider(value = sharpness, onValueChange = { sharpness = it }, valueRange = 0f..1.2f)

        Button(
            enabled = enabled,
            onClick = {
                onApplyAdjustments(
                    AdjustmentParams(
                        brightness = brightness,
                        contrast = contrast,
                        saturation = saturation,
                        sharpness = sharpness,
                    ),
                )
            },
        ) {
            Text("Apply OpenCV Adjustments")
        }
    }
}
