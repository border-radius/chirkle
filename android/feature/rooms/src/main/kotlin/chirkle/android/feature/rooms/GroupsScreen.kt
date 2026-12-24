// Room groups' page (DESIGN.md §47.2, §47.3; web/src/views/groups.ts): a card per group of yours, then Rooms, the
// default. New group opens with its name field ready; the pencil renames (Done or leaving the field keeps it), the bin
// deletes (its rooms go back to Rooms). Each room has a menu to move it to another group: the web's drag and drop is
// for a mouse, and its menu is how touch screens move rooms there too. A group with rooms has a person-plus button that
// opens its invite panel: a link that joins all of its private rooms you may invite to, or people added to all of them.
package chirkle.android.feature.rooms

import android.content.ClipData
import android.content.Intent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import chirkle.android.data.lib.attempt
import chirkle.android.data.api.errorMessage
import chirkle.android.data.lib.moveRoom
import chirkle.android.data.lib.newGroupId
import chirkle.android.data.lib.parsePb
import chirkle.android.data.lib.roomSections
import chirkle.android.data.lib.visibilityOrDefault
import chirkle.android.data.lib.label
import chirkle.android.data.model.GroupInvite
import chirkle.android.data.model.Room
import chirkle.android.data.model.RoomGroup
import chirkle.android.data.model.User
import chirkle.android.data.model.Visibility
import chirkle.android.data.repo.AppState
import chirkle.android.ui.Avatar
import chirkle.android.ui.Chirkle
import chirkle.android.ui.ChirkleIcons
import chirkle.android.ui.LocalServices
import chirkle.android.ui.icon
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** How long a group's link works: 7 days first, the default; the server's choices (DESIGN.md §44.1, §47.3). */
private val DAYS = listOf(7, 1, 30)

/** People listed before anything is typed: those you share rooms with (the web's KNOWN). */
private const val KNOWN = 20

/** How long typing pauses before people are searched (the web waits as long). */
private const val SEARCH_WAIT_MS = 200L

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupsScreen(onBack: () -> Unit) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val s by services.store.flow.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val groups = s.groups.orEmpty()
    /** Your rooms that the room list puts under Rooms or a group: not hidden or archived ones, not DMs. By name. */
    val rooms = remember(s.rooms, s.hidden, s.user) {
        roomSections(s.rooms.values, s.hidden.keys, s.user?.id, null).rooms.sortedWith(compareBy(java.text.Collator.getInstance()) { it.name })
    }
    /** The group whose name is being typed. */
    var renaming by rememberSaveable { mutableStateOf("") }
    var deleting by remember { mutableStateOf<RoomGroup?>(null) }
    /** Groups whose invite panel is open. */
    var inviting by rememberSaveable { mutableStateOf(setOf<String>()) }
    var status by remember { mutableStateOf("") }

    fun save(next: List<RoomGroup>) {
        status = ""
        scope.launch {
            runCatching { services.groups.save(next) }.onFailure { status = res.getString(R.string.rooms_couldnt_save_your_groups, errorMessage(it)) }
        }
    }
    val current = { services.store.get().groups.orEmpty() }
    fun move(room: String, to: String?) {
        val now = current()
        if (now.firstOrNull { room in it.rooms }?.id == to) return
        save(moveRoom(now, room, to))
    }

    Scaffold(topBar = {
        TopAppBar(
            navigationIcon = { IconButton(onClick = onBack) { Icon(ChirkleIcons.Back, contentDescription = stringResource(R.string.rooms_back_to_the_rooms)) } },
            title = { Text(stringResource(R.string.rooms_room_groups)) },
            actions = {
                TextButton(onClick = {
                    val g = RoomGroup(newGroupId())
                    renaming = g.id
                    save(current() + g)
                }) { Text(stringResource(R.string.rooms_new_group)) }
            },
        )
    }) { padding ->
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding(), bottom = padding.calculateBottomPadding() + 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "lead") { Text(stringResource(R.string.rooms_groups_lead), color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium) }
            if (status.isNotEmpty()) {
                item(key = "status") {
                    Text(status, color = MaterialTheme.colorScheme.error, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive })
                }
            }
            val shown = rooms.associateBy { it.id }
            val grouped = HashSet<String>()
            for (g in groups) {
                // A room only in the first group that names it, as the room list shows it.
                val ids = g.rooms.filter { it in shown && grouped.add(it) }
                item(key = "g-${g.id}") {
                    GroupCard(
                        g, ids.mapNotNull { shown[it] }, groups, s,
                        renaming = renaming == g.id,
                        onRename = { renaming = g.id },
                        onRenamed = { name ->
                            renaming = ""
                            if (name != null && name != g.name) save(current().map { if (it.id == g.id) it.copy(name = name) else it })
                        },
                        onDelete = { deleting = g },
                        inviting = g.id in inviting,
                        onInvite = { inviting = if (g.id in inviting) inviting - g.id else inviting + g.id },
                        onMove = ::move,
                    )
                }
            }
            item(key = "rooms") {
                GroupCard(null, rooms.filter { it.id !in grouped }, groups, s, onMove = ::move)
            }
        }
    }

    deleting?.let { g ->
        val name = g.name.ifEmpty { stringResource(R.string.rooms_untitled) }
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(stringResource(R.string.rooms_delete_group_title, name)) },
            text = { Text(stringResource(R.string.rooms_delete_group_text)) },
            confirmButton = {
                TextButton(onClick = {
                    deleting = null
                    inviting = inviting - g.id
                    save(current().filter { it.id != g.id })
                }) { Text(stringResource(R.string.rooms_delete), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.rooms_cancel)) } },
        )
    }
}

