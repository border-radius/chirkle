// A room or DM (ANDROID.md §7, §7.1; web/src/views/room.ts): the message list laid out from the bottom, the composer
// or why you can't post, search (§29), selecting messages to forward or delete (§21), and the room's menu.
package chirkle.android.feature.room

import androidx.compose.ui.res.stringResource
import android.content.ClipData
import android.content.Context
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isAltPressed
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.foundation.layout.heightIn
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import chirkle.android.data.lib.PageKind
import chirkle.android.data.lib.Side
import chirkle.android.data.lib.attachmentName
import chirkle.android.data.lib.canManage
import chirkle.android.data.lib.canPin
import chirkle.android.data.lib.isPinned
import chirkle.android.data.lib.canPost
import chirkle.android.data.lib.dmClosed
import chirkle.android.data.lib.highlight
import chirkle.android.data.lib.label
import chirkle.android.data.lib.isSaved
import chirkle.android.data.lib.otherMember
import chirkle.android.data.lib.title
import chirkle.android.data.lib.sharedNote
import chirkle.android.data.lib.visibilityOrDefault
import chirkle.android.data.model.Message
import chirkle.android.data.model.User
import chirkle.android.data.model.Visibility
import chirkle.android.data.repo.Phase
import chirkle.android.data.repo.Pill
import chirkle.android.data.repo.Scroll
import chirkle.android.ui.Chirkle
import chirkle.android.ui.icon
import chirkle.android.ui.ChirkleIcons
import chirkle.android.ui.Formats
import chirkle.android.ui.LocalServices
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/** Where the room screen sends you. */
class RoomNav(
    val back: () -> Unit,
    val openRoom: (String) -> Unit,
    val access: (String) -> Unit,
    val viewer: (roomId: String, msgId: String, file: String) -> Unit,
    val logIn: () -> Unit,
    val media: (String) -> Unit = {},
    /** A collection's page (§31.3). */
    val collection: (String) -> Unit = {},
    /** Your profile: "Profile settings" in your saved messages' menu (DESIGN.md §16.8). */
    val profile: () -> Unit = {},
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RoomScreen(roomId: String, msgId: String?, nav: RoomNav, incoming: Pair<String, List<Uri>>? = null, onIncomingTaken: () -> Unit = {}) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val context = LocalContext.current
    val app = context.applicationContext as android.app.Application
    val vm: RoomViewModel = viewModel(key = "room-$roomId-$msgId") { RoomViewModel(app, services, roomId, msgId) }
    val c = vm.controller
    val state by c.state.collectAsStateWithLifecycle()
    val rows by vm.rows.collectAsStateWithLifecycle()
    val app_ by services.store.flow.collectAsStateWithLifecycle()
    val progress by c.progress.collectAsStateWithLifecycle()
    val busy by c.busy.collectAsStateWithLifecycle(false)
    val recent by services.recentEmoji.list.collectAsStateWithLifecycle()
    val room = app_.rooms[roomId]
    val me = app_.user
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val focus = remember { FocusRequester() }
    val clipboard = LocalClipboard.current
    val focusManager = androidx.compose.ui.platform.LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val windowInfo = LocalWindowInfo.current
    // Reply and Edit from the message sheet: the composer is focused once the sheet is gone. Focus asked from inside the
    // sheet, whose window then has the focus, put the cursor in the box but left the keyboard closed (QA BUG-296).
    var focusAsked by remember { mutableIntStateOf(0) }
    LaunchedEffect(focusAsked) {
        if (focusAsked == 0) return@LaunchedEffect
        withFrameNanos {}
        snapshotFlow { windowInfo.isWindowFocused }.first { it }
        focus.requestFocusSafely()
        keyboard?.show()
    }
    var sheetFor by remember { mutableStateOf<Message?>(null) }
    var emojiFor by remember { mutableStateOf<Message?>(null) }
    var composerEmoji by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf<List<String>?>(null) }
    var forwarding by remember { mutableStateOf<List<String>?>(null) }
    /** A moderator's Ban, asked first (DESIGN.md §36): the author's id and name. */
    var banning by remember { mutableStateOf<Pair<String, String>?>(null) }
    /** The message whose Report asks why (DESIGN.md §49). */
    var reporting by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf<chirkle.android.data.model.SaveFrom?>(null) }
    var pickingItems by remember { mutableStateOf(false) }
    val badges by vm.badges.state.collectAsStateWithLifecycle()
    var roomMenu by remember { mutableStateOf(false) }

    // Back undoes the mode you are in before it leaves the room: selection, search, then an edit.
    androidx.activity.compose.BackHandler(enabled = vm.selecting, onBack = vm::clearSelection)
    androidx.activity.compose.BackHandler(enabled = !vm.selecting && vm.searching, onBack = vm::closeSearch)
    androidx.activity.compose.BackHandler(enabled = !vm.selecting && !vm.searching && vm.editing != null, onBack = vm::cancelEdit)

    val atBottom by remember { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset < 64 } }
    // The newest message there was while nothing new was out of sight: the scroll button's faces are of those after it.
    // Not state: it follows the room's state, read in the same composition.
    val seenLastHolder = remember { arrayOfNulls<String>(1) }
    if (state.pill != chirkle.android.data.repo.Pill.Below) seenLastHolder[0] = state.items.lastOrNull()?.id
    val seenLast = seenLastHolder[0]
    // The newest saved message shown whole (§18.3). The list is laid out from the bottom: an item's offset is from there,
    // past the composer's padding (the list runs under the composer: §89), and up to 8 dp of the gap over it counts.
    val gap = with(androidx.compose.ui.platform.LocalDensity.current) { 8.dp.roundToPx() }
    val shown by remember {
        derivedStateOf {
            val info = list.layoutInfo
            info.visibleItemsInfo.firstNotNullOfOrNull { item ->
                if (item.offset < -gap) null else (rows.getOrNull(item.index) as? ListRow.Msg)?.m?.takeIf { it.status == null }
            }
        }
    }
    // A new list shows its newest rows until the controller's first scroll puts it where the room opens (the first
    // unread message): what it shows before that isn't read. Opening at the bottom, there is nothing to wait for.
    var scrolled by remember { mutableStateOf(false) }
    val placed = scrolled || (state.unreadId == null && state.targetId == null)
    // Also on coming back: what arrived while the app was in the background (realtime stays up for a while) is read
    // once it is on screen again (QA BUG-157).
    LaunchedEffect(atBottom, shown?.id, placed, rows, app_.away) { vm.onScrolled(atBottom, shown, placed) }
    // The rows the list has been given (composed, so its next layout has them), for the scrolls to wait on: vm.rows
    // is a frame ahead of them, and an index into vm.rows scrolled the list it still had to another message.
    val composed = remember { kotlinx.coroutines.flow.MutableStateFlow<List<ListRow>>(emptyList()) }
    androidx.compose.runtime.SideEffect { composed.value = rows }
    // Shared into the app (§9.3): into the composer, as if typed and attached here.
    LaunchedEffect(incoming) {
        val (text, uris) = incoming ?: return@LaunchedEffect
        if (text.isNotBlank()) vm.onText(androidx.compose.ui.text.input.TextFieldValue(text, androidx.compose.ui.text.TextRange(text.length)))
        if (uris.isNotEmpty()) vm.attach(uris)
        onIncomingTaken()
    }
    // The badges the window's files need (§31.3), asked once each.
    LaunchedEffect(state.items) { vm.badges.want(state.items.flatMap { it.fileSources.values }) }
    // A message deleted (or gone from the list) while its menu or reaction picker is open: they close, rather than
    // offer what the server would refuse (the web's QA BUG-121; BUG-156).
    LaunchedEffect(state.items, sheetFor, emojiFor) {
        fun gone(m: Message?) = m != null && state.items.none { it.id == m.id && !it.deleted }
        if (gone(sheetFor)) sheetFor = null
        if (gone(emojiFor)) emojiFor = null
    }
    LaunchedEffect(vm.toast) { vm.toast?.let { snackbar.showSnackbar(it); vm.toast = null } }

    // The list nears an end: extend the window there.
    LaunchedEffect(list) {
        snapshotFlow { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index to list.layoutInfo.totalItemsCount }
            .distinctUntilChanged()
            .collect { (last, total) -> if (last != null && total > 0 && last >= total - 10) c.loadEdge(Side.Top) }
    }
    LaunchedEffect(list) {
        snapshotFlow { list.firstVisibleItemIndex }.distinctUntilChanged().collect { if (it < 10 && c.state.value.hasNewer) c.loadEdge(Side.Bottom) }
    }
    // What the controller asks of the list after a change. One scroll that fails (the list changed under it) must not
    // end the scrolling for good.
    LaunchedEffect(c) {
        c.scrolls.collect { s ->
            runCatching {
                when (s) {
                    Scroll.Bottom -> {
                        // Wait until the list has the newest row: scrolled before that, the list keeps the row that
                        // was at the bottom in place, and a message just sent lands below the composer.
                        val newest = c.state.value.items.lastOrNull()?.id
                        if (newest != null) withTimeoutOrNull(COMPOSED_MS) { composed.first { (it.firstOrNull() as? ListRow.Msg)?.m?.id == newest } }
                        list.scrollToItem(0)
                    }
                    Scroll.Top -> withTimeoutOrNull(COMPOSED_MS) { composed.first { it.isNotEmpty() && (it.last() is ListRow.Beginning || it === vm.rows.value) } }?.let { list.scrollToItem(it.lastIndex) }
                    Scroll.Target -> {
                        val key = c.state.value.targetId ?: c.state.value.unreadId ?: return@runCatching
                        // The rows the list has, not vm.rows: they are composed a frame later, and an index into rows
                        // the list doesn't have yet put another message there (it then kept that one in view when
                        // the window around a far original replaced the one the reply was in: QA BUG-294).
                        val rowsNow = withTimeoutOrNull(COMPOSED_MS) { composed.first { r -> r.any { it.key == key } } } ?: return@runCatching
                        // The list is laid out from the bottom: the target's bottom edge at the bottom, then raised a
                        // quarter of the list so what follows it shows too, as far as the target stays whole. (Two rows
                        // newer at the bottom put it off screen when they are tall: images, a keyboard open.)
                        // Taller than the list, it opens at its start instead: its top edge at the top. Near the start
                        // of the history the list can't bring it down to the bottom: raised only up to that quarter
                        // line, not by a quarter more (it ended at the top edge).
                        val i = rowsNow.indexOfFirst { it.key == key }
                        list.scrollToItem(i)
                        // Offsets from the content's start, over the composer; the clear part ends under the header
                        // (the list runs under both: §89).
                        val info = list.layoutInfo
                        val item = info.visibleItemsInfo.firstOrNull { it.index == i }
                        val size = item?.size ?: 0
                        val end = info.viewportEndOffset - info.afterContentPadding
                        val viewport = end
                        val over = if (item == null) 0 else item.offset + size - end
                        if (over > 0) list.scrollBy(over.toFloat())
                        else {
                            val raise = minOf(viewport / 4, viewport - size).coerceAtLeast(0) - (item?.offset ?: 0)
                            if (raise > 0 && i > 0) list.scrollBy(-raise.toFloat())
                        }
                    }
                    Scroll.Anchor -> {}
                }
            }
            scrolled = true
        }
    }

    val names = remember(state.items, room) {
        val map = HashMap<String, String>()
        room?.expand?.members?.forEach { map[it.id] = it.name }
        for (m in state.items) m.expand?.author?.let { map[it.id] = it.name }
        map
    }
    // Kept from one composition to the next: this screen is composed again for every message anywhere, and new actions
    // drew every row on screen again each time. The callbacks read what changes (the mode, the nav) when they run.
    val navNow by androidx.compose.runtime.rememberUpdatedState(nav)
    val archived = room?.archived == true
    val actions = remember(vm, me, archived, res) { RowActions(
        onLongPress = { m -> if (vm.selecting) vm.toggleSelect(m) else if (m.status == null && !m.isService) sheetFor = m },
        onTap = { m -> if (vm.selecting) vm.toggleSelect(m) },
        onQuote = { id, from -> c.goTo(id, from) },
        onReact = { m, e -> vm.react(m, e) },
        onRetry = { c.retrySend(it.id) },
        onDiscard = { c.discard(it.id) },
        onOpenMedia = { m, f -> navNow.viewer(roomId, m.id, f) },
        onFile = { m, f -> scope.launch { download(context, services, m, f) } },
        onAddReaction = if (me == null || archived) null else ({ m -> if (!vm.selecting && c.reactable(m)) emojiFor = m }),
        // A forward's files are its original's (§21.3).
        onSave = if (me == null) null else ({ m, f -> saving = chirkle.android.data.model.SaveFrom.File(m.forwardOf.ifEmpty { m.id }, f) }),
        onCollection = { navNow.collection(it) },
        myHandle = me?.handle.orEmpty(),
        // Not your own name, nor anyone's who takes no DMs, or when you don't (§16.7); guests can't message (§23.3).
        onAuthor = if (me == null || me.noDms) null else ({ u ->
            scope.launch {
                runCatching { services.actions.openDm(u.id) }
                    .onSuccess { navNow.openRoom(it.id) }
                    .onFailure { e -> snackbar.showSnackbar(res.getString(R.string.room_couldnt_open_the_conversation_with, u.name, chirkle.android.data.api.errorMessage(e))) }
            }
        }),
    ) }

    Scaffold(
        // Swiping the room to the right goes back to the rooms, unless a mode (selection, search) is open.
        modifier = Modifier.swipeBack(enabled = !vm.selecting && !vm.searching, onBack = nav.back)
            // Ctrl+/ from a hardware keyboard: to the composer, as on the web (§7.6). Nothing while there is none (a banner).
            .onPreviewKeyEvent { e ->
                e.type == KeyEventType.KeyDown && e.isCtrlPressed && !e.isAltPressed && e.key == Key.Slash &&
                    runCatching { focus.requestFocus() }.isSuccess
            },
        topBar = {
            when {
                vm.selecting -> TopAppBar(
                    colors = glassBar(),
                    navigationIcon = { IconButton(onClick = vm::clearSelection) { Icon(ChirkleIcons.Close, contentDescription = stringResource(R.string.room_cancel)) } },
                    title = { Text(stringResource(R.string.room_selected_2, vm.selected.size), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) },
                    actions = {
                        if (me != null) IconButton(onClick = { forwarding = vm.selected.toList() }) { Icon(ChirkleIcons.Forward, contentDescription = stringResource(R.string.room_forward)) }
                        if (vm.canDeleteSelected) IconButton(onClick = { confirmDelete = vm.selected.toList() }) { Icon(ChirkleIcons.Delete, contentDescription = stringResource(R.string.room_delete)) }
                    },
                )
                vm.searching -> TopAppBar(
                    colors = glassBar(),
                    navigationIcon = { IconButton(onClick = vm::closeSearch) { Icon(ChirkleIcons.Back, contentDescription = stringResource(R.string.room_close_search)) } },
                    title = {
                        val searchFocus = remember { FocusRequester() }
                        LaunchedEffect(Unit) { searchFocus.requestFocus() }
                        TextField(
                            vm.query,
                            vm::onQuery,
                            placeholder = { Text(stringResource(R.string.room_search, room?.title(me?.id) ?: ""), maxLines = 1) },
                            singleLine = true,
                            keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { vm.searchNow() }),
                            keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
                            colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent),
                            modifier = Modifier
                                .fillMaxWidth()
                                .focusRequester(searchFocus)
                                .onFocusChanged { if (it.isFocused) vm.showResults() }
                                .semantics { contentDescription = res.getString(R.string.room_search_messages) },
                        )
                    },
                )
                else -> Column { TopAppBar(
                    colors = glassBar(),
                    navigationIcon = { IconButton(onClick = nav.back) { Icon(ChirkleIcons.Back, contentDescription = stringResource(R.string.room_back_to_rooms)) } },
                    title = {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            // A DM shows who it is with.
                            // A DM shows who it is with; your saved messages a bookmark (§16.8).
                            if (room != null && room.isSaved(me?.id)) chirkle.android.ui.SavedPicture(36.dp, Modifier.padding(end = 12.dp))
                            else if (room != null && room.isDm) room.otherMember(me?.id)?.let { chirkle.android.ui.Avatar(it, 36.dp, Modifier.padding(end = 12.dp)) }
                            Column(Modifier.clickable(enabled = room != null && !room.isDm) { nav.access(roomId) }) {
                                // A room's "#" quieter than its name.
                                val t = room?.title(me?.id) ?: ""
                                val dim = Chirkle.colors.dim
                                // The room view redesign (2026-11-23): a private or Open Air room's lock or globe right
                                // after its name, its word said, not shown; no members line on a phone.
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        if (room != null && !room.isDm && t.startsWith("#")) androidx.compose.ui.text.buildAnnotatedString {
                                            pushStyle(androidx.compose.ui.text.SpanStyle(color = dim, fontWeight = FontWeight.SemiBold)); append("#"); pop(); append(t.drop(1))
                                        } else androidx.compose.ui.text.AnnotatedString(t),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.weight(1f, fill = false),
                                    )
                                    val v = room?.takeIf { !it.isDm }?.visibilityOrDefault
                                    if (v != null && v != Visibility.Public) {
                                        Icon(v.icon(), contentDescription = v.label, tint = Chirkle.colors.muted, modifier = Modifier.padding(start = 6.dp).size(16.dp))
                                    }
                                }
                                // Where else a shared room is held, and whether its home answers (§33.9, §33.7).
                                val shared = room?.sharedNote().orEmpty()
                                if (shared.isNotEmpty()) Text(shared, style = MaterialTheme.typography.labelMedium, color = Chirkle.colors.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    },
                    actions = {
                        if (room != null) IconButton(onClick = { nav.media(roomId) }) { Icon(ChirkleIcons.Image, contentDescription = stringResource(R.string.room_media)) }
                        if (room != null) IconButton(onClick = vm::openSearch) { Icon(ChirkleIcons.Search, contentDescription = stringResource(R.string.room_search_messages)) }
                        if (room != null) {
                            Box {
                                IconButton(onClick = { roomMenu = true }) { Icon(ChirkleIcons.More, contentDescription = stringResource(R.string.room_room_actions)) }
                                RoomMenu(
                                    roomMenu, { roomMenu = false }, room, me, room.canManage(me), app_.hidden.containsKey(roomId), nav, snackbar,
                                    onBan = { u -> banning = u.id to u.name }, onUnban = { u -> vm.setBanned(u.id, false) },
                                ) { c.jump(PageKind.First) }
                            }
                        }
                    },
                )
                // Pinned messages (DESIGN.md §45): the bar under the header, of the same glass, while the room has any.
                if (room != null) {
                    PinBar(
                        room.pins,
                        vm.pinShown,
                        onShow = { vm.pinShown = it },
                        onOpen = { c.goTo(it) },
                        onUnpin = if (room.canPin(me)) ({ vm.setPin(it, false) }) else null,
                        modifier = Modifier.background(MaterialTheme.colorScheme.surface.copy(alpha = GLASS)),
                    )
                }
                }
            }
        },
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            Box(Modifier.navigationBarsPadding().imePadding()) {
                when {
                    room == null || state.phase == Phase.NotFound -> {}
                    me == null -> ReadOnly(stringResource(R.string.room_youre_reading_as_a_guest), stringResource(R.string.room_log_in), ChirkleIcons.Globe, nav.logIn)
                    room.archived -> ReadOnly(stringResource(R.string.room_this_room_is_archived_history), icon = ChirkleIcons.Archive)
                    !room.canPost(me.id) -> ReadOnly(stringResource(R.string.room_only_some_people_can_post))
                    room.dmClosed(me).isNotEmpty() -> ReadOnly(room.dmClosed(me), icon = ChirkleIcons.Close)
                    vm.selecting -> {}
                    else -> Composer(vm, if (room.isSaved(me.id)) stringResource(R.string.room_write_a_note_to_yourself) else stringResource(R.string.room_message_2, room.title(me.id)), focus, onCollections = { pickingItems = true }) { composerEmoji = true }
                }
            }
        },
    ) { padding ->
        // The list runs under the frosted header and composer (the room view redesign), padded by them so its ends
        // and what is scrolled to stay clear; everything else keeps to the space between them.
        Box(Modifier.fillMaxSize()) {
            if (state.phase == Phase.Ready) {
                LazyColumn(
                    state = list,
                    reverseLayout = true,
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(top = padding.calculateTopPadding(), bottom = padding.calculateBottomPadding() + 8.dp),
                    modifier = Modifier.fillMaxSize().semantics { contentDescription = res.getString(R.string.room_messages) },
                ) {
                    items(rows, key = { it.key }, contentType = { it::class }) { row ->
                        when (row) {
                            is ListRow.Msg -> {
                                val m = row.m
                                val reacting = state.reacting[m.id]
                                val reactions = remember(m, reacting, me?.id) { c.reactions(m) }
                                MessageRow(
                                    m, row.first, row.target, me?.id, vm.selecting, m.id in vm.selected,
                                    reactions = reactions,
                                    // Only for the rows that show them: a name or badge learnt draws no other row again.
                                    names = if (reactions.isEmpty()) emptyMap() else names,
                                    badges = if (m.fileSources.isEmpty()) emptyMap() else badges,
                                    progress = progress[m.id],
                                    pinned = room?.isPinned(m.id) == true,
                                    actions = actions,
                                )
                            }
                            is ListRow.Day -> DayHeader(row.label)
                            ListRow.NewLine -> NewLine()
                            is ListRow.Beginning -> Beginning(row.text, room, me?.id)
                        }
                    }
                }
            }
        Box(Modifier.fillMaxSize().padding(padding)) {
            when (state.phase) {
                Phase.Loading -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                Phase.NotFound -> Centered(if (room == null && app_.rooms.isNotEmpty()) stringResource(R.string.room_you_cant_see_this_room) else stringResource(R.string.room_this_room_doesnt_exist))
                Phase.Failed -> Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(stringResource(R.string.room_couldnt_load_this_room_check))
                    TextButton(onClick = c::retry) { Text(stringResource(R.string.room_retry)) }
                }
                Phase.Ready -> {
                    if (state.notice.isNotEmpty()) {
                        Surface(Modifier.align(Alignment.TopCenter).padding(8.dp), tonalElevation = 4.dp, shape = MaterialTheme.shapes.medium) {
                            Text(state.notice, modifier = Modifier.padding(12.dp).semantics { liveRegion = LiveRegionMode.Polite })
                        }
                    }
                    // After following quotes it steps back through the replies, one per tap (DESIGN.md §19.5).
                    val back = state.back != null
                    if (back || state.pill != null || !atBottom || state.hasNewer) {
                        val label = if (back) stringResource(R.string.room_back_to_reply) else if (state.pill != null) stringResource(R.string.room_new_messages_jump_to_latest) else stringResource(R.string.room_jump_to_latest)
                        // Who it is about (the room view redesign): whose reply you came from, or the newest three
                        // authors of what came out of sight (not you).
                        val who = if (back) listOfNotNull(c.find(state.back!!)?.expand?.author)
                            else if (state.pill == chirkle.android.data.repo.Pill.Below) chirkle.android.data.lib.pillFaces(state.items, seenLast, me?.id)
                            else emptyList()
                        SmallFloatingActionButton(
                            onClick = {
                                if (back) return@SmallFloatingActionButton c.goBack()
                                if (state.hasNewer) c.jump(PageKind.Latest) else scope.launch { list.animateScrollToItem(0) }
                                c.dismissPill()
                            },
                            // The same glass as the bars.
                            containerColor = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = 0.9f),
                            contentColor = MaterialTheme.colorScheme.onSurface,
                            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp).semantics { contentDescription = label },
                        ) {
                            Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                                if (who.isNotEmpty()) {
                                    Row(Modifier.padding(end = 6.dp), horizontalArrangement = Arrangement.spacedBy((-6).dp)) {
                                        who.forEach { chirkle.android.ui.Avatar(it, 22.dp) }
                                    }
                                }
                                if (back) Text(stringResource(R.string.room_back), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(end = 4.dp))
                                else if (state.pill != null) Text(stringResource(R.string.room_new_2), style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(end = 4.dp))
                                Icon(ChirkleIcons.Down, contentDescription = null)
                            }
                        }
                    }
                }
            }
            // Picking a result puts the keyboard away too: it would cover half of the message gone to.
            if (vm.searching) SearchResults(vm) { focusManager.clearFocus(); vm.pick(it) }
            // A fetch that takes a while (§58); not over the first load's spinner.
            else chirkle.android.ui.LoadingLine(busy && state.phase != Phase.Loading, Modifier.align(Alignment.TopCenter))
        }
        }
    }

    sheetFor?.let { m ->
        val author = m.expand?.author
        // Not a stand-in (a Telegram sender's, a deleted account, §5.1): the server refuses to ban them.
        val bannable = me?.moderator == true && author != null && m.author != me.id && m.author != m.room && author.instance.isEmpty() &&
            (author.kind.isEmpty() || author.kind == "person")
        val banned by produceState<Boolean?>(null, m.id, bannable) {
            value = if (bannable) runCatching { services.api.isBanned(m.author) }.getOrNull() else null
        }
        val items = buildList {
            if (c.repliable(m)) add(MenuItem(stringResource(R.string.room_reply), ChirkleIcons.Reply) { sheetFor = null; vm.reply(m); focusAsked++ })
            if (c.editable(m)) add(MenuItem(stringResource(R.string.room_edit), ChirkleIcons.Edit) { sheetFor = null; vm.startEdit(m); focusAsked++ })
            if (m.text.isNotEmpty() && !m.deleted) add(MenuItem(stringResource(R.string.room_copy_text), ChirkleIcons.Copy) {
                sheetFor = null
                scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("message", m.text))) }
            })
            if (me != null && c.selectable(m)) add(MenuItem(stringResource(R.string.room_forward), ChirkleIcons.Forward) { sheetFor = null; forwarding = listOf(m.id) })
            // Pin / Unpin (DESIGN.md §45.2), between Forward and Select as on the web; not a deleted or service message.
            if (room != null && room.canPin(me) && !m.deleted && !m.isService && m.status == null) {
                val pinned = room.isPinned(m.id)
                add(MenuItem(stringResource(if (pinned) R.string.room_unpin else R.string.room_pin), ChirkleIcons.Pin) { sheetFor = null; vm.setPin(m.id, !pinned) })
            }
            if (c.selectable(m)) add(MenuItem(stringResource(R.string.room_select), ChirkleIcons.Check) { sheetFor = null; vm.toggleSelect(m) })
            if (c.deletable(m)) add(MenuItem(stringResource(R.string.room_delete), ChirkleIcons.Delete, danger = true) { sheetFor = null; confirmDelete = listOf(m.id) })
            // A moderator bans this instance's people, those who take no DMs too (QA BUG-230); an anonymous room's author
            // is the room (§35), no one to ban; nor is a stand-in (bannable).
            val name = author?.name.orEmpty()
            when (banned) {
                false -> add(MenuItem(stringResource(R.string.room_ban_2, name), ChirkleIcons.Lock, danger = true) { sheetFor = null; banning = m.author to name })
                true -> add(MenuItem(stringResource(R.string.room_unban, name), ChirkleIcons.Lock) { sheetFor = null; vm.setBanned(m.author, false) })
                null -> {}
            }
            // Report (DESIGN.md §49): someone else's message, sent and not deleted; it asks why. Last, after a moderator's Ban.
            if (me != null && m.author.isNotEmpty() && m.author != me.id && !m.deleted && !m.isService && m.status == null) {
                add(MenuItem(stringResource(R.string.room_report), ChirkleIcons.Flag) { sheetFor = null; reporting = m.id })
            }
        }
        MessageSheet(m, c.reactable(m), recent, items, onReact = { e -> sheetFor = null; vm.react(m, e) }, onMoreEmoji = { sheetFor = null; emojiFor = m }, onDismiss = { sheetFor = null })
    }
    emojiFor?.let { m -> EmojiSheet(stringResource(R.string.room_add_reaction), recent, onPick = { e -> emojiFor = null; vm.react(m, e) }, onDismiss = { emojiFor = null }) }
    if (composerEmoji) EmojiSheet(stringResource(R.string.room_insert_emoji), recent, onPick = { e -> vm.insert(e); services.recentEmoji.remember(e) } /* stays open for more (§20.4) */, onDismiss = { composerEmoji = false })
    confirmDelete?.let { ids ->
        AlertDialog(
            onDismissRequest = { confirmDelete = null },
            title = { Text(if (ids.size == 1) stringResource(R.string.room_delete_message) else stringResource(R.string.room_delete_these_messages)) },
            text = { Text(if (ids.size == 1) stringResource(R.string.room_delete_this_message_everyone_will) else stringResource(R.string.room_delete_these_messages_everyone_will, ids.size)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = null
                    if (ids.size == 1 && !vm.selecting) c.find(ids[0])?.let(vm::delete) else vm.deleteSelected()
                }) { Text(stringResource(R.string.room_delete), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { confirmDelete = null }) { Text(stringResource(R.string.room_cancel)) } },
        )
    }
    reporting?.let { id ->
        AlertDialog(
            onDismissRequest = { reporting = null },
            title = { Text(stringResource(R.string.room_report_message)) },
            text = {
                Column {
                    Text(stringResource(R.string.room_report_this_message_to_the_moderators))
                    for ((reason, label) in listOf("spam" to R.string.room_spam, "abuse" to R.string.room_abuse, "other" to R.string.room_other)) {
                        TextButton(onClick = { reporting = null; vm.report(id, reason) }, modifier = Modifier.fillMaxWidth()) { Text(stringResource(label)) }
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { reporting = null }) { Text(stringResource(R.string.room_cancel)) } },
        )
    }
    banning?.let { (id, name) ->
        AlertDialog(
            onDismissRequest = { banning = null },
            title = { Text(stringResource(R.string.room_ban_2, name)) },
            text = { Text(stringResource(R.string.room_ban_they_are_signed_out, name)) },
            confirmButton = {
                TextButton(onClick = { banning = null; vm.setBanned(id, true) }) { Text(stringResource(R.string.room_ban), color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { banning = null }) { Text(stringResource(R.string.room_cancel)) } },
        )
    }
    saving?.let { from -> chirkle.android.ui.SaveToCollectionSheet(from) { saving = null } }
    if (pickingItems) CollectionPickerSheet(vm.filesLeft, onPick = { pickingItems = false; vm.attachItems(it) }) { pickingItems = false }
    forwarding?.let { ids ->
        ForwardSheet(ids.size, forwardTargets(app_), me?.id, onPick = { to -> forwarding = null; vm.forward(ids, to) }, onDismiss = { forwarding = null })
    }
}

private const val NEW_LINE_FADE_MS = 700L

/** How long a scroll waits for the list to be composed with the rows it is for: a frame, or seconds on a slow phone. */
private const val COMPOSED_MS = 5000L

private fun FocusRequester.requestFocusSafely() {
    runCatching { requestFocus() }
}

@Composable
private fun RoomMenu(
    open: Boolean,
    close: () -> Unit,
    room: chirkle.android.data.model.Room,
    me: User?,
    manage: Boolean,
    hidden: Boolean,
    nav: RoomNav,
    snackbar: SnackbarHostState,
    onBan: (User) -> Unit,
    onUnban: (User) -> Unit,
    toBeginning: () -> Unit,
) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val signedIn = me != null
    // A moderator bans or unbans a DM's other member here (DESIGN.md §36): this instance's people only. Whether they are
    // banned is asked each time the menu opens.
    val other = room.otherMember(me?.id)?.takeIf { me?.moderator == true && it.id != me.id && it.instance.isEmpty() }
    val banned by produceState<Boolean?>(null, open, other?.id) {
        value = null
        if (open && other != null) value = runCatching { services.api.isBanned(other.id) }.getOrNull()
    }
    val scope = rememberCoroutineScope()
    var archive by remember { mutableStateOf(false) }
    val every by services.notifyRooms.set.collectAsStateWithLifecycle()
    fun act(label: String, block: suspend () -> Unit) {
        close()
        scope.launch { runCatching { block() }.onFailure { snackbar.showSnackbar(res.getString(R.string.room_that_didnt_work, chirkle.android.data.api.errorMessage(it))) } }
    }
    DropdownMenu(open, onDismissRequest = close) {
        // A guest gets only Jump to beginning (DESIGN.md §23.3).
        if (signedIn) {
            // Its access for its creator (or a moderator); its members for the others, only in a private room: a public or
            // Open Air room has none, and its screen was empty (QA BUG-274; the web's menu, header.ts).
            if (!room.isDm && (manage || room.visibility == chirkle.android.data.model.Visibility.Private)) {
                DropdownMenuItem(text = { Text(if (manage) stringResource(R.string.room_room_access) else stringResource(R.string.room_members_2, room.members.size)) }, leadingIcon = { Icon(ChirkleIcons.People, contentDescription = null) }, onClick = { close(); nav.access(room.id) })
            }
            // Your saved messages (DESIGN.md §16.8) are what your avatar opens: your profile is one step further.
            if (room.isSaved(me?.id)) {
                DropdownMenuItem(text = { Text(stringResource(R.string.room_profile_settings)) }, leadingIcon = { Icon(ChirkleIcons.Person, contentDescription = null) }, onClick = { close(); nav.profile() })
                HorizontalDivider(color = Chirkle.colors.border)
            }
            // Never your saved messages: your avatar always leads to them (§16.8).
            if (room.isDm && !room.isSaved(me?.id)) DropdownMenuItem(text = { Text(stringResource(R.string.room_close_conversation)) }, leadingIcon = { Icon(ChirkleIcons.Hide, contentDescription = null) }, onClick = { act("close") { services.actions.hide(room.id); nav.back() } })
            if (other != null) when (banned) {
                false -> DropdownMenuItem(
                    text = { Text(stringResource(R.string.room_ban_2, other.name), color = MaterialTheme.colorScheme.error) },
                    leadingIcon = { Icon(ChirkleIcons.Lock, contentDescription = null, tint = MaterialTheme.colorScheme.error) },
                    onClick = { close(); onBan(other) },
                )
                true -> DropdownMenuItem(text = { Text(stringResource(R.string.room_unban, other.name)) }, leadingIcon = { Icon(ChirkleIcons.Lock, contentDescription = null) }, onClick = { close(); onUnban(other) })
                null -> {}
            }
            else if (hidden) DropdownMenuItem(text = { Text(stringResource(R.string.room_unhide_room)) }, leadingIcon = { Icon(ChirkleIcons.Show, contentDescription = null) }, onClick = { act("unhide") { services.actions.unhide(room.id) } })
            // Hiding an archived room is pointless: it is listed under Hidden & archived already (the web's menu).
            else if (!room.archived && !room.isSaved(me?.id)) DropdownMenuItem(text = { Text(stringResource(R.string.room_hide_room)) }, leadingIcon = { Icon(ChirkleIcons.Hide, contentDescription = null) }, onClick = { act("hide") { services.actions.hide(room.id); nav.back() } })
        }
        // Every message of this room notifies, on this device (§24); DMs all do already.
        if (signedIn && !room.isDm && (!room.archived || room.id in every)) {
            val on = room.id in every
            DropdownMenuItem(
                text = { Text(if (on) stringResource(R.string.room_stop_notifying_of_every_message) else stringResource(R.string.room_notify_of_every_message)) },
                leadingIcon = { Icon(if (on) ChirkleIcons.BellOff else ChirkleIcons.Bell, contentDescription = null) },
                onClick = { close(); services.notifyRooms.set(room.id, !on) },
            )
        }
        // Its creator's, or a moderator's (DESIGN.md §36).
        if (manage) {
            if (room.archived) DropdownMenuItem(text = { Text(stringResource(R.string.room_unarchive_room)) }, leadingIcon = { Icon(ChirkleIcons.Archive, contentDescription = null) }, onClick = { act("unarchive") { services.actions.setArchived(room.id, false) } })
            else DropdownMenuItem(text = { Text(stringResource(R.string.room_archive_room)) }, leadingIcon = { Icon(ChirkleIcons.Archive, contentDescription = null) }, onClick = { close(); archive = true })
        }
        // The first page, at the top (DESIGN.md §7.1), as the web's menu has it.
        DropdownMenuItem(text = { Text(stringResource(R.string.room_jump_to_beginning)) }, leadingIcon = { Icon(ChirkleIcons.Top, contentDescription = null) }, onClick = { close(); toBeginning() })
    }
    if (archive) {
        AlertDialog(
            onDismissRequest = { archive = false },
            title = { Text(stringResource(R.string.room_archive_room)) },
            text = { Text(stringResource(R.string.room_archive_it_becomes_read_only, room.name)) },
            confirmButton = { TextButton(onClick = { archive = false; act("archive") { services.actions.setArchived(room.id, true) } }) { Text(stringResource(R.string.room_archive)) } },
            dismissButton = { TextButton(onClick = { archive = false }) { Text(stringResource(R.string.room_cancel)) } },
        )
    }
}

