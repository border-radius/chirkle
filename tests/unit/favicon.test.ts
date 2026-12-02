import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { badgeLabel, ICON, startFavicon, totalUnread } from "../../web/src/favicon.ts";
import { BUBBLE, GRADIENT } from "../../web/src/favicon-badge.ts";
import type { Room } from "../../web/src/lib/types.ts";
import { type AppState, bumpUnread, clearUnread, createStore, initialState, markHidden } from "../../web/src/store.ts";

const room = (id: string, extra: Partial<Room> = {}): Room => ({ id, name: id, archived: false, created_by: "u", ...extra });

describe("favicon unread badge (§22.4)", () => {
  afterEach(() => {
    document.head.querySelector('link[rel="icon"]')?.remove();
    document.title = "";
  });

  it("the badge draws the icon as icon.svg has it: its bubble and gradient (PERF.md §17)", () => {
    const svg = readFileSync(join(import.meta.dirname, "../../web/public/icons/icon.svg"), "utf8");
    expect(svg).toContain(`d="${BUBBLE}"`);
    expect(svg).toContain(`x1="${GRADIENT.from[0]}" y1="${GRADIENT.from[1]}" x2="${GRADIENT.to[0]}" y2="${GRADIENT.to[1]}"`);
    expect([...svg.matchAll(/stop-color="([^"]+)"/g)].map((m) => m[1])).toEqual(GRADIENT.stops);
    expect([...svg.matchAll(/offset="([^"]+)"/g)].map((m) => Number(m[1]))).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("labels: nothing for 0, the number up to 99, then 99+", () => {
    expect([0, 1, 42, 99, 100, 5000].map(badgeLabel)).toEqual(["", "1", "42", "99", "99+", "99+"]);
  });

  it("counts the rooms that show a badge: not the open one, hidden or archived ones", () => {
    let s: AppState = {
      ...initialState(),
      rooms: new Map([
        ["a", room("a")],
        ["b", room("b")],
        ["c", room("c", { archived: true })],
        ["d", room("d")],
      ]),
      unread: new Map([
        ["a", 2],
        ["b", 3],
        ["c", 4],
        ["d", 5],
        ["gone", 6], // a room that isn't listed (any more)
      ]),
      activeRoomId: "b",
    };
    s = { ...s, ...markHidden("d", "row")(s) };
    expect(totalUnread(s)).toBe(5); // the open room's count is what is left unread in it (2026-11-02)
    expect(totalUnread({ ...s, away: true })).toBe(5);
    expect(totalUnread({ ...s, away: true, activeRoomId: "d" })).toBe(5); // hidden stays silent, open or not
  });

  it("follows the store: favicon and title, back to plain when everything is read or it stops", async () => {
    document.title = "Chirkle";
    const store = createStore<AppState>({
      ...initialState(),
      rooms: new Map([
        ["a", room("a")],
        ["b", room("b")],
      ]),
    });
    const stop = startFavicon(store);
    const icon = () => document.head.querySelector<HTMLLinkElement>('link[rel="icon"]')!;
    // The badge is drawn on a canvas, which happy-dom lacks: the plain icon then, with the count on the link.
    const badge = (label: string) => vi.waitFor(() => expect(icon().dataset.badge).toBe(label));
    await badge("");
    expect(icon().getAttribute("href")).toBe(ICON);
    expect(document.title).toBe("Chirkle");
    store.set(bumpUnread("a"));
    store.set(bumpUnread("b"));
    store.set(bumpUnread("b"));
    await badge("3");
    expect(document.title).toBe("(3) Chirkle");
    // A fresh <link> each time, not a new href on the old one, which Firefox doesn't pick up.
    const before = icon();
    store.set(bumpUnread("a"));
    await badge("4");
    expect(icon()).not.toBe(before);
    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(1);
    store.set(clearUnread("a"));
    store.set(bumpUnread("a"));
    store.set({ activeRoomId: "b" }); // opening a room: its name is in the title; its count goes as it is read
    expect(document.title).toBe("(3) #b – Chirkle");
    store.set(bumpUnread("b"));
    expect(document.title).toBe("(4) #b – Chirkle");
    store.set(clearUnread("b"));
    store.set(clearUnread("a"));
    await badge("");
    expect(document.title).toBe("#b – Chirkle");
    // A DM is called after the other member; leaving the room leaves the site's title.
    store.set({
      user: { id: "me", name: "Me" } as AppState["user"],
      rooms: new Map([
        ...store.get().rooms,
        ["dm", room("dm", { kind: "dm", members: ["me", "x"], expand: { members: [{ id: "x", name: "Xia" }] } } as Partial<Room>)],
      ]),
      activeRoomId: "dm",
    });
    expect(document.title).toBe("Xia – Chirkle");
    store.set({ activeRoomId: null });
    expect(document.title).toBe("Chirkle");
    store.set(bumpUnread("a"));
    await badge("1");
    stop();
    expect(document.title).toBe("Chirkle");
    await badge("");
  });
});
