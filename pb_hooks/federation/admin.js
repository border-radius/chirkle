/// <reference path="../../types/pocketbase.d.ts" />
// Pairing from the app's Site settings (DESIGN.md §50.4): the fed_peers rows for an admin (§50), who isn't a superuser and
// can't reach the collection. Each route does what the admin UI's create, update or delete of a row does, by the same
// functions (federation/peers.js), so the rules are the same. The secret and the code never leave the server.

const { fieldError } = require(`${__hooks}/lib/records.js`);
const { requireAdmin } = require(`${__hooks}/lib/site.js`);
const { peerById } = require(`${__hooks}/federation/config.js`);
const peers = require(`${__hooks}/federation/peers.js`);

/** @param {core.Record} p */
const shown = (p) => ({
  id: p.id,
  origin: p.getString("origin"),
  name: p.getString("name"),
  label: p.getString("label"),
  status: p.getString("status"),
  dms: p.getBool("dms"),
  last_ok: p.getString("last_ok"),
  last_error: p.getString("last_error"),
});

/** @param {core.RequestEvent} e */
function peerInPath(e) {
  const peer = peerById(e.app, e.request?.pathValue("id") ?? "");
  if (!peer) throw new NotFoundError("That server isn't listed any more.");
  return peer;
}

/**
 * Set the label and `dms` as sent.
 * @param {core.Record} rec
 * @param {Record<string, unknown>} body
 */
function fill(rec, body) {
  if (body.label !== undefined) rec.set("label", typeof body.label === "string" ? body.label : "");
  if (body.dms === undefined) return;
  if (typeof body.dms !== "boolean") throw fieldError("dms", "Must be true or false.");
  rec.set("dms", body.dms);
}

/** What peers.js reads of a record request. @param {core.RequestEvent} e @param {core.Record} record */
const asRecordEvent = (e, record) => /** @type {core.RecordRequestEvent} */ (/** @type {unknown} */ ({ app: e.app, record }));

/** @param {core.RequestEvent} e */
const bodyOf = (e) => /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});

/** GET /api/chat/peers → { peers }: oldest first. @param {core.RequestEvent} e */
function list(e) {
  requireAdmin(e);
  const rows = e.app.findRecordsByFilter("fed_peers", "", "created", 0, 0);
  return e.json(200, { peers: rows.filter((p) => !!p).map((p) => shown(/** @type {core.Record} */ (p))) });
}

/**
 * POST /api/chat/peers { origin, label, dms? } → the peer: ask that server to pair (§33.3, step 1).
 * @param {core.RequestEvent} e
 */
function ask(e) {
  requireAdmin(e);
  const body = bodyOf(e);
  const rec = new Record(e.app.findCollectionByNameOrId("fed_peers"));
  rec.set("origin", typeof body.origin === "string" ? body.origin.trim() : "");
  fill(rec, body);
  peers.beforePeerCreate(asRecordEvent(e, rec));
  e.app.save(rec);
  return e.json(200, shown(rec));
}

/**
 * PATCH /api/chat/peers/{id} { label?, dms?, status? } → the peer. `status` "active" accepts a request (§33.3, step 3).
 * @param {core.RequestEvent} e
 */
function change(e) {
  requireAdmin(e);
  const rec = peerInPath(e);
  const body = bodyOf(e);
  fill(rec, body);
  if (body.status !== undefined) {
    if (body.status !== "active" && body.status !== "suspended") throw fieldError("status", "Must be active or suspended.");
    rec.set("status", body.status);
  }
  const changed = peers.beforePeerEdit(asRecordEvent(e, rec));
  e.app.save(rec);
  peers.afterPeerEdit(e.app, rec, changed);
  return e.json(200, shown(rec));
}

/** DELETE /api/chat/peers/{id}: unpair (§33.7), decline a request, or withdraw one. @param {core.RequestEvent} e */
function remove(e) {
  requireAdmin(e);
  const rec = peerInPath(e);
  peers.beforePeerDelete(e.app, rec);
  e.app.delete(rec);
  return e.noContent(204);
}

module.exports = { list, ask, change, remove };
