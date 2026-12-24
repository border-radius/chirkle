// A room's mark (DESIGN.md §23): # for a public room, a lock for a private one, a globe for an Open Air one, quiet on a
// raised rounded tile (the 2026-10-31 redesign). The room list's tile says who can see the room with the same marks, as the
// web's sidebar does (2026-11-22).
package chirkle.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import chirkle.android.data.lib.isSaved
import chirkle.android.data.lib.otherMember
import chirkle.android.data.lib.visibilityOrDefault
import chirkle.android.data.model.Room
import chirkle.android.data.model.Visibility

fun Visibility.icon(): ImageVector = when (this) {
    Visibility.Private -> ChirkleIcons.Lock
    Visibility.Open -> ChirkleIcons.Globe
    Visibility.Public -> ChirkleIcons.Tag
}


@Composable
fun RoomIcon(visibility: Visibility, size: Dp = 40.dp, modifier: Modifier = Modifier, icon: ImageVector = visibility.icon()) {
    Box(
        modifier.size(size).background(MaterialTheme.colorScheme.surfaceContainer, RoundedCornerShape(size * 0.3f)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, contentDescription = null, tint = Chirkle.colors.dim, modifier = Modifier.size(size * 0.45f))
    }
}

/** Your saved messages' picture (DESIGN.md §16.8): a bookmark on the accent, where a DM shows the other person. */
@Composable
fun SavedPicture(size: Dp = 40.dp, modifier: Modifier = Modifier) {
    Box(modifier.size(size).background(MaterialTheme.colorScheme.primary, androidx.compose.foundation.shape.CircleShape), contentAlignment = Alignment.Center) {
        Icon(ChirkleIcons.Bookmark, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(size * 0.55f))
    }
}

/** A room's picture in a list: the other person's avatar for a DM, a bookmark for your saved messages, the room's mark otherwise. */
@Composable
fun RoomPicture(room: Room, me: String?, size: Dp = 40.dp) {
    if (room.isSaved(me)) return SavedPicture(size)
    val other = if (room.isDm) room.otherMember(me) else null
    if (other != null) Avatar(other, size) else RoomIcon(room.visibilityOrDefault, size)
}
