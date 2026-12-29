package com.foroscreation.ai.terminal

data class ParsedCommandLine(
    val tokens: List<String>,
    val redirectFile: String? = null,
    val redirectAppend: Boolean = false,
)

object ShellCommandTokenizer {

    fun parse(rawLine: String, envVars: Map<String, String>): ParsedCommandLine {
        val rawTokens = mutableListOf<String>()
        val current = StringBuilder()
        var inSingle = false
        var inDouble = false
        var hasTokenContent = false
        var i = 0

        while (i < rawLine.length) {
            val ch = rawLine[i]
            when {
                inSingle -> {
                    if (ch == '\'') {
                        inSingle = false
                    } else {
                        current.append(ch)
                    }
                    hasTokenContent = true
                }
                inDouble -> {
                    if (ch == '\\' && i + 1 < rawLine.length) {
                        i += 1
                        current.append(rawLine[i])
                    } else if (ch == '"') {
                        inDouble = false
                    } else if (ch == '$') {
                        val (value, consumed) = readEnvVar(rawLine, i + 1, envVars)
                        current.append(value)
                        i += consumed
                    } else {
                        current.append(ch)
                    }
                    hasTokenContent = true
                }
                ch == '\\' && i + 1 < rawLine.length -> {
                    i += 1
                    current.append(rawLine[i])
                    hasTokenContent = true
                }
                ch == '\'' -> {
                    inSingle = true
                    hasTokenContent = true
                }
                ch == '"' -> {
                    inDouble = true
                    hasTokenContent = true
                }
                ch.isWhitespace() -> {
                    if (hasTokenContent) {
                        rawTokens += current.toString()
                        current.clear()
                        hasTokenContent = false
                    }
                }
                ch == '>' -> {
                    if (hasTokenContent) {
                        rawTokens += current.toString()
                        current.clear()
                        hasTokenContent = false
                    }
                    if (i + 1 < rawLine.length && rawLine[i + 1] == '>') {
                        rawTokens += ">>"
                        i += 1
                    } else {
                        rawTokens += ">"
                    }
                }
                ch == '|' || ch == ';' || ch == '&' || ch == '`' -> {
                    throw IllegalArgumentException(
                        "Unsupported shell operator '$ch'. Run one command at a time inside Foros Restricted Shell.",
                    )
                }
                ch == '$' -> {
                    val (value, consumed) = readEnvVar(rawLine, i + 1, envVars)
                    current.append(value)
                    i += consumed
                    hasTokenContent = true
                }
                else -> {
                    current.append(ch)
                    hasTokenContent = true
                }
            }
            i += 1
        }

        if (inSingle || inDouble) {
            throw IllegalArgumentException("Unterminated quote in command.")
        }
        if (hasTokenContent) {
            rawTokens += current.toString()
        }

        val redirectIdx = rawTokens.indexOfFirst { it == ">" || it == ">>" }
        if (redirectIdx >= 0) {
            val append = rawTokens[redirectIdx] == ">>"
            val target = rawTokens.getOrNull(redirectIdx + 1)
                ?: throw IllegalArgumentException("Missing destination file after '${rawTokens[redirectIdx]}'.")
            val cmdTokens = rawTokens.subList(0, redirectIdx).toList()
            return ParsedCommandLine(tokens = cmdTokens, redirectFile = target, redirectAppend = append)
        }

        return ParsedCommandLine(tokens = rawTokens)
    }

    private fun readEnvVar(input: String, startIdx: Int, envVars: Map<String, String>): Pair<String, Int> {
        if (startIdx >= input.length) return "$" to 0
        val nameBuilder = StringBuilder()
        var j = startIdx
        while (j < input.length && (input[j].isLetterOrDigit() || input[j] == '_')) {
            nameBuilder.append(input[j])
            j += 1
        }
        val key = nameBuilder.toString()
        if (key.isEmpty()) return "$" to 0
        return (envVars[key] ?: "") to key.length
    }
}
