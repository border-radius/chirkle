package chirkle.android

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.newId
import chirkle.android.data.model.Visibility
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// Pinned messages (DESIGN.md §45, ANDROID.md §102): Pin and Unpin in the message sheet for whoever may pin, the pin bar
// under the header (tapping it walks through the pins, the chevron lists them, × unpins), the pinned mark, and pins
// others make showing live.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiPinsTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    @After fun tearDown() = ui.stop()

    private fun longPress(text: String) {
        ui.waitFor(text)
        compose.onNode(hasText(text) and SemanticsMatcher.keyIsDefined(SemanticsActions.OnLongClick)).performTouchInput { longClick() }
    }

    @Test fun `the creator pins from the message sheet and unpins from the bar`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("pin-${uniq()}") }
        val id = newId()
        runBlocking { a.api.send(NewMessage(id, room.id, "the rules are here")) }
        ui.signedIn(a)
        ui.openRoom(room.name)

        longPress("the rules are here")
        compose.onNodeWithText("Pin").performClick()
        ui.waitFor(hasContentDescription("Pinned message: the rules are here"), merged = true)
        ui.until { a.api.getRoom(room.id).pins.map { it.message } == listOf(id) }
        // The message shows it is pinned; its sheet now offers Unpin.
        ui.waitFor(hasContentDescription("Pinned"))
        longPress("the rules are here")
        compose.onNodeWithText("Unpin").assertExists()
        compose.onNodeWithText("Copy text").performClick()

        compose.onNodeWithContentDescription("Unpin").performClick()
        ui.until { a.api.getRoom(room.id).pins.isEmpty() }
        ui.waitGone("Pinned message")
        assertEquals(0, compose.onAllNodesWithContentDescription("Pinned").fetchSemanticsNodes().size)
    }

    @Test fun `the bar walks through the pins, lists them, and others' pins show live`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("pin-${uniq()}") }
        val first = newId()
        val second = newId()
        runBlocking {
            a.api.send(NewMessage(first, room.id, "older pinned words"))
            a.api.send(NewMessage(second, room.id, "newer pinned words"))
            a.api.setPin(first, true)
        }
        ui.signedIn(a)
        ui.openRoom(room.name)
        ui.waitFor(hasContentDescription("Pinned message: older pinned words"), merged = true)

        // Pinned elsewhere: the bar keeps showing the pin it showed, now "2 of 2" under the newer one.
        runBlocking { a.api.setPin(second, true) }
        ui.waitFor(hasContentDescription("Pinned message 2 of 2: older pinned words"), merged = true)
        // Tapping goes to it and moves on to the next one (back to the newest after the last).
        compose.onNode(hasContentDescription("Pinned message 2 of 2: older pinned words"), useUnmergedTree = false).performClick()
        ui.waitFor(hasContentDescription("Pinned message 1 of 2: newer pinned words"), merged = true)
        // The chevron lists them all; picking one shows it.
        compose.onNodeWithContentDescription("All pinned messages").performClick()
        val inList = { t: String -> hasText(t) and hasAnyAncestor(isPopup()) }
        ui.waitFor(inList("newer pinned words"))
        compose.onNode(inList("older pinned words")).performClick()
        ui.waitFor(hasContentDescription("Pinned message 2 of 2: older pinned words"), merged = true)

        // Unpinned elsewhere: gone from the bar.
        runBlocking { a.api.setPin(first, false) }
        ui.waitFor(hasContentDescription("Pinned message: newer pinned words"), merged = true)
    }

    @Test fun `someone who may not pin sees the bar without Pin or Unpin`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("pin-${uniq()}", Visibility.Public) }
        val id = newId()
        runBlocking {
            a.api.send(NewMessage(id, room.id, "read this first"))
            a.api.setPin(id, true)
        }
        ui.signedIn(b)
        ui.openRoom(room.name)
        ui.waitFor(hasContentDescription("Pinned message: read this first"), merged = true)
        assertEquals(0, compose.onAllNodesWithContentDescription("Unpin").fetchSemanticsNodes().size)
        longPress("read this first")
        ui.waitFor("Copy text")
        assertEquals(0, compose.onAllNodesWithText("Pin").fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("Unpin").fetchSemanticsNodes().size)
    }

    @Test fun `either member of a DM pins`() {
        val a = newUser()
        val b = newUser()
        val dm = runBlocking { a.api.openDm(b.user.id) }
        runBlocking { a.api.send(NewMessage(newId(), dm.id, "our address")) }
        ui.signedIn(b)
        ui.waitFor("Rooms")
        ui.open(chirkle.android.nav.Room(dm.id))
        longPress("our address")
        compose.onNodeWithText("Pin").performClick()
        ui.waitFor(hasContentDescription("Pinned message: our address"), merged = true)
        ui.until { a.api.getRoom(dm.id).pins.size == 1 }
    }
}
