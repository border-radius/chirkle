// Migration 1760000061_telegram_handles.js (§41.1): stand-ins take their Telegram usernames as handles when they can be
// handles and nobody else has them.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import PocketBase from "pocketbase";
import { describe, expect, it } from "vitest";
import { migrate, migrateDownPast, SUPERUSER, startPocketBase } from "../support/pocketbase.ts";

describe("migration 1760000061_telegram_handles.js", () => {
  it("gives stand-ins their usernames: not one taken, reserved, too long or not a handle", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "tg-handles-migration-"));
    const server = await startPocketBase({ dataDir });
    const ids: Record<string, string> = {};
    const usernames: Record<string, string> = {
      plain: "AnnLee",
      taken: "bobby",
      reserved: "Support",
      long: "a_very_long_telegram_username_x",
      none: "",
    };
    try {
      const su = new PocketBase(server.url);
      su.autoCancellation(false);
      await su.collection("_superusers").authWithPassword(SUPERUSER.email, SUPERUSER.password);
      const user = (name: string, extra: Record<string, unknown> = {}) =>
        su
          .collection("users")
          .create({ email: `${name}@test.local`, password: "password-123", passwordConfirm: "password-123", name, ...extra });
      await user("bob", { handle: "bobby" });
      let tgId = 5000;
      for (const [key, username] of Object.entries(usernames)) {
        ids[key] = (await user(`tg${key}`)).id;
        await su.collection("tg_people").create({ user: ids[key], tg_user_id: String(tgId++), name: key, username });
      }
    } finally {
      await server.stop();
    }

    migrateDownPast(dataDir, "1760000061_telegram_handles.js");
    migrate(dataDir, "up");

    const db = new DatabaseSync(join(dataDir, "data.db"), { readOnly: true });
    try {
      const handle = (id: string) => (db.prepare("SELECT handle FROM users WHERE id = ?").get(id) as { handle: string }).handle;
      expect(Object.fromEntries(Object.entries(ids).map(([k, id]) => [k, handle(id)]))).toEqual({
        plain: "annlee",
        taken: "tgtaken",
        reserved: "tgreserved",
        long: "tglong",
        none: "tgnone",
      });
    } finally {
      db.close();
    }
  });
});
