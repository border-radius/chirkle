// Room groups (DESIGN.md §47, improvement 33): /groups, the page opened by the button in the sidebar's Rooms heading,
// in place of the room. A card per group, yours first in their order, Rooms last (dashed, the default: every room in
// none of yours), each a list of its rooms. Drag a room to another card, or choose its group from its menu (touch
// screens have no drag and drop); the pencil renames a group, the bin deletes it (its rooms go back to Rooms), New
// group adds one with its name ready to type. Each group of yours with rooms can be invited to as a whole: a link
// that joins all its private rooms you manage, or people added to all of them at once. The sidebar shows your groups
// as sections above Rooms (views/rooms.ts); groups.ts keeps them, saved on the server.
//
// A lazy chunk (app.ts) with Discover's stylesheet (styles/discover.css), whose heading it shares.

import { errorMessage } from "../api.ts";
import type { Ctx } from "../context.ts";
import { clear, h } from "../dom.ts";
import { type GroupInvite, INVITE_DAYS, type InviteApi, type InviteDays } from "../invite-api.ts";
import { VISIBILITY, visibilityOf } from "../lib/rooms.ts";
import type { Room, RoomGroup, User } from "../lib/types.ts";
import type { View } from "../router.ts";
import { createScope, type Scope } from "../scope.ts";
import { type AppState, roomSections } from "../store.ts";
import * as S from "../strings/groups.ts";
import { avatar } from "../ui/avatar.ts";

export { loadStylesheet } from "./discover.ts";

/** Rooms, the default group: its card's key. */
const ROOMS = "";
/** The expiry choices, as the menu lists them: 7 days first, the default. */
const DAYS: InviteDays[] = [7, ...INVITE_DAYS.filter((d) => d !== 7)];
/** People listed before anything is typed: those you share rooms with. */
const KNOWN = 20;

const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

type Tab = "link" | "people";

