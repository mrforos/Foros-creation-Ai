package com.foroscreation.ai.ui.screens

import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.automirrored.outlined.Send
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.CreateNewFolder
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.FileOpen
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.KeyboardArrowDown
import androidx.compose.material.icons.outlined.KeyboardArrowUp
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.NoteAdd
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Stop
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.foroscreation.ai.terminal.LocalRuntimeProbeResult
import com.foroscreation.ai.terminal.LocalRuntimeStatus
import com.foroscreation.ai.terminal.TerminalExecutionLimits
import com.foroscreation.ai.terminal.TerminalLineStream
import com.foroscreation.ai.terminal.TerminalOutputEntry
import com.foroscreation.ai.terminal.WorkspaceFileItem
import kotlinx.coroutines.launch

private val TerminalBg = Color(0xFF0D1117)
private val TerminalSurface = Color(0xFF161B22)
private val TerminalPromptColor = Color(0xFF58A6FF)
private val TerminalStdoutColor = Color(0xFFE6EDF3)
private val TerminalStderrColor = Color(0xFFFF7B72)
private val TerminalSystemColor = Color(0xFF7EE787)
private val TerminalMutedColor = Color(0xFF8B949E)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun TerminalScreen(
    viewModel: TerminalViewModel,
    onOpenDrawer: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val activeSessionId by viewModel.activeSessionId.collectAsStateWithLifecycle()
    val runtimeProbes by viewModel.runtimeProbes.collectAsStateWithLifecycle()
    val isProbingRuntimes by viewModel.isProbingRuntimes.collectAsStateWithLifecycle()
    val limits by viewModel.limits.collectAsStateWithLifecycle()
    val browserPath by viewModel.browserPath.collectAsStateWithLifecycle()
    val workspaceFiles by viewModel.workspaceFiles.collectAsStateWithLifecycle()
    val workspaceUsageBytes by viewModel.workspaceUsageBytes.collectAsStateWithLifecycle()
    val statusBanner by viewModel.statusBanner.collectAsStateWithLifecycle()

    val activeSession = sessions.firstOrNull { it.id == activeSessionId } ?: sessions.firstOrNull()

    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
    var commandInput by rememberSaveable { mutableStateOf("") }

    var editingFilePath by remember { mutableStateOf<String?>(null) }
    var editingFileText by remember { mutableStateOf("") }
    var showNewFileDialog by remember { mutableStateOf(false) }
    var showNewFolderDialog by remember { mutableStateOf(false) }

    val importPicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri != null) {
            var fileName = "imported_${System.currentTimeMillis()}.txt"
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) fileName = cursor.getString(idx) ?: fileName
                }
            }
            viewModel.importDocumentIntoWorkspace(uri, fileName)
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
                        Text("Local Android Terminal", style = MaterialTheme.typography.titleMedium)
                        Text(
                            text = "Workspace: ${activeSession?.cwdRelative ?: "/"} · Isolated Sandbox",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                },
                actions = {
                    IconButton(onClick = { viewModel.createNewSession() }) {
                        Icon(Icons.Outlined.Add, contentDescription = "New terminal session")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding(),
        ) {
            if (!statusBanner.isNullOrBlank()) {
                Surface(
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = statusBanner!!,
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.weight(1f),
                        )
                        TextButton(onClick = { viewModel.dismissBanner() }) { Text("OK") }
                    }
                }
            }

            // Multi-session tabs
            LazyRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(sessions, key = { it.id }) { session ->
                    InputChip(
                        selected = session.id == activeSession?.id,
                        onClick = { viewModel.selectSession(session.id) },
                        label = {
                            Text(
                                if (session.isRunning) "${session.title} •" else "${session.title} (${session.cwdRelative})",
                                maxLines = 1,
                            )
                        },
                        trailingIcon = if (sessions.size > 1) {
                            {
                                Icon(
                                    Icons.Outlined.Close,
                                    contentDescription = "Close ${session.title}",
                                    modifier = Modifier
                                        .size(16.dp)
                                        .clickable { viewModel.closeSession(session.id) },
                                )
                            }
                        } else {
                            null
                        },
                    )
                }
            }

            TabRow(selectedTabIndex = selectedTab) {
                Tab(selected = selectedTab == 0, onClick = { selectedTab = 0 }, text = { Text("Console") })
                Tab(selected = selectedTab == 1, onClick = { selectedTab = 1 }, text = { Text("Workspace Files") })
                Tab(selected = selectedTab == 2, onClick = { selectedTab = 2 }, text = { Text("Runtimes & Limits") })
            }

            when (selectedTab) {
                0 -> TerminalConsolePane(
                    entries = activeSession?.entries.orEmpty(),
                    cwdRelative = activeSession?.cwdRelative ?: "/",
                    isRunning = activeSession?.isRunning == true,
                    commandInput = commandInput,
                    onCommandInputChange = { commandInput = it },
                    onRunCommand = { cmd ->
                        viewModel.runCommand(cmd)
                        commandInput = ""
                    },
                    onCancel = { viewModel.cancelActiveCommand() },
                    onClear = { viewModel.clearActiveConsole() },
                    onHistoryUp = {
                        viewModel.navigateHistoryUp(commandInput)?.let { commandInput = it }
                    },
                    onHistoryDown = {
                        commandInput = viewModel.navigateHistoryDown()
                    },
                )

                1 -> WorkspaceFileBrowserPane(
                    currentPath = browserPath,
                    files = workspaceFiles,
                    usageBytes = workspaceUsageBytes,
                    maxWorkspaceMb = limits.maxWorkspaceMb,
                    onNavigateDir = { viewModel.refreshWorkspaceFiles(it) },
                    onNavigateUp = { viewModel.navigateBrowserUp() },
                    onOpenFile = { item ->
                        scope.launch {
                            viewModel.readWorkspaceFile(item.relativePath).onSuccess { text ->
                                editingFilePath = item.relativePath
                                editingFileText = text
                            }
                        }
                    },
                    onRunJsFile = { item ->
                        selectedTab = 0
                        viewModel.runCommand("js \"${item.relativePath}\"")
                    },
                    onDeleteItem = { viewModel.deleteWorkspaceItem(it) },
                    onNewFile = { showNewFileDialog = true },
                    onNewFolder = { showNewFolderDialog = true },
                    onImport = { importPicker.launch(arrayOf("text/*", "application/json", "*/*")) },
                )

                2 -> RuntimesAndLimitsPane(
                    probes = runtimeProbes,
                    isProbing = isProbingRuntimes,
                    limits = limits,
                    workspaceUsageBytes = workspaceUsageBytes,
                    onReprobe = { viewModel.refreshRuntimes() },
                    onSelectTimeoutSec = { viewModel.setTimeoutSeconds(it) },
                )
            }
        }
    }

    if (editingFilePath != null) {
        val path = editingFilePath!!
        AlertDialog(
            onDismissRequest = { editingFilePath = null },
            title = { Text(path, fontFamily = FontFamily.Monospace) },
            text = {
                OutlinedTextField(
                    value = editingFileText,
                    onValueChange = { editingFileText = it },
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(260.dp),
                    textStyle = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 13.sp),
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.saveWorkspaceFile(path, editingFileText)
                        editingFilePath = null
                    },
                ) {
                    Text("Save")
                }
            },
            dismissButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (path.endsWith(".js", ignoreCase = true)) {
                        TextButton(
                            onClick = {
                                viewModel.saveWorkspaceFile(path, editingFileText)
                                editingFilePath = null
                                selectedTab = 0
                                viewModel.runCommand("js \"$path\"")
                            },
                        ) {
                            Text("Save & Run JS")
                        }
                    }
                    TextButton(onClick = { editingFilePath = null }) { Text("Close") }
                }
            },
        )
    }

    if (showNewFileDialog) {
        var fileName by remember { mutableStateOf("script.js") }
        AlertDialog(
            onDismissRequest = { showNewFileDialog = false },
            title = { Text("New Workspace File") },
            text = {
                OutlinedTextField(
                    value = fileName,
                    onValueChange = { fileName = it },
                    label = { Text("Filename inside $browserPath") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(
                    enabled = fileName.isNotBlank(),
                    onClick = {
                        val content = if (fileName.endsWith(".js", ignoreCase = true)) {
                            "console.log('Hello from Foros JS sandbox');\n"
                        } else {
                            ""
                        }
                        viewModel.createWorkspaceFile(fileName, content)
                        showNewFileDialog = false
                    },
                ) {
                    Text("Create")
                }
            },
            dismissButton = {
                TextButton(onClick = { showNewFileDialog = false }) { Text("Cancel") }
            },
        )
    }

    if (showNewFolderDialog) {
        var folderName by remember { mutableStateOf("project") }
        AlertDialog(
            onDismissRequest = { showNewFolderDialog = false },
            title = { Text("New Workspace Folder") },
            text = {
                OutlinedTextField(
                    value = folderName,
                    onValueChange = { folderName = it },
                    label = { Text("Folder name inside $browserPath") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(
                    enabled = folderName.isNotBlank(),
                    onClick = {
                        viewModel.createWorkspaceFolder(folderName)
                        showNewFolderDialog = false
                    },
                ) {
                    Text("Create")
                }
            },
            dismissButton = {
                TextButton(onClick = { showNewFolderDialog = false }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun TerminalConsolePane(
    entries: List<TerminalOutputEntry>,
    cwdRelative: String,
    isRunning: Boolean,
    commandInput: String,
    onCommandInputChange: (String) -> Unit,
    onRunCommand: (String) -> Unit,
    onCancel: () -> Unit,
    onClear: () -> Unit,
    onHistoryUp: () -> Unit,
    onHistoryDown: () -> Unit,
) {
    val listState = rememberLazyListState()

    LaunchedEffect(entries.size) {
        if (entries.isNotEmpty()) {
            listState.animateScrollToItem(entries.lastIndex)
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Quick command toolbar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 10.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val quickCmds = listOf(
                "ls -la",
                "pwd",
                "runtimes",
                "js sample.js",
                "js -e \"console.log(2+2)\"",
                "help",
            )
            quickCmds.forEach { snippet ->
                AssistChip(
                    onClick = { onRunCommand(snippet) },
                    enabled = !isRunning,
                    label = { Text(snippet, fontFamily = FontFamily.Monospace, fontSize = 12.sp) },
                )
            }
            TextButton(onClick = onClear) { Text("Clear") }
        }

        // Console output pane
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(horizontal = 10.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(TerminalBg),
        ) {
            SelectionContainer {
                LazyColumn(
                    state = listState,
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    items(entries, key = { it.id }) { entry ->
                        when (entry.stream) {
                            TerminalLineStream.COMMAND -> {
                                Text(
                                    text = "foros:${entry.cwdAtExecution}$ ${entry.text}",
                                    color = TerminalPromptColor,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                            TerminalLineStream.STDOUT -> {
                                Text(
                                    text = entry.text,
                                    color = TerminalStdoutColor,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 13.sp,
                                )
                            }
                            TerminalLineStream.STDERR -> {
                                Column {
                                    Text(
                                        text = entry.text,
                                        color = TerminalStderrColor,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 13.sp,
                                    )
                                    if (entry.exitCode != null) {
                                        Text(
                                            text = "[exit ${entry.exitCode}${entry.durationMs?.let { " · ${it}ms" } ?: ""}]",
                                            color = TerminalMutedColor,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 11.sp,
                                        )
                                    }
                                }
                            }
                            TerminalLineStream.SYSTEM -> {
                                Text(
                                    text = entry.text,
                                    color = TerminalSystemColor,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 12.sp,
                                )
                            }
                        }
                    }
                }
            }
        }

        // Command input bar
        Surface(
            color = TerminalSurface,
            modifier = Modifier
                .fillMaxWidth()
                .padding(10.dp)
                .clip(RoundedCornerShape(12.dp)),
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                IconButton(onClick = onHistoryUp, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Outlined.KeyboardArrowUp,
                        contentDescription = "Previous command",
                        tint = TerminalMutedColor,
                    )
                }
                IconButton(onClick = onHistoryDown, modifier = Modifier.size(32.dp)) {
                    Icon(
                        Icons.Outlined.KeyboardArrowDown,
                        contentDescription = "Next command",
                        tint = TerminalMutedColor,
                    )
                }
                Text(
                    text = "$cwdRelative$",
                    color = TerminalPromptColor,
                    fontFamily = FontFamily.Monospace,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                )
                OutlinedTextField(
                    value = commandInput,
                    onValueChange = onCommandInputChange,
                    placeholder = {
                        Text(
                            "Enter command (pwd, ls, js -e ...)",
                            fontFamily = FontFamily.Monospace,
                            fontSize = 13.sp,
                            color = TerminalMutedColor,
                        )
                    },
                    singleLine = true,
                    textStyle = TextStyle(
                        color = TerminalStdoutColor,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 13.sp,
                    ),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(
                        onSend = {
                            if (!isRunning && commandInput.isNotBlank()) {
                                onRunCommand(commandInput)
                            }
                        },
                    ),
                    modifier = Modifier.weight(1f),
                )
                if (isRunning) {
                    IconButton(onClick = onCancel) {
                        Icon(
                            Icons.Outlined.Stop,
                            contentDescription = "Cancel running process",
                            tint = TerminalStderrColor,
                        )
                    }
                } else {
                    IconButton(
                        enabled = commandInput.isNotBlank(),
                        onClick = { onRunCommand(commandInput) },
                    ) {
                        Icon(
                            Icons.AutoMirrored.Outlined.Send,
                            contentDescription = "Execute command",
                            tint = TerminalPromptColor,
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun WorkspaceFileBrowserPane(
    currentPath: String,
    files: List<WorkspaceFileItem>,
    usageBytes: Long,
    maxWorkspaceMb: Long,
    onNavigateDir: (String) -> Unit,
    onNavigateUp: () -> Unit,
    onOpenFile: (WorkspaceFileItem) -> Unit,
    onRunJsFile: (WorkspaceFileItem) -> Unit,
    onDeleteItem: (WorkspaceFileItem) -> Unit,
    onNewFile: () -> Unit,
    onNewFolder: () -> Unit,
    onImport: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        IconButton(enabled = currentPath != "/", onClick = onNavigateUp, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Parent folder")
                        }
                        Text(
                            text = "Workspace: $currentPath",
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.titleSmall,
                        )
                    }
                    Text(
                        text = "${usageBytes / 1024} KB / $maxWorkspaceMb MB",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    text = "Strictly limited to app-private storage. Imported scripts are tagged and never executed automatically.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = onNewFile) {
                        Icon(Icons.Outlined.NoteAdd, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("New File")
                    }
                    OutlinedButton(onClick = onNewFolder) {
                        Icon(Icons.Outlined.CreateNewFolder, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("New Folder")
                    }
                    OutlinedButton(onClick = onImport) {
                        Icon(Icons.Outlined.FileOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Import Text/Script")
                    }
                }
            }
        }

        if (files.isEmpty()) {
            Text(
                text = "Directory '$currentPath' is empty.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(files, key = { it.relativePath }) { item ->
                    Card {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    if (item.isDirectory) onNavigateDir(item.relativePath) else onOpenFile(item)
                                }
                                .padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Row(
                                modifier = Modifier.weight(1f),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Icon(
                                    imageVector = if (item.isDirectory) Icons.Outlined.Folder else Icons.Outlined.Description,
                                    contentDescription = null,
                                    tint = if (item.isDirectory) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Column {
                                    Text(
                                        text = if (item.isDirectory) "${item.name}/" else item.name,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Medium,
                                    )
                                    Text(
                                        text = buildString {
                                            append(if (item.isDirectory) "Directory" else "${item.sizeBytes} B")
                                            if (item.isImportedScript) append(" · Imported (manual run only)")
                                        },
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                            Row {
                                if (!item.isDirectory && item.name.endsWith(".js", ignoreCase = true)) {
                                    IconButton(onClick = { onRunJsFile(item) }) {
                                        Icon(Icons.Outlined.PlayArrow, contentDescription = "Run JS manually")
                                    }
                                }
                                IconButton(onClick = { onDeleteItem(item) }) {
                                    Icon(Icons.Outlined.DeleteOutline, contentDescription = "Delete ${item.name}")
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RuntimesAndLimitsPane(
    probes: List<LocalRuntimeProbeResult>,
    isProbing: Boolean,
    limits: TerminalExecutionLimits,
    workspaceUsageBytes: Long,
    onReprobe: () -> Unit,
    onSelectTimeoutSec: (Int) -> Unit,
) {
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("Local Runtime Verification", style = MaterialTheme.typography.titleMedium)
                        OutlinedButton(enabled = !isProbing, onClick = onReprobe) {
                            if (isProbing) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            } else {
                                Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            }
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(if (isProbing) "Testing…" else "Re-Test All")
                        }
                    }
                    Text(
                        text = "Runtimes are only reported as ready after passing live on-device self-tests.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        items(probes, key = { it.id.name }) { probe ->
            Card {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(probe.id.label, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                        Surface(
                            color = when (probe.status) {
                                LocalRuntimeStatus.READY_VERIFIED -> MaterialTheme.colorScheme.primaryContainer
                                LocalRuntimeStatus.NOT_INSTALLED -> MaterialTheme.colorScheme.surfaceVariant
                                LocalRuntimeStatus.ERROR -> MaterialTheme.colorScheme.errorContainer
                            },
                            shape = RoundedCornerShape(8.dp),
                        ) {
                            Text(
                                text = probe.status.badge,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                style = MaterialTheme.typography.labelMedium,
                            )
                        }
                    }
                    Text(
                        text = "Command: ${probe.id.commandName} · ${probe.versionLabel}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    Text(
                        text = probe.details,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }

        item {
            Card {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Execution Limits & Sandbox Policy", style = MaterialTheme.typography.titleMedium)
                    Text("• Workspace confinement: app-private storage only (${workspaceUsageBytes / 1024} KB / ${limits.maxWorkspaceMb} MB)")
                    Text("• Root access: disabled & blocked (su/sudo rejected)")
                    Text("• Java/Android reflection inside JS: blocked via ClassShutter")
                    Text("• Output buffer limit: ${limits.maxOutputBytes / 1024} KB · Min free RAM floor: ${limits.minFreeRamMb} MB")
                    Text("Execution Timeout:", style = MaterialTheme.typography.labelMedium)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(5, 10, 20, 30).forEach { sec ->
                            FilterChip(
                                selected = (limits.timeoutMillis / 1000L).toInt() == sec,
                                onClick = { onSelectTimeoutSec(sec) },
                                label = { Text("${sec}s") },
                            )
                        }
                    }
                }
            }
        }
    }
}
