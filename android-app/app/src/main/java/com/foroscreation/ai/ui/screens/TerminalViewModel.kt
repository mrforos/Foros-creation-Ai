package com.foroscreation.ai.ui.screens

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.foroscreation.ai.AppContainer
import com.foroscreation.ai.data.db.TerminalSessionEntity
import com.foroscreation.ai.terminal.LocalRuntimeProbeResult
import com.foroscreation.ai.terminal.TerminalExecutionLimits
import com.foroscreation.ai.terminal.TerminalLineStream
import com.foroscreation.ai.terminal.TerminalOutputEntry
import com.foroscreation.ai.terminal.TerminalSessionState
import com.foroscreation.ai.terminal.WorkspaceFileItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

class TerminalViewModel(
    application: Application,
    private val container: AppContainer,
) : AndroidViewModel(application) {

    private val _sessions = MutableStateFlow<List<TerminalSessionState>>(emptyList())
    val sessions: StateFlow<List<TerminalSessionState>> = _sessions.asStateFlow()

    private val _activeSessionId = MutableStateFlow("")
    val activeSessionId: StateFlow<String> = _activeSessionId.asStateFlow()

    private val _runtimeProbes = MutableStateFlow<List<LocalRuntimeProbeResult>>(emptyList())
    val runtimeProbes: StateFlow<List<LocalRuntimeProbeResult>> = _runtimeProbes.asStateFlow()

    private val _isProbingRuntimes = MutableStateFlow(false)
    val isProbingRuntimes: StateFlow<Boolean> = _isProbingRuntimes.asStateFlow()

    private val _limits = MutableStateFlow(TerminalExecutionLimits())
    val limits: StateFlow<TerminalExecutionLimits> = _limits.asStateFlow()

    private val _browserPath = MutableStateFlow("/")
    val browserPath: StateFlow<String> = _browserPath.asStateFlow()

    private val _workspaceFiles = MutableStateFlow<List<WorkspaceFileItem>>(emptyList())
    val workspaceFiles: StateFlow<List<WorkspaceFileItem>> = _workspaceFiles.asStateFlow()

    private val _workspaceUsageBytes = MutableStateFlow(0L)
    val workspaceUsageBytes: StateFlow<Long> = _workspaceUsageBytes.asStateFlow()

    private val _statusBanner = MutableStateFlow<String?>(null)
    val statusBanner: StateFlow<String?> = _statusBanner.asStateFlow()

    private var activeJob: Job? = null
    private var activeCancelFlag = AtomicBoolean(false)
    private var historyCursor: Int = -1

    init {
        viewModelScope.launch {
            restoreOrInitSessions()
            refreshRuntimes()
            refreshWorkspaceFiles()
        }
    }

    private suspend fun restoreOrInitSessions() {
        val saved = container.repository.getTerminalSessionsSnapshot()
        if (saved.isEmpty()) {
            val initial = makeInitialSession(1)
            _sessions.value = listOf(initial)
            _activeSessionId.value = initial.id
            container.repository.upsertTerminalSession(
                TerminalSessionEntity(
                    sessionId = initial.id,
                    title = initial.title,
                    cwdRelative = initial.cwdRelative,
                    updatedAt = System.currentTimeMillis(),
                ),
            )
            return
        }

        val restored = saved.map { entity ->
            val hist = container.repository.getTerminalHistorySnapshot(entity.sessionId)
            val safeCwd = runCatching {
                val dir = container.terminalWorkspace.resolveDirectory("/", entity.cwdRelative)
                container.terminalWorkspace.relativePathOf(dir)
            }.getOrDefault("/")

            TerminalSessionState(
                id = entity.sessionId,
                title = entity.title,
                cwdRelative = safeCwd,
                envVars = mapOf(
                    "HOME" to "/",
                    "PWD" to safeCwd,
                    "TERM" to "foros-sandbox-256color",
                    "WORKSPACE" to "app-private",
                ),
                entries = listOf(welcomeEntry(safeCwd)),
                commandHistory = hist.map { it.commandText },
            )
        }
        _sessions.value = restored
        _activeSessionId.value = restored.first().id
    }

    fun refreshRuntimes() {
        viewModelScope.launch {
            _isProbingRuntimes.value = true
            val probes = container.localRuntimeManager.probeAndVerifyAll()
            _runtimeProbes.value = probes
            _isProbingRuntimes.value = false
        }
    }

    fun setTimeoutSeconds(seconds: Int) {
        val clamped = seconds.coerceIn(2, 30)
        _limits.value = _limits.value.copy(timeoutMillis = clamped * 1000L)
    }

    fun createNewSession() {
        val currentCount = _sessions.value.size + 1
        val next = makeInitialSession(currentCount)
        _sessions.value = _sessions.value + next
        _activeSessionId.value = next.id
        historyCursor = -1
        viewModelScope.launch {
            container.repository.upsertTerminalSession(
                TerminalSessionEntity(
                    sessionId = next.id,
                    title = next.title,
                    cwdRelative = next.cwdRelative,
                    updatedAt = System.currentTimeMillis(),
                ),
            )
        }
    }

    fun selectSession(sessionId: String) {
        if (_sessions.value.any { it.id == sessionId }) {
            _activeSessionId.value = sessionId
            historyCursor = -1
        }
    }

    fun closeSession(sessionId: String) {
        val current = _sessions.value
        if (current.size <= 1) return
        if (sessionId == _activeSessionId.value && activeJob?.isActive == true) {
            cancelActiveCommand()
        }
        val remaining = current.filterNot { it.id == sessionId }
        _sessions.value = remaining
        if (_activeSessionId.value == sessionId) {
            _activeSessionId.value = remaining.first().id
        }
        viewModelScope.launch {
            container.repository.deleteTerminalSession(sessionId)
        }
    }

    fun clearActiveConsole() {
        val sid = _activeSessionId.value
        updateSession(sid) { it.copy(entries = emptyList()) }
    }

    fun navigateHistoryUp(currentInput: String): String? {
        val session = _sessions.value.firstOrNull { it.id == _activeSessionId.value } ?: return null
        val hist = session.commandHistory
        if (hist.isEmpty()) return null
        historyCursor = if (historyCursor < 0) hist.lastIndex else (historyCursor - 1).coerceAtLeast(0)
        return hist.getOrNull(historyCursor) ?: currentInput
    }

    fun navigateHistoryDown(): String {
        val session = _sessions.value.firstOrNull { it.id == _activeSessionId.value } ?: return ""
        val hist = session.commandHistory
        if (hist.isEmpty() || historyCursor < 0) return ""
        historyCursor += 1
        return if (historyCursor > hist.lastIndex) {
            historyCursor = -1
            ""
        } else {
            hist[historyCursor]
        }
    }

    fun runCommand(rawCommand: String) {
        val trimmed = rawCommand.trim()
        if (trimmed.isEmpty()) return
        val sid = _activeSessionId.value
        val session = _sessions.value.firstOrNull { it.id == sid } ?: return
        if (session.isRunning) {
            _statusBanner.value = "A command is already running in this session. Cancel it first or switch sessions."
            return
        }

        historyCursor = -1
        val cmdEntry = TerminalOutputEntry(
            id = UUID.randomUUID().toString(),
            stream = TerminalLineStream.COMMAND,
            text = trimmed,
            cwdAtExecution = session.cwdRelative,
        )
        val updatedHistory = (session.commandHistory + trimmed).takeLast(200)
        updateSession(sid) {
            it.copy(
                entries = (it.entries + cmdEntry).takeLast(MAX_CONSOLE_LINES),
                commandHistory = updatedHistory,
                isRunning = true,
                activeCommandLabel = trimmed.take(40),
            )
        }

        val cancelFlag = AtomicBoolean(false)
        activeCancelFlag = cancelFlag

        activeJob = viewModelScope.launch {
            val snapshot = _sessions.value.firstOrNull { it.id == sid } ?: return@launch
            val result = container.terminalEngine.executeCommand(
                rawCommand = trimmed,
                session = snapshot,
                limits = _limits.value,
                cancelFlag = cancelFlag,
            )

            container.repository.appendTerminalHistory(sid, trimmed, result.exitCode)

            val newEntries = mutableListOf<TerminalOutputEntry>()
            if (result.stdout.isNotEmpty()) {
                newEntries += TerminalOutputEntry(
                    id = UUID.randomUUID().toString(),
                    stream = TerminalLineStream.STDOUT,
                    text = result.stdout,
                    cwdAtExecution = result.updatedCwd ?: snapshot.cwdRelative,
                    exitCode = result.exitCode,
                    durationMs = result.durationMs,
                )
            }
            if (result.stderr.isNotEmpty()) {
                newEntries += TerminalOutputEntry(
                    id = UUID.randomUUID().toString(),
                    stream = TerminalLineStream.STDERR,
                    text = result.stderr,
                    cwdAtExecution = result.updatedCwd ?: snapshot.cwdRelative,
                    exitCode = result.exitCode,
                    durationMs = result.durationMs,
                )
            }

            val nextCwd = result.updatedCwd ?: snapshot.cwdRelative
            updateSession(sid) { cur ->
                val baseEntries = if (result.clearConsole) emptyList() else cur.entries
                cur.copy(
                    cwdRelative = nextCwd,
                    envVars = result.updatedEnv ?: cur.envVars,
                    entries = (baseEntries + newEntries).takeLast(MAX_CONSOLE_LINES),
                    isRunning = false,
                    activeCommandLabel = null,
                )
            }

            container.repository.upsertTerminalSession(
                TerminalSessionEntity(
                    sessionId = sid,
                    title = snapshot.title,
                    cwdRelative = nextCwd,
                    updatedAt = System.currentTimeMillis(),
                ),
            )
            refreshWorkspaceFiles()
        }
    }

    fun cancelActiveCommand() {
        activeCancelFlag.set(true)
        activeJob?.cancel()
        val sid = _activeSessionId.value
        updateSession(sid) { cur ->
            val cancelEntry = TerminalOutputEntry(
                id = UUID.randomUUID().toString(),
                stream = TerminalLineStream.STDERR,
                text = "^C Cancelled by user.",
                cwdAtExecution = cur.cwdRelative,
                exitCode = 130,
            )
            cur.copy(
                entries = (cur.entries + cancelEntry).takeLast(MAX_CONSOLE_LINES),
                isRunning = false,
                activeCommandLabel = null,
            )
        }
    }

    fun refreshWorkspaceFiles(targetRelPath: String = _browserPath.value) {
        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    val dir = container.terminalWorkspace.resolveDirectory("/", targetRelPath)
                    val normPath = container.terminalWorkspace.relativePathOf(dir)
                    val items = container.terminalWorkspace.listDirectory(normPath, ".")
                    val usage = container.terminalWorkspace.computeWorkspaceUsageBytes()
                    Triple(normPath, items, usage)
                }
            }.onSuccess { (normPath, items, usage) ->
                _browserPath.value = normPath
                _workspaceFiles.value = items
                _workspaceUsageBytes.value = usage
            }.onFailure { err ->
                _statusBanner.value = err.message ?: "Unable to read workspace directory."
            }
        }
    }

    fun navigateBrowserUp() {
        val current = _browserPath.value.trimEnd('/')
        if (current.isEmpty() || current == "/") {
            refreshWorkspaceFiles("/")
            return
        }
        val parent = current.substringBeforeLast('/', "")
        refreshWorkspaceFiles(if (parent.isEmpty()) "/" else parent)
    }

    fun createWorkspaceFile(name: String, initialContent: String = "") {
        val cleanName = name.trim().replace('/', '_')
        if (cleanName.isBlank()) return
        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    container.terminalWorkspace.writeTextFile(_browserPath.value, cleanName, initialContent)
                }
            }.onSuccess {
                _statusBanner.value = "Created ${it.relativePath}"
                refreshWorkspaceFiles()
            }.onFailure {
                _statusBanner.value = it.message ?: "Could not create file."
            }
        }
    }

    fun createWorkspaceFolder(name: String) {
        val cleanName = name.trim().replace('/', '_')
        if (cleanName.isBlank()) return
        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    container.terminalWorkspace.makeDirectory(_browserPath.value, cleanName, createParents = true)
                }
            }.onSuccess {
                _statusBanner.value = "Created folder $cleanName/"
                refreshWorkspaceFiles()
            }.onFailure {
                _statusBanner.value = it.message ?: "Could not create folder."
            }
        }
    }

    suspend fun readWorkspaceFile(relativePath: String): Result<String> = withContext(Dispatchers.IO) {
        runCatching { container.terminalWorkspace.readTextFile("/", relativePath) }
    }

    fun saveWorkspaceFile(relativePath: String, content: String) {
        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    container.terminalWorkspace.writeTextFile("/", relativePath, content, append = false)
                }
            }.onSuccess {
                _statusBanner.value = "Saved $relativePath"
                refreshWorkspaceFiles()
            }.onFailure {
                _statusBanner.value = it.message ?: "Failed to save file."
            }
        }
    }

    fun deleteWorkspaceItem(item: WorkspaceFileItem) {
        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    container.terminalWorkspace.deletePath("/", item.relativePath, recursive = item.isDirectory)
                }
            }.onSuccess {
                _statusBanner.value = "Deleted ${item.name}"
                refreshWorkspaceFiles()
            }.onFailure {
                _statusBanner.value = it.message ?: "Failed to delete ${item.name}."
            }
        }
    }

    /**
     * Imports user-selected text/script content into the isolated workspace.
     * Imported scripts are tagged and NEVER auto-executed.
     */
    fun importDocumentIntoWorkspace(uri: Uri, fallbackName: String) {
        viewModelScope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    val app = getApplication<Application>()
                    val bytes = app.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                        ?: error("Unable to open selected document.")
                    if (bytes.size > 1024 * 1024) {
                        error("Imported file exceeds 1 MB text workspace limit.")
                    }
                    val text = bytes.toString(Charsets.UTF_8)
                    val safeName = fallbackName.replace(Regex("[^A-Za-z0-9._-]"), "_").ifBlank { "imported.txt" }
                    container.terminalWorkspace.writeTextFile(
                        cwdRelative = _browserPath.value,
                        rawTarget = safeName,
                        content = text,
                        append = false,
                        markImported = true,
                    )
                }
            }.onSuccess { item ->
                _statusBanner.value = "Imported ${item.name} safely (not auto-executed)."
                refreshWorkspaceFiles()
            }.onFailure {
                _statusBanner.value = it.message ?: "Failed to import file."
            }
        }
    }

    fun dismissBanner() {
        _statusBanner.value = null
    }

    private fun makeInitialSession(number: Int): TerminalSessionState {
        return TerminalSessionState(
            id = UUID.randomUUID().toString(),
            title = "Session $number",
            cwdRelative = "/",
            entries = listOf(welcomeEntry("/")),
        )
    }

    private fun welcomeEntry(cwd: String): TerminalOutputEntry {
        return TerminalOutputEntry(
            id = UUID.randomUUID().toString(),
            stream = TerminalLineStream.SYSTEM,
            text = "Foros Local Terminal · Isolated workspace (app-private). Type 'help' or 'runtimes'.",
            cwdAtExecution = cwd,
        )
    }

    private fun updateSession(sessionId: String, transform: (TerminalSessionState) -> TerminalSessionState) {
        _sessions.value = _sessions.value.map { if (it.id == sessionId) transform(it) else it }
    }

    class Factory(
        private val application: Application,
        private val container: AppContainer,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return TerminalViewModel(application, container) as T
        }
    }

    companion object {
        private const val MAX_CONSOLE_LINES = 400
    }
}