@Composable
private fun ReadOnly(text: String, action: String? = null, icon: androidx.compose.ui.graphics.vector.ImageVector = ChirkleIcons.Lock, onAction: () -> Unit = {}) {
    // In place of the composer: why you can't post, after its icon (the web's .guest-banner).
    Surface(color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column {
            HorizontalDivider(color = Chirkle.colors.border)
            Row(
                Modifier.fillMaxWidth().heightIn(min = 68.dp).padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Icon(icon, contentDescription = null, tint = Chirkle.colors.muted, modifier = Modifier.size(20.dp))
                Text(text, color = MaterialTheme.colorScheme.onSurface, modifier = Modifier.weight(1f))
                if (action != null) Button(onClick = onAction) { Text(action) }
            }
        }
    }
}

@Composable
private fun Centered(text: String) {
    Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) { Text(text, textAlign = TextAlign.Center) }
}

@Composable
private fun DayHeader(label: String) {
    // The date on a hairline, a small uppercase label (the message changes, 14): no chip. Read out as written.
    Row(
        Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        HorizontalDivider(Modifier.weight(1f), color = Chirkle.colors.border)
        Text(
            label.uppercase(),
            color = Chirkle.colors.muted,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.08.em,
            modifier = Modifier.semantics { heading(); contentDescription = label },
        )
        HorizontalDivider(Modifier.weight(1f), color = Chirkle.colors.border)
    }
}

