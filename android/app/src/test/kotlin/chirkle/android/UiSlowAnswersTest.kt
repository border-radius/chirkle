package chirkle.android

import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.newId
import chirkle.android.data.model.RoomGroup
import chirkle.android.data.model.Visibility
import chirkle.android.data.pb.UploadFile
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// Answers that come late, out of turn or not at all, and changes made meanwhile (QA pass 47): the inbox, a group's
// invite panel, the searches and a collection's page.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiSlowAnswersTest {
    @get:Rule val compose = createComposeRule()

    /** What becomes of a request, by its URL: null leaves it alone. */
    @Volatile private var meddle: (url: String, chain: Interceptor.Chain) -> Response? = { _, _ -> null }
    private val ui = UiHarness(compose, OkHttpClient.Builder().addInterceptor { c -> meddle(c.request().url.toString(), c) ?: c.proceed(c.request()) }.build())

    /** Holds the first request whose URL has [part] once the server has answered it, until [let]. */
    private inner class Held(part: String) {
        val asked = CountDownLatch(1)
        val let = CountDownLatch(1)

        init {
            meddle = { url, c ->
                if (part in url && asked.count > 0) {
                    val res = c.proceed(c.request())
                    asked.countDown()
                    let.await(60, TimeUnit.SECONDS)
                    res
                } else null
            }
        }

        fun waitAsked() = compose.waitUntil(15_000) { ui.pump(); asked.count == 0L }
    }

    private val held = mutableListOf<Held>()
    private fun hold(part: String) = Held(part).also { held += it }

    @After fun tearDown() {
        held.forEach { it.let.countDown() }
        ui.stop()
    }

    private fun shown(text: String) = compose.onAllNodes(hasText(text, substring = true), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun openInbox() {
        ui.waitFor("Mentions & replies")
        compose.onNodeWithText("Mentions & replies").performClick()
    }

    @Test fun `something new keeps every row listed (QA BUG-307)`() {
        val a = newUser()
        val b = newUser("ada-${uniq()}")
        val room = runBlocking { b.api.createRoom("pg-${uniq()}") }
        fun say(text: String) = runBlocking { b.api.send(NewMessage(newId(), room.id, "$text @${a.user.handle}")) }
        for (i in 0 until 33) say("row$i.")
        ui.signedIn(a)
        openInbox()
        ui.waitFor("row32.")
        ui.reveal(hasText("Show older"))
        compose.onNodeWithText("Show older").performClick()
        ui.reveal(hasText("row0.", substring = true))
        say("newest.")
        ui.waitFor("newest.")
        for (i in listOf(5, 3, 2, 1, 0)) ui.reveal(hasText("row$i.", substring = true))
    }

    @Test fun `a row taken away while the first page loads doesn't show (QA BUG-308)`() {
        val a = newUser()
        val b = newUser("ada-${uniq()}")
        val room = runBlocking { b.api.createRoom("ld-${uniq()}") }
        fun say(text: String) = runBlocking { b.api.send(NewMessage(newId(), room.id, "$text @${a.user.handle}")) }
        say("stays.")
        val gone = say("goes.")
        ui.signedIn(a)
        ui.waitFor(hasContentDescription("2 new, from ${b.user.name}"))
        val h = hold("/api/chat/inbox")
        openInbox()
        h.waitAsked()
        repeat(10) { ui.pump() } // the screen's subscription goes in
        Thread.sleep(500)
        runBlocking { b.api.edit(gone.id, "nobody") }
        ui.until { a.api.inbox().items.size == 1 }
        Thread.sleep(500)
        repeat(10) { ui.pump() }
        h.let.countDown()
        ui.waitFor("stays.")
        repeat(10) { ui.pump() }
        assertEquals(false, shown("goes."))
    }

    @Test fun `what comes while the app is away is seen once it is back (QA BUG-320)`() {
        val a = newUser()
        val b = newUser("ada-${uniq()}")
        val room = runBlocking { b.api.createRoom("aw-${uniq()}") }
        fun say(text: String) = runBlocking { b.api.send(NewMessage(newId(), room.id, "$text @${a.user.handle}")) }
        say("before.")
        ui.signedIn(a)
        openInbox()
        ui.waitFor("before.")
        ui.until { a.api.unreadCounts().inbox == 0 }
        ui.services!!.store.update { it.copy(away = true) } // away, with the connection still open
        say("away.")
        ui.waitFor("away.")
        repeat(10) { ui.pump() }
        assertEquals(1, runBlocking { a.api.unreadCounts() }.inbox)
        ui.services!!.store.update { it.copy(away = false) }
        ui.until { a.api.unreadCounts().inbox == 0 }
    }

    @Test fun `an open invite panel follows the group's rooms (QA BUG-311)`() {
        val a = newUser()
        val r1 = runBlocking { a.api.createRoom("p-${uniq()}", Visibility.Private) }
        val r2 = runBlocking { a.api.createRoom("q-${uniq()}", Visibility.Private) }
        val gid = "g${uniq()}"
        val name = "Team ${uniq()}"
        runBlocking { a.api.saveRoomGroups(listOf(RoomGroup(gid, name, listOf(r1.id)))) }
        ui.signedIn(a)
        ui.waitFor(name)
        ui.reveal(hasContentDescription("Group rooms"))
        compose.onNodeWithContentDescription("Group rooms").performClick()
        ui.waitFor("Room groups")
        compose.onNodeWithContentDescription("Invite people to every room in $name").performClick()
        ui.waitFor("Joins #${r1.name}.")
        ui.reveal(hasContentDescription("Move ${r2.name} to"))
        compose.onNodeWithContentDescription("Move ${r2.name} to").performClick()
        val item = hasText(name) and androidx.compose.ui.test.hasAnyAncestor(androidx.compose.ui.test.isPopup())
        ui.waitFor(item)
        compose.onNode(item).performClick()
        ui.until { a.api.roomGroups()?.single()?.rooms?.size == 2 }
        ui.reveal(hasText("Joins #${r1.name} and #${r2.name}."))
    }

    @Test fun `typing on while a search is out isn't said to have failed (QA BUG-321)`() {
        val a = newUser()
        ui.signedIn(a)
        ui.reveal(hasContentDescription("Discover collections"))
        compose.onNodeWithContentDescription("Discover collections").performClick()
        ui.waitFor("Public collections from everyone here")
        val h = hold("q=no")
        compose.onNode(hasSetTextAction()).performTextInput("no")
        h.waitAsked()
        compose.onNode(hasSetTextAction()).performTextInput("ne")
        compose.waitForIdle()
        assertEquals(false, shown("Couldn't load"))
        ui.waitFor("No public collection matches")
    }

    @Test fun `typing on while a people search is out isn't said to have failed (QA BUG-321)`() {
        val a = newUser()
        ui.signedIn(a)
        ui.reveal(hasContentDescription("New direct message"))
        compose.onNodeWithContentDescription("New direct message").performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick)
        ui.waitFor("Type a name.")
        val h = hold("zzz")
        compose.onNode(hasSetTextAction()).performTextInput("zzz")
        h.waitAsked()
        compose.onNode(hasSetTextAction()).performTextInput("yyy")
        compose.waitForIdle()
        assertEquals(false, shown("Couldn't search"))
        ui.waitFor("No one found for “zzzyyy”")
    }

    @Test fun `Search pressed while that search is out finds it (QA BUG-323)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("se-${uniq()}") }
        runBlocking {
            a.api.send(NewMessage(newId(), room.id, "alpha words"))
            a.api.send(NewMessage(newId(), room.id, "alphabet soup"))
        }
        ui.signedIn(a)
        ui.openRoom(room.name)
        compose.onNodeWithContentDescription("Search messages").performClick()
        val field = hasSetTextAction() and hasContentDescription("Search messages")
        compose.onNode(field).performTextInput("alpha")
        ui.waitFor("2 messages found")
        val h = hold("q=alphabet")
        compose.onNode(field).performTextInput("bet")
        h.waitAsked()
        compose.onNode(field).performImeAction()
        ui.waitFor("1 message found")
    }

    /** A 1×1 PNG. */
    private val png = byteArrayOf(
        -119, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, -60, -119, 0, 0, 0, 13, 73,
        68, 65, 84, 120, -38, 99, -8, -1, -1, 63, 0, 5, -2, 2, -2, -89, 53, -127, -124, 0, 0, 0, 0, 73, 69, 78, 68, -82, 66, 96, -126,
    )

    @Test fun `more than a page added to an open collection, and the network gone, doesn't end the app (QA BUG-322)`() {
        val a = newUser()
        val name = "Big ${uniq()}"
        fun dot(n: String) = UploadFile(n, "image/png", png.toRequestBody("image/png".toMediaType()))
        val coll = runBlocking { a.api.createCollection(name, false).also { a.api.uploadItem(it, dot("first.png")) } }
        ui.signedIn(a)
        ui.reveal(hasText(name))
        compose.onNode(hasText(name) and hasClickAction()).performScrollTo().performClick()
        ui.waitFor("1 item")
        val lost = CountDownLatch(1)
        meddle = { url, c ->
            when {
                // What is newer: said to be more than a page of it.
                "collection_items/records" in url && "sort=created" in url -> {
                    val res = c.proceed(c.request())
                    val text = res.body.string()
                    val item = Regex("\"items\":\\[(\\{.*\\})\\]", RegexOption.DOT_MATCHES_ALL).find(text)?.groupValues?.get(1)
                    val many = if (item == null) text else text.replace("[$item]", "[" + List(200) { item }.joinToString(",") + "]")
                    res.newBuilder().body(many.toResponseBody("application/json".toMediaType())).build()
                }
                "collection_items/records" in url && "sort=-created" in url && lost.count > 0 -> {
                    lost.countDown()
                    throw IOException("offline")
                }
                else -> null
            }
        }
        runBlocking { a.api.uploadItem(coll, dot("second.png")) }
        compose.waitUntil(15_000) { ui.pump(); lost.count == 0L }
        repeat(20) { ui.pump() }
        ui.waitFor("2 items")
    }
}
