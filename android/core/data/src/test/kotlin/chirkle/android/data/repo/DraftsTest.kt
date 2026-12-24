// Drafts (§22.3): the attachments left in a room's composer, kept in memory while visiting other rooms.
package chirkle.android.data.repo

import chirkle.android.data.model.LocalFile
import chirkle.android.data.testing.testDb
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class DraftsTest {
    private val file = LocalFile("/outbox/x/a.png", "a.png", "image/png", 10)

    @Test fun `attachments are kept per user and room until sent, and the session's end forgets them`() {
        val drafts = Drafts(testDb(), CoroutineScope(Dispatchers.Unconfined))
        drafts.setAttached("me", "room1", listOf(file), emptyList())
        assertEquals(listOf(file), drafts.attached("me", "room1")?.files)
        assertNull(drafts.attached("me", "room2"))
        assertNull(drafts.attached("someone-else", "room1"))
        drafts.setAttached("", "room1", listOf(file), emptyList()) // nobody logged in: nothing kept
        assertNull(drafts.attached("", "room1"))
        drafts.setAttached("me", "room1", emptyList(), emptyList()) // sent or removed
        assertNull(drafts.attached("me", "room1"))
        drafts.setAttached("me", "room1", listOf(file), emptyList())
        drafts.clearMemory()
        assertNull(drafts.attached("me", "room1"))
    }
}
