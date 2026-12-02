import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { notesFor } from "../../../scripts/release-notes.mjs";

const root = join(import.meta.dirname, "../../..");

describe("release notes from CHANGELOG.md (ANDROID.md §28.8)", () => {
  const log = `# Changelog

Intro.

## 0.7.0 (2026-12-10)

- **New:** a thing.

More about it.

## 0.6.10

- Fix.
`;

  it("gives a version's section, without its heading, up to the next version", () => {
    expect(notesFor(log, "0.7.0")).toBe("- **New:** a thing.\n\nMore about it.");
    expect(notesFor(log, "0.6.10")).toBe("- Fix.");
  });

  it("nothing for a version it doesn't have, nor for one that only starts the same", () => {
    expect(notesFor(log, "0.8.0")).toBe("");
    expect(notesFor(log, "0.6.1")).toBe("");
  });

  it("the changelog has notes for the version package.json says", () => {
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
    const notes = notesFor(readFileSync(join(root, "CHANGELOG.md"), "utf8"), version);
    expect(notes).not.toBe("");
    expect(notes).not.toBe("Fixes.");
  });
});
