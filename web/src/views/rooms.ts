// Room list (§7.1, §16.5): the site's name and "Jump to" (§32) on top, Rooms / Direct messages / Collections (§31) /
// Hidden & archived sections, new-room and new-collection forms, user search, Unhide / Unarchive buttons, unread badges (§18.4) and new items in
// collections you follow, private and Open Air markers (§23.1), and who you are (or the way in) at the foot. A guest
// gets only the Open Air rooms, to read (§23.3).
// The data comes from the store, kept live by sync.ts; this view only renders it and issues commands.

import { errorMessage, reasonOf } from "../api.ts";
import type { Ctx } from "../context.ts";
import { clear, h, holdKeys, reconcile, typeInto, uniqueId } from "../dom.ts";
import { brand, jumpButton } from "../header.ts";
import { lazyChunk } from "../lib/chunk.ts";
import { canManage, isAddress, isSaved, otherMember, roomTitle, VISIBILITY, visibilityOf } from "../lib/rooms.ts";
import type { Collection, Room, User, Visibility } from "../lib/types.ts";
import { HOVER_MS } from "../prefetch.ts";
import type { View } from "../router.ts";
import { createScope, type Scope } from "../scope.ts";
import { mentioned, roomSections, unreadCount } from "../store.ts";
import * as S from "../strings/rooms.ts";
import { avatar, dmAvatar } from "../ui/avatar.ts";
import { createLoadbar } from "../ui/loadbar.ts";
import type { MenuItem } from "../ui/menu.ts";
import type { UserSearch } from "../ui/user-search.ts";
import { warmOn } from "../ui/warm.ts";
import type { FormKind, FormParts } from "./rooms-forms.ts";

type Section = "rooms" | "dms" | "hidden" | "archived";

/** Sent on document by Home's cards (§7.1): opens the people search ("dm") or the new-room form ("room") here. */
export const START = "chirkle-start";

const FOLD_KEY = "chat.folded";
/** Sections folded by their heading (Rooms, Direct messages, Collections), remembered in this browser. */
const folded = new Set<string>();
try {
  for (const s of JSON.parse(localStorage.getItem(FOLD_KEY) ?? "[]")) folded.add(s);
} catch {}

/** Discover's and Room groups' pages (§46, §47): pressed again, their button goes back to where you were. */
const PAGES = ["/discover", "/groups"];
let beforePage = "/";

/** A private collection's marker next to its name. */
export function visibilityMark(v: Visibility): HTMLElement | null {
  if (v === "public") return null;
  const { label } = VISIBILITY[v];
  return h("span", { class: `vis ic ${v === "open" ? "i-globe" : "i-lock"}`, title: label }, [
    h("span", { class: "visually-hidden" }, ` (${label})`),
  ]);
}

/** A room row's leading icon, which says who can see it: "#" public, a lock for private, a globe for Open Air. */
export function visibilityLead(v: Visibility): HTMLElement {
  const { label } = VISIBILITY[v];
  const icon = v === "public" ? "" : ` ic ${v === "open" ? "i-globe" : "i-lock"}`;
  return h("span", { class: `vis lead${icon}`, title: label }, [
    v === "public" ? h("span", { "aria-hidden": "true" }, "#") : null,
    h("span", { class: "visually-hidden" }, ` (${label})`),
  ]);
}

/** What the room list uses of the app shell's services. */
export type RoomsCtx = Pick<Ctx, "api" | "store" | "sync" | "unread" | "actions" | "navigate" | "collections" | "groups" | "early">;

/** The forms' chunk (rooms-forms.ts) with its stylesheet in, once asked for. */
let formsChunk: Promise<typeof import("./rooms-forms.ts")> | null = null;
function formsReady(): Promise<typeof import("./rooms-forms.ts")> {
  formsChunk ??= lazyChunk(() => import("./rooms-forms.ts"))
    .then(async (m) => {
      await m.loadStylesheet();
      return m;
    })
    .catch((e: unknown) => {
      formsChunk = null;
      throw e;
    });
  return formsChunk;
}

