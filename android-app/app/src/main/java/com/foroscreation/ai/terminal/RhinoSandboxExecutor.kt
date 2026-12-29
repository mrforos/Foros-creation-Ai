package com.foroscreation.ai.terminal

import org.mozilla.javascript.BaseFunction
import org.mozilla.javascript.ClassShutter
import org.mozilla.javascript.Context
import org.mozilla.javascript.ContextFactory
import org.mozilla.javascript.NativeArray
import org.mozilla.javascript.NativeObject
import org.mozilla.javascript.Scriptable
import org.mozilla.javascript.ScriptableObject
import org.mozilla.javascript.Undefined
import java.util.concurrent.atomic.AtomicBoolean

class ScriptHaltedError(message: String) : Error(message)

/**
 * Sandboxed ES6+ JavaScript executor built on Mozilla Rhino 1.7.15 in interpreted mode
 * (`optimizationLevel = -1`, required on Android ART). Blocks all Java/Android class reflection,
 * enforces strict wall-clock timeouts and cancellation via `observeInstructionCount`, bounds
 * stdout/stderr buffers, and exposes a workspace-confined `fs` helper.
 */
class RhinoSandboxExecutor(
    private val workspace: TerminalWorkspaceManager,
) {

    fun execute(
        code: String,
        sourceName: String,
        cwdRelative: String,
        envVars: Map<String, String>,
        limits: TerminalExecutionLimits,
        cancelFlag: AtomicBoolean,
    ): CommandExecutionResult {
        val started = System.currentTimeMillis()
        val stdout = StringBuilder()
        val stderr = StringBuilder()
        val deadline = started + limits.timeoutMillis.coerceIn(1_000L, 60_000L)

        val factory = object : ContextFactory() {
            override fun makeContext(): Context {
                val cx = super.makeContext()
                cx.optimizationLevel = -1
                cx.languageVersion = Context.VERSION_ES6
                cx.instructionObserverThreshold = 10_000
                return cx
            }

            override fun observeInstructionCount(cx: Context?, instructionCount: Int) {
                if (cancelFlag.get()) {
                    throw ScriptHaltedError("Process cancelled by user.")
                }
                if (System.currentTimeMillis() > deadline) {
                    throw ScriptHaltedError(
                        "Execution timed out after ${limits.timeoutMillis / 1000}s limit.",
                    )
                }
            }
        }

        val cx = factory.enterContext()
        return try {
            cx.setClassShutter(ClassShutter { false })
            val scope: ScriptableObject = cx.initSafeStandardObjects()

            installConsole(scope, stdout, stderr, limits.maxOutputBytes)
            installSandboxedFs(scope, cwdRelative)
            installProcessInfo(scope, cwdRelative, envVars)

            val rawResult = cx.evaluateString(scope, code, sourceName, 1, null)
            if (rawResult != null && rawResult !== Undefined.instance && stdout.isEmpty()) {
                appendBounded(stdout, Context.toString(rawResult) + "\n", limits.maxOutputBytes)
            }
            CommandExecutionResult(
                exitCode = 0,
                stdout = stdout.toString().trimEnd(),
                stderr = stderr.toString().trimEnd(),
                durationMs = System.currentTimeMillis() - started,
            )
        } catch (halted: ScriptHaltedError) {
            appendBounded(stderr, (halted.message ?: "Execution halted.") + "\n", limits.maxOutputBytes)
            CommandExecutionResult(
                exitCode = 124,
                stdout = stdout.toString().trimEnd(),
                stderr = stderr.toString().trimEnd(),
                durationMs = System.currentTimeMillis() - started,
            )
        } catch (t: Throwable) {
            appendBounded(stderr, (t.message ?: t.javaClass.simpleName) + "\n", limits.maxOutputBytes)
            CommandExecutionResult(
                exitCode = 1,
                stdout = stdout.toString().trimEnd(),
                stderr = stderr.toString().trimEnd(),
                durationMs = System.currentTimeMillis() - started,
            )
        } finally {
            Context.exit()
        }
    }

    private fun installConsole(
        scope: ScriptableObject,
        stdout: StringBuilder,
        stderr: StringBuilder,
        maxBytes: Int,
    ) {
        val consoleObj = NativeObject()
        fun makeLogger(target: StringBuilder, prefix: String = "") = object : BaseFunction() {
            override fun call(
                cx: Context?,
                scope: Scriptable?,
                thisObj: Scriptable?,
                args: Array<out Any?>?,
            ): Any {
                val line = (args ?: emptyArray()).joinToString(" ") { arg ->
                    when (arg) {
                        null -> "null"
                        Undefined.instance -> "undefined"
                        else -> Context.toString(arg)
                    }
                }
                appendBounded(target, "$prefix$line\n", maxBytes)
                return Undefined.instance
            }
        }
        ScriptableObject.putProperty(consoleObj, "log", makeLogger(stdout))
        ScriptableObject.putProperty(consoleObj, "info", makeLogger(stdout))
        ScriptableObject.putProperty(consoleObj, "warn", makeLogger(stderr, "[warn] "))
        ScriptableObject.putProperty(consoleObj, "error", makeLogger(stderr))
        ScriptableObject.putProperty(scope, "console", consoleObj)
    }

    private fun installSandboxedFs(scope: ScriptableObject, cwdRelative: String) {
        val fsObj = NativeObject()

        ScriptableObject.putProperty(
            fsObj,
            "readFileSync",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    val path = args?.firstOrNull()?.let { Context.toString(it) }
                        ?: throw Context.reportRuntimeError("fs.readFileSync requires a workspace path")
                    return workspace.readTextFile(cwdRelative, path)
                }
            },
        )

        ScriptableObject.putProperty(
            fsObj,
            "writeFileSync",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    val path = args?.getOrNull(0)?.let { Context.toString(it) }
                        ?: throw Context.reportRuntimeError("fs.writeFileSync requires path and data")
                    val data = args.getOrNull(1)?.let { Context.toString(it) } ?: ""
                    workspace.writeTextFile(cwdRelative, path, data, append = false)
                    return Undefined.instance
                }
            },
        )

        ScriptableObject.putProperty(
            fsObj,
            "appendFileSync",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    val path = args?.getOrNull(0)?.let { Context.toString(it) }
                        ?: throw Context.reportRuntimeError("fs.appendFileSync requires path and data")
                    val data = args.getOrNull(1)?.let { Context.toString(it) } ?: ""
                    workspace.writeTextFile(cwdRelative, path, data, append = true)
                    return Undefined.instance
                }
            },
        )

        ScriptableObject.putProperty(
            fsObj,
            "existsSync",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    val path = args?.firstOrNull()?.let { Context.toString(it) } ?: return false
                    return runCatching { workspace.resolveConfined(cwdRelative, path).exists() }.getOrDefault(false)
                }
            },
        )

        ScriptableObject.putProperty(
            fsObj,
            "readdirSync",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    val path = args?.firstOrNull()?.let { Context.toString(it) } ?: "."
                    val items = workspace.listDirectory(cwdRelative, path).map { it.name as Any }.toTypedArray()
                    return NativeArray(items)
                }
            },
        )

        ScriptableObject.putProperty(
            fsObj,
            "mkdirSync",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    val path = args?.firstOrNull()?.let { Context.toString(it) }
                        ?: throw Context.reportRuntimeError("fs.mkdirSync requires a path")
                    workspace.makeDirectory(cwdRelative, path, createParents = true)
                    return Undefined.instance
                }
            },
        )

        ScriptableObject.putProperty(scope, "fs", fsObj)
    }

    private fun installProcessInfo(
        scope: ScriptableObject,
        cwdRelative: String,
        envVars: Map<String, String>,
    ) {
        val processObj = NativeObject()
        val envObj = NativeObject()
        for ((k, v) in envVars) {
            ScriptableObject.putProperty(envObj, k, v)
        }
        ScriptableObject.putProperty(processObj, "env", envObj)
        ScriptableObject.putProperty(
            processObj,
            "cwd",
            object : BaseFunction() {
                override fun call(cx: Context?, s: Scriptable?, t: Scriptable?, args: Array<out Any?>?): Any {
                    return cwdRelative
                }
            },
        )
        ScriptableObject.putProperty(scope, "process", processObj)
    }

    private fun appendBounded(sb: StringBuilder, text: String, maxBytes: Int) {
        if (sb.length >= maxBytes) return
        val remaining = maxBytes - sb.length
        if (text.length <= remaining) {
            sb.append(text)
        } else {
            sb.append(text.take(remaining)).append("\n...[output truncated at ${maxBytes / 1024} KB limit]")
        }
    }
}
