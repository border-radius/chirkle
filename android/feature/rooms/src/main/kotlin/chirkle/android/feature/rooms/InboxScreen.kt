// "Mentions & replies" (DESIGN.md §41; web/src/views/inbox.ts): the messages that mention you, the replies to yours and
// the reactions to them, newest first, each opening its message in its room; a moderator's also the reported messages
// (§49), each once with how many reported it and why, and Dismiss. What you hadn't seen is tinted, and opening
// the screen sees it. Something new while it is open comes in at the top.
package chirkle.android.feature.rooms

import android.content.res.Resources
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import chirkle.android.data.lib.title
import chirkle.android.data.model.InboxItem
import chirkle.android.data.model.InboxMessage
import chirkle.android.ui.Avatar
import chirkle.android.ui.Chirkle
import chirkle.android.ui.ChirkleIcons
import chirkle.android.ui.Formats
import chirkle.android.ui.LocalServices
import chirkle.android.ui.swipeAway
import kotlinx.coroutines.launch

/** What a row says happened, after who did it ("mentioned you in #room"). */
internal fun inboxWhat(res: Resources, item: InboxItem, room: String): String {
    val where = if (room.isEmpty()) "" else res.getString(R.string.rooms_in, room)
    item.report?.let { r ->
        val at = if (r.dm) res.getString(R.string.rooms_in_a_direct_message) else where
        val others = r.count - 1
        return if (others > 0) res.getQuantityString(R.plurals.rooms_and_others_reported_a_message_by, others, others, r.author.name, at)
        else res.getString(R.string.rooms_reported_a_message_by, r.author.name, at)
    }
    return when (item.kind) {
        "reaction" -> res.getString(R.string.rooms_reacted_to_your_message, item.emoji, where)
        "reply" -> res.getString(R.string.rooms_replied_to_you, where)
        else -> res.getString(R.string.rooms_mentioned_you, where)
    }
}

/** How many reported a message (DESIGN.md §49), then for each reason: "2 people reported this message · Spam 1 · Abuse 1". */
internal fun inboxReported(res: Resources, r: chirkle.android.data.model.InboxReport): String {
    val reasons = listOf("spam" to R.string.rooms_spam, "abuse" to R.string.rooms_abuse, "other" to R.string.rooms_other)
        .mapNotNull { (k, label) -> r.reasons[k]?.takeIf { it > 0 }?.let { "${res.getString(label)} $it" } }
    return (listOf(res.getQuantityString(R.plurals.rooms_people_reported_this_message, r.count, r.count)) + reasons).joinToString(" · ")
}

