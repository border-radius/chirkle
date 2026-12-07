/// <reference path="../../types/pocketbase.d.ts" />
// Room groups (DESIGN.md §47): each person's own groups of rooms, kept in `room_groups` (one row each, migration 62).
// A group of yours can be invited to as a whole: a link (/join/<token>, in `group_invites`) that adds whoever opens it
// to every private room of the group you may invite to, or people you pick added to all of them at once. Which rooms
// those are is worked out when it is used, from the group as it is then and what you may manage then (§44's rules for
// each room: its creator or a moderator, private, not archived, not another instance's).

const { MAX_MEMBERS, accessOf, sees, viewerOf } = require(`${__hooks}/lib/access.js`);
const { isDm } = require(`${__hooks}/lib/rooms.js`);
const { tidy } = require(`${__hooks}/lib/text.js`);

const MAX_GROUPS = 50;
const MAX_NAME = 60;
/** Room ids in all of someone's groups together. */
const MAX_ROOMS = 2000;
/** People added in one call. */
const MAX_PEOPLE = 50;
const GROUP_ID = /^[A-Za-z0-9]{1,24}$/;
const ROOM_ID = /^[a-z0-9]{15}$/;
/** As room links (§44): the choices the clients offer, in days. */
const DAYS = [1, 7, 30];
const DEFAULT_DAYS = 7;
const TOKEN_LENGTH = 24;
const GONE = "This invite link has expired or was revoked.";

/** @typedef {{ id: string, name: string, rooms: string[], folded: boolean }} Group */

/** @param {number} ms */
const dbDate = (ms) => new Date(ms).toISOString().replace("T", " ");
/** @param {string} s */
const msOf = (s) => Date.parse(s.replace(" ", "T"));

/** @param {string} field @param {string} message */
const bad = (field, message) =>
  new BadRequestError("Failed to save your groups.", { [field]: new ValidationError("validation_invalid_value", message) });

/** @param {core.RequestEvent} e */
function me(e) {
  if (!e.auth || e.auth.isSuperuser()) throw new UnauthorizedError("The request requires a logged-in user.");
  return e.auth;
}

/**
 * A JSON field's value (it reads as its raw text).
 * @param {core.Record} rec
 * @param {string} field
 */
function jsonOf(rec, field) {
  try {
    return JSON.parse(rec.getString(field) || "null");
  } catch {
    return null;
  }
}

/** @param {core.App} app @param {string} user */
function rowOf(app, user) {
  try {
    return app.findFirstRecordByFilter("room_groups", "user = {:u}", { u: user });
  } catch {
    return null;
  }
}

/**
 * Someone's groups, as stored (already checked when saved).
 * @param {core.App} app
 * @param {string} user
 * @returns {Group[]}
 */
function groupsOf(app, user) {
  const row = rowOf(app, user);
  const v = row ? jsonOf(row, "groups") : null;
  return Array.isArray(v) ? v : [];
}

/**
 * Check and tidy what a client sends: names cleaned (empty is fine: "Untitled"), a room in only its first group.
 * Throws a 400 saying what is wrong.
 * @param {unknown} v
 * @returns {Group[]}
 */
function cleanGroups(v) {
  if (!Array.isArray(v)) throw bad("groups", "Must be a list of groups.");
  if (v.length > MAX_GROUPS) throw bad("groups", `You can have at most ${MAX_GROUPS} groups.`);
  const ids = new Set();
  const seen = new Set();
  /** @type {Group[]} */
  const out = [];
  for (const g of v) {
    if (!g || typeof g !== "object") throw bad("groups", "Each group must be an object.");
    const { id, name, rooms, folded } = /** @type {Record<string, unknown>} */ (g);
    if (typeof id !== "string" || !GROUP_ID.test(id)) throw bad("groups", "A group's id must be 1 to 24 letters or digits.");
    if (ids.has(id)) throw bad("groups", "Two groups have the same id.");
    ids.add(id);
    if (name !== undefined && typeof name !== "string") throw bad("groups", "A group's name must be text.");
    const clean = tidy(name ?? "");
    if ([...clean].length > MAX_NAME) throw bad("groups", `A group's name can be at most ${MAX_NAME} characters.`);
    if (folded !== undefined && typeof folded !== "boolean") throw bad("groups", "folded must be true or false.");
    if (!Array.isArray(rooms)) throw bad("groups", "A group's rooms must be a list.");
    /** @type {string[]} */
    const kept = [];
    for (const r of rooms) {
      if (typeof r !== "string" || !ROOM_ID.test(r)) throw bad("groups", "A room id is not valid.");
      if (seen.has(r)) continue;
      seen.add(r);
      kept.push(r);
    }
    if (seen.size > MAX_ROOMS) throw bad("groups", `Your groups can hold at most ${MAX_ROOMS} rooms.`);
    out.push({ id, name: clean, rooms: kept, folded: folded === true });
  }
  return out;
}

