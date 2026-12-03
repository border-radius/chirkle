// Unread counts (§18.3): keeps `unread` in the store and tells the server what has been read, for as long as someone
// is logged in. The room view only reports what it shows (`open(roomId).seen(created, caughtUp)`); this module owns the
// counting, the batching of reads, retries, and whose session a read belongs to.

import { type Api, ApiError, type UnreadCounts } from "./api.ts";
import { createScope, type Scope } from "./scope.ts";
import { type AppState, bumpUnread, clearUnread, listLoad, type Store } from "./store.ts";

export interface Unread {
  /** Load the counts and follow them live. Call once a user is logged in. */
  start(): void;
  /** Unsubscribe and ignore anything still in flight. Pending reads are dropped: flush() first to keep them. */
  stop(): void;
  /** Refetch the counts soon (several calls in a row make one request). */
  refresh(): void;
  /** Send every pending read now (before the session ends, e.g. on logout). */
  flush(): void;
  /** Start reading a room (the room view, while mounted). */
  open(roomId: string): RoomReader;
}

export interface RoomReader {
  /**
   * The messages up to `created` (a message's `created`) have been on screen: read. `caughtUp` is whether that was
   * the newest one (the room's count is then cleared). Cheap to call on every render and scroll.
   */
  seen(created: string, caughtUp: boolean): void;
  /**
   * Leaving the room: send a pending read now. `caughtUp` is whether the newest messages were on screen at the end;
   * if not, messages may have arrived unseen (they aren't counted live in the room you are in), so refetch.
   */
  close(caughtUp: boolean): void;
}

export interface UnreadTiming {
  /** How long refresh() waits for more calls before it fetches. */
  refreshMs: number;
  /** How long reads are batched before the server is told. */
  readMs: number;
  /** The first wait before a failed read is sent again; it doubles each time, up to MAX_RETRY_MS. */
  retryMs: number;
}

const TIMING: UnreadTiming = { refreshMs: 250, readMs: 1000, retryMs: 2000 };
const MAX_RETRY_MS = 60_000;
/** How long after a mark its event is taken for its echo (it comes once the mark is stored, PERF.md §16). */
const ECHO_MS = 10_000;

