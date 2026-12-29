// Admins (§50): ticked by a superuser; moderators too, and they alone (with superusers) see the statistics and change
// the site settings, by GET and PATCH /api/chat/site.

import { ClientResponseError, type RecordModel } from "pocketbase";
import { afterEach, describe, expect, it } from "vitest";
import { testServer } from "../support/server.ts";
import { adminClient, client, expectRejected, newRoom, newUser, pngFile, post, status, type TestUser, uniq } from "./helpers.ts";

interface Settings {
  title: string;
  logo: string;
  invite_only: boolean;
  invite_code: string;
  no_stats: boolean;
  federation: boolean;
  min_android_version: number;
}

async function withFlag(flag: "admin" | "moderator"): Promise<TestUser> {
  const u = await newUser();
  await (await adminClient()).collection("users").update(u.user.id, { [flag]: true });
  const { record } = await u.pb.collection("users").authRefresh();
  return { ...u, user: record };
}
const read = (u: Pick<TestUser, "pb">) => u.pb.send<Settings>("/api/chat/site", {});
const change = (u: Pick<TestUser, "pb">, body: Record<string, unknown> | FormData) =>
  u.pb.send<Settings>("/api/chat/site", { method: "PATCH", body });

/** The field codes of a rejected call. */
async function codes(p: Promise<unknown>): Promise<Record<string, string>> {
  try {
    await p;
  } catch (e) {
    if (!(e instanceof ClientResponseError)) throw e;
    return Object.fromEntries(Object.entries(e.response.data ?? {}).map(([k, v]) => [k, (v as { code: string }).code]));
  }
  throw new Error("expected a rejection");
}

describe("admin flag (§50.1)", () => {
  it("only a superuser sets it: not a user on themselves, a moderator, an admin on someone else, or a signup", async () => {
    const a = await newUser();
    const m = await withFlag("moderator");
    const admin = await withFlag("admin");
    await expectRejected(a.pb.collection("users").update(a.user.id, { admin: true }));
    await expectRejected(m.pb.collection("users").update(m.user.id, { admin: true }));
    await expectRejected(admin.pb.collection("users").update(a.user.id, { admin: true }));
    const signup = { email: `${uniq()}@test.local`, password: "password-123", passwordConfirm: "password-123", name: `u-${uniq()}` };
    await expectRejected(
      client()
        .collection("users")
        .create({ ...signup, admin: true }),
    );
  });

  it("an admin is a moderator too, and stays one while they are an admin", async () => {
    const admin = await withFlag("admin");
    expect(admin.user).toMatchObject({ admin: true, moderator: true });
    const su = await adminClient();
    expect(await su.collection("users").update(admin.user.id, { moderator: false })).toMatchObject({ moderator: true });
    const a = await newUser();
    const msg = await post(a, (await newRoom(a)).id, "spam");
    const [gone] = await admin.pb.send<RecordModel[]>("/api/chat/delete", { method: "POST", body: { messages: [msg.id] } });
    expect(gone).toMatchObject({ id: msg.id, deleted: true });
    const ban = (u: TestUser, user: string) => u.pb.send("/api/chat/ban", { method: "POST", body: { user, banned: true } });
    expect(await status(ban(admin, a.user.id))).toBe(200);
    expect(await status(ban(await withFlag("moderator"), admin.user.id))).toBe(400);
  });

  it("not once the flag is taken away, nor a deleted account", async () => {
    const admin = await withFlag("admin");
    const su = await adminClient();
    await su.collection("users").update(admin.user.id, { admin: false });
    expect(await status(read(admin))).toBe(403);
    const b = await withFlag("admin");
    await b.pb.send("/api/chat/account/delete", { method: "POST", body: { password: b.password, messages: "keep" } });
    expect(await su.collection("users").getOne(b.user.id)).toMatchObject({ kind: "deleted", admin: false, moderator: false });
  });
});

describe("site settings route (§50.2)", () => {
  afterEach(async () => {
    const su = await adminClient();
    const site = await su.collection("site").getFirstListItem("", { sort: "created" });
    const clean = { title: "Chirkle", logo: null, invite_only: false, invite_code: "", no_stats: false, federation: false };
    await su.collection("site").update(site.id, { ...clean, min_android_version: 0 });
  });

  it("is for admins: not guests, other people or moderators; the record's own API stays closed", async () => {
    const admin = await withFlag("admin");
    for (const [who, code] of [
      [{ pb: client() }, 401],
      [await newUser(), 403],
      [await withFlag("moderator"), 403],
      [admin, 200],
    ] as const) {
      expect(await status(read(who))).toBe(code);
      expect(await status(change(who, { title: "Chirkle" }))).toBe(code);
    }
    const site = await admin.pb.collection("site").getFirstListItem("");
    expect(site).not.toHaveProperty("invite_code");
    expect(await status(admin.pb.collection("site").update(site.id, { title: "Mine" }))).toBe(403);
  });

  it("changes what is sent and leaves the rest", async () => {
    const admin = await withFlag("admin");
    expect(await change(admin, { title: "  Acme chat " })).toMatchObject({ title: "Acme chat", invite_only: false });
    const all = { invite_only: true, invite_code: "12345", no_stats: true, min_android_version: 58 };
    expect(await change(admin, { ...all, invite_code: " 12345 " })).toMatchObject({ title: "Acme chat", ...all });
    expect(await read(admin)).toMatchObject({ title: "Acme chat", ...all });
    const { items } = await client().collection("site").getList(1, 1);
    expect(items[0]).toMatchObject({ title: "Acme chat", invite_only: true, min_android_version: 58 });
  });

  it("uploads and removes the logo", async () => {
    const admin = await withFlag("admin");
    const form = new FormData();
    form.append("logo", pngFile("logo.png"));
    const { logo, title } = await change(admin, form);
    expect(title).toBe("Chirkle");
    const res = await fetch(testServer().url + logo);
    expect(res.headers.get("content-type")).toBe("image/png");
    const bad = new FormData();
    bad.append("logo", new File(["hi"], "logo.txt", { type: "text/plain" }));
    expect(await codes(change(admin, bad))).toEqual({ logo: "validation_invalid_mime_type" });
    expect((await read(admin)).logo).toBe(logo);
    expect((await change(admin, { logo: null })).logo).toBe("");
  });

  it("says what is wrong with a value, by field, and saves nothing", async () => {
    const admin = await withFlag("admin");
    expect(await codes(change(admin, { title: " \u200b " }))).toEqual({ title: "validation_required" });
    expect(await codes(change(admin, { title: "x".repeat(49) }))).toEqual({ title: "validation_max_text_constraint" });
    expect(await codes(change(admin, { invite_only: "yes", title: "No" }))).toEqual({ invite_only: "validation_invalid_value" });
    expect(await codes(change(admin, { min_android_version: -1 }))).toHaveProperty("min_android_version");
    // The test server's Application URL is no public address (§33.2).
    expect(await codes(change(admin, { federation: true, title: "No" }))).toHaveProperty("federation");
    expect(await read(admin)).toMatchObject({ title: "Chirkle", invite_only: false, federation: false, min_android_version: 0 });
  });
});
