/// <reference path="../../types/pocketbase.d.ts" />
// What linked instances (DESIGN.md §33) do on the core collections' saves: a Feature (lib/features.js), run while this
// server has any peer (config.js inUse). It reads a record as it was, lets the save go on, then queues what a peer needs to
// hear, in the save's transaction.

const people = () => require(`${__hooks}/federation/people.js`);
const rooms = () => require(`${__hooks}/federation/rooms.js`);
const messages = () => require(`${__hooks}/federation/messages.js`);

/** @type {import("../lib/features.js").Feature} */
const feature = {
  // Names ending in a peer's label are its people's.
  userRequest: (e) => people().refuseLabelName(e),

  // A changed profile goes to the peers that know it.
  userUpdating(rec) {
    const was = people().profileKey(rec.original());
    return (app, saved) => people().userChanged(app, saved, was);
  },

  // A shared room's members (§33.5): checked against what each side may change, and sent once saved.
  roomUpdateRequest(e) {
    rooms().checkHomeMembers(e);
    const mirror = require(`${__hooks}/federation/mirror.js`);
    const members = mirror.checkMirrorEdit(e);
    return members ? (app, saved) => mirror.sendMembers(app, saved, members) : undefined;
  },

  // A DM opened with someone on a peer is shared with it.
  roomCreated: (app, rec) => rooms().roomCreated(app, rec),

  // A home room's changes go to its mirrors.
  roomUpdating(rec) {
    const was = rooms().stateOf(rec.original());
    return (app, saved) => rooms().roomChanged(app, saved, was);
  },

  roomDeleting(app, rec) {
    const peers = rooms().peersToTell(app, rec);
    return (then, gone) => rooms().tellDeleted(then, gone, peers);
  },

  // A peer's message names the people itself: its text's "@handle"s are the peer's, not ours.
  messageNamesMentions: (app, rec) => messages().isFromPeer(app, rec),

  messageCreated: (tx, rec) => messages().messageCreated(tx, rec),

  // Messages in shared rooms (§33.5): what it was, and a mirror's message changed only as its home allows.
  messageUpdating(app, rec) {
    const m = messages();
    const was = m.before(rec);
    m.checkMirrorChange(app, rec);
    return (then, saved) => m.messageChanged(then, saved, was);
  },
};

module.exports = feature;
