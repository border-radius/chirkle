// Keeps the room list and the user's hidden rows in the store (§7.4): one load, one set of realtime
// subscriptions and a reload after every reconnect, for as long as the app runs: for a guest too, who only gets the
// Open Air rooms and has nothing hidden (§23.3). Restarted whenever someone logs in or out. Views only read.
// Unread counts have their own service (unread.ts).

import type { Api } from "./api.ts";
import type { Cache, KeptList } from "./cache.ts";
import type { Room } from "./lib/types.ts";
import { createScope, type Scope } from "./scope.ts";
import { type AppState, listLoad, markHidden, removeRoom, type Store, unmarkHidden, upsertRoom } from "./store.ts";

type Update = ReturnType<typeof upsertRoom>;

/**
 * The rooms as a list load or a live event gave them: current while the list is loaded. Not one an action's answer
 * gave (a DM opened, a room created): it may be older than the events that came before it, e.g. without the `shared`
 * a linked instance added meanwhile. A room view fetches the room only when the store's copy isn't one of these
 * (PERF.md §16).
 */
export const listed = new WeakSet<Room>();

/** Set while a provisional() change runs. */
let quiet = 0;
/**
 * Make a change a load's answer replaces rather than gives way to: a copy kept from last time, shown until the list is
 * in (the kept list, a kept room's own copy). Changes made while a load is out are otherwise taken as newer than it.
 */
export function provisional<T>(fn: () => T): T {
  quiet++;
  try {
    return fn();
  } finally {
    quiet--;
  }
}

export interface Sync {
  /** Load and subscribe, as whoever is logged in now (or as a guest). */
  start(): void;
  /** Unsubscribe and ignore anything still in flight. Leaves the store as it is. */
  stop(): void;
  /** Refetch both lists (also runs on every realtime reconnect, since events may have been missed). */
  reload(): Promise<void>;
}

/**
 * With `cache`, the room list is kept (PERF.md §16): the first load shows the kept one (still "loading") while the
 * server answers, and asks with its ETag, so an unchanged list comes without a body.
 */
export function createSync({ api, store, cache }: { api: Api; store: Store<AppState>; cache?: Cache }): Sync {
  /** The current run; callbacks hold on to theirs, so a restart can't revive them. */
  let scope: Scope | null = null;

  /** The current run is a guest's (§23.3). */
  let guest = true;

  /** Loads are numbered; an answer older than the one in the store is dropped. */
  let issued = 0;
  let applied = 0;

  function apply(s: Scope, update: Update) {
    if (s.active) store.set(update);
  }

  /** Loads out now. */
  let inFlight = 0;
  /**
   * The rooms whose entry in `rooms`, and those whose entry in `hidden`, changed in the store while a load was out,
   * however: a live event, or this tab itself (a room created, a DM opened, a room hidden or shown), which may have no
   * event yet. A load's answer is older, so these are taken from the store as it is then, or left out if gone from it:
   * a room you were just taken out of isn't listed again (§23.4), an archive isn't undone (QA BUG-69), a DM just
   * opened doesn't vanish (QA BUG-107).
   */
  let changed = { rooms: new Set<string>(), hidden: new Set<string>() };
  const track = (st: AppState, prev: AppState) => {
    if (inFlight && !quiet)
      for (const k of ["rooms", "hidden"] as const)
        for (const id of new Set([...st[k].keys(), ...prev[k].keys()])) if (st[k].get(id) !== prev[k].get(id)) changed[k].add(id);
  };
  /** `answer` with the entries in `ids` as they are in `now`. */
  function settle<V>(answer: Map<string, V>, now: Map<string, V>, ids: Set<string>): Map<string, V> {
    for (const id of ids) now.has(id) ? answer.set(id, now.get(id)!) : answer.delete(id);
    return answer;
  }

  /** Show the kept list, unless a load answered first or the store has rooms already (a live event, another run). */
  function seed(s: Scope, seq: number, kept: KeptList | undefined) {
    const now = store.get();
    if (!kept || !s.active || applied >= seq || now.roomsStatus === "ready" || now.rooms.size || now.hidden.size) return;
    provisional(() => store.set({ rooms: new Map(kept.rooms.map((x) => [x.id, x])), hidden: new Map(kept.hidden) }));
  }

  async function load(s: Scope) {
    const seq = ++issued;
    if (!inFlight++) changed = { rooms: new Set<string>(), hidden: new Set<string>() };
    const first = store.get().roomsStatus !== "ready";
    if (first) store.set({ roomsStatus: "loading" });
    store.set(listLoad(1));
    const user = api.currentUser()?.id ?? "";
    const kept = cache?.getList(user).catch(() => undefined);
    if (first) void kept?.then((k) => seed(s, seq, k));
    const sent = cache?.listTag(user);
    let tag = "";
    try {
      const [rooms, hidden] = await Promise.all([
        api.listRooms(
          s.signal,
          kept && {
            tag: sent,
            items: async () => {
              const k = await kept;
              return k && k.tag === sent ? k.rooms : undefined;
            },
            got: (t) => (tag = t),
          },
        ),
        guest ? [] : api.listHidden(s.signal),
      ]);
      if (!s.active || seq < applied) return;
      applied = seq;
      for (const r of rooms) listed.add(r);
      // One store update: one by one, a room the answer lacks would vanish and come back, which views see as a room
      // returning (§23.4).
      const now = store.get();
      store.set({
        rooms: settle(new Map(rooms.map((x) => [x.id, x])), now.rooms, changed.rooms),
        hidden: settle(new Map(hidden.map((x) => [x.room, x.id])), now.hidden, changed.hidden),
        roomsStatus: "ready",
      });
      // Kept as the server gave it, when it changed (rewritten on every load, it would cost a write per reconnect).
      if (cache && kept && tag) {
        const pairs = hidden.map((x): [string, string] => [x.room, x.id]);
        void kept.then((k) => {
          if (api.currentUser()?.id !== user) return;
          if (!k || k.tag !== tag || JSON.stringify(k.hidden) !== JSON.stringify(pairs)) cache.putList(user, { rooms, hidden: pairs, tag });
        });
      }
    } catch {
      if (s.active && seq >= applied) store.set({ roomsStatus: "error" });
    } finally {
      inFlight--;
      store.set(listLoad(-1));
    }
  }

  return {
    start() {
      if (scope) return;
      const s = createScope();
      scope = s;
      guest = !api.currentUser();
      s.defer(store.subscribe(track));
      s.sub(
        api.subscribeRooms((action, room) => {
          if (action !== "delete") listed.add(room);
          apply(s, action === "delete" ? removeRoom(room.id) : upsertRoom(room));
        }),
      );
      if (!guest) {
        s.sub(api.subscribeHidden((action, row) => apply(s, action === "delete" ? unmarkHidden(row.id) : markHidden(row.room, row.id))));
      }
      s.defer(
        api.onConnect((reconnect) => {
          if (reconnect && s.active) void load(s);
        }),
      );
      void load(s);
    },
    stop() {
      scope?.dispose();
      scope = null;
    },
    async reload() {
      if (scope) await load(scope);
    },
  };
}
