// Room groups (DESIGN.md §47): web/src/groups.ts. Keeps your groups in the store (`groups`) for as long as someone is
// logged in: loaded once, then live (your other devices and the web save the same row), and again on every reconnect.
// A change shows at once and is saved after; refused, the groups go back to what the server has and save() throws.
// On a server from before room groups (GET /api/chat/groups a 404), `groups` stays null and nothing shows.
package chirkle.android.data.repo

import chirkle.android.data.api.ChirkleApi
import chirkle.android.data.model.RoomGroup
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

class GroupsSync(private val api: ChirkleApi, private val store: Store, private val main: CoroutineDispatcher) {
    private var run: Run? = null
    /** Saves out now: a live event or a load from before they are in mustn't put the old groups back meanwhile. */
    private var saving = 0
    private var issued = 0
    /** The saves, one at a time in order: two sent at once (New, then its name) could reach the server swapped. */
    private val queue = Mutex()

    fun start() {
        if (run != null) return
        val r = Run(null, main)
        run = r
        r.scope.launch {
            launch { api.connects.collect { reconnect -> if (reconnect) load(r) } }
            if (!load(r)) return@launch
            val off = runCatching { api.subscribeRoomGroups { g -> r.post { if (saving == 0) store.update { it.copy(groups = g) } } } }.getOrNull()
                ?: return@launch
            if (!r.active) {
                Run.cleanup(off)
                return@launch
            }
            r.defer { Run.cleanup(off) }
            // A change saved after the first read but before the server had the subscription reaches neither: read again
            // once it is in (as the web's groups.ts and CollectionsSync do).
            load(r)
        }
    }

    fun stop() {
        run?.dispose()
        run = null
        saving = 0
    }

    /** Read your groups; false when the server has no room groups. */
    private suspend fun load(r: Run): Boolean {
        val seq = ++issued
        // Read while a save is out, the server may answer from before it: that save's own answer is newer.
        val overlapped = saving > 0
        val groups = try {
            api.roomGroups()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            return true
        } ?: return false
        if (r.active && seq == issued && saving == 0 && !overlapped) store.update { it.copy(groups = groups) }
        return true
    }

    /** Once the saves asked for so far are in (or refused): what is asked of the server then goes by them. */
    suspend fun settled() = queue.withLock {}

    /** Replace your groups: shown at once, then saved. Throws (with the groups put back) when the server refuses. */
    suspend fun save(groups: List<RoomGroup>) {
        val r = run ?: return
        store.update { it.copy(groups = groups) }
        saving++
        issued++ // a load already out answers from before this
        val kept = try {
            queue.withLock { api.saveRoomGroups(groups) }
        } catch (e: Exception) {
            // Only this run's count: stop() zeroed it.
            if (run === r) saving--
            if (r.active) r.scope.launch { load(r) }
            throw e
        }
        if (run === r) saving--
        if (r.active && store.get().groups === groups) store.update { it.copy(groups = kept) }
    }
}
