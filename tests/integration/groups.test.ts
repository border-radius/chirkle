// Room groups (DESIGN.md §47): GET and PUT /api/chat/groups, a group's invite link (/api/chat/groups/{group}/invite,
// /api/chat/joins/{token}) and people added to all its rooms (/api/chat/groups/{group}/members), pb_hooks/lib/groups.js.

import { describe, expect, it } from "vitest";
import { client, collect, eventually, newRoom, newUser, status, type TestUser } from "./helpers.ts";

interface Group {
  id: string;
  name: string;
  rooms: string[];
  folded: boolean;
}
interface InviteAnswer {
  invite: { token: string; created: string; expires: string; uses: number } | null;
  rooms: string[];
  total: number;
}
interface JoinPreview {
  group: { name: string };
  rooms: { id: string; name: string; members: number }[];
  by: string;
  expires: string;
  member: boolean;
}

const list = (u: TestUser) => u.pb.send<{ groups: Group[] }>("/api/chat/groups", {});
const put = (u: TestUser, groups: unknown) => u.pb.send<{ groups: Group[] }>("/api/chat/groups", { method: "PUT", body: { groups } });
const invitePath = (g: string) => `/api/chat/groups/${g}/invite`;
const getInvite = (u: TestUser, g: string) => u.pb.send<InviteAnswer>(invitePath(g), {});
const makeInvite = (u: TestUser, g: string, body: Record<string, unknown> = {}) =>
  u.pb.send<InviteAnswer>(invitePath(g), { method: "POST", body });
const preview = (pb: TestUser["pb"], token: string) => pb.send<JoinPreview>(`/api/chat/joins/${token}`, {});
const join = (u: TestUser, token: string) => u.pb.send<{ rooms: string[]; full: string[] }>(`/api/chat/joins/${token}`, { method: "POST" });
const addMembers = (u: TestUser, g: string, users: unknown) =>
  u.pb.send<{ rooms: string[]; added: Record<string, string[]>; full: string[] }>(`/api/chat/groups/${g}/members`, {
    method: "POST",
    body: { users },
  });

async function privateRoom(u: TestUser, members: string[] = []) {
  const room = await newRoom(u);
  return u.pb.collection("rooms").update(room.id, { visibility: "private", members: [u.user.id, ...members] });
}
const membersOf = async (u: TestUser, room: string) => (await u.pb.collection("rooms").getOne(room)).members as string[];

describe("your groups (§47.1)", () => {
  it("start empty, are saved tidied, and are yours alone", async () => {
    const a = await newUser();
    const b = await newUser();
    expect((await list(a)).groups).toEqual([]);
    const r1 = await newRoom(a);
    const r2 = await newRoom(a);
    const saved = await put(a, [
      { id: "g1", name: "  Design​   team ", rooms: [r1.id, r2.id] },
      // A room already in an earlier group is left out of this one.
      { id: "g2", name: "", rooms: [r1.id], folded: true },
    ]);
    expect(saved.groups).toEqual([
      { id: "g1", name: "Design team", rooms: [r1.id, r2.id], folded: false },
      { id: "g2", name: "", rooms: [], folded: true },
    ]);
    expect((await list(a)).groups).toEqual(saved.groups);
    expect((await list(b)).groups).toEqual([]);
    // Another's row can't be read or written through the records API.
    expect((await b.pb.collection("room_groups").getFullList()).length).toBe(0);
    expect(await status(a.pb.collection("room_groups").create({ user: a.user.id, groups: [] }))).toBe(403);
    expect(await status(client().send("/api/chat/groups", {}))).toBe(401);
  });

  it("refuses what isn't a list of groups", async () => {
    const a = await newUser();
    for (const bad of [
      null,
      "x",
      [{ id: "", rooms: [] }],
      [{ id: "a b", rooms: [] }],
      [{ id: "g", rooms: "x" }],
      [{ id: "g", rooms: ["short"] }],
      [{ id: "g", name: "n".repeat(61), rooms: [] }],
      [{ id: "g", rooms: [], folded: "yes" }],
      [
        { id: "g", rooms: [] },
        { id: "g", rooms: [] },
      ],
      Array.from({ length: 51 }, (_, i) => ({ id: `g${i}`, rooms: [] })),
    ])
      expect(await status(put(a, bad))).toBe(400);
  });

  it("are heard live by your other tabs", async () => {
    const a = await newUser();
    await put(a, []);
    const sub = await collect(a.pb, "room_groups");
    await put(a, [{ id: "g1", name: "Live", rooms: [] }]);
    await eventually(() => expect(sub.events.some((e) => JSON.stringify(e.record.groups).includes("Live"))).toBe(true));
    await sub.stop();
  });
});

