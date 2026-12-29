/// <reference path="../types/pocketbase.d.ts" />
// Admins (DESIGN.md §50): `users.admin`, ticked by a superuser in the admin UI. An admin is a moderator too (saving one
// ticks `moderator`, pb_hooks/lib/users.js beforeUserSave), sees the usage statistics and changes the site settings
// (GET and PATCH /api/chat/site, pb_hooks/lib/site.js). No client sets it on a users record.

const C_NO_ADMIN = "@request.body.admin:isset = false";

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new BoolField({ name: "admin" }));
    users.createRule = `${users.createRule} && ${C_NO_ADMIN}`;
    users.updateRule = `${users.updateRule} && ${C_NO_ADMIN}`;
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("admin");
    users.createRule = (users.createRule ?? "").replace(` && ${C_NO_ADMIN}`, "");
    users.updateRule = (users.updateRule ?? "").replace(` && ${C_NO_ADMIN}`, "");
    app.save(users);
  },
);
