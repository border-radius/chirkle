package chirkle.android.data.lib

import chirkle.android.data.model.Room
import chirkle.android.data.model.RoomGroup
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// Room groups' sections and moves (DESIGN.md §47; the web's rooms.ts render and groups.ts move).
class RoomGroupsTest {
    private val rooms = listOf(Room("a", "alpha"), Room("b", "beta"), Room("c", "gamma"), Room("d", "delta"))

    @Test fun `each group lists its rooms in the list's order, a room only in its first group`() {
        val groups = listOf(
            RoomGroup("g1", "Work", listOf("c", "a")),
            RoomGroup("g2", "Also", listOf("a", "b")),
            RoomGroup("g3", "Gone", listOf("zz")),
        )
        val (sections, rest) = groupRooms(rooms, groups)
        assertEquals(listOf("g1", "g2"), sections.map { it.first.id }) // g3 has none of the rooms: not shown
        assertEquals(listOf("a", "c"), sections[0].second.map { it.id })
        assertEquals(listOf("b"), sections[1].second.map { it.id })
        assertEquals(listOf("d"), rest.map { it.id })
    }

    @Test fun `no groups leaves every room in Rooms`() {
        val (sections, rest) = groupRooms(rooms, emptyList())
        assertTrue(sections.isEmpty())
        assertEquals(rooms, rest)
    }

    @Test fun `moving a room takes it out of every other group, last in its new one`() {
        val groups = listOf(RoomGroup("g1", rooms = listOf("a", "b")), RoomGroup("g2", rooms = listOf("c")))
        val moved = moveRoom(groups, "a", "g2")
        assertEquals(listOf("b"), moved[0].rooms)
        assertEquals(listOf("c", "a"), moved[1].rooms)
        assertEquals("g2", groupOf("a", moved)?.id)
        val back = moveRoom(moved, "a", null)
        assertEquals(listOf("c"), back[1].rooms)
        assertNull(groupOf("a", back))
    }

    @Test fun `a new group's id is what the server takes`() {
        val ids = (1..50).map { newGroupId() }
        assertTrue(ids.all { it.matches(Regex("[A-Za-z0-9]{1,24}")) })
        assertEquals(ids.size, ids.toSet().size)
    }
}