/** A group's card, or (null [g]) Rooms', the default: its heading, its invite panel when open, and its rooms. */
@Composable
private fun GroupCard(
    g: RoomGroup?,
    rooms: List<Room>,
    all: List<RoomGroup>,
    s: AppState,
    renaming: Boolean = false,
    onRename: () -> Unit = {},
    onRenamed: (String?) -> Unit = {},
    onDelete: () -> Unit = {},
    inviting: Boolean = false,
    onInvite: () -> Unit = {},
    onMove: (room: String, to: String?) -> Unit,
) {
    val untitled = stringResource(R.string.rooms_untitled)
    val label = g?.let { it.name.ifEmpty { untitled } } ?: stringResource(R.string.rooms_rooms)
    Surface(
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, if (g == null) Chirkle.colors.dim.copy(alpha = 0.5f) else MaterialTheme.colorScheme.outlineVariant),
        color = MaterialTheme.colorScheme.surface,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(vertical = 8.dp)) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                when {
                    g == null -> {
                        Text(label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).semantics { heading() })
                        Text(stringResource(R.string.rooms_default), style = MaterialTheme.typography.labelMedium, color = Chirkle.colors.muted, modifier = Modifier.padding(end = 12.dp))
                    }
                    renaming -> NameField(g.name, Modifier.weight(1f).padding(end = 8.dp), onRenamed)
                    else -> {
                        Text(label, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).semantics { heading() })
                        IconButton(onClick = onRename) { Icon(ChirkleIcons.Edit, contentDescription = stringResource(R.string.rooms_rename_group, label), tint = Chirkle.colors.muted) }
                        // Only your own groups with rooms in them can invite (not Rooms, the default).
                        if (rooms.isNotEmpty()) {
                            IconButton(onClick = onInvite, modifier = Modifier.semantics { selected = inviting }) {
                                Icon(ChirkleIcons.PersonAdd, contentDescription = stringResource(R.string.rooms_invite_to_group, label), tint = if (inviting) MaterialTheme.colorScheme.primary else Chirkle.colors.muted)
                            }
                        }
                        IconButton(onClick = onDelete) { Icon(ChirkleIcons.Delete, contentDescription = stringResource(R.string.rooms_delete_group, label), tint = Chirkle.colors.muted) }
                    }
                }
            }
            if (g != null && inviting && rooms.isNotEmpty()) InvitePanel(g, s)
            if (rooms.isEmpty()) {
                Text(
                    stringResource(if (g == null) R.string.rooms_every_room_is_in_a_group else R.string.rooms_no_rooms_in_this_group),
                    color = Chirkle.colors.muted,
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            for (r in rooms) GroupRoomRow(r, g?.id, all, untitled, onMove)
        }
    }
}

