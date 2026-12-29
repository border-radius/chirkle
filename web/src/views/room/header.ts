// Room header (§7.1, §16.5): back link, room title, a private room's members (opening the access dialog), the search
// (§29) and media (§30) buttons and the room actions menu (room access, hide, archive, notify of every message (§34.5),
// jump to beginning). A DM shows the other member's avatar and name, and can be closed but never archived; a moderator
// bans or unbans the other member from its menu (§36). A private or Open
// Air room says so next to its name (§23.1); a guest only gets "Jump to beginning" (§23.3). A room shared with other
// instances has 🔗 after its name, which says where else it is held, and when its home can't be reached (§33.9, §33.7),
// in a tooltip. The header floats as a pill (the floating header redesign); its error shows under it, in the room's top
// block (room.ts places `error`), not as a row inside it.

import type { RoomActions } from "../../actions.ts";
import { errorMessage } from "../../api.ts";
import { h } from "../../dom.ts";
import { canManage, isSaved, otherMember, roomTitle, sharedNote, VISIBILITY, visibilityOf } from "../../lib/rooms.ts";
import type { Room, User } from "../../lib/types.ts";
import * as S from "../../strings/room-header.ts";
import { type AvatarUrl, avatar, dmAvatar } from "../../ui/avatar.ts";
import { createActionMenu, type MenuItem } from "../../ui/menu.ts";

export interface RoomHeader {
  readonly el: HTMLElement;
  /** Why the last action failed, "" (and hidden) otherwise: the room puts it under the header. */
  readonly error: HTMLElement;
  update(state: { room: Room | undefined; hidden: boolean; me: User | null }): void;
}

