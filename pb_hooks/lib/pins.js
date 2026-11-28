/// <reference path="../../types/pocketbase.d.ts" />
// Pinned messages (DESIGN.md §45): POST /api/chat/pins pins or unpins a message in its room. The pins live on the room
// (`rooms.pins`), newest first, so they reach clients with it: the room list, realtime room updates and the room cache
// need nothing new. A pin keeps the start of its message's text, so the pin bar shows it without loading the message;
// the messages hooks keep that up to date (edits) and drop the pin when the message goes (deletes).

const { accessOf, sees, viewerOf } = require(`${__hooks}/lib/access.js`);
const { isService } = require(`${__hooks}/lib/messages.js`);
const { isDm } = require(`${__hooks}/lib/rooms.js`);

/** Most pins a room keeps. */
const MAX_PINS = 20;
/** How much of a message's text a pin keeps (characters). */
const PIN_TEXT = 200;

/**
 * @typedef {{ message: string, by: string, at: string, text: string }} Pin
 */

/**
 * @param {string} field
 * @param {string} message
 */
const badRequest = (field, message) =>
  new BadRequestError("Failed to update the pin.", { [field]: new ValidationError("validation_invalid_value", message) });

/**
 * A room's pins, newest first. Anything malformed is dropped.
 * @param {core.Record} room
 * @returns {Pin[]}
 */
function pinsOf(room) {
  /** @type {unknown} */
  let raw;
  try {
    raw = JSON.parse(room.getString("pins") || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && typeof p.message === "string" && p.message)
    .map((p) => ({
      message: p.message,
      by: typeof p.by === "string" ? p.by : "",
      at: typeof p.at === "string" ? p.at : "",
      text: typeof p.text === "string" ? p.text : "",
    }));
}

/**
 * The start of a message's text, on one line, as a pin keeps it.
 * @param {string} text
 */
function pinText(text) {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= PIN_TEXT) return line;
  // Not between the two halves of an emoji (a surrogate pair), which would be stored as "�".
  let end = PIN_TEXT - 1;
  const last = line.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return `${line.slice(0, end)}…`;
}

/**
 * May `user` pin and unpin messages in `room`? Either member of a DM; in any other room its creator or a moderator
 * (as for its access and archiving, §36). Never in an archived room: it is read-only.
 * @param {core.Record} room
 * @param {core.Record | null | undefined} user
 */
function canPin(room, user) {
  if (!user || room.getBool("archived")) return false;
  if (isDm(room)) return room.getStringSlice("members").includes(user.id);
  const { canManage } = require(`${__hooks}/lib/moderation.js`);
  return canManage(room, user);
}

/**
 * `list` with `message` pinned (`on`, first, `text` its text) or unpinned; null when that changes nothing.
 * @param {Pin[]} list
 * @param {string} message
 * @param {boolean} on
 * @param {{ by: string, at: string, text: string }} pin
 * @returns {Pin[] | null}
 */
function setPin(list, message, on, pin) {
  const has = list.some((p) => p.message === message);
  if (has === on) return null;
  if (!on) return list.filter((p) => p.message !== message);
  return [{ message, ...pin }, ...list];
}

/**
 * POST /api/chat/pins { message, pin } → the room, as GET /api/collections/rooms/records/:id answers it (the same
 * ?expand and ?fields apply): `message` is pinned in its room (`pin: true`) or not (`pin: false`). Idempotent, so a
 * retry or a double click can't flip it back. Only on messages the caller can see, that aren't deleted, in rooms they
 * may pin in (canPin).
 * @param {core.RequestEvent} e
 */
function pin(e) {
  const me = e.auth;
  if (!me) throw new UnauthorizedError("The request requires a logged-in user.");
  const info = e.requestInfo();
  const body = /** @type {Record<string, unknown>} */ (info.body);
  const id = typeof body.message === "string" ? body.message : "";
  const on = body.pin;
  if (typeof on !== "boolean") throw badRequest("pin", "Must be true or false.");

  // Someone else's DM gets the same answer as a message that doesn't exist.
  const notFound = () => new NotFoundError("The message doesn't exist.");
  let msg;
  try {
    msg = e.app.findRecordById("messages", id);
  } catch {
    throw notFound();
  }
  /** @type {core.Record} */
  let room;
  try {
    room = e.app.findRecordById("rooms", msg.getString("room"));
  } catch {
    throw notFound();
  }
  if (!sees(viewerOf(me), accessOf(room))) throw notFound();
  if (room.getBool("archived")) throw badRequest("message", "This room is archived and read-only.");
  if (!canPin(room, me)) throw new ForbiddenError("Only the room's creator or a moderator can pin messages here.");
  if (on && isService(msg)) throw badRequest("message", "Service messages can't be pinned.");

  // Read and write in one transaction: two people pinning at once both count. (Errors are thrown after it, so they
  // keep their status.)
  let problem = "";
  e.app.runInTransaction((tx) => {
    const m = tx.findRecordById("messages", id);
    const r = tx.findRecordById("rooms", m.getString("room"));
    room = r;
    if (on && m.getBool("deleted")) problem = "That message was deleted.";
    if (problem) return;
    const list = pinsOf(r);
    if (on && list.length >= MAX_PINS && !list.some((p) => p.message === id)) {
      problem = `A room can have at most ${MAX_PINS} pinned messages. Unpin one first.`;
      return;
    }
    const next = setPin(list, id, on, { by: me.id, at: new Date().toISOString(), text: pinText(m.getString("text")) });
    if (!next) return;
    r.set("pins", next);
    tx.save(r);
  });
  if (problem) throw badRequest("message", problem);
  $apis.enrichRecord(e, room);
  return e.json(200, room);
}

/**
 * After a message was saved (messages onRecordUpdate): a deleted one is unpinned, and an edited one's pin shows its
 * new text. Nothing to do for a message that isn't pinned (most saves: one read of its room).
 * @param {core.App} app
 * @param {core.Record} rec
 */
function messageChanged(app, rec) {
  const deleted = rec.getBool("deleted");
  const edited = rec.getString("text") !== rec.original().getString("text");
  if (!deleted && !edited) return;
  dropOrRefresh(app, rec.getString("room"), rec.id, deleted ? null : pinText(rec.getString("text")));
}

/**
 * A message deleted for good (messages onRecordDelete): unpinned.
 * @param {core.App} app
 * @param {core.Record} rec
 */
function messageDeleted(app, rec) {
  dropOrRefresh(app, rec.getString("room"), rec.id, null);
}

/**
 * Unpin `message` from its room (`text` null), or give its pin `text`.
 * @param {core.App} app
 * @param {string} roomId
 * @param {string} message
 * @param {string | null} text
 */
function dropOrRefresh(app, roomId, message, text) {
  let room;
  try {
    room = app.findRecordById("rooms", roomId);
  } catch {
    return; // the room is going too
  }
  const list = pinsOf(room);
  const at = list.findIndex((p) => p.message === message);
  if (at < 0) return;
  const pinned = list[at];
  if (text !== null && pinned && pinned.text === text) return;
  const next = text === null ? list.filter((_, i) => i !== at) : list.map((p, i) => (i === at ? { ...p, text } : p));
  room.set("pins", next);
  app.save(room);
}

module.exports = { MAX_PINS, PIN_TEXT, canPin, messageChanged, messageDeleted, pin, pinText, pinsOf, setPin };
