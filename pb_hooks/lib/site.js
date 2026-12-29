/// <reference path="../../types/pocketbase.d.ts" />
// Invite-only signups (DESIGN.md §24): while the `site` record says invite_only, a new account needs its invite_code
// (sent as `invite_code` with the signup). Superusers create accounts as they like. And the site settings as an admin
// reads and changes them in the app (§50).

/**
 * The site record (the oldest, should a second one be added), or null without one.
 * @param {core.App} app
 */
function siteOf(app) {
  const found = app.findRecordsByFilter("site", "", "created", 1, 0);
  return found.length ? found[0] : null;
}

/**
 * users create request: refuse a signup without the invite code while the site is invite-only.
 * @param {core.RecordRequestEvent} e
 */
function checkInvite(e) {
  if (e.hasSuperuserAuth()) return;
  const site = siteOf(e.app);
  if (!site?.getBool("invite_only")) return;
  const want = site.getString("invite_code").trim();
  const body = /** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {});
  const got = typeof body.invite_code === "string" ? body.invite_code.trim() : "";
  if (want !== "" && got !== "" && $security.equal(got, want)) return;
  const [code, message] =
    want === ""
      ? ["validation_signups_closed", "Signing up is closed."]
      : got === ""
        ? ["validation_required", "Enter your invite code."]
        : ["validation_invalid_invite", "This invite code isn't valid."];
  throw new BadRequestError("Failed to create record.", { invite_code: new ValidationError(code, message) });
}

/**
 * users OAuth2 login: no new accounts this way while the site is invite-only (there is no code to check).
 * @param {core.RecordAuthWithOAuth2RequestEvent} e
 */
function checkOAuth2Signup(e) {
  if (e.isNewRecord && siteOf(e.app)?.getBool("invite_only")) throw new ForbiddenError("Signing up is by invitation only.");
}

/**
 * GET /manifest.webmanifest: the web app manifest (§27), named after the site's title. The icons stay the app's own:
 * the logo may be any image (an SVG or a small one), and an installed app needs square PNGs.
 * @param {core.RequestEvent} e
 */
function manifest(e) {
  const name = siteOf(e.app)?.getString("title") || "Chirkle";
  const icon = (/** @type {string} */ src, /** @type {string} */ sizes, purpose = "any") => ({
    src: `/icons/${src}`,
    sizes,
    type: src.endsWith(".svg") ? "image/svg+xml" : "image/png",
    purpose,
  });
  e.response.header().set("Content-Type", "application/manifest+json");
  return e.string(
    200,
    JSON.stringify({
      id: "/",
      name,
      short_name: name,
      start_url: "/",
      scope: "/",
      display: "standalone",
      // The app bar's color (--surface) and the page's (--bg), light theme: a manifest can't follow the system's.
      theme_color: "#f1eefc",
      background_color: "#fbfaff",
      icons: [
        icon("icon.svg", "any"),
        icon("icon-192.png", "192x192"),
        icon("icon-512.png", "512x512"),
        icon("maskable-512.png", "512x512", "maskable"),
      ],
    }),
  );
}

/**
 * GET /.well-known/assetlinks.json: lets the Android app open links to rooms and messages (docs/ANDROID.md §9.4). From ANDROID_APP_ID
 * (the app's own id, com.chirkle.android, when unset) and ANDROID_CERT_SHA256 (comma-separated fingerprints); 404
 * without fingerprints.
 * @param {core.RequestEvent} e
 */
function assetLinks(e) {
  const app = $os.getenv("ANDROID_APP_ID").trim() || "com.chirkle.android";
  const certs = $os
    .getenv("ANDROID_CERT_SHA256")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  if (!certs.length) throw new NotFoundError();
  e.response.header().set("Cache-Control", "public, max-age=3600");
  return e.json(200, [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: app, sha256_cert_fingerprints: certs },
    },
  ]);
}

/**
 * site enrich: `password_reset`, whether "Forgot password?" is offered (§39). Only once a superuser set up SMTP
 * (*Settings → Mail settings*): without it, the reset emails would go nowhere while the app said they were sent.
 * @param {core.RecordEnrichEvent} e
 */
function showPasswordReset(e) {
  if (!e.record) return;
  e.record.withCustomData(true);
  e.record.set("password_reset", e.app.settings().smtp.enabled);
}

