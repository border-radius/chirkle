import { mkdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { testServer } from "../support/server.ts";
import { adminClient, newRoom, newUser, post, status, uniq } from "./helpers.ts";

const url = (path: string) => `${testServer().url}${path}`;

describe("security and cache headers (§5.6)", () => {
  beforeAll(async () => {
    const pub = testServer().publicDir;
    await mkdir(join(pub, "assets"), { recursive: true });
    await writeFile(
      join(pub, "index.html"),
      '<!doctype html><title>Chirkle</title><link rel="preload" href="/assets/inter-TEST1234.woff2" as="font" type="font/woff2" crossorigin>' +
        '<link rel="stylesheet" href="/assets/app-TEST1234.css"><script type="module" src="/assets/app-TEST1234.js"></script>' +
        '\n<link rel="modulepreload" href="/assets/chunk-TEST1234.js">',
    );
    await writeFile(join(pub, "assets/app-TEST1234.js"), "console.log(1)");
    await writeFile(join(pub, "assets/inter-TEST1234.woff2"), "wOF2");
    await writeFile(join(pub, "assets/app.js"), "console.log(2)"); // unhashed, as written by npm run dev
    await writeFile(join(pub, "sw.js"), "console.log(3)");
  });

  it("GET / sends CSP, nosniff and referrer policy", async () => {
    const res = await fetch(url("/"));
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    for (const d of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "connect-src 'self'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
    ]) {
      expect(csp).toContain(d);
    }
    expect(csp).not.toContain("unsafe-inline");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("same-origin");
  });

  it("API responses are also nosniff", async () => {
    const res = await fetch(url("/api/health"));
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("the admin UI keeps PocketBase's own CSP, not the strict app CSP", async () => {
    const app = (await fetch(url("/"))).headers.get("content-security-policy");
    const admin = (await fetch(url("/_/"))).headers.get("content-security-policy");
    expect(admin).not.toBe(app);
  });

  it("hashed assets (the fonts too) are cached immutably", async () => {
    for (const path of ["/assets/app-TEST1234.js", "/assets/inter-TEST1234.woff2"]) {
      const res = await fetch(url(path));
      expect(res.status, path).toBe(200);
      expect(res.headers.get("cache-control"), path).toBe("public, max-age=31536000, immutable");
    }
  });

  it("unhashed assets (dev build) are not cached, so rebuilds show up on reload", async () => {
    const res = await fetch(url("/assets/app.js"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
  });

  it("a missing asset is a 404 that isn't cached, not the app's index.html cached for a year (an old build's chunk)", async () => {
    for (const path of ["/assets/viewer-GONE1234.js", "/assets/app-GONE1234.css", "/assets/nope.js", "/assets/"]) {
      const res = await fetch(url(path));
      expect(res.status, path).toBe(404);
      expect(res.headers.get("cache-control"), path).toBe("no-store");
      expect(res.headers.get("content-type"), path).not.toMatch(/html/);
    }
  });

  it("an unknown API path is a 404, not the app's index.html; the app's pages still get it", async () => {
    const api = await fetch(url("/api/nope"));
    expect(api.status).toBe(404);
    expect(api.headers.get("content-type")).toMatch(/json/);
    for (const path of ["/r/abc", "/me", "/r/abc/m/def"]) {
      const res = await fetch(url(path));
      expect(res.status, path).toBe(200);
      expect(await res.text(), path).toContain("<title>Chirkle</title>");
    }
  });

  it("the service worker (§27) is served from the root and never cached, so a new one is found on the next load", async () => {
    const res = await fetch(url("/sw.js"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/javascript/);
    expect(res.headers.get("cache-control")).toBe("no-cache");
  });

  it("a page says what it loads first (Link, for 103 Early Hints, PERF.md §5), the chunks app.js imports too; assets and the API don't", async () => {
    for (const path of ["/", "/r/abc"]) {
      const link = (await fetch(url(path))).headers.get("link");
      expect(link, path).toBe(
        '</assets/inter-TEST1234.woff2>; rel=preload; as=font; type="font/woff2"; crossorigin, ' +
          "</assets/app-TEST1234.css>; rel=preload; as=style, </assets/app-TEST1234.js>; rel=modulepreload, </assets/chunk-TEST1234.js>; rel=modulepreload",
      );
    }
    for (const path of ["/assets/app-TEST1234.js", "/assets/nope.js", "/api/health", "/sw.js"]) {
      expect((await fetch(url(path))).headers.get("link"), path).toBeNull();
    }
  });

  it("a new build put in place while the server runs is what pages preload, not the last one (QA BUG-206)", async () => {
    const index = join(testServer().publicDir, "index.html");
    const before = await readFile(index, "utf8");
    // Every JS runtime has read the old one (requests are spread over the pool).
    for (let i = 0; i < 20; i++) await fetch(url("/"));
    try {
      await writeFile(index, before.replaceAll("TEST1234", "NEW56789"));
      await utimes(index, new Date(), new Date(Date.now() + 5_000)); // a later time, whatever the file system's resolution
      for (let i = 0; i < 20; i++) {
        const link = (await fetch(url(`/r/n${i}`))).headers.get("link") ?? "";
        expect(link).toContain("/assets/app-NEW56789.js");
        expect(link).not.toContain("TEST1234");
      }
    } finally {
      await writeFile(index, before);
      await utimes(index, new Date(), new Date(Date.now() + 10_000));
    }
  });

  it("index.html is never cached", async () => {
    for (const path of ["/", "/index.html"]) {
      const res = await fetch(url(path));
      expect(res.headers.get("cache-control"), path).toBe("no-cache");
    }
  });
});

describe("rate limits (§5.6)", () => {
  it("migrations enable a message-create limit of 10 per 5 seconds", () => {
    const rl = inject("bootRateLimits");
    expect(rl.enabled).toBe(true);
    expect(rl.rules).toContainEqual(expect.objectContaining({ label: "messages:create", maxRequests: 10, duration: 5 }));
    expect(rl.rules).toContainEqual(expect.objectContaining({ label: "users:create" }));
  });

  describe("when enabled", () => {
    beforeAll(async () => {
      const admin = await adminClient();
      await admin.settings.update({ rateLimits: { ...inject("bootRateLimits"), enabled: true } });
    });
    afterAll(async () => {
      const admin = await adminClient();
      await admin.settings.update({ rateLimits: { ...inject("bootRateLimits"), enabled: false } });
    });

    it("a burst of messages hits 429 after 10", async () => {
      const a = await newUser();
      const room = await newRoom(a);
      const codes: number[] = [];
      // 25 > 2 windows' worth, so a 429 shows up even if a window boundary falls inside the burst.
      for (let i = 0; i < 25; i++) codes.push(await status(post(a, room.id, `burst ${i}`)));
      expect(codes.slice(0, 10)).toEqual(Array(10).fill(200));
      expect(codes).toContain(429);
    });
  });
});

describe("extra rate limits (BUG-22, BUG-23)", () => {
  it("migrations add limits for message edits/deletes and room creation", () => {
    const rules = inject("bootRateLimits").rules;
    expect(rules).toContainEqual(expect.objectContaining({ label: "messages:update", maxRequests: 20, duration: 10 }));
    expect(rules).toContainEqual(expect.objectContaining({ label: "rooms:create", maxRequests: 5, duration: 60 }));
    // the original rules are kept
    expect(rules).toContainEqual(expect.objectContaining({ label: "messages:create", maxRequests: 10, duration: 5 }));
  });

  describe("when enabled", () => {
    beforeAll(async () => {
      const admin = await adminClient();
      await admin.settings.update({ rateLimits: { ...inject("bootRateLimits"), enabled: true } });
    });
    afterAll(async () => {
      const admin = await adminClient();
      await admin.settings.update({ rateLimits: { ...inject("bootRateLimits"), enabled: false } });
    });

    it("a burst of edits hits 429", async () => {
      const a = await newUser();
      const m = await post(a, (await newRoom(a)).id, "v0");
      const codes: number[] = [];
      for (let i = 0; i < 45; i++) codes.push(await status(a.pb.collection("messages").update(m.id, { text: `v${i + 1}` })));
      expect(codes.slice(0, 20)).toEqual(Array(20).fill(200));
      expect(codes).toContain(429);
    });

    it("a burst of room creation hits 429", async () => {
      const a = await newUser();
      const codes: number[] = [];
      for (let i = 0; i < 7; i++)
        codes.push(await status(a.pb.collection("rooms").create({ name: `flood-${uniq()}`, created_by: a.user.id })));
      expect(codes).toContain(429);
    });
  });
});

describe("compression (PERF.md §15, server/compress.go)", () => {
  const js = `console.log(${JSON.stringify("x".repeat(4000))});`;
  beforeAll(async () => {
    const assets = join(testServer().publicDir, "assets");
    await mkdir(assets, { recursive: true });
    const file = join(assets, "zip-TEST1234.js");
    await writeFile(file, js);
    await writeFile(`${file}.br`, brotliCompressSync(js));
    await writeFile(`${file}.gz`, gzipSync(js));
    await writeFile(join(assets, "plain-TEST1234.js"), js); // no compressed copies: as a dev build writes
  });

  it("a built asset is sent as its .br (or .gz) copy, with the route's own headers", async () => {
    for (const [accept, encoding, copy] of [
      ["gzip, deflate, br", "br", "zip-TEST1234.js.br"],
      ["gzip", "gzip", "zip-TEST1234.js.gz"],
    ] as const) {
      const res = await fetch(url("/assets/zip-TEST1234.js"), { headers: { "Accept-Encoding": accept } });
      expect(res.status, accept).toBe(200);
      expect(res.headers.get("content-encoding"), accept).toBe(encoding);
      expect(res.headers.get("vary"), accept).toContain("Accept-Encoding");
      expect(res.headers.get("cache-control"), accept).toBe("public, max-age=31536000, immutable");
      expect(res.headers.get("content-type"), accept).toMatch(/javascript/);
      const size = (await readFile(join(testServer().publicDir, "assets", copy))).length;
      expect(res.headers.get("content-length"), accept).toBe(String(size));
      expect(await res.text(), accept).toBe(js);
    }
    const plain = await fetch(url("/assets/zip-TEST1234.js"), { headers: { "Accept-Encoding": "identity" } });
    expect(plain.headers.get("content-encoding")).toBeNull();
    expect(await plain.text()).toBe(js);
  });

  it("an asset without copies, a page and the API's JSON are gzipped on the way; short answers and files aren't", async () => {
    const gz = { headers: { "Accept-Encoding": "gzip, br" } };
    const asset = await fetch(url("/assets/plain-TEST1234.js"), gz);
    expect(asset.headers.get("content-encoding")).toBe("gzip");
    expect(await asset.text()).toBe(js);

    const me = await newUser();
    const room = await newRoom(me);
    for (let i = 0; i < 20; i++) await post(me, room.id, `message ${i}: something said in the room, long enough to matter`);
    const page = await fetch(url(`/api/chat/rooms/${room.id}/messages?kind=latest&limit=50`), {
      headers: { ...gz.headers, Authorization: me.pb.authStore.token },
    });
    expect(page.status).toBe(200);
    expect(page.headers.get("content-encoding")).toBe("gzip");
    expect(page.headers.get("etag")).toMatch(/^"[0-9a-f]{32}"$/); // kept: If-None-Match still matches
    expect(await page.json()).toHaveLength(20);
    const tag = page.headers.get("etag")!;
    const again = await fetch(url(`/api/chat/rooms/${room.id}/messages?kind=latest&limit=50`), {
      headers: { ...gz.headers, Authorization: me.pb.authStore.token, "If-None-Match": tag },
    });
    expect(again.status).toBe(304);

    const health = await fetch(url("/api/health"), gz);
    expect(health.headers.get("content-encoding")).toBeNull();
  });
});