/**
 * GET /api/chat/groups → { groups }: your groups, in their order (none at first).
 * @param {core.RequestEvent} e
 */
function list(e) {
  return e.json(200, { groups: groupsOf(e.app, me(e).id) });
}

/**
 * PUT /api/chat/groups { groups } → { groups }: replace your groups (as they are tidied). The row is read live by your
 * other tabs. A group gone takes its invite link with it.
 * @param {core.RequestEvent} e
 */
function save(e) {
  const user = me(e);
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});
  const groups = cleanGroups(body.groups);
  e.app.runInTransaction((tx) => {
    let row = rowOf(tx, user.id);
    if (!row) {
      row = new Record(tx.findCollectionByNameOrId("room_groups"));
      row.set("user", user.id);
    }
    row.set("groups", groups);
    tx.save(row);
    const ids = new Set(groups.map((g) => g.id));
    for (const inv of tx.findRecordsByFilter("group_invites", "user = {:u}", "", 0, 0, { u: user.id })) {
      if (inv && !ids.has(inv.getString("group_id"))) tx.delete(inv);
    }
  });
  return e.json(200, { groups });
}

/**
 * The rooms of `group` (of `user`) that `user` may invite people to now, and how many rooms the group has that they
 * can see (so a client can say "You can invite to 2 of 3 rooms").
 * @param {core.App} app
 * @param {core.Record} user
 * @param {Group} group
 */
function invitable(app, user, group) {
  const { canManage } = require(`${__hooks}/lib/moderation.js`);
  /** @type {core.Record[]} */
  const rooms = [];
  let total = 0;
  for (const id of group.rooms) {
    let room;
    try {
      room = app.findRecordById("rooms", id);
    } catch {
      continue;
    }
    if (isDm(room) || !sees(viewerOf(user), accessOf(room))) continue;
    total++;
    if (room.getString("visibility") !== "private" || room.getBool("archived") || room.getString("peer")) continue;
    if (!canManage(room, user)) continue;
    rooms.push(room);
  }
  return { rooms, total };
}

/**
 * The path's group, of whoever asks. 404 when they have none by that id.
 * @param {core.RequestEvent} e
 */
function ownGroup(e) {
  const user = me(e);
  const id = e.request?.pathValue("group") ?? "";
  const group = groupsOf(e.app, user.id).find((g) => g.id === id);
  if (!group) throw new NotFoundError("You have no such group.");
  return { user, group };
}

/** @param {core.App} app @param {string} user @param {string} group */
function inviteOf(app, user, group) {
  try {
    return app.findFirstRecordByFilter("group_invites", "user = {:u} && group_id = {:g}", { u: user, g: group });
  } catch {
    return null;
  }
}

/** @param {core.Record} inv @param {number} [now] */
const expired = (inv, now = Date.now()) => msOf(inv.getString("expires")) <= now;

/**
 * Who was taken out of which room while a group's link worked: "user/room" pairs. The link doesn't put them back in
 * that room (as a room's own link, QA BUG-280); its other rooms it still does.
 * @param {core.Record} inv
 * @returns {string[]}
 */
function barredOf(inv) {
  const v = jsonOf(inv, "barred");
  return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
}

/**
 * What the group's invite routes answer: its working link (or null), the rooms it joins and how many the group has.
 * @param {core.Record | null} inv
 * @param {{ rooms: core.Record[], total: number }} can
 */
function answer(inv, can) {
  return {
    invite:
      inv && !expired(inv)
        ? { token: inv.getString("token"), created: inv.getString("created"), expires: inv.getString("expires"), uses: inv.getInt("uses") }
        : null,
    rooms: can.rooms.map((r) => r.id),
    total: can.total,
  };
}

/**
 * GET /api/chat/groups/{group}/invite → { invite: { token, created, expires, uses } | null, rooms, total }.
 * @param {core.RequestEvent} e
 */
function getInvite(e) {
  const { user, group } = ownGroup(e);
  return e.json(200, answer(inviteOf(e.app, user.id, group.id), invitable(e.app, user, group)));
}

/**
 * POST /api/chat/groups/{group}/invite { days: 1 | 7 | 30 } → a new link (as GET answers), replacing the group's last.
 * 400 when there is no room in the group you may invite to.
 * @param {core.RequestEvent} e
 */
