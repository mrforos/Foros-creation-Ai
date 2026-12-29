package com.foroscreation.ai.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface ConversationDao {
    @Query("SELECT * FROM conversations ORDER BY updatedAt DESC")
    fun observeAll(): Flow<List<ConversationEntity>>

    @Query("SELECT * FROM conversations WHERE title LIKE '%' || :query || '%' ORDER BY updatedAt DESC")
    fun searchByTitle(query: String): Flow<List<ConversationEntity>>

    @Query("SELECT * FROM conversations ORDER BY updatedAt DESC")
    suspend fun getAllSnapshot(): List<ConversationEntity>

    @Query("SELECT * FROM conversations WHERE id = :id LIMIT 1")
    suspend fun getById(id: String): ConversationEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(conversation: ConversationEntity)

    @Query("UPDATE conversations SET title = :title, updatedAt = :updatedAt WHERE id = :id")
    suspend fun rename(id: String, title: String, updatedAt: Long)

    @Query("DELETE FROM conversations WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM conversations")
    suspend fun deleteAll()
}

@Dao
interface MessageDao {
    @Query("SELECT * FROM messages WHERE conversationId = :conversationId ORDER BY createdAt ASC")
    fun observeForConversation(conversationId: String): Flow<List<MessageEntity>>

    @Query("SELECT * FROM messages WHERE conversationId = :conversationId ORDER BY createdAt ASC")
    suspend fun getForConversationSnapshot(conversationId: String): List<MessageEntity>

    @Query("SELECT * FROM messages ORDER BY createdAt ASC")
    suspend fun getAllSnapshot(): List<MessageEntity>

    @Query(
        "SELECT DISTINCT conversationId FROM messages " +
            "WHERE content LIKE '%' || :query || '%'",
    )
    suspend fun findConversationIdsMatchingContent(query: String): List<String>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(message: MessageEntity)

    @Query("DELETE FROM messages WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM messages WHERE conversationId = :conversationId AND createdAt > :afterTimestamp")
    suspend fun deleteAfter(conversationId: String, afterTimestamp: Long)

    @Query("DELETE FROM messages")
    suspend fun deleteAll()
}

@Dao
interface ImageEditHistoryDao {
    @Query("SELECT * FROM image_edit_history ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<ImageEditHistoryEntity>>

    @Query("SELECT * FROM image_edit_history ORDER BY createdAt DESC")
    suspend fun getAllSnapshot(): List<ImageEditHistoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: ImageEditHistoryEntity)

    @Query("DELETE FROM image_edit_history WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM image_edit_history")
    suspend fun deleteAll()
}

@Dao
interface InstalledModelDao {
    @Query("SELECT * FROM installed_models ORDER BY installedAt DESC")
    fun observeAll(): Flow<List<InstalledModelEntity>>

    @Query("SELECT * FROM installed_models WHERE modelId = :modelId LIMIT 1")
    suspend fun getById(modelId: String): InstalledModelEntity?

    @Query("SELECT * FROM installed_models")
    suspend fun getAllSnapshot(): List<InstalledModelEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(model: InstalledModelEntity)

    @Query("DELETE FROM installed_models WHERE modelId = :modelId")
    suspend fun deleteById(modelId: String)

    @Query("DELETE FROM installed_models")
    suspend fun deleteAll()
}

@Dao
interface DownloadTaskDao {
    @Query("SELECT * FROM download_tasks ORDER BY updatedAt DESC")
    fun observeAll(): Flow<List<DownloadTaskEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(task: DownloadTaskEntity)

    @Query("DELETE FROM download_tasks WHERE workId = :workId")
    suspend fun deleteById(workId: String)

    @Query("DELETE FROM download_tasks WHERE status IN ('COMPLETED', 'FAILED', 'CANCELLED')")
    suspend fun clearFinished()

    @Query("DELETE FROM download_tasks")
    suspend fun deleteAll()
}

@Dao
interface IntegrationVerificationDao {
    @Query("SELECT * FROM integration_verifications ORDER BY lastVerifiedAt DESC")
    fun observeAll(): Flow<List<IntegrationVerificationEntity>>

    @Query("SELECT * FROM integration_verifications WHERE integrationId = :id LIMIT 1")
    suspend fun getById(id: String): IntegrationVerificationEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(record: IntegrationVerificationEntity)

    @Query("DELETE FROM integration_verifications WHERE integrationId = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM integration_verifications")
    suspend fun deleteAll()
}

@Dao
interface TerminalDao {
    @Query("SELECT * FROM terminal_sessions ORDER BY updatedAt DESC")
    fun observeSessions(): Flow<List<TerminalSessionEntity>>

    @Query("SELECT * FROM terminal_sessions ORDER BY updatedAt DESC")
    suspend fun getSessionsSnapshot(): List<TerminalSessionEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSession(session: TerminalSessionEntity)

    @Query("DELETE FROM terminal_sessions WHERE sessionId = :sessionId")
    suspend fun deleteSession(sessionId: String)

    @Query("SELECT * FROM terminal_command_history WHERE sessionId = :sessionId ORDER BY createdAt ASC")
    fun observeHistoryForSession(sessionId: String): Flow<List<TerminalCommandHistoryEntity>>

    @Query("SELECT * FROM terminal_command_history WHERE sessionId = :sessionId ORDER BY createdAt ASC")
    suspend fun getHistorySnapshot(sessionId: String): List<TerminalCommandHistoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertHistory(entry: TerminalCommandHistoryEntity)

    @Query("DELETE FROM terminal_command_history WHERE sessionId = :sessionId")
    suspend fun clearSessionHistory(sessionId: String)

    @Query("DELETE FROM terminal_command_history")
    suspend fun deleteAllHistory()

    @Query("DELETE FROM terminal_sessions")
    suspend fun deleteAllSessions()
}