/** A group's name being typed: Done or leaving the field keeps it ([onDone] with it), Back drops it (null). */
@Composable
private fun NameField(name: String, modifier: Modifier, onDone: (String?) -> Unit) {
    var value by remember { mutableStateOf(TextFieldValue(name, TextRange(0, name.length))) }
    val focus = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    var done by remember { mutableStateOf(false) }
    fun finish(keep: Boolean) {
        if (done) return
        done = true
        onDone(if (keep) value.text.trim() else null)
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    androidx.activity.compose.BackHandler { finish(false) }
    OutlinedTextField(
        value,
        { if (it.text.length <= MAX_GROUP_NAME) value = it },
        placeholder = { Text(stringResource(R.string.rooms_group_name)) },
        label = { Text(stringResource(R.string.rooms_group_name)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { finish(true) }),
        trailingIcon = { IconButton(onClick = { finish(true) }) { Icon(ChirkleIcons.Check, contentDescription = stringResource(R.string.rooms_save)) } },
        modifier = modifier.focusRequester(focus).onFocusChanged {
            if (focused && !it.isFocused) finish(true)
            focused = it.isFocused
        },
    )
}

/** A group's name at most (the server's MAX_NAME). */
private const val MAX_GROUP_NAME = 60

/** A room on a card: who can see it, its name, and the menu that moves it to another group (or Rooms). */
@Composable
private fun GroupRoomRow(r: Room, group: String?, all: List<RoomGroup>, untitled: String, onMove: (String, String?) -> Unit) {
    var menu by remember { mutableStateOf(false) }
    val v = r.visibilityOrDefault
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        if (v == Visibility.Public) Text("#", color = Chirkle.colors.dim, modifier = Modifier.size(20.dp))
        else Icon(v.icon(), contentDescription = v.label, tint = Chirkle.colors.dim, modifier = Modifier.size(16.dp))
        Text(r.name, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 8.dp))
        Box {
            IconButton(onClick = { menu = true }) { Icon(ChirkleIcons.More, contentDescription = stringResource(R.string.rooms_move_to, r.name), tint = Chirkle.colors.muted) }
            DropdownMenu(menu, onDismissRequest = { menu = false }) {
                val choices = all.map { it.id to it.name.ifEmpty { untitled } } + (null to stringResource(R.string.rooms_rooms))
                for ((id, name) in choices) {
                    DropdownMenuItem(
                        text = { Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        leadingIcon = if (id == group) ({ Icon(ChirkleIcons.Check, contentDescription = null) }) else null,
                        onClick = {
                            menu = false
                            onMove(r.id, id)
                        },
                    )
                }
            }
        }
    }
}

/** "#a, #b and #c" for these room ids. */
private fun names(res: android.content.res.Resources, ids: List<String>, s: AppState): String {
    val list = ids.map { "#${s.rooms[it]?.name.orEmpty()}" }
    return if (list.size < 2) list.firstOrNull().orEmpty() else res.getString(R.string.rooms_and, list.dropLast(1).joinToString(", "), list.last())
}

/** "Ann, Bob and Cy". */
private fun people(res: android.content.res.Resources, list: List<String>): String =
    if (list.size < 2) list.firstOrNull().orEmpty() else res.getString(R.string.rooms_and, list.dropLast(1).joinToString(", "), list.last())

private enum class Tab { Link, People }

/** The panel under a group's heading (DESIGN.md §47.3): its invite link, or people to add to all its rooms. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun InvitePanel(g: RoomGroup, s: AppState) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val scope = rememberCoroutineScope()
    var tab by rememberSaveable(g.id) { mutableStateOf(Tab.Link) }
    var inv by remember(g.id) { mutableStateOf<GroupInvite?>(null) }
    /** What the panel last said (added, or why not). */
    var note by remember(g.id) { mutableStateOf("") }
    // Its rooms, and who can see each: asked again when they change, or someone would be let into a room the panel
    // didn't name (QA BUG-311).
    val into = g.rooms.map { id -> s.rooms[id]?.let { listOf(id, it.visibility, it.archived, it.createdBy) } }
    LaunchedEffect(g.id, into) {
        services.groups.settled() // the server answers from the groups it has
        attempt { services.api.groupInvite(g.id) }
            .onSuccess {
                if (inv == null) note = ""
                inv = it
            }
            .onFailure { note = res.getString(R.string.rooms_couldnt_load_the_invite, errorMessage(it)) }
    }
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(tab == Tab.Link, onClick = { tab = Tab.Link }, label = { Text(stringResource(R.string.rooms_invite_link)) })
            FilterChip(tab == Tab.People, onClick = { tab = Tab.People }, label = { Text(stringResource(R.string.rooms_add_people)) })
        }
        val i = inv
        when {
            i == null -> Text(note.ifEmpty { stringResource(R.string.rooms_loading) }, color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
            i.rooms.isEmpty() -> Text(stringResource(R.string.rooms_nothing_to_invite_to), color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
            else -> {
                val fewer = if (i.rooms.size < i.total) " " + stringResource(R.string.rooms_you_can_invite_to, i.rooms.size, i.total) else ""
                if (tab == Tab.Link) {
                    LinkTab(i, fewer, names(res, i.rooms, s)) { days ->
                        scope.launch {
                            runCatching { services.api.makeGroupInvite(g.id, days) }
                                .onSuccess { inv = it; note = "" }
                                .onFailure { note = res.getString(R.string.rooms_couldnt_make_the_link, errorMessage(it)) }
                        }
                    }
                } else {
                    PeopleTab(g, i, fewer, s) { n -> note = n }
                }
                if (note.isNotEmpty()) Text(note, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
        }
    }
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun LinkTab(i: GroupInvite, fewer: String, rooms: String, onMake: (Int) -> Unit) {
    val services = LocalServices.current
    val context = LocalContext.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val hint = stringResource(R.string.rooms_joins, rooms) + fewer
    val link = i.invite
    if (link == null) {
        Text(hint, color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
        Button(onClick = { onMake(7) }) { Text(stringResource(R.string.rooms_create_a_link)) }
        return
    }
    val url = "${services.server}/join/${link.token}"
    var copied by remember(url) { mutableStateOf(false) }
    LaunchedEffect(copied) { if (copied) { delay(1500); copied = false } }
    SelectionContainer { Text(url, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.semantics { contentDescription = url }) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = {
            scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("link", url))) }
            copied = true
        }) { Text(stringResource(if (copied) R.string.rooms_copied else R.string.rooms_copy)) }
        OutlinedButton(onClick = {
            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, url)
            runCatching { context.startActivity(Intent.createChooser(send, null)) }
        }) { Text(stringResource(R.string.rooms_share)) }
    }
    // The link's own expiry is shown as the choice nearest to what is left of it; another choice makes a new link.
    val left = (parsePb(link.expires) - System.currentTimeMillis()) / 86_400_000.0
    val now = DAYS.minBy { kotlin.math.abs(it - left) }
    Text(stringResource(R.string.rooms_link_expires), style = MaterialTheme.typography.labelMedium, color = Chirkle.colors.muted)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (d in DAYS) {
            FilterChip(d == now, onClick = { if (d != now) onMake(d) }, label = { Text(pluralStringResource(R.plurals.rooms_expires_in, d, d)) })
        }
    }
    Text(hint, color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
}