export function createRoomHeader(opts: {
  titleId: string;
  actions: RoomActions;
  avatarUrl: AvatarUrl;
  onJumpToBeginning: () => void;
  /** Search the room's messages (§29). */
  onSearch: () => void;
  /** Show the room's images and videos as a grid (§30). */
  onMedia: () => void;
  /** "Room access…" (the creator) or "Members" (the others, in a private room): open the access dialog (§23.2). */
  onAccess: () => void;
  /** A DM was closed from this menu. */
  onClosed: () => void;
  /** "Profile settings" in your saved messages' menu (§16.8): open your profile. */
  onProfile: () => void;
  /** An admin's, from their saved messages too (§50): the site settings, and the statistics page. */
  onSite: () => void;
  onStats: () => void;
  /** The notification choices changed (§34.5): app.ts follows them, if it doesn't yet. */
  onNotify: () => void;
  /** A moderator's Ban or Unban in a DM's menu (§36): whether the other member is banned, asked each time it opens. */
  isBanned?: (userId: string) => Promise<boolean>;
  onBan?: (userId: string, banned: boolean) => void;
  signal: AbortSignal;
}): RoomHeader {
  const { actions, signal } = opts;
  const title = h("h1", { id: opts.titleId });
  const error = h("p", { class: "room-error", role: "alert" });
  const menu = createActionMenu({ label: S.ROOM_ACTIONS, signal });
  const search = h("button", {
    type: "button",
    class: "icon-button search-toggle ic i-search",
    "aria-label": S.SEARCH_MESSAGES,
    "aria-expanded": "false",
    title: S.SEARCH_MESSAGES,
    on: { click: opts.onSearch },
    signal,
  });
  // Has the search button's class too, but comes after it: closing search focuses the first `.search-toggle`.
  const media = h("button", {
    type: "button",
    class: "icon-button search-toggle ic i-media",
    "aria-label": S.MEDIA,
    title: S.MEDIA,
    on: { click: opts.onMedia },
    signal,
  });
  // A private room's members (§23.2): a few faces and how many, opening the access dialog.
  const members = h("button", { type: "button", class: "room-members", hidden: true, on: { click: opts.onAccess }, signal });
  const el = h("header", { class: "room-header" }, [
    h("a", { href: "/", class: "back ic i-back", "aria-label": S.BACK_TO_ROOMS }),
    // The shared note goes under the name, as a subtitle, so the header keeps its one row (§33.9).
    h("div", { class: "room-heading" }, [title]),
    members,
    search,
    media,
    menu.el,
  ]);
  /** What the title shows, to rebuild it only when that changes (the avatar is an image). */
  let shown = "";
  let last: Parameters<RoomHeader["update"]>[0] | undefined;
  /** Whether the DM's other member is banned (§36), as the server said when the menu last opened. */
  let banned: { user: string; banned: boolean } | null = null;

  /** Someone this moderator can ban from a DM's menu: this instance's people only (§36.4). */
  function bannable(room: Room | undefined, me: User | null): User | undefined {
    if (!me?.moderator || !opts.isBanned || !opts.onBan || !room) return undefined;
    const other = otherMember(room, me);
    return other && other.id !== me.id && !other.instance ? other : undefined;
  }
  menu.el.addEventListener(
    "toggle",
    () => {
      const other = menu.el.open && last ? bannable(last.room, last.me) : undefined;
      if (!other) return;
      opts.isBanned!(other.id).then(
        (b) => {
          if (signal.aborted) return;
          banned = { user: other.id, banned: b };
          if (last) update(last);
        },
        () => {}, // not known: no item
      );
    },
    { signal },
  );

  /** Notify of every message here (§34.5): flip it in notify.ts's choices (chat.notify), without loading notify.ts. */
  async function setNotifyAll(id: string, on: boolean) {
    const p = notifyPrefs();
    const rooms = (Array.isArray(p.rooms) ? p.rooms : []).filter((r) => r !== id);
    if (on) rooms.push(id);
    p.rooms = rooms;
    // Nothing chosen yet to alert with: a pop-up, as ticking DMs on the profile page does.
    if (on && !p.popup && !p.sound) p.popup = true;
    try {
      if (rooms.length || Object.values(p).some((v) => v === true)) localStorage.setItem(NOTIFY_KEY, JSON.stringify(p));
      else localStorage.removeItem(NOTIFY_KEY);
    } catch {}
    if (last) update(last);
    opts.onNotify();
    if (!on || !p.popup || p.sound) return;
    const perm = globalThis.Notification?.permission;
    if (perm === "default") await Notification.requestPermission().catch(() => {});
    if (!signal.aborted && globalThis.Notification?.permission !== "granted")
      error.textContent = S.THIS_BROWSER_BLOCKS_NOTIFICATIONS_HERE_ALLOW;
  }

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      error.textContent = "";
      return true;
    } catch (e) {
      // Say why: network trouble, rate limiting or the server's reason (QA BUG-39).
      if (!signal.aborted) error.textContent = S.thatDidntWork(errorMessage(e));
      return false;
    }
  }

  /** Asked again when the menu next opens. */
  function setBan(user: string, b: boolean) {
    banned = null;
    opts.onBan?.(user, b);
  }

  function dmItems(room: Room, hidden: boolean, me: User | null): MenuItem[] {
    const other = bannable(room, me);
    const ban: MenuItem | null =
      other && banned?.user === other.id
        ? banned.banned
          ? { label: S.UNBAN, run: () => setBan(other.id, false), sep: true }
          : {
              label: S.BAN,
              confirm: { text: S.banTheyAreSignedOutEverywhere(other.name), action: S.BAN_ACTION },
              run: () => setBan(other.id, true),
              sep: true,
            }
        : null;
    // Your saved messages (§16.8) are what your name in the sidebar opens: your profile is one step further.
    const saved = isSaved(room, me);
    const profile: MenuItem[] = saved ? [{ label: S.PROFILE_SETTINGS, run: opts.onProfile, icon: "i-user" }] : [];
    if (saved && me?.admin) {
      profile.push(
        { label: S.SITE_SETTINGS, run: opts.onSite, icon: "i-globe" },
        { label: S.USAGE_STATISTICS, run: opts.onStats, icon: "i-eye" },
      );
    }
    // They are never closed either: your name always leads to them. (Ones closed before can still be reopened.)
    const close: MenuItem[] = hidden
      ? [{ label: S.REOPEN_CONVERSATION, run: () => void act(() => actions.unhide(room.id)), sep: saved }]
      : saved
        ? []
        : [
            {
              label: S.CLOSE_CONVERSATION,
              run: () =>
                void act(() => actions.hide(room.id)).then((ok) => {
                  if (ok) opts.onClosed();
                }),
            },
          ];
    return [
      ...profile,
      ...close,
      ...(ban ? [ban] : []),
      { label: S.JUMP_TO_BEGINNING, run: opts.onJumpToBeginning, icon: "i-top", sep: true },
    ];
  }

  function items(room: Room | undefined, hidden: boolean, mine: boolean, me: User | null): MenuItem[] {
    if (room?.kind === "dm") return dmItems(room, hidden, me);
    const guest = !me;
    const out: MenuItem[] = [];
    if (guest) return [{ label: S.JUMP_TO_BEGINNING, run: opts.onJumpToBeginning, icon: "i-top" }];
    if (room && (mine || visibilityOf(room) === "private")) {
      out.push({
        label: mine ? S.ROOM_ACCESS : S.membersMenu(room.members?.length ?? 0),
        run: opts.onAccess,
        icon: "i-users",
        ...(mine ? { value: VISIBILITY[visibilityOf(room)].label } : {}),
      });
    }
    // Hiding an archived room is pointless (it is listed under Archived), but one hidden before it was
    // archived must still be unhidable, or it would silently come back hidden after an unarchive.
    if (room && (!room.archived || hidden)) {
      out.push(
        hidden
          ? { label: S.UNHIDE_ROOM, run: () => void act(() => actions.unhide(room.id)), icon: "i-eyeoff" }
          : { label: S.HIDE_ROOM, run: () => void act(() => actions.hide(room.id)), icon: "i-eyeoff" },
      );
    }
    if (room && mine) {
      out.push(
        room.archived
          ? { label: S.UNARCHIVE_ROOM, run: () => void act(() => actions.setArchived(room.id, false)), icon: "i-archive" }
          : {
              label: S.ARCHIVE_ROOM,
              confirm: { text: S.archiveItBecomesReadOnlyFor(room.name), action: S.ARCHIVE },
              run: () => void act(() => actions.setArchived(room.id, true)),
              icon: "i-archive",
            },
      );
    }
    if (room && (!room.archived || notifyAll(room.id))) {
      const on = notifyAll(room.id);
      out.push({
        label: S.NOTIFY_OF_EVERY_MESSAGE,
        hint: on ? S.ON_YOU_HEAR_ABOUT_EVERYTHING_HERE : S.OFF_ONLY_MENTIONS_AND_REPLIES_TO,
        run: () => void setNotifyAll(room.id, !on),
        icon: "i-bell",
        checked: on,
        sep: true,
      });
    }
    out.push({ label: S.JUMP_TO_BEGINNING, run: opts.onJumpToBeginning, icon: "i-top", sep: out.length > 0 });
    return out;
  }

  function update(state: Parameters<RoomHeader["update"]>[0]) {
    last = state;
    const { room, hidden, me } = state;
    const other = room ? otherMember(room, me) : undefined;
    const text = room ? roomTitle(room, me) : "";
    const vis = room && !other ? visibilityOf(room) : "public";
    const note = room ? sharedNote(room) : "";
    const saved = !!room && isSaved(room, me);
    const key = JSON.stringify([text, other?.avatar ?? null, vis, note, saved]);
    if (key !== shown) {
      shown = key;
      const badge =
        vis === "public"
          ? null
          : h(
              "span",
              { class: `vis-badge ic ${vis === "open" ? "i-globe" : "i-lock"}`, title: VISIBILITY[vis].hint },
              // An icon right after the name (the room view redesign); its word is said.
              h("span", { class: "visually-hidden" }, VISIBILITY[vis].label),
            );
      // Shared with other instances: 🔗 after the name (and lock or globe), saying where in a tooltip on hover, keyboard
      // focus or a tap, and to screen readers (the floating header redesign: no subtitle under the name).
      const sharedBadge = note
        ? h("span", { class: "shared-badge", tabindex: "0", role: "img", "aria-label": note, dataset: { tip: note } }, "🔗")
        : "";
      title.replaceChildren(
        ...(other
          ? [dmAvatar(other, saved, 24, opts.avatarUrl), h("span", {}, text), sharedBadge]
          : [h("span", { class: "name" }, [h("span", { class: "hash" }, "#"), text.slice(1)]), badge ?? "", sharedBadge]),
      );
    }
    title.classList.toggle("dm-title", !!other);
    const people = room && !other && vis === "private" ? (room.expand?.members ?? []) : [];
    members.hidden = !people.length;
    const faces = people
      .slice(0, 3)
      .map((u) => u.id + (u.avatar ?? ""))
      .join();
    if (people.length && members.dataset.shown !== `${faces}|${people.length}`) {
      members.dataset.shown = `${faces}|${people.length}`;
      members.setAttribute("aria-label", S.membersCount(people.length));
      members.replaceChildren(
        h(
          "span",
          { class: "faces" },
          people.slice(0, 3).map((u) => avatar(u, 24, opts.avatarUrl)),
        ),
        String(people.length),
      );
    }
    menu.update(items(room, hidden, !!room && canManage(room, me), me));
  }

  return { el, error, update };
}

/** notify.ts's NOTIFY_KEY. */
const NOTIFY_KEY = "chat.notify";

function notifyPrefs(): { rooms?: unknown; popup?: unknown; sound?: unknown } {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(NOTIFY_KEY) ?? "null");
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}

/** Is every message of this room notified on this device (§34.5)? */
function notifyAll(id: string): boolean {
  const { rooms } = notifyPrefs();
  return Array.isArray(rooms) && rooms.includes(id);
}
