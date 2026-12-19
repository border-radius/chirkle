// A room group's link, /join/<token> (DESIGN.md §47.3; the web's createJoinView in views/invite.ts), set out as a
// room's invite link is (InviteScreen): which rooms it joins and who made it; signed in, one button joins all of them
// and opens the first; a guest is asked to log in (and comes back here, ChirkleNav); someone in all of them already is
// offered them. A link that doesn't work says so, without saying why.
package chirkle.android.feature.room

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import chirkle.android.data.api.ApiError
import chirkle.android.data.api.errorMessage
import chirkle.android.data.lib.parsePb
import chirkle.android.data.model.JoinPreview
import chirkle.android.ui.Chirkle
import chirkle.android.ui.ChirkleIcons
import chirkle.android.ui.LocalServices
import kotlinx.coroutines.launch

private sealed interface JoinPage {
    data object Loading : JoinPage
    data object Gone : JoinPage
    data class Failed(val why: String) : JoinPage
    data class Shown(val p: JoinPreview) : JoinPage
}

private fun until(expires: String): String =
    java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT).format(java.util.Date(parsePb(expires)))

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JoinScreen(token: String, onOpenRoom: (String) -> Unit, onLogIn: () -> Unit, onBack: () -> Unit) {
    val services = LocalServices.current
    val res = androidx.compose.ui.platform.LocalContext.current.resources
    val s by services.store.flow.collectAsStateWithLifecycle()
    val signedIn = s.user != null
    val scope = rememberCoroutineScope()
    var page by remember(token) { mutableStateOf<JoinPage>(JoinPage.Loading) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(token, s.user?.id) {
        page = JoinPage.Loading
        page = runCatching { services.api.joinPreview(token) }.fold(
            { JoinPage.Shown(it) },
            { if ((it as? ApiError)?.status == 404) JoinPage.Gone else JoinPage.Failed(errorMessage(it)) },
        )
    }
    Scaffold(topBar = {
        TopAppBar(
            navigationIcon = { IconButton(onClick = onBack) { Icon(ChirkleIcons.Back, contentDescription = stringResource(R.string.room_back)) } },
            title = { Text(stringResource(R.string.room_invite_link)) },
        )
    }) { padding ->
        Column(
            Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            when (val p = page) {
                JoinPage.Loading -> CircularProgressIndicator()
                JoinPage.Gone -> {
                    Text(stringResource(R.string.room_this_link_doesnt_work), style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
                    Text(stringResource(R.string.room_it_has_expired_or_was_revoked), color = Chirkle.colors.muted)
                }
                is JoinPage.Failed -> Text(stringResource(R.string.room_couldnt_open_invite, p.why), color = MaterialTheme.colorScheme.error)
                is JoinPage.Shown -> {
                    val j = p.p
                    val title = if (j.group.name.isNotEmpty()) stringResource(R.string.room_join_group, j.group.name) else stringResource(R.string.room_join_these_rooms)
                    Text(title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
                    if (j.member) {
                        Text(stringResource(R.string.room_youre_in_these_rooms_already))
                        // Each room opens from here.
                        for (r in j.rooms) TextButton(onClick = { onOpenRoom(r.id) }) { Text("#${r.name}") }
                        return@Column
                    }
                    val n = j.rooms.size
                    Text(
                        if (j.by.isNotEmpty()) pluralStringResource(R.plurals.room_group_invited_you, n, n, j.by, until(j.expires))
                        else pluralStringResource(R.plurals.room_group_youre_invited, n, n, until(j.expires)),
                        color = Chirkle.colors.muted,
                    )
                    for (r in j.rooms) Text("#${r.name}", style = MaterialTheme.typography.titleSmall)
                    if (!signedIn) {
                        Text(stringResource(R.string.room_log_in_to_join))
                        Button(onClick = onLogIn) { Text(stringResource(R.string.room_log_in)) }
                    } else {
                        Button(enabled = !busy, onClick = {
                            busy = true
                            error = ""
                            scope.launch {
                                runCatching { services.api.joinGroup(token) }
                                    .onSuccess { joined ->
                                        // The room list has them before the first opens, so it doesn't say it doesn't exist.
                                        runCatching { services.rooms.reload() }
                                        val first = joined.rooms.firstOrNull()
                                        if (first != null) onOpenRoom(first) else error = res.getString(R.string.room_those_rooms_are_full)
                                    }
                                    .onFailure { e ->
                                        if ((e as? ApiError)?.status == 404) page = JoinPage.Gone
                                        else error = res.getString(R.string.room_couldnt_join, errorMessage(e))
                                    }
                                busy = false
                            }
                        }) { Text(pluralStringResource(R.plurals.room_join_rooms, n, n)) }
                    }
                    if (error.isNotEmpty()) {
                        Text(error, color = MaterialTheme.colorScheme.error, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive })
                    }
                }
            }
        }
    }
}
