// Room groups (DESIGN.md §47, improvement 33) and Discover (§46, improvement 32): the sidebar's group sections and page
// buttons (views/rooms.ts), the Room groups page (views/groups.ts) and Discover (views/discover.ts), against a real
// server.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "../../../web/src/context.ts";
import type { Room, RoomGroup } from "../../../web/src/lib/types.ts";
import type { View } from "../../../web/src/router.ts";
import { type AppState, createStore, initialState, type Store } from "../../../web/src/store.ts";
import { createDiscoverView } from "../../../web/src/views/discover.ts";
import { createGroupsView } from "../../../web/src/views/groups.ts";
import { createRoomsView } from "../../../web/src/views/rooms.ts";
import { type SignedUp, signedUp, subscribed, uniq, viewContext } from "../../support/api.ts";
import { pngFile } from "../../support/files.ts";

let root: HTMLElement;
let me: SignedUp;
let store: Store<AppState>;
let navigate: ReturnType<typeof vi.fn<(hash: string) => void>>;
let ctx: Ctx | undefined;
const views: View[] = [];

beforeEach(async () => {
  root = document.createElement("main");
  document.body.append(root);
  me = await signedUp("Me");
  store = createStore<AppState>({ ...initialState(), user: me.user });
  navigate = vi.fn();
});
afterEach(async () => {
  for (const v of views.splice(0)) v.unmount();
  ctx?.groups.stop();
  ctx = undefined;
  root.remove();
  await me.api.unsubscribeAll();
});

/** The app shell's services, started once what a test needs is on the server (so the first loads have it). */
function context(): Ctx {
  if (!ctx) {
    ctx = viewContext(me.api, store, navigate);
    ctx.groups.start();
  }
  return ctx;
}

function mount(view: View, el: HTMLElement = root) {
  views.push(view);
  view.mount(el, {});
  return view;
}
const saved = async () => (await me.api.roomGroups()).map((g) => ({ ...g }));
const room = (name = `room-${uniq()}`) => me.api.createRoom(name);
const rowIn = (el: Element, r: Room) => el.querySelector(`[data-room-id="${r.id}"]`);
/** For vi.waitFor: the element once it is there (else it throws, and the wait goes on). */
function found<T>(el: T | null | undefined): T {
  if (!el) throw new Error("not there yet");
  return el;
}
const groupEl = (id: string) => root.querySelector<HTMLElement>(`.room-group[data-group="${id}"]`);