export function createGroupsView({ api, store, groups }: Pick<Ctx, "api" | "store" | "groups">): View {
  let scope: Scope = createScope();
  let root: HTMLElement | null = null;
  /** The group whose name is being typed: the page isn't redrawn under it. */
  let renaming = "";
  /** A redraw put off while a field on the page has the focus. */
  let held = false;
  /** Open invite panels, and what they show. */
  const tabs = new Map<string, Tab>();
  const invites = new Map<string, GroupInvite>();
  const picked = new Map<string, Map<string, User>>();
  /** Each people tab's search and what it found: the page is redrawn on any live change, which mustn't lose them. */
  const searches = new Map<string, { q: string; found: User[] | null }>();
  /** What each panel last said (added, or why not). */
  const notes = new Map<string, string>();
  let invitesApi: Promise<InviteApi> | null = null;
  const loadInvites = () => (invitesApi ??= api.invites());

  const status = h("p", { class: "grp-status", role: "alert" });
  const list = h("div", { class: "grp-list" });
  const page = h("section", { class: "organize", "aria-labelledby": "grp-title" }, [
    h("header", { class: "disc-head" }, [
      h("a", { href: "/", class: "back ic i-back", "aria-label": S.BACK_TO_ROOMS }),
      h("span", { class: "disc-mark grp-mark", "aria-hidden": "true" }),
      h("h1", { id: "grp-title" }, S.ROOM_GROUPS),
      h("button", { type: "button", class: "grp-new", on: { click: () => newGroup() } }, S.NEW_GROUP),
    ]),
    h("p", { class: "disc-lead" }, S.LEAD),
    status,
    list,
  ]);

  /** Your rooms that the sidebar lists under Rooms or a group: not hidden or archived ones, not DMs. By name. */
  const rooms = (): Room[] => [...roomSections(store.get()).rooms].sort((a, b) => a.name.localeCompare(b.name));
  const nameOf = (g: RoomGroup) => g.name || S.UNTITLED;
  /** "#", a lock or a globe, as the sidebar says who can see the room (§23, as QA BUG-300 in Forward). */
  const roomIcon = (r: Room) => {
    const v = visibilityOf(r);
    const { label } = VISIBILITY[v];
    return v === "public"
      ? h("span", { class: "grp-hash", "aria-hidden": "true" }, "#")
      : h("span", { class: `grp-hash ic ${v === "open" ? "i-globe" : "i-lock"}`, title: label }, [
          h("span", { class: "visually-hidden" }, ` (${label})`),
        ]);
  };

  function save(next: RoomGroup[]) {
    status.textContent = "";
    groups.save(next).catch((e: unknown) => {
      if (scope.active) status.textContent = S.couldntSave(errorMessage(e));
    });
  }

  /** Move a room to a group of yours, or (ROOMS) out of all of them. */
  function move(id: string, to: string) {
    const now = store.get().groups;
    if ((now.find((g) => g.rooms.includes(id))?.id ?? ROOMS) === to) return;
    save(now.map((g) => ({ ...g, rooms: g.id === to ? [...g.rooms.filter((r) => r !== id), id] : g.rooms.filter((r) => r !== id) })));
  }

  function newGroup() {
    const g: RoomGroup = { id: newId(), name: "", rooms: [], folded: false };
    renaming = g.id;
    save([...store.get().groups, g]);
  }

  function remove(g: RoomGroup) {
    tabs.delete(g.id);
    save(store.get().groups.filter((x) => x.id !== g.id));
  }

  /** The name becomes a field, selected: Enter or leaving it keeps what is typed, Escape the old name. */
  function nameField(g: RoomGroup) {
    let done = false;
    const input = h("input", { class: "grp-name", value: g.name, placeholder: S.GROUP_NAME, "aria-label": S.GROUP_NAME, maxlength: 60 });
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      renaming = "";
      // Left by Enter or Escape: out of the field first, so the page is drawn again (render holds off under it).
      if (document.activeElement === input) input.blur();
      const name = input.value.trim();
      if (keep && name !== g.name) save(store.get().groups.map((x) => (x.id === g.id ? { ...x, name } : x)));
      else render();
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    queueMicrotask(() => {
      input.focus();
      input.select();
    });
    return input;
  }

  function card(g: RoomGroup | null, ids: string[], all: RoomGroup[]) {
    const key = g?.id ?? ROOMS;
    const label = g ? nameOf(g) : S.ROOMS;
    const byId = new Map(rooms().map((r) => [r.id, r]));
    const ul = h("ul", { "aria-label": S.roomsIn(label) });
    for (const id of ids) {
      const r = byId.get(id);
      if (!r) continue;
      const select = h("select", { "aria-label": S.moveTo(r.name), on: { change: () => move(id, select.value) } }, [
        ...all.map((o) => h("option", { value: o.id, selected: o.id === key }, nameOf(o))),
        h("option", { value: ROOMS, selected: !g }, S.ROOMS),
      ]);
      const row = h("li", { draggable: "true", dataset: { id } }, [
        h("span", { class: "grp-grip", "aria-hidden": "true" }),
        roomIcon(r),
        h("span", { class: "grp-room" }, r.name),
        select,
      ]);
      row.addEventListener("dragstart", (e) => {
        e.dataTransfer?.setData("text/plain", id);
        row.classList.add("dragging");
      });
      row.addEventListener("dragend", () => row.classList.remove("dragging"));
      ul.append(row);
    }
    if (!ul.children.length) ul.append(h("li", { class: "grp-empty" }, g ? S.DRAG_ROOMS_HERE : S.EVERY_ROOM_IS_IN_A_GROUP));

    const head: (Node | null)[] = [];
    if (!g) head.push(h("span", { class: "grp-name fixed" }, S.ROOMS), h("span", { class: "grp-note" }, S.DEFAULT));
    else if (renaming === g.id) head.push(nameField(g), null);
    else {
      head.push(
        h("span", { class: "grp-name" }, label),
        h("button", {
          type: "button",
          class: "grp-rename",
          "aria-label": S.rename(label),
          title: S.RENAME,
          on: {
            click: () => {
              renaming = g.id;
              render();
            },
          },
        }),
      );
      // Only your own groups with rooms in them can invite (not Rooms, the default).
      if (ul.querySelector("li[data-id]")) {
        head.push(
          h("button", {
            type: "button",
            class: "grp-invite-toggle",
            "aria-expanded": String(tabs.has(g.id)),
            "aria-label": S.inviteTo(label),
            title: S.INVITE_TITLE,
            on: {
              click: () => {
                if (tabs.has(g.id)) tabs.delete(g.id);
                else {
                  tabs.set(g.id, "link");
                  void fetchInvite(g.id);
                }
                render();
              },
            },
          }),
        );
      }
      head.push(
        h("button", {
          type: "button",
          class: "grp-del",
          "aria-label": S.deleteGroup(label),
          title: S.DELETE_TITLE,
          on: { click: () => remove(g) },
        }),
      );
    }
    const el = h("section", { class: `grp-card${g ? "" : " fixed"}`, dataset: { group: key } }, [
      h("header", {}, head),
      g && tabs.has(g.id) && ul.querySelector("li[data-id]") ? invitePanel(g) : null,
      ul,
    ]);
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.classList.add("over");
    });
    el.addEventListener("dragleave", (e) => {
      if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove("over");
    });
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("over");
      const id = e.dataTransfer?.getData("text/plain");
      if (id && byId.has(id)) move(id, key);
    });
    return el;
  }

  /** Each group's latest fetchInvite: an older answer that comes late is dropped. */
  const asked = new Map<string, number>();
  async function fetchInvite(gid: string) {
    const s = scope;
    const seq = (asked.get(gid) ?? 0) + 1;
    asked.set(gid, seq);
    const stale = () => !s.active || asked.get(gid) !== seq;
    try {
      const calls = await loadInvites();
      await groups.settled(); // the server answers from the groups it has
      if (stale()) return;
      const res = await calls.group(gid, s.signal);
      if (stale()) return;
      invites.set(gid, res);
    } catch (e) {
      if (stale()) return;
      notes.set(gid, S.couldntLoad(errorMessage(e)));
    }
    render();
  }

  /** What a group's invites go by: its rooms, and who can see each. */
  const invitesTo = (s: AppState, gid: string) =>
    s.groups
      .find((g) => g.id === gid)
      ?.rooms.map((id) => {
        const r = s.rooms.get(id);
        return r && [id, visibilityOf(r), r.archived, r.created_by].join();
      })
      .join(" ");

  /** "#a, #b and #c" for these room ids. */
  const names = (ids: string[]) => {
    const all = store.get().rooms;
    return S.list(ids.map((id) => `#${all.get(id)?.name ?? ""}`));
  };

  /** The panel under a group's heading: an invite link, or people to add to all its rooms. */
  function invitePanel(g: RoomGroup) {
    const tab = tabs.get(g.id) ?? "link";
    const inv = invites.get(g.id);
    const choose = (t: Tab, text: string) =>
      h(
        "button",
        {
          type: "button",
          role: "tab",
          "aria-selected": String(tab === t),
          on: {
            click: () => {
              tabs.set(g.id, t);
              render();
            },
          },
        },
        text,
      );
    const body: (Node | null)[] = [];
    const note = notes.get(g.id) ?? "";
    if (!inv) body.push(h("p", { class: "grp-hint" }, note || S.LOADING));
    else if (!inv.rooms.length) body.push(h("p", { class: "grp-hint" }, S.NOTHING_TO_INVITE_TO));
    else {
      const fewer = inv.rooms.length < inv.total ? S.youCanInviteTo(inv.rooms.length, inv.total) : "";
      body.push(...(tab === "link" ? linkTab(g, inv, fewer) : peopleTab(g, inv, fewer)));
      body.push(h("p", { class: "grp-done", role: "status" }, note));
    }
    return h("div", { class: "grp-invite" }, [
      h("div", { class: "grp-tabs", role: "tablist" }, [choose("link", S.INVITE_LINK), choose("people", S.ADD_PEOPLE)]),
      ...body,
    ]);
  }

  function linkTab(g: RoomGroup, inv: GroupInvite, fewer: string): Node[] {
    const make = async (days: InviteDays) => {
      const s = scope;
      try {
        const res = await (await loadInvites()).makeGroup(g.id, days);
        if (!s.active) return;
        invites.set(g.id, res);
        notes.delete(g.id);
      } catch (e) {
        if (s.active) notes.set(g.id, S.couldntMakeLink(errorMessage(e)));
      }
      render();
    };
    const hint = h("span", { class: "grp-hint" }, `${S.joins(names(inv.rooms))}${fewer}`);
    if (!inv.invite) {
      return [
        h("div", { class: "grp-row grp-foot" }, [
          hint,
          h("button", { type: "button", class: "grp-copy", on: { click: () => void make(7) } }, S.CREATE_LINK),
        ]),
      ];
    }
    const url = `${location.origin}/join/${inv.invite.token}`;
    const copy = h(
      "button",
      {
        type: "button",
        class: "grp-copy",
        on: {
          click: () => {
            void navigator.clipboard?.writeText(url).catch(() => {});
            copy.textContent = S.COPIED;
            setTimeout(() => (copy.textContent = S.COPY), 1500);
          },
        },
      },
      S.COPY,
    );
    // The link's own expiry is shown as the choice nearest to what is left of it; another choice makes a new link.
    const left = (Date.parse(inv.invite.expires.replace(" ", "T")) - Date.now()) / 86_400_000;
    const now = DAYS.reduce((a, d) => (Math.abs(d - left) < Math.abs(a - left) ? d : a), 7);
    const expiry = h(
      "select",
      { "aria-label": S.LINK_EXPIRES, on: { change: () => void make(Number(expiry.value) as InviteDays) } },
      DAYS.map((d) => h("option", { value: String(d), selected: d === now }, S.expiresIn(d))),
    );
    return [
      h("div", { class: "grp-row" }, [h("input", { class: "grp-link", value: url, readonly: true, "aria-label": S.LINK }), copy]),
      h("div", { class: "grp-row grp-foot" }, [hint, expiry]),
    ];
  }

  function peopleTab(g: RoomGroup, inv: GroupInvite, fewer: string): Node[] {
    const sel = picked.get(g.id) ?? new Map<string, User>();
    picked.set(g.id, sel);
    const me = store.get().user?.id ?? "";
    const targets = inv.rooms.map((id) => store.get().rooms.get(id)).filter((r): r is Room => !!r);
    const inAll = (u: User) => targets.every((r) => r.created_by === u.id || (r.members ?? []).includes(u.id));
    /** Those you share rooms with, for the list before anything is typed. */
    const known = () => {
      const seen = new Map<string, User>();
      for (const r of store.get().rooms.values()) for (const u of r.expand?.members ?? []) if (u.id !== me) seen.set(u.id, u);
      return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, KNOWN);
    };
    const kept = searches.get(g.id) ?? { q: "", found: null };
    searches.set(g.id, kept);
    const search = h("input", {
      class: "grp-search",
      type: "search",
      value: kept.q,
      placeholder: S.SEARCH_PEOPLE,
      "aria-label": S.SEARCH_PEOPLE_TO_ADD,
    });
    const ul = h("ul", { class: "grp-people" });
    const go = h("button", { type: "button", class: "grp-add" });
    const label = () => {
      go.disabled = !sel.size;
      go.textContent = S.addTo(
        [...sel.values()].map((u) => u.name),
        inv.rooms.length,
      );
    };
    const draw = (found: User[]) => {
      // Those picked stay in sight (a redraw or another search would hide them), first.
      const ids = new Set(found.map((u) => u.id));
      const people = [...[...sel.values()].filter((u) => !ids.has(u.id)), ...found];
      ul.replaceChildren(
        ...people
          .filter((u) => u.id !== me)
          .map((u) => {
            const done = inAll(u);
            const on = sel.has(u.id);
            return h(
              "li",
              {},
              h(
                "button",
                {
                  type: "button",
                  class: "grp-person",
                  "aria-pressed": String(on),
                  disabled: done,
                  on: {
                    click: () => {
                      if (on) sel.delete(u.id);
                      else sel.set(u.id, u);
                      draw(found);
                      label();
                    },
                  },
                },
                [
                  avatar(u, 24, api.avatarUrl),
                  h("span", {}, u.name),
                  h("span", { class: "grp-state" }, done ? S.IN_EVERY_ROOM : on ? "✓" : ""),
                ],
              ),
            );
          }),
      );
      if (!ul.children.length) ul.append(h("li", { class: "grp-hint" }, S.NO_ONE_FOUND));
    };
    let searching: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    search.addEventListener("input", () => {
      clearTimeout(timer);
      const q = search.value.trim();
      kept.q = search.value;
      kept.found = null;
      if (!q) return draw(known());
      timer = setTimeout(() => {
        searching?.abort();
        const ask = new AbortController();
        searching = ask;
        api.searchUsers(q, ask.signal).then(
          (found) => {
            if (ask.signal.aborted) return;
            kept.found = found;
            draw(found);
          },
          () => {},
        );
      }, 200);
    });
    go.addEventListener("click", async () => {
      const who = [...sel.values()];
      go.disabled = true;
      const s = scope;
      try {
        const res = await (await loadInvites()).addToGroup(
          g.id,
          who.map((u) => u.id),
        );
        if (!s.active) return;
        sel.clear();
        notes.set(
          g.id,
          `${S.added(
            who.map((u) => u.name),
            names(res.rooms),
          )}${res.full.length ? S.roomsFull(names(res.full)) : ""}`,
        );
      } catch (e) {
        if (s.active) notes.set(g.id, S.couldntAdd(errorMessage(e)));
      }
      render();
    });
    draw(kept.found ?? known());
    // Redrawn while its search was out: that answer goes to the old list, so ask again.
    if (kept.q.trim() && !kept.found) search.dispatchEvent(new Event("input"));
    label();
    return [
      search,
      ul,
      h("div", { class: "grp-row grp-foot" }, [h("span", { class: "grp-hint" }, `${S.to(names(inv.rooms))}${fewer}`), go]),
    ];
  }

  function render() {
    if (!root || !scope.active) return;
    // Not under a field being typed in (a rename, a search): once it is left.
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement &&
      page.contains(active) &&
      (active.type === "search" || active.classList.contains("grp-name"))
    ) {
      held = true;
      return;
    }
    held = false;
    const all = store.get().groups;
    const shown = new Set(rooms().map((r) => r.id));
    const grouped = new Set(all.flatMap((g) => g.rooms));
    list.replaceChildren(
      ...all.map((g) =>
        card(
          g,
          g.rooms.filter((id) => shown.has(id)),
          all,
        ),
      ),
      card(
        null,
        rooms()
          .map((r) => r.id)
          .filter((id) => !grouped.has(id)),
        all,
      ),
    );
  }

  return {
    mount(el) {
      root = el;
      scope = createScope();
      clear(el);
      el.append(page);
      render();
      scope.defer(
        store.subscribe((s, prev) => {
          if (s.groups === prev.groups && s.rooms === prev.rooms && s.hidden === prev.hidden) return;
          // An open panel says which rooms its link joins and people are added to: asked again when those change, or
          // someone would be let into a room it didn't name (QA BUG-311).
          for (const gid of tabs.keys()) if (invitesTo(s, gid) !== invitesTo(prev, gid)) void fetchInvite(gid);
          render();
        }),
      );
      const onFocusOut = () => queueMicrotask(() => held && render());
      page.addEventListener("focusout", onFocusOut, { signal: scope.signal });
    },
    unmount() {
      scope.dispose();
      if (root) clear(root);
      root = null;
    },
  };
}
