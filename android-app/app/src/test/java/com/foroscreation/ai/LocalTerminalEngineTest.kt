package com.foroscreation.ai

import com.foroscreation.ai.hardware.DeviceCapabilityManager
import com.foroscreation.ai.terminal.LocalRuntimeId
import com.foroscreation.ai.terminal.LocalRuntimeManager
import com.foroscreation.ai.terminal.LocalRuntimeStatus
import com.foroscreation.ai.terminal.LocalTerminalEngine
import com.foroscreation.ai.terminal.RhinoSandboxExecutor
import com.foroscreation.ai.terminal.ShellCommandTokenizer
import com.foroscreation.ai.terminal.TerminalExecutionLimits
import com.foroscreation.ai.terminal.TerminalSessionState
import com.foroscreation.ai.terminal.TerminalWorkspaceManager
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import java.util.concurrent.atomic.AtomicBoolean

@RunWith(RobolectricTestRunner::class)
class LocalTerminalEngineTest {

    private lateinit var workspace: TerminalWorkspaceManager
    private lateinit var runtimeManager: LocalRuntimeManager
    private lateinit var engine: LocalTerminalEngine

    @Before
    fun setup() {
        val ctx = RuntimeEnvironment.getApplication()
        workspace = TerminalWorkspaceManager(ctx)
        val rhino = RhinoSandboxExecutor(workspace)
        runtimeManager = LocalRuntimeManager(ctx, workspace, rhino)
        engine = LocalTerminalEngine(workspace, runtimeManager, DeviceCapabilityManager(ctx))
    }

    private fun newSession() = TerminalSessionState(id = "s1", title = "Session 1", cwdRelative = "/")

    @Test
    fun testsEveryBuiltinShellAndWorkspaceFileCommand() = runTest {
        var session = newSession()

        // pwd & ls initial workspace
        val pwd0 = engine.executeCommand("pwd", session)
        assertEquals(0, pwd0.exitCode)
        assertEquals("/", pwd0.stdout)

        val ls0 = engine.executeCommand("ls", session)
        assertEquals(0, ls0.exitCode)
        assertTrue(ls0.stdout.contains("README.txt"))

        // mkdir -p & cd
        val mk = engine.executeCommand("mkdir -p projects/alpha", session)
        assertEquals(0, mk.exitCode)
        val cd = engine.executeCommand("cd projects/alpha", session)
        assertEquals(0, cd.exitCode)
        assertEquals("/projects/alpha", cd.updatedCwd)
        session = session.copy(cwdRelative = cd.updatedCwd!!, envVars = cd.updatedEnv!!)

        // touch, echo >, echo >>, cat, head, tail, grep, wc
        assertEquals(0, engine.executeCommand("touch notes.txt", session).exitCode)
        assertEquals(0, engine.executeCommand("echo \"line one alpha\" > notes.txt", session).exitCode)
        assertEquals(0, engine.executeCommand("echo \"line two beta\" >> notes.txt", session).exitCode)
        assertEquals(0, engine.executeCommand("echo \"line three alpha\" >> notes.txt", session).exitCode)

        val catRes = engine.executeCommand("cat notes.txt", session)
        assertEquals(0, catRes.exitCode)
        assertTrue(catRes.stdout.contains("line two beta"))

        val headRes = engine.executeCommand("head -n 1 notes.txt", session)
        assertEquals("line one alpha", headRes.stdout)

        val tailRes = engine.executeCommand("tail -n 1 notes.txt", session)
        assertEquals("line three alpha", tailRes.stdout)

        val grepRes = engine.executeCommand("grep -i -n ALPHA notes.txt", session)
        assertEquals(0, grepRes.exitCode)
        assertTrue(grepRes.stdout.contains("1:line one alpha"))
        assertTrue(grepRes.stdout.contains("3:line three alpha"))

        val wcRes = engine.executeCommand("wc -l notes.txt", session)
        assertEquals("3 notes.txt", wcRes.stdout)

        // cp, mv, find, ls -la, rm
        assertEquals(0, engine.executeCommand("cp notes.txt copy.txt", session).exitCode)
        assertEquals(0, engine.executeCommand("mv copy.txt moved.txt", session).exitCode)
        val findRes = engine.executeCommand("find /projects -name *.txt", session)
        assertEquals(0, findRes.exitCode)
        assertTrue(findRes.stdout.contains("/projects/alpha/moved.txt"))

        val lsLong = engine.executeCommand("ls -la", session)
        assertTrue(lsLong.stdout.contains("notes.txt") && lsLong.stdout.contains("moved.txt"))

        assertEquals(0, engine.executeCommand("rm moved.txt", session).exitCode)
        assertFalse(workspace.resolveConfined(session.cwdRelative, "moved.txt").exists())

        // env, export, history, which, clear, help
        val exp = engine.executeCommand("export DEMO_VAR=foros42", session)
        session = session.copy(envVars = exp.updatedEnv!!, commandHistory = listOf("pwd", "export DEMO_VAR=foros42"))
        val echoEnv = engine.executeCommand("echo \$DEMO_VAR", session)
        assertEquals("foros42", echoEnv.stdout)

        assertTrue(engine.executeCommand("env", session).stdout.contains("DEMO_VAR=foros42"))
        assertTrue(engine.executeCommand("history", session).stdout.contains("1  pwd"))
        assertEquals(0, engine.executeCommand("which ls", session).exitCode)
        assertTrue(engine.executeCommand("clear", session).clearConsole)
        assertTrue(engine.executeCommand("help", session).stdout.contains("Workspace Commands"))
    }

