import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lazyChunk } from "../../web/src/lib/chunk.ts";
import { startWaitLine, WAIT_MS } from "../../web/src/ui/wait.ts";

/** A chunk whose load the test lets in. */
function slowChunk() {
  let done!: () => void;
  const p = lazyChunk(() => new Promise<{ ok: 1 }>((r) => (done = () => r({ ok: 1 }))));
  return { p, done };
}

describe("waiting line (§7.9)", () => {
  let stop: () => void;
  const line = () => document.querySelector(".wait-line");
  const on = () => document.documentElement.classList.contains("waiting");
  beforeEach(() => {
    vi.useFakeTimers();
    stop = startWaitLine();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it("shows once a chunk clicked for has loaded for WAIT_MS, and goes once it is in", async () => {
    document.body.click();
    const c = slowChunk();
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1);
    expect(on()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(on()).toBe(true);
    expect(line()?.getAttribute("aria-hidden")).toBe("true");
    c.done();
    await c.p;
    await vi.advanceTimersByTimeAsync(1);
    expect(on()).toBe(false);
  });

  it("a chunk warmed without a click (hover, background) shows nothing", async () => {
    await vi.advanceTimersByTimeAsync(WAIT_MS * 3);
    const c = slowChunk();
    await vi.advanceTimersByTimeAsync(WAIT_MS * 3);
    expect(on()).toBe(false);
    c.done();
    await c.p;
  });

  it("a click while a warmed chunk is still out shows it", async () => {
    const c = slowChunk();
    await vi.advanceTimersByTimeAsync(WAIT_MS * 3);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k" }));
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(on()).toBe(true);
    c.done();
    await c.p;
    await vi.advanceTimersByTimeAsync(1);
    expect(on()).toBe(false);
  });

  it("stays on while the chunk's stylesheet loads after it", async () => {
    document.body.click();
    const c = slowChunk();
    const link = document.createElement("link");
    link.rel = "stylesheet";
    void c.p.then(() => document.head.append(link));
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    c.done();
    await c.p;
    await vi.advanceTimersByTimeAsync(WAIT_MS);
    expect(on()).toBe(true);
    link.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(1);
    expect(on()).toBe(false);
    link.remove();
  });

  it("a quick chunk shows nothing", async () => {
    document.body.click();
    const c = slowChunk();
    await vi.advanceTimersByTimeAsync(WAIT_MS / 2);
    c.done();
    await c.p;
    await vi.advanceTimersByTimeAsync(WAIT_MS * 2);
    expect(on()).toBe(false);
  });
});
