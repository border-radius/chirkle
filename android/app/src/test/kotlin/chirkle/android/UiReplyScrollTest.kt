package chirkle.android

import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.newId
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// Replying to a message far up, then sending: the list goes to the bottom at once, the reply whole above the composer.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiReplyScrollTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    @After fun tearDown() = ui.stop()

    /** Reply to the message showing [original], send, and check the reply is at the bottom within a moment. */
    private fun replyAndSend(original: String, to: String) {
        compose.onAllNodes(hasText(original, substring = true), useUnmergedTree = true)[0].performTouchInput { longClick() }
        ui.waitFor("Reply")
        compose.onNodeWithText("Reply").performClick()
        ui.waitFor("Replying to $to")
        compose.onNode(hasContentDescription("Message")).performTextInput("my late answer")
        compose.onNodeWithContentDescription("Send").performClick()
        // The looper's clock moves 50 ms a pump: in place within 1.5 s, not after a scroll that waited out its timeout.
        var ms = 0
        while (ms < 20000 && !inPlace()) {
            Thread.sleep(20) // real time too: the server answers on its own threads
            ui.pump(); ms += 50
        }
        println("the reply was in place after $ms ms")
        assertTrue("the reply wasn't at the bottom after $ms ms", inPlace() && ms <= 1500)
    }

    private fun inPlace(): Boolean {
        val list = compose.onNode(hasContentDescription("Messages")).fetchSemanticsNode().boundsInRoot
        val composer = compose.onNode(hasContentDescription("Message")).fetchSemanticsNode().boundsInRoot
        val sent = compose.onAllNodes(hasText("my late answer"), useUnmergedTree = true).fetchSemanticsNodes().map { it.boundsInRoot }
        return sent.any { it.top >= list.top && it.bottom <= composer.top }
    }

    @Test fun `a reply to a message a few screens up is sent and shown at the bottom`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("rs-${uniq()}") }
        runBlocking {
            val last = (1..40).map { b.api.send(NewMessage(newId(), room.id, "m%03d\nsecond line\nthird line".format(it))) }.last()
            a.api.markRead(room.id, last.created)
        }
        ui.signedIn(a)
        ui.openRoom(room.name)
        ui.waitFor("m040")
        repeat(10) { ui.pump() }
        compose.onNode(hasContentDescription("Messages")).performScrollToNode(hasText("m010", substring = true))
        repeat(10) { ui.pump() }
        replyAndSend("m010", b.user.name)
    }

    @Test fun `a reply to a far original reached by its quote is shown at the bottom at once`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("rq-${uniq()}") }
        // 100 messages: the window around m030 doesn't reach the latest, so sending loads the latest page first.
        runBlocking {
            val ids = (1..99).map { a.api.send(NewMessage(newId(), room.id, "m%03d\nsecond line\nthird line".format(it))).id }
            a.api.send(NewMessage(newId(), room.id, "the far reply", replyTo = ids[29]))
        }
        ui.signedIn(a)
        ui.openRoom(room.name)
        ui.waitFor("the far reply")
        repeat(10) { ui.pump() }
        compose.onNode(hasContentDescription("Quoting ${a.user.name}: m030", substring = true)).performClick()
        ui.waitFor(hasContentDescription("Back to reply"))
        repeat(20) { ui.pump() }
        replyAndSend("m030", a.user.name)
    }
}
