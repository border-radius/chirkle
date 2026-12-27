// "Mentions & replies" (§41): the page lists what was told to you, marks what is new, and sees it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h } from "../../../web/src/dom.ts";
import { newId } from "../../../web/src/lib/id.ts";
import { type AppState, createStore, initialState, type Store } from "../../../web/src/store.ts";
import { mountInbox } from "../../../web/src/views/inbox.ts";
import { intercept, type SignedUp, signedUp, uniq } from "../../support/api.ts";
import { testServer } from "../../support/server.ts";
import { runSql } from "../../support/sql.ts";

describe("inbox page (§41)", () => {
  let root: HTMLElement;
  let me: SignedUp;
  let store: Store<AppState>;
  let ac: AbortController;

  beforeEach(async () => {
    root = document.createElement("main");
    document.body.append(root);
    me = await signedUp("Me");
    store = createStore<AppState>({ ...initialState(), user: me.user });
    ac = new AbortController();
  });
  afterEach(() => {
    ac.abort();
    root.remove();
  });

  const mount = () =>
    mountInbox(root, {
      api: me.api,
      store,
      signal: ac.signal,
      avatar: (u) => h("span", { class: "avatar" }, u.name[0]),
      roomName: (id) => (store.get().rooms.get(id) ? `#${store.get().rooms.get(id)!.name}` : ""),
      when: () => "now",
    });
  const rows = () => [...root.querySelectorAll<HTMLLIElement>(".inbox-list li")];

  it("lists mentions, replies and reactions, newest first, each a link to its message; opening it sees them", async () => {
    const other = await signedUp(`Other ${uniq()}`);
    const room = await other.api.createRoom(`room-${uniq()}`);
    store.set({ rooms: new Map([[room.id, room]]), inbox: 3 });
    const mine = await me.api.send({ id: newId(), room: room.id, text: "my words" });
    const mention = await other.api.send({ id: newId(), room: room.id, text: `hi @${me.user.handle}` });
    const reply = await other.api.send({ id: newId(), room: room.id, text: "answer", replyTo: mine.id });
    await other.api.react(mine.id, "👍", true);
    await mount();
    expect(root.querySelector("h1")!.textContent).toBe("Mentions & replies");
    expect(rows().map((r) => r.querySelector(".inbox-what")!.textContent)).toEqual([
      `${other.user.name} reacted 👍 to your message in #${room.name}now`,
      `${other.user.name} replied to you in #${room.name}now`,
      `${other.user.name} mentioned you in #${room.name}now`,
    ]);
    expect(rows().map((r) => r.querySelector("a")!.getAttribute("href"))).toEqual([
      `/r/${room.id}/m/${mine.id}`,
      `/r/${room.id}/m/${reply.id}`,
      `/r/${room.id}/m/${mention.id}`,
    ]);
    expect(rows()[1]!.querySelector(".inbox-quote")!.textContent).toBe("my words");
    expect(rows().every((r) => r.classList.contains("new"))).toBe(true);
    expect(store.get().inbox).toBe(0);
    await vi.waitFor(async () => expect((await me.api.unreadCounts()).inbox).toBe(0));

    // Again: nothing new.
    ac.abort();
    ac = new AbortController();
    await mount();
    expect(rows().some((r) => r.classList.contains("new"))).toBe(false);
  });

  it("doesn't mark a mention or reply read in its room as new; a reaction after the read still is (§41.4)", async () => {
    const other = await signedUp(`Other ${uniq()}`);
    const room = await other.api.createRoom(`room-${uniq()}`);
    store.set({ rooms: new Map([[room.id, room]]) });
    const mine = await me.api.send({ id: newId(), room: room.id, text: "my words" });
    await other.api.send({ id: newId(), room: room.id, text: `hi @${me.user.handle}` });
    const reply = await other.api.send({ id: newId(), room: room.id, text: "answer", replyTo: mine.id });
    await me.api.markRead(room.id, reply.created);
    expect((await me.api.unreadCounts()).inbox).toBe(0);
    await other.api.react(mine.id, "👍", true);
    expect((await me.api.unreadCounts()).inbox).toBe(1);
    await mount();
    expect(rows().map((r) => r.classList.contains("new"))).toEqual([true, false, false]);
  });

  it("drops a row taken away while it is open (QA BUG-254)", async () => {
    const other = await signedUp(`Other ${uniq()}`);
    const room = await other.api.createRoom(`room-${uniq()}`);
    store.set({ rooms: new Map([[room.id, room]]) });
    const kept = await other.api.send({ id: newId(), room: room.id, text: `stays @${me.user.handle}` });
    const gone = await other.api.send({ id: newId(), room: room.id, text: `goes @${me.user.handle}` });
    await mount();
    expect(rows()).toHaveLength(2);
    await other.api.edit(gone.id, "goes nowhere");
    await vi.waitFor(() => expect(rows()).toHaveLength(1), { timeout: 5000 });
    expect(rows()[0]!.querySelector("a")!.getAttribute("href")).toBe(`/r/${room.id}/m/${kept.id}`);
  });

  /** `n` mentions of you, oldest first. */
  async function mentions(n: number) {
    const other = await signedUp(`Other ${uniq()}`);
    const room = await other.api.createRoom(`room-${uniq()}`);
    store.set({ rooms: new Map([[room.id, room]]) });
    const say = (text: string) => other.api.send({ id: newId(), room: room.id, text: `${text} @${me.user.handle}` });
    for (let i = 0; i < n; i++) await say(`m${i}`);
    return { other, say };
  }
  const texts = () => rows().map((r) => r.querySelector(".inbox-text")!.textContent!.split(" ")[0]);
  const older = () => root.querySelector<HTMLButtonElement>(".inbox-more")!;

  it("something new keeps every row listed, and Show older goes on from the last one (QA BUG-307)", async () => {
    const { say } = await mentions(33);
    await mount();
    expect(rows()).toHaveLength(30);
    await say("new1");
    store.set({ inbox: 1 });
    await vi.waitFor(() => expect(texts()[0]).toBe("new1"));
    older().click();
    const all = Array.from({ length: 33 }, (_, i) => `m${32 - i}`);
    await vi.waitFor(() => expect(older().hidden).toBe(true));
    expect(texts()).toEqual(["new1", ...all]);
    // And with older ones shown already.
    await say("new2");
    store.set({ inbox: 1 });
    await vi.waitFor(() => expect(texts()[0]).toBe("new2"));
    expect(texts()).toEqual(["new2", "new1", ...all]);
    expect(older().hidden).toBe(true);
  });

  it("something new, or taken away, while a page is loading isn't missed (QA BUG-308)", async () => {
    const { other, say } = await mentions(1);
    const gone = await say("gone");
    let answer = () => {};
    let asked = 0;
    intercept(
      me.api,
      "request",
      (original) =>
        (async (path: string, o: never) => {
          const res = await original(path, o);
          if (path === "/api/chat/inbox" && !asked++) await new Promise<void>((r) => (answer = r));
          return res;
        }) as typeof original,
    );
    const mounted = mount();
    await vi.waitFor(() => expect(asked).toBe(1));
    await vi.waitFor(() => expect(answer.toString()).not.toBe("() => {}"));
    let told = 0;
    await me.api.subscribeInbox(() => told++);
    await other.api.edit(gone.id, "nothing");
    await vi.waitFor(() => expect(told).toBe(1));
    await say("late");
    store.set({ inbox: 1 });
    answer();
    await mounted;
    await vi.waitFor(() => expect(texts()).toEqual(["late", "m0"]));
  });

  it("what comes while the tab is away is seen once it shows again (QA BUG-320)", async () => {
    const { say } = await mentions(1);
    await mount();
    await vi.waitFor(async () => expect((await me.api.unreadCounts()).inbox).toBe(0));
    store.set({ away: true });
    await say("away");
    store.set({ inbox: 1 });
    await vi.waitFor(() => expect(texts()).toEqual(["away", "m0"]));
    expect(store.get().inbox).toBe(1);
    expect((await me.api.unreadCounts()).inbox).toBe(1);
    store.set({ away: false });
    await vi.waitFor(() => expect(store.get().inbox).toBe(0));
    await vi.waitFor(async () => expect((await me.api.unreadCounts()).inbox).toBe(0));
  });

  it("a first load that fails can be tried again (QA BUG-308)", async () => {
    await mentions(1);
    let failed = 0;
    intercept(
      me.api,
      "request",
      (original) =>
        (async (path: string, o: never) => {
          if (path === "/api/chat/inbox" && !failed++) throw new Error("offline");
          return original(path, o);
        }) as typeof original,
    );
    await mount().catch(() => {});
    const retry = await vi.waitFor(() => {
      const b = [...root.querySelectorAll("button")].find((x) => x.textContent === "Retry");
      expect(b).toBeDefined();
      return b!;
    });
    retry.click();
    await vi.waitFor(() => expect(texts()).toEqual(["m0"]));
    expect(root.textContent).not.toContain("Retry");
  });

  it("says when there is nothing", async () => {
    await mount();
    expect(rows()).toEqual([]);
    expect(root.querySelector(".inbox-status")!.textContent).toContain("Nothing here yet.");
  });

  it("shows a moderator a reported message once, with how many reported it and why; Dismiss takes it away (§49)", async () => {
    await runSql(testServer().url, [{ sql: "UPDATE users SET moderator = 1 WHERE id = {:id}", params: { id: me.user.id } }]);
    const author = await signedUp(`Author ${uniq()}`);
    const room = await author.api.createRoom(`room-${uniq()}`);
    store.set({ rooms: new Map([[room.id, room]]) });
    const msg = await author.api.send({ id: newId(), room: room.id, text: "buy cheap followers" });
    const a = await signedUp(`A ${uniq()}`);
    const b = await signedUp(`B ${uniq()}`);
    await a.api.report(msg.id, "spam");
    await b.api.report(msg.id, "abuse");
    const dm = await a.api.openDm(author.user.id);
    const inDm = await author.api.send({ id: newId(), room: dm.id, text: "a threat" });
    await a.api.report(inDm.id, "abuse");
    await mount();
    const [dmRow, roomRow] = rows();
    expect(roomRow!.querySelector(".inbox-what")!.textContent).toBe(
      `${b.user.name} and 1 other reported a message by ${author.user.name} in #${room.name}now`,
    );
    expect(roomRow!.querySelector(".inbox-report")!.textContent).toBe("2 people reported this message · Spam 1 · Abuse 1");
    expect(roomRow!.querySelector(".inbox-text")!.textContent).toBe("buy cheap followers");
    expect(roomRow!.querySelector("a")!.getAttribute("href")).toBe(`/r/${room.id}/m/${msg.id}`);
    // A DM: its words, no link.
    expect(dmRow!.querySelector(".inbox-what")!.textContent).toBe(
      `${a.user.name} reported a message by ${author.user.name} in a direct messagenow`,
    );
    expect(dmRow!.querySelector("a")).toBeNull();
    expect(dmRow!.querySelector(".inbox-text")!.textContent).toBe("a threat");

    roomRow!.querySelector<HTMLButtonElement>(".inbox-dismiss")!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(1));
    expect((await me.api.request<{ items: unknown[] }>("/api/chat/inbox")).items).toHaveLength(1);
  });
});