/** The web's --grad: the welcome tile and the room's name in it. */
private val WelcomeGradient = androidx.compose.ui.graphics.Brush.linearGradient(listOf(Color(0xFF6A4BFF), Color(0xFFC42A7C)))

/**
 * The start of the history: a welcome (the message changes, 15). A tilted gradient tile with the room's mark ("#", or
 * the first letter of the other person's name in a DM) and a sparkle, "Welcome to #name" in large type and a line under
 * it, over a faint glow; read out as the plain "Beginning of …" ([text]). Without the room yet, [text] alone.
 */
@Composable
private fun Beginning(text: String, room: chirkle.android.data.model.Room?, me: String?) {
    val res = LocalContext.current.resources
    if (room == null) {
        Text(text, color = Chirkle.colors.muted, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 28.dp))
        return
    }
    val saved = room.isSaved(me) // your saved messages (§16.8)
    val other = if (room.isDm) room.otherMember(me)?.name else null
    val name = if (saved) res.getString(R.string.room_saved_messages) else if (room.isDm) other.orEmpty() else "#${room.name}"
    val mark = if (saved) "🔖" else if (room.isDm) other?.firstOrNull { it.isLetterOrDigit() }?.uppercase() ?: "✦" else "#"
    val sub = if (saved) res.getString(R.string.room_saved_messages_intro) else if (room.isDm) res.getString(R.string.room_very_beginning_with, other ?: res.getString(R.string.room_unknown)) else res.getString(R.string.room_very_beginning_of_the_room)
    val accent = MaterialTheme.colorScheme.primary
    Column(
        Modifier
            .fillMaxWidth()
            .clearAndSetSemantics { contentDescription = text }
            // The glow: a soft ellipse of the accent behind the tile and title.
            .drawBehind {
                drawOval(
                    androidx.compose.ui.graphics.Brush.radialGradient(listOf(accent.copy(alpha = 0.14f), Color.Transparent), center = androidx.compose.ui.geometry.Offset(size.width / 2, size.height * 0.42f), radius = size.width * 0.45f),
                    topLeft = androidx.compose.ui.geometry.Offset(size.width * 0.05f, 0f),
                    size = androidx.compose.ui.geometry.Size(size.width * 0.9f, size.height * 0.85f),
                )
            }
            .padding(start = 16.dp, end = 16.dp, top = 36.dp, bottom = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.padding(bottom = 12.dp)) {
            Box(
                Modifier.size(60.dp).graphicsLayer { rotationZ = -4f }.clip(RoundedCornerShape(18.dp)).background(WelcomeGradient),
                contentAlignment = Alignment.Center,
            ) { Text(mark, color = Color.White, fontSize = 30.sp, fontWeight = FontWeight.Bold) }
            Text("✨", fontSize = 22.sp, modifier = Modifier.align(Alignment.TopEnd).offset(x = 12.dp, y = (-11).dp))
        }
        Text(
            androidx.compose.ui.text.buildAnnotatedString {
                append(stringResource(R.string.room_welcome_to))
                append(" ")
                withStyle(androidx.compose.ui.text.SpanStyle(brush = WelcomeGradient)) { append(name) }
            },
            fontSize = 24.sp,
            lineHeight = 29.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = (-0.02).em,
            textAlign = TextAlign.Center,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Text(sub, color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = 420.dp))
    }
}

