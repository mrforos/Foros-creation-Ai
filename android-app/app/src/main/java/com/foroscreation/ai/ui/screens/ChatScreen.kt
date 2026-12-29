package com.foroscreation.ai.ui.screens

import android.Manifest
import android.graphics.BitmapFactory
import android.net.Uri
import android.speech.SpeechRecognizer
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.AddComment
import androidx.compose.material.icons.outlined.AutoFixHigh
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material.icons.outlined.Terminal
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.ForosApp
import com.foroscreation.ai.ai.llm.LlmEngineState
import com.foroscreation.ai.data.db.MessageEntity
import com.foroscreation.ai.ui.components.ForosBrandMark
import com.foroscreation.ai.ui.components.MarkdownMessageView
import java.io.File

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    viewModel: ChatViewModel,
    onOpenDrawer: () -> Unit,
    onOpenModels: () -> Unit,
    onOpenTerminal: () -> Unit,
    onOpenImageEditorWithUri: (Uri) -> Unit,
) {
    val context = LocalContext.current
    val app = context.applicationContext as ForosApp
    val clipboard = LocalClipboardManager.current

    val messages by viewModel.messages.collectAsStateWithLifecycle()
    val streamingContent by viewModel.streamingContent.collectAsStateWithLifecycle()
    val llmState by viewModel.llmState.collectAsStateWithLifecycle()
    val pendingAttachment by viewModel.pendingAttachment.collectAsStateWithLifecycle()
    val statusBanner by viewModel.statusBanner.collectAsStateWithLifecycle()
    val hardware by viewModel.hardwareProfile.collectAsStateWithLifecycle()

    var composerText by rememberSaveable { mutableStateOf("") }
    var isListening by remember { mutableStateOf(false) }
    var activeRecognizer by remember { mutableStateOf<SpeechRecognizer?>(null) }
    val listState = rememberLazyListState()

    val isGenerating = llmState is LlmEngineState.Generating || streamingContent != null

    val photoPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.PickVisualMedia(),
    ) { uri ->
        if (uri != null) {
            viewModel.attachImageFromUri(uri, "attached_photo.jpg")
        }
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            isListening = true
            activeRecognizer = app.container.speechInputHelper.startListening(
                onPartialResult = { partial -> composerText = partial },
                onFinalResult = { finalText ->
                    composerText = if (composerText.isBlank()) finalText else "$composerText $finalText"
                    isListening = false
                },
                onError = { msg ->
                    isListening = false
                    viewModel.reportStatus(msg)
                },
            )
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            activeRecognizer?.destroy()
        }
    }

    LaunchedEffect(messages.size, streamingContent) {
        val total = messages.size + if (streamingContent != null) 1 else 0
        if (total > 0) {
            listState.animateScrollToItem(total - 1)
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onOpenDrawer) {
                        Icon(Icons.Outlined.Menu, contentDescription = "Open navigation menu")
                    }
                },
                title = {
                    Column {
                        Text(
                            text = "Foros Creation AI",
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val modelLabel = when (val st = llmState) {
                            is LlmEngineState.Ready -> "${st.modelName} · Ready"
                            is LlmEngineState.Loading -> "Loading ${st.modelName}…"
                            is LlmEngineState.Generating -> "${st.modelName} · Generating…"
                            is LlmEngineState.Error -> "Model error"
                            LlmEngineState.Unloaded -> "No model loaded · Tap Models"
                        }
                        Text(
                            text = modelLabel,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                },
                actions = {
                    IconButton(onClick = onOpenTerminal) {
                        Icon(Icons.Outlined.Terminal, contentDescription = "Local Terminal")
                    }
                    IconButton(onClick = onOpenModels) {
                        Icon(Icons.Outlined.Memory, contentDescription = "AI Models")
                    }
                    IconButton(onClick = { viewModel.startNewChat() }) {
                        Icon(Icons.Outlined.AddComment, contentDescription = "New Chat")
                    }
                },
            )
        },
        bottomBar = {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.surface)
                    .imePadding(),
            ) {
                if (hardware.thermalState.isThrottled || hardware.isLowMemorySystem) {
                    Surface(
                        color = MaterialTheme.colorScheme.errorContainer,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Icon(
                                Icons.Outlined.WarningAmber,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.onErrorContainer,
                                modifier = Modifier.size(18.dp),
                            )
                            Text(
                                text = if (hardware.isLowMemorySystem) {
                                    "Low RAM (${hardware.availableRamMb} MB free) — load smaller models or close apps."
                                } else {
                                    "Thermal state: ${hardware.thermalState.label} — token budget throttled for safety."
                                },
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                            )
                        }
                    }
                }

                if (pendingAttachment != null) {
                    AttachmentPreviewStrip(
                        attachment = pendingAttachment!!,
                        onClear = { viewModel.clearAttachment() },
                        onSendToEditor = { onOpenImageEditorWithUri(pendingAttachment!!.sourceUri) },
                    )
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.Bottom,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    IconButton(
                        onClick = {
                            photoPicker.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                            )
                        },
                    ) {
                        Icon(Icons.Outlined.Image, contentDescription = "Attach image")
                    }

                    if (viewModel.isLocalVoiceSupported) {
                        IconButton(
                            onClick = {
                                if (isListening) {
                                    activeRecognizer?.stopListening()
                                    isListening = false
                                } else if (app.container.speechInputHelper.hasAudioPermission()) {
                                    isListening = true
                                    activeRecognizer = app.container.speechInputHelper.startListening(
                                        onPartialResult = { composerText = it },
                                        onFinalResult = { finalText ->
                                            composerText = if (composerText.isBlank()) finalText else "$composerText $finalText"
                                            isListening = false
                                        },
                                        onError = { msg ->
                                            isListening = false
                                            viewModel.reportStatus(msg)
                                        },
                                    )
                                } else {
                                    micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                }
                            },
                        ) {
                            Icon(
                                Icons.Outlined.Mic,
                                contentDescription = if (isListening) "Stop voice input" else "Voice input",
                                tint = if (isListening) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }

                    OutlinedTextField(
                        value = composerText,
                        onValueChange = { composerText = it },
                        placeholder = { Text("Ask Foros Creation AI…") },
                        maxLines = 5,
                        shape = RoundedCornerShape(22.dp),
                        modifier = Modifier.weight(1f),
                    )

                    if (isGenerating) {
                        FilledIconButton(onClick = { viewModel.stopGeneration() }) {
                            Icon(Icons.Outlined.Stop, contentDescription = "Stop generation")
                        }
                    } else {
                        FilledIconButton(
                            enabled = composerText.isNotBlank() || pendingAttachment != null,
                            onClick = {
                                val toSend = composerText
                                composerText = ""
                                viewModel.sendMessage(toSend)
                            },
                        ) {
                            Icon(Icons.AutoMirrored.Outlined.Send, contentDescription = "Send message")
                        }
                    }
                }
            }
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            if (!statusBanner.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = statusBanner!!,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = { viewModel.dismissBanner() }) {
                            Text("Dismiss")
                        }
                    }
                }
            }

            if (messages.isEmpty() && streamingContent == null) {
                ChatEmptyState(
                    hardwareSummary = "${hardware.modelName} · ${hardware.availableRamMb}/${hardware.totalRamMb} MB RAM free",
                    llmState = llmState,
                    onLoadModel = { viewModel.loadSavedOrRecommendedModel() },
                    onOpenModels = onOpenModels,
                    onSelectPrompt = { prompt -> composerText = prompt },
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                LazyColumn(
                    state = listState,
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.fillMaxSize(),
                ) {
                    items(messages, key = { it.id }) { msg ->
                        val isLastAssistant = msg.role == "assistant" && messages.lastOrNull()?.id == msg.id
                        MessageBubble(
                            message = msg,
                            isLastAssistant = isLastAssistant && !isGenerating,
                            onCopy = { clipboard.setText(AnnotatedString(msg.content)) },
                            onRegenerate = { viewModel.regenerateLastResponse() },
                        )
                    }

                    if (streamingContent != null) {
                        item(key = "streaming") {
                            StreamingBubble(content = streamingContent!!)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ChatEmptyState(
    hardwareSummary: String,
    llmState: LlmEngineState,
    onLoadModel: () -> Unit,
    onOpenModels: () -> Unit,
    onSelectPrompt: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier.padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        ForosBrandMark(iconSize = 48.dp, showSubtitle = false)
        Spacer(modifier = Modifier.height(10.dp))
        Text(
            text = "Private On-Device Assistant",
            style = MaterialTheme.typography.titleLarge,
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = hardwareSummary,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(16.dp))

        if (llmState !is LlmEngineState.Ready) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onLoadModel) {
                    Text("Load Installed Model")
                }
                OutlinedButton(onClick = onOpenModels) {
                    Text("Manage AI Models")
                }
            }
            Spacer(modifier = Modifier.height(20.dp))
        }

        val starters = listOf(
            "Explain Kotlin coroutines Flow with a concise example",
            "Write a checklist to optimize Android battery & RAM usage",
            "Draft a structured project plan for an offline mobile tool",
        )
        starters.forEach { sample ->
            Card(
                onClick = { onSelectPrompt(sample) },
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 4.dp),
            ) {
                Text(
                    text = sample,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(14.dp),
                )
            }
        }
    }
}

