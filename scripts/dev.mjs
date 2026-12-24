// Dev loop: esbuild watch (unminified, unhashed) → pb_public/, plus `pocketbase serve --dev`.
// Ctrl-C stops both. Reload the browser manually after changes.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import * as esbuild from "esbuild";
import {
  ACCESS,
  BASE_OPTIONS,
  COLLECTIONS,
  DISCOVER,
  EMOJI,
  FORMS,
  INBOX,
  injectAssets,
  inlineStringsPlugin,
  MEDIA,
  OUTDIR,
  PINS,
  PROFILE,
  SEARCH,
  SELECTION,
  STATIC_DIR,
  STATS,
  STATS_OPTIONS,
  SW_OPTIONS,
  VIEWER,
  VOICE,
  viewerDefine,
} from "./lib/build-utils.mjs";

const PORT = process.env.PORT ?? "8090";

await mkdir(OUTDIR, { recursive: true });

/** @type {esbuild.Plugin} */
const writeIndex = {
  name: "write-index",
  setup(build) {
    build.onEnd(async (r) => {
      if (r.errors.length) return;
      const html = injectAssets(await readFile("web/index.html", "utf8"), {
        js: "assets/app.js",
        css: "assets/app.css",
      });
      await writeFile(`${OUTDIR}/index.html`, html);
      console.log(`[esbuild] rebuilt ${new Date().toLocaleTimeString()}`);
    });
  },
};

const ctx = await esbuild.context({
  ...BASE_OPTIONS,
  // Unhashed names, so the viewer's, the media grid's, the collections', the access dialog's and the emoji picker's stylesheets can be built
  // alongside.
  entryPoints: [
    ...BASE_OPTIONS.entryPoints,
    { in: VIEWER.css, out: "viewer" },
    { in: MEDIA.css, out: "media" },
    { in: COLLECTIONS.css, out: "collections" },
    { in: ACCESS.css, out: "access" },
    { in: EMOJI.css, out: "emoji" },
    { in: INBOX.css, out: "inbox" },
    { in: PROFILE.css, out: "account" },
    { in: FORMS.css, out: "sidebar-forms" },
    { in: PINS.css, out: "pins" },
    { in: SEARCH.css, out: "search" },
    { in: SELECTION.css, out: "selection" },
    { in: DISCOVER.css, out: "discover" },
    { in: VOICE.css, out: "voice" },
  ],
  define: viewerDefine(
    "assets/viewer.css",
    "assets/media.css",
    "assets/collections.css",
    "assets/access.css",
    "assets/emoji.css",
    "assets/inbox.css",
    "assets/account.css",
    "assets/sidebar-forms.css",
    "assets/pins.css",
    "assets/search.css",
    "assets/selection.css",
    "assets/discover.css",
    "assets/voice.css",
  ),
  sourcemap: "inline",
  entryNames: "assets/[name]",
  logLevel: "info",
  plugins: [inlineStringsPlugin((p) => readFileSync(p, "utf8")), writeIndex],
});
await ctx.watch();
await cp(STATIC_DIR, OUTDIR, { recursive: true });
const swCtx = await esbuild.context({ ...SW_OPTIONS, logLevel: "info" });
await swCtx.watch();
// The statistics page (§40), unhashed.
await writeFile(
  `${OUTDIR}/stats.html`,
  injectAssets(await readFile(STATS.html, "utf8"), { js: "assets/stats.js", css: "assets/stats.css" }),
);
const statsCtx = await esbuild.context({
  ...STATS_OPTIONS,
  plugins: [inlineStringsPlugin((p) => readFileSync(p, "utf8"))],
  sourcemap: "inline",
  entryNames: "assets/[name]",
  logLevel: "info",
});
await statsCtx.watch();

const pb = spawn(
  "bin/chirkle-server",
  [
    "serve",
    "--dev",
    `--http=127.0.0.1:${PORT}`,
    "--dir=pb_data",
    `--publicDir=${OUTDIR}`,
    "--migrationsDir=pb_migrations",
    "--hooksDir=pb_hooks",
    "--hooksPool=15", // as in the Dockerfile (PERF.md §19)
  ],
  { stdio: "inherit" },
);

let stopping = false;
const stop = async (code = 0) => {
  if (stopping) return;
  stopping = true;
  pb.kill("SIGTERM");
  await ctx.dispose();
  await swCtx.dispose();
  await statsCtx.dispose();
  process.exit(code);
};

pb.on("exit", (code) => {
  if (!stopping) {
    console.error(`the server exited (${code}). Did you run \`npm run setup\`?`);
    void stop(code ?? 1);
  }
});
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
