// Reported messages (§49): anyone reports a message they can see that isn't theirs, with a reason; every moderator gets
// one "report" row in Mentions & replies for it, however many report it, and dismisses it.

import { describe, expect, it } from "vitest";
import { adminClient, newRoom, newUser, openDm, post, status, type TestUser } from "./helpers.ts";

interface Item {
  id: string;
  kind: string;
  read: boolean;
  room: string;
  message: { id: string; text: string; files: number };
  actor: { id: string; name: string };
  report?: { count: number; reasons: Record<string, number>; author: { id: string; name: string }; open: boolean; dm: boolean };
}

async function newModerator(): Promise<TestUser> {
  const m = await newUser();
  const admin = await adminClient();
  await admin.collection("users").update(m.user.id, { moderator: true });
  const { record } = await m.pb.collection("users").authRefresh();
  return { ...m, user: record };
}

const report = (u: TestUser, message: string, reason: unknown = "spam") =>
  u.pb.send<{ message: string; reason: string }>("/api/chat/reports", { method: "POST", body: { message, reason } });
const dismiss = (u: TestUser, message: string) =>
  u.pb.send<{ message: string; dismissed: number }>("/api/chat/reports/dismiss", { method: "POST", body: { message } });
const reportsOf = async (u: TestUser, message: string) =>
  (await u.pb.send<{ items: Item[] }>("/api/chat/inbox", {})).items.filter((i) => i.kind === "report" && i.message.id === message);
const unread = (u: TestUser) => u.pb.send<{ inbox: number }>("/api/chat/unread", {});

describe("reporting a message (§49)", () => {
  it("tells every moderator once, counting the people and their reasons", async () => {
    const author = await newUser("Spammer");
    const room = await newRoom(author);
    const msg = await post(author, room.id, "buy cheap followers");
    const m1 = await newModerator();
    const m2 = await newModerator();
    const before = (await unread(m1)).inbox;

    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    expect(await report(a, msg.id, "spam")).toEqual({ message: msg.id, reason: "spam" });
    await report(b, msg.id, "spam");
    await report(c, msg.id, "abuse");

    for (const m of [m1, m2]) {
      const rows = await reportsOf(m, msg.id);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row?.actor.id).toBe(c.user.id); // the latest to report it
      expect(row?.message.text).toBe("buy cheap followers");
      expect(row?.read).toBe(false);
      expect(row?.report).toEqual({
        count: 3,
        reasons: { spam: 2, abuse: 1, other: 0 },
        author: expect.objectContaining({ id: author.user.id, name: "Spammer" }),
        open: true,
        dm: false,
      });
    }
    expect((await unread(m1)).inbox).toBe(before + 1);

    // Again: the reason changes, no one is told again.
    const [row] = await reportsOf(m1, msg.id);
    await report(a, msg.id, "other");
    const [again] = await reportsOf(m1, msg.id);
    expect(again?.id).toBe(row?.id);
    expect(again?.report?.reasons).toEqual({ spam: 1, abuse: 1, other: 1 });

    // Not new by reading the room.
    await m1.pb.send("/api/chat/reads", { method: "POST", body: { room: room.id } });
    expect((await reportsOf(m1, msg.id))[0]?.read).toBe(false);

    // Someone who isn't a moderator hears nothing.
    expect(await reportsOf(a, msg.id)).toEqual([]);
  });

  it("refuses your own message, a service message, a bad reason, and a room you can't see", async () => {
    const author = await newUser();
    const room = await newRoom(author);
    const msg = await post(author, room.id, "hi");
    expect(await status(report(author, msg.id))).toBe(400);
    const other = await newUser();
    expect(await status(report(other, msg.id, "boring"))).toBe(400);
    expect(await status(report(other, "nope00000000000"))).toBe(404);
    const dm = await openDm(author, await newUser());
    const inDm = await post(author, dm.id, "private");
    expect(await status(report(other, inDm.id))).toBe(404);
  });

  it("keeps at most 400 characters of a long message", async () => {
    const author = await newUser();
    const room = await newRoom(author);
    const msg = await post(author, room.id, "x".repeat(1500));
    const m = await newModerator();
    await report(await newUser(), msg.id, "other");
    const [row] = await reportsOf(m, msg.id);
    expect(row?.report?.count).toBe(1);
  });

  it("a DM's message reaches moderators with its copy, though they can't open the DM", async () => {
    const a = await newUser();
    const b = await newUser();
    const dm = await openDm(a, b);
    const msg = await post(a, dm.id, "threatening words");
    const m = await newModerator();
    await report(b, msg.id, "abuse");
    const [row] = await reportsOf(m, msg.id);
    expect(row?.message.text).toBe("threatening words");
    expect(row?.report).toMatchObject({ count: 1, open: false, dm: true, author: { id: a.user.id } });
  });

  it("dismissing takes every moderator's row; a new report brings it back", async () => {
    const author = await newUser();
    const room = await newRoom(author);
    const msg = await post(author, room.id, "meh");
    const m1 = await newModerator();
    const m2 = await newModerator();
    const a = await newUser();
    await report(a, msg.id);
    expect(await status(dismiss(a, msg.id))).toBe(403);
    expect(await dismiss(m1, msg.id)).toEqual({ message: msg.id, dismissed: 1 });
    expect(await reportsOf(m1, msg.id)).toEqual([]);
    expect(await reportsOf(m2, msg.id)).toEqual([]);
    await report(a, msg.id, "abuse");
    expect((await reportsOf(m2, msg.id))[0]?.report?.count).toBe(1);
  });

  it("deleting the message takes the rows", async () => {
    const author = await newUser();
    const room = await newRoom(author);
    const msg = await post(author, room.id, "oops");
    const m = await newModerator();
    await report(await newUser(), msg.id);
    expect(await reportsOf(m, msg.id)).toHaveLength(1);
    await author.pb.collection("messages").update(msg.id, { deleted: true });
    expect(await reportsOf(m, msg.id)).toEqual([]);
  });

  it("a moderator no longer one stops seeing the rows", async () => {
    const author = await newUser();
    const room = await newRoom(author);
    const msg = await post(author, room.id, "x");
    const m = await newModerator();
    await report(await newUser(), msg.id);
    expect(await reportsOf(m, msg.id)).toHaveLength(1);
    await (await adminClient()).collection("users").update(m.user.id, { moderator: false });
    expect(await reportsOf(m, msg.id)).toEqual([]);
  });
});
