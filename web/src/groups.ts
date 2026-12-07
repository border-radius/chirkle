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
}

export function createGroups({ api, store }: { api: Api; store: Store<AppState> }): GroupsService {
  let scope: Scope | null = null;
  /** Saves out now: a live event or load from before they are in mustn't put the old groups back meanwhile. */
  let saving = 0;
  let issued = 0;

  async function load(s: Scope) {
    const seq = ++issued;
    const groups = await api.roomGroups(s.signal).catch(() => null);
    if (groups && s.active && seq === issued && !saving) store.set({ groups });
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
    async save(groups) {
      const s = scope;
      if (!s) return;
      store.set({ groups });
      saving++;
      issued++; // a load already out answers from before this
      let kept: RoomGroup[];
      try {
        kept = await api.saveRoomGroups(groups);
      } catch (e) {
        saving--;
        if (s.active) void load(s);
        throw e;
      }
      saving--;
      if (s.active && store.get().groups === groups) store.set({ groups: kept });
    },
  };
}
