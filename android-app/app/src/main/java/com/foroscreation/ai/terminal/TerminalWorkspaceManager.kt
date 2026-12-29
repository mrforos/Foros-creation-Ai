package com.foroscreation.ai.terminal

import android.content.Context
import java.io.File
import java.nio.file.Files

class WorkspaceSecurityException(message: String) : SecurityException(message)

/**
 * Enforces strict isolation of all terminal reads, writes, and file browser operations inside
 * `context.filesDir/terminal_workspace`. Blocks path traversal, symlink escapes, root/system paths,
 * and other applications' private directories. Imported external scripts are never auto-executed.
 */
class TerminalWorkspaceManager(context: Context) {

    val workspaceRoot: File = File(context.filesDir, WORKSPACE_DIR_NAME).apply { mkdirs() }.canonicalFile

    private val importedMarkerDir: File = File(context.filesDir, ".terminal_meta").apply { mkdirs() }.canonicalFile

    init {
        seedInitialReadmeIfEmpty()
    }

    private fun seedInitialReadmeIfEmpty() {
        val current = workspaceRoot.listFiles()
        if (current == null || current.isEmpty()) {
            File(workspaceRoot, "README.txt").writeText(
                "Foros Creation AI — Isolated Local Terminal Workspace\n" +
                    "All files here stay private inside this app's sandbox.\n" +
                    "Try: ls -la, pwd, mkdir demo, js -e \"console.log(21 * 2)\", runtimes, help\n",
            )
            File(workspaceRoot, "sample.js").writeText(
                "// Sample local JavaScript (run manually with: js sample.js)\n" +
                    "const nums = [2, 4, 6, 8];\n" +
                    "const total = nums.reduce((a, b) => a + b, 0);\n" +
                    "console.log('Sum from Rhino sandbox:', total);\n",
            )
        }
    }

    fun relativePathOf(file: File): String {
        val canon = file.canonicalFile
        val rootPath = workspaceRoot.canonicalPath
        if (canon.path == rootPath) return "/"
        val prefix = "$rootPath${File.separator}"
        if (!canon.path.startsWith(prefix)) {
            throw WorkspaceSecurityException("Path escapes isolated workspace: ${file.name}")
        }
        val rel = canon.path.removePrefix(prefix).replace(File.separatorChar, '/')
        return "/$rel"
    }

    fun resolveConfined(cwdRelative: String, rawTarget: String): File {
        val trimmed = rawTarget.trim()
        if (trimmed.contains('\u0000')) {
            throw WorkspaceSecurityException("Invalid NUL byte in path.")
        }
        if (trimmed.startsWith("content://", ignoreCase = true) || trimmed.startsWith("file://", ignoreCase = true)) {
            throw WorkspaceSecurityException("External URIs are not directly accessible; import files explicitly into workspace.")
        }

        val normalizedInput = trimmed.replace('\\', '/')
        if (isBlockedSystemOrExternalPath(normalizedInput)) {
            throw WorkspaceSecurityException(
                "Access denied: '$rawTarget' targets restricted Android/system or other-app storage outside the app workspace.",
            )
        }

        val baseDir = if (normalizedInput == "~" || normalizedInput.startsWith("~/")) {
            workspaceRoot
        } else if (normalizedInput.startsWith("/")) {
            workspaceRoot
        } else {
            resolveDirectoryUnchecked(cwdRelative)
        }

        val relativePart = when {
            normalizedInput == "~" || normalizedInput == "/" || normalizedInput == "." || normalizedInput.isEmpty() -> ""
            normalizedInput.startsWith("~/") -> normalizedInput.removePrefix("~/")
            normalizedInput.startsWith("/") -> normalizedInput.removePrefix("/")
            else -> normalizedInput
        }

        val candidate = if (relativePart.isEmpty()) baseDir else File(baseDir, relativePart)
        assertNoSymlinkEscape(candidate)

        val canonical = candidate.canonicalFile
        val rootPath = workspaceRoot.canonicalPath
        if (canonical.path != rootPath && !canonical.path.startsWith("$rootPath${File.separator}")) {
            throw WorkspaceSecurityException(
                "Access denied: path '$rawTarget' escapes the isolated terminal workspace.",
            )
        }
        return canonical
    }

    fun resolveDirectory(cwdRelative: String, rawTarget: String = "."): File {
        val target = resolveConfined(cwdRelative, rawTarget)
        if (!target.exists() || !target.isDirectory) {
            throw IllegalArgumentException("Not a directory: ${relativePathOf(target)}")
        }
        return target
    }

