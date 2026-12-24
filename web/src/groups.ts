// Room groups (§47): keeps your groups in the store (`groups`) for as long as someone is logged in, loaded once and
// then live (your other tabs and devices save the same row), and again on every reconnect. A change shows at once and
// is saved after; refused, the groups go back to what the server has and the change's promise rejects.

import type { Api } from "./api.ts";
import type { RoomGroup } from "./lib/types.ts";
import { createScope, type Scope } from "./scope.ts";
import type { AppState, Store } from "./store.ts";

export interface GroupsService {
  start(): void;
  stop(): void;
  /** Replace your groups: shown at once, then saved. Rejects (with the groups put back) when the server refuses. */
  save(groups: RoomGroup[]): Promise<void>;
  /** Once the saves asked for so far are in (or refused): what is asked of the server then goes by them. */
  settled(): Promise<unknown>;
}

export function createGroups({ api, store }: { api: Api; store: Store<AppState> }): GroupsService {
  let scope: Scope | null = null;
  /** Saves out now: a live event or load from before they are in mustn't put the old groups back meanwhile. */
  let saving = 0;
  let issued = 0;
  /** The saves, one at a time in order: two sent at once (New, then its name) could reach the server swapped. */
  let queue: Promise<unknown> = Promise.resolve();

  async function load(s: Scope) {
    const seq = ++issued;
    // Read while a save is out, the server may answer from before it: that save's own answer is newer.
    const overlapped = saving > 0;
    const groups = await api.roomGroups(s.signal).catch(() => null);
    if (groups && s.active && seq === issued && !saving && !overlapped) store.set({ groups });
  }

  return {
    start() {
      if (scope) return;
      const s = createScope();
      scope = s;
      const live = api.subscribeRoomGroups((groups) => s.active && !saving && store.set({ groups }));
      s.sub(live);
      // A change saved after the first read but before the server had the subscription reaches neither: read again
      // once it is in (as collections.ts does, QA BUG-170).
      void live.then(
        () => {
          if (s.active) void load(s);
        },
        () => {},
      );
      s.defer(api.onConnect((reconnect) => reconnect && s.active && void load(s)));
      void load(s);
    },
    stop() {
      scope?.dispose();
      scope = null;
      saving = 0;
    },
    settled: () => queue,
    async save(groups) {
      const s = scope;
      if (!s) return;
      store.set({ groups });
      saving++;
      issued++; // a load already out answers from before this
      let kept: RoomGroup[];
      const sent = queue.then(() => api.saveRoomGroups(groups));
      queue = sent.catch(() => {});
      try {
        kept = await sent;
      } catch (e) {
        // Only this session's count: stop() zeroed it, and a save from before must not take the next one's below 0.
        if (scope === s) saving--;
        if (s.active) void load(s);
        throw e;
      }
      if (scope === s) saving--;
      if (s.active && store.get().groups === groups) store.set({ groups: kept });
    },
  };
}
