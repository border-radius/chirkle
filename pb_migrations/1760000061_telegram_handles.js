/// <reference path="../types/pocketbase.d.ts" />
// Telegram stand-ins take their Telegram usernames as handles (DESIGN.md §41.1, 2026-12-06, user: "tg users should
// have handles from tg if possible. so they will see when you highlight them"). Stand-ins made before handles got one
// from their name ("ann_lee_tg"), and a username set or changed later wasn't taken. Each whose username can be a handle
// (3–24 of a–z 0–9 _) that nobody else has takes it now; telegram/people.js does the same on their next message.
// Not reversible: the handles they had are not kept.

/** pb_hooks/lib/handles.js RESERVED. */
const TG_RESERVED = [
  "all",
  "everyone",
  "here",
  "room",
  "channel",
  "admin",
  "admins",
  "administrator",
  "chirkle",
  "help",
  "mod",
  "moderator",
  "moderators",
  "mods",
  "official",
  "root",
  "security",
  "staff",
  "support",
  "system",
];

migrate(
  (app) => {
    const rows = arrayOf(new DynamicModel({ user: "", username: "", handle: "" }));
    app
      .db()
      .newQuery(
        "SELECT p.user AS user, p.username AS username, u.handle AS handle FROM tg_people p JOIN users u ON u.id = p.user WHERE p.username != '' ORDER BY u.created, u.id",
      )
      .all(rows);
    for (const row of rows) {
      const wanted = row.username.trim().replace(/^@/, "").toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(wanted) || wanted === row.handle || TG_RESERVED.includes(wanted)) continue;
      const other = arrayOf(new DynamicModel({ id: "" }));
      app.db().newQuery("SELECT id FROM users WHERE handle = {:h} AND id != {:id} LIMIT 1").bind({ h: wanted, id: row.user }).all(other);
      if (other.length) continue;
      app.db().newQuery("UPDATE users SET handle = {:h} WHERE id = {:id}").bind({ h: wanted, id: row.user }).execute();
    }
  },
  () => {},
);