    fun listDirectory(cwdRelative: String, rawTarget: String = "."): List<WorkspaceFileItem> {
        val dir = resolveDirectory(cwdRelative, rawTarget)
        val children = dir.listFiles().orEmpty()
        return children
            .sortedWith(compareByDescending<File> { it.isDirectory }.thenBy { it.name.lowercase() })
            .map { file ->
                val rel = relativePathOf(file)
                WorkspaceFileItem(
                    name = file.name,
                    relativePath = rel,
                    isDirectory = file.isDirectory,
                    sizeBytes = if (file.isDirectory) 0L else file.length(),
                    lastModifiedMillis = file.lastModified(),
                    isImportedScript = isMarkedImported(rel),
                )
            }
    }

    fun readTextFile(cwdRelative: String, rawTarget: String, maxBytes: Long = MAX_FILE_BYTES): String {
        val file = resolveConfined(cwdRelative, rawTarget)
        if (!file.exists()) throw IllegalArgumentException("No such file: $rawTarget")
        if (file.isDirectory) throw IllegalArgumentException("Is a directory: $rawTarget")
        if (file.length() > maxBytes) {
            throw IllegalArgumentException("File exceeds ${maxBytes / 1024} KB safety limit.")
        }
        return file.readText(Charsets.UTF_8)
    }

    fun writeTextFile(
        cwdRelative: String,
        rawTarget: String,
        content: String,
        append: Boolean = false,
        markImported: Boolean = false,
    ): WorkspaceFileItem {
        val bytes = content.toByteArray(Charsets.UTF_8)
        if (bytes.size > MAX_FILE_BYTES) {
            throw IllegalArgumentException("Content exceeds ${MAX_FILE_BYTES / 1024} KB file size limit.")
        }
        val target = resolveConfined(cwdRelative, rawTarget)
        if (target.isDirectory) throw IllegalArgumentException("Target is a directory: $rawTarget")

        val deltaBytes = if (append) {
            bytes.size.toLong()
        } else {
            (bytes.size.toLong() - if (target.exists()) target.length() else 0L).coerceAtLeast(0L)
        }
        ensureQuotaAvailable(deltaBytes)

        target.parentFile?.mkdirs()
        if (append && target.exists()) {
            target.appendText(content, Charsets.UTF_8)
        } else {
            target.writeText(content, Charsets.UTF_8)
        }
        val rel = relativePathOf(target)
        if (markImported) {
            markAsImported(rel)
        }
        return WorkspaceFileItem(
            name = target.name,
            relativePath = rel,
            isDirectory = false,
            sizeBytes = target.length(),
            lastModifiedMillis = target.lastModified(),
            isImportedScript = isMarkedImported(rel),
        )
    }

    fun makeDirectory(cwdRelative: String, rawTarget: String, createParents: Boolean): File {
        val target = resolveConfined(cwdRelative, rawTarget)
        if (target.exists()) {
            if (target.isDirectory && createParents) return target
            throw IllegalArgumentException("File or directory already exists: $rawTarget")
        }
        val ok = if (createParents) target.mkdirs() else target.mkdir()
        if (!ok) {
            throw IllegalStateException("Unable to create directory '$rawTarget' (check parent path).")
        }
        return target
    }

    fun copyPath(cwdRelative: String, srcRaw: String, dstRaw: String): File {
        val src = resolveConfined(cwdRelative, srcRaw)
        if (!src.exists()) throw IllegalArgumentException("Source not found: $srcRaw")
        val rawDst = resolveConfined(cwdRelative, dstRaw)
        val finalDst = if (rawDst.exists() && rawDst.isDirectory) File(rawDst, src.name).canonicalFile else rawDst
        val srcSize = computeSizeBytes(src)
        ensureQuotaAvailable(srcSize)
        if (src.isDirectory) {
            src.copyRecursively(finalDst, overwrite = true)
        } else {
            finalDst.parentFile?.mkdirs()
            src.copyTo(finalDst, overwrite = true)
        }
        return finalDst
    }

    fun movePath(cwdRelative: String, srcRaw: String, dstRaw: String): File {
        val src = resolveConfined(cwdRelative, srcRaw)
        if (src.canonicalPath == workspaceRoot.canonicalPath) {
            throw WorkspaceSecurityException("Cannot move workspace root.")
        }
        if (!src.exists()) throw IllegalArgumentException("Source not found: $srcRaw")
        val rawDst = resolveConfined(cwdRelative, dstRaw)
        val finalDst = if (rawDst.exists() && rawDst.isDirectory) File(rawDst, src.name).canonicalFile else rawDst
        finalDst.parentFile?.mkdirs()
        if (!src.renameTo(finalDst)) {
            src.copyRecursively(finalDst, overwrite = true)
            src.deleteRecursively()
        }
        return finalDst
    }

