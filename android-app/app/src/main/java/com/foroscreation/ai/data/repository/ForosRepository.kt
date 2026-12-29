package com.foroscreation.ai.data.repository

import com.foroscreation.ai.data.db.ConversationEntity
import com.foroscreation.ai.data.db.DownloadTaskEntity
import com.foroscreation.ai.data.db.ForosDatabase
import com.foroscreation.ai.data.db.ImageEditHistoryEntity
import com.foroscreation.ai.data.db.InstalledModelEntity
import com.foroscreation.ai.data.db.MessageEntity
import com.foroscreation.ai.data.db.TerminalCommandHistoryEntity
import com.foroscreation.ai.data.db.TerminalSessionEntity
import com.foroscreation.ai.data.prefs.SettingsRepository
import com.foroscreation.ai.models.ModelStorageManager
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.util.UUID

@Serializable
data class ForosWorkspaceExport(
    val exportedAtMillis: Long,
    val appName: String = "Foros Creation AI",
    val versionName: String = "1.0.0",
    val conversations: List<ConversationEntity>,
    val messages: List<MessageEntity>,
    val imageEditHistory: List<ImageEditHistoryEntity>,
)

class ForosRepository(
    private val db: ForosDatabase,
    private val settingsRepository: SettingsRepository,
    private val modelStorageManager: ModelStorageManager,
) {
    private val json = Json { prettyPrint = true }

    val conversations: Flow<List<ConversationEntity>> = db.conversationDao().observeAll()
    val installedModels: Flow<List<InstalledModelEntity>> = db.installedModelDao().observeAll()
    val downloadTasks: Flow<List<DownloadTaskEntity>> = db.downloadTaskDao().observeAll()
    val imageHistory: Flow<List<ImageEditHistoryEntity>> = db.imageEditHistoryDao().observeAll()
    val verifications = db.integrationVerificationDao().observeAll()
    val terminalSessions: Flow<List<TerminalSessionEntity>> = db.terminalDao().observeSessions()

    fun searchConversations(queryFlow: Flow<String>): Flow<List<ConversationEntity>> {
        return combine(conversations, queryFlow) { list, q ->
            val trimmed = q.trim()
            if (trimmed.isEmpty()) {
                list
            } else {
                val matchingMessageConvIds = db.messageDao().findConversationIdsMatchingContent(trimmed).toSet()
                list.filter {
                    it.title.contains(trimmed, ignoreCase = true) || it.id in matchingMessageConvIds
                }
            }
        }
    }

    fun observeMessages(conversationId: String): Flow<List<MessageEntity>> {
        return db.messageDao().observeForConversation(conversationId)
    }

    suspend fun createConversation(title: String = "New Chat", modelId: String? = null): ConversationEntity {
        val now = System.currentTimeMillis()
        val entity = ConversationEntity(
            id = UUID.randomUUID().toString(),
            title = title,
            modelId = modelId,
            createdAt = now,
            updatedAt = now,
        )
        db.conversationDao().upsert(entity)
        return entity
    }

    suspend fun renameConversation(id: String, newTitle: String) {
        val clean = newTitle.trim().take(80).ifBlank { return }
        db.conversationDao().rename(id, clean, System.currentTimeMillis())
    }

    suspend fun deleteConversation(id: String) {
        db.conversationDao().deleteById(id)
    }

    suspend fun saveMessage(message: MessageEntity, updateTitleIfDefault: String? = null) {
        db.messageDao().upsert(message)
        val conv = db.conversationDao().getById(message.conversationId)
        if (conv != null) {
            val nextTitle = if (updateTitleIfDefault != null && (conv.title == "New Chat" || conv.title.isBlank())) {
                updateTitleIfDefault.trim().take(48).ifBlank { conv.title }
            } else {
                conv.title
            }
            db.conversationDao().upsert(
                conv.copy(
                    title = nextTitle,
                    updatedAt = System.currentTimeMillis(),
                ),
            )
        }
    }

    suspend fun getMessagesSnapshot(conversationId: String): List<MessageEntity> {
        return db.messageDao().getForConversationSnapshot(conversationId)
    }

    suspend fun deleteMessageById(messageId: String) {
        db.messageDao().deleteById(messageId)
    }

    suspend fun recordImageEdit(item: ImageEditHistoryEntity) {
        db.imageEditHistoryDao().upsert(item)
    }

    suspend fun deleteImageEdit(id: String) {
        db.imageEditHistoryDao().deleteById(id)
    }

    suspend fun clearFinishedDownloads() {
        db.downloadTaskDao().clearFinished()
    }

    suspend fun exportUserDataJson(): String {
        val payload = ForosWorkspaceExport(
            exportedAtMillis = System.currentTimeMillis(),
            conversations = db.conversationDao().getAllSnapshot(),
            messages = db.messageDao().getAllSnapshot(),
            imageEditHistory = db.imageEditHistoryDao().getAllSnapshot(),
        )
        return json.encodeToString(payload)
    }

    suspend fun getTerminalSessionsSnapshot(): List<TerminalSessionEntity> {
        return db.terminalDao().getSessionsSnapshot()
    }

    suspend fun upsertTerminalSession(session: TerminalSessionEntity) {
        db.terminalDao().upsertSession(session)
    }

    suspend fun deleteTerminalSession(sessionId: String) {
        db.terminalDao().clearSessionHistory(sessionId)
        db.terminalDao().deleteSession(sessionId)
    }

    suspend fun getTerminalHistorySnapshot(sessionId: String): List<TerminalCommandHistoryEntity> {
        return db.terminalDao().getHistorySnapshot(sessionId)
    }

    suspend fun appendTerminalHistory(sessionId: String, command: String, exitCode: Int) {
        db.terminalDao().insertHistory(
            TerminalCommandHistoryEntity(
                id = UUID.randomUUID().toString(),
                sessionId = sessionId,
                commandText = command,
                exitCode = exitCode,
                createdAt = System.currentTimeMillis(),
            ),
        )
    }

    suspend fun deleteAllUserData(alsoDeleteModels: Boolean) {
        db.messageDao().deleteAll()
        db.conversationDao().deleteAll()
        db.imageEditHistoryDao().deleteAll()
        db.downloadTaskDao().deleteAll()
        db.terminalDao().deleteAllHistory()
        db.terminalDao().deleteAllSessions()
        modelStorageManager.deleteEditedImagesDirectory()
        if (alsoDeleteModels) {
            db.installedModelDao().deleteAll()
            db.integrationVerificationDao().deleteAll()
            modelStorageManager.deleteAllModels()
            settingsRepository.setActiveLlmModelId(null)
        }
    }
}
