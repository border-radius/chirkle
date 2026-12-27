/// <reference path="../types/pocketbase.d.ts" />
// Reported messages (DESIGN.md §49, 2026-12-28, user: "every user should have ability to report a message. all
// moderators should receive notification (in replies & mentions) about it. "14 users reported this message""):
// - `reports`: one row per person and message, with their reason (spam, abuse, other) and a copy of what the message
//   said when they reported it (a DM's too, whose room moderators can't open). Kept by POST /api/chat/reports and
//   POST /api/chat/reports/dismiss (pb_hooks/lib/reports.js), read only through GET /api/chat/inbox.
// - `inbox.kind` gains "report": one row per moderator and reported message, its actor the latest to report it.

const NO_RULES = { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null };
const INBOX_KINDS = ["mention", "reply", "reaction"];

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    const messages = app.findCollectionByNameOrId("messages");
    const rooms = app.findCollectionByNameOrId("rooms");
    app.save(
      new Collection(
        /** @type {any} */ ({
          type: "base",
          name: "reports",
          ...NO_RULES,
          fields: [
            { type: "relation", name: "message", collectionId: messages.id, required: true, maxSelect: 1, cascadeDelete: true },
            { type: "relation", name: "room", collectionId: rooms.id, required: true, maxSelect: 1, cascadeDelete: true },
            { type: "relation", name: "reporter", collectionId: users.id, required: true, maxSelect: 1, cascadeDelete: true },
            { type: "select", name: "reason", required: true, maxSelect: 1, values: ["spam", "abuse", "other"] },
            { type: "text", name: "text", max: 400 },
            { type: "number", name: "files", onlyInt: true, min: 0 },
            { type: "bool", name: "dismissed" },
            { type: "autodate", name: "created", onCreate: true, onUpdate: false },
            { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
          ],
          indexes: [
            "CREATE UNIQUE INDEX idx_reports_one ON reports (message, reporter)",
            "CREATE INDEX idx_reports_reporter ON reports (reporter)",
          ],
        }),
      ),
    );

    const inbox = app.findCollectionByNameOrId("inbox");
    const kind = /** @type {any} */ (inbox.fields.getByName("kind"));
    kind.values = [...INBOX_KINDS, "report"];
    app.save(inbox);
  },
  (app) => {
    app.db().newQuery("DELETE FROM inbox WHERE kind = 'report'").execute();
    const inbox = app.findCollectionByNameOrId("inbox");
    const kind = /** @type {any} */ (inbox.fields.getByName("kind"));
    kind.values = INBOX_KINDS;
    app.save(inbox);
    app.delete(app.findCollectionByNameOrId("reports"));
  },
);
