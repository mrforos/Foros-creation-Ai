package com.foroscreation.ai.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        ConversationEntity::class,
        MessageEntity::class,
        ImageEditHistoryEntity::class,
        InstalledModelEntity::class,
        DownloadTaskEntity::class,
        IntegrationVerificationEntity::class,
        TerminalSessionEntity::class,
        TerminalCommandHistoryEntity::class,
    ],
    version = 3,
    exportSchema = true,
)
abstract class ForosDatabase : RoomDatabase() {
    abstract fun conversationDao(): ConversationDao
    abstract fun messageDao(): MessageDao
    abstract fun imageEditHistoryDao(): ImageEditHistoryDao
    abstract fun installedModelDao(): InstalledModelDao
    abstract fun downloadTaskDao(): DownloadTaskDao
    abstract fun integrationVerificationDao(): IntegrationVerificationDao
    abstract fun terminalDao(): TerminalDao

    companion object {
        fun build(context: Context): ForosDatabase {
            return Room.databaseBuilder(
                context.applicationContext,
                ForosDatabase::class.java,
                "foros_creation_ai.db",
            )
                .fallbackToDestructiveMigration()
                .build()
        }
    }
}
