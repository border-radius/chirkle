#!/usr/bin/env node
// `node scripts/release-notes.mjs <version>`: that version's section of CHANGELOG.md, without its heading: the GitHub
// Release's notes (.github/workflows/release.yml, docs/ANDROID.md §28.8). Fails when the section is missing or empty,
// so a version is never released with no notes.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The body of `## <version>` (anything may follow the version on that line, e.g. its date), up to the next `## `.
 * Empty lines around it are dropped; "" when there is no such section.
 * @param {string} changelog @param {string} version
 */
export function notesFor(changelog, version) {
  const lines = changelog.split("\n");
  const head = `## ${version}`;
  const start = lines.findIndex((l) => l === head || l.startsWith(`${head} `));
  if (start < 0) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = process.argv[2]?.replace(/^v/, "");
  if (!version) {
    console.error("usage: node scripts/release-notes.mjs <version>");
    process.exit(1);
  }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const notes = notesFor(readFileSync(join(root, "CHANGELOG.md"), "utf8"), version);
  if (!notes || notes === "Fixes.") {
    console.error(`release-notes: CHANGELOG.md has no notes for ${version} (write its "## ${version}" section)`);
    process.exit(1);
  }
  console.log(notes);
}
