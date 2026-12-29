package com.foroscreation.ai.util

import java.io.File
import java.io.InputStream
import java.security.MessageDigest

object ChecksumUtils {

    fun sha256(file: File): String {
        file.inputStream().use { input ->
            return sha256(input)
        }
    }

    fun sha256(input: InputStream): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
        var read = input.read(buffer)
        while (read >= 0) {
            if (read > 0) {
                digest.update(buffer, 0, read)
            }
            read = input.read(buffer)
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    fun matchesExpected(actualHex: String, expectedHex: String?): Boolean {
        if (expectedHex.isNullOrBlank()) return true
        return actualHex.equals(expectedHex.trim(), ignoreCase = true)
    }

    fun sanitizeFileName(raw: String): String {
        return raw.trim()
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .trimStart('.')
            .ifBlank { "model_${System.currentTimeMillis()}.bin" }
    }
}
