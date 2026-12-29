package com.foroscreation.ai.util

sealed interface MarkdownBlock {
    data class Paragraph(val text: String) : MarkdownBlock
    data class Heading(val level: Int, val text: String) : MarkdownBlock
    data class BulletItem(val text: String) : MarkdownBlock
    data class Quote(val text: String) : MarkdownBlock
    data class CodeBlock(val language: String, val code: String) : MarkdownBlock
}

/**
 * Parses assistant responses into structured blocks so fenced code blocks render cleanly
 * with syntax labels and one-tap clipboard copy buttons inside Jetpack Compose.
 */
object MarkdownParser {

    fun parse(input: String): List<MarkdownBlock> {
        if (input.isBlank()) return emptyList()
        val lines = input.replace("\r\n", "\n").split("\n")
        val blocks = mutableListOf<MarkdownBlock>()
        val paragraphBuffer = StringBuilder()

        fun flushParagraph() {
            val content = paragraphBuffer.toString().trim()
            if (content.isNotEmpty()) {
                blocks += MarkdownBlock.Paragraph(content)
            }
            paragraphBuffer.clear()
        }

        var index = 0
        while (index < lines.size) {
            val line = lines[index]
            val trimmed = line.trimStart()

            if (trimmed.startsWith("```")) {
                flushParagraph()
                val language = trimmed.removePrefix("```").trim()
                val codeLines = mutableListOf<String>()
                index++
                while (index < lines.size && !lines[index].trimStart().startsWith("```")) {
                    codeLines += lines[index]
                    index++
                }
                blocks += MarkdownBlock.CodeBlock(
                    language = language.ifBlank { "code" },
                    code = codeLines.joinToString("\n"),
                )
                index++
                continue
            }

            if (trimmed.isEmpty()) {
                flushParagraph()
                index++
                continue
            }

            val headingMatch = Regex("^(#{1,4})\\s+(.*)$").find(trimmed)
            if (headingMatch != null) {
                flushParagraph()
                val level = headingMatch.groupValues[1].length
                val title = headingMatch.groupValues[2].trim()
                blocks += MarkdownBlock.Heading(level = level, text = title)
                index++
                continue
            }

            if (trimmed.startsWith("- ") || trimmed.startsWith("* ") || Regex("^\\d+\\.\\s+").containsMatchIn(trimmed)) {
                flushParagraph()
                val clean = trimmed
                    .removePrefix("- ")
                    .removePrefix("* ")
                blocks += MarkdownBlock.BulletItem(clean)
                index++
                continue
            }

            if (trimmed.startsWith("> ")) {
                flushParagraph()
                blocks += MarkdownBlock.Quote(trimmed.removePrefix("> ").trim())
                index++
                continue
            }

            if (paragraphBuffer.isNotEmpty()) {
                paragraphBuffer.append(' ')
            }
            paragraphBuffer.append(line.trimEnd())
            index++
        }

        flushParagraph()
        return blocks
    }
}
