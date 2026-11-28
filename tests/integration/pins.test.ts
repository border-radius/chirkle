// Pinned messages (§45): POST /api/chat/pins pins or unpins a message in its room. The pins live on the room, newest
// first, with the start of each message's text; edits refresh it and deletes unpin. Clients can't write them directly.

import type { RecordModel } from "pocketbase";
import { describe, expect, it } from "vitest";
import { ROOM_FIELDS } from "../../web/src/api.ts";
import type { Pin } from "../../web/src/lib/types.ts";
import { adminClient, expectRejected, newRoom, newUser, openDm, post, status, type TestUser } from "./helpers.ts";

const pin = (u: TestUser, message: string, on = true) =>
  u.pb.send<RecordModel & { pins: Pin[] | null }>("/api/chat/pins", {
    method: "POST",
    body: { message, pin: on },
    query: { fields: ROOM_FIELDS },
  });

const pinsOf = async (u: TestUser, room: string) => ((await u.pb.collection("rooms").getOne(room)).pins ?? []) as Pin[];

async function newModerator(): Promise<TestUser> {
  const m = await newUser();
  const admin = await adminClient();
  await admin.collection("users").update(m.user.id, { moderator: true });
  const { record } = await m.pb.collection("users").authRefresh();
  return { ...m, user: record };
}

describe("pins: route (§45)", () => {
  it("pins newest first and unpins, idempotently, answering the room", async () => {
    const a = await newUser();
    const b = await newUser();
    const room = await newRoom(a);
    const m1 = await post(b, room.id, "first\n  line");
    const m2 = await post(b, room.id, "second");

    const res = await pin(a, m1.id);
    expect(res.id).toBe(room.id);
    expect(res.pins).toEqual([{ message: m1.id, by: a.user.id, at: expect.any(String), text: "first line" }]);
    const again = await pin(a, m1.id);
    expect(again.pins).toEqual(res.pins);

    await pin(a, m2.id);
    expect((await pinsOf(b, room.id)).map((p) => p.message)).toEqual([m2.id, m1.id]);
    await pin(a, m1.id, false);
    await pin(a, m1.id, false);
    expect((await pinsOf(b, room.id)).map((p) => p.message)).toEqual([m2.id]);
  });

  it("lets a room's creator and moderators pin, and either member of a DM", async () => {
    const a = await newUser();
    const b = await newUser();
    const mod = await newModerator();
    const room = await newRoom(a);
    const msg = await post(b, room.id, "hi");
    expect(await status(pin(b, msg.id))).toBe(403);
    await pin(mod, msg.id);
    expect((await pinsOf(a, room.id)).map((p) => p.by)).toEqual([mod.user.id]);

    const dm = await openDm(a, b);
    const d = await post(a, dm.id, "in the dm");
    await pin(b, d.id);
    await pin(a, d.id, false);
    expect(await pinsOf(b, dm.id)).toEqual([]);
    // Someone else's DM: as if it didn't exist, moderators included.
    expect(await status(pin(mod, d.id))).toBe(404);
  });

  it("refuses deleted and service messages, archived rooms, bad bodies and more than 20 pins", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const gone = await post(a, room.id, "bye");
    await a.pb.collection("messages").update(gone.id, { deleted: true });
    expect(await status(pin(a, gone.id))).toBe(400);
    expect(await status(a.pb.send("/api/chat/pins", { method: "POST", body: { message: gone.id } }))).toBe(400);
    expect(await status(pin(a, "nosuchmessage00"))).toBe(404);

    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push((await post(a, room.id, `n${i}`)).id);
    for (const id of ids.slice(0, 20)) await pin(a, id);
    expect(await status(pin(a, ids[20]!))).toBe(400);

    await a.pb.collection("rooms").update(room.id, { archived: true });
    expect(await status(pin(a, ids[0]!, false))).toBe(400);
  });

  it("keeps a pin's text up to date, and unpins a message when it is deleted", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const msg = await post(a, room.id, "before");
    await pin(a, msg.id);
    await a.pb.collection("messages").update(msg.id, { text: "after" });
    expect((await pinsOf(a, room.id))[0]?.text).toBe("after");
    await a.pb.send("/api/chat/delete", { method: "POST", body: { messages: [msg.id] } });
    expect(await pinsOf(a, room.id)).toEqual([]);
  });

  it("keeps the start of a long text on one line, not cutting an emoji in two", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const msg = await post(a, room.id, `${"x".repeat(197)}\n😀😀😀`);
    const [p] = (await pin(a, msg.id)).pins ?? [];
    expect(p?.text).toBe(`${"x".repeat(197)} …`);
    expect(p?.text).not.toContain("�");
  });

  it("can't be written through the records API", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const msg = await post(a, room.id, "hi");
    await expectRejected(a.pb.collection("rooms").update(room.id, { pins: [{ message: msg.id, by: a.user.id, at: "", text: "x" }] }));
    await expectRejected(
      a.pb.collection("rooms").create({ name: `room-${Date.now()}`, created_by: a.user.id, pins: [{ message: msg.id }] }),
    );
    expect(await pinsOf(a, room.id)).toEqual([]);
  });
});