    fun deletePath(cwdRelative: String, rawTarget: String, recursive: Boolean): Boolean {
        val target = resolveConfined(cwdRelative, rawTarget)
        if (target.canonicalPath == workspaceRoot.canonicalPath) {
            throw WorkspaceSecurityException("Refused: cannot delete workspace root '/'.")
        }
        if (!target.exists()) throw IllegalArgumentException("No such file or directory: $rawTarget")
        if (target.isDirectory && !recursive) {
            val nonEmpty = target.listFiles()?.isNotEmpty() == true
            if (nonEmpty) {
                throw IllegalArgumentException("Directory not empty (use rm -r): $rawTarget")
            }
        }
        val rel = relativePathOf(target)
        clearImportedMark(rel)
        return target.deleteRecursively()
    }

    fun computeWorkspaceUsageBytes(): Long = computeSizeBytes(workspaceRoot)

    fun isMarkedImported(relativePath: String): Boolean {
        return File(importedMarkerDir, markerFileName(relativePath)).exists()
    }

    fun markAsImported(relativePath: String) {
        File(importedMarkerDir, markerFileName(relativePath)).writeText(relativePath)
    }

    private fun clearImportedMark(relativePath: String) {
        File(importedMarkerDir, markerFileName(relativePath)).delete()
    }

    private fun markerFileName(relativePath: String): String {
        return relativePath.hashCode().toUInt().toString(16) + ".imp"
    }

    private fun resolveDirectoryUnchecked(cwdRelative: String): File {
        val clean = cwdRelative.trim().removePrefix("/")
        val f = if (clean.isEmpty()) workspaceRoot else File(workspaceRoot, clean)
        val canon = f.canonicalFile
        val rootPath = workspaceRoot.canonicalPath
        return if (canon.exists() && canon.isDirectory && (canon.path == rootPath || canon.path.startsWith("$rootPath${File.separator}"))) {
            canon
        } else {
            workspaceRoot
        }
    }

    private fun assertNoSymlinkEscape(candidate: File) {
        var cursor: File? = candidate.absoluteFile
        val rootPath = workspaceRoot.canonicalPath
        while (cursor != null && cursor.path.length >= rootPath.length) {
            if (cursor.exists()) {
                val isSym = runCatching { Files.isSymbolicLink(cursor.toPath()) }.getOrDefault(false)
                if (isSym) {
                    val target = cursor.canonicalFile
                    if (target.path != rootPath && !target.path.startsWith("$rootPath${File.separator}")) {
                        throw WorkspaceSecurityException("Symbolic link escape blocked.")
                    }
                }
            }
            if (cursor.canonicalPath == rootPath) break
            cursor = cursor.parentFile
        }
    }

    private fun ensureQuotaAvailable(additionalBytes: Long) {
        val current = computeWorkspaceUsageBytes()
        if (current + additionalBytes > MAX_WORKSPACE_BYTES) {
            throw IllegalStateException(
                "Workspace storage limit (${MAX_WORKSPACE_BYTES / (1024 * 1024)} MB) exceeded.",
            )
        }
    }

    private fun computeSizeBytes(file: File): Long {
        if (!file.exists()) return 0L
        if (!file.isDirectory) return file.length()
        var total = 0L
        file.walkTopDown().forEach {
            if (it.isFile) total += it.length()
        }
        return total
    }

    companion object {
        const val WORKSPACE_DIR_NAME = "terminal_workspace"
        const val MAX_FILE_BYTES = 2L * 1024L * 1024L
        const val MAX_WORKSPACE_BYTES = 64L * 1024L * 1024L

        private val BLOCKED_PREFIXES = listOf(
            "/data",
            "/system",
            "/sdcard",
            "/storage",
            "/proc",
            "/sys",
            "/dev",
            "/etc",
            "/mnt",
            "/vendor",
            "/apex",
            "/root",
            "/sbin",
            "/bin",
            "/usr",
            "/var",
            "/tmp",
            "/oem",
            "/product",
        )

        fun isBlockedSystemOrExternalPath(normalizedInput: String): Boolean {
            val lower = normalizedInput.lowercase()
            return BLOCKED_PREFIXES.any { prefix ->
                lower == prefix || lower.startsWith("$prefix/")
            }
        }
    }
}
