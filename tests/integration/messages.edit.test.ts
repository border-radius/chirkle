import type { RecordModel } from "pocketbase";
import { describe, expect, it } from "vitest";
import { adminClient, expectRejected, newRoom, newUser, post, rawDb } from "./helpers.ts";

describe("messages edit (§5.3, §5.6, §7.6.1)", () => {
  it("the author can edit; edited_at is stamped", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const m = await post(a, room.id, "frist");
    const edited = await a.pb.collection("messages").update(m.id, { text: "  first  " });
    expect(edited.text).toBe("first");
    expect(edited.edited_at).not.toBe("");
    expect(Date.now() - Date.parse(edited.edited_at)).toBeLessThan(60_000);
  });

  it("an edit loses control characters too, and only they changing is no edit (QA BUG-105)", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const m = await post(a, room.id, "a\nb");
    const res = await a.pb.collection("messages").update(m.id, { text: "a\r\nb\u0000" });
    expect(res.text).toBe("a\nb");
    expect(res.edited_at).toBe("");
  });

  it("an update with unchanged text leaves edited_at empty", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const m = await post(a, room.id, "same");
    const res = await a.pb.collection("messages").update(m.id, { text: "same" });
    expect(res.edited_at).toBe("");
  });

  it("another user cannot edit", async () => {
    const a = await newUser();
    const b = await newUser();
    const room = await newRoom(a);
    const m = await post(a, room.id, "mine");
    await expectRejected(b.pb.collection("messages").update(m.id, { text: "yours" }));
    expect((await a.pb.collection("messages").getOne(m.id)).text).toBe("mine");
  });

  it("cannot change author or room, or set edited_at directly", async () => {
    const a = await newUser();
    const b = await newUser();
    const room = await newRoom(a);
    const other = await newRoom(a);
    const m = await post(a, room.id, "stay");
    await expectRejected(a.pb.collection("messages").update(m.id, { author: b.user.id }));
    await expectRejected(a.pb.collection("messages").update(m.id, { room: other.id }));
    await expectRejected(a.pb.collection("messages").update(m.id, { "author+": b.user.id, "author-": a.user.id }));
    await expectRejected(a.pb.collection("messages").update(m.id, { "room+": other.id }));
    // Not even a superuser, whom no rule holds: the hook backs the rule up (QA BUG-150).
    const admin = await adminClient();
    await expectRejected(admin.collection("messages").update(m.id, { author: b.user.id }));
    await expectRejected(admin.collection("messages").update(m.id, { room: other.id }));
    await expectRejected(a.pb.collection("messages").update(m.id, { edited_at: "2020-01-01 00:00:00.000Z" }));
    expect(await a.pb.collection("messages").getOne(m.id)).toMatchObject({ author: a.user.id, room: room.id, edited_at: "" });
  });

  it("rejects editing to whitespace-only or over-long text", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const m = await post(a, room.id, "valid");
    await expectRejected(a.pb.collection("messages").update(m.id, { text: "   " }));
    await expectRejected(a.pb.collection("messages").update(m.id, { text: "x".repeat(2001) }));
    expect((await a.pb.collection("messages").getOne(m.id)).text).toBe("valid");
  });

  it("rejects editing in an archived room", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const m = await post(a, room.id, "frozen");
    await a.pb.collection("rooms").update(room.id, { archived: true });
    await expectRejected(a.pb.collection("messages").update(m.id, { text: "thawed" }));
  });

  it("the save itself refuses what the rules do (superusers skip rules, not hooks), with the field and why", async () => {
    const [a, b] = [await newUser(), await newUser()];
    const room = await newRoom(a);
    const other = await newRoom(a);
    const first = await post(a, room.id, "first");
    const msg = await post(a, room.id, "hello");
    const admin = await adminClient();
    const refusal = (id: string, body: Record<string, unknown>) =>
      admin
        .collection("messages")
        .update(id, body)
        .then(
          () => null,
          (e: { status: number; response: { data: Record<string, { code: string; message: string }> } }) => [e.status, e.response.data],
        );
    const why = (field: string, message: string) => [400, { [field]: { code: "validation_invalid_value", message } }];
    expect(await refusal(msg.id, { author: b.user.id })).toEqual(why("author", "This field can't be changed."));
    expect(await refusal(msg.id, { room: other.id })).toEqual(why("room", "This field can't be changed."));
    expect(await refusal(msg.id, { reply_to: first.id })).toEqual(why("reply_to", "This field can't be changed."));
    expect(await refusal(msg.id, { forwarded_from: b.user.id })).toEqual(why("forwarded_from", "This field can't be changed."));
    expect(await refusal(msg.id, { text: " \u200b\n" })).toEqual(why("text", "Cannot be blank."));

    const [fwd] = await b.pb.send<RecordModel[]>("/api/chat/forward", { method: "POST", body: { messages: [msg.id], room: other.id } });
    expect(await refusal(fwd!.id, { text: "not what they said" })).toEqual(why("text", "Forwarded messages can't be edited."));

    await admin.collection("rooms").update(room.id, { archived: true });
    expect(await refusal(msg.id, { text: "edited" })).toEqual(why("room", "This room is archived and read-only."));
    await admin.collection("rooms").update(room.id, { archived: false });
    await a.pb.collection("messages").update(msg.id, { deleted: true });
    expect(await refusal(msg.id, { deleted: false })).toEqual(why("deleted", "Deleted messages cannot be changed."));
    expect(await a.pb.collection("messages").getOne(first.id)).toMatchObject({ text: "first", edited_at: "" });
  });

  it("an edit is found by its new words, not its old ones", async () => {
    const a = await newUser();
    const room = await newRoom(a);
    const msg = await post(a, room.id, "Straße");
    await a.pb.collection("messages").update(msg.id, { text: "  İzmir\u200b\r\nABC " });
    const row = rawDb().prepare("SELECT text, text_key FROM messages WHERE id = ?").get(msg.id);
    expect(row).toEqual({ text: "İzmir\u200b\nABC", text_key: "izmir\nabc" });
  });
});