@Composable
private fun PeopleTab(g: RoomGroup, i: GroupInvite, fewer: String, s: AppState, onNote: (String) -> Unit) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val scope = rememberCoroutineScope()
    val me = s.user?.id.orEmpty()
    var query by rememberSaveable(g.id) { mutableStateOf("") }
    var found by remember(g.id) { mutableStateOf<List<User>?>(null) }
    /** Those picked, in the order picked: they stay listed (first) whatever is searched. */
    var picked by remember(g.id) { mutableStateOf<List<User>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    val targets = i.rooms.mapNotNull { s.rooms[it] }
    val inAll = { u: User -> targets.all { it.createdBy == u.id || u.id in it.members } }
    val known = remember(s.rooms, me) {
        s.rooms.values.flatMap { it.expand?.members.orEmpty() }.filter { it.id != me }.distinctBy { it.id }
            .sortedWith(compareBy(java.text.Collator.getInstance()) { it.name }).take(KNOWN)
    }
    LaunchedEffect(query) {
        val q = query.trim()
        if (q.isEmpty()) { found = null; return@LaunchedEffect }
        delay(SEARCH_WAIT_MS)
        found = runCatching { services.api.searchUsers(q) }.getOrNull() ?: found
    }
    OutlinedTextField(
        query,
        { query = it },
        placeholder = { Text(stringResource(R.string.rooms_search_people)) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = res.getString(R.string.rooms_search_people_to_add) },
    )
    val list = (found ?: known).filter { it.id != me }
    val ids = list.map { it.id }.toSet()
    val people = picked.filter { it.id !in ids } + list
    if (people.isEmpty()) Text(stringResource(R.string.rooms_no_one_found), color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
    for (u in people) {
        val done = inAll(u)
        val on = picked.any { it.id == u.id }
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .clickable(enabled = !done) { picked = if (on) picked.filter { it.id != u.id } else picked + u }
                .semantics(mergeDescendants = true) { selected = on }
                .padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(u, 28.dp)
            Text(u.name, maxLines = 1, overflow = TextOverflow.Ellipsis, color = if (done) Chirkle.colors.muted else MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f).padding(start = 12.dp))
            if (done) Text(stringResource(R.string.rooms_in_every_room), style = MaterialTheme.typography.labelMedium, color = Chirkle.colors.muted)
            else if (on) Icon(ChirkleIcons.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
        }
    }
    Text(stringResource(R.string.rooms_to, names(res, i.rooms, s)) + fewer, color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
    val n = i.rooms.size
    val label = when (picked.size) {
        0 -> pluralStringResource(R.plurals.rooms_add_to_rooms, n, n)
        1 -> pluralStringResource(R.plurals.rooms_add_someone_to_rooms, n, n, picked[0].name)
        else -> pluralStringResource(R.plurals.rooms_add_people_to_rooms, n, n, picked.size)
    }
    Button(enabled = picked.isNotEmpty() && !busy, onClick = {
        val who = picked
        busy = true
        scope.launch {
            runCatching { services.api.addToGroup(g.id, who.map { it.id }) }
                .onSuccess { a ->
                    picked = emptyList()
                    val full = if (a.full.isNotEmpty()) " " + res.getString(R.string.rooms_had_no_room_left, names(res, a.full, s)) else ""
                    onNote(res.getString(R.string.rooms_added, people(res, who.map { it.name }), names(res, a.rooms, s)) + full)
                }
                .onFailure { onNote(res.getString(R.string.rooms_couldnt_add_them, errorMessage(it))) }
            busy = false
        }
    }) { Text(label) }
}
