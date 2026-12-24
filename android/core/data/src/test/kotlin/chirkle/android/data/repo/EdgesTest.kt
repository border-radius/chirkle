package chirkle.android.data.repo

import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.PageKind
import chirkle.android.data.lib.Side
import chirkle.android.data.lib.newId
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import chirkle.android.data.testing.closeServices
import chirkle.android.data.testing.eventually
import chirkle.android.data.testing.services
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

// The web's reconnect.spec.ts and history.spec.ts at the room controller: what realtime missed while it was down
// appears in order once it is back; the history pages back to the first message and returns to live.
@RunWith(RobolectricTestRunner::class)
class EdgesTest {
    @After fun tearDown() = closeServices()

    @Test fun `after a dropped connection, everything missed appears in order once it reconnects (reconnect spec)`() = runBlocking {
        val a = newUser()
        val b = newUser()
        val room = a.api.createRoom("rc-${uniq()}")
        b.api.send(NewMessage(newId(), room.id, "before"))
        val s = services(a)
        val c = s.openRoom(room.id)
        eventually(what = "ready") { c.state.value.phase == Phase.Ready && c.state.value.items.any { it.text == "before" } }
        a.api.pb.realtime.pause()
        eventually(what = "down") { !a.api.pb.realtime.isConnected }
        val missed = (1..5).map { "missed $it" }
        for (t in missed) b.api.send(NewMessage(newId(), room.id, t))
        a.api.pb.realtime.resume()
        eventually(what = "gap filled") { c.state.value.items.map { it.text }.containsAll(missed) }
        assertEquals(listOf("before") + missed, c.state.value.items.map { it.text })
        // And live again after it.
        b.api.send(NewMessage(newId(), room.id, "after"))
        eventually(what = "live") { c.state.value.items.lastOrNull()?.text == "after" }
        c.close()
    }

    /** What becomes of a request for the messages after one (a reconnect's): null leaves it alone. */
    @Volatile private var newer: (okhttp3.Interceptor.Chain) -> okhttp3.Response? = { null }
    private val http = chirkle.android.data.testing.TestServer.http.newBuilder()
        .addInterceptor { c -> (if (c.request().url.queryParameter("kind") == "newer") newer(c) else null) ?: c.proceed(c.request()) }
        .build()

    @Test fun `what a reconnect couldn't fetch isn't skipped by what comes next (QA BUG-326)`() = runBlocking {
        val a = newUser()
        val b = newUser()
        val room = a.api.createRoom("rf-${uniq()}")
        b.api.send(NewMessage(newId(), room.id, "before"))
        val s = services(a, http = http)
        val c = s.openRoom(room.id)
        eventually(what = "ready") { c.state.value.phase == Phase.Ready && c.state.value.items.any { it.text == "before" } }
        s.api.pb.realtime.pause()
        eventually(what = "down") { !s.api.pb.realtime.isConnected }
        b.api.send(NewMessage(newId(), room.id, "missed"))
        val failed = java.util.concurrent.CountDownLatch(1)
        newer = {
            newer = { null }
            failed.countDown()
            throw java.io.IOException("offline")
        }
        s.api.pb.realtime.resume()
        eventually(what = "the fetch failed") { failed.count == 0L }
        kotlinx.coroutines.delay(200)
        b.api.send(NewMessage(newId(), room.id, "next"))
        kotlinx.coroutines.delay(500)
        assertEquals(listOf("before"), c.state.value.items.map { it.text })
        c.loadEdge(Side.Bottom)
        eventually(what = "all of it") { c.state.value.items.map { it.text } == listOf("before", "missed", "next") }
        c.close()
    }

    @Test fun `a message that comes while many missed ones are fetched leaves no gap (QA BUG-326)`() = runBlocking {
        val a = newUser()
        val b = newUser()
        val room = a.api.createRoom("rg-${uniq()}")
        b.api.send(NewMessage(newId(), room.id, "before"))
        val s = services(a, http = http)
        val c = s.openRoom(room.id)
        eventually(what = "ready") { c.state.value.phase == Phase.Ready && c.state.value.items.any { it.text == "before" } }
        s.api.pb.realtime.pause()
        eventually(what = "down") { !s.api.pb.realtime.isConnected }
        val missed = (1..60).map { "missed $it" }
        for (t in missed) b.api.send(NewMessage(newId(), room.id, t))
        val read = java.util.concurrent.CountDownLatch(1)
        val let = java.util.concurrent.CountDownLatch(1)
        newer = { chain ->
            newer = { null }
            chain.proceed(chain.request()).also {
                read.countDown()
                let.await(30, java.util.concurrent.TimeUnit.SECONDS)
            }
        }
        s.api.pb.realtime.resume()
        eventually(what = "the first page read") { read.count == 0L }
        b.api.send(NewMessage(newId(), room.id, "live"))
        eventually(what = "live") { c.state.value.items.lastOrNull()?.text == "live" }
        let.countDown()
        eventually(what = "no gap") { c.state.value.items.map { it.text } == listOf("before") + missed + "live" }
        c.close()
    }

    @Test fun `scrolls back through the history to the first message, then returns to live (history spec)`() = runBlocking {
        val a = newUser()
        val room = a.api.createRoom("hs-${uniq()}")
        val sent = (1..260).map { a.api.send(NewMessage(newId(), room.id, "h$it")) }
        val s = services(a)
        val c = s.openRoom(room.id)
        eventually(what = "ready") { c.state.value.phase == Phase.Ready }
        // The list nearing its top asks for the edge, again and again, as RoomScreen does.
        eventually(ms = 60_000, what = "the first message") {
            if (c.state.value.hasOlder) c.loadEdge(Side.Top)
            !c.state.value.hasOlder && c.state.value.items.firstOrNull()?.id == sent.first().id
        }
        // Back to live: the latest page, in order.
        c.jump(PageKind.Latest)
        eventually(what = "latest") { c.state.value.items.lastOrNull()?.id == sent.last().id && !c.state.value.hasNewer }
        val texts = c.state.value.items.map { it.text }
        assertEquals("in order", texts, texts.sortedBy { it.drop(1).toInt() })
        assertFalse(c.state.value.hasNewer)
        c.close()
    }
}