function makeInvite(e) {
  const { user, group } = ownGroup(e);
  const can = invitable(e.app, user, group);
  if (can.rooms.length === 0) throw new BadRequestError("None of this group's rooms is a private room you can invite people to.");
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});
  const days = body.days === undefined || body.days === null ? DEFAULT_DAYS : body.days;
  if (typeof days !== "number" || !DAYS.includes(days)) {
    throw new BadRequestError("Failed to make the invite link.", {
      days: new ValidationError("validation_invalid_value", `A link works for ${DAYS.join(", ")} days.`),
    });
  }
  /** @type {core.Record | null} */
  let made = null;
  e.app.runInTransaction((tx) => {
    const old = inviteOf(tx, user.id, group.id);
    if (old) tx.delete(old);
    const inv = new Record(tx.findCollectionByNameOrId("group_invites"));
    inv.set("user", user.id);
    inv.set("group_id", group.id);
    inv.set("token", $security.randomString(TOKEN_LENGTH));
    inv.set("expires", dbDate(Date.now() + days * 24 * 3600_000));
    inv.set("uses", 0);
    tx.save(inv);
    made = inv;
  });
  return e.json(200, answer(made, can));
}

/**
 * DELETE /api/chat/groups/{group}/invite → 204.
 * @param {core.RequestEvent} e
 */
function revokeInvite(e) {
  const { user, group } = ownGroup(e);
  const inv = inviteOf(e.app, user.id, group.id);
  if (inv) e.app.delete(inv);
  return e.noContent(204);
}

/**
 * The working link the token names: its row, its maker, the group and the rooms it joins now. Null when it doesn't work
 * (unknown, expired, revoked, the group gone, no room left to join).
 * @param {core.App} app
 * @param {string} token
 */
function working(app, token) {
  if (typeof token !== "string" || token.length !== TOKEN_LENGTH) return null;
  let inv;
  try {
    inv = app.findFirstRecordByFilter("group_invites", "token = {:t}", { t: token });
  } catch {
    return null;
  }
  if (expired(inv)) return null;
  let owner;
  try {
    owner = app.findRecordById("users", inv.getString("user"));
  } catch {
    return null;
  }
  const group = groupsOf(app, owner.id).find((g) => g.id === inv.getString("group_id"));
  if (!group) return null;
  const { rooms } = invitable(app, owner, group);
  if (rooms.length === 0) return null;
  return { inv, owner, group, rooms };
}

/** Is `user` in the room already? @param {core.Record} room @param {string} user */
const isIn = (room, user) => room.getString("created_by") === user || room.getStringSlice("members").includes(user);

/**
 * GET /api/chat/joins/{token} → { group: { name }, rooms: [{ id, name, members }], by, expires, member }: what a
 * group's link joins, for its page (guests too, as a room's link). `member`: you are in all of them already. 404 when
 * it doesn't work.
 * @param {core.RequestEvent} e
 */
function preview(e) {
  const found = working(e.app, e.request?.pathValue("token") ?? "");
  if (!found) throw new NotFoundError(GONE);
  const { inv, owner, group, rooms } = found;
  const who = e.auth && !e.auth.isSuperuser() ? e.auth.id : "";
  const barred = barredOf(inv);
  const open = rooms.filter((r) => !who || !barred.includes(`${who}/${r.id}`));
  if (open.length === 0) throw new NotFoundError(GONE);
  return e.json(200, {
    group: { name: group.name },
    rooms: open.map((r) => ({ id: r.id, name: r.getString("name"), members: r.getStringSlice("members").length })),
    by: owner.getString("name"),
    expires: inv.getString("expires"),
    member: !!who && open.every((r) => isIn(r, who)),
  });
}

/**
 * POST /api/chat/joins/{token} → { rooms, full }: join every room the link joins (signed in). `rooms`: the ones you
 * are in now; `full`: those that had no room for you. Each room's save goes through its hooks, so its people hear of it
 * live (§23.4) and a shared room's peers are told (§33).
 * @param {core.RequestEvent} e
 */
function join(e) {
  if (!e.auth || e.auth.isSuperuser()) throw new UnauthorizedError("Log in to join the rooms.");
  const who = e.auth.id;
  const token = e.request?.pathValue("token") ?? "";
  /** @type {string[]} */
  const joined = [];
  /** @type {string[]} */
  const full = [];
  e.app.runInTransaction((tx) => {
    const found = working(tx, token);
    if (!found) throw new NotFoundError(GONE);
    const { inv, rooms } = found;
    const barred = barredOf(inv);
    const open = rooms.filter((r) => !barred.includes(`${who}/${r.id}`));
    if (open.length === 0) throw new NotFoundError(GONE);
    let added = false;
    for (const room of open) {
      if (isIn(room, who)) {
        joined.push(room.id);
        continue;
      }
      const members = room.getStringSlice("members");
      if (members.length >= MAX_MEMBERS) {
        full.push(room.id);
        continue;
      }
      room.set("members", [...members, who]);
      tx.save(room);
      joined.push(room.id);
      added = true;
    }
    if (added) {
      inv.set("uses", inv.getInt("uses") + 1);
      tx.save(inv);
    }
  });
  return e.json(200, { rooms: joined, full });
}

