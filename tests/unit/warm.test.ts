import { describe, expect, it, vi } from "vitest";
import { warmOn } from "../../web/src/ui/warm.ts";

describe("warmOn (PERF.md §18)", () => {
  const setup = () => {
    const root = document.createElement("div");
    root.innerHTML = '<button class="a"><span>x</span></button><button class="b"></button><p></p>';
    document.body.append(root);
    const ac = new AbortController();
    const q = (s: string) => root.querySelector(s)!;
    return { root, ac, q };
  };
  const fire = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }));

  it("loads a button's chunk once, on hover, focus or press of it or what is inside it", async () => {
    const { ac, q, root } = setup();
    const a = vi.fn(() => Promise.resolve());
    const b = vi.fn(() => Promise.resolve());
    warmOn(
      root,
      [
        [".a", a],
        [".b", b],
      ],
      ac.signal,
    );
    fire(q("p"), "pointerover");
    expect(a).not.toHaveBeenCalled();
    fire(q(".a span"), "pointerover");
    fire(q(".a"), "focusin");
    fire(q(".a"), "pointerdown");
    await Promise.resolve();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    fire(q(".b"), "focusin");
    expect(b).toHaveBeenCalledTimes(1);
    ac.abort();
    root.remove();
  });

  it("tries a failed load again on the next hover, and nothing once the view is gone", async () => {
    const { ac, q, root } = setup();
    const a = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    warmOn(root, [[".a", a]], ac.signal);
    fire(q(".a"), "pointerover");
    await new Promise((r) => setTimeout(r));
    fire(q(".a"), "pointerover");
    expect(a).toHaveBeenCalledTimes(2);
    const b = vi.fn(() => Promise.resolve());
    warmOn(root, [[".b", b]], ac.signal);
    ac.abort();
    fire(q(".b"), "pointerover");
    expect(b).not.toHaveBeenCalled();
    root.remove();
  });
});
