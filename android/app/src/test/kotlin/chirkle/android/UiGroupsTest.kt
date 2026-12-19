package chirkle.android

import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import chirkle.android.data.model.RoomGroup
import chirkle.android.data.model.Visibility
import chirkle.android.data.testing.TestServer
import chirkle.android.data.testing.TestServer.newUser
import chirkle.android.data.testing.TestServer.uniq
import chirkle.android.nav.JoinLink
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

// Room groups (DESIGN.md §47, ANDROID.md §102): your groups as sections above Rooms, folded and changed live; the Room
// groups page (new, rename, move a room, delete); a group's invite panel (a link, people added to all its rooms); and a
// group's link, /join/<token>, joined.
@RunWith(RobolectricTestRunner::class)
@Config(application = android.app.Application::class)
class UiGroupsTest {
    @get:Rule val compose = createComposeRule()
    private val ui = UiHarness(compose)

    @After fun tearDown() = ui.stop()

    private fun inMenu(text: String) = hasText(text) and hasAnyAncestor(isPopup())

    @Test fun `a group shows above Rooms with its rooms, folds for good, and follows changes made elsewhere`() {
        val a = newUser()
        val r1 = runBlocking { a.api.createRoom("grp-${uniq()}", Visibility.Private) }
        val gid = "g${uniq()}"
        runBlocking { a.api.saveRoomGroups(listOf(RoomGroup(gid, "Work ${r1.name}", listOf(r1.id)))) }
        ui.signedIn(a)
        ui.waitFor("Work ${r1.name}")
        ui.waitFor(hasText(r1.name, substring = false) and hasClickAction(), merged = true)

        // Folding it is saved with the groups: its rooms (none unread) go from the list.
        compose.onNode(hasText("Work ${r1.name}") and hasClickAction(), useUnmergedTree = false).performClick()
        ui.until { a.api.roomGroups()?.single()?.folded == true }
        compose.waitUntil(15_000) { ui.pump(); compose.onAllNodes(hasText(r1.name, substring = false) and hasClickAction()).fetchSemanticsNodes().isEmpty() }

        // Renamed on another device: the heading follows, live.
        runBlocking { a.api.saveRoomGroups(listOf(RoomGroup(gid, "Renamed ${r1.name}", listOf(r1.id), folded = false))) }
        ui.waitFor("Renamed ${r1.name}")
        ui.waitFor(hasText(r1.name, substring = false) and hasClickAction(), merged = true)
    }

    @Test fun `the page makes a group, moves a room into it and deletes it`() {
        val a = newUser()
        val room = runBlocking { a.api.createRoom("grp-${uniq()}", Visibility.Private) }
        val name = "Design ${uniq()}"
        ui.signedIn(a)
        ui.waitFor("Rooms")
        ui.reveal(hasContentDescription("Group rooms"))
        compose.onNodeWithContentDescription("Group rooms").performClick()
        ui.waitFor("Room groups")

        compose.onNodeWithText("New group").performClick()
        ui.waitFor(hasSetTextAction())
        compose.onNode(hasSetTextAction()).performTextInput(name)
        compose.onNode(hasSetTextAction()).performImeAction()
        ui.until { a.api.roomGroups()?.singleOrNull()?.name == name }

        // Every room is in Rooms: moved from its menu.
        ui.reveal(hasContentDescription("Move ${room.name} to"))
        compose.onNodeWithContentDescription("Move ${room.name} to").performClick()
        ui.waitFor(inMenu(name))
        compose.onNode(inMenu(name)).performClick()
        ui.until { a.api.roomGroups()?.single()?.rooms == listOf(room.id) }

        ui.reveal(hasContentDescription("Delete $name"))
        compose.onNodeWithContentDescription("Delete $name").performClick()
        ui.waitFor("Its rooms go back to Rooms")
        compose.onNodeWithText("Delete").performClick()
        ui.until { a.api.roomGroups()?.isEmpty() == true }
        // Back in the room list, the room is in Rooms again.
        compose.onNodeWithContentDescription("Back to the rooms").performClick()
        ui.waitFor("Rooms")
        assertEquals(0, compose.onAllNodesWithText(name).fetchSemanticsNodes().size)
    }

    @Test fun `a group's panel makes a link and adds people to its private rooms`() {
        val a = newUser()
        val b = newUser()
        val room = runBlocking { a.api.createRoom("grp-${uniq()}", Visibility.Private) }
        val name = "Team ${uniq()}"
        runBlocking { a.api.saveRoomGroups(listOf(RoomGroup("g${uniq()}", name, listOf(room.id)))) }
        ui.signedIn(a)
        ui.waitFor(name)
        ui.reveal(hasContentDescription("Group rooms"))
        compose.onNodeWithContentDescription("Group rooms").performClick()
        ui.waitFor("Room groups")
        compose.onNodeWithContentDescription("Invite people to every room in $name").performClick()
        ui.waitFor("Joins #${room.name}.")
        compose.onNodeWithText("Create a link").performClick()
        val gid = runBlocking { a.api.roomGroups()!!.single().id }
        ui.until { a.api.groupInvite(gid).invite != null }
        val token = runBlocking { a.api.groupInvite(gid).invite!!.token }
        ui.waitFor("${TestServer.url}/join/$token")
        ui.waitFor("Expires in 7 days")

        compose.onNodeWithText("Add people").performClick()
        compose.onNode(hasContentDescription("Search people to add") and hasSetTextAction(), useUnmergedTree = true).performTextInput(b.user.name)
        val person = hasText(b.user.name) and hasClickAction() and !hasSetTextAction()
        ui.waitFor(person, merged = true)
        compose.onNode(person).performClick()
        compose.onNodeWithText("Add ${b.user.name} to 1 room").performScrollTo().performClick()
        ui.waitFor("Added ${b.user.name} to #${room.name}.")
        assertTrue(runBlocking { a.api.getRoom(room.id).members }.contains(b.user.id))
    }

    @Test fun `someone opens a group's link, joins all its rooms and lands in the first`() {
        val a = newUser()
        val b = newUser()
        val r1 = runBlocking { a.api.createRoom("grp-${uniq()}", Visibility.Private) }
        val r2 = runBlocking { a.api.createRoom("grp-${uniq()}", Visibility.Private) }
        val gid = "g${uniq()}"
        val token = runBlocking {
            a.api.saveRoomGroups(listOf(RoomGroup(gid, "Crew", listOf(r1.id, r2.id))))
            a.api.makeGroupInvite(gid, 7).invite!!.token
        }
        ui.signedIn(b)
        ui.waitFor("Rooms")
        ui.open(JoinLink(token))
        ui.waitFor("Join Crew")
        ui.waitFor("${a.user.name} invited you to these 2 private rooms")
        compose.onNodeWithText("Join all 2 rooms").performClick()
        ui.waitFor("Message #${r1.name}")
        ui.until { a.api.getRoom(r1.id).members.contains(b.user.id) && a.api.getRoom(r2.id).members.contains(b.user.id) }
        // Opened again: they are in already.
        ui.open(JoinLink(token))
        ui.waitFor("You're in these rooms already.")
    }

    @Test fun `a group's link that doesn't work says so`() {
        val b = newUser()
        ui.signedIn(b)
        ui.waitFor("Rooms")
        ui.open(JoinLink("Qm3xT8kLp2Vw9ZrB4nHs7YdC"))
        ui.waitFor("This invite link doesn't work")
    }
}