/**
 * The line fades out in its last moments, in its own place, instead of vanishing. (Faded out as it left the list, it
 * was drawn over the message under it while the list closed the gap.)
 */
@Composable
private fun NewLine() {
    val res = LocalContext.current.resources
    val alpha = remember { androidx.compose.animation.core.Animatable(1f) }
    LaunchedEffect(Unit) {
        kotlinx.coroutines.delay(chirkle.android.data.repo.UNREAD_LINE_MS - NEW_LINE_FADE_MS)
        alpha.animateTo(0f, androidx.compose.animation.core.tween(NEW_LINE_FADE_MS.toInt()))
    }
    Row(
        Modifier.fillMaxWidth().graphicsLayer { this.alpha = alpha.value }.padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        HorizontalDivider(Modifier.weight(1f), color = Chirkle.colors.new.copy(alpha = 0.45f))
        Text(
            "NEW",
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
            letterSpacing = androidx.compose.ui.unit.TextUnit(0.04f, androidx.compose.ui.unit.TextUnitType.Em),
            color = Chirkle.colors.new,
            modifier = Modifier.semantics { contentDescription = res.getString(R.string.room_new_2) },
        )
    }
}

@Composable
private fun SearchResults(vm: RoomViewModel, onPick: (Message) -> Unit) {
    val res = LocalContext.current.resources
    if (!vm.resultsShown || (vm.query.isBlank() && vm.results.isEmpty())) return
    Surface(Modifier.fillMaxWidth().heightIn(max = 420.dp), tonalElevation = 3.dp, shadowElevation = 6.dp) {
        LazyColumn(Modifier.semantics { contentDescription = res.getString(R.string.room_search_results) }) {
            item { Text(vm.searchStatus, color = Chirkle.colors.muted, modifier = Modifier.padding(16.dp).semantics { liveRegion = LiveRegionMode.Polite }) }
            items(vm.results, key = { it.id }) { m ->
                val accent = MaterialTheme.colorScheme.primary
                Column(Modifier.fillMaxWidth().clickable { onPick(m) }.padding(horizontal = 16.dp, vertical = 8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        m.expand?.author?.let { Text(it.name, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodyMedium) }
                        Text(Formats.time(m.created), color = Chirkle.colors.muted, style = MaterialTheme.typography.labelSmall)
                    }
                    val parts = highlight(m.text, vm.searchWordsShown)
                    Text(
                        androidx.compose.ui.text.buildAnnotatedString {
                            parts.forEachIndexed { i, s ->
                                if (i % 2 == 1) pushStyle(androidx.compose.ui.text.SpanStyle(background = Chirkle.colors.highlight, fontWeight = FontWeight.Bold))
                                append(s)
                                if (i % 2 == 1) pop()
                            }
                        },
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (vm.moreResults) item { TextButton(onClick = vm::searchMore, modifier = Modifier.padding(8.dp)) { Text(stringResource(R.string.room_show_older_results)) } }
        }
    }
}


/** Download an attachment with the system's download manager (a fresh file token in its URL, §17.3). */
private suspend fun download(context: Context, services: chirkle.android.data.repo.ChirkleServices, m: Message, file: String) {
    val token = runCatching { services.tokens.ensure() }.getOrDefault("")
    chirkle.android.ui.download(context, services.api.fileUrl(m, file, token = token).toString(), m.attachmentName(file))
}

/** The header's frosted glass (the room view redesign): the pane at [GLASS], over the list that scrolls under it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun glassBar() = androidx.compose.material3.TopAppBarDefaults.topAppBarColors(
    containerColor = MaterialTheme.colorScheme.surface.copy(alpha = GLASS),
    scrolledContainerColor = MaterialTheme.colorScheme.surface.copy(alpha = GLASS),
)
