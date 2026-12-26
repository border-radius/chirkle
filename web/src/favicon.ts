// Unread badge on the tab (§22.4): the favicon shows how many messages are unread across every room and DM that has
// a badge in the room list (§18.4), and the title starts with it, e.g. "(3) #general – Chirkle": the open room's name, then
// the site's title (§24).

import { lazyChunk } from "./lib/chunk.ts";
import { roomTitle } from "./lib/rooms.ts";
import { type AppState, type Store, unreadCount } from "./store.ts";

/** Unread messages over every room with a badge. */
export function totalUnread(s: AppState): number {
  let n = 0;
  for (const r of s.rooms.values()) n += unreadCount(s, r);
  return n;
}

/** What the badge says: nothing for 0, "99+" past 99. */
export const badgeLabel = (n: number): string => (n <= 0 ? "" : n > 99 ? "99+" : String(n));

/** The app icon, a speech bubble (`web/public/icons/icon.svg`, which `index.html` names too): the favicon as it is. */
export const ICON = "/icons/icon.svg";

/** The tab's title: the unread count, the open room and the site's title, e.g. "(3) #general – Chirkle". */
export function tabTitle(s: AppState, label: string): string {
  const room = s.activeRoomId ? s.rooms.get(s.activeRoomId) : undefined;
  const title = room ? `${roomTitle(room, s.user)} – ${s.site.title}` : s.site.title;
  return label ? `(${label}) ${title}` : title;
}

/** At most one new icon in this long: a burst of messages in a background tab drew and encoded one each (PERF.md §16). */
export const ICON_GAP_MS = 500;
/** Drawn by a chunk of its own, loaded once there is a count: not on the first load's path (PERF.md §16). */
const iconFor = (label: string): Promise<string> =>
  lazyChunk(() => import("./favicon-badge.ts"))
    .then((m) => m.badgedIcon(label))
    .catch(() => ICON);

/** Keep the favicon and the title in step with the unread counts. Returns a function that stops it. */
export function startFavicon(store: Store<AppState>, doc: Document = document): () => void {
  const title = doc.title;
  let shown: string | null = null;
  /** When the icon last changed, and the change waiting for ICON_GAP_MS to pass. */
  let iconAt = Number.NEGATIVE_INFINITY;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  // Firefox ignores a new href on the icon's <link>, so each change puts in a fresh one, once its icon is drawn and
  // only if no newer count came in meanwhile. The count is on it as `data-badge` too.
  const setIcon = async (label: string) => {
    const href = label ? await iconFor(label) : ICON;
    if (label !== shown) return;
    const link = doc.createElement("link");
    link.rel = "icon";
    link.href = href;
    link.dataset.badge = label;
    const old = doc.querySelector('link[rel="icon"]');
    old ? old.replaceWith(link) : doc.head.append(link);
  };
  const render = (s: AppState) => {
    const label = badgeLabel(totalUnread(s));
    if (label !== shown) {
      shown = label;
      // The title changes at once; the icon at most every ICON_GAP_MS, with the latest count.
      if (!waiting) {
        const wait = iconAt + ICON_GAP_MS - performance.now();
        if (wait <= 0) {
          iconAt = performance.now();
          void setIcon(label);
        } else
          waiting = setTimeout(() => {
            waiting = undefined;
            iconAt = performance.now();
            if (shown !== null) void setIcon(shown);
          }, wait);
      }
    }
    const t = tabTitle(s, label);
    if (doc.title !== t) doc.title = t;
  };
  render(store.get());
  const off = store.subscribe((s, prev) => {
    if (
      s.unread !== prev.unread ||
      s.rooms !== prev.rooms ||
      s.hidden !== prev.hidden ||
      s.activeRoomId !== prev.activeRoomId ||
      s.away !== prev.away ||
      s.site !== prev.site ||
      s.user !== prev.user
    )
      render(s);
  });
  return () => {
    off();
    clearTimeout(waiting);
    waiting = undefined;
    doc.title = title;
    shown = "";
    void setIcon("");
  };
}