/** The site's switches an admin turns on and off (§50). */
const SWITCHES = ["invite_only", "no_stats", "federation"];

/** @param {core.RequestEvent} e */
function requireAdmin(e) {
  if (!require(`${__hooks}/lib/moderation.js`).isAdmin(e.auth)) throw new ForbiddenError("Only admins can change the site settings.");
}

/**
 * The settings as an admin sees them, the invite code included.
 * @param {core.Record | null | undefined} site
 */
function settingsOf(site) {
  if (!site) throw new NotFoundError("This server has no site record.");
  const logo = site.getString("logo");
  return {
    title: site.getString("title"),
    logo: logo ? `/api/files/site/${site.id}/${logo}` : "",
    invite_only: site.getBool("invite_only"),
    invite_code: site.getString("invite_code"),
    no_stats: site.getBool("no_stats"),
    federation: site.getBool("federation"),
    min_android_version: site.getInt("min_android_version"),
  };
}

/**
 * GET /api/chat/site → the site settings. Admins only.
 * @param {core.RequestEvent} e
 */
function settings(e) {
  requireAdmin(e);
  e.response.header().set("Cache-Control", "no-store"); // the invite code
  return e.json(200, settingsOf(siteOf(e.app)));
}

/**
 * What a PATCH asks to change, checked, by field. Unknown fields are ignored.
 * @param {Record<string, unknown>} body
 */
function changesIn(body) {
  const { fieldError } = require(`${__hooks}/lib/records.js`);
  const { tidy, isBlank } = require(`${__hooks}/lib/text.js`);
  /** @type {Record<string, unknown>} */
  const change = {};
  if (body.title !== undefined) {
    const title = typeof body.title === "string" ? tidy(body.title) : "";
    if (isBlank(title)) throw fieldError("title", "Cannot be blank.", "validation_required");
    change.title = title;
  }
  if (body.invite_code !== undefined) {
    if (typeof body.invite_code !== "string") throw fieldError("invite_code", "Must be text.");
    change.invite_code = body.invite_code.trim();
  }
  for (const key of SWITCHES) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "boolean") throw fieldError(key, "Must be true or false.");
    change[key] = body[key];
  }
  const version = body.min_android_version;
  if (version !== undefined) {
    if (typeof version !== "number" || !Number.isInteger(version) || version < 0 || version > 2_100_000_000) {
      throw fieldError("min_android_version", "Must be a whole number, 0 or more.");
    }
    change.min_android_version = version;
  }
  if (body.logo === null) change.logo = null;
  return change;
}

/**
 * PATCH /api/chat/site { title?, logo?, invite_only?, invite_code?, no_stats?, federation?, min_android_version? } →
 * the settings as saved. Admins only. What isn't sent stays as it is; `logo` is an upload (multipart), or null to
 * remove it.
 * @param {core.RequestEvent} e
 */
function changeSettings(e) {
  requireAdmin(e);
  const change = changesIn(/** @type {Record<string, unknown>} */ (e.requestInfo().body ?? {}));
  if ((e.request?.header.get("Content-Type") ?? "").startsWith("multipart/form-data")) {
    const logo = e.findUploadedFiles("logo")[0];
    if (logo) change.logo = logo;
  }
  /** @type {ReturnType<typeof settingsOf> | null} */
  let saved = null;
  e.app.runInTransaction((tx) => {
    const site = siteOf(tx);
    if (!site) throw new NotFoundError("This server has no site record.");
    // As in the admin UI (federation.pb.js): on only with an Application URL that can be linked with (§33.2).
    if (change.federation === true && !site.getBool("federation")) {
      const problem = require(`${__hooks}/federation/config.js`).originProblem();
      if (problem) throw require(`${__hooks}/lib/records.js`).fieldError("federation", problem);
    }
    for (const key of Object.keys(change)) site.set(key, change[key]);
    tx.save(site);
    saved = settingsOf(site);
  });
  e.response.header().set("Cache-Control", "no-store");
  return e.json(200, saved);
}

module.exports = {
  siteOf,
  requireAdmin,
  settings,
  changeSettings,
  checkInvite,
  checkOAuth2Signup,
  manifest,
  assetLinks,
  showPasswordReset,
};
