package com.foroscreation.ai.terminal

import com.foroscreation.ai.hardware.DeviceCapabilityManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Genuine, local-only Android terminal command engine operating strictly inside
 * [TerminalWorkspaceManager]. Executes workspace file operations via Java NIO and
 * ES6+ JavaScript via Mozilla Rhino with timeouts, memory limits, and cancellation.
 */
class LocalTerminalEngine(
    private val workspace: TerminalWorkspaceManager,
    private val runtimeManager: LocalRuntimeManager,
    private val capabilityManager: DeviceCapabilityManager,
) {
    private val dateFormatter = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US)

    suspend fun executeCommand(
        rawCommand: String,
        session: TerminalSessionState,
        limits: TerminalExecutionLimits = TerminalExecutionLimits(),
        cancelFlag: AtomicBoolean = AtomicBoolean(false),
    ): CommandExecutionResult = withContext(Dispatchers.IO) {
        val started = System.currentTimeMillis()
        val trimmed = rawCommand.trim()
        if (trimmed.isEmpty()) {
            return@withContext CommandExecutionResult(exitCode = 0, stdout = "", stderr = "", durationMs = 0L)
        }

        val parsed = try {
            ShellCommandTokenizer.parse(trimmed, session.envVars)
        } catch (err: IllegalArgumentException) {
            return@withContext CommandExecutionResult(
                exitCode = 2,
                stdout = "",
                stderr = err.message ?: "Syntax error.",
                durationMs = System.currentTimeMillis() - started,
            )
        }

        if (parsed.tokens.isEmpty()) {
            return@withContext CommandExecutionResult(exitCode = 0, stdout = "", stderr = "", durationMs = 0L)
        }

        val cmd = parsed.tokens[0]
        val args = parsed.tokens.drop(1)

        if (cmd in BLOCKED_PRIVILEGE_COMMANDS) {
            return@withContext CommandExecutionResult(
                exitCode = 126,
                stdout = "",
                stderr = "Blocked: '$cmd' is not allowed. Foros Terminal never requests root access and stays inside the app-private workspace.",
                durationMs = System.currentTimeMillis() - started,
            )
        }

        if (cmd in BLOCKED_SHELL_EXEC_COMMANDS || cmd.startsWith("./")) {
            return@withContext CommandExecutionResult(
                exitCode = 126,
                stdout = "",
                stderr = "Blocked: arbitrary shell scripts and GNU Bash ('$cmd') are disabled to prevent unsafe script execution on Android. Type 'help' or 'runtimes' for supported local commands.",
                durationMs = System.currentTimeMillis() - started,
            )
        }

        val rawResult = try {
            withTimeout(limits.timeoutMillis + 500L) {
                dispatchCommand(cmd, args, session, limits, cancelFlag, started)
            }
        } catch (sec: WorkspaceSecurityException) {
            CommandExecutionResult(
                exitCode = 126,
                stdout = "",
                stderr = sec.message ?: "Workspace security policy blocked access.",
                durationMs = System.currentTimeMillis() - started,
            )
        } catch (t: kotlinx.coroutines.TimeoutCancellationException) {
            cancelFlag.set(true)
            CommandExecutionResult(
                exitCode = 124,
                stdout = "",
                stderr = "Command timed out after ${limits.timeoutMillis / 1000}s limit.",
                durationMs = System.currentTimeMillis() - started,
            )
        } catch (err: Throwable) {
            CommandExecutionResult(
                exitCode = 1,
                stdout = "",
                stderr = err.message ?: "Command failed.",
                durationMs = System.currentTimeMillis() - started,
            )
        }

        // Apply workspace-confined stdout redirection if requested (`>` or `>>`)
        if (parsed.redirectFile != null && rawResult.exitCode == 0) {
            return@withContext try {
                val content = if (rawResult.stdout.isEmpty()) "" else rawResult.stdout + "\n"
                workspace.writeTextFile(
                    cwdRelative = session.cwdRelative,
                    rawTarget = parsed.redirectFile,
                    content = content,
                    append = parsed.redirectAppend,
                )
                rawResult.copy(stdout = "")
            } catch (sec: WorkspaceSecurityException) {
                CommandExecutionResult(
                    exitCode = 126,
                    stdout = "",
                    stderr = sec.message ?: "Redirection path outside workspace.",
                    durationMs = System.currentTimeMillis() - started,
                )
            } catch (err: Throwable) {
                CommandExecutionResult(
                    exitCode = 1,
                    stdout = "",
                    stderr = err.message ?: "Failed to write output file.",
                    durationMs = System.currentTimeMillis() - started,
                )
            }
        }

        rawResult
    }

    private suspend fun dispatchCommand(
        cmd: String,
        args: List<String>,
        session: TerminalSessionState,
        limits: TerminalExecutionLimits,
        cancelFlag: AtomicBoolean,
        started: Long,
    ): CommandExecutionResult {
        fun elapsed() = System.currentTimeMillis() - started

        return when (cmd) {
            "pwd" -> CommandExecutionResult(
                exitCode = 0,
                stdout = session.cwdRelative,
                stderr = "",
                durationMs = elapsed(),
            )

            "cd" -> {
                val target = args.firstOrNull() ?: "/"
                val dir = workspace.resolveDirectory(session.cwdRelative, target)
                val nextCwd = workspace.relativePathOf(dir)
                val nextEnv = session.envVars.toMutableMap().apply { put("PWD", nextCwd) }
                CommandExecutionResult(
                    exitCode = 0,
                    stdout = "",
                    stderr = "",
                    updatedCwd = nextCwd,
                    updatedEnv = nextEnv,
                    durationMs = elapsed(),
                )
            }

            "ls" -> runLs(args, session.cwdRelative, limits.maxOutputBytes, elapsed())

            "mkdir" -> runMkdir(args, session.cwdRelative, elapsed())

            "touch" -> {
                if (args.isEmpty()) throw IllegalArgumentException("usage: touch <file>...")
                for (path in args) {
                    val f = workspace.resolveConfined(session.cwdRelative, path)
                    if (!f.exists()) {
                        workspace.writeTextFile(session.cwdRelative, path, "", append = false)
                    } else {
                        f.setLastModified(System.currentTimeMillis())
                    }
                }
                CommandExecutionResult(exitCode = 0, stdout = "", stderr = "", durationMs = elapsed())
            }

            "cat" -> {
                if (args.isEmpty()) throw IllegalArgumentException("usage: cat <file>...")
                val sb = StringBuilder()
                for (path in args) {
                    val content = workspace.readTextFile(session.cwdRelative, path)
                    sb.append(content)
                    if (!content.endsWith('\n')) sb.append('\n')
                }
                CommandExecutionResult(
                    exitCode = 0,
                    stdout = boundOutput(sb.toString().trimEnd('\n'), limits.maxOutputBytes),
                    stderr = "",
                    durationMs = elapsed(),
                )
            }

            "head" -> runHeadOrTail(args, session.cwdRelative, isHead = true, limits.maxOutputBytes, elapsed())

            "tail" -> runHeadOrTail(args, session.cwdRelative, isHead = false, limits.maxOutputBytes, elapsed())

            "echo" -> CommandExecutionResult(
                exitCode = 0,
                stdout = args.joinToString(" "),
                stderr = "",
                durationMs = elapsed(),
            )

            "cp" -> {
                if (args.size < 2) throw IllegalArgumentException("usage: cp <source> <destination>")
                val copied = workspace.copyPath(session.cwdRelative, args[0], args[1])
                CommandExecutionResult(
                    exitCode = 0,
                    stdout = "Copied to ${workspace.relativePathOf(copied)}",
                    stderr = "",
                    durationMs = elapsed(),
                )
            }

            "mv" -> {
                if (args.size < 2) throw IllegalArgumentException("usage: mv <source> <destination>")
                val moved = workspace.movePath(session.cwdRelative, args[0], args[1])
                CommandExecutionResult(
                    exitCode = 0,
                    stdout = "Moved to ${workspace.relativePathOf(moved)}",
                    stderr = "",
                    durationMs = elapsed(),
                )
            }

            "rm" -> {
                val flags = args.filter { it.startsWith("-") }
                val targets = args.filter { !it.startsWith("-") }
                if (targets.isEmpty()) throw IllegalArgumentException("usage: rm [-r] <file-or-dir>...")
                val recursive = flags.any { it.contains('r') || it.contains('R') }
                for (t in targets) {
                    workspace.deletePath(session.cwdRelative, t, recursive = recursive)
                }
                CommandExecutionResult(exitCode = 0, stdout = "", stderr = "", durationMs = elapsed())
            }

            "grep" -> runGrep(args, session.cwdRelative, limits.maxOutputBytes, cancelFlag, elapsed())

            "wc" -> runWc(args, session.cwdRelative, elapsed())

            "find" -> runFind(args, session.cwdRelative, limits.maxOutputBytes, cancelFlag, elapsed())

            "env" -> CommandExecutionResult(
                exitCode = 0,
                stdout = session.envVars.entries.sortedBy { it.key }.joinToString("\n") { "${it.key}=${it.value}" },
                stderr = "",
                durationMs = elapsed(),
            )

            "export" -> {
                val assignment = args.firstOrNull() ?: throw IllegalArgumentException("usage: export KEY=VALUE")
                val eq = assignment.indexOf('=')
                if (eq <= 0) throw IllegalArgumentException("usage: export KEY=VALUE")
                val key = assignment.substring(0, eq).trim()
                val value = assignment.substring(eq + 1)
                if (!key.matches(Regex("[A-Za-z_][A-Za-z0-9_]*"))) {
                    throw IllegalArgumentException("Invalid variable name: $key")
                }
                val nextEnv = session.envVars.toMutableMap().apply { put(key, value) }
                CommandExecutionResult(
                    exitCode = 0,
                    stdout = "",
                    stderr = "",
                    updatedEnv = nextEnv,
                    durationMs = elapsed(),
                )
            }

            "history" -> {
                val lines = session.commandHistory.mapIndexed { idx, line -> "${idx + 1}  $line" }
                CommandExecutionResult(
                    exitCode = 0,
                    stdout = lines.joinToString("\n"),
                    stderr = "",
                    durationMs = elapsed(),
                )
            }

            "clear" -> CommandExecutionResult(
                exitCode = 0,
                stdout = "",
                stderr = "",
                clearConsole = true,
                durationMs = elapsed(),
            )

            "which" -> {
                val target = args.firstOrNull() ?: throw IllegalArgumentException("usage: which <command>")
                val desc = when {
                    target in BUILTIN_SHELL_COMMANDS -> "$target: Foros Workspace Shell built-in"
                    target == "js" && runtimeManager.isJavaScriptVerified() -> "js: Verified Mozilla Rhino 1.7.15 (sandboxed)"
                    (target == "python" || target == "python3") && runtimeManager.isPythonVerified() -> "$target: Verified Local Python Runtime"
                    else -> null
                }
                if (desc != null) {
                    CommandExecutionResult(exitCode = 0, stdout = desc, stderr = "", durationMs = elapsed())
                } else {
                    CommandExecutionResult(
                        exitCode = 1,
                        stdout = "",
                        stderr = "$target: not installed or unavailable in isolated workspace",
                        durationMs = elapsed(),
                    )
                }
            }

            "runtimes" -> {
                val probes = runtimeManager.latestProbes.ifEmpty { runtimeManager.probeAndVerifyAll() }
                val text = buildString {
                    appendLine("Verified Local Runtimes:")
                    for (p in probes) {
                        appendLine("• ${p.id.label} [${p.status.badge}] — ${p.versionLabel}")
                        appendLine("  ${p.details}")
                    }
                }.trimEnd()
                CommandExecutionResult(exitCode = 0, stdout = text, stderr = "", durationMs = elapsed())
            }

            "help" -> CommandExecutionResult(
                exitCode = 0,
                stdout = HELP_TEXT,
                stderr = "",
                durationMs = elapsed(),
            )

            "js" -> runJavaScript(args, session, limits, cancelFlag, elapsed())

            "python", "python3" -> {
                if (!runtimeManager.isPythonVerified()) {
                    CommandExecutionResult(
                        exitCode = 127,
                        stdout = "",
                        stderr = "Python runtime is NOT installed in this APK. Foros Terminal never fakes Python output; " +
                            "bundle an embedded CPython/Chaquopy runtime or use 'js' (Mozilla Rhino ES6+) for local scripting.",
                        durationMs = elapsed(),
                    )
                } else {
                    CommandExecutionResult(
                        exitCode = 127,
                        stdout = "",
                        stderr = "External Python script invocation requires explicit CPython bridge wiring.",
                        durationMs = elapsed(),
                    )
                }
            }

            "node", "npm", "npx" -> CommandExecutionResult(
                exitCode = 127,
                stdout = "",
                stderr = "Unsupported command '$cmd': full Node.js/npm is not installed on Android. " +
                    "Use 'js <file.js>' or 'js -e \"...\"' to execute sandboxed ES6+ JavaScript via Mozilla Rhino.",
                durationMs = elapsed(),
            )

            else -> CommandExecutionResult(
                exitCode = 127,
                stdout = "",
                stderr = "Unsupported command '$cmd' in Foros Isolated Workspace. Type 'help' for built-in commands or 'runtimes' for verified interpreters.",
                durationMs = elapsed(),
            )
        }
    }

    private fun runLs(args: List<String>, cwdRelative: String, maxBytes: Int, elapsed: Long): CommandExecutionResult {
        val flags = args.filter { it.startsWith("-") }.joinToString("")
        val longFmt = flags.contains('l')
        val showAll = flags.contains('a')
        val target = args.firstOrNull { !it.startsWith("-") } ?: "."

        val items = workspace.listDirectory(cwdRelative, target)
            .filter { showAll || !it.name.startsWith(".") }

        if (items.isEmpty()) {
            return CommandExecutionResult(exitCode = 0, stdout = "", stderr = "", durationMs = elapsed)
        }

        val out = if (!longFmt) {
            items.joinToString("  ") { if (it.isDirectory) "${it.name}/" else it.name }
        } else {
            items.joinToString("\n") { item ->
                val mode = if (item.isDirectory) "drwxr-xr-x" else "-rw-r--r--"
                val sizeStr = item.sizeBytes.toString().padStart(8)
                val ts = dateFormatter.format(Date(item.lastModifiedMillis))
                val suffix = if (item.isDirectory) "/" else if (item.isImportedScript) " [imported]" else ""
                "$mode $sizeStr $ts ${item.name}$suffix"
            }
        }
        return CommandExecutionResult(exitCode = 0, stdout = boundOutput(out, maxBytes), stderr = "", durationMs = elapsed)
    }

    private fun runMkdir(args: List<String>, cwdRelative: String, elapsed: Long): CommandExecutionResult {
        val createParents = args.any { it == "-p" }
        val dirs = args.filter { !it.startsWith("-") }
        if (dirs.isEmpty()) throw IllegalArgumentException("usage: mkdir [-p] <directory>...")
        for (d in dirs) {
            workspace.makeDirectory(cwdRelative, d, createParents)
        }
        return CommandExecutionResult(exitCode = 0, stdout = "", stderr = "", durationMs = elapsed)
    }

    private fun runHeadOrTail(
        args: List<String>,
        cwdRelative: String,
        isHead: Boolean,
        maxBytes: Int,
        elapsed: Long,
    ): CommandExecutionResult {
        var lineCount = 10
        var fileArg: String? = null
        var i = 0
        while (i < args.size) {
            when {
                args[i] == "-n" && i + 1 < args.size -> {
                    lineCount = args[i + 1].toIntOrNull()?.coerceIn(1, 500)
                        ?: throw IllegalArgumentException("Invalid line count: ${args[i + 1]}")
                    i += 2
                }
                args[i].startsWith("-n") && args[i].length > 2 -> {
                    lineCount = args[i].drop(2).toIntOrNull()?.coerceIn(1, 500)
                        ?: throw IllegalArgumentException("Invalid line count: ${args[i]}")
                    i += 1
                }
                else -> {
                    fileArg = args[i]
                    i += 1
                }
            }
        }
        val target = fileArg ?: throw IllegalArgumentException("usage: ${if (isHead) "head" else "tail"} [-n N] <file>")
        val lines = workspace.readTextFile(cwdRelative, target).lines()
        val sliced = if (isHead) lines.take(lineCount) else lines.takeLast(lineCount)
        return CommandExecutionResult(
            exitCode = 0,
            stdout = boundOutput(sliced.joinToString("\n"), maxBytes),
            stderr = "",
            durationMs = elapsed,
        )
    }

    private fun runGrep(
        args: List<String>,
        cwdRelative: String,
        maxBytes: Int,
        cancelFlag: AtomicBoolean,
        elapsed: Long,
    ): CommandExecutionResult {
        var ignoreCase = false
        var lineNumbers = false
        val positional = mutableListOf<String>()
        for (a in args) {
            if (a.startsWith("-") && a.length > 1) {
                if (a.contains('i')) ignoreCase = true
                if (a.contains('n')) lineNumbers = true
            } else {
                positional += a
            }
        }
        if (positional.size < 2) throw IllegalArgumentException("usage: grep [-i] [-n] <pattern> <file>...")
        val pattern = positional[0]
        val files = positional.drop(1)
        val out = mutableListOf<String>()

        for (filePath in files) {
            if (cancelFlag.get()) break
            val lines = workspace.readTextFile(cwdRelative, filePath).lines()
            lines.forEachIndexed { idx, line ->
                if (line.contains(pattern, ignoreCase = ignoreCase)) {
                    val prefix = buildString {
                        if (files.size > 1) append("$filePath:")
                        if (lineNumbers) append("${idx + 1}:")
                    }
                    out += "$prefix$line"
                }
            }
        }
        return CommandExecutionResult(
            exitCode = if (out.isEmpty()) 1 else 0,
            stdout = boundOutput(out.joinToString("\n"), maxBytes),
            stderr = "",
            durationMs = elapsed,
        )
    }

    private fun runWc(args: List<String>, cwdRelative: String, elapsed: Long): CommandExecutionResult {
        val flags = args.filter { it.startsWith("-") }.joinToString("")
        val files = args.filter { !it.startsWith("-") }
        if (files.isEmpty()) throw IllegalArgumentException("usage: wc [-l|-w|-c] <file>...")
        val onlyLines = flags.contains('l') && !flags.contains('w') && !flags.contains('c')
        val onlyWords = flags.contains('w') && !flags.contains('l') && !flags.contains('c')
        val onlyBytes = flags.contains('c') && !flags.contains('l') && !flags.contains('w')

        val outLines = files.map { f ->
            val text = workspace.readTextFile(cwdRelative, f)
            val lines = if (text.isEmpty()) 0 else text.count { it == '\n' } + if (text.endsWith('\n')) 0 else 1
            val words = text.trim().split(Regex("\\s+")).count { it.isNotEmpty() }
            val bytes = text.toByteArray(Charsets.UTF_8).size
            when {
                onlyLines -> "$lines $f"
                onlyWords -> "$words $f"
                onlyBytes -> "$bytes $f"
                else -> "$lines $words $bytes $f"
            }
        }
        return CommandExecutionResult(exitCode = 0, stdout = outLines.joinToString("\n"), stderr = "", durationMs = elapsed)
    }

    private fun runFind(
        args: List<String>,
        cwdRelative: String,
        maxBytes: Int,
        cancelFlag: AtomicBoolean,
        elapsed: Long,
    ): CommandExecutionResult {
        var rootArg = "."
        var nameGlob: String? = null
        var i = 0
        while (i < args.size) {
            if (args[i] == "-name" && i + 1 < args.size) {
                nameGlob = args[i + 1]
                i += 2
            } else if (!args[i].startsWith("-")) {
                rootArg = args[i]
                i += 1
            } else {
                i += 1
            }
        }
        val startDir = workspace.resolveConfined(cwdRelative, rootArg)
        if (!startDir.exists()) throw IllegalArgumentException("No such path: $rootArg")
        val regex = nameGlob?.let { globToRegex(it) }
        val matches = mutableListOf<String>()
        startDir.walkTopDown().forEach { f ->
            if (cancelFlag.get()) return@forEach
            val nameOk = regex == null || regex.matches(f.name)
            if (nameOk) {
                matches += workspace.relativePathOf(f)
            }
        }
        return CommandExecutionResult(
            exitCode = 0,
            stdout = boundOutput(matches.joinToString("\n"), maxBytes),
            stderr = "",
            durationMs = elapsed,
        )
    }

    private suspend fun runJavaScript(
        args: List<String>,
        session: TerminalSessionState,
        limits: TerminalExecutionLimits,
        cancelFlag: AtomicBoolean,
        elapsed: Long,
    ): CommandExecutionResult {
        val hw = capabilityManager.inspectHardware()
        if (hw.availableRamMb < limits.minFreeRamMb) {
            return CommandExecutionResult(
                exitCode = 137,
                stdout = "",
                stderr = "Aborted: free device RAM (${hw.availableRamMb} MB) is below safety floor (${limits.minFreeRamMb} MB).",
                durationMs = elapsed,
            )
        }

        if (args.isEmpty()) {
            return CommandExecutionResult(
                exitCode = 2,
                stdout = "",
                stderr = "usage: js -e \"<expression>\"  OR  js <workspace-script.js>",
                durationMs = elapsed,
            )
        }

        val probes = runtimeManager.latestProbes.ifEmpty { runtimeManager.probeAndVerifyAll() }
        val jsReady = probes.any {
            it.id == LocalRuntimeId.JAVASCRIPT_RHINO && it.status == LocalRuntimeStatus.READY_VERIFIED
        }
        if (!jsReady) {
            return CommandExecutionResult(
                exitCode = 127,
                stdout = "",
                stderr = "JavaScript runtime failed verification. Run 'runtimes' to inspect diagnostic status.",
                durationMs = elapsed,
            )
        }

        val (sourceCode, sourceName) = if (args[0] == "-e") {
            val inlineCode = args.drop(1).joinToString(" ")
            if (inlineCode.isBlank()) throw IllegalArgumentException("usage: js -e \"<code>\"")
            inlineCode to "<inline>"
        } else {
            val filePath = args[0]
            val code = workspace.readTextFile(session.cwdRelative, filePath)
            code to filePath
        }

        return runtimeManager.rhinoExecutor.execute(
            code = sourceCode,
            sourceName = sourceName,
            cwdRelative = session.cwdRelative,
            envVars = session.envVars,
            limits = limits,
            cancelFlag = cancelFlag,
        )
    }

    private fun globToRegex(glob: String): Regex {
        val sb = StringBuilder("^")
        for (ch in glob) {
            when (ch) {
                '*' -> sb.append(".*")
                '?' -> sb.append('.')
                '.', '(', ')', '+', '|', '^', '$', '[', ']', '{', '}', '\\' -> sb.append("\\").append(ch)
                else -> sb.append(ch)
            }
        }
        sb.append('$')
        return Regex(sb.toString())
    }

    private fun boundOutput(text: String, maxBytes: Int): String {
        if (text.length <= maxBytes) return text
        return text.take(maxBytes) + "\n...[output truncated at ${maxBytes / 1024} KB limit]"
    }

    companion object {
        val BUILTIN_SHELL_COMMANDS = setOf(
            "pwd", "cd", "ls", "mkdir", "touch", "cat", "head", "tail", "echo",
            "cp", "mv", "rm", "grep", "wc", "find", "env", "export",
            "history", "clear", "which", "runtimes", "help",
        )

        private val BLOCKED_PRIVILEGE_COMMANDS = setOf("su", "sudo", "doas", "mount", "umount", "setenforce")
        private val BLOCKED_SHELL_EXEC_COMMANDS = setOf("sh", "bash", "zsh", "dash", "ash", "chmod", "chown")

        private val HELP_TEXT = """
            Foros Creation AI — Local Isolated Terminal
            All files are confined to app-private workspace ('/'). Zero cloud API, zero root.

            Workspace Commands:
              pwd, cd <dir>, ls [-la] [dir], mkdir [-p] <dir>, touch <file>
              cat <file>, head [-n N] <file>, tail [-n N] <file>
              echo <text> [>|>> file], cp <src> <dst>, mv <src> <dst>, rm [-r] <path>
              grep [-i|-n] <pattern> <file>, wc [-l|-w|-c] <file>, find [dir] [-name glob]
              env, export KEY=VALUE, history, clear, which <cmd>, runtimes, help

            Local Script Runtimes:
              js -e "<code>"     Run sandboxed ES6+ JavaScript (Mozilla Rhino)
              js <script.js>     Execute a workspace .js file manually (never auto-run)
              python3            Available only if an embedded CPython runtime is packaged
        """.trimIndent()
    }
}
