import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../../web/src/api.ts";
import { JUMP } from "../../../web/src/jump.ts";
import { newId } from "../../../web/src/lib/id.ts";
import type { Room } from "../../../web/src/lib/types.ts";
import type { View } from "../../../web/src/router.ts";
import { type AppState, createStore, initialState, type Store } from "../../../web/src/store.ts";
import { createRoomsView, START } from "../../../web/src/views/rooms.ts";
import { instrument, type SignedUp, signedUp, subscribed, uniq, viewContext } from "../../support/api.ts";

type Section = "rooms" | "dms" | "more" | "hidden" | "archived";

describe("rooms view (§7.1)", () => {
  let root: HTMLElement;
  let me: SignedUp;
  let store: Store<AppState>;
  let navigate: ReturnType<typeof vi.fn<(hash: string) => void>>;
  let view: View | undefined;

  beforeEach(async () => {
    root = document.createElement("main");
    document.body.append(root);
    me = await signedUp("Me");
    store = createStore<AppState>({ ...initialState(), user: me.user });
    navigate = vi.fn();
  });
  afterEach(async () => {
    view?.unmount();
    view = undefined;
    root.remove();
    vi.restoreAllMocks();
    await me.api.unsubscribeAll();
  });

  async function mount(api: Api = me.api) {
    view = createRoomsView(viewContext(api, store, navigate));
    view.mount(root, {});
    await vi.waitFor(() => expect(root.querySelector("[aria-busy='true']")).toBeNull());
    await subscribed(api); // live events caused from here on reach the view
  }

  const row = (room: Room) => root.querySelector<HTMLElement>(`[data-room-id="${room.id}"]`);
  const sectionOf = (room: Room): Section | null =>
    (row(room)?.closest<HTMLElement>("[data-section]")?.dataset.section as Section | undefined) ?? null;
  const section = (s: Section) => root.querySelector<HTMLElement>(`[data-section="${s}"]`)!;
  /** Row titles (a DM row's link also holds the avatar; take the name). */
  const names = (s: Section) =>
    [...section(s).querySelectorAll("[data-room-id] a")].map(
      (a) => a.querySelector(":scope > span:not(.avatar, .vis)")?.textContent ?? a.textContent,
    );
  const button = (scope: Element, label: string) =>
    [...scope.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label) ?? null;
  /** A row's button: only hidden and archived rows have one (Unhide, Unarchive); the rest is in the room's menu. */
  const action = (room: Room, label: string) => button(row(room)!, label);
  const room = (name = `room-${uniq()}`) => me.api.createRoom(name);

  describe("rendering", () => {
    it("shows rooms, hidden and archived sections, each sorted by name", async () => {
      const b = await room(`b-${uniq()}`);
      const a = await room(`A-${uniq()}`);
      const h = await room(`h-${uniq()}`);
      const x = await room(`x-${uniq()}`);
      await me.api.hideRoom(h.id);
      await me.api.setArchived(x.id, true);
      await mount();

      expect(sectionOf(a)).toBe("rooms");
      expect(sectionOf(b)).toBe("rooms");
      expect(sectionOf(h)).toBe("hidden");
      expect(sectionOf(x)).toBe("archived");
      const mine = names("rooms").filter((n) => n === a.name || n === b.name);
      expect(mine).toEqual([a.name, b.name]);
    });

    it("rooms link to their page; the active room is marked", async () => {
      const r = await room();
      store.set({ activeRoomId: r.id });
      await mount();
      const link = row(r)!.querySelector("a")!;
      expect(link.getAttribute("href")).toBe(`/r/${r.id}`);
      expect(link.getAttribute("aria-current")).toBe("page");
    });

    it("hidden and archived rooms are in one folded section, with how many there are", async () => {
      const h = await room();
      await me.api.hideRoom(h.id);
      await mount();
      const more = section("more") as HTMLDetailsElement;
      expect(more.open).toBe(false);
      expect(section("hidden").closest("details")).toBe(more);
      expect(section("archived").closest("details")).toBe(more);
      const rows = (s: Section) => section(s).querySelectorAll("[data-room-id]").length;
      expect(rows("hidden")).toBe((await me.api.listHidden()).length);
      expect(more.querySelector("summary")!.textContent).toBe(`Hidden & archived${rows("hidden") + rows("archived")}`);
    });

    it("with nothing hidden or archived, Hidden & archived isn't listed (2026-11-23)", async () => {
      const r = await room();
      vi.spyOn(me.api, "listRooms").mockResolvedValue([r]);
      vi.spyOn(me.api, "listHidden").mockResolvedValue([]);
      vi.spyOn(me.api, "subscribeRooms").mockResolvedValue(async () => {});
      await mount();
      expect(sectionOf(r)).toBe("rooms");
      expect(document.querySelector('[data-section="more"]')).toBeNull();
    });

    it("shows an empty state when there are no rooms", async () => {
      const api = me.api;
      vi.spyOn(api, "listRooms").mockResolvedValue([]);
      // Other test files create rooms on the shared server; keep their live events out of this view.
      vi.spyOn(api, "subscribeRooms").mockResolvedValue(async () => {});
      await mount(api);
      expect(section("rooms").textContent).toContain("No rooms yet");
    });

    it("QA BUG-44: with every room hidden or archived, it doesn't claim there are no rooms", async () => {
      const hidden = await room();
      const archived = await room();
      await me.api.hideRoom(hidden.id);
      await me.api.setArchived(archived.id, true);
      vi.spyOn(me.api, "listRooms").mockResolvedValue([hidden, { ...archived, archived: true }]);
      vi.spyOn(me.api, "subscribeRooms").mockResolvedValue(async () => {});
      await mount();
      expect(sectionOf(hidden)).toBe("hidden");
      expect(section("rooms").textContent).not.toContain("No rooms yet");
      expect(section("rooms").textContent).toContain("Hidden and archived ones are listed below.");
    });

    it("shows an error with a retry when loading fails", async () => {
      const ctl = instrument(me.api);
      ctl.failNext("listRooms", new ApiError("Failed to fetch", 0));
      const r = await room();
      await mount();
      const alert = root.querySelector('[role="alert"]')!;
      expect(alert.textContent).toContain("Couldn't load rooms");
      button(root, "Retry")!.click();
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
      expect(alert.textContent).toBe("");
    });
  });

  describe("creating", () => {
    const toggle = () => root.querySelector<HTMLButtonElement>("button.new-room-toggle")!;
    /** Opens the form with "+ New room" (a lazy chunk, there once it has loaded) and returns its input. */
    async function openForm(): Promise<HTMLInputElement> {
      toggle().click();
      await vi.waitFor(() => expect(root.querySelector('form.new-room input[name="name"]')).not.toBeNull());
      return root.querySelector<HTMLInputElement>('form.new-room input[name="name"]')!;
    }

    it("the form is closed until “+ New room” (in the Rooms heading) opens it, focused; Escape or the toggle closes it", async () => {
      await mount();
      expect(toggle().closest("[data-section]")).toBe(section("rooms"));
      expect(root.querySelector("form.new-room")).toBeNull();
      expect(toggle().getAttribute("aria-expanded")).toBe("false");

      const input = await openForm();
      expect(toggle().getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(input);
      input.value = "draft";
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(root.querySelector("form.new-room")).toBeNull();
      expect(document.activeElement).toBe(toggle());

      expect((await openForm()).value).toBe(""); // closing discards the draft
      toggle().click();
      expect(root.querySelector("form.new-room")).toBeNull();
    });

    it("Home's cards (a START event) open the new-room form or the people search, focused (UX review 07)", async () => {
      await mount();
      document.dispatchEvent(new CustomEvent(START, { detail: "room" }));
      await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('form.new-room input[name="name"]')));
      document.dispatchEvent(new CustomEvent(START, { detail: "room" })); // already open: stays open
      expect(root.querySelector("form.new-room")).not.toBeNull();
      document.dispatchEvent(new CustomEvent(START, { detail: "dm" }));
      await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector(".user-search input")));
      // Open already, a card still takes you to it (QA BUG-319).
      document.dispatchEvent(new CustomEvent(START, { detail: "room" }));
      expect(document.activeElement).toBe(root.querySelector('form.new-room input[name="name"]'));
      document.dispatchEvent(new CustomEvent(START, { detail: "dm" }));
      expect(document.activeElement).toBe(root.querySelector(".user-search input"));
      view!.unmount();
      view = undefined;
      document.dispatchEvent(new CustomEvent(START, { detail: "room" })); // unmounted: no longer listening
      expect(root.querySelector("form.new-room")).toBeNull();
    });

    it("creates a room, shows it, opens it, and closes the form", async () => {
      await mount();
      const name = `new-${uniq()}`;
      const input = await openForm();
      input.value = name;
      root.querySelector<HTMLFormElement>("form")!.requestSubmit();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/r\/[a-z0-9]{15}$/)));
      const id = navigate.mock.calls[0]![0].slice(3);
      expect(store.get().rooms.get(id)?.name).toBe(name);
      expect(root.querySelector(`[data-room-id="${id}"]`)).not.toBeNull();
      expect(input.value).toBe("");
      expect(root.querySelector("form.new-room")).toBeNull();
    });

    it("shows a duplicate-name error inline and keeps the input", async () => {
      const taken = await room(`taken-${uniq()}`);
      await mount();
      const input = await openForm();
      input.value = taken.name.toUpperCase();
      root.querySelector<HTMLFormElement>("form")!.requestSubmit();
      const err = () => document.getElementById(input.getAttribute("aria-describedby")!)!;
      await vi.waitFor(() => expect(err().textContent).toBe(`#${taken.name} already exists. Pick another name.`));
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(input.value).toBe(taken.name.toUpperCase());
      expect(navigate).not.toHaveBeenCalled();
    });

    it("says a name is taken as it is typed (ignoring case and a leading #), with Create disabled until it changes", async () => {
      const taken = await room(`taken-${uniq()}`);
      await mount();
      const input = await openForm();
      const form = root.querySelector<HTMLFormElement>("form.new-room")!;
      const create = button(form, "Create room")!;
      const err = () => document.getElementById(input.getAttribute("aria-describedby")!)!;
      const type = (v: string) => {
        input.value = v;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      };
      // Private chosen first: the field's icon follows the type, and the choice outlives the error.
      form.querySelector<HTMLInputElement>('input[value="private"]')!.click();
      expect(form.querySelector(".name-field .type-icon")!.classList.contains("i-lock")).toBe(true);
      type(`#${taken.name.toUpperCase()}`);
      expect(err().textContent).toBe(`#${taken.name} already exists. Pick another name.`);
      expect(err().getAttribute("role")).toBe("alert");
      expect(input.getAttribute("aria-invalid")).toBe("true");
      expect(create.disabled).toBe(true);
      type(`${taken.name}-2`);
      expect(err().textContent).toBe("");
      expect(input.hasAttribute("aria-invalid")).toBe(false);
      expect(create.disabled).toBe(false);
      expect(form.querySelector<HTMLInputElement>('input[value="private"]')!.checked).toBe(true);
    });

    it("the name must be 1–48 characters, counted as the server counts them (an emoji is one)", async () => {
      const ctl = instrument(me.api);
      await mount();
      const input = await openForm();
      const err = () => document.getElementById(input.getAttribute("aria-describedby")!)!;
      expect(input.required).toBe(true);
      // No maxlength: the browser would count UTF-16 units and stop at 24 emoji.
      expect(input.getAttribute("maxlength")).toBeNull();
      input.value = "x".repeat(49);
      root.querySelector<HTMLFormElement>("form")!.requestSubmit();
      expect(err().textContent).toBe("Must be no more than 48 characters.");
      expect(ctl.calls("createRoom")).toBe(0);
      input.value = `${"🎉".repeat(40)}${uniq().slice(-8)}`; // 40 emoji + 8 = 48 characters (88 UTF-16 units)
      root.querySelector<HTMLFormElement>("form")!.requestSubmit();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalled());
    });
  });

  describe("hide and unhide (§5.4)", () => {
    it("rows in Rooms have no menu or buttons: Hide, Archive and the rest are in the room's own menu", async () => {
      const r = await room();
      await mount();
      expect(row(r)!.querySelector("details, button")).toBeNull();
    });

    it("a hidden room is listed under Hidden; its Unhide moves it back", async () => {
      const r = await room();
      await me.api.hideRoom(r.id);
      await mount();
      expect(sectionOf(r)).toBe("hidden");

      action(r, "Unhide")!.click();
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
      expect((await me.api.listHidden()).map((h) => h.room)).not.toContain(r.id);
    });

    it("a hide from another tab (realtime) updates the sections", async () => {
      const r = await room();
      await mount();
      const otherTab = await signedUpSameUser();
      const row = await otherTab.hideRoom(r.id);
      await vi.waitFor(() => expect(sectionOf(r)).toBe("hidden"));
      await otherTab.unhideRoom(row.id);
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
    });

    it("new messages in a hidden room change nothing in the list (silent hide)", async () => {
      const r = await room();
      await me.api.hideRoom(r.id);
      await mount();
      const before = section("hidden").innerHTML;
      await me.api.send({ id: newId(), room: r.id, text: "psst" });
      await new Promise((res) => setTimeout(res, 300));
      expect(section("hidden").innerHTML).toBe(before);
    });

    it("archived rooms offer no Hide action (archived wins)", async () => {
      const r = await room();
      await me.api.setArchived(r.id, true);
      await mount();
      expect(action(r, "Hide")).toBeNull();
    });

    it("an archived room you had hidden can be unhidden from Archived", async () => {
      const r = await room();
      await me.api.hideRoom(r.id);
      await me.api.setArchived(r.id, true);
      await mount();
      await vi.waitFor(() => expect(sectionOf(r)).toBe("archived"));
      action(r, "Unhide")!.click();
      await vi.waitFor(() => expect(store.get().hidden.has(r.id)).toBe(false));
      await me.api.setArchived(r.id, false);
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
    });
  });

  describe("archive and unarchive", () => {
    it("only the creator gets Unarchive", async () => {
      const other = await signedUp("Other");
      const theirs = await other.api.createRoom(`theirs-${uniq()}`);
      await other.api.setArchived(theirs.id, true);
      const mine = await room();
      await me.api.setArchived(mine.id, true);
      await mount();
      await vi.waitFor(() => expect(sectionOf(theirs)).toBe("archived"));
      expect(action(mine, "Unarchive")).not.toBeNull();
      expect(row(theirs)!.querySelector("button")).toBeNull();
    });

    it("Unarchive moves it back", async () => {
      const r = await room();
      await me.api.setArchived(r.id, true);
      await mount();
      action(r, "Unarchive")!.click();
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
    });

    it("an archive by the creator elsewhere (realtime) moves the room for everyone", async () => {
      const owner = await signedUp("Owner");
      const r = await owner.api.createRoom(`shared-${uniq()}`);
      await mount();
      expect(sectionOf(r)).toBe("rooms");
      await owner.api.setArchived(r.id, true);
      await vi.waitFor(() => expect(sectionOf(r)).toBe("archived"));
      await owner.api.setArchived(r.id, false);
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
    });

    it("a failed action shows an error and leaves the room where it was", async () => {
      const r = await room();
      await me.api.hideRoom(r.id);
      instrument(me.api).failNext("unhideRoom", new ApiError("Failed to fetch", 0));
      await mount();
      action(r, "Unhide")!.click();
      await vi.waitFor(() => expect(root.querySelector('[role="alert"]')!.textContent).toContain("Couldn't unhide"));
      expect(root.querySelector('[role="alert"]')!.textContent).toContain("Check your connection");
      expect(sectionOf(r)).toBe("hidden");
    });

    it("QA BUG-39: a failed action says why, e.g. rate limiting, not always the connection", async () => {
      const r = await room();
      await me.api.hideRoom(r.id);
      instrument(me.api).failNext("unhideRoom", new ApiError("Too Many Requests.", 429));
      await mount();
      action(r, "Unhide")!.click();
      await vi.waitFor(() => expect(root.querySelector('[role="alert"]')!.textContent).toContain("Too many attempts"));
      expect(root.querySelector('[role="alert"]')!.textContent).not.toContain("connection");
    });
  });

  describe("Jump to (§32)", () => {
    it("is the first row, over Mentions & replies; it opens Jump to and keeps focus while the count changes", async () => {
      await mount();
      const rows = [...section("inbox" as Section).querySelectorAll("li")];
      const jump = rows[0]!.querySelector<HTMLButtonElement>("button.jump-button")!;
      expect(jump.getAttribute("aria-label")).toBe("Jump to");
      expect(jump.querySelector("kbd")!.textContent).toMatch(/^(Ctrl K|⌘K)$/);
      expect(rows[1]!.querySelector("a")!.getAttribute("href")).toBe("/inbox");
      expect(root.querySelector(".side-top .jump-button")).toBeNull(); // no longer a field under the site's name
      const opened = vi.fn();
      document.addEventListener(JUMP, opened);
      jump.click();
      document.removeEventListener(JUMP, opened);
      expect(opened).toHaveBeenCalledOnce();
      jump.focus();
      store.set({ inbox: 2 });
      expect(section("inbox" as Section).querySelector("a")!.textContent).toBe("Mentions & replies, 2 new");
      expect(document.activeElement).toBe(jump);
    });
  });

  describe("mentions and replies (§41)", () => {
    it("lists Mentions & replies first, with how many are new; a room that mentions you counts its mentions", async () => {
      const a = await room();
      const b = await room();
      await mount();
      const inbox = section("inbox" as Section).querySelector<HTMLAnchorElement>("a")!;
      expect(section("inbox" as Section)).toBe(root.querySelector("nav")!.firstElementChild); // under Jump to
      expect(inbox.getAttribute("href")).toBe("/inbox");
      expect(inbox.textContent).toBe("Mentions & replies");
      store.set({
        inbox: 3,
        unread: new Map([
          [a.id, 2],
          [b.id, 1],
        ]),
        mentions: new Map([[a.id, 1]]),
      });
      const now = section("inbox" as Section).querySelector<HTMLAnchorElement>("a")!;
      expect(now.textContent).toBe("Mentions & replies, 3 new"); // a dot, the count read out (sidebar change 29)
      expect(now.classList.contains("unread")).toBe(true);
      const badges = (r: Room) => [...row(r)!.querySelectorAll(".badge, .dot")].map((x) => `${x.className}: ${x.textContent}`);
      // No numbers on rooms (sidebar change 29): a dot, the mentions still read out when the server doesn't say whose.
      expect(badges(a)).toEqual(["dot: 1 mention of you or reply, 2 unread"]);
      expect(badges(b)).toEqual(["dot: 1 unread"]);
      // Read: no count, no dot.
      // New counts are drawn once a frame (PERF.md §16): the second change in one shows in the next.
      store.set({ unread: new Map([[b.id, 1]]) });
      await vi.waitFor(() => expect(badges(a)).toEqual([]));
    });

    it("shows a room's faces of who mentioned you or replied, not a count (sidebar change 29)", async () => {
      const a = await room();
      await mount();
      const priya = { id: "priya000000001", name: "Priya Nair" };
      const sam = { id: "sam000000000001", name: "Sam Rivera" };
      store.set({ unread: new Map([[a.id, 5]]), mentions: new Map([[a.id, 2]]), mentionsFrom: new Map([[a.id, [priya, sam]]]) });
      await vi.waitFor(() => expect(row(a)!.querySelectorAll(".faces > .avatar").length).toBe(2));
      expect(row(a)!.querySelector(".badge, .dot")).toBeNull();
      expect(row(a)!.querySelector(".faces .visually-hidden")!.textContent).toBe(
        ", 2 mentions of you or replies from Priya Nair and Sam Rivera, 5 unread",
      );
      // Read: nothing, even with stale faces left over.
      store.set({ unread: new Map(), mentions: new Map() });
      await vi.waitFor(() => expect(row(a)!.querySelector(".faces")).toBeNull());
    });

    it("shows the faces of who the newest are from, rather than a count, while some are new", async () => {
      await mount();
      const link = () => section("inbox" as Section).querySelector<HTMLAnchorElement>("a")!;
      const maya = { id: "maya00000000001", name: "Maya Chen" };
      const sam = { id: "sam000000000001", name: "Sam Rivera" };
      store.set({ inbox: 4, inboxFrom: [maya, sam] });
      expect(link().querySelectorAll(".faces > .avatar").length).toBe(2);
      expect(link().querySelector(".badge")).toBeNull();
      expect(link().querySelector(".faces .visually-hidden")!.textContent).toBe(", 4 new, from Maya Chen and Sam Rivera");
      expect(link().querySelector(".faces")!.getAttribute("title")).toBe("From Maya Chen and Sam Rivera");
      // Seen: nothing.
      store.set({ inbox: 0, inboxFrom: [] });
      await vi.waitFor(() => expect(link().textContent).toBe("Mentions & replies"));
    });
  });

  it("the Mentions & replies row follows a new name of who wants you (QA BUG-324)", async () => {
    await mount();
    const maya = { id: "mayamayamayamay", name: "Maya", avatar: "" };
    store.set({ inbox: 1, inboxFrom: [maya] });
    await vi.waitFor(() => expect(root.innerHTML).toContain("Maya"));
    store.set({ inboxFrom: [{ ...maya, name: "Mia" }] });
    await vi.waitFor(() => expect(root.innerHTML).toContain("Mia"));
    expect(root.innerHTML).not.toContain("Maya");
  });

  describe("unread marks (§18.4)", () => {
    // A room's is a dot (its count read out), a DM's a count (sidebar improvements, 2026-11-23).
    const badge = (r: Room) => row(r)?.querySelector(".badge, .dot") ?? null;

    it("shows a dot with the count (99+ past 99) for a screen reader, and makes the name bold", async () => {
      const a = await room();
      const b = await room();
      const quiet = await room();
      await mount();
      store.set({
        unread: new Map([
          [a.id, 3],
          [b.id, 250],
        ]),
      });
      expect(badge(a)!.className).toBe("dot");
      expect(badge(a)!.textContent).toBe("3 unread");
      expect(badge(a)!.querySelector(".visually-hidden")!.textContent).toBe("3 unread");
      expect(badge(b)!.textContent).toBe("99+ unread");
      expect(row(a)!.querySelector("a")!.classList.contains("unread")).toBe(true);
      expect(badge(quiet)).toBeNull();
      expect(row(quiet)!.querySelector("a")!.classList.contains("unread")).toBe(false);
    });

    it("tells the unread count in the row's hover title, with how many address you (2026-11-24)", async () => {
      const a = await room();
      const b = await room();
      const c = await room();
      const quiet = await room();
      await mount();
      store.set({
        unread: new Map([
          [a.id, 1],
          [b.id, 250],
          [c.id, 5],
        ]),
        mentions: new Map([[c.id, 2]]),
      });
      const title = (r: Room) => row(r)!.querySelector("a")!.getAttribute("title");
      expect(title(a)).toBe("1 unread message");
      expect(title(b)).toBe("99+ unread messages");
      expect(title(c)).toBe("5 unread messages, 2 mention you or reply to you");
      expect(title(quiet)).toBeNull();
    });

    it("a new count redraws only that room's row; the others are kept as they are", async () => {
      const a = await room();
      const b = await room();
      await mount();
      const [rowA, rowB] = [row(a), row(b)];
      store.set({ unread: new Map([[a.id, 1]]) });
      expect(badge(a)!.textContent).toBe("1 unread");
      expect(row(a)).not.toBe(rowA);
      expect(row(b)).toBe(rowB);
    });

    it("no badge for hidden and archived rooms; the room you are in keeps its badge while unread is left (2026-11-02)", async () => {
      const active = await room();
      const hidden = await room();
      const archived = await room();
      await me.api.hideRoom(hidden.id);
      await me.api.setArchived(archived.id, true);
      store.set({ activeRoomId: active.id });
      await mount();
      store.set({ unread: new Map([active, hidden, archived].map((r) => [r.id, 2])) });
      expect(badge(active)!.textContent).toBe("2 unread");
      expect([hidden, archived].map(badge)).toEqual([null, null]);
    });

    it("a message from someone else shows up live; DMs get a count", async () => {
      const other = await signedUp("Other");
      const r = await other.api.createRoom(`room-${uniq()}`);
      const dm = await other.api.openDm(me.user.id);
      await mount();
      await other.api.send({ id: newId(), room: r.id, text: "hello" });
      await other.api.send({ id: newId(), room: dm.id, text: "psst" });
      await vi.waitFor(() => expect(badge(r)?.textContent).toBe("1 unread"));
      await vi.waitFor(() => expect(badge(dm)?.textContent).toBe("1 unread"));
      expect(badge(dm)!.className).toBe("badge");
      expect(badge(r)!.className).toBe("dot");
    });
  });

  describe("folding", () => {
    const fold = (s: string) => root.querySelector<HTMLButtonElement>(`button[data-fold="${s}"]`)!;
    // Folding is kept for the page's lifetime: leave the sections open for the other tests.
    afterEach(() => {
      if (fold("rooms")?.getAttribute("aria-expanded") === "false") fold("rooms").click();
    });

    it("a heading folds its section to its unread rooms and the open one, remembered across mounts", async () => {
      const quiet = await room();
      const busy = await room();
      const open = await room();
      store.set({ activeRoomId: open.id });
      await mount();
      store.set({ unread: new Map([[busy.id, 2]]) });
      expect(fold("rooms").getAttribute("aria-expanded")).toBe("true");
      expect(fold("rooms").closest("h2")!.textContent).toBe("Rooms");

      fold("rooms").click();
      expect(fold("rooms").getAttribute("aria-expanded")).toBe("false");
      expect(row(quiet)).toBeNull();
      expect(row(busy)).not.toBeNull();
      expect(row(open)).not.toBeNull();
      expect(fold("dms").getAttribute("aria-expanded")).toBe("true"); // the others stay as they were
      store.set({ unread: new Map() });
      await vi.waitFor(() => expect(row(busy)).toBeNull());

      view!.unmount();
      await mount();
      expect(fold("rooms").getAttribute("aria-expanded")).toBe("false");
      expect(row(quiet)).toBeNull();
      fold("rooms").click();
      expect(row(quiet)).not.toBeNull();
      expect(localStorage.getItem("chat.folded")).toBe("[]");
    });
  });

  describe("realtime room list", () => {
    it("a room created elsewhere appears", async () => {
      await mount();
      const other = await signedUp("Other");
      const r = await other.api.createRoom(`elsewhere-${uniq()}`);
      await vi.waitFor(() => expect(sectionOf(r)).toBe("rooms"));
    });

    it("mounting fetches and subscribes nothing itself; the running sync supplies the data", async () => {
      const ctl = instrument(me.api);
      const ctx = viewContext(me.api, store, navigate);
      await vi.waitFor(() => expect(store.get().roomsStatus).toBe("ready"));
      view = createRoomsView(ctx);
      view.mount(root, {});
      expect(root.querySelector("[aria-busy='true']")).toBeNull();
      view.unmount();
      view = undefined;
      expect(root.childNodes).toHaveLength(0);
      expect(ctl.calls("listRooms")).toBe(1);
      expect(ctl.calls("subscribeRooms")).toBe(1);
    });
  });

  describe("direct messages (§16.5)", () => {
    const newDmButton = () => root.querySelector<HTMLButtonElement>("button.new-dm")!;
    const searchInput = () => root.querySelector<HTMLInputElement>(".user-search input");
    const results = () => [...root.querySelectorAll<HTMLButtonElement>(".user-search button.person")];
    /** New message pressed: the search is a lazy chunk, there once it has loaded. */
    const openSearch = async () => {
      newDmButton().click();
      await vi.waitFor(() => expect(searchInput()).not.toBeNull());
    };
    const searchFor = (q: string) => {
      searchInput()!.value = q;
      searchInput()!.dispatchEvent(new Event("input"));
    };

    it("keys typed while the people search loads go in its field (QA BUG-252)", async () => {
      await mount();
      newDmButton().click();
      for (const key of ["b", "x", "Backspace", "o", "b"]) document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await vi.waitFor(() => expect(searchInput()).not.toBeNull());
      expect(searchInput()!.value).toBe("bob");
      // Held no longer: a key now reaches the page as usual.
      const later = new KeyboardEvent("keydown", { key: "z", bubbles: true, cancelable: true });
      document.dispatchEvent(later);
      expect(later.defaultPrevented).toBe(false);
    });

    it("lists open DMs by activity, titled after the other person with their avatar; no # prefix", async () => {
      const bob = await signedUp(`Bob ${uniq()}`);
      const cat = await signedUp(`Cat ${uniq()}`);
      const withBob = await me.api.openDm(bob.user.id);
      const withCat = await me.api.openDm(cat.user.id);
      await bob.api.send({ id: newId(), room: withBob.id, text: "latest" });
      await mount();
      await vi.waitFor(() => expect(names("dms")).toEqual([bob.user.name, cat.user.name]));
      expect(row(withBob)!.classList.contains("dm")).toBe(true);
      expect(row(withBob)!.querySelector("a .avatar")!.textContent?.[0]).toBe("B");
      expect(sectionOf(withCat)).toBe("dms");
    });

    it("a new message in a DM moves it to the top, live", async () => {
      const bob = await signedUp(`Bob ${uniq()}`);
      const cat = await signedUp(`Cat ${uniq()}`);
      const withBob = await me.api.openDm(bob.user.id);
      const withCat = await me.api.openDm(cat.user.id);
      await bob.api.send({ id: newId(), room: withBob.id, text: "first" });
      await mount();
      await vi.waitFor(() => expect(names("dms")).toEqual([bob.user.name, cat.user.name]));
      await cat.api.send({ id: newId(), room: withCat.id, text: "now me" });
      await vi.waitFor(() => expect(names("dms")).toEqual([cat.user.name, bob.user.name]));
    });

    it("a DM someone else starts appears live with its first message, not before (BUG-29)", async () => {
      await mount();
      const bob = await signedUp(`Bob ${uniq()}`);
      const dm = await bob.api.openDm(me.user.id);
      await vi.waitFor(() => expect(store.get().rooms.has(dm.id)).toBe(true));
      expect(row(dm)).toBeNull();
      await bob.api.send({ id: newId(), room: dm.id, text: "hi" });
      await vi.waitFor(() => expect(sectionOf(dm)).toBe("dms"));
      expect(names("dms")).toContain(bob.user.name);
    });

    it("a conversation closed (from its room) leaves the list", async () => {
      const bob = await signedUp(`Bob ${uniq()}`);
      const dm = await me.api.openDm(bob.user.id);
      await mount();
      await vi.waitFor(() => expect(sectionOf(dm)).toBe("dms"));
      expect(row(dm)!.querySelector("details, button")).toBeNull();
      await me.api.hideRoom(dm.id);
      await vi.waitFor(() => expect(row(dm)).toBeNull());
    });

    it("BUG-30: picking someone you already have an open DM with goes straight there, without a request", async () => {
      const tag = uniq();
      const bob = await signedUp(`Bobby ${tag}`);
      const dm = await me.api.openDm(bob.user.id);
      const ctl = instrument(me.api);
      await mount();
      await vi.waitFor(() => expect(sectionOf(dm)).toBe("dms"));
      await openSearch();
      searchFor(`Bobby ${tag}`);
      await vi.waitFor(() => expect(results()).toHaveLength(1));
      results()[0]!.click();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(`/r/${dm.id}`));
      expect(ctl.calls("openDm")).toBe(0);
    });

    it("someone on a linked instance is found by address (§33.5), or the reason they can't be", async () => {
      const bob = await signedUp(`Bob ${uniq()}`);
      const stub = vi.spyOn(me.api, "remoteUser").mockResolvedValueOnce({ ...bob.user, instance: "b.example" });
      await mount();
      await openSearch();
      searchFor("bob@b.example");
      await vi.waitFor(() => expect(results()).toHaveLength(1));
      expect(stub).toHaveBeenCalledWith("bob@b.example");
      expect(results()[0]!.title).toBe("On b.example");
      results()[0]!.click();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/r\//)));
      stub.mockRejectedValueOnce(new ApiError("Failed to find them.", 400, { address: "This instance isn't linked to b.example." }));
      await openSearch();
      searchFor("zed@b.example");
      await vi.waitFor(() =>
        expect(root.querySelector(".user-search .search-status")!.textContent).toBe("This instance isn't linked to b.example."),
      );
    });

    it("BUG-30: a failure to open a DM says why (rate limiting is not a connection problem)", async () => {
      const tag = uniq();
      await signedUp(`Bobby ${tag}`);
      const ctl = instrument(me.api);
      ctl.failNext("openDm", new ApiError("Too many requests.", 429));
      await mount();
      await openSearch();
      searchFor(`Bobby ${tag}`);
      await vi.waitFor(() => expect(results()).toHaveLength(1));
      results()[0]!.click();
      await vi.waitFor(() => expect(root.querySelector(".list-error")!.textContent).toMatch(/Too many attempts/));
      expect(root.querySelector(".list-error")!.textContent).not.toMatch(/connection/);
    });

    it("+ opens a debounced user search; picking someone opens the DM and navigates to it", async () => {
      const tag = uniq();
      const bob = await signedUp(`Bobby ${tag}`);
      const ctl = instrument(me.api);
      await mount();
      expect(searchInput()).toBeNull();
      await openSearch();
      expect(newDmButton().getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(searchInput());
      searchFor("Bob");
      searchFor(`Bobby ${tag}`);
      await vi.waitFor(() => expect(results().map((b) => b.querySelector(".name")!.textContent)).toEqual([bob.user.name]));
      expect(ctl.calls("searchUsers")).toBe(1); // the first keystroke was debounced away
      results()[0]!.click();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/r\//)));
      const roomId = navigate.mock.calls[0]![0].slice(3);
      expect(store.get().rooms.get(roomId)?.kind).toBe("dm");
      expect(searchInput()).toBeNull();
    });

    it("the search says when nobody matches, and Escape closes it, returning focus to +", async () => {
      await mount();
      await openSearch();
      searchFor(`nobody-${uniq()}`);
      await vi.waitFor(() => expect(root.querySelector(".search-status")!.textContent).toBe("No one found."));
      searchInput()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(searchInput()).toBeNull();
      expect(document.activeElement).toBe(newDmButton());
    });

    it("as a card: a hint while empty; results with the match in bold, ↑ ↓ move the highlight (the focus stays), Enter opens it", async () => {
      const tag = uniq();
      await signedUp(`Arrow ${tag} 1`);
      const second = await signedUp(`Arrow ${tag} 2`);
      await mount();
      await openSearch();
      const card = root.querySelector(".user-search.card")!;
      expect(card.querySelector(".search-hint")!.textContent).toBe("Type a name or @handle · Esc to close");
      expect(card.querySelector(".search-results")!.children).toHaveLength(0);
      searchFor(`arrow ${tag}`);
      await vi.waitFor(() => expect(results()).toHaveLength(2));
      expect(results()[0]!.querySelector(".name b")!.textContent).toBe(`Arrow ${tag}`);
      expect(card.querySelector(".search-hint")!.textContent).toBe("↑ ↓ to move · Enter to open · Esc to close");
      const selected = () => results().map((b) => b.getAttribute("aria-selected"));
      expect(selected()).toEqual(["true", "false"]);
      expect(searchInput()!.getAttribute("aria-activedescendant")).toBe(results()[0]!.id);
      const key = (k: string) => searchInput()!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
      key("ArrowDown");
      key("ArrowDown"); // stays on the last
      expect(selected()).toEqual(["false", "true"]);
      expect(results()[1]!.querySelector("kbd")!.textContent).toBe("Enter");
      expect(document.activeElement).toBe(searchInput());
      key("ArrowUp");
      key("ArrowDown");
      key("Enter");
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/r\//)));
      const dm = store.get().rooms.get(navigate.mock.calls[0]![0].slice(3))!;
      expect(dm.members).toContain(second.user.id);
    });

    it("as a card, nobody found says for what, with a tip", async () => {
      await mount();
      await openSearch();
      const q = `zoe-${uniq()}`;
      searchFor(q);
      const none = () => root.querySelector<HTMLElement>(".search-none")!;
      await vi.waitFor(() => expect(none().hidden).toBe(false));
      expect(none().textContent).toBe(`No one found for “${q}”Check the spelling or try their @handle.`);
      expect(root.querySelector(".search-hint")!.textContent).toBe("Esc to close");
    });
  });

  describe("new collection (§31)", () => {
    const toggle = () => root.querySelector<HTMLButtonElement>("button.new-coll")!;
    const form = () => root.querySelector<HTMLFormElement>("form.new-coll");

    it("is a form in place under Collections' heading, public unless chosen otherwise; Create opens the new one", async () => {
      await mount();
      expect(form()).toBeNull();
      toggle().click();
      await vi.waitFor(() => expect(form()).not.toBeNull());
      expect(toggle().getAttribute("aria-expanded")).toBe("true");
      expect(form()!.closest("[data-section]")).toBe(section("collections" as Section));
      const input = form()!.querySelector<HTMLInputElement>('input[name="name"]')!;
      expect(document.activeElement).toBe(input);
      expect(form()!.querySelector<HTMLInputElement>('input[value="public"]')!.checked).toBe(true);
      expect(form()!.querySelector(".hint")!.textContent).toBe("Anyone can see it and subscribe.");
      form()!.querySelector<HTMLInputElement>('input[value="private"]')!.click();
      expect(form()!.querySelector(".hint")!.textContent).toBe("Only you can see it.");
      const name = `Pets ${uniq()}`;
      input.value = name;
      form()!.requestSubmit();
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/c\/[a-z0-9]{15}$/)));
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(toggle());
      const { mine } = await me.api.request<{ mine: { name: string; public: boolean }[] }>("/api/chat/collections");
      expect(mine.find((c) => c.name === name)?.public).toBe(false);
    });

    it("shows a collection as a card with a 2×2 mosaic of its newest items (sidebar change 26)", async () => {
      const preview = [
        { id: "item00000000001", file: "a_1.jpg", video: false, poster: false },
        { id: "item00000000002", file: "b_2.mp4", video: true, poster: true },
        { id: "item00000000003", file: "c_3.mp4", video: true, poster: false },
      ];
      store.set({
        collections: { mine: [{ id: "x00000000000001", name: "Moodboard", public: true, items: 3, last_added: "", preview }], subs: [] },
      });
      await mount();
      const thumbs = section("collections" as Section).querySelector(".thumbs")!;
      expect(thumbs.getAttribute("aria-hidden")).toBe("true");
      expect(thumbs.parentElement!.firstElementChild).toBe(thumbs);
      // An image, a video's poster, then empty squares: a video without a poster yet and the missing fourth.
      expect([...thumbs.children].map((c) => c.tagName)).toEqual(["IMG", "IMG", "I", "I"]);
      const [img, poster] = thumbs.querySelectorAll("img");
      expect(img!.getAttribute("src")).toContain("/api/files/collection_items/item00000000001/a_1.jpg?thumb=240x240");
      expect(poster!.getAttribute("src")).toContain("/api/chat/posters/items/item00000000002/b_2.mp4");
    });

    it("says a name of yours is taken as it is typed; Escape closes it", async () => {
      const name = `Moodboard ${uniq()}`;
      await me.api.request("/api/collections/collections/records", { method: "POST", body: { owner: me.user.id, name, public: true } });
      store.set({ collections: { mine: [{ id: "x", name, public: true, items: 0, last_added: "" }], subs: [] } });
      await mount();
      toggle().click();
      await vi.waitFor(() => expect(form()).not.toBeNull());
      const input = form()!.querySelector<HTMLInputElement>('input[name="name"]')!;
      input.value = name.toLowerCase();
      input.dispatchEvent(new Event("input", { bubbles: true }));
      expect(form()!.querySelector(".field-error")!.textContent).toBe(`A collection called ${name} already exists.`);
      expect(button(form()!, "Create collection")!.disabled).toBe(true);
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(form()).toBeNull();
      expect(document.activeElement).toBe(toggle());
    });
  });

  /** A second client logged in as the same user ("another tab"). */
  async function signedUpSameUser(): Promise<Api> {
    const { newApi } = await import("../../support/api.ts");
    const api = newApi();
    await api.logIn(me.email, me.password);
    return api;
  }
});
