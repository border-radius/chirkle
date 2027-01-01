/// <reference path="../../types/pocketbase.d.ts" />
// The optional features that act on the core collections' saves: linked instances (§33, federation/) and the Telegram
// bridge (§26, telegram/). This file alone knows which there are. main.pb.js registers every hook on messages, rooms and
// users and says when each step comes; what a feature does then is in its hooks.js, a Feature: any of the steps below.
// The core (lib/, main.pb.js) never requires a feature's modules, and features don't require each other's
// (tests/unit/build/hooks.test.ts); features require the core's as they need.
//
// Order: before a save the federation first, then the core, or Telegram (a message's update is checked before them all, in
// Go: server/messages.go); after it, the other way round. A step that has something to do once the record is saved returns
// it (After): `run` collects those, and its caller runs them with `done`.
//
// Each feature's own collections (fed_*, tg_*), routes and worker stay in its .pb.js file.

/**
 * What is left to do once the record is saved.
 * @typedef {(app: core.App, rec: core.Record) => void} After
 */

/**
 * @typedef {object} Feature
 * @property {(e: core.RecordRequestEvent) => void} [userRequest] users create or update request: refuse a name
 * @property {(rec: core.Record) => After} [userUpdating] users update, before the core's part
 * @property {(e: core.RecordRequestEvent) => After | undefined} [roomUpdateRequest] rooms update request, before the core's part
 * @property {(app: core.App, rec: core.Record) => void} [roomCreated] rooms create, saved
 * @property {(rec: core.Record) => After} [roomUpdating] rooms update, before the core's part
 * @property {(app: core.App, rec: core.Record) => After} [roomDeleting] rooms delete, before it
 * @property {(app: core.App, rec: core.Record) => boolean} [messageNamesMentions] does this save itself say whom the message
 *   mentions (§41)? The core then doesn't look for them in its text
 * @property {(tx: core.App, rec: core.Record) => void} [messageCreated] messages create, saved, in the save's transaction
 * @property {(app: core.App, rec: core.Record) => After} [messageUpdating] messages update, before the core's part: may refuse it
 * @property {(app: core.App, rec: core.Record, files: string[]) => After | undefined} [messageSaving] messages update, the record as it
 *   is about to be saved. `files`: what a delete or a replacing of its attachments takes away (stored names)
 */

/**
 * The features that are on, in order.
 * @param {core.App} app
 * @returns {Feature[]}
 */
function active(app) {
  const on = [];
  if (require(`${__hooks}/federation/config.js`).inUse(app)) on.push(require(`${__hooks}/federation/hooks.js`));
  if ($os.getenv("TELEGRAM_BOT_TOKEN").trim()) on.push(require(`${__hooks}/telegram/hooks.js`));
  return on;
}

/**
 * Run a step of each feature that has it, in order. One before a save: `done` is then called once it is saved.
 * @param {Feature[]} features
 * @param {Exclude<keyof Feature, "messageNamesMentions" | "roomCreated" | "messageCreated">} step
 * @param {...any} args the step's
 * @returns {{ done: After }}
 */
function run(features, step, ...args) {
  /** @type {After[]} */
  const after = [];
  for (const f of features) {
    const fn = /** @type {((...args: any[]) => After | undefined | void) | undefined} */ (f[step]);
    const then = fn?.(...args);
    if (then) after.unshift(then);
  }
  return {
    done(app, rec) {
      for (const then of after) then(app, rec);
    },
  };
}

/**
 * Tell the features of a new record, once it is saved: the last of them first.
 * @param {Feature[]} features
 * @param {"roomCreated" | "messageCreated"} step
 * @param {core.App} app
 * @param {core.Record} rec
 */
function tell(features, step, app, rec) {
  for (const f of [...features].reverse()) f[step]?.(app, rec);
}

/**
 * Does the save of this message say itself whom it mentions?
 * @param {Feature[]} features
 * @param {core.App} app
 * @param {core.Record} rec
 */
const namesMentions = (features, app, rec) => features.some((f) => !!f.messageNamesMentions?.(app, rec));

module.exports = { active, run, tell, namesMentions };
