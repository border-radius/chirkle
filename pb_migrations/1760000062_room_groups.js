/// <reference path="../types/pocketbase.d.ts" />
// Room groups (DESIGN.md §47): each person's own groups of rooms, shown in their sidebar above Rooms.
//
// - room_groups: one row per person, `groups` = [{ id, name, rooms, folded }] in their order. A room id is in at most
//   one group; rooms in none are in Rooms. Read by its owner (and live to their other tabs), written only by
//   PUT /api/chat/groups (pb_hooks/lib/groups.js), which checks and tidies it.
// - group_invites: a group's invite link (/join/<token>), which adds whoever opens it to every private room of the
//   group that its maker may still invite to. One per group at a time, as room_invites per room (§44). No API rules.

const GROUPS_READ = "user = @request.auth.id";
/** Saving your groups (each drag and rename), making a group's link or adding people, joining by a link. */
const G_LIMITS = [
  { label: "PUT /api/chat/groups", audience: "", duration: 60, maxRequests: 120 },
  { label: "POST /api/chat/groups/", audience: "", duration: 60, maxRequests: 20 },
  { label: "POST /api/chat/joins/", audience: "", duration: 60, maxRequests: 20 },
];

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    app.save(
      new Collection(
        /** @type {any} */ ({
          type: "base",
          name: "room_groups",
          listRule: GROUPS_READ,
          viewRule: GROUPS_READ,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { type: "relation", name: "user", collectionId: users.id, cascadeDelete: true, maxSelect: 1, required: true },
            { type: "json", name: "groups", maxSize: 100000 },
            { type: "autodate", name: "created", onCreate: true, onUpdate: false },
            { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
          ],
          indexes: ["CREATE UNIQUE INDEX idx_room_groups_user ON room_groups (user)"],
        }),
      ),
    );
    app.save(
      new Collection(
        /** @type {any} */ ({
          type: "base",
          name: "group_invites",
          listRule: null,
          viewRule: null,
          createRule: null,
          updateRule: null,
          deleteRule: null,
          fields: [
            { type: "relation", name: "user", collectionId: users.id, cascadeDelete: true, maxSelect: 1, required: true },
            { type: "text", name: "group_id", min: 1, max: 24, required: true },
            { type: "text", name: "token", min: 24, max: 24, required: true },
            { type: "date", name: "expires", required: true },
            { type: "number", name: "uses", onlyInt: true, min: 0 },
            { type: "json", name: "barred", maxSize: 20000 },
            { type: "autodate", name: "created", onCreate: true },
          ],
          indexes: [
            "CREATE UNIQUE INDEX idx_group_invites_group ON group_invites (user, group_id)",
            "CREATE UNIQUE INDEX idx_group_invites_token ON group_invites (token)",
          ],
        }),
      ),
    );
    const settings = app.settings();
    const labels = G_LIMITS.map((l) => l.label);
    settings.rateLimits.rules = [.../** @type {any[]} */ (G_LIMITS), ...settings.rateLimits.rules.filter((r) => !labels.includes(r.label))];
    app.save(settings);
  },
  (app) => {
    const settings = app.settings();
    const labels = G_LIMITS.map((l) => l.label);
    settings.rateLimits.rules = settings.rateLimits.rules.filter((r) => !labels.includes(r.label));
    app.save(settings);
    app.delete(app.findCollectionByNameOrId("group_invites"));
    app.delete(app.findCollectionByNameOrId("room_groups"));
  },
);
