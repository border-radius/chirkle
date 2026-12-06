// Moderators in the room view (§36): the header offers access and archiving in anyone's room, anyone's message can be
// deleted, and a DM's menu bans and unbans (as does the name's menu of someone who takes no DMs). The flag is set with SQL, as a superuser would in the admin UI.

import { describe, expect, it, vi } from "vitest";
import { newId } from "../../../../web/src/lib/id.ts";
import { canManage } from "../../../../web/src/lib/rooms.ts";
import type { Room, User } from "../../../../web/src/lib/types.ts";
import { signedUp } from "../../../support/api.ts";
import { testServer } from "../../../support/server.ts";
import { runSql } from "../../../support/sql.ts";
import { button, composer, headerMenu, me, mount, msgEl, newRoom, store, useRoomView } from "./harness.ts";

const makeModerator = async () => {
  await runSql(testServer().url, [{ sql: "UPDATE users SET moderator = 1 WHERE id = {:id}", params: { id: me.user.id } }]);
  store.set({ user: { ...me.user, moderator: true } });
};

describe("moderators in the room view (§36)", () => {
  useRoomView();

  it("canManage: the creator or a moderator, never a DM or another instance's room", () => {
    const ann: User = { id: "ann", name: "Ann" };
    const mod: User = { id: "mod", name: "Mod", moderator: true };
    const room: Room = { id: "r", name: "r", archived: false, created_by: "ann" };
    expect(canManage(room, ann)).toBe(true);
    expect(canManage(room, { id: "bob", name: "Bob" })).toBe(false);
    expect(canManage(room, mod)).toBe(true);
    expect(canManage(room, null)).toBe(false);
    expect(canManage({ ...room, kind: "dm" }, mod)).toBe(false);
    expect(canManage({ ...room, shared: { home: "a.example" } }, mod)).toBe(false);
  });

  it("archive and change access in someone else's room", async () => {
    const other = await signedUp("Other");
    const room = await newRoom(other);
    await makeModerator();
    await mount(room);
    expect(button(headerMenu(), "Room access…")).not.toBeNull();
    button(headerMenu(), "Archive room")!.click();
    button(headerMenu(), "Archive")!.click();
    await vi.waitFor(() => expect(composer()).toBeNull());
    button(headerMenu(), "Unarchive room")!.click();
    await vi.waitFor(() => expect(composer()).not.toBeNull());
  });

  it("delete someone else's message, but not edit it", async () => {
    const other = await signedUp("Other");
    const room = await newRoom(other);
    const m = await other.api.send({ id: newId(), room: room.id, text: "spam" });
    await makeModerator();
    await mount(room);
    expect(button(msgEl(m.id), "Edit")).toBeNull();
    button(msgEl(m.id), "Delete")!.click();
    button(msgEl(m.id), "Delete message")!.click();
    await vi.waitFor(async () => expect((await other.api.getMessage(m.id)).deleted).toBe(true));
  });

  it("an author's name opens the DM, and the DM's menu bans and unbans", async () => {
    const other = await signedUp("Other");
    const room = await newRoom(other);
    await other.api.send({ id: newId(), room: room.id, text: "hi" });
    await makeModerator();
    await mount(room);
    expect(root().querySelector("details.author-menu")).toBeNull();
    expect(root().querySelector("button.author")!.textContent).toBe("Other");
    const dm = await me.api.openDm(other.user.id);
    await mount(dm);
    const menu = () => root().querySelector<HTMLDetailsElement>("header.room-header details")!;
    menu().open = true;
    await vi.waitFor(() => expect(button(menu(), "Ban…")).not.toBeNull());
    button(menu(), "Ban…")!.click();
    expect(menu().textContent).toContain("can't sign in until unbanned");
    button(menu(), "Ban")!.click();
    await vi.waitFor(async () => expect(await me.api.isBanned(other.user.id)).toBe(true));
    menu().open = false;
    menu().open = true;
    await vi.waitFor(() => expect(button(menu(), "Unban")).not.toBeNull());
    button(menu(), "Unban")!.click();
    await vi.waitFor(async () => expect(await me.api.isBanned(other.user.id)).toBe(false));
  });

  it("QA BUG-230: someone who takes no DMs can be banned: their menu has Ban alone, and for others no menu", async () => {
    const other = await signedUp("Other");
    await runSql(testServer().url, [{ sql: "UPDATE users SET no_dms = 1 WHERE id = {:id}", params: { id: other.user.id } }]);
    const room = await newRoom(other);
    await other.api.send({ id: newId(), room: room.id, text: "hi" });
    await mount(room);
    expect(root().querySelector("details.author-menu")).toBeNull();
    await makeModerator();
    await mount(room);
    const menu = () => root().querySelector<HTMLDetailsElement>("details.author-menu")!;
    menu().open = true;
    await vi.waitFor(() => expect(button(menu(), "Ban…")).not.toBeNull());
    expect(button(menu(), "Message")).toBeNull();
    button(menu(), "Ban…")!.click();
    button(menu(), "Ban")!.click();
    await vi.waitFor(async () => expect(await me.api.isBanned(other.user.id)).toBe(true));
  });

  it("a Telegram stand-in's name (or a deleted account's) is plain: no menu with a Ban the server refuses", async () => {
    const other = await signedUp("Tg Person (TG)");
    const room = await newRoom(other);
    const m = await other.api.send({ id: newId(), room: room.id, text: "hi" });
    await runSql(testServer().url, [
      { sql: "UPDATE users SET no_dms = 1, kind = 'telegram' WHERE id = {:id}", params: { id: other.user.id } },
    ]);
    await makeModerator();
    await mount(room);
    await vi.waitFor(() => expect(msgEl(m.id)!.querySelector(".author")?.textContent).toBe("Tg Person (TG)"));
    expect(root().querySelector("details.author-menu, button.author")).toBeNull();
  });

  it("QA: delete their own message where they can't post (by the delete route)", async () => {
    const other = await signedUp("Other");
    const room = await newRoom(other);
    await makeModerator();
    const mine = await me.api.send({ id: newId(), room: room.id, text: "mine" });
    await other.api.setAccess(room.id, "public", [], "selected", []);
    await mount(room);
    await vi.waitFor(() => expect(composer()).toBeNull());
    button(msgEl(mine.id), "Delete")!.click();
    button(msgEl(mine.id), "Delete message")!.click();
    await vi.waitFor(async () => expect((await other.api.getMessage(mine.id)).deleted).toBe(true));
  });

  it("QA: the access dialog names someone else's room's creator, and says who keeps a private room", async () => {
    const other = await signedUp("Other Creator");
    const room = await newRoom(other);
    await makeModerator();
    await mount(room);
    button(headerMenu(), "Room access…")!.click();
    const dialog = await vi.waitFor(() => {
      const d = document.querySelector<HTMLDialogElement>("dialog.access");
      expect(d?.open).toBe(true);
      return d!;
    });
    const priv = dialog.querySelector<HTMLInputElement>('input[value="private"]')!;
    priv.click();
    priv.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(dialog.textContent).toContain("Other Creator"));
    expect(dialog.textContent).not.toContain("Unknown");
    expect(dialog.textContent).toContain(`${me.user.name} (you)`);
    expect(dialog.querySelector(".access-warning")!.textContent).toContain("Only its creator and the people added");
  });

  it("QA: in a copy of another instance's room, no Delete on that instance's people's messages, nor room access", async () => {
    const other = await signedUp("Local");
    const remote = await signedUp("Remote (B)");
    const room = await newRoom(other);
    const local = await other.api.send({ id: newId(), room: room.id, text: "from here" });
    const far = await remote.api.send({ id: newId(), room: room.id, text: "from B" });
    await runSql(testServer().url, [
      { sql: "UPDATE users SET instance = 'b.example' WHERE id = {:id}", params: { id: remote.user.id } },
      { sql: "UPDATE rooms SET shared = {:s} WHERE id = {:id}", params: { s: JSON.stringify({ home: "b.example" }), id: room.id } },
    ]);
    await makeModerator();
    await mount(room);
    expect(button(msgEl(local.id), "Delete")).not.toBeNull();
    expect(button(msgEl(far.id), "Delete")).toBeNull();
    expect(button(headerMenu(), "Archive room")).toBeNull();
  });

  it("others get no Ban, and no Delete on others' messages", async () => {
    const other = await signedUp("Other");
    const room = await newRoom(other);
    const m = await other.api.send({ id: newId(), room: room.id, text: "hi" });
    await mount(room);
    expect(button(msgEl(m.id), "Delete")).toBeNull();
    expect(root().querySelector("details.author-menu")).toBeNull();
    const dm = await me.api.openDm(other.user.id);
    await mount(dm);
    headerMenu().open = true;
    await new Promise((r) => setTimeout(r, 50));
    expect(button(headerMenu(), "Close conversation")).not.toBeNull();
    expect(button(headerMenu(), "Ban…")).toBeNull();
  });
});

const root = () => document.body;
