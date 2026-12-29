package com.foroscreation.ai.models

import android.content.Context
import android.net.Uri
import com.foroscreation.ai.data.db.ForosDatabase
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.util.ChecksumUtils
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/**
 * Manages app-private storage under filesDir/models/ and filesDir/edited_images/.
 * Enforces path containment and SHA-256 verification for downloaded and side-loaded models.
 */
class ModelStorageManager(
    private val context: Context,
    private val db: ForosDatabase,
) {
    val modelsRootDir: File
        get() = File(context.filesDir, "models").apply { if (!exists()) mkdirs() }

    val editedImagesDir: File
        get() = File(context.filesDir, "edited_images").apply { if (!exists()) mkdirs() }

    val stagingDir: File
        get() = File(context.filesDir, "model_staging").apply { if (!exists()) mkdirs() }

    fun targetModelFile(fileName: String): File {
        val safeName = ChecksumUtils.sanitizeFileName(fileName)
        val candidate = File(modelsRootDir, safeName)
        require(candidate.canonicalPath.startsWith(modelsRootDir.canonicalPath)) {
            "Invalid target model path"
        }
        return candidate
    }

    suspend fun verifyInstalledModelFile(model: InstalledModelEntity): Boolean = withContext(Dispatchers.IO) {
        val file = File(model.localFilePath)
        if (!file.exists() || !file.isFile || file.length() <= 0L) {
            return@withContext false
        }
        if (!file.canonicalPath.startsWith(modelsRootDir.canonicalPath)) {
            return@withContext false
        }
        true
    }

    suspend fun importLocalModelUri(
        uri: Uri,
        entry: ModelCatalogEntry,
        licenseAccepted: Boolean,
    ): Result<InstalledModelEntity> = withContext(Dispatchers.IO) {
        runCatching {
            require(licenseAccepted) { "Model license terms must be accepted before installation." }
            val tempFile = File(stagingDir, "${entry.id}_${System.currentTimeMillis()}.tmp")
            try {
                context.contentResolver.openInputStream(uri)?.use { input ->
                    tempFile.outputStream().use { output ->
                        input.copyTo(output)
                    }
                } ?: error("Unable to open selected model file from storage.")

                val bytes = tempFile.length()
                require(bytes > 1024L) { "Selected model file is empty or too small." }

                val actualSha = ChecksumUtils.sha256(tempFile)
                require(ChecksumUtils.matchesExpected(actualSha, entry.expectedSha256)) {
                    "SHA-256 checksum mismatch for ${entry.name}."
                }

                val destFile = targetModelFile(entry.fileName)
                if (destFile.exists()) destFile.delete()
                if (!tempFile.renameTo(destFile)) {
                    tempFile.copyTo(destFile, overwrite = true)
                    tempFile.delete()
                }

                val installed = InstalledModelEntity(
                    modelId = entry.id,
                    name = entry.name,
                    category = entry.category.name,
                    runtime = entry.runtime.name,
                    version = entry.version,
                    localFilePath = destFile.absolutePath,
                    sizeBytes = destFile.length(),
                    sha256Hex = actualSha,
                    checksumVerified = true,
                    licenseName = entry.licenseName,
                    licenseAccepted = true,
                    installedAt = System.currentTimeMillis(),
                )
                db.installedModelDao().upsert(installed)
                installed
            } finally {
                if (tempFile.exists()) tempFile.delete()
            }
        }
    }

    suspend fun removeModel(modelId: String) = withContext(Dispatchers.IO) {
        val existing = db.installedModelDao().getById(modelId)
        if (existing != null) {
            val file = File(existing.localFilePath)
            if (file.exists() && file.canonicalPath.startsWith(modelsRootDir.canonicalPath)) {
                file.delete()
            }
            db.installedModelDao().deleteById(modelId)
        }
    }

    suspend fun deleteAllModels() = withContext(Dispatchers.IO) {
        modelsRootDir.listFiles()?.forEach { it.deleteRecursively() }
        stagingDir.listFiles()?.forEach { it.deleteRecursively() }
    }

    suspend fun deleteEditedImagesDirectory() = withContext(Dispatchers.IO) {
        editedImagesDir.listFiles()?.forEach { it.deleteRecursively() }
    }
}
