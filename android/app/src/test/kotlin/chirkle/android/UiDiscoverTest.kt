package chirkle.android

import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import chirkle.android.data.pb.UploadFile
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// Discover collections (DESIGN.md §46, ANDROID.md §105): the compass in Collections' heading, the search, Follow and
// Following, your own without Follow; the web's tests/component/views/groups.test.ts "Discover".
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiDiscoverTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    @After fun tearDown() = ui.stop()

    /** A 1×1 PNG. */
    private val png = byteArrayOf(
        -119, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, -60, -119, 0, 0, 0, 13, 73,
        68, 65, 84, 120, -38, 99, -8, -1, -1, 63, 0, 5, -2, 2, -2, -89, 53, -127, -124, 0, 0, 0, 0, 73, 69, 78, 68, -82, 66, 96, -126,
    )

    private fun dot() = UploadFile("dot.png", "image/png", png.toRequestBody("image/png".toMediaType()))

    private fun openDiscover() {
        ui.reveal(hasContentDescription("Discover collections"))
        compose.onNodeWithContentDescription("Discover collections").performClick()
        ui.waitFor("Public collections from everyone here")
    }

    private fun search(text: String) {
        compose.onNode(hasSetTextAction()).performTextClearance()
        compose.onNode(hasSetTextAction()).performTextInput(text)
    }

    @Test fun `the compass opens Discover, a search finds a collection, Follow puts it in Collections`() {
        val a = newUser()
        val b = newUser()
        val tag = uniq()
        val name = "Birds $tag"
        runBlocking {
            val id = b.api.createCollection(name, true)
            b.api.uploadItem(id, dot())
            // An empty one isn't listed: nothing to discover.
            b.api.createCollection("Empty $tag", true)
        }
        ui.signedIn(a)
        openDiscover()
        search(tag)
        ui.waitFor(hasText(name), merged = true)
        ui.waitFor(hasText("${b.user.name} · 1 item"), merged = true)
        compose.onNodeWithText("Empty $tag").assertDoesNotExist()

        compose.onNodeWithContentDescription("Follow $name").performClick()
        ui.until { a.api.collections().subs.any { it.name == name } }
        ui.waitFor(hasContentDescription("Following $name"))

        // Following lists it, and counts it.
        compose.onNodeWithText("Following 1").performClick()
        ui.waitFor(hasText(name), merged = true)

        // Back in the list, it is in Collections.
        compose.onNodeWithContentDescription("Back to the rooms").performClick()
        ui.reveal(hasText(name))

        // Unfollowed from Discover: gone from your follows.
        openDiscover()
        search(tag)
        ui.waitFor(hasContentDescription("Following $name"))
        compose.onNodeWithContentDescription("Following $name").performClick()
        ui.until { a.api.collections().subs.none { it.name == name } }
    }

    @Test fun `your own shows as yours without Follow, and a search with no match says so`() {
        val a = newUser()
        val tag = uniq()
        val name = "Mine $tag"
        runBlocking {
            val id = a.api.createCollection(name, true)
            a.api.uploadItem(id, dot())
        }
        ui.signedIn(a)
        openDiscover()
        search(tag)
        ui.waitFor(hasText("You · 1 item"), merged = true)
        compose.onNodeWithContentDescription("Follow $name").assertDoesNotExist()

        search("nothing-$tag")
        ui.waitFor("No public collection matches “nothing-$tag”.")
    }
}
