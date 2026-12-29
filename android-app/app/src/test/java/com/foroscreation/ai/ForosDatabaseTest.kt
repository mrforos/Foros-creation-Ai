package com.foroscreation.ai

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.foroscreation.ai.data.db.ConversationEntity
import com.foroscreation.ai.data.db.ForosDatabase
import com.foroscreation.ai.data.db.ImageEditHistoryEntity
import com.foroscreation.ai.data.db.MessageEntity
import com.foroscreation.ai.data.db.TerminalCommandHistoryEntity
import com.foroscreation.ai.data.db.TerminalSessionEntity
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class ForosDatabaseTest {

    private lateinit var db: ForosDatabase

    @Before
    fun setup() {
        db = Room.inMemoryDatabaseBuilder(
            ApplicationProvider.getApplicationContext(),
            ForosDatabase::class.java,
        ).allowMainThreadQueries().build()
    }

    @After
    fun teardown() {
        db.close()
    }

    @Test
    fun savesRenamesSearchesAndDeletesConversationsWithCascadeMessages() = runTest {
        val conv = ConversationEntity(
            id = "c1",
            title = "New Chat",
            modelId = "smollm2-360m-q4",
            createdAt = 100L,
            updatedAt = 100L,
        )
        db.conversationDao().upsert(conv)
        db.messageDao().upsert(
            MessageEntity(
                id = "m1",
                conversationId = "c1",
                role = "user",
                content = "How does Room cascade delete work?",
                createdAt = 101L,
            ),
        )

        db.conversationDao().rename("c1", "Room Cascade Notes", 102L)
        assertEquals("Room Cascade Notes", db.conversationDao().getById("c1")?.title)

        val matchedIds = db.messageDao().findConversationIdsMatchingContent("cascade")
        assertEquals(listOf("c1"), matchedIds)

        db.conversationDao().deleteById("c1")
        assertEquals(0, db.messageDao().getForConversationSnapshot("c1").size)
    }

    @Test
    fun recordsImageEditHistoryAccurately() = runTest {
        db.imageEditHistoryDao().upsert(
            ImageEditHistoryEntity(
                id = "img1",
                sourceImagePath = "photo.jpg",
                outputImagePath = "/files/edited_images/out.png",
                operationType = "Enhance (OpenCV CLAHE + Denoise)",
                engineUsed = "Deterministic OpenCV",
                isGenerativeAi = false,
                promptText = null,
                createdAt = 200L,
            ),
        )
        val rows = db.imageEditHistoryDao().getAllSnapshot()
        assertEquals(1, rows.size)
        assertEquals(false, rows.first().isGenerativeAi)
    }

    @Test
    fun persistsTerminalSessionsAndCommandHistory() = runTest {
        db.terminalDao().upsertSession(
            TerminalSessionEntity(
                sessionId = "term-1",
                title = "Session 1",
                cwdRelative = "/projects",
                updatedAt = 300L,
            ),
        )
        db.terminalDao().insertHistory(
            TerminalCommandHistoryEntity(
                id = "h1",
                sessionId = "term-1",
                commandText = "ls -la",
                exitCode = 0,
                createdAt = 301L,
            ),
        )
        assertEquals(1, db.terminalDao().getSessionsSnapshot().size)
        assertEquals("ls -la", db.terminalDao().getHistorySnapshot("term-1").first().commandText)
    }
}
