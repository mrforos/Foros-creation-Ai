package com.foroscreation.ai.terminal

enum class TerminalLineStream {
    COMMAND,
    STDOUT,
    STDERR,
    SYSTEM,
}

data class TerminalOutputEntry(
    val id: String,
    val stream: TerminalLineStream,
    val text: String,
    val cwdAtExecution: String,
    val exitCode: Int? = null,
    val durationMs: Long? = null,
    val timestampMillis: Long = System.currentTimeMillis(),
)

data class WorkspaceFileItem(
    val name: String,
    val relativePath: String,
    val isDirectory: Boolean,
    val sizeBytes: Long,
    val lastModifiedMillis: Long,
    val isImportedScript: Boolean,
)

enum class LocalRuntimeId(val label: String, val commandName: String) {
    FOROS_SHELL("Foros Restricted Shell", "sh (built-in)"),
    JAVASCRIPT_RHINO("Mozilla Rhino ES6+ (Sandboxed JS)", "js"),
    PYTHON_LOCAL("Local Python Runtime", "python3"),
    BASH_SYSTEM("GNU Bash", "bash"),
    NODE_JS("Node.js Runtime", "node"),
}

enum class LocalRuntimeStatus(val badge: String) {
    READY_VERIFIED("Installed & Tested"),
    NOT_INSTALLED("Not Installed"),
    ERROR("Verification Failed"),
}

data class LocalRuntimeProbeResult(
    val id: LocalRuntimeId,
    val status: LocalRuntimeStatus,
    val versionLabel: String,
    val details: String,
    val testedAtMillis: Long = System.currentTimeMillis(),
)

data class TerminalExecutionLimits(
    val timeoutMillis: Long = 10_000L,
    val maxOutputBytes: Int = 256 * 1024,
    val minFreeRamMb: Long = 120L,
    val maxWorkspaceMb: Long = 64L,
)

data class TerminalSessionState(
    val id: String,
    val title: String,
    val cwdRelative: String = "/",
    val envVars: Map<String, String> = mapOf(
        "HOME" to "/",
        "PWD" to "/",
        "TERM" to "foros-sandbox-256color",
        "WORKSPACE" to "app-private",
    ),
    val entries: List<TerminalOutputEntry> = emptyList(),
    val commandHistory: List<String> = emptyList(),
    val isRunning: Boolean = false,
    val activeCommandLabel: String? = null,
)

data class CommandExecutionResult(
    val exitCode: Int,
    val stdout: String,
    val stderr: String,
    val updatedCwd: String? = null,
    val updatedEnv: Map<String, String>? = null,
    val clearConsole: Boolean = false,
    val durationMs: Long = 0L,
)
