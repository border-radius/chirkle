/// <reference path="../types/pocketbase.d.ts" />
// Pinned messages (DESIGN.md §45): `rooms.pins`, newest first, each { message, by, at, text }: the message's id, who
// pinned it, when, and the start of its text (kept up to date by the messages hooks, so the room's pin bar needs no
// request). Only POST /api/chat/pins changes it (lib/pins.js); no client sets it through the records API.

const C_NO_PINS = "@request.body.pins:isset = false";

migrate(
  (app) => {
    const rooms = app.findCollectionByNameOrId("rooms");
    rooms.fields.add(new JSONField({ name: "pins", maxSize: 20000 }));
    rooms.createRule = `${rooms.createRule} && ${C_NO_PINS}`;
    rooms.updateRule = `${rooms.updateRule} && ${C_NO_PINS}`;
    app.save(rooms);
  },
  (app) => {
    const rooms = app.findCollectionByNameOrId("rooms");
    rooms.fields.removeByName("pins");
    rooms.createRule = (rooms.createRule ?? "").replace(` && ${C_NO_PINS}`, "");
    rooms.updateRule = (rooms.updateRule ?? "").replace(` && ${C_NO_PINS}`, "");
    app.save(rooms);
  },
);