/**
 * POST /api/chat/groups/{group}/members { users: [id] } → { rooms, added, full }: add these people to every room of the
 * group you may invite to, all in one go. `added`: for each person, the rooms they were added to (not those they were
 * in already); `full`: rooms that had no room left for someone. Banned or deleted accounts are refused (400).
 * @param {core.RequestEvent} e
 */
function addMembers(e) {
  const { user, group } = ownGroup(e);
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});
  const users = body.users;
  const what = "Failed to add people.";
  if (!Array.isArray(users) || users.length === 0 || users.some((u) => typeof u !== "string" || !ROOM_ID.test(u))) {
    throw new BadRequestError(what, { users: new ValidationError("validation_invalid_value", "Must be a list of people's ids.") });
  }
  if (users.length > MAX_PEOPLE) {
    throw new BadRequestError(what, { users: new ValidationError("validation_invalid_value", `At most ${MAX_PEOPLE} at once.`) });
  }
  const people = [...new Set(/** @type {string[]} */ (users))];
  for (const id of people) {
    let rec;
    try {
      rec = e.app.findRecordById("users", id);
    } catch {
      throw new BadRequestError(what, { users: new ValidationError("validation_invalid_value", "Someone in the list doesn't exist.") });
    }
    if (rec.getBool("banned") || rec.getString("kind") === "deleted") {
      throw new BadRequestError(what, {
        users: new ValidationError("validation_invalid_value", `${rec.getString("name")} can't be added.`),
      });
    }
  }
  /** @type {Record<string, string[]>} */
  const added = {};
  /** @type {string[]} */
  const full = [];
  /** @type {string[]} */
  let ids = [];
  e.app.runInTransaction((tx) => {
    const { rooms } = invitable(tx, user, group);
    if (rooms.length === 0) throw new BadRequestError("None of this group's rooms is a private room you can add people to.");
    ids = rooms.map((r) => r.id);
    for (const room of rooms) {
      const members = room.getStringSlice("members");
      const next = [...members];
      for (const id of people) {
        if (isIn(room, id)) continue;
        if (next.length >= MAX_MEMBERS) {
          if (!full.includes(room.id)) full.push(room.id);
          continue;
        }
        next.push(id);
        added[id] = [...(added[id] ?? []), room.id];
      }
      if (next.length !== members.length) {
        room.set("members", next);
        tx.save(room);
        // Added back by hand: a group link of theirs no longer keeps them out (barRemoved's pairs).
        clearBarred(tx, room.id, next);
      }
    }
  });
  return e.json(200, { rooms: ids, added, full });
}

/**
 * Pairs for `room` of people who are in it again leave every group link's `barred`.
 * @param {core.App} app
 * @param {string} room
 * @param {string[]} members
 */
function clearBarred(app, room, members) {
  const now = new Set(members);
  for (const inv of app.findRecordsByFilter("group_invites", "barred ~ {:r}", "", 0, 0, { r: room })) {
    if (!inv) continue;
    const was = barredOf(inv);
    const kept = was.filter((p) => {
      const [u, r] = p.split("/");
      return !(r === room && now.has(u ?? ""));
    });
    if (kept.length !== was.length) {
      inv.set("barred", kept);
      app.save(inv);
    }
  }
}

/**
 * rooms update request (saved): whoever the request took out of a private room can't come back into it with a group's
 * link (as with the room's own link, §44.2). Added back by hand, they can again.
 * @param {core.App} app
 * @param {string[]} wasMembers
 * @param {core.Record} room
 */
function barRemoved(app, wasMembers, room) {
  if (room.getString("visibility") !== "private") return;
  const members = room.getStringSlice("members");
  const now = new Set(members);
  const gone = wasMembers.filter((u) => !now.has(u));
  if (gone.length > 0) {
    const live = app.findRecordsByFilter("group_invites", "expires > {:now}", "", 0, 0, { now: dbDate(Date.now()) });
    for (const inv of live) {
      if (!inv) continue;
      const group = groupsOf(app, inv.getString("user")).find((g) => g.id === inv.getString("group_id"));
      if (!group?.rooms.includes(room.id)) continue;
      const was = barredOf(inv);
      const next = [...new Set([...was, ...gone.map((u) => `${u}/${room.id}`)])];
      if (next.length === was.length) continue;
      inv.set("barred", next);
      app.save(inv);
    }
  }
  if (members.some((u) => !wasMembers.includes(u))) clearBarred(app, room.id, members);
}

module.exports = {
  DAYS,
  GONE,
  MAX_GROUPS,
  cleanGroups,
  list,
  save,
  getInvite,
  makeInvite,
  revokeInvite,
  preview,
  join,
  addMembers,
  barRemoved,
};
