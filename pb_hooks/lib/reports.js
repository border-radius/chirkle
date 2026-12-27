/// <reference path="../../types/pocketbase.d.ts" />
// Reported messages (DESIGN.md §49): anyone who can see a message that isn't theirs reports it to the moderators, with
// a reason (POST /api/chat/reports). Each person's report is a row of `reports`, with a copy of what the message said;
// every moderator gets one "report" row in their "Mentions & replies" inbox (lib/inbox.js) for the message, however
// many people report it: each new report moves it to the top again, as new, with its reporter as the actor. The list
// says how many people reported it and why. A moderator dismisses a message's reports (POST /api/chat/reports/dismiss):
// they are kept, marked dismissed, and every moderator's row goes; deleting the message takes the rows too (lib/inbox.js
// messageChanged). Moderators can't open a DM, so a DM's reports show its copy.

const { accessOf, sees, viewerOf } = require(`${__hooks}/lib/access.js`);

const REASONS = ["spam", "abuse", "other"];
/** How much of the message a report keeps (characters, its "…" too: reports.text max). */
const COPY = 400;

/**
 * @param {string} what
 * @param {string} field
 * @param {string} message
 */
const badRequest = (what, field, message) =>
  new BadRequestError(what, { [field]: new ValidationError("validation_invalid_value", message) });

/**
 * What a report keeps of a message: its text (a forward's, its original's) cut to COPY characters, and how many files
 * it has.
 * @param {core.App} app
 * @param {core.Record} msg
 */
function copyOf(app, msg) {
  let src = msg;
  if (msg.getString("forward_of")) {
    try {
      src = app.findRecordById("messages", msg.getString("forward_of"));
    } catch {
      return { text: "", files: 0 };
    }
  }
  const chars = [...src.getString("text")];
  return {
    text: chars.length > COPY ? `${chars.slice(0, COPY - 1).join("")}…` : chars.join(""),
    files: src.getStringSlice("files").length,
  };
}

/**
 * The moderators who get a row for a report: ticked moderator and not banned (lib/inbox.js add leaves out stand-ins).
 * @param {core.App} app
 * @returns {string[]}
 */
function moderators(app) {
  const rows = arrayOf(new DynamicModel({ id: "" }));
  app.db().newQuery("SELECT id FROM users WHERE moderator = TRUE AND banned = FALSE").all(rows);
  return rows.map((r) => r.id);
}

/**
 * Every moderator's row for `msg` now names `reporter` and is new: the old one goes (its apps hear it go) and a new one
 * comes (they hear it come). Not the reporter's own (lib/inbox.js add).
 * @param {core.App} app
 * @param {core.Record} msg
 * @param {string} reporter
 */
function tellModerators(app, msg, reporter) {
  const { add } = require(`${__hooks}/lib/inbox.js`);
  for (const row of app.findRecordsByFilter("inbox", "message = {:m} && kind = 'report'", "", 0, 0, { m: msg.id })) {
    if (row) app.delete(row);
  }
  for (const user of moderators(app)) add(app, { user, kind: "report", message: msg, actor: reporter });
}

/**
 * POST /api/chat/reports { message, reason } → { message, reason }: the caller reports a message they can see to the
 * moderators, for `reason` (spam, abuse or other). Not their own, a service message or a deleted one. Reporting it again
 * changes the reason, and tells no one again; after its reports were dismissed, it counts anew.
 * @param {core.RequestEvent} e
 */
function report(e) {
  const me = e.auth;
  if (!me) throw new UnauthorizedError("The request requires a logged-in user.");
  const what = "Failed to report the message.";
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});
  const id = typeof body.message === "string" ? body.message : "";
  const reason = typeof body.reason === "string" ? body.reason : "";
  if (!REASONS.includes(reason)) throw badRequest(what, "reason", `Must be one of ${REASONS.join(", ")}.`);

  // A message in a room the caller can't see gets the same answer as one that doesn't exist.
  const notFound = () => new NotFoundError("The message doesn't exist.");
  let msg;
  let room;
  try {
    msg = e.app.findRecordById("messages", id);
    room = e.app.findRecordById("rooms", msg.getString("room"));
  } catch {
    throw notFound();
  }
  if (!sees(viewerOf(me), accessOf(room))) throw notFound();
  if (msg.getBool("deleted")) throw badRequest(what, "message", "That message was deleted.");
  const { isService } = require(`${__hooks}/lib/messages.js`);
  if (isService(msg) || !msg.getString("author")) throw badRequest(what, "message", "Service messages can't be reported.");
  if (msg.getString("author") === me.id) throw badRequest(what, "message", "You can't report your own message.");

  e.app.runInTransaction((tx) => {
    const m = tx.findRecordById("messages", id);
    /** @type {core.Record | null} */
    let row = null;
    try {
      row = tx.findFirstRecordByFilter("reports", "message = {:m} && reporter = {:r}", { m: id, r: me.id });
    } catch {
      row = null;
    }
    const fresh = !row || row.getBool("dismissed");
    if (!fresh && row && row.getString("reason") === reason) return;
    if (!row) {
      row = new Record(tx.findCollectionByNameOrId("reports"));
      row.set("message", id);
      row.set("room", m.getString("room"));
      row.set("reporter", me.id);
    }
    const copy = copyOf(tx, m);
    row.set("reason", reason);
    row.set("text", copy.text);
    row.set("files", copy.files);
    row.set("dismissed", false);
    tx.save(row);
    if (fresh) tellModerators(tx, m, me.id);
  });
  return e.json(200, { message: id, reason });
}

/**
 * POST /api/chat/reports/dismiss { message } → { message, dismissed }: a moderator has looked at a reported message and
 * leaves it be. Its reports are marked dismissed (`dismissed`: how many) and every moderator's inbox row for it goes.
 * @param {core.RequestEvent} e
 */
function dismiss(e) {
  const me = e.auth;
  const { isModerator } = require(`${__hooks}/lib/moderation.js`);
  if (!isModerator(me)) throw new ForbiddenError("Only moderators can dismiss reports.");
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});
  const id = typeof body.message === "string" ? body.message : "";
  if (!id) throw badRequest("Failed to dismiss the reports.", "message", "Say which message.");
  let n = 0;
  e.app.runInTransaction((tx) => {
    for (const row of tx.findRecordsByFilter("reports", "message = {:m} && dismissed = false", "", 0, 0, { m: id })) {
      if (!row) continue;
      row.set("dismissed", true);
      tx.save(row);
      n++;
    }
    for (const row of tx.findRecordsByFilter("inbox", "message = {:m} && kind = 'report'", "", 0, 0, { m: id })) {
      if (row) tx.delete(row);
    }
  });
  return e.json(200, { message: id, dismissed: n });
}

/**
 * What an inbox "report" row says of its message's reports that aren't dismissed (lib/inbox.js list): how many people,
 * how many for each reason, and the newest report's copy of the message. null when there are none.
 * @param {core.App} app
 * @param {string} messageId
 */
function summary(app, messageId) {
  const rows = arrayOf(new DynamicModel({ reason: "", text: "", files: 0, updated: "" }));
  app
    .db()
    .newQuery("SELECT reason, text, files, updated FROM reports WHERE message = {:m} AND dismissed = FALSE ORDER BY updated DESC, id DESC")
    .bind({ m: messageId })
    .all(rows);
  if (!rows.length) return null;
  /** @type {Record<string, number>} */
  const reasons = { spam: 0, abuse: 0, other: 0 };
  for (const r of rows) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  return { count: rows.length, reasons, text: rows[0].text, files: rows[0].files };
}

module.exports = { REASONS, report, dismiss, summary, moderators };
