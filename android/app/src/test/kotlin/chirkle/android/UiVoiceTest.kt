package chirkle.android

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.Pages
import chirkle.android.data.lib.isVoiceMessage
import chirkle.android.data.lib.newId
import chirkle.android.data.pb.UploadFile
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import chirkle.android.feature.room.MediaVoiceRecording
import chirkle.android.feature.room.VoiceRecorders
import chirkle.android.feature.room.VoiceRecording
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

// Voice messages (DESIGN.md §48, ANDROID.md §109): Record audio in Attach's menu, the recorder's Start, Pause, Resume,
// Send and Cancel, and a voice message's player. Robolectric has no microphone: a stand-in records a few bytes. The
// web's tests/unit/views/room/voice-dialog.test.ts and tests/e2e/voice.spec.ts.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiVoiceTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    /** The stand-in: what it was told, and the file it wrote. */
    private class Fake : VoiceRecording {
        var file: File? = null
        var state = "new"
        override fun start(file: File) { this.file = file; file.writeBytes(ByteArray(256) { 1 }); state = "recording" }
        override fun pause() { state = "paused" }
        override fun resume() { state = "recording" }
        override fun stop(): Boolean { state = "stopped"; return true }
        override fun release() { state = "released" }
        override fun level() = 0.6f
    }
    private val made = mutableListOf<Fake>()
    private val app get() = ApplicationProvider.getApplicationContext<android.app.Application>()

    @Before fun setUp() {
        VoiceRecorders.factory = { Fake().also { made += it } }
        VoiceRecorders.clock = { compose.mainClock.currentTime }
        shadowOf(app.packageManager).setSystemFeature(android.content.pm.PackageManager.FEATURE_MICROPHONE, true)
        shadowOf(app).grantPermissions(android.Manifest.permission.RECORD_AUDIO)
    }

    @After fun tearDown() {
        ui.stop()
        VoiceRecorders.factory = ::MediaVoiceRecording
        VoiceRecorders.clock = android.os.SystemClock::elapsedRealtime
    }

    private fun openRecorder() {
        compose.onNodeWithContentDescription("Attach files").performClick()
        compose.onNodeWithText("Record audio").performClick()
        ui.waitFor("Ready to record")
    }

    @Test fun `record, pause, resume and send a message of its own, the draft kept`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("voice-${uniq()}") }
        ui.signedIn(a)
        ui.openRoom(room.name)
        compose.onNodeWithContentDescription("Message").performTextInput("half a thought")
        openRecorder()
        compose.onNodeWithContentDescription("Send voice message").assertIsNotEnabled()
        compose.onNodeWithContentDescription("Start recording").performClick()
        ui.waitFor("Recording")
        compose.mainClock.advanceTimeBy(2_500)
        ui.waitFor("0:02")
        compose.onNodeWithContentDescription("Pause recording").performClick()
        ui.waitFor("Paused")
        assertEquals("paused", made.single().state)
        compose.mainClock.advanceTimeBy(5_000) // the clock stops while paused
        ui.waitFor("0:02")
        compose.onNodeWithContentDescription("Resume recording").performClick()
        compose.mainClock.advanceTimeBy(1_100)
        ui.waitFor("0:03")
        compose.onNodeWithContentDescription("Send voice message").assertIsEnabled().performClick()
        ui.until { runBlocking { a.api.page(Pages.latest(room.id)) }.any { m -> m.files.size == 1 && m.text.isEmpty() } }
        val sent = runBlocking { a.api.page(Pages.latest(room.id)) }.single { it.files.size == 1 }
        val name = sent.fileNames.values.single()
        assertEquals(VoiceRecorders.fileName, name)
        assertTrue(isVoiceMessage(name))
        // The recorder closed; the text typed is still in the composer; the room shows a voice message.
        compose.onNodeWithText("Ready to record").assertDoesNotExist()
        ui.waitFor("half a thought")
        ui.waitFor(hasContentDescription("Play Voice message"))
    }

    @Test fun `Cancel throws the recording away and sends nothing`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("voice-${uniq()}") }
        ui.signedIn(a)
        ui.openRoom(room.name)
        openRecorder()
        compose.onNodeWithContentDescription("Start recording").performClick()
        compose.mainClock.advanceTimeBy(1_500)
        compose.onNodeWithContentDescription("Cancel").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Ready to record").assertDoesNotExist()
        compose.onNodeWithText("Recording").assertDoesNotExist()
        val fake = made.single()
        assertEquals("released", fake.state)
        assertFalse(fake.file!!.exists())
        Thread.sleep(500)
        assertTrue(runBlocking { a.api.page(Pages.latest(room.id)) }.none { it.files.isNotEmpty() })
    }

    @Test fun `a refused microphone says how to allow it`() {
        shadowOf(app).denyPermissions(android.Manifest.permission.RECORD_AUDIO)
        val a = newUser()
        val room = runBlocking { a.api.createRoom("voice-${uniq()}") }
        ui.signedIn(a)
        ui.openRoom(room.name)
        openRecorder()
        compose.onNodeWithContentDescription("Start recording").performClick()
        ui.waitFor("Waiting for the microphone")
        // The permission dialog is the system's: Robolectric records the request, and the test refuses it.
        compose.runOnIdle {
            val activity = androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry.getInstance()
                .getActivitiesInStage(androidx.test.runner.lifecycle.Stage.RESUMED).single()
            val asked = shadowOf(activity).lastRequestedPermission
            assertEquals(listOf(android.Manifest.permission.RECORD_AUDIO), asked.requestedPermissions.toList())
            activity.onRequestPermissionsResult(asked.requestCode, asked.requestedPermissions, intArrayOf(android.content.pm.PackageManager.PERMISSION_DENIED))
        }
        ui.waitFor("Allow it in the app's settings")
        compose.onNodeWithText("Open settings").assertExists()
        compose.onNodeWithContentDescription("Send voice message").assertIsNotEnabled()
    }

    @Test fun `a voice message's player is called Voice message, other audio keeps its name`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("voice-${uniq()}") }
        val bytes = ByteArray(64)
        runBlocking {
            a.api.send(NewMessage(newId(), room.id, "", files = listOf(UploadFile("Voice message.ogg", "audio/ogg", bytes.toRequestBody("audio/ogg".toMediaType())))))
            a.api.send(NewMessage(newId(), room.id, "", files = listOf(UploadFile("song.ogg", "audio/ogg", bytes.toRequestBody("audio/ogg".toMediaType())))))
        }
        ui.signedIn(a)
        ui.openRoom(room.name)
        ui.waitFor(hasContentDescription("Play Voice message"))
        ui.waitFor(hasContentDescription("Download Voice message"))
        ui.waitFor(hasContentDescription("Play song.ogg"))
    }
}
