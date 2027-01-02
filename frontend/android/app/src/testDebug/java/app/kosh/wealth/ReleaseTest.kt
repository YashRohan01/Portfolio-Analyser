package app.kosh.wealth

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class ReleaseTest {
    private val sha256 = "a1".repeat(32)
    private fun said(code: Int, sha256: String = this.sha256) = """{"code": $code, "sha256": "$sha256"}"""

    @Test
    fun onlyANewerVersionIsAnUpdate() {
        assertEquals(12, Release.read(said(12), installed = 11)?.code)
        assertNull(Release.read(said(11), installed = 11))
        assertNull(Release.read(said(10), installed = 11))
    }

    @Test
    fun aVersionWithoutItsDigestIsRefused() {
        assertThrows(IllegalArgumentException::class.java) { Release.read(said(12, "no"), installed = 11) }
    }
}
