// Discover (DESIGN.md §46; web/src/views/discover.ts): every public collection with something in it, as cards two to
// a row (the web's phone layout), sorted Popular, New or Following, searched by its name or its owner's. Follow is a
// pill on the mosaic's corner, so it never crowds the name; following one puts it in Rooms' Collections at once.
package chirkle.android.feature.rooms

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.background
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import chirkle.android.data.lib.attempt
import chirkle.android.data.api.errorMessage
import chirkle.android.data.model.DiscoverItem
import chirkle.android.ui.Avatar
import chirkle.android.ui.Chirkle
import chirkle.android.ui.ChirkleIcons
import chirkle.android.ui.LocalServices
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The sorts, in the tabs' order (the server's names). */
private val SORTS = listOf("popular", "new", "following")

/** How long typing pauses before the search is sent. */
private const val SEARCH_WAIT_MS = 250L

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DiscoverScreen(onBack: () -> Unit, onOpenCollection: (String) -> Unit) {
    val res = LocalContext.current.resources
    val services = LocalServices.current
    val s by services.store.flow.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    var sort by rememberSaveable { mutableStateOf(SORTS[0]) }
    var q by rememberSaveable { mutableStateOf("") }
    var items by remember { mutableStateOf<List<DiscoverItem>?>(null) }
    var more by remember { mutableStateOf(false) }
    var page by remember { mutableIntStateOf(1) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    // A new sort or search starts again from the first page (a search after a pause in typing).
    LaunchedEffect(sort, q) {
        if (q.isNotEmpty()) delay(SEARCH_WAIT_MS)
        loading = true
        error = ""
        attempt { services.api.discover(sort, q.trim(), 1) }
            .onSuccess { items = it.items; more = it.more; page = 1 }
            .onFailure { error = res.getString(R.string.rooms_couldnt_load_the_collections, errorMessage(it)) }
        loading = false
    }

    fun showMore() {
        if (loading) return
        loading = true
        val (at, by) = sort to q
        scope.launch {
            runCatching { services.api.discover(at, by.trim(), page + 1) }
                .onSuccess { next ->
                    if (at == sort && by == q) {
                        val have = items.orEmpty().map { it.id }.toSet()
                        items = items.orEmpty() + next.items.filter { it.id !in have }
                        more = next.more
                        page += 1
                    }
                }
                .onFailure { snackbar.showSnackbar(res.getString(R.string.rooms_couldnt_load_the_collections, errorMessage(it))) }
            loading = false
        }
    }

    fun follow(c: DiscoverItem, on: Boolean) {
        // At once, put back if refused.
        fun set(to: Boolean) {
            items = items?.map { if (it.id == c.id) it.copy(following = to, followers = (it.followers + if (to) 1 else -1).coerceAtLeast(0)) else it }
        }
        set(on)
        scope.launch {
            runCatching { services.api.follow(c.id, on) }
                .onSuccess { services.collections.reload() }
                .onFailure {
                    set(!on)
                    snackbar.showSnackbar(res.getString(if (on) R.string.rooms_couldnt_follow else R.string.rooms_couldnt_stop_following, c.name, errorMessage(it)))
                }
        }
    }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                navigationIcon = { IconButton(onClick = onBack) { Icon(ChirkleIcons.Back, contentDescription = stringResource(R.string.rooms_back_to_the_rooms)) } },
                title = { Text(stringResource(R.string.rooms_discover)) },
            )
        },
    ) { padding ->
        LazyVerticalGrid(
            GridCells.Fixed(2),
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = padding.calculateTopPadding(), bottom = padding.calculateBottomPadding() + 24.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "search", span = { GridItemSpan(maxLineSpan) }) {
                OutlinedTextField(
                    q,
                    { q = it.take(100) },
                    Modifier.fillMaxWidth(),
                    placeholder = { Text(stringResource(R.string.rooms_search_public_collections)) },
                    leadingIcon = { Icon(ChirkleIcons.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(28.dp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                )
            }
            item(key = "lead", span = { GridItemSpan(maxLineSpan) }) {
                Text(stringResource(R.string.rooms_discover_lead), color = Chirkle.colors.muted, style = MaterialTheme.typography.bodyMedium)
            }
            item(key = "tabs", span = { GridItemSpan(maxLineSpan) }) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val following = s.collections?.subs?.size ?: 0
                    for (it in SORTS) {
                        val label = when (it) {
                            "popular" -> stringResource(R.string.rooms_popular)
                            "new" -> stringResource(R.string.rooms_sort_new)
                            else -> stringResource(R.string.rooms_following)
                        }
                        FilterChip(
                            selected = sort == it,
                            onClick = { sort = it },
                            label = { Text(if (it == "following" && following > 0) "$label $following" else label) },
                        )
                    }
                }
            }
            val list = items
            when {
                error.isNotEmpty() -> item(key = "error", span = { GridItemSpan(maxLineSpan) }) {
                    Text(error, color = MaterialTheme.colorScheme.error, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
                }
                list == null -> item(key = "loading", span = { GridItemSpan(maxLineSpan) }) {
                    Text(stringResource(R.string.rooms_loading), color = Chirkle.colors.muted)
                }
                list.isEmpty() -> item(key = "empty", span = { GridItemSpan(maxLineSpan) }) {
                    Text(
                        when {
                            q.isNotBlank() -> stringResource(R.string.rooms_no_public_collection_matches, q.trim())
                            sort == "following" -> stringResource(R.string.rooms_you_dont_follow_any_collections)
                            else -> stringResource(R.string.rooms_no_public_collections_yet)
                        },
                        color = Chirkle.colors.muted,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
                else -> {
                    items(list, key = { it.id }) { c -> DiscoverCard(c, onOpenCollection, ::follow) }
                    if (more) {
                        item(key = "more", span = { GridItemSpan(maxLineSpan) }) {
                            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                                OutlinedButton(onClick = ::showMore, enabled = !loading) {
                                    Text(if (loading) stringResource(R.string.rooms_loading) else stringResource(R.string.rooms_show_more))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** A collection's card: its mosaic with Follow on the corner, the name, its owner's face and name (or "You"), its size. */
@Composable
private fun DiscoverCard(c: DiscoverItem, onOpen: (String) -> Unit, onFollow: (DiscoverItem, Boolean) -> Unit) {
    val hue = Hues[c.id.first().code % Hues.size]
    val tint = hue.copy(alpha = 0.16f).compositeOver(MaterialTheme.colorScheme.background)
    Column {
        Box(Modifier.fillMaxWidth().aspectRatio(1f).clip(RoundedCornerShape(14.dp)).background(tint)) {
            Box(Modifier.fillMaxSize().clickable { onOpen(c.id) }.semantics { contentDescription = c.name }) {
                Preview(c.preview, tint)
            }
            if (!c.mine) FollowPill(c, onFollow, Modifier.align(Alignment.TopEnd).padding(6.dp))
        }
        Column(Modifier.fillMaxWidth().clickable { onOpen(c.id) }.padding(horizontal = 2.dp, vertical = 4.dp).semantics(mergeDescendants = true) {}) {
            Text(c.name, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                c.owner?.let { Avatar(it.asUser(), 14.dp) }
                Text(
                    (if (c.mine) stringResource(R.string.rooms_you) else c.owner?.name.orEmpty()) + " · " + pluralStringResource(R.plurals.rooms_items, c.items, c.items),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    fontSize = 12.sp,
                    color = Chirkle.colors.muted,
                )
            }
        }
    }
}

/** Follow, a frosted pill; Following, filled with a ✓. */
@Composable
private fun FollowPill(c: DiscoverItem, onFollow: (DiscoverItem, Boolean) -> Unit, modifier: Modifier) {
    val label = stringResource(if (c.following) R.string.rooms_following_name else R.string.rooms_follow_name, c.name)
    Surface(
        onClick = { onFollow(c, !c.following) },
        modifier = modifier.heightIn(min = 32.dp).semantics { contentDescription = label },
        shape = CircleShape,
        color = if (c.following) Chirkle.colors.fill else MaterialTheme.colorScheme.surface.copy(alpha = 0.85f),
        contentColor = if (c.following) Chirkle.colors.onFill else MaterialTheme.colorScheme.onSurface,
    ) {
        Row(Modifier.padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (c.following) {
                Icon(ChirkleIcons.Check, contentDescription = null, modifier = Modifier.size(14.dp))
                Spacer(Modifier.size(4.dp))
            }
            Text(stringResource(if (c.following) R.string.rooms_following else R.string.rooms_follow), fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}
