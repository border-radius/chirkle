/// <reference path="../../types/pocketbase.d.ts" />
// This server's public origin, the Application URL, and whether other servers can link with it (DESIGN.md §33.2): for Site
// settings (lib/site.js), which turns linking on, and for the linking itself (federation/config.js).

/** Tests and development only: peers on private addresses and plain http (§33.6). */
const allowPrivate = () => $os.getenv("FEDERATION_ALLOW_PRIVATE").trim() === "1";

/**
 * An origin as stored: scheme and host (and port), lowercased, no path. "" for anything else.
 * @param {string} raw
 */
function cleanOrigin(raw) {
  const m = /^(https?):\/\/([a-z0-9.-]+(?::\d+)?)\/?$/i.exec(String(raw || "").trim());
  if (!m) return "";
  return `${m[1].toLowerCase()}://${m[2].toLowerCase()}`;
}

/** This server's public origin: the Application URL (Settings → Application), as stored. "" when it isn't one. */
const origin = () => cleanOrigin($app.settings().meta.appURL);

/**
 * Why this server can't link with others, or "" when it can: the Application URL must be its public https address
 * (http and localhost only with FEDERATION_ALLOW_PRIVATE).
 * @param {string} [o] an Application URL to check instead of the current one
 */
function originProblem(o = origin()) {
  const c = cleanOrigin(o);
  if (!c) return "Set the Application URL (Settings → Application) to this server's public address, like https://chat.example.org.";
  if (allowPrivate()) return "";
  if (!c.startsWith("https://")) return "The Application URL must be this server's public https:// address.";
  if (/^https:\/\/(localhost|127\.|\[?::1)/.test(c)) return "The Application URL must be this server's public address, not localhost.";
  return "";
}

module.exports = { allowPrivate, cleanOrigin, origin, originProblem };
