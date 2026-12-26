import { describe, expect, it, vi } from "vitest";
import { lazyChunk } from "../../../web/src/lib/chunk.ts";

// QA BUG-327: Chromium keeps a failed import() of a chunk, so asking again by the same URL fails until a reload.
const failedFetch = (url: string) => () => Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${url}`));

describe("lazyChunk (QA BUG-327)", () => {
  it("is the import's module when it loads, without asking again", async () => {
    const again = vi.fn();
    await expect(lazyChunk(() => Promise.resolve({ ok: 1 }), again)).resolves.toEqual({ ok: 1 });
    expect(again).not.toHaveBeenCalled();
  });

  it("asks for a chunk that failed again at its URL with a query, once for every caller after it loads", async () => {
    const url = "http://example.test/assets/voice-ABCD1234.js";
    const mod = { openVoiceRecorder: () => {} };
    const again = vi.fn((_: string) => Promise.resolve(mod));
    await expect(lazyChunk(failedFetch(url), again)).resolves.toBe(mod);
    expect(again).toHaveBeenCalledTimes(1);
    expect(again.mock.calls[0]?.[0]).toMatch(/^http:\/\/example\.test\/assets\/voice-ABCD1234\.js\?retry=\d+$/);
    // The original import still fails (the browser kept it): the module the retry loaded is used, not loaded again.
    await expect(lazyChunk(failedFetch(url), again)).resolves.toBe(mod);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("tries yet another URL next time when the retry fails too (still offline)", async () => {
    const url = "http://example.test/assets/search-EFGH5678.js";
    const again = vi.fn((_: string): Promise<unknown> => Promise.reject(new TypeError("offline")));
    await expect(lazyChunk(failedFetch(url), again)).rejects.toThrow("offline");
    again.mockImplementation(() => Promise.resolve({ ok: 2 }));
    await expect(lazyChunk(failedFetch(url), again)).resolves.toEqual({ ok: 2 });
    expect(again).toHaveBeenCalledTimes(2);
    expect(again.mock.calls[0]?.[0]).not.toBe(again.mock.calls[1]?.[0]);
  });

  it("reads Firefox's message too, and lets a failure without a URL stand (Safari's)", async () => {
    const again = vi.fn((_: string) => Promise.resolve({ ok: 3 }));
    const firefox = () => Promise.reject(new TypeError("error loading dynamically imported module: https://x.test/assets/a-12345678.js"));
    await expect(lazyChunk(firefox, again)).resolves.toEqual({ ok: 3 });
    const safari = () => Promise.reject(new TypeError("Importing a module script failed."));
    await expect(lazyChunk(safari, again)).rejects.toThrow("Importing a module script failed.");
    expect(again).toHaveBeenCalledTimes(1);
  });
});