describe("inviting to a whole group (§47.3)", () => {
  it("a link joins every private room of the group you manage, and says how many of them that is", async () => {
    const a = await newUser();
    const b = await newUser();
    const p1 = await privateRoom(a);
    const p2 = await privateRoom(a);
    const pub = await newRoom(a);
    await put(a, [{ id: "team", name: "Team", rooms: [p1.id, p2.id, pub.id] }]);
    const none = await getInvite(a, "team");
    expect(none.invite).toBeNull();
    expect(none.rooms.sort()).toEqual([p1.id, p2.id].sort());
    expect(none.total).toBe(3);

    const made = await makeInvite(a, "team");
    const token = made.invite!.token;
    expect(token).toMatch(/^[A-Za-z0-9]{24}$/);
    expect((await getInvite(a, "team")).invite).toEqual(made.invite);
    const seen = await preview(client(), token);
    expect(seen.group.name).toBe("Team");
    expect(seen.by).toBe(a.user.name);
    expect(seen.rooms.map((r) => r.id).sort()).toEqual([p1.id, p2.id].sort());
    expect(seen.member).toBe(false);

    const joined = await join(b, token);
    expect(joined.rooms.sort()).toEqual([p1.id, p2.id].sort());
    expect(await membersOf(a, p1.id)).toContain(b.user.id);
    expect(await membersOf(a, p2.id)).toContain(b.user.id);
    expect((await preview(b.pb, token)).member).toBe(true);
    expect((await getInvite(a, "team")).invite!.uses).toBe(1);
    // Joining again changes nothing.
    await join(b, token);
    expect((await getInvite(a, "team")).invite!.uses).toBe(1);
  });

  it("follows the group as it is: a room moved out is no longer joined; the group gone, the link goes", async () => {
    const a = await newUser();
    const b = await newUser();
    const p1 = await privateRoom(a);
    const p2 = await privateRoom(a);
    await put(a, [{ id: "g", name: "G", rooms: [p1.id, p2.id] }]);
    const token = (await makeInvite(a, "g")).invite!.token;
    await put(a, [{ id: "g", name: "G", rooms: [p1.id] }]);
    expect((await join(b, token)).rooms).toEqual([p1.id]);
    expect(await membersOf(a, p2.id)).not.toContain(b.user.id);
    await put(a, []);
    expect(await status(preview(client(), token))).toBe(404);
  });

  it("needs a private room you manage; someone else's group isn't yours to invite to", async () => {
    const a = await newUser();
    const b = await newUser();
    const pub = await newRoom(a);
    await put(a, [{ id: "g", name: "", rooms: [pub.id] }]);
    expect(await status(makeInvite(a, "g"))).toBe(400);
    expect(await status(getInvite(b, "g"))).toBe(404);
    expect(await status(makeInvite(a, "nope"))).toBe(404);
    // b's own group with a's private room in it (b is a member, not its creator).
    const p = await privateRoom(a, [b.user.id]);
    await put(b, [{ id: "g", name: "", rooms: [p.id] }]);
    const can = await getInvite(b, "g");
    expect(can.rooms).toEqual([]);
    expect(can.total).toBe(1);
    expect(await status(makeInvite(b, "g"))).toBe(400);
  });

  it("someone taken out of a room can't come back into it by the group's link, but into its other rooms", async () => {
    const a = await newUser();
    const b = await newUser();
    const p1 = await privateRoom(a);
    const p2 = await privateRoom(a);
    await put(a, [{ id: "g", name: "", rooms: [p1.id, p2.id] }]);
    const token = (await makeInvite(a, "g")).invite!.token;
    await join(b, token);
    await a.pb.collection("rooms").update(p1.id, { members: [a.user.id] });
    // Taken out of p1: the link still has p2 (where they are), not p1.
    expect((await join(b, token)).rooms).toEqual([p2.id]);
    expect(await membersOf(a, p1.id)).not.toContain(b.user.id);
    expect((await preview(b.pb, token)).rooms.map((r) => r.id)).toEqual([p2.id]);
    // Taken out of both: the link has nothing for them.
    await a.pb.collection("rooms").update(p2.id, { members: [a.user.id] });
    expect(await status(join(b, token))).toBe(404);
    // Added back by hand: it lets them in again.
    await addMembers(a, "g", [b.user.id]);
    await a.pb.collection("rooms").update(p1.id, { members: [a.user.id] });
    await a.pb.collection("rooms").update(p2.id, { members: [a.user.id] });
    await a.pb.collection("rooms").update(p1.id, { members: [a.user.id, b.user.id] });
    expect((await join(b, token)).rooms).toEqual([p1.id]);
  });

  it("adds people to every private room of the group at once", async () => {
    const a = await newUser();
    const b = await newUser();
    const c = await newUser();
    const p1 = await privateRoom(a, [b.user.id]);
    const p2 = await privateRoom(a);
    const pub = await newRoom(a);
    await put(a, [{ id: "g", name: "", rooms: [p1.id, p2.id, pub.id] }]);
    const res = await addMembers(a, "g", [b.user.id, c.user.id]);
    expect(res.rooms.sort()).toEqual([p1.id, p2.id].sort());
    expect(res.added[b.user.id]).toEqual([p2.id]);
    expect(res.added[c.user.id]?.sort()).toEqual([p1.id, p2.id].sort());
    expect(await membersOf(a, p2.id)).toEqual(expect.arrayContaining([b.user.id, c.user.id]));
    for (const bad of [[], "x", ["nope"], [`${"z".repeat(15)}`]]) expect(await status(addMembers(a, "g", bad))).toBe(400);
    expect(await status(addMembers(b, "g", [c.user.id]))).toBe(404);
  });
});