describe("the sidebar's groups (§47.2)", () => {
  it("shows each group of yours with rooms above Rooms, holding them; an empty one doesn't show", async () => {
    const a = await room();
    const b = await room();
    const groups: RoomGroup[] = [
      { id: "g1", name: "Design team", rooms: [a.id], folded: false },
      { id: "g2", name: "", rooms: [], folded: false },
    ];
    await me.api.saveRoomGroups(groups);
    mount(createRoomsView(context()));
    await vi.waitFor(() => expect(groupEl("g1")).not.toBeNull());
    expect(groupEl("g1")!.querySelector(".fold")!.textContent).toBe("Design team");
    expect(rowIn(groupEl("g1")!, a)).not.toBeNull();
    const rooms = root.querySelector('[data-section="rooms"]')!;
    await vi.waitFor(() => expect(rowIn(rooms, b)).not.toBeNull());
    expect(rowIn(rooms, a)).toBeNull();
    expect(groupEl("g2")).toBeNull();
    // Above Rooms.
    expect(groupEl("g1")!.compareDocumentPosition(rooms) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("folding a group saves it, and its read rows go", async () => {
    const a = await room();
    await me.api.saveRoomGroups([{ id: "g1", name: "G", rooms: [a.id], folded: false }]);
    mount(createRoomsView(context()));
    await vi.waitFor(() => expect(groupEl("g1")).not.toBeNull());
    const fold = groupEl("g1")!.querySelector<HTMLButtonElement>(".fold")!;
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    fold.click();
    await vi.waitFor(() => expect(groupEl("g1")?.querySelector(".fold")?.getAttribute("aria-expanded")).toBe("false"));
    await vi.waitFor(async () => expect((await saved())[0]?.folded).toBe(true));
  });

  it("with every room in a group, Rooms says so and offers to make one", async () => {
    mount(createRoomsView(context()));
    await vi.waitFor(() => expect(store.get().roomsStatus).toBe("ready"));
    await room();
    await vi.waitFor(() => expect(store.get().rooms.size).toBeGreaterThan(0));
    // Every room you see, Open Air ones other tests make meanwhile included (the server is shared): grouped again while
    // more come, until Rooms has none.
    let grouped = "";
    const empty = await vi.waitFor(
      async () => {
        const all = [...store.get().rooms.keys()];
        if (all.join() !== grouped) {
          grouped = all.join();
          await context().groups.save([{ id: "all", name: "All", rooms: all, folded: false }]);
        }
        const el = root.querySelector('[data-section="rooms"] li.rooms-empty');
        expect(el).not.toBeNull();
        return el!;
      },
      { timeout: 5000 },
    );
    expect(empty.textContent).toBe("No rooms here right now. Create one");
  });

  it("the compass and the groups button open their pages, lit while open, and go back pressed again", async () => {
    mount(createRoomsView(context()));
    await subscribed(me.api);
    const compass = root.querySelector<HTMLButtonElement>('.room-section[data-section="collections"] button.discover-button');
    const groups = root.querySelector<HTMLButtonElement>('.room-section[data-section="rooms"] button.groups-button');
    expect(compass?.getAttribute("aria-label")).toBe("Discover collections");
    expect(groups?.getAttribute("aria-label")).toBe("Group rooms");
    // Before the "+" in their headings.
    expect(compass!.nextElementSibling?.classList.contains("new-coll")).toBe(true);
    expect(groups!.nextElementSibling?.classList.contains("new-room-toggle")).toBe(true);
    compass!.click();
    expect(navigate).toHaveBeenLastCalledWith("/discover");
    history.replaceState(null, "", "/discover");
    try {
      compass!.click();
      expect(navigate).toHaveBeenLastCalledWith("/");
    } finally {
      history.replaceState(null, "", "/");
    }
  });
});

describe("the Room groups page (§47.1)", () => {
  const page = () => root.querySelector<HTMLElement>(".organize")!;
  const card = (id: string) => page().querySelector<HTMLElement>(`.grp-card[data-group="${id}"]`);

  it("makes a group, named as you type; moves a room into it; deletes it", async () => {
    const a = await room(`a-${uniq()}`);
    mount(createGroupsView(context()));
    await vi.waitFor(() => expect(store.get().rooms.has(a.id)).toBe(true));
    await vi.waitFor(() => expect(card("")?.querySelector(`li[data-id="${a.id}"]`)).toBeTruthy());
    expect(card("")!.classList.contains("fixed")).toBe(true);

    page().querySelector<HTMLButtonElement>(".grp-new")!.click();
    const input = await vi.waitFor(() => {
      const el = page().querySelector<HTMLInputElement>("input.grp-name");
      expect(el).not.toBeNull();
      return el!;
    });
    input.value = "Design team";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(async () => expect((await saved()).map((g) => g.name)).toEqual(["Design team"]));
    const id = store.get().groups[0]!.id;
    await vi.waitFor(() => expect(card(id)?.querySelector(".grp-name")?.textContent).toBe("Design team"));

    // Its menu moves a room (touch screens can't drag).
    const select = card("")!.querySelector<HTMLSelectElement>(`li[data-id="${a.id}"] select`)!;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    await vi.waitFor(async () => expect((await saved())[0]?.rooms).toEqual([a.id]));
    await vi.waitFor(() => expect(card(id)?.querySelector(`li[data-id="${a.id}"]`)).toBeTruthy());
    expect(card("")!.querySelector(`li[data-id="${a.id}"]`)).toBeNull();

    // A group with rooms can be invited to; Rooms can't.
    expect(card(id)!.querySelector(".grp-invite-toggle")).not.toBeNull();
    expect(card("")!.querySelector(".grp-invite-toggle")).toBeNull();

    card(id)!.querySelector<HTMLButtonElement>(".grp-del")!.click();
    await vi.waitFor(async () => expect(await saved()).toEqual([]));
    await vi.waitFor(() => expect(card("")?.querySelector(`li[data-id="${a.id}"]`)).toBeTruthy());
  });

  it("Escape keeps the old name", async () => {
    await me.api.saveRoomGroups([{ id: "g1", name: "Old", rooms: [], folded: false }]);
    mount(createGroupsView(context()));
    await vi.waitFor(() => expect(card("g1")).not.toBeNull());
    card("g1")!.querySelector<HTMLButtonElement>(".grp-rename")!.click();
    const input = await vi.waitFor(() => found(card("g1")?.querySelector<HTMLInputElement>("input.grp-name")));
    input.value = "New";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await vi.waitFor(() => expect(card("g1")?.querySelector("span.grp-name")?.textContent).toBe("Old"));
    expect((await saved())[0]?.name).toBe("Old");
  });

  it("invites to a group: a link to its private rooms, or people added to all of them", async () => {
    const other = await signedUp();
    const p = await room(`p-${uniq()}`);
    await me.api.request(`/api/collections/rooms/records/${p.id}`, {
      method: "PATCH",
      body: { visibility: "private", members: [me.user.id] },
    });
    await me.api.saveRoomGroups([{ id: "g1", name: "G", rooms: [p.id], folded: false }]);
    mount(createGroupsView(context()));
    await vi.waitFor(() => expect(card("g1")?.querySelector(".grp-invite-toggle")).toBeTruthy());
    card("g1")!.querySelector<HTMLButtonElement>(".grp-invite-toggle")!.click();
    const create = await vi.waitFor(() => {
      const b = [...card("g1")!.querySelectorAll<HTMLButtonElement>("button")].find((x) => x.textContent === "Create a link");
      expect(b).toBeDefined();
      return b!;
    });
    expect(card("g1")!.querySelector(".grp-hint")!.textContent).toBe(`Joins #${p.name}.`);
    create.click();
    const link = await vi.waitFor(() => found(card("g1")?.querySelector<HTMLInputElement>("input.grp-link")));
    expect(link.value).toMatch(/\/join\/[A-Za-z0-9]{24}$/);

    // Add people.
    const tab = [...card("g1")!.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((b) => b.textContent === "Add people")!;
    tab.click();
    const search = await vi.waitFor(() => found(card("g1")?.querySelector<HTMLInputElement>("input.grp-search")));
    search.value = other.user.name;
    search.dispatchEvent(new Event("input"));
    const person = await vi.waitFor(() => {
      const b = [...card("g1")!.querySelectorAll<HTMLButtonElement>(".grp-person")].find((x) => x.textContent?.includes(other.user.name));
      expect(b).toBeDefined();
      return b!;
    });
    person.click();
    const add = card("g1")!.querySelector<HTMLButtonElement>(".grp-add")!;
    expect(add.textContent).toBe(`Add ${other.user.name} to 1 room`);
    add.click();
    await vi.waitFor(() => expect(card("g1")?.querySelector(".grp-done")?.textContent).toBe(`Added ${other.user.name} to #${p.name}.`));
    const members = (await me.api.request<{ members: string[] }>(`/api/collections/rooms/records/${p.id}`)).members;
    expect(members).toContain(other.user.id);
    await other.api.unsubscribeAll();
  });

  it("marks a private room with its lock and an Open Air room with its globe, as the sidebar (QA BUG-304)", async () => {
    const pub = await room(`a-${uniq()}`);
    const priv = await room(`b-${uniq()}`);
    const open = await room(`c-${uniq()}`);
    const patch = (id: string, body: Record<string, unknown>) =>
      me.api.request(`/api/collections/rooms/records/${id}`, { method: "PATCH", body });
    await patch(priv.id, { visibility: "private", members: [me.user.id] });
    await patch(open.id, { visibility: "open" });
    mount(createGroupsView(context()));
    const icon = (id: string) => card("")?.querySelector(`li[data-id="${id}"] .grp-hash`);
    await vi.waitFor(() => expect(icon(open.id)?.classList.contains("i-globe")).toBe(true));
    expect(icon(pub.id)!.textContent).toBe("#");
    expect(icon(priv.id)!.classList.contains("i-lock")).toBe(true);
    expect(icon(priv.id)!.textContent).toBe(" (Private)");
  });

  it("keeps the people search, what it found and who is picked when the page is drawn again (QA BUG-305)", async () => {
    const other = await signedUp(`zed-${uniq()}`);
    const p = await room(`p-${uniq()}`);
    await me.api.request(`/api/collections/rooms/records/${p.id}`, {
      method: "PATCH",
      body: { visibility: "private", members: [me.user.id] },
    });
    await me.api.saveRoomGroups([{ id: "g1", name: "G", rooms: [p.id], folded: false }]);
    mount(createGroupsView(context()));
    await vi.waitFor(() => expect(card("g1")?.querySelector(".grp-invite-toggle")).toBeTruthy());
    card("g1")!.querySelector<HTMLButtonElement>(".grp-invite-toggle")!.click();
    const tab = await vi.waitFor(() =>
      found([...(card("g1")?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])].find((b) => b.textContent === "Add people")),
    );
    tab.click();
    const search = await vi.waitFor(() => found(card("g1")?.querySelector<HTMLInputElement>("input.grp-search")));
    search.value = other.user.name;
    search.dispatchEvent(new Event("input"));
    const person = () =>
      [...(card("g1")?.querySelectorAll<HTMLButtonElement>(".grp-person") ?? [])].find((x) => x.textContent?.includes(other.user.name));
    (await vi.waitFor(() => found(person()))).click();
    // Any live change draws the page again (here a room's rename).
    const before = card("g1");
    await me.api.request(`/api/collections/rooms/records/${p.id}`, { method: "PATCH", body: { name: `q-${uniq()}` } });
    await vi.waitFor(() => expect(card("g1")).not.toBe(before));
    expect(card("g1")!.querySelector<HTMLInputElement>("input.grp-search")!.value).toBe(other.user.name);
    expect(person()?.getAttribute("aria-pressed")).toBe("true");
    expect(card("g1")!.querySelector(".grp-add")!.textContent).toBe(`Add ${other.user.name} to 1 room`);
    await other.api.unsubscribeAll();
  });

  it("an open invite panel follows the group's rooms: one moved in is said, before it is shared (QA BUG-311)", async () => {
    const [p, q] = [await room(`p-${uniq()}`), await room(`q-${uniq()}`)];
    for (const r of [p, q])
      await me.api.request(`/api/collections/rooms/records/${r.id}`, {
        method: "PATCH",
        body: { visibility: "private", members: [me.user.id] },
      });
    await me.api.saveRoomGroups([{ id: "g1", name: "G", rooms: [p.id], folded: false }]);
    mount(createGroupsView(context()));
    await vi.waitFor(() => expect(card("g1")?.querySelector(".grp-invite-toggle")).toBeTruthy());
    card("g1")!.querySelector<HTMLButtonElement>(".grp-invite-toggle")!.click();
    await vi.waitFor(() => expect(card("g1")!.querySelector(".grp-hint")?.textContent).toBe(`Joins #${p.name}.`));
    const select = card("")!.querySelector<HTMLSelectElement>(`li[data-id="${q.id}"] select`)!;
    select.value = "g1";
    select.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(card("g1")!.querySelector(".grp-hint")?.textContent).toBe(`Joins #${p.name} and #${q.name}.`));
  });

  it("a sidebar group that couldn't be folded stops saying so once one can (QA BUG-318)", async () => {
    const a = await room();
    await me.api.saveRoomGroups([{ id: "g1", name: "G", rooms: [a.id], folded: false }]);
    mount(createRoomsView(context()));
    await vi.waitFor(() => expect(groupEl("g1")).not.toBeNull());
    const save = me.api.saveRoomGroups;
    me.api.saveRoomGroups = async () => Promise.reject(new Error("offline"));
    groupEl("g1")!.querySelector<HTMLButtonElement>(".fold")!.click();
    const said = () => root.querySelector(".list-error")!.textContent;
    await vi.waitFor(() => expect(said()).not.toBe(""));
    me.api.saveRoomGroups = save;
    groupEl("g1")!.querySelector<HTMLButtonElement>(".fold")!.click();
    await vi.waitFor(() => expect(said()).toBe(""));
  });
});

describe("Discover (§46)", () => {
  it("lists public collections; Follow follows one and says so", async () => {
    const owner = await signedUp(`owner-${uniq()}`);
    const name = `Kitties ${uniq()}`;
    const coll = await owner.api.request<{ id: string }>("/api/collections/collections/records", {
      method: "POST",
      body: { owner: owner.user.id, name, public: true },
    });
    await owner.api.request("/api/chat/items", { method: "POST", body: { collection: coll.id, file: pngFile("p.png") } });
    mount(createDiscoverView(context()));
    const page = root.querySelector<HTMLElement>(".discover")!;
    const search = page.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = name;
    search.dispatchEvent(new Event("input"));
    const card = await vi.waitFor(
      () => {
        const li = [...page.querySelectorAll<HTMLElement>(".disc-grid > li")].find(
          (x) => x.querySelector(".disc-name")?.textContent === name,
        );
        expect(li).toBeDefined();
        return li!;
      },
      { timeout: 3000 },
    );
    expect(card.querySelector("a.disc-card")!.getAttribute("href")).toBe(`/c/${coll.id}`);
    expect(card.querySelector(".disc-n")!.textContent).toBe("1 item");
    expect(card.querySelectorAll(".thumbs img")).toHaveLength(1);
    const follow = card.querySelector<HTMLButtonElement>(".disc-follow")!;
    expect(follow.getAttribute("aria-label")).toBe(`Follow ${name}`);
    follow.click();
    await vi.waitFor(() => expect(follow.getAttribute("aria-pressed")).toBe("true"));
    expect(follow.textContent).toBe("Following");
    const listed = await me.api.collections();
    expect(listed.subs.map((c) => c.id)).toContain(coll.id);
    await owner.api.unsubscribeAll();
  });
});
