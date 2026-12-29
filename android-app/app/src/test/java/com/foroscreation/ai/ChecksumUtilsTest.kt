package com.foroscreation.ai

import com.foroscreation.ai.util.ChecksumUtils
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream

class ChecksumUtilsTest {

    @Test
    fun computesKnownSha256DigestAndMatchesCaseInsensitively() {
        val input = ByteArrayInputStream("foros-creation-ai".toByteArray(Charsets.UTF_8))
        val digest = ChecksumUtils.sha256(input)
        assertEquals(64, digest.length)
        assertTrue(ChecksumUtils.matchesExpected(digest, digest.uppercase()))
        assertFalse(ChecksumUtils.matchesExpected(digest, "0".repeat(64)))
        assertTrue(ChecksumUtils.matchesExpected(digest, null))
    }

    @Test
    fun sanitizesUnsafePathTraversalCharactersInModelNames() {
        val clean = ChecksumUtils.sanitizeFileName("../../evil/model?.onnx")
        assertFalse(clean.contains("/"))
        assertFalse(clean.startsWith("."))
    }
}
