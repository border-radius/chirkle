// The pin bar (DESIGN.md §45.4, the web's views/room/pins.ts): under the room's header while the room has pinned
// messages. It shows one pin at a time, newest first: "Pinned message" (or "Pinned message 2 of 3") over its text (or
// "Attachment"). Tapping it goes to that message, however far back, and moves on to the next older pin, so tapping
// again walks through them all. With more than one, the chevron lists them all; whoever may pin gets × (Unpin). The
// pins come with the room, so a change anyone makes shows here live.
package chirkle.android.feature.room

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import chirkle.android.data.model.Pin
import chirkle.android.ui.Chirkle
import chirkle.android.ui.ChirkleIcons

/** Which pin the bar shows: the one [shown] names, else the newest (it was unpinned, or none was chosen). */
internal fun pinIndex(pins: List<Pin>, shown: String): Int = pins.indexOfFirst { it.message == shown }.coerceAtLeast(0)

/** The pin after the one at [i]: the next older, back to the newest after the last. */
internal fun nextPin(pins: List<Pin>, i: Int): String = pins[(i + 1) % pins.size].message

/**
 * The bar, or nothing for a room without pins. [onShow] makes a pin the one shown; [onOpen] goes to its message;
 * [onUnpin] is null for whoever may not pin here.
 */
@Composable
internal fun PinBar(
    pins: List<Pin>,
    shown: String,
    onShow: (String) -> Unit,
    onOpen: (String) -> Unit,
    onUnpin: ((String) -> Unit)?,
    modifier: Modifier = Modifier,
) {
    if (pins.isEmpty()) return
    val i = pinIndex(pins, shown)
    val p = pins[i]
    // The pin drawn is the one kept: pins others make or remove leave the bar on it (the web's draw()).
    androidx.compose.runtime.SideEffect { if (shown != p.message) onShow(p.message) }
    val attachment = stringResource(R.string.room_attachment)
    fun snippet(q: Pin) = q.text.ifEmpty { attachment }
    val label = if (pins.size > 1) stringResource(R.string.room_pinned_message_of, i + 1, pins.size) else stringResource(R.string.room_pinned_message)
    var listOpen by remember { mutableStateOf(false) }
    val accent = MaterialTheme.colorScheme.primary
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier
                .weight(1f)
                .clickable {
                    onOpen(p.message)
                    onShow(nextPin(pins, i))
                }
                .semantics(mergeDescendants = true) { contentDescription = "$label: ${snippet(p)}" }
                .padding(start = 16.dp, end = 8.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(ChirkleIcons.Pin, contentDescription = null, tint = accent, modifier = Modifier.size(18.dp))
            Column(Modifier.padding(start = 12.dp)) {
                Text(label, style = MaterialTheme.typography.labelMedium, color = accent, fontWeight = FontWeight.SemiBold, maxLines = 1)
                Text(snippet(p), style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (pins.size > 1) {
            Box {
                IconButton(onClick = { listOpen = true }) {
                    Icon(ChirkleIcons.Down, contentDescription = stringResource(R.string.room_all_pinned_messages), tint = Chirkle.colors.muted)
                }
                DropdownMenu(listOpen, onDismissRequest = { listOpen = false }, modifier = Modifier.widthIn(max = 320.dp)) {
                    for (q in pins) {
                        DropdownMenuItem(
                            text = { Text(snippet(q), maxLines = 2, overflow = TextOverflow.Ellipsis) },
                            leadingIcon = if (q.message == p.message) ({ Icon(ChirkleIcons.Check, contentDescription = null, tint = accent) }) else null,
                            onClick = {
                                listOpen = false
                                onShow(q.message)
                                onOpen(q.message)
                            },
                        )
                    }
                }
            }
        }
        if (onUnpin != null) {
            IconButton(onClick = { onUnpin(p.message) }) {
                Icon(ChirkleIcons.Close, contentDescription = stringResource(R.string.room_unpin), tint = Chirkle.colors.muted, modifier = Modifier.size(20.dp))
            }
        }
    }
}