export function createUnread({ api, store, timing = TIMING }: { api: Api; store: Store<AppState>; timing?: UnreadTiming }): Unread {
  /** The current run; callbacks hold on to theirs, so a restart can't revive them. */
  let scope: Scope | null = null;
  /**
   * The live +1s received while a count request is in flight. Those its answer doesn't account for (`ids`) are added
   * back on top (never refetched: a busy room would starve the counts, QA).
   */
  let recent: { room: string; id: string }[] = [];
  /**
   * The recent messages the counts in the store account for: their live events, late, are already counted (QA BUG-106).
   * Not reset by start(): a new session's events are all of messages newer than any of these.
   */
  let accounted = new Set<string>();
  let inFlight = 0;
  /** `at` of the counts in the store: an older answer that arrives late is dropped. */
  let countedAt = "";
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The open room while its newest messages are on screen (its reader last said `caughtUp`): its count is the room
   * view's to clear, and what arrives in it is read as it comes. Scrolled up, or opened at its first unread message, it
   * keeps the server's count, badge included: the rest is still unread (2026-11-02, user).
   */
  let following: string | null = null;
  /** Readers with a read not sent yet. */
  const pending = new Set<{ send(): void }>();
  /**
   * The open rooms' readers, to mark again (at the same position) when a reaction to you comes in while you read: the
   * server then has it seen there, not new in the inbox (§41.4).
   */
  const reading = new Map<string, () => boolean>();
  /**
   * This tab's latest mark in each room, and when it was sent: its own event comes back (subscribeReads), usually once
   * another room is open, and was counted as a read on another device: a refetch on every room switch (PERF.md §16).
   */
  const marks = new Map<string, { at: string; t: number }>();

  const load = (s: Scope) =>
    counting(
      s,
      api.unreadCounts(s.signal).catch(() => null),
    );

  /** Put the counts `answer` brings in the store: asked for now (the live +1s from now on are noted, see `recent`). */
  async function counting(s: Scope, answer: Promise<UnreadCounts | null>) {
    inFlight++;
    store.set(listLoad(1));
    try {
      const res = await answer;
      if (!res || !s.active || res.at < countedAt) return;
      countedAt = res.at;
      accounted = new Set(res.ids);
      const unread = new Map(Object.entries(res.rooms));
      for (const b of recent) if (!accounted.has(b.id)) unread.set(b.room, (unread.get(b.room) ?? 0) + 1);
      // The room you are caught up in is the room view's to clear; the server may not have its latest read yet. Not
      // while the tab is away: then the room view reads nothing, and the server's count is the one to show.
      const mentions = new Map(Object.entries(res.mentions ?? {}));
      const mentionsFrom = new Map(Object.entries(res.mentions_from ?? {}));
      if (following && !store.get().away) {
        unread.delete(following);
        mentions.delete(following);
        mentionsFrom.delete(following);
      }
      store.set({ unread, mentions, mentionsFrom, inbox: res.inbox ?? 0, inboxFrom: res.inbox_from ?? [] });
    } finally {
      store.set(listLoad(-1));
      if (--inFlight === 0) recent = [];
    }
  }

  function refresh() {
    const s = scope;
    if (!s) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => void load(s), timing.refreshMs);
  }

  function open(roomId: string): RoomReader {
    /** The session this reader belongs to: reads are never sent from another one. */
    const s = scope;
    /** Whose reads these are: the session is shared with other tabs, which may switch it to someone else. */
    const reader = store.get().user?.id ?? "";
    /** Read up to here: sent, or about to be when `timer` fires. */
    let readAt = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    /** Failed sends in a row: the next retry waits longer. */
    let failures = 0;
    /** What the last seen() said: not caught up, the count is fetched again once a read is in. */
    let caughtUpNow = false;
    /** A reaction came in while reading (again()): the inbox count is fetched once the mark is in. */
    let reacted = false;
    const live = () => !closed && !!s?.active && s === scope;

    const self = {
      /** Resolves true once the answer's counts are in the store, false when they still have to be asked for. */
      send(): Promise<boolean> | undefined {
        clearTimeout(timer);
        timer = undefined;
        pending.delete(self);
        if (!s?.active || api.currentUser()?.id !== reader) return; // never as someone else
        const at = readAt;
        const counted = reacted;
        reacted = false;
        // What is still unread below the screen: the server counts it. So does the inbox's count: a mention or reply
        // read in its room is seen there too, and a reaction (§41.4). Asked for with the mark, as its answer.
        marks.set(roomId, { at, t: Date.now() });
        const recount = () => !caughtUpNow || !!store.get().inbox || counted;
        const ask = recount();
        const marked = api.markRead(roomId, at, ask || undefined);
        const counts =
          ask && s
            ? counting(
                s,
                marked.then(
                  (r) => r ?? null,
                  () => null,
                ),
              )
            : undefined;
        return marked.then(
          async (res) => {
            failures = 0;
            await counts;
            if (res) return true;
            if (recount() && live()) refresh();
            return false;
          },
          (e: unknown) => {
            // Offline, or the server in trouble: sent again a little later. Nothing else may ask (the room on screen
            // doesn't change), and the room would stay unread everywhere (QA BUG-162). A refusal is final.
            reacted ||= counted;
            const status = e instanceof ApiError ? e.status : 0;
            if ((status >= 400 && status < 500 && status !== 429) || !live() || timer) return false;
            pending.add(self);
            timer = setTimeout(self.send, Math.min(timing.retryMs * 2 ** Math.min(failures++, 5), MAX_RETRY_MS));
            return false;
          },
        );
      },
    };

    /** Mark again where it is: a reaction came in while the room is read. Whether a mark is on its way. */
    const again = () => {
      if (!live() || !readAt || store.get().away) return false;
      reacted = true;
      if (timer) return true;
      pending.add(self);
      timer = setTimeout(self.send, timing.readMs);
      return true;
    };
    reading.set(roomId, again);

    return {
      seen(created, caughtUp) {
        if (!live()) return;
        caughtUpNow = caughtUp;
        if (caughtUp) following = roomId;
        else if (following === roomId) following = null;
        // Even with nothing new: a count fetched while the tab was away may include what was already read. Not before
        // the newest message: the rest is still unread (close() refetches the count).
        if (caughtUp) store.set(clearUnread(roomId));
        if (created <= readAt) return;
        readAt = created;
        if (timer) return;
        pending.add(self);
        timer = setTimeout(self.send, timing.readMs);
      },
      close(caughtUp) {
        if (closed) return;
        if (following === roomId) following = null;
        const sent = timer ? self.send() : undefined;
        if (live()) {
          if (caughtUp) store.set(clearUnread(roomId));
          // After the read is in: counted before it, the messages just read would show as unread again.
          else if (sent) void sent.then((counted) => counted || refresh());
          else refresh();
        }
        closed = true;
        if (reading.get(roomId) === again) reading.delete(roomId);
      },
    };
  }

  return {
    start() {
      if (scope) return;
      const s = createScope();
      scope = s;
      countedAt = "";
      s.defer(() => clearTimeout(refreshTimer));
      s.sub(
        api.subscribeAllMessages((action, m) => {
          if (!s.active) return;
          const { user, away, unread } = store.get();
          // The room you are caught up in is read as it arrives (the room view reports it), unless the tab is away;
          // scrolled up, it stays unread. Your own messages never count.
          if (action === "create" && m.author !== user?.id && (m.room !== following || away) && !accounted.has(m.id)) {
            if (inFlight) recent.push({ room: m.room, id: m.id });
            store.set(bumpUnread(m.room));
          } else if (action === "update" && m.deleted && unread.has(m.room)) refresh(); // was it unread?
        }),
      );
      // A mention, reply or reaction for you, or one taken back (§41): counted again. A reaction in the room you are
      // reading is seen there (§41.4).
      s.sub(
        api.subscribeInbox((ev) => {
          if (!s.active) return;
          // Counted once that mark is in (its answer refetches), not before: the badge would blink.
          if (ev.action === "create" && ev.kind === "reaction" && reading.get(ev.room)?.()) return;
          refresh();
        }),
      );
      s.sub(
        api.subscribeReads((_action, row) => {
          // Read in another tab or on another device. The room you are caught up in is already at 0 here, unless the
          // tab is away.
          // Not the echo of this tab's own mark (no further than it, lately): nothing new to count.
          const mine = marks.get(row.room);
          if (mine && row.last_read_at && row.last_read_at <= mine.at && Date.now() - mine.t < ECHO_MS) return;
          if (s.active && (row.room !== following || store.get().away)) refresh();
        }),
      );
      s.defer(
        api.onConnect((reconnect) => {
          if (reconnect && s.active) void load(s);
        }),
      );
      // A room you can now see (you were added to a private room, §23.2) may already have messages for you.
      // Leaving the tab: the open room may have messages that arrived unseen (scrolled up), which only the server
      // counts. What was read is sent first.
      s.defer(
        store.subscribe((st, prev) => {
          if (!s.active) return;
          if (prev.roomsStatus === "ready" && st.rooms !== prev.rooms && [...st.rooms.keys()].some((id) => !prev.rooms.has(id))) refresh();
          if (st.away && !prev.away && st.activeRoomId) {
            for (const r of [...pending]) r.send();
            refresh();
          }
        }),
      );
      void load(s);
    },
    stop() {
      pending.clear();
      scope?.dispose();
      scope = null;
    },
    refresh,
    flush() {
      for (const r of [...pending]) r.send();
    },
    open,
  };
}
