package com.foroscreation.ai.models

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.StatFs
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import com.foroscreation.ai.ForosApp
import com.foroscreation.ai.R
import com.foroscreation.ai.data.db.DownloadTaskEntity
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.util.ChecksumUtils
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

/**
 * Background WorkManager worker downloading user-confirmed HTTPS model files with foreground progress,
 * low-storage protection, cancellation safety, and streaming SHA-256 checksum verification.
 */
class ModelDownloadWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val modelId = inputData.getString(KEY_MODEL_ID) ?: return@withContext Result.failure()
        val downloadUrl = inputData.getString(KEY_DOWNLOAD_URL) ?: return@withContext Result.failure()
        val entry = ModelCatalog.findById(modelId) ?: return@withContext Result.failure()

        if (!downloadUrl.startsWith("https://", ignoreCase = true)) {
            return@withContext failureWithMessage(entry, "Only HTTPS model URLs are permitted.")
        }

        val app = applicationContext as ForosApp
        val db = app.container.database
        val storageManager = app.container.modelStorageManager
        val workIdStr = id.toString()

        setForeground(createForegroundInfo(entry.name, 0))

        // Low-storage preflight check (+ 256 MB safety margin)
        val statFs = StatFs(storageManager.modelsRootDir.absolutePath)
        val neededBytes = entry.sizeBytes + (256L * 1024L * 1024L)
        if (statFs.availableBytes < neededBytes) {
            return@withContext failureWithMessage(
                entry,
                "Insufficient internal storage. Free up at least ${(neededBytes / (1024 * 1024))} MB.",
            )
        }

        db.downloadTaskDao().upsert(
            DownloadTaskEntity(
                workId = workIdStr,
                modelId = entry.id,
                modelName = entry.name,
                sourceUrl = downloadUrl,
                bytesDownloaded = 0L,
                totalBytes = entry.sizeBytes,
                status = "RUNNING",
                updatedAt = System.currentTimeMillis(),
            ),
        )

        val tempFile = File(storageManager.stagingDir, "${entry.id}_$workIdStr.part")
        try {
            val client = OkHttpClient.Builder()
                .connectTimeout(30, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .build()

            val request = Request.Builder().url(downloadUrl).build()
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    return@withContext failureWithMessage(entry, "HTTP ${response.code}: Download failed.")
                }
                val body = response.body ?: return@withContext failureWithMessage(entry, "Empty response body.")
                val contentLength = body.contentLength().takeIf { it > 0L } ?: entry.sizeBytes
                val digest = MessageDigest.getInstance("SHA-256")
                var totalRead = 0L
                var lastUiUpdate = 0L

                body.byteStream().use { input ->
                    tempFile.outputStream().use { output ->
                        val buffer = ByteArray(32 * 1024)
                        var read = input.read(buffer)
                        while (read >= 0) {
                            if (isStopped) {
                                db.downloadTaskDao().upsert(
                                    DownloadTaskEntity(
                                        workId = workIdStr,
                                        modelId = entry.id,
                                        modelName = entry.name,
                                        sourceUrl = downloadUrl,
                                        bytesDownloaded = totalRead,
                                        totalBytes = contentLength,
                                        status = "CANCELLED",
                                        updatedAt = System.currentTimeMillis(),
                                    ),
                                )
                                return@withContext Result.failure()
                            }
                            if (read > 0) {
                                output.write(buffer, 0, read)
                                digest.update(buffer, 0, read)
                                totalRead += read

                                val now = System.currentTimeMillis()
                                if (now - lastUiUpdate >= 500L) {
                                    lastUiUpdate = now
                                    val pct = ((totalRead * 100L) / contentLength.coerceAtLeast(1L)).toInt().coerceIn(0, 99)
                                    setForegroundAsync(createForegroundInfo(entry.name, pct))
                                    db.downloadTaskDao().upsert(
                                        DownloadTaskEntity(
                                            workId = workIdStr,
                                            modelId = entry.id,
                                            modelName = entry.name,
                                            sourceUrl = downloadUrl,
                                            bytesDownloaded = totalRead,
                                            totalBytes = contentLength,
                                            status = "RUNNING",
                                            updatedAt = now,
                                        ),
                                    )
                                }
                            }
                            read = input.read(buffer)
                        }
                    }
                }

                db.downloadTaskDao().upsert(
                    DownloadTaskEntity(
                        workId = workIdStr,
                        modelId = entry.id,
                        modelName = entry.name,
                        sourceUrl = downloadUrl,
                        bytesDownloaded = totalRead,
                        totalBytes = totalRead,
                        status = "VERIFYING",
                        updatedAt = System.currentTimeMillis(),
                    ),
                )

                val actualSha = digest.digest().joinToString("") { "%02x".format(it) }
                if (!ChecksumUtils.matchesExpected(actualSha, entry.expectedSha256)) {
                    return@withContext failureWithMessage(entry, "Checksum verification failed (corrupted or unexpected file).")
                }

                val finalFile = storageManager.targetModelFile(entry.fileName)
                if (finalFile.exists()) finalFile.delete()
                if (!tempFile.renameTo(finalFile)) {
                    tempFile.copyTo(finalFile, overwrite = true)
                }

                db.installedModelDao().upsert(
                    InstalledModelEntity(
                        modelId = entry.id,
                        name = entry.name,
                        category = entry.category.name,
                        runtime = entry.runtime.name,
                        version = entry.version,
                        localFilePath = finalFile.absolutePath,
                        sizeBytes = finalFile.length(),
                        sha256Hex = actualSha,
                        checksumVerified = true,
                        licenseName = entry.licenseName,
                        licenseAccepted = true,
                        installedAt = System.currentTimeMillis(),
                    ),
                )

                app.container.integrationValidator.validateInstalledModel(entry.id)

                db.downloadTaskDao().upsert(
                    DownloadTaskEntity(
                        workId = workIdStr,
                        modelId = entry.id,
                        modelName = entry.name,
                        sourceUrl = downloadUrl,
                        bytesDownloaded = finalFile.length(),
                        totalBytes = finalFile.length(),
                        status = "COMPLETED",
                        updatedAt = System.currentTimeMillis(),
                    ),
                )
            }
            Result.success()
        } catch (t: Throwable) {
            failureWithMessage(entry, t.message ?: "Model download interrupted.")
        } finally {
            if (tempFile.exists()) tempFile.delete()
        }
    }

    private suspend fun failureWithMessage(entry: ModelCatalogEntry, message: String): Result {
        val db = (applicationContext as ForosApp).container.database
        db.downloadTaskDao().upsert(
            DownloadTaskEntity(
                workId = id.toString(),
                modelId = entry.id,
                modelName = entry.name,
                sourceUrl = inputData.getString(KEY_DOWNLOAD_URL) ?: entry.defaultDownloadUrl,
                bytesDownloaded = 0L,
                totalBytes = entry.sizeBytes,
                status = "FAILED",
                errorMessage = message,
                updatedAt = System.currentTimeMillis(),
            ),
        )
        return Result.failure(Data.Builder().putString(KEY_ERROR, message).build())
    }

    private fun createForegroundInfo(modelName: String, progress: Int): ForegroundInfo {
        ensureNotificationChannel()
        val notification = NotificationCompat.Builder(applicationContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_foros_logo)
            .setContentTitle("Downloading $modelName")
            .setContentText("Progress: $progress% · SHA-256 verification follows")
            .setProgress(100, progress, progress == 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()

        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
            )
        } else {
            ForegroundInfo(NOTIFICATION_ID, notification)
        }
    }

    private fun ensureNotificationChannel() {
        val manager = applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                applicationContext.getString(R.string.download_channel_name),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = applicationContext.getString(R.string.download_channel_desc)
            }
            manager.createNotificationChannel(channel)
        }
    }

    companion object {
        const val KEY_MODEL_ID = "model_id"
        const val KEY_DOWNLOAD_URL = "download_url"
        const val KEY_ERROR = "error_message"
        private const val CHANNEL_ID = "foros_model_downloads"
        private const val NOTIFICATION_ID = 4102
    }
}
