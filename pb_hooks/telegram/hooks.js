/// <reference path="../../types/pocketbase.d.ts" />
// What the Telegram bridge (DESIGN.md §26) does on the core collections' saves: a Feature (lib/features.js), run while
// TELEGRAM_BOT_TOKEN is set. What it queues, the worker sends.

const outbound = () => require(`${__hooks}/telegram/outbound.js`);

/** @type {import("../lib/features.js").Feature} */
const feature = {
  // Names ending in "(TG)" are the stand-ins'.
  userRequest: (e) => require(`${__hooks}/telegram/people.js`).refuseStandInName(e),

  messageCreated: (tx, rec) => outbound().queueCreate(tx, rec),

  // Compared as it is about to be saved: the core's part may have changed it (a delete, reactions kept).
  messageSaving(app, rec, files) {
    const change = outbound().changeOf(app, rec);
    return change ? (then, saved) => outbound().queueUpdate(then, saved, change, files) : undefined;
  },
};

module.exports = feature;
