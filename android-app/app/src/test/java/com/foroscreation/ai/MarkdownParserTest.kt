package com.foroscreation.ai

import com.foroscreation.ai.util.MarkdownBlock
import com.foroscreation.ai.util.MarkdownParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MarkdownParserTest {

    @Test
    fun extractsHeadingsBulletsQuotesAndFencedCodeBlocks() {
        val sample = """
            ## On-Device Kotlin Example
            Here is a safe summary:
            - Local Room persistence
            - Streaming tokens

            > Never pretend a model is loaded.

            ```kotlin
            fun greet() = "Foros"
            ```
        """.trimIndent()

        val blocks = MarkdownParser.parse(sample)
        assertEquals(6, blocks.size)
        assertTrue(blocks[0] is MarkdownBlock.Heading)
        assertTrue(blocks[1] is MarkdownBlock.Paragraph)
        assertTrue(blocks[2] is MarkdownBlock.BulletItem)
        assertTrue(blocks[3] is MarkdownBlock.BulletItem)
        assertTrue(blocks[4] is MarkdownBlock.Quote)
        val code = blocks[5] as MarkdownBlock.CodeBlock
        assertEquals("kotlin", code.language)
        assertEquals("fun greet() = \"Foros\"", code.code)
    }
}
