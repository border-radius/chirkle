package chirkle.android

import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.newId
import chirkle.android.data.pb.UploadFile
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import chirkle.android.ui.Formats
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// The web's message changes (2026-12-03, 0.7.0) on the app (ANDROID.md §106): the room's welcome, times in the gutter,
// big emoji, a deleted message's slim line, days and room events as small capitals, the audio player's speed and
// Download. The web's tests/unit/lib/messages.test.ts and tests/component/views/room/messages.test.ts.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiMessageLookTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    @After fun tearDown() = ui.stop()

    private fun open(a: chirkle.android.data.testing.TestServer.TestUser, name: String) {
        ui.signedIn(a)
        ui.showRoom(name)
        compose.onNodeWithText(name).performClick()
    }

    @Test fun `a room begins with a welcome, read out as its beginning, and days are small capitals`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("hi-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), room.id, "first words")) }
        open(a, room.name)
        ui.waitFor(hasContentDescription("Beginning of #${room.name}"))
        ui.waitFor("Welcome to #${room.name}")
        ui.waitFor("This is the very beginning of the room. Say hi 👋")
        // The day: shown in capitals, read as written.
        ui.waitFor(hasText("TODAY") and hasContentDescription("Today"))
    }

    @Test fun `a continued message has its time in the gutter, and one of emoji alone is large`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("gut-${uniq()}") }
        val second = runBlocking {
            a.api.send(NewMessage(newId(), room.id, "a sentence of words"))
            a.api.send(NewMessage(newId(), room.id, "🎉🎉"))
        }
        open(a, room.name)
        ui.waitFor("🎉🎉")
        ui.waitFor(hasText(Formats.gutter(second.created), substring = false))
        val words = fontSize("a sentence of words")
        val emoji = fontSize("🎉🎉")
        assertTrue("emoji $emoji, words $words", emoji > words * 1.5f)
    }

    /** The font size [text] is laid out in, in sp. */
    private fun fontSize(text: String): Float {
        val out = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
        val node = compose.onNodeWithText(text, useUnmergedTree = true).fetchSemanticsNode()
        node.config[androidx.compose.ui.semantics.SemanticsActions.GetTextLayoutResult].action?.invoke(out)
        return out.single().layoutInput.style.fontSize.value
    }

    @Test fun `a deleted message is one slim line saying who and when, with no name over it`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { b.api.createRoom("del-${uniq()}") }
        val m = runBlocking { b.api.send(NewMessage(newId(), room.id, "soon gone")) }
        runBlocking { b.api.softDelete(m.id) }
        open(a, room.name)
        ui.waitFor(hasContentDescription("Message deleted · ${b.user.name}, ${Formats.clock(m.created)}"))
        ui.waitFor(hasText("MESSAGE DELETED", substring = true))
        compose.onNodeWithText(b.user.name, substring = false).assertDoesNotExist()
    }

    @Test fun `an audio file plays in a card with a speed button and Download`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("aud-${uniq()}") }
        val bytes = ByteArray(64) { 0 }
        runBlocking { a.api.send(NewMessage(newId(), room.id, "", files = listOf(UploadFile("note.mp3", "audio/mpeg", bytes.toRequestBody("audio/mpeg".toMediaType()))))) }
        open(a, room.name)
        ui.waitFor(hasContentDescription("Play note.mp3"))
        ui.waitFor(hasContentDescription("Download note.mp3"))
        compose.onNodeWithContentDescription("Playback speed 1×").performClick()
        ui.waitFor(hasContentDescription("Playback speed 1.5×"))
        compose.onNodeWithContentDescription("Playback speed 1.5×").performClick()
        compose.onNodeWithContentDescription("Playback speed 2×").performClick()
        ui.waitFor(hasContentDescription("Playback speed 1×"))
    }
}
