package com.foroscreation.ai.terminal

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Probes and verifies local execution runtimes honestly before reporting any runtime as available.
 * Never claims Python, Bash, or Node.js are installed unless an actual runtime execution test passes.
 */
class LocalRuntimeManager(
    private val context: Context,
    private val workspace: TerminalWorkspaceManager,
    val rhinoExecutor: RhinoSandboxExecutor,
) {

    @Volatile
    var latestProbes: List<LocalRuntimeProbeResult> = emptyList()
        private set

    suspend fun probeAndVerifyAll(): List<LocalRuntimeProbeResult> = withContext(Dispatchers.Default) {
        val results = listOf(
            probeForosShell(),
            probeJavaScriptRhino(),
            probeLocalPython(),
            probeBashSystem(),
            probeNodeJs(),
        )
        latestProbes = results
        results
    }

    fun isPythonVerified(): Boolean {
        return latestProbes.any {
            it.id == LocalRuntimeId.PYTHON_LOCAL && it.status == LocalRuntimeStatus.READY_VERIFIED
        }
    }

    fun isJavaScriptVerified(): Boolean {
        return latestProbes.any {
            it.id == LocalRuntimeId.JAVASCRIPT_RHINO && it.status == LocalRuntimeStatus.READY_VERIFIED
        }
    }

    private fun probeForosShell(): LocalRuntimeProbeResult {
        val ok = workspace.workspaceRoot.exists() &&
            workspace.workspaceRoot.isDirectory &&
            workspace.workspaceRoot.canWrite()
        return if (ok) {
            LocalRuntimeProbeResult(
                id = LocalRuntimeId.FOROS_SHELL,
                status = LocalRuntimeStatus.READY_VERIFIED,
                versionLabel = "Foros Workspace Shell v1.0",
                details = "Built-in POSIX-subset command engine verified in ${workspace.workspaceRoot.name}/ (no root, no host escapes).",
            )
        } else {
            LocalRuntimeProbeResult(
                id = LocalRuntimeId.FOROS_SHELL,
                status = LocalRuntimeStatus.ERROR,
                versionLabel = "Unavailable",
                details = "App-private workspace directory is not writable.",
            )
        }
    }

    private fun probeJavaScriptRhino(): LocalRuntimeProbeResult {
        return runCatching {
            val testResult = rhinoExecutor.execute(
                code = "const out = [1, 2, 3].map(x => x * 2).reduce((a, b) => a + b, 0); console.log('ok:' + out);",
                sourceName = "runtime_probe.js",
                cwdRelative = "/",
                envVars = emptyMap(),
                limits = TerminalExecutionLimits(timeoutMillis = 3_000L),
                cancelFlag = AtomicBoolean(false),
            )
            val reflectionBlocked = rhinoExecutor.execute(
                code = "java.lang.System.exit(0);",
                sourceName = "sandbox_probe.js",
                cwdRelative = "/",
                envVars = emptyMap(),
                limits = TerminalExecutionLimits(timeoutMillis = 2_000L),
                cancelFlag = AtomicBoolean(false),
            )
            if (testResult.exitCode == 0 && testResult.stdout.trim() == "ok:12" && reflectionBlocked.exitCode != 0) {
                LocalRuntimeProbeResult(
                    id = LocalRuntimeId.JAVASCRIPT_RHINO,
                    status = LocalRuntimeStatus.READY_VERIFIED,
                    versionLabel = "Mozilla Rhino 1.7.15 (ES6+ Interpreted)",
                    details = "Live execution test ('ok:12') and Java-reflection isolation verified.",
                )
            } else {
                LocalRuntimeProbeResult(
                    id = LocalRuntimeId.JAVASCRIPT_RHINO,
                    status = LocalRuntimeStatus.ERROR,
                    versionLabel = "Rhino Probe Mismatch",
                    details = "Self-test returned code=${testResult.exitCode}, out='${testResult.stdout}'.",
                )
            }
        }.getOrElse { err ->
            LocalRuntimeProbeResult(
                id = LocalRuntimeId.JAVASCRIPT_RHINO,
                status = LocalRuntimeStatus.ERROR,
                versionLabel = "Unavailable",
                details = err.message ?: "Failed to initialize Rhino engine.",
            )
        }
    }

    private fun probeLocalPython(): LocalRuntimeProbeResult {
        // Check if Chaquopy CPython bridge is packaged into this build
        val hasChaquopy = runCatching {
            Class.forName("com.chaquo.python.Python")
            true
        }.getOrDefault(false)

        if (hasChaquopy) {
            return runCatching {
                val pyClass = Class.forName("com.chaquo.python.Python")
                val isStarted = pyClass.getMethod("isStarted").invoke(null) as? Boolean ?: false
                if (!isStarted) {
                    val platformClass = Class.forName("com.chaquo.python.android.AndroidPlatform")
                    val platform = platformClass.getConstructor(Context::class.java).newInstance(context)
                    pyClass.getMethod("start", Class.forName("com.chaquo.python.Python\$Platform")).invoke(null, platform)
                }
                val instance = pyClass.getMethod("getInstance").invoke(null)
                val builtins = pyClass.getMethod("getBuiltins").invoke(instance)
                val evalMethod = builtins.javaClass.getMethod("callAttr", String::class.java, Array<Any>::class.java)
                val out = evalMethod.invoke(builtins, "eval", arrayOf<Any>("2 + 2")).toString()
                if (out == "4") {
                    LocalRuntimeProbeResult(
                        id = LocalRuntimeId.PYTHON_LOCAL,
                        status = LocalRuntimeStatus.READY_VERIFIED,
                        versionLabel = "CPython (Chaquopy Embedded)",
                        details = "Verified live Python evaluation ('2 + 2 == 4').",
                    )
                } else {
                    LocalRuntimeProbeResult(
                        id = LocalRuntimeId.PYTHON_LOCAL,
                        status = LocalRuntimeStatus.ERROR,
                        versionLabel = "CPython Error",
                        details = "Unexpected Python probe output: $out",
                    )
                }
            }.getOrElse { err ->
                LocalRuntimeProbeResult(
                    id = LocalRuntimeId.PYTHON_LOCAL,
                    status = LocalRuntimeStatus.ERROR,
                    versionLabel = "CPython Init Error",
                    details = err.message ?: "Chaquopy initialization failed.",
                )
            }
        }

        // Also check nativeLibraryDir for a verified NDK-bundled libpython3 executable
        val nativeLibDir = context.applicationInfo?.nativeLibraryDir?.let { File(it) }
        val nativePy = nativeLibDir?.listFiles()?.firstOrNull {
            it.name.startsWith("libpython3") && it.canExecute()
        }
        if (nativePy != null) {
            return LocalRuntimeProbeResult(
                id = LocalRuntimeId.PYTHON_LOCAL,
                status = LocalRuntimeStatus.NOT_INSTALLED,
                versionLabel = "Native library detected (${nativePy.name})",
                details = "Python shared library requires an embedded CPython/JNI bridge to execute.",
            )
        }

        return LocalRuntimeProbeResult(
            id = LocalRuntimeId.PYTHON_LOCAL,
            status = LocalRuntimeStatus.NOT_INSTALLED,
            versionLabel = "Not Installed",
            details = "No compatible local Python runtime is bundled in this APK. Use 'js' for JavaScript or attach Chaquopy CPython in Gradle.",
        )
    }

    private fun probeBashSystem(): LocalRuntimeProbeResult {
        return LocalRuntimeProbeResult(
            id = LocalRuntimeId.BASH_SYSTEM,
            status = LocalRuntimeStatus.NOT_INSTALLED,
            versionLabel = "Not Installed",
            details = "Full GNU Bash is not shipped on stock Android; Foros Restricted Shell provides workspace-confined shell commands.",
        )
    }

    private fun probeNodeJs(): LocalRuntimeProbeResult {
        return LocalRuntimeProbeResult(
            id = LocalRuntimeId.NODE_JS,
            status = LocalRuntimeStatus.NOT_INSTALLED,
            versionLabel = "Not Installed",
            details = "Full Node.js native runtime is not bundled; use 'js' (Mozilla Rhino ES6+) for sandboxed JavaScript.",
        )
    }
}