/** A message's words on one line, or what it has instead. */
internal fun inboxWords(res: Resources, m: InboxMessage): String =
    m.text.ifEmpty { if (m.files == 1) res.getString(R.string.rooms_attachment) else if (m.files > 1) res.getString(R.string.rooms_attachments, m.files) else res.getString(R.string.rooms_message_deleted) }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InboxScreen(onOpen: (room: String, message: String) -> Unit, onBack: () -> Unit) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val app by services.store.flow.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<InboxItem>>(emptyList()) }
    var cursor by remember { mutableStateOf("") }
    /** Seen before this visit: newer ones are tinted. Null until the first page is in. */
    var seenAt by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    /** Dismiss (a report, §49) didn't reach the server: said under the list. */
    var dismissFailed by remember { mutableStateOf(false) }
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    /** Bumped when a page from the top is in: the list then goes to its first row (below, once the rows are composed). */
    var toTop by remember { mutableStateOf(0) }

    /** You have seen everything listed: the server and the room list's count hear of it. */
    fun seeAll() {
        if (services.store.get().away) return // nobody is looking: seen once the app is back (QA BUG-320)
        val newest = items.firstOrNull()?.created ?: return
        if (newest > (seenAt ?: "") || services.store.get().inbox > 0) {
            services.store.update { it.copy(inbox = 0, inboxFrom = emptyList()) }
            scope.launch { runCatching { services.api.inboxSeen(newest) } }
        }
    }

    /** Rows taken away while the screen is open: a page asked for before may still list them (QA BUG-308). */
    val gone = remember { mutableSetOf<String>() }
    /** Something new came while a page was loading: from the top again once it is in. */
    val again = remember { booleanArrayOf(false) }

    fun load(first: Boolean) {
        if (loading) {
            if (first) again[0] = true
            return
        }
        loading = true
        failed = false
        scope.launch {
            runCatching { services.api.inbox(if (first) "" else cursor) }
                .onSuccess { page ->
                    if (seenAt == null) seenAt = page.seenAt
                    val last = page.items.lastOrNull()?.cursor.orEmpty()
                    // From the top again: the rows shown below that page stay, and how far "Show older" had got (QA
                    // BUG-307). Unless more than a page is new: what is between isn't here, so the list starts over.
                    val old = items
                    val older = if (first && page.more && old.isNotEmpty() && last <= old[0].cursor) old.filter { it.cursor < last } else emptyList()
                    val got = page.items.filter { it.id !in gone }
                    items = if (first) got + older else old + got.filter { n -> old.none { it.id == n.id } }
                    // From the top, the list shows the top: the rows come in above the spinner, and the list would
                    // otherwise keep the spinner in place, at the bottom. Scrolled once the rows are composed: here, the
                    // list would be measured again with the old rows, inside a frame (QA BUG-289).
                    if (first) toTop++
                    if (older.isEmpty()) cursor = if (page.more) last else ""
                    seeAll()
                }
                .onFailure { failed = true }
            loading = false
            if (again[0]) {
                again[0] = false
                load(true)
            }
        }
    }
    LaunchedEffect(Unit) { load(true) }
    LaunchedEffect(app.away) { if (!app.away) seeAll() }
    LaunchedEffect(toTop) { if (toTop > 0) list.scrollToItem(0) }
    // A row taken away while you look (its message deleted, the mention edited out, the reaction taken back) goes,
    // rather than opening a message that isn't there (QA BUG-254).
    LaunchedEffect(Unit) {
        val stop = runCatching {
            services.api.subscribeInbox { ev ->
                if (ev.action == "delete") scope.launch(services.main) {
                    gone += ev.id
                    items = items.filter { it.id != ev.id }
                }
            }
        }.getOrNull() ?: return@LaunchedEffect
        try {
            kotlinx.coroutines.awaitCancellation()
        } finally {
            services.appScope.launch { runCatching { stop() } }
        }
    }
    // Something new while you look (the count went up): the top again.
    LaunchedEffect(Unit) {
        var prev = services.store.get().inbox
        snapshotFlow { app.inbox }.collect { now ->
            if (now > prev) load(true)
            prev = now
        }
    }

    Scaffold(modifier = Modifier.swipeAway(enabled = true, toRight = true, onSwipe = onBack), topBar = {
        TopAppBar(
            navigationIcon = { IconButton(onClick = onBack) { Icon(ChirkleIcons.Back, contentDescription = stringResource(R.string.rooms_back_to_rooms)) } },
            title = { Text(stringResource(R.string.rooms_mentions_replies)) },
        )
    }) { padding ->
        LazyColumn(Modifier.fillMaxSize().padding(padding), state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(items, key = { it.id }) { item ->
                val new = seenAt != null && item.created > seenAt!! && !item.read
                val room = app.rooms[item.room]?.title(app.user?.id).orEmpty()
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(if (new) Chirkle.colors.tint else Color.Transparent)
                        // A report of a room you can't open (a DM) shows what the report kept, and opens nothing.
                        .clickable(enabled = item.report?.open != false, onClickLabel = stringResource(R.string.rooms_open)) { onOpen(item.room, item.message.id) }
                        .padding(12.dp)
                        .semantics(mergeDescendants = true) {},
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Avatar(item.actor, 36.dp)
                    Column(Modifier.weight(1f)) {
                        val muted = Chirkle.colors.muted
                        Text(
                            buildAnnotatedString {
                                withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(item.actor.name) }
                                withStyle(SpanStyle(color = muted)) {
                                    append(inboxWhat(res, item, room))
                                    append("  ")
                                }
                                withStyle(SpanStyle(color = Chirkle.colors.dim, fontSize = 12.sp)) { append(Formats.time(item.created)) }
                            },
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        item.quote?.let {
                            Row(Modifier.padding(top = 4.dp)) {
                                Box(Modifier.size(width = 3.dp, height = 18.dp).background(Chirkle.colors.border, RoundedCornerShape(2.dp)))
                                Text(inboxWords(res, it), color = muted, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(start = 8.dp))
                            }
                        }
                        item.report?.let { r ->
                            Text(inboxReported(res, r), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 2.dp))
                        }
                        Text(inboxWords(res, item.message), maxLines = 3, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 2.dp))
                    }
                    if (item.report != null) TextButton(onClick = {
                        scope.launch {
                            runCatching { services.api.dismissReports(item.message.id) }
                                .onSuccess {
                                    gone += item.id
                                    items = items.filter { it.id != item.id }
                                }
                                .onFailure { dismissFailed = true }
                        }
                    }) { Text(stringResource(R.string.rooms_dismiss)) }
                }
            }
            item(key = "status") {
                Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                    when {
                        loading -> CircularProgressIndicator(Modifier.size(28.dp))
                        dismissFailed -> Text(stringResource(R.string.rooms_couldnt_dismiss), color = Chirkle.colors.muted)
                        failed -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Text(stringResource(R.string.rooms_couldnt_load_your_mentions_and), color = Chirkle.colors.muted)
                            TextButton(onClick = { load(items.isEmpty()) }) { Text(stringResource(R.string.rooms_retry)) }
                        }
                        cursor.isNotEmpty() -> TextButton(onClick = { load(false) }) { Text(stringResource(R.string.rooms_show_older)) }
                        items.isEmpty() && seenAt != null -> Text(
                            stringResource(R.string.rooms_nothing_here_yet_when_someone),
                            color = Chirkle.colors.muted,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}