@Composable
private fun AttachmentPreviewStrip(
    attachment: ChatAttachmentPreview,
    onClear: () -> Unit,
    onSendToEditor: () -> Unit,
) {
    val thumb = remember(attachment.cachedPath) {
        BitmapFactory.decodeFile(attachment.cachedPath)?.asImageBitmap()
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(12.dp))
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (thumb != null) {
            Image(
                bitmap = thumb,
                contentDescription = "Attached preview",
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(8.dp)),
            )
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(attachment.displayName, style = MaterialTheme.typography.labelMedium, maxLines = 1)
            AssistChip(
                onClick = onSendToEditor,
                label = { Text("Open in Image Editor") },
                leadingIcon = { Icon(Icons.Outlined.AutoFixHigh, contentDescription = null, modifier = Modifier.size(16.dp)) },
            )
        }
        IconButton(onClick = onClear) {
            Icon(Icons.Outlined.Close, contentDescription = "Remove attachment")
        }
    }
}

@Composable
private fun MessageBubble(
    message: MessageEntity,
    isLastAssistant: Boolean,
    onCopy: () -> Unit,
    onRegenerate: () -> Unit,
) {
    val isUser = message.role == "user"
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 560.dp)
                .clip(
                    RoundedCornerShape(
                        topStart = 16.dp,
                        topEnd = 16.dp,
                        bottomStart = if (isUser) 16.dp else 4.dp,
                        bottomEnd = if (isUser) 4.dp else 16.dp,
                    ),
                )
                .background(
                    when {
                        message.isError -> MaterialTheme.colorScheme.errorContainer
                        isUser -> MaterialTheme.colorScheme.primaryContainer
                        else -> MaterialTheme.colorScheme.surfaceVariant
                    },
                )
                .padding(14.dp),
        ) {
            if (!message.attachmentImagePath.isNullOrBlank()) {
                val bmp = remember(message.attachmentImagePath) {
                    val file = File(message.attachmentImagePath)
                    if (file.exists()) BitmapFactory.decodeFile(file.absolutePath)?.asImageBitmap() else null
                }
                if (bmp != null) {
                    Image(
                        bitmap = bmp,
                        contentDescription = "Message image attachment",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(160.dp)
                            .clip(RoundedCornerShape(10.dp)),
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                }
            }

            if (isUser) {
                Text(
                    text = message.content,
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                )
            } else {
                MarkdownMessageView(text = message.content)
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val meta = buildString {
                    if (!message.modelName.isNullOrBlank()) append(message.modelName)
                    if (message.inferenceMillis != null) {
                        if (isNotEmpty()) append(" · ")
                        append("${message.inferenceMillis / 1000.0}s")
                    }
                }
                Text(
                    text = meta,
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = onCopy, modifier = Modifier.size(30.dp)) {
                        Icon(
                            Icons.Outlined.ContentCopy,
                            contentDescription = "Copy message",
                            modifier = Modifier.size(16.dp),
                        )
                    }
                    if (isLastAssistant) {
                        IconButton(onClick = onRegenerate, modifier = Modifier.size(30.dp)) {
                            Icon(
                                Icons.Outlined.Refresh,
                                contentDescription = "Regenerate response",
                                modifier = Modifier.size(16.dp),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StreamingBubble(content: String) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .padding(14.dp),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
            Text(
                text = "Generating locally…",
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }
        if (content.isNotBlank()) {
            Spacer(modifier = Modifier.height(8.dp))
            MarkdownMessageView(text = content)
        }
    }
}
