package chirkle.android

import androidx.compose.runtime.collectAsState
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.geometry.Offset
import chirkle.android.data.api.NewMessage
import chirkle.android.data.lib.Pages
import chirkle.android.data.lib.newId
import chirkle.android.data.lib.searchQuery
import chirkle.android.data.model.Visibility
import chirkle.android.data.testing.TestServer
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// The parity scenarios of tests/e2e on the app's screens (android/PARITY.md), on Robolectric against a real PocketBase.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiFeaturesTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    @After fun tearDown() = ui.stop()

    private fun openRoom(name: String) {
        ui.openRoom(name)
        ui.waitFor("Beginning of #$name")
    }

    private fun longPress(text: String) {
        ui.waitFor(text)
        compose.onNodeWithText(text).performTouchInput { longClick() }
    }

    private fun type(text: String) = compose.onNode(hasContentDescription("Message")).performTextInput(text)

    private fun send() = compose.onNodeWithContentDescription("Send").performClick()

    @Test fun `a message sent at the bottom of a full room shows whole, above the composer`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("fu-${uniq()}") }
        runBlocking {
            val last = (1..12).map { b.api.send(NewMessage(newId(), room.id, "filler $it")) }.last()
            a.api.markRead(room.id, last.created) // read: the room opens at the bottom, not at the first unread one
        }
        ui.signedIn(a)
        ui.openRoom(room.name)
        ui.waitFor("filler 12")
        type("line one\nline two\nline three\nline four")
        send()
        ui.waitFor("line four")
        repeat(10) { ui.pump() }
        // Before the fix the list kept its old bottom row in place: the new message sat under the composer.
        val sent = compose.onNodeWithText("line four", substring = true).fetchSemanticsNode().boundsInRoot
        val composer = compose.onNode(hasContentDescription("Message")).fetchSemanticsNode().boundsInRoot
        assertTrue("the message ends at ${sent.bottom}, the composer starts at ${composer.top}", sent.bottom <= composer.top)
        assertTrue(compose.onAllNodes(hasContentDescription("Jump to latest", substring = true)).fetchSemanticsNodes().isEmpty())
    }

    @Test fun `replies quote the message (replies spec)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("rp-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), room.id, "the question")) }
        ui.signedIn(a)
        openRoom(room.name)
        longPress("the question")
        ui.waitFor("Reply")
        compose.onNodeWithText("Reply").performClick()
        ui.waitFor("Replying to ${a.user.name}")
        type("the answer")
        send()
        ui.until { a.api.page(Pages.latest(room.id)).any { it.text == "the answer" && it.replyTo.isNotEmpty() } }
        ui.waitFor(hasContentDescription("Quoting ${a.user.name}: the question", substring = true))
    }

    @Test fun `a quote of an original outside the window shows the original (QA BUG-294)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("rf-${uniq()}") }
        // 100 tall messages; the room opens at the latest page (51–100). The original, 30, is outside it, and the
        // window around it (1–79) shares 51–79 with it: the case where the list kept another message in view.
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
        val list = compose.onNode(hasContentDescription("Messages")).fetchSemanticsNode().boundsInRoot
        val shown = compose.onAllNodes(hasText("m030", substring = true), useUnmergedTree = true).fetchSemanticsNodes()
            .map { it.boundsInRoot }.filter { it.top < list.bottom && it.bottom > list.top }
        // The quote is gone (the reply is far below); only the original itself can show m030.
        assertTrue("m030 isn't on screen (the list spans ${list.top}..${list.bottom})", shown.isNotEmpty())
    }

    @Test fun `swiping the room to the right goes back to the rooms, a short swipe stays`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("sb-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), room.id, "swipe me")) }
        ui.signedIn(a)
        openRoom(room.name)
        ui.waitFor("swipe me")
        val messages = compose.onNode(hasContentDescription("Messages"))
        // A short, slow drag springs back: the room stays, and no longer replies to the message.
        messages.performTouchInput { swipe(centerLeft + Offset(width * 0.1f, 0f), center + Offset(-width * 0.25f, 0f), durationMillis = 600) }
        repeat(5) { ui.pump() }
        compose.onNodeWithContentDescription("Back to rooms").assertExists()
        assertTrue(compose.onAllNodes(hasText("Replying to", substring = true)).fetchSemanticsNodes().isEmpty())
        messages.performTouchInput { swipeRight(startX = width * 0.1f, endX = width * 0.9f) }
        ui.waitGone("swipe me")
        ui.showRoom(room.name)
    }

    @Test fun `quotes and the reply bar follow the original's edits and delete (QA BUG-181, BUG-182)`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("rf-${uniq()}") }
        val original = runBlocking { b.api.send(NewMessage(newId(), room.id, "the plan")) }
        runBlocking { b.api.send(NewMessage(newId(), room.id, "a reply to it", replyTo = original.id)) }
        ui.signedIn(a)
        openRoom(room.name)
        ui.waitFor("a reply to it")
        compose.onNode(hasText("the plan") and SemanticsMatcher.keyIsDefined(SemanticsActions.OnLongClick)).performTouchInput { longClick() }
        compose.onNodeWithText("Reply").performClick()
        ui.waitFor("Replying to ${b.user.name}")
        runBlocking { b.api.edit(original.id, "the new plan") }
        ui.waitFor(hasContentDescription("Quoting ${b.user.name}: the new plan", substring = true))
        ui.until { compose.onAllNodes(hasText("the plan")).fetchSemanticsNodes().isEmpty() } // in the bar too
        runBlocking { b.api.softDelete(original.id) }
        ui.until { compose.onAllNodes(hasText("Replying to", substring = true)).fetchSemanticsNodes().isEmpty() }
        ui.waitFor(hasContentDescription("Quoting ${b.user.name}: Message deleted", substring = true))
    }

    @Test fun `edits show as edited (edit spec)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("ed-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), room.id, "frist")) }
        ui.signedIn(a)
        openRoom(room.name)
        longPress("frist")
        compose.onNodeWithText("Edit").performClick()
        ui.waitFor("Edit message")
        // The box is focused once the sheet has gone (QA BUG-296); with no hardware keyboard the bar shows the message,
        // not "Enter to save · Esc to cancel" (QA BUG-297).
        compose.waitUntil(5_000) { runCatching { compose.onNode(hasContentDescription("Message")).assertIsFocused() }.isSuccess }
        compose.onNodeWithText("Enter to save · Esc to cancel").assertDoesNotExist()
        compose.onNode(hasContentDescription("Message")).performTextClearance()
        type("first")
        compose.onNodeWithContentDescription("Save").performClick()
        ui.waitFor("(edited)")
        ui.until { a.api.page(Pages.latest(room.id)).single().let { it.text == "first" && it.editedAt.isNotEmpty() } }
    }

    @Test fun `quick reactions count (reactions spec)`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("re-${uniq()}") }
        val m = runBlocking { b.api.send(NewMessage(newId(), room.id, "react to me")) }
        ui.signedIn(a)
        openRoom(room.name)
        longPress("react to me")
        compose.onNodeWithContentDescription("React with 👍").performClick()
        ui.waitFor(hasContentDescription("You reacted with 👍"))
        ui.until { a.api.getMessage(m.id).reactions.singleOrNull()?.users == listOf(a.user.id) }
    }

    @Test fun `a message that came while the app was in the background is read once you are back (QA BUG-157)`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("bg-${uniq()}") }
        ui.signedIn(a)
        ui.accounts!!.setVisible(true)
        openRoom(room.name)
        ui.accounts!!.setVisible(false)
        val m = runBlocking { b.api.send(NewMessage(newId(), room.id, "while you were away")) }
        ui.waitFor("while you were away") // realtime stays up for a while in the background
        ui.accounts!!.setVisible(true)
        ui.until { (a.api.readPositions(listOf(room.id))[room.id] ?: "") >= m.created }
    }

    @Test fun `a message's menu closes when its author deletes it meanwhile (QA BUG-156)`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("md-${uniq()}") }
        val m = runBlocking { b.api.send(NewMessage(newId(), room.id, "soon gone")) }
        ui.signedIn(a)
        openRoom(room.name)
        longPress("soon gone")
        ui.waitFor(hasContentDescription("React with 👍"))
        runBlocking { b.api.softDelete(m.id) }
        ui.waitFor("Message deleted")
        ui.until { compose.onAllNodes(hasContentDescription("React with 👍")).fetchSemanticsNodes().isEmpty() }
    }

    @Test fun `deleting asks first, then shows the message as deleted (edit spec)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("de-${uniq()}") }
        val m = runBlocking { a.api.send(NewMessage(newId(), room.id, "oops")) }
        ui.signedIn(a)
        openRoom(room.name)
        longPress("oops")
        compose.onNodeWithText("Delete").performClick()
        ui.waitFor("Delete this message?")
        compose.onNodeWithText("Delete").performClick() // the dialog's: the sheet is gone
        ui.waitFor("Message deleted")
        ui.until { a.api.getMessage(m.id).deleted }
    }

    @Test fun `search finds messages and goes to one far back (search spec)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("se-${uniq()}") }
        runBlocking {
            a.api.send(NewMessage(newId(), room.id, "Needle number one"))
            repeat(60) { a.api.send(NewMessage(newId(), room.id, "filler $it")) }
        }
        ui.signedIn(a)
        ui.showRoom(room.name)
        compose.onNodeWithText(room.name).performClick()
        ui.waitFor("filler 59")
        compose.onNodeWithContentDescription("Search messages").performClick()
        compose.onNode(hasSetTextAction() and hasContentDescription("Search messages")).performTextInput("NEEDLE")
        ui.waitFor("1 message found.")
        compose.onAllNodes(hasText("number one", substring = true))[0].performClick()
        compose.onNodeWithContentDescription("Close search").performClick()
        ui.waitFor("Needle number one")
    }

    @Test fun `too many searches says so, not to check the connection (QA SEC-4)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("sl-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), room.id, "Needle")) }
        TestServer.admin("PATCH", "/api/settings", """{"rateLimits":{"enabled":true}}""")
        try {
            // The server's 20 searches at once, used up.
            runBlocking { repeat(20) { a.api.page(searchQuery(room.id, listOf("needle"))) } }
            ui.signedIn(a)
            ui.showRoom(room.name)
            compose.onNodeWithText(room.name).performClick()
            ui.waitFor("Needle")
            compose.onNodeWithContentDescription("Search messages").performClick()
            compose.onNode(hasSetTextAction() and hasContentDescription("Search messages")).performTextInput("NEEDLE")
            ui.waitFor("Too many attempts. Wait a few seconds and try again.")
        } finally {
            TestServer.admin("PATCH", "/api/settings", """{"rateLimits":{"enabled":false}}""")
        }
    }

    @Test fun `a message gone to shows whole, though the messages after it are tall`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("tg-${uniq()}") }
        val tall = (1..30).joinToString("\n") { "line $it" }
        runBlocking {
            a.api.send(NewMessage(newId(), room.id, "Needle here"))
            repeat(2) { a.api.send(NewMessage(newId(), room.id, "tall $it\n$tall")) }
            repeat(40) { a.api.send(NewMessage(newId(), room.id, "filler $it")) }
        }
        ui.signedIn(a)
        ui.showRoom(room.name)
        compose.onNodeWithText(room.name).performClick()
        ui.waitFor("filler 39")
        compose.onNodeWithContentDescription("Search messages").performClick()
        compose.onNode(hasSetTextAction() and hasContentDescription("Search messages")).performTextInput("NEEDLE")
        ui.waitFor("1 message found.")
        compose.onAllNodes(hasText("Needle here"))[0].performClick()
        ui.waitGone("1 message found.")
        repeat(10) { ui.pump() }
        // Before the fix the two rows after it were put at the bottom: taller than the list, they pushed it off the top.
        val target = compose.onNodeWithText("Needle here").fetchSemanticsNode().boundsInRoot
        val list = compose.onNodeWithContentDescription("Messages").fetchSemanticsNode().boundsInRoot
        val composer = compose.onNode(hasContentDescription("Message")).fetchSemanticsNode().boundsInRoot
        assertTrue("the message is at ${target.top}..${target.bottom}, the list ${list.top}..${composer.top}", target.top >= list.top && target.bottom <= composer.top)
    }

    @Test fun `a new DM opens from the people search (dm spec)`() {
        val a = newUser()
        val b = newUser("bo-${uniq()}")
        ui.signedIn(a)
        ui.waitFor("Rooms")
        ui.reveal(hasContentDescription("New direct message"))
        compose.onNodeWithContentDescription("New direct message").performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnClick)
        compose.onNode(hasSetTextAction()).performTextInput(b.user.name.take(6))
        ui.waitFor(b.user.name)
        compose.onAllNodes(hasText(b.user.name))[0].performClick()
        ui.waitFor("Beginning of your conversation with ${b.user.name}")
        type("hi bo")
        send()
        ui.until { b.api.listRooms().any { it.isDm && a.user.id in it.members } }
    }

    @Test fun `Done in the people search opens a DM with the first person found (QA BUG-272)`() {
        val a = newUser()
        val b = newUser("dn-${uniq()}")
        ui.signedIn(a)
        ui.waitFor("Rooms")
        ui.reveal(hasContentDescription("New direct message"))
        compose.onNodeWithContentDescription("New direct message").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNode(hasSetTextAction()).performTextInput(b.user.name)
        // The result row, not the field holding the same text.
        ui.waitFor(hasText(b.user.name) and hasClickAction() and !hasSetTextAction(), merged = true)
        compose.onNode(hasSetTextAction()).performImeAction()
        ui.waitFor("Beginning of your conversation with ${b.user.name}")
    }

    @Test fun `a public room's menu has no Members for anyone but its creator, a private one's counts them (QA BUG-274)`() {
        val a = newUser()
        val b = newUser()
        val public = runBlocking { b.api.createRoom("pm-${uniq()}") }
        val private = runBlocking { b.api.createRoom("pv-${uniq()}", Visibility.Private).also { b.api.setAccess(it.id, Visibility.Private, listOf(b.user.id, a.user.id)) } }
        ui.signedIn(a)
        openRoom(public.name)
        compose.onNodeWithContentDescription("Room actions").performClick()
        ui.waitFor("Jump to beginning")
        assertTrue(compose.onAllNodes(hasText("Members", substring = true)).fetchSemanticsNodes().isEmpty())
        assertTrue(compose.onAllNodes(hasText("Room access", substring = true)).fetchSemanticsNodes().isEmpty())
        compose.onNodeWithText("Jump to beginning").performClick()
        compose.onNodeWithContentDescription("Back to rooms").performClick()
        openRoom(private.name)
        compose.onNodeWithContentDescription("Room actions").performClick()
        ui.waitFor("Members (2)")
    }

    @Test fun `hiding a room moves it under Hidden (hide spec)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("hi-${uniq()}") }
        ui.signedIn(a)
        ui.showRoom(room.name)
        // A long press opens the row's menu (no ⋮ in Rooms, QA BUG-196); its action, not a gesture: scrolled to the bottom
        // edge, the row can be cut off.
        compose.onNode(hasText(room.name) and hasClickAction()).performSemanticsAction(androidx.compose.ui.semantics.SemanticsActions.OnLongClick)
        ui.waitFor("Hide")
        compose.onNodeWithText("Hide").performClick()
        // Not the count: archived public rooms of other tests on the shared server are listed there too.
        ui.reveal(hasContentDescription("Hidden & archived (", substring = true))
        ui.until { a.api.listHidden().any { it.room == room.id } }
    }

    @Test fun `an archived room is read-only (archive spec)`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("ar-${uniq()}") }
        ui.signedIn(a)
        openRoom(room.name)
        compose.onNodeWithContentDescription("Room actions").performClick()
        compose.onNodeWithText("Archive room").performClick()
        ui.waitFor("It becomes read-only for everyone.")
        compose.onNodeWithText("Archive").performClick() // the dialog's: the menu is gone
        ui.waitFor("This room is archived. History is read-only.")
        ui.until { a.api.getRoom(room.id).archived }
    }

    @Test fun `room access makes a room private with its members (room_access spec)`() {
        val a = newUser()
        val b = newUser("mem-${uniq()}")
        val room = runBlocking { a.api.createRoom("ac-${uniq()}") }
        ui.signedIn(a)
        openRoom(room.name)
        compose.onNodeWithContentDescription("Room actions").performClick()
        compose.onNodeWithText("Room access…").performClick()
        ui.waitFor("Who can see #${room.name}?")
        compose.onNodeWithText("Private").performClick()
        ui.waitFor("Only you and the people you add will see this room.")
        compose.onNodeWithText("+ Add people").performClick()
        compose.onNode(hasSetTextAction()).performTextInput(b.user.name)
        // The result, not the search field (which holds the name typed).
        val result = hasText(b.user.name) and androidx.compose.ui.test.hasClickAction() and !hasSetTextAction()
        ui.waitFor(result, merged = true)
        compose.onNode(result).performClick()
        compose.onNodeWithText("Done").performClick()
        compose.onNodeWithText("Save").performClick()
        ui.until { a.api.getRoom(room.id).let { it.visibility == Visibility.Private && b.user.id in it.members } }
        assertTrue(runBlocking { b.api.listRooms().any { it.id == room.id } })
    }

    @Test fun `renaming yourself is saved (accounts spec)`() {
        val a = newUser()
        ui.signedIn(a)
        ui.waitFor(hasContentDescription("Saved messages"))
        ui.openProfile()
        ui.waitFor("Your profile")
        val name = "renamed-${uniq()}"
        compose.onNode(hasSetTextAction() and hasText(a.user.name)).performTextClearance()
        compose.onNode(hasSetTextAction() and hasText("Display name")).performTextInput(name)
        compose.onAllNodes(hasText("Save"))[0].performClick()
        ui.waitFor("Saved.")
        ui.until { a.api.usersById(listOf(a.user.id)).single().name == name }
    }

    @Test fun `your data is prepared in the background, then offered to download (§43)`() {
        val a = newUser()
        ui.signedIn(a)
        ui.waitFor(hasContentDescription("Saved messages"))
        ui.openProfile()
        ui.waitFor("Your profile")
        compose.onNodeWithText("Prepare my data").performScrollTo().performClick()
        ui.waitFor("Preparing your data")
        TestServer.admin("POST", "/api/account/tick", "{}") // the worker, now
        ui.waitFor("Ready: ")
        compose.onNodeWithText("Download").performScrollTo().assertExists()
        compose.onNodeWithText("Prepare again").performScrollTo().assertExists()
        // Again within 10 minutes: the same one, and the screen says why nothing new is made (QA BUG-283).
        compose.onNodeWithText("Prepare again").performScrollTo().performClick()
        ui.waitFor("so this one is still the newest")
    }

    @Test fun `deleting your account asks your password, then logs you out (§43)`() {
        val a = newUser()
        ui.signedIn(a)
        ui.waitFor(hasContentDescription("Saved messages"))
        ui.openProfile()
        ui.waitFor("Your profile")
        compose.onNodeWithText("Delete my account").performScrollTo().performClick()
        ui.waitFor("Choose whether your messages stay or go.")
        compose.onNodeWithText("Delete my messages too").performScrollTo().performClick()
        compose.onNode(hasSetTextAction() and hasText("Your password")).performScrollTo().performTextInput("not-my-password")
        compose.onNodeWithText("Delete my account").performScrollTo().performClick()
        ui.waitFor("That isn't your password.")
        compose.onNode(hasSetTextAction() and hasText("Your password")).performTextClearance()
        compose.onNode(hasSetTextAction() and hasText("Your password")).performTextInput(TestServer.PASSWORD)
        compose.onNodeWithText("Delete my account").performScrollTo().performClick()
        ui.until { ui.services?.store?.get()?.user == null }
        assertTrue(runCatching { runBlocking { TestServer.client().logIn(a.email, TestServer.PASSWORD) } }.isFailure)
    }

    @Test fun `signing up logs you in (signup spec)`() {
        ui.start()
        ui.waitFor("Just looking? Read the Open Air rooms")
        compose.onNodeWithText("Sign up").performClick()
        val name = "new-${uniq()}"
        compose.onNode(hasSetTextAction() and hasText("Display name")).performTextInput(name)
        compose.onNode(hasSetTextAction() and hasText("Email")).performTextInput("$name@test.local")
        // Over PocketBase's 71 bytes (40 Cyrillic letters are 80): said before asking it, which wouldn't say why (QA BUG-267).
        compose.onNode(hasSetTextAction() and hasText("Password")).performTextInput("ж".repeat(40))
        compose.onAllNodes(hasText("Sign up"))[1].performScrollTo().performClick()
        ui.waitFor("Use at most 71 characters")
        compose.onNode(hasSetTextAction() and hasText("Password")).performTextClearance()
        compose.onNode(hasSetTextAction() and hasText("Password")).performTextInput(TestServer.PASSWORD)
        compose.onAllNodes(hasText("Sign up"))[1].performScrollTo().performClick()
        ui.waitFor("Rooms")
        assertEquals(name, ui.services!!.store.get().user?.name)
    }

    @Test fun `messages are forwarded with who first wrote them (forward spec)`() {
        val a = newUser()
        val b = newUser()
        val from = runBlocking { a.api.createRoom("fw-${uniq()}") }
        val to = runBlocking { a.api.createRoom("fwto-${uniq()}") }
        runBlocking { b.api.send(NewMessage(newId(), from.id, "pass it on")) }
        ui.signedIn(a)
        openRoom(from.name)
        longPress("pass it on")
        compose.onNodeWithText("Forward").performClick()
        ui.waitFor("Forward message")
        // The picker lists every room of the shared test server: narrowed, so the target is composed (lazy list).
        compose.onNodeWithContentDescription("Search rooms and people").performTextInput(to.name)
        ui.waitFor("#${to.name}")
        compose.onNodeWithText("#${to.name}").performClick()
        ui.waitFor("Message forwarded.")
        ui.until { a.api.page(Pages.latest(to.id)).singleOrNull()?.forwardedFrom == b.user.id }
    }

    @Test fun `the forward picker searches rooms and finds people with no DM yet (forward spec)`() {
        val a = newUser()
        val b = newUser()
        val from = runBlocking { a.api.createRoom("fs-${uniq()}") }
        val other = runBlocking { a.api.createRoom("fsother-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), from.id, "find them")) }
        ui.signedIn(a)
        openRoom(from.name)
        longPress("find them")
        compose.onNodeWithText("Forward").performClick()
        ui.waitFor("Forward message")
        // Brought into view: with the whole suite's public rooms on the shared server, a room just made (no messages)
        // is listed below the rows the lazy list composes (QA pass 39: waited 15 s for it there).
        ui.reveal(hasText("#${other.name}"))
        // Rooms narrow as you type; the person comes from the server.
        compose.onNodeWithContentDescription("Search rooms and people").performTextInput(b.user.name.uppercase())
        ui.waitGone("#${other.name}")
        ui.waitFor(b.user.name)
        compose.onNodeWithText(b.user.name).performClick()
        ui.waitFor("Message forwarded.")
        val dm = runBlocking { a.api.listRooms() }.single { it.isDm && b.user.id in it.members }
        ui.until { a.api.page(Pages.latest(dm.id)).singleOrNull()?.forwardedFrom == a.user.id }
    }

    @Test fun `saved messages come first in the forward picker, also before they exist, and keep what is forwarded (§16_8)`() {
        val a = newUser()
        val from = runBlocking { a.api.createRoom("fsv-${uniq()}") }
        runBlocking { a.api.send(NewMessage(newId(), from.id, "keep this")) }
        ui.signedIn(a)
        openRoom(from.name)
        longPress("keep this")
        compose.onNodeWithText("Forward").performClick()
        ui.waitFor("Forward message")
        compose.onNodeWithContentDescription("Search rooms and people").performTextInput("saved")
        ui.waitFor("Saved messages")
        compose.onNodeWithText("Saved messages").performClick()
        ui.waitFor("Saved to your saved messages.")
        val saved = runBlocking { a.api.listRooms() }.single { it.isDm && it.members == listOf(a.user.id) }
        ui.until { a.api.page(Pages.latest(saved.id)).singleOrNull()?.text == "keep this" }
    }

    @Test fun `your avatar opens your saved messages, whose menu has Profile settings and no way to close them (§16_8)`() {
        val a = newUser()
        ui.signedIn(a)
        ui.waitFor(hasContentDescription("Saved messages"))
        compose.onNodeWithContentDescription("Saved messages").performClick()
        ui.waitFor("Beginning of your saved messages")
        compose.onNodeWithContentDescription("Room actions").performClick()
        ui.waitFor("Profile settings")
        compose.onNodeWithText("Jump to beginning").assertExists()
        compose.onNodeWithText("Close conversation").assertDoesNotExist()
        compose.onNodeWithText("Hide room").assertDoesNotExist()
        compose.onNodeWithText("Profile settings").performClick()
        ui.waitFor("Your profile")
        val saved = runBlocking { a.api.listRooms() }.single { it.isDm && it.members == listOf(a.user.id) }
        assertEquals(saved.id, ui.services!!.store.get().rooms[saved.id]?.id)
    }

    @Test fun `a picture that doesn't load shows the initials (QA BUG-302)`() {
        val u = newUser()
        val a = chirkle.android.data.repo.Accounts(
            chirkle.android.data.testing.MemoryAccountEnv(listOf(TestServer.url to u.api.pb.authStore.session.value)),
            okhttp3.OkHttpClient(), kotlinx.coroutines.Dispatchers.Main.immediate, TestServer.url, allowHttp = true,
        )
        a.scope.launch { a.start() }
        // A file the server doesn't have: its thumbnail answers 404.
        val gone = chirkle.android.data.model.User(id = u.user.id, name = "Zed Quill", avatar = "gone_0123456789.png")
        compose.setContent {
            val services = a.active.collectAsState().value
            if (services != null) {
                androidx.compose.runtime.CompositionLocalProvider(chirkle.android.ui.LocalServices provides services) {
                    chirkle.android.ui.Avatar(gone, size = androidx.compose.ui.unit.Dp(48f))
                }
            }
        }
        ui.waitFor("ZQ")
        a.scope.launch { a.close() }
    }
}
