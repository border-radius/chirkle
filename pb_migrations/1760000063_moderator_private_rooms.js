/// <reference path="../types/pocketbase.d.ts" />
// Moderators and private rooms (DESIGN.md §36.3): a moderator changes a private room only when they are in it. The
// rooms update rule let any moderator through by the `moderator` flag alone, and PocketBase checks only that rule on an
// update (not the view rule): a moderator who knew a private room's id could add themselves to it, or make it Open Air,
// and read it. A room's creator is always among its members (lib/rooms.js setMembers), so this is what they see.

const MOD_ANY_ROOM = "(@request.auth.moderator = true && @request.body.name:isset = false)";
const MOD_ROOMS_THEY_SEE =
  '(@request.auth.moderator = true && @request.body.name:isset = false && (visibility != "private" || members.id ?= @request.auth.id))';

migrate(
  (app) => {
    const rooms = app.findCollectionByNameOrId("rooms");
    const rule = rooms.updateRule ?? "";
    if (!rule.includes(MOD_ANY_ROOM)) throw new Error("rooms.updateRule has no moderator check to tighten");
    rooms.updateRule = rule.replace(MOD_ANY_ROOM, MOD_ROOMS_THEY_SEE);
    app.save(rooms);
  },
  (app) => {
    const rooms = app.findCollectionByNameOrId("rooms");
    rooms.updateRule = (rooms.updateRule ?? "").replace(MOD_ROOMS_THEY_SEE, MOD_ANY_ROOM);
    app.save(rooms);
  },
);
