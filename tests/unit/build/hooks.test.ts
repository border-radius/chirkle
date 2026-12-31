import { describe, expect, it } from "vitest";

// The unit project runs in happy-dom, where Vite refuses static imports of Node built-ins.
const { readdirSync, readFileSync } = process.getBuiltinModule("node:fs") as typeof import("node:fs");
const { join, resolve } = process.getBuiltinModule("node:path") as typeof import("node:path");

const hooks = resolve(import.meta.dirname, "../../../pb_hooks");

/** Every .js file under pb_hooks/, with its source. */
function sources(dir = hooks): [string, string][] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d): [string, string][] => {
    const path = join(dir, d.name);
    if (d.isDirectory()) return sources(path);
    return d.name.endsWith(".js") ? [[path.slice(hooks.length + 1), readFileSync(path, "utf8")]] : [];
  });
}

describe("server hooks (docs/PERF.md §6)", () => {
  it("add no router middleware with a JS handler: it would hold a JS runtime for every request, realtime connections too", () => {
    for (const [file, src] of sources()) {
      // Code only: a comment may name it.
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      for (const m of code.matchAll(/\brouterUse\(([^)]*)/g)) {
        // PocketBase's own middlewares ($apis.…) run in Go.
        expect(m[1]!.trim().startsWith("$apis."), `${file}: routerUse(${m[1]}`).toBe(true);
      }
    }
  });
});

describe("the core and the optional features (DESIGN.md §5.6)", () => {
  /** What a file requires, by path under pb_hooks/. */
  const requires = (src: string) => [...src.matchAll(/require\(\s*`\$\{__hooks\}\/([^`]+)`/g)].map((m) => m[1]!);

  it("only lib/features.js requires a feature from the core, and no feature requires another", () => {
    const wrong: string[] = [];
    for (const [file, src] of sources()) {
      const own = file.replace(".pb.js", "/").split("/")[0]!; // telegram.pb.js is telegram's
      for (const to of requires(src)) {
        const feature = /^(telegram|federation)\//.exec(to)?.[1];
        if (feature && feature !== own && file !== "lib/features.js") wrong.push(`${file} → ${to}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("runs the features' steps in order, and what they left for after the save the other way round", () => {
    const src = readFileSync(join(hooks, "lib/features.js"), "utf8");
    const module = { exports: {} as Record<string, (...args: unknown[]) => unknown> };
    new Function("module", "require", "__hooks", "$os", src)(module, () => ({}), hooks, {});
    const { run, tell, namesMentions } = module.exports;
    const log: string[] = [];
    const feature = (name: string) => ({
      messageUpdating: () => {
        log.push(`${name} before`);
        return (_: unknown, rec: string) => log.push(`${name} after ${rec}`);
      },
      messageCreated: (_: unknown, rec: string) => log.push(`${name} told of ${rec}`),
    });
    const both = [feature("first"), feature("last"), {}];
    const { done } = run!(both, "messageUpdating") as { done(app: unknown, rec: string): void };
    log.push("core, save");
    done(null, "m1");
    tell!(both, "messageCreated", null, "m2");
    expect(log).toEqual([
      "first before",
      "last before",
      "core, save",
      "last after m1",
      "first after m1",
      "last told of m2",
      "first told of m2",
    ]);
    expect(namesMentions!(both, null, null)).toBe(false);
    expect(namesMentions!([...both, { messageNamesMentions: () => true }], null, null)).toBe(true);
  });
});
