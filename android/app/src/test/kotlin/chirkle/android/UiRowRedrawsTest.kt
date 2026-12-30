package chirkle.android

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performTouchInput
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.newId
import chirkle.android.data.lib.toPb
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import chirkle.android.feature.room.onRowComposed
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// A change draws again only the rows it concerns (docs/PERF.md §21): with new RowActions on every composition of the
// room, a message in any other room drew every row on screen again.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class, qualifiers = "w412dp-h892dp-xxhdpi")
class UiRowRedrawsTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)
    private val drawn = mutableListOf<String>()

    @After fun tearDown() {
        onRowComposed = null
        ui.stop()
    }

    private fun settle() = repeat(30) { ui.pump() }

    @Test fun `messages elsewhere, new ones here, a reaction and scrolling draw only their own rows`() {
        val alice = newUser()
        val bob = newUser()
        val room = runBlocking { alice.api.createRoom("rows-${uniq()}") }
        val other = runBlocking { alice.api.createRoom("other-${uniq()}") }
        val ids = List(45) { newId() }
        runBlocking {
            ids.forEachIndexed { i, id -> alice.api.send(NewMessage(id, room.id, "row number ${i + 1}")) }
            bob.api.markRead(room.id, toPb(System.currentTimeMillis()))
        }
        ui.signedIn(bob)
        ui.openRoom(room.name)
        ui.waitFor("row number 45")
        settle()
        onRowComposed = { drawn += it }

        runBlocking { for (i in 1..3) alice.api.send(NewMessage(newId(), other.id, "elsewhere $i")) }
        ui.until { ui.services!!.store.get().unread[other.id] == 3 }
        settle()
        assertEquals("rows drawn for another room's messages", emptyList<String>(), drawn)

        val new = newId()
        runBlocking { alice.api.send(NewMessage(new, room.id, "a new one")) }
        ui.waitFor("a new one")
        settle()
        assertEquals("rows drawn for a new message", setOf(new), drawn.toSet())

        // Someone's reaction, live: its row, and only it.
        drawn.clear()
        runBlocking { alice.api.react(ids.last(), "👍", true) }
        ui.waitFor("👍")
        settle()
        assertEquals("rows drawn for a reaction", setOf(ids.last()), drawn.toSet())

        drawn.clear()
        compose.onNodeWithContentDescription("Messages").performTouchInput {
            down(center)
            repeat(20) { moveBy(Offset(0f, 40f)); advanceEventTime(16) }
            up()
        }
        settle()
        assertTrue("scrolling drew ${drawn.size} rows, ${drawn.toSet().size} different", drawn.size <= drawn.toSet().size + 2)
    }
}
