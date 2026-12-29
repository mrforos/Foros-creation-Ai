package com.foroscreation.ai.data.db

import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey
import kotlinx.serialization.Serializable

@Serializable
@Entity(tableName = "conversations")
data class ConversationEntity(
    @PrimaryKey val id: String,
    val title: String,
    val modelId: String?,
    val createdAt: Long,
    val updatedAt: Long,
)

@Serializable
@Entity(
    tableName = "messages",
    foreignKeys = [
        ForeignKey(
            entity = ConversationEntity::class,
            parentColumns = ["id"],
            childColumns = ["conversationId"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [Index(value = ["conversationId", "createdAt"])],
)
data class MessageEntity(
    @PrimaryKey val id: String,
    val conversationId: String,
    val role: String, // "user" or "assistant"
    val content: String,
    val attachmentImagePath: String? = null,
    val modelName: String? = null,
    val isError: Boolean = false,
    val inferenceMillis: Long? = null,
    val createdAt: Long,
)

@Serializable
@Entity(tableName = "image_edit_history")
data class ImageEditHistoryEntity(
    @PrimaryKey val id: String,
    val sourceImagePath: String,
    val outputImagePath: String,
    val operationType: String,
    val engineUsed: String,
    val isGenerativeAi: Boolean,
    val promptText: String?,
    val createdAt: Long,
)

@Serializable
@Entity(tableName = "installed_models")
data class InstalledModelEntity(
    @PrimaryKey val modelId: String,
    val name: String,
    val category: String,
    val runtime: String,
    val version: String,
    val localFilePath: String,
    val sizeBytes: Long,
    val sha256Hex: String,
    val checksumVerified: Boolean,
    val licenseName: String,
    val licenseAccepted: Boolean,
    val installedAt: Long,
)

@Serializable
@Entity(tableName = "download_tasks")
data class DownloadTaskEntity(
    @PrimaryKey val workId: String,
    val modelId: String,
    val modelName: String,
    val sourceUrl: String,
    val bytesDownloaded: Long,
    val totalBytes: Long,
    val status: String, // QUEUED, RUNNING, VERIFYING, COMPLETED, FAILED, CANCELLED
    val errorMessage: String? = null,
    val updatedAt: Long,
)

@Serializable
@Entity(tableName = "integration_verifications")
data class IntegrationVerificationEntity(
    @PrimaryKey val integrationId: String,
    val targetName: String,
    val validationPassed: Boolean,
    val lastVerifiedAt: Long,
    val inferenceTimeMs: Long,
    val memoryDeltaMb: Float,
    val outputSummary: String,
    val errorMessage: String? = null,
)

@Serializable
@Entity(tableName = "terminal_sessions")
data class TerminalSessionEntity(
    @PrimaryKey val sessionId: String,
    val title: String,
    val cwdRelative: String,
    val updatedAt: Long,
)

@Serializable
@Entity(
    tableName = "terminal_command_history",
    indices = [Index(value = ["sessionId", "createdAt"])],
)
data class TerminalCommandHistoryEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val commandText: String,
    val exitCode: Int,
    val createdAt: Long,
)