export function createRoomsView({ api, store, sync, unread, actions, navigate, collections, groups, early }: RoomsCtx): View {
  const id = uniqueId("rooms");
  let root: HTMLElement;
  let scope: Scope;

  // UI state that must survive re-renders.
  let moreOpen = false;
  /** Room rows by room id, with what they were drawn from (roomRow). */
  const rows = new Map<string, { sig: unknown[]; el: HTMLElement }>();
  /** The sections, built on mount (skeleton). */
  let parts: ReturnType<typeof skeleton>;
  /** The last failed action, shown until the next action or a successful one. */
  let actionError = "";
  /** The "New message" user search, while open (kept across renders, so typing and focus survive). */
  let search: UserSearch | null = null;
  /** The new-room and new-collection forms, built once per mount and shown while open (so a half-typed name survives). */
  let forms: Partial<Record<FormKind, FormParts>> = {};
  const guest = () => !store.get().user;
  const open: Record<FormKind, boolean> = { room: false, coll: false };
  /** Your groups' sections (§47) by group id, built once per mount each and then only updated. */
  const groupSecs = new Map<string, { el: HTMLElement; fold: HTMLElement; list: HTMLElement }>();

  /** A group's section: its heading folds it (saved with your groups, so on every device), as Rooms' does. */
  function groupSection(gid: string) {
    const hit = groupSecs.get(gid);
    if (hit) return hit;
    const fold = h("button", {
      type: "button",
      class: "fold",
      on: {
        click: () => {
          const next = store.get().groups.map((g) => (g.id === gid ? { ...g, folded: !g.folded } : g));
          groups
            .save(next)
            .then(
              () => "",
              (e: unknown) => S.couldntSaveYourGroups(errorMessage(e)),
            )
            .then((said) => {
              actionError = said;
              if (scope.active) renderAlert();
            });
        },
      },
      signal: scope.signal,
    });
    const list = h("ul");
    const el = h("div", { class: "room-section room-group", dataset: { group: gid } }, [
      h("div", { class: "section-head" }, [h("h2", {}, fold), h("span", { class: "chev ic i-chev", "aria-hidden": "true" })]),
      list,
    ]);
    const sec = { el, fold, list };
    groupSecs.set(gid, sec);
    return sec;
  }

  /** Collection rows by id, with what they were drawn from. */
  const collRows = new Map<string, { sig: unknown[]; el: HTMLElement }>();

  const alert = h("p", { role: "alert", class: "list-error" });
  const nav = h("nav", { "aria-label": S.ROOMS });
  const shell = h("section", { class: "rooms", "aria-busy": "true" });
  const top = h("div", { class: "side-top" });
  const foot = h("div", { class: "side-foot" });
  const bar = createLoadbar();
  /** What top and foot were drawn for. */
  let drawn: unknown[] = [];

  /**
   * The site's name; at the foot, who you are (a borderless row opening your profile and settings, level with the
   * room's message box), or (a guest) the way in.
   */
  function renderEnds() {
    const { site, user, rooms } = store.get();
    // Who you are opens your saved messages (§16.8), whose menu has your profile and settings. Until they exist, the
    // click makes them.
    let saved = "";
    for (const r of rooms.values()) if (isSaved(r, user)) saved = r.id;
    if (drawn[0] === site && drawn[1] === user && drawn[2] === saved) return;
    drawn = [site, user, saved];
    top.replaceChildren(brand(site, true));
    const href = saved ? `/r/${saved}` : "/me";
    foot.replaceChildren(
      ...(user
        ? [
            h(
              "a",
              {
                href,
                class: "me-link",
                title: S.SAVED_MESSAGES,
                "aria-label": S.savedMessagesOf(user.name),
                "aria-current": location.pathname === href ? "page" : null,
                on: {
                  click: (e: MouseEvent) => {
                    if (saved || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    void message(user);
                  },
                },
                signal: scope.signal,
              },
              [avatar(user, 32, api.avatarUrl), h("span", { class: "who" }, user.name)],
            ),
          ]
        : [
            h("p", {}, S.YOURE_READING_AS_A_GUEST_ONLY),
            h("a", { href: "/login", class: "button" }, S.LOG_IN),
            h("a", { href: "/signup", class: "button primary" }, S.SIGN_UP),
          ]),
    );
  }

  function renderAlert() {
    clear(alert);
    if (store.get().roomsStatus === "error") {
      alert.append(
        S.COULDNT_LOAD_ROOMS_CHECK_YOUR_CONNECTION,
        h(
          "button",
          {
            type: "button",
            class: "link",
            on: {
              click: () => {
                void sync.reload();
                unread.refresh();
              },
            },
            signal: scope.signal,
          },
          S.RETRY,
        ),
      );
    } else {
      alert.append(actionError);
    }
  }

  const title = (r: Room) => roomTitle(r, store.get().user);

  async function act(failed: (room: string, why: string) => string, room: Room, fn: () => Promise<void>) {
    try {
      await fn();
      actionError = "";
    } catch (e) {
      // Say why: network trouble, rate limiting or the server's reason (QA BUG-39).
      actionError = failed(room.kind === "dm" ? title(room) : room.name, errorMessage(e));
    }
    if (scope.active) renderAlert();
  }

  /** The people search's chunk, once asked for; and a search is on its way (New message pressed while it loads). */
  let searchChunk: Promise<typeof import("../ui/user-search.ts")> | null = null;
  let opening = false;
  /** What is typed while the chunk loads goes in the field once it shows (QA BUG-252). */
  let held: { take(): string } | null = null;

  /** The people search's chunk, with the forms' stylesheet that styles its card. A failed load is tried again next time. */
  function peopleSearch(): Promise<typeof import("../ui/user-search.ts")> {
    searchChunk ??= Promise.all([lazyChunk(() => import("../ui/user-search.ts")), formsReady()])
      .then(([m]) => m)
      .catch((e: unknown) => {
        searchChunk = null;
        throw e;
      });
    return searchChunk;
  }

  function toggleSearch(open: boolean) {
    if (open === (!!search || opening)) return search?.focus(); // open already: Home's card goes to it (QA BUG-319)
    if (!open) {
      held?.take();
      held = null;
      opening = false;
      search = null;
      render();
      return;
    }
    opening = true;
    held = holdKeys(scope.signal);
    peopleSearch().then(
      (m) => {
        const early = held?.take() ?? "";
        held = null;
        if (!opening || !scope.active) return;
        opening = false;
        showSearch(m, early);
      },
      () => {
        held?.take();
        held = null;
        searchChunk = null;
        if (!opening) return;
        opening = false;
        actionError = S.COULDNT_OPEN_THE_PEOPLE_SEARCH_CHECK;
        if (scope.active) renderAlert();
      },
    );
  }

  function showSearch({ createUserSearch, SearchError }: typeof import("../ui/user-search.ts"), early = "") {
    search = createUserSearch({
      // Not those who take no direct messages (§16.7). "ann@b.example" is someone on a linked instance (§33.5).
      search: async (q, signal) => {
        if (!isAddress(q)) return (await api.searchUsers(q, signal)).filter((u) => !u.no_dms);
        try {
          return [await api.remoteUser(q)];
        } catch (e) {
          throw new SearchError(reasonOf(e));
        }
      },
      avatarUrl: api.avatarUrl,
      onPick: (u) => void message(u),
      card: true,
      onClose: () => {
        toggleSearch(false);
        nav.querySelector<HTMLElement>("button.new-dm")?.focus();
      },
      signal: scope.signal,
    });
    render();
    search.focus();
    typeInto(search.el.querySelector("input"), early);
  }

  /** Which form is on its way ("+" pressed while its chunk loads). */
  let loadingForm: FormKind | null = null;
  /** What is typed while the chunk loads goes in the name field once it shows (as for the people search). */
  let heldName: { take(): string } | null = null;

  /**
   * Opens or closes the new-room or new-collection form; closed, it is emptied and its "+" has the focus again. The
   * forms are a lazy chunk, loaded on the first "+".
   */
  function toggleForm(which: FormKind, show: boolean) {
    if (show && loadingForm === which) return;
    if (!show && loadingForm === which) {
      heldName?.take();
      heldName = null;
      loadingForm = null;
      return;
    }
    const form = forms[which];
    if (show === open[which]) return show ? form?.input.focus() : undefined;
    if (show && !form) return loadForm(which);
    open[which] = show;
    if (!show) form?.reset();
    render();
    if (show) form?.input.focus();
    else nav.querySelector<HTMLElement>(which === "room" ? "button.new-room-toggle" : "button.new-coll")?.focus();
  }

  function loadForm(which: FormKind) {
    heldName?.take();
    loadingForm = which;
    heldName = holdKeys(scope.signal);
    const mounted = scope;
    formsReady().then(
      (m) => {
        const early = heldName?.take() ?? "";
        heldName = null;
        if (loadingForm !== which || !mounted.active) return;
        loadingForm = null;
        forms[which] = m.createForm(which, { id, scope, store, actions, navigate, api, collections, toggleForm });
        toggleForm(which, true);
        typeInto(forms[which]!.input, early);
      },
      () => {
        heldName?.take();
        heldName = null;
        if (loadingForm !== which) return;
        loadingForm = null;
        actionError = S.COULDNT_OPEN_THE_FORM_CHECK;
        if (mounted.active) renderAlert();
      },
    );
  }

  /** A collection's row (§31): yours (a lock when private), or one you follow with whose it is and what is new. */
  function collectionRow(c: Collection): HTMLElement {
    const current = store.get().activeCollectionId === c.id;
    const n = c.owner ? (c.new ?? 0) : 0;
    const preview = (c.preview ?? []).slice(0, 4);
    const sig = [c.name, c.public, c.owner?.name, n, current, c.items, preview.map((p) => `${p.id}:${p.poster}`).join()];
    const hit = collRows.get(c.id);
    if (hit?.sig.every((v, i) => v === sig[i])) return hit.el;
    const el = h(
      "li",
      // t0..t3: its tint (the mosaic's empty squares), by id, so it stays put as collections come and go.
      { class: `t${c.id.charCodeAt(0) % 4}`, dataset: { collectionId: c.id } },
      h("a", { href: `/c/${c.id}`, class: n ? "unread" : "", "aria-current": current ? "page" : null }, [
        // Its mosaic (sidebar change 26; a small one at the start of its row since UX review 04): its newest items, 2×2,
        // empty squares in its tint. A video shows its poster once there is one.
        h(
          "span",
          { class: "thumbs", "aria-hidden": "true" },
          [0, 1, 2, 3].map((i) => {
            const it = preview[i];
            const src = !it ? "" : it.video ? (it.poster ? api.itemPosterUrl(it) : "") : api.itemUrl(it, "240x240");
            return src ? h("img", { src, alt: "", loading: "lazy", decoding: "async" }) : h("i", {});
          }),
        ),
        // The lock right after the name; under it whose it is (someone else's) or how many items it has.
        h("span", {}, [c.name, c.public ? null : visibilityMark("private")]),
        c.owner
          ? h("span", { class: "owner" }, [h("span", { class: "visually-hidden" }, S.BY), c.owner.name])
          : c.items
            ? h("span", { class: "n" }, [c.items, c.items === 1 ? S.ITEM : S.ITEMS])
            : null,
        n ? h("span", { class: "badge" }, [n > 99 ? "99+" : n, h("span", { class: "visually-hidden" }, S.NEW)]) : null,
      ]),
    );
    collRows.set(c.id, { sig, el });
    return el;
  }

  async function message(user: User) {
    try {
      const room = await actions.openDm(user.id);
      actionError = "";
      if (!scope.active) return;
      toggleSearch(false);
      navigate(`/r/${room.id}`);
    } catch (e) {
      actionError = S.couldntOpenTheConversationWith(user.name, errorMessage(e));
    }
    if (scope.active) renderAlert();
  }

  const unhide = (r: Room) => act(S.couldntUnhide, r, () => actions.unhide(r.id));
  const setArchived = (r: Room, archived: boolean) =>
    act(
      (name, why) => S.couldntArchive(archived, name, why),
      r,
      () => actions.setArchived(r.id, archived),
    );

  // ---- rendering ----

  /**
   * A hidden or archived room's button: Unhide, else Unarchive for its owner or a moderator (§36). Everything else (Hide, Archive, Close
   * conversation) is in the room's own menu; the list has no per-row menus.
   */
  function rowAction(r: Room, section: Section): MenuItem | null {
    if (guest() || section === "rooms" || section === "dms") return null;
    // An archived room you had hidden is listed under Archived; it can still be unhidden from there.
    if (section === "hidden" || store.get().hidden.has(r.id)) return { label: S.UNHIDE, run: () => void unhide(r) };
    if (canManage(r, store.get().user)) return { label: S.UNARCHIVE, run: () => void setArchived(r, false) };
    return null;
  }

  /**
   * A room's row. Rows are kept and reused while everything they show is the same (rooms are replaced, never mutated,
   * in the store): a message in some room changes one badge, not all the rows (§18.4).
   */
  function roomRow(r: Room, section: Section): HTMLElement {
    const s = store.get();
    const current = s.activeRoomId === r.id;
    const n = unreadCount(s, r);
    const at = mentioned(s, r) ? (s.mentions.get(r.id) ?? 0) : 0;
    const from = at ? (s.mentionsFrom.get(r.id) ?? []) : [];
    // What the row and its button depend on (rowAction reads the user and, when archived, hidden). Of the user, only who
    // it is and whether a moderator (canManage, otherMember): the session's renewal after a reload replaces the user
    // object, which rebuilt every row of the list (PERF.md §20).
    const faces = from.map((u) => `${u.id}:${u.name}:${u.avatar}`).join();
    const who = s.user ? `${s.user.id}:${s.user.moderator ? 1 : 0}` : "";
    const sig = [r, section, n, current, who, section === "archived" && s.hidden.has(r.id), at, faces];
    const hit = rows.get(r.id);
    if (hit?.sig.every((v, i) => v === sig[i])) return hit.el;
    const other = r.kind === "dm" ? otherMember(r, s.user) : undefined;
    const saved = isSaved(r, s.user); // your saved messages (§16.8): a bookmark, "Saved messages"
    const one = rowAction(r, section);
    const label = [
      other ? dmAvatar(other, saved, 24, api.avatarUrl) : r.kind === "dm" ? null : visibilityLead(visibilityOf(r)),
      h("span", {}, other && !saved ? other.name : r.kind === "dm" ? title(r) : r.name),
      // A DM shows its unread messages as a number. A room shows who wants you, not how many (sidebar change 29): the
      // faces of who mentioned you or replied to you (§41), newest first, or a dot (and the bold name) when there's
      // only something new, or the server doesn't say whose. The counts are still read out.
      n && r.kind === "dm"
        ? h("span", { class: "badge" }, [n > 99 ? "99+" : n, h("span", { class: "visually-hidden" }, S.UNREAD)])
        : from.length
          ? h("span", { class: "faces" }, [
              ...from.map((u) => avatar(u, 24, api.avatarUrl)),
              h(
                "span",
                { class: "visually-hidden" },
                S.mentionsYouFrom(
                  at > 99 ? "99+" : at,
                  from.map((u) => u.name),
                  n > 99 ? "99+" : n,
                ),
              ),
            ])
          : at
            ? h(
                "span",
                { class: "dot" },
                h("span", { class: "visually-hidden" }, `${at > 99 ? "99+" : at}${S.mentionsYouOf(at, n > 99 ? "99+" : n)}`),
              )
            : n
              ? h("span", { class: "dot" }, h("span", { class: "visually-hidden" }, `${n > 99 ? "99+" : n}${S.UNREAD}`))
              : null,
    ];
    const el = h("li", { class: r.kind === "dm" ? "dm" : "", dataset: { roomId: r.id } }, [
      // The hover title tells the count, which a dot doesn't show (and a badge caps at 99+).
      h(
        "a",
        { href: `/r/${r.id}`, class: n ? "unread" : "", title: n ? S.unreadTitle(n, at) : null, "aria-current": current ? "page" : null },
        label,
      ),
      one
        ? h(
            "button",
            { type: "button", class: "row-action", "aria-label": `${one.label} ${r.name}`, on: { click: one.run }, signal: scope.signal },
            one.label,
          )
        : null,
    ]);
    rows.set(r.id, { sig, el });
    return el;
  }

  /** Hidden & archived (§7.1): folded, with how many there are; inside, a part for each. Not listed when it would be empty. */
  function collapsible() {
    const count = h("span", { class: "count" });
    const summary = h("summary", {}, [
      h("span", {}, S.HIDDEN_ARCHIVED),
      count,
      h("span", { class: "chev ic i-chev", "aria-hidden": "true" }),
    ]);
    const part = (section: "hidden" | "archived", title: string, icon: string) => {
      const list = h("ul");
      const el = h("div", { class: "more-part", dataset: { section } }, [h("h3", { class: `ic ${icon}` }, title), list]);
      return { el, list };
    };
    const hidden = part("hidden", S.HIDDEN, "i-eyeoff");
    const archived = part("archived", S.ARCHIVED, "i-archive");
    const body = h("div", { class: "more-body" });
    const el = h(
      "details",
      {
        class: "room-section",
        dataset: { section: "more" },
        open: moreOpen,
        on: { toggle: (e) => (moreOpen = (e.currentTarget as HTMLDetailsElement).open) },
        signal: scope.signal,
      },
      [summary, body],
    );
    return { el, count, body, hidden, archived };
  }

  /**
   * The list's sections, built once per mount and then only updated (the rows in them are reused too, see roomRow):
   * the room list is redrawn on every unread change, so for every message in any room.
   */
  function skeleton() {
    const newRoomToggle = h("button", {
      type: "button",
      class: "icon-button ic i-plus new-room-toggle",
      "aria-label": S.NEW_ROOM,
      title: S.NEW_ROOM,
      on: { click: () => toggleForm("room", !open.room) },
      signal: scope.signal,
    });
    const newDm = h("button", {
      type: "button",
      class: "icon-button ic i-plus new-dm",
      "aria-label": S.NEW_MESSAGE,
      title: S.NEW_MESSAGE,
      on: { click: () => toggleSearch(!(search || opening)) },
      signal: scope.signal,
    });
    const newColl = h("button", {
      type: "button",
      class: "icon-button ic i-plus new-coll",
      "aria-label": S.NEW_COLLECTION,
      title: S.NEW_COLLECTION,
      on: { click: () => toggleForm("coll", !open.coll) },
      signal: scope.signal,
    });
    // Discover's compass (§46) and Room groups' button (§47): a page in place of the room, lit while it is open (app.ts
    // onNavigate keeps that); pressed again, back to where you were.
    const pageButton = (page: string, cls: string, label: string, title: string) =>
      h("button", {
        type: "button",
        class: `icon-button ic page-button ${cls}`,
        "aria-label": label,
        "aria-pressed": String(location.pathname === page),
        title,
        dataset: { page },
        on: {
          click: () => {
            if (location.pathname === page) return navigate(beforePage);
            if (!PAGES.includes(location.pathname)) beforePage = location.pathname;
            navigate(page);
          },
        },
        signal: scope.signal,
      });
    // A section's heading folds it: then only its unread rows and the open one stay listed.
    const head = (section: string, title: string, add: HTMLElement | HTMLElement[]) =>
      h("div", { class: "section-head" }, [
        h(
          "h2",
          {},
          h(
            "button",
            {
              type: "button",
              class: "fold",
              dataset: { fold: section },
              on: {
                click: () => {
                  if (!folded.delete(section)) folded.add(section);
                  try {
                    localStorage.setItem(FOLD_KEY, JSON.stringify([...folded]));
                  } catch {}
                  render();
                },
              },
              signal: scope.signal,
            },
            title,
          ),
        ),
        ...(Array.isArray(add) ? add : [add]),
        // The chevron, after the "+"; part of the heading's look, the button says whether it is folded.
        h("span", { class: "chev ic i-chev", "aria-hidden": "true" }),
      ]);
    const create = h(
      "button",
      { type: "button", class: "rooms-create", on: { click: () => toggleForm("room", true) }, signal: scope.signal },
      S.CREATE_ONE,
    );
    return {
      newRoomToggle,
      newDm,
      main: h("div", { class: "room-section", dataset: { section: "rooms" } }),
      mainHead: head("rooms", S.ROOMS, [pageButton("/groups", "groups-button", S.GROUP_ROOMS, S.GROUP_ROOMS), newRoomToggle]),
      rooms: h("ul"),
      /** Rooms when every room is in a group of yours (§47): a line saying so, with a way to make one. */
      roomsEmpty: h("li", { class: "rooms-empty" }, [S.NO_ROOMS_HERE_RIGHT_NOW, create]),
      empty: h("p", { class: "empty" }),
      direct: h("div", { class: "room-section", dataset: { section: "dms" } }),
      directHead: head("dms", S.DIRECT_MESSAGES, newDm),
      dms: h("ul"),
      newColl,
      collHead: head("collections", S.COLLECTIONS, [
        pageButton("/discover", "discover-button", S.DISCOVER_COLLECTIONS, S.DISCOVER_PUBLIC_COLLECTIONS),
        newColl,
      ]),
      colls: h("div", { class: "room-section", dataset: { section: "collections" } }),
      collList: h("ul"),
      more: collapsible(),
      inbox: h("div", { class: "room-section", dataset: { section: "inbox" } }),
      inboxList: h("ul"),
      /** "Jump to…" (§32): the first row, a search icon and its shortcut, rather than a search field. */
      jump: h("li", { class: "jump-row" }, jumpButton(true)),
      /** The "Mentions & replies" row, rebuilt when its count or the page changes. */
      inboxItem: null as HTMLElement | null,
    };
  }

  /**
   * "Mentions & replies" (§41), right after Jump to: while some are new, the faces of who they are from (the newest
   * first), or a dot when the server doesn't say whose (sidebar change 29; the count is read out).
   */
  function inboxRow(n: number, from: User[]) {
    const count = n > 99 ? "99+" : n;
    const faces = n && from.length;
    return h(
      "li",
      {},
      h("a", { href: "/inbox", class: n ? "unread" : "", "aria-current": location.pathname === "/inbox" ? "page" : null }, [
        h("span", {}, S.MENTIONS_REPLIES),
        faces
          ? h("span", { class: "faces", title: S.fromPeople(from.map((u) => u.name)) }, [
              ...from.map((u) => avatar(u, 24, api.avatarUrl)),
              h(
                "span",
                { class: "visually-hidden" },
                S.newFrom(
                  count,
                  from.map((u) => u.name),
                ),
              ),
            ])
          : n
            ? h("span", { class: "dot" }, h("span", { class: "visually-hidden" }, `, ${count}${S.NEW}`))
            : null,
      ]),
    );
  }

  /**
   * New counts are drawn at most once a frame: the first at once, those that come before the next frame together in
   * it. A burst of messages in other rooms (or in this one, with the tab away) rebuilt the list once each (PERF.md §16);
   * a hidden tab, which has no frames, draws the latest when it shows again.
   */
  const counts = { frame: 0, dirty: false };
  function renderCounts() {
    if (counts.frame) {
      counts.dirty = true;
      return;
    }
    render();
    counts.frame = requestAnimationFrame(() => {
      counts.frame = 0;
      if (counts.dirty) {
        counts.dirty = false;
        renderCounts();
      }
    });
  }

  function render() {
    if (!scope.active) return;
    if (guest()) return renderGuest();
    const s = store.get();
    const { rooms, dms, hidden, archived } = roomSections(s);
    const loading = s.roomsStatus === "idle" || s.roomsStatus === "loading";
    // Rows whose room changed are rebuilt; the focused control, when it is kept, gets its focus back below.
    const focused = nav.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    shell.setAttribute("aria-busy", String(loading));
    const p = parts;
    const keep = (r: Room) => unreadCount(s, r) || s.activeRoomId === r.id;
    const shown = <T>(section: string, list: T[], keep: (x: T) => unknown) => (folded.has(section) ? list.filter(keep) : list);
    p.newRoomToggle.setAttribute("aria-expanded", String(open.room));
    p.newColl.setAttribute("aria-expanded", String(open.coll));
    // Your groups (§47), each a section above Rooms with its rooms in their usual order; one with none listed doesn't
    // show. Folded, a group keeps only its unread rows and the open one, as Rooms does.
    const grouped = new Set<string>();
    const groupEls: HTMLElement[] = [];
    for (const g of s.groups) {
      const list = rooms.filter((r) => g.rooms.includes(r.id) && !grouped.has(r.id));
      if (!list.length) continue;
      for (const r of list) grouped.add(r.id);
      const sec = groupSection(g.id);
      sec.fold.textContent = g.name || S.UNTITLED;
      sec.fold.setAttribute("aria-expanded", String(!g.folded));
      reconcile(
        sec.list,
        (g.folded ? list.filter(keep) : list).map((r) => roomRow(r, "rooms")),
      );
      groupEls.push(sec.el);
    }
    for (const id of groupSecs.keys()) if (!s.groups.some((g) => g.id === id)) groupSecs.delete(id);
    const ungrouped = rooms.filter((r) => !grouped.has(r.id));
    reconcile(
      p.rooms,
      // Every room in a group of yours: Rooms stays, saying so.
      ungrouped.length || !rooms.length ? shown("rooms", ungrouped, keep).map((r) => roomRow(r, "rooms")) : [p.roomsEmpty],
    );
    // Rooms you hid (or that were archived) are still there, under their own sections (QA BUG-44).
    p.empty.textContent = hidden.length || archived.length ? S.NO_OTHER_ROOMS_HIDDEN_AND_ARCHIVED : S.NO_ROOMS_YET_CREATE_THE_FIRST;
    const mainList = rooms.length ? p.rooms : s.roomsStatus === "ready" ? p.empty : null;
    reconcile(
      p.main,
      [p.mainHead, open.room ? (forms.room?.form ?? null) : null, mainList].filter((n) => n !== null),
    );
    p.newDm.setAttribute("aria-expanded", String(!!search));
    reconcile(
      p.dms,
      shown("dms", dms, keep).map((r) => roomRow(r, "dms")),
    );
    reconcile(
      p.direct,
      [p.directHead, search?.el ?? null, dms.length ? p.dms : null].filter((n) => n !== null),
    );
    const c = s.collections;
    const all = c ? [...c.mine, ...c.subs] : [];
    reconcile(p.collList, shown("collections", all, (x) => (x.owner && x.new) || s.activeCollectionId === x.id).map(collectionRow));
    for (const id of collRows.keys()) if (!all.some((x) => x.id === id)) collRows.delete(id);
    reconcile(
      p.colls,
      [p.collHead, open.coll ? (forms.coll?.form ?? null) : null, all.length ? p.collList : null].filter((n) => n !== null),
    );
    const m = p.more;
    m.count.textContent = String(hidden.length + archived.length);
    for (const [section, list] of [
      ["hidden", hidden],
      ["archived", archived],
    ] as const)
      reconcile(
        m[section].list,
        list.map((r) => roomRow(r, section)),
      );
    reconcile(
      m.body,
      [hidden.length ? m.hidden.el : null, archived.length ? m.archived.el : null].filter((n) => n !== null),
    );
    const key = `${s.inbox} ${location.pathname} ${s.inboxFrom.map((u) => `${u.id}:${u.name}:${u.avatar}`).join()}`;
    if (p.inbox.dataset.k !== key) {
      p.inbox.dataset.k = key;
      p.inboxItem = inboxRow(s.inbox, s.inboxFrom);
    }
    // Jump to is kept (not redrawn with the count), so it keeps focus.
    reconcile(p.inboxList, [p.jump, p.inboxItem!]);
    reconcile(p.inbox, [p.inboxList]);
    reconcile(
      nav,
      [p.inbox, ...groupEls, p.main, p.direct, p.colls, hidden.length || archived.length ? m.el : null].filter((n) => n !== null),
    );
    for (const b of nav.querySelectorAll<HTMLElement>("[data-fold]"))
      b.setAttribute("aria-expanded", String(!folded.has(b.dataset.fold as string)));
    if (focused?.isConnected && document.activeElement !== focused) focused.focus();
    forget();
    reveal(s.activeRoomId ?? s.activeCollectionId ?? null);
  }

  /**
   * The open room's (or collection's) row is brought into sight once when that changes: opened from a link, Jump to or
   * Back, it may be far down the list (QA BUG-228). Not listed yet, or out of sight (a folded section, the narrow
   * layout's room page), it is tried again on the next render.
   */
  let revealed: string | null = null;
  function reveal(id: string | null) {
    if (id === revealed) return;
    const row = nav.querySelector<HTMLElement>('a[aria-current="page"]');
    if (id && !row?.offsetParent) return;
    revealed = id;
    if (row) bringIntoSight(row);
  }

  /** Scroll the list just enough for `row` to be whole in sight. */
  function bringIntoSight(row: HTMLElement) {
    const r = row.getBoundingClientRect();
    const n = nav.getBoundingClientRect();
    // The sidebar's header floats over the top of the list (its padding): a row under it is out of sight too.
    const under = Number.parseFloat(getComputedStyle(nav).paddingTop) || 0;
    nav.scrollTop += Math.min(0, r.top - n.top - under) || Math.max(0, r.bottom - n.bottom);
  }

  /** Drop the rows of rooms no longer listed. */
  function forget() {
    for (const [id, row] of rows) if (!nav.contains(row.el)) rows.delete(id);
  }

  /** A guest's list (§23.3): the Open Air rooms, which are all the server gives them. */
  function renderGuest() {
    const s = store.get();
    const { rooms } = roomSections(s);
    const loading = s.roomsStatus === "idle" || s.roomsStatus === "loading";
    shell.setAttribute("aria-busy", String(loading));
    nav.replaceChildren(
      h("div", { class: "room-section", dataset: { section: "jump" } }, h("ul", {}, parts.jump)),
      h("div", { class: "room-section", dataset: { section: "rooms" } }, [
        h("div", { class: "section-head" }, h("h2", { class: "section-title" }, S.OPEN_AIR_ROOMS)),
        rooms.length
          ? h(
              "ul",
              {},
              rooms.map((r) => roomRow(r, "rooms")),
            )
          : s.roomsStatus === "ready"
            ? h("p", { class: "empty" }, S.NO_OPEN_AIR_ROOMS_YET_LOG)
            : null,
      ]),
    );
    forget();
  }

  return {
    mount(el) {
      root = el;
      scope = createScope();
      rows.clear();
      search = null;
      opening = false;
      open.room = open.coll = false;
      collRows.clear();
      groupSecs.clear();
      forms = {};
      loadingForm = null;
      parts = skeleton();
      drawn = [];
      renderEnds();
      shell.replaceChildren(top, bar.el, alert, nav, foot);
      bar.set(store.get().listLoads > 0);
      scope.defer(() => bar.set(false));
      clear(root);
      root.append(shell);

      document.addEventListener(
        START,
        (e) => {
          if ((e as CustomEvent<string>).detail === "room") toggleForm("room", true);
          else toggleSearch(true);
        },
        { signal: scope.signal },
      );
      scope.defer(
        store.subscribe((s, prev) => {
          if (s.roomsStatus !== prev.roomsStatus) renderAlert();
          if (s.listLoads !== prev.listLoads) bar.set(s.listLoads > 0);
          if (
            s.rooms !== prev.rooms ||
            s.hidden !== prev.hidden ||
            s.activeRoomId !== prev.activeRoomId ||
            s.collections !== prev.collections ||
            s.activeCollectionId !== prev.activeCollectionId ||
            s.groups !== prev.groups ||
            s.user !== prev.user ||
            s.roomsStatus !== prev.roomsStatus
          ) {
            counts.dirty = false;
            render();
          } else if (
            s.unread !== prev.unread ||
            s.inbox !== prev.inbox ||
            s.inboxFrom !== prev.inboxFrom ||
            s.mentions !== prev.mentions ||
            s.mentionsFrom !== prev.mentionsFrom
          )
            renderCounts();
          if (s.site !== prev.site || s.user !== prev.user || s.rooms !== prev.rooms) renderEnds();
        }),
      );
      scope.defer(() => {
        cancelAnimationFrame(counts.frame);
        counts.frame = 0;
        counts.dirty = false;
      });
      // A room's page is asked for as its link is pressed, or once the pointer rests on it (PERF.md §5).
      const roomOf = (e: Event) => (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="/r/"]')?.pathname.slice(3);
      let resting: ReturnType<typeof setTimeout> | undefined;
      const on = { signal: scope.signal };
      nav.addEventListener(
        "pointerdown",
        (e) => {
          const id = roomOf(e);
          if (id) early?.hint(id);
        },
        on,
      );
      nav.addEventListener(
        "pointerover",
        (e) => {
          clearTimeout(resting);
          const id = e.pointerType === "mouse" && roomOf(e);
          if (id) resting = setTimeout(() => early?.hint(id), HOVER_MS);
        },
        on,
      );
      nav.addEventListener("pointerout", () => clearTimeout(resting), on);
      // The forms' chunk starts loading as a "+" is pointed at or focused (ui/warm.ts), to be in by the click.
      warmOn(
        nav,
        [
          [".new-room-toggle, .new-coll", formsReady],
          [".new-dm", peopleSearch],
        ],
        scope.signal,
      );
      // A row clicked to open it is brought into sight now, while the list is laid out still: after the render that
      // follows, measuring it made the browser lay out the whole list again on every switch (PERF.md §16).
      nav.addEventListener(
        "click",
        (e) => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href^="/r/"], a[href^="/c/"]');
          if (!link) return;
          bringIntoSight(link);
          revealed = link.pathname.slice(3);
        },
        on,
      );
      scope.defer(() => clearTimeout(resting));
      renderAlert();
      render();
    },
    unmount() {
      scope.dispose();
      clear(root);
    },
  };
}