    @Test
    fun blocksRootAccessExternalAndroidPathsAndPathTraversal() = runTest {
        val session = newSession()

        for (blocked in listOf("su", "sudo ls", "sh script.sh", "bash -c ls", "./downloaded.sh")) {
            val res = engine.executeCommand(blocked, session)
            assertEquals("Expected exit 126 for $blocked", 126, res.exitCode)
            assertTrue(res.stderr.contains("Blocked"))
        }

        for (escapeCmd in listOf(
            "cat /etc/passwd",
            "ls /data/data/com.android.settings",
            "cd ../../..",
            "cat /sdcard/Download/secret.txt",
            "echo x > /data/local/tmp/pwn",
        )) {
            val res = engine.executeCommand(escapeCmd, session)
            assertEquals("Expected security block for $escapeCmd", 126, res.exitCode)
        }
    }

    @Test
    fun executesSandboxedJavaScriptViaVerifiedRhinoAndBlocksReflection() = runTest {
        val probes = runtimeManager.probeAndVerifyAll()
        val jsProbe = probes.first { it.id == LocalRuntimeId.JAVASCRIPT_RHINO }
        assertEquals(LocalRuntimeStatus.READY_VERIFIED, jsProbe.status)

        val session = newSession()
        val evalRes = engine.executeCommand("js -e \"console.log(6 * 7)\"", session)
        assertEquals(0, evalRes.exitCode)
        assertEquals("42", evalRes.stdout)

        // Test workspace-confined fs bridge inside Rhino
        val fsRes = engine.executeCommand(
            "js -e \"fs.writeFileSync('out.txt', 'hello-js'); console.log(fs.readFileSync('out.txt'));\"",
            session,
        )
        assertEquals(0, fsRes.exitCode)
        assertEquals("hello-js", fsRes.stdout)

        // Test Java reflection blocking via ClassShutter
        val reflectionAttempt = engine.executeCommand(
            "js -e \"java.lang.System.getenv();\"",
            session,
        )
        assertTrue(reflectionAttempt.exitCode != 0)
    }

    @Test
    fun enforcesTimeoutAndCancellationOnInfiniteJavaScriptLoop() = runTest {
        runtimeManager.probeAndVerifyAll()
        val session = newSession()

        val timeoutRes = engine.executeCommand(
            rawCommand = "js -e \"while(true){}\"",
            session = session,
            limits = TerminalExecutionLimits(timeoutMillis = 1_200L),
            cancelFlag = AtomicBoolean(false),
        )
        assertEquals(124, timeoutRes.exitCode)
        assertTrue(timeoutRes.stderr.contains("timed out", ignoreCase = true))

        val preCancelled = AtomicBoolean(true)
        val cancelRes = engine.executeCommand(
            rawCommand = "js -e \"for(let i=0;i<100000;i++){}\"",
            session = session,
            limits = TerminalExecutionLimits(timeoutMillis = 5_000L),
            cancelFlag = preCancelled,
        )
        assertEquals(124, cancelRes.exitCode)
    }

    @Test
    fun honestlyReportsUninstalledRuntimesAndUnsupportedCommands() = runTest {
        val probes = runtimeManager.probeAndVerifyAll()
        val pyProbe = probes.first { it.id == LocalRuntimeId.PYTHON_LOCAL }
        val bashProbe = probes.first { it.id == LocalRuntimeId.BASH_SYSTEM }
        val nodeProbe = probes.first { it.id == LocalRuntimeId.NODE_JS }

        assertEquals(LocalRuntimeStatus.NOT_INSTALLED, pyProbe.status)
        assertEquals(LocalRuntimeStatus.NOT_INSTALLED, bashProbe.status)
        assertEquals(LocalRuntimeStatus.NOT_INSTALLED, nodeProbe.status)

        val session = newSession()
        val pyRes = engine.executeCommand("python3 -c \"print(2+2)\"", session)
        assertEquals(127, pyRes.exitCode)
        assertTrue(pyRes.stderr.contains("NOT installed", ignoreCase = true))

        val unknownRes = engine.executeCommand("apt-get update", session)
        assertEquals(127, unknownRes.exitCode)
        assertTrue(unknownRes.stderr.contains("Unsupported command"))

        val rtRes = engine.executeCommand("runtimes", session)
        assertEquals(0, rtRes.exitCode)
        assertTrue(rtRes.stdout.contains("Mozilla Rhino"))
    }

    @Test
    fun tokenizerRejectsPipesAndUnterminatedQuotes() {
        var pipeRejected = false
        try {
            ShellCommandTokenizer.parse("ls | grep txt", emptyMap())
        } catch (_: IllegalArgumentException) {
            pipeRejected = true
        }
        assertTrue(pipeRejected)

        var quoteRejected = false
        try {
            ShellCommandTokenizer.parse("echo \"unclosed", emptyMap())
        } catch (_: IllegalArgumentException) {
            quoteRejected = true
        }
        assertTrue(quoteRejected)
    }
}
