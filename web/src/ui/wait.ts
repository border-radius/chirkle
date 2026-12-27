// Waiting for a lazy chunk (§7.9): the emoji picker, search, the viewer, a page… load on first use, and on a slow
// connection a click on their button did nothing for a while. Now, once something the user clicked or typed for has
// been loading for WAIT_MS, the loading line runs across the top of the window and the cursor shows progress
// (`html.waiting`), until it is in.
//
// What counts: lazy chunks (lib/chunk.ts) and stylesheets linked into <head> (each chunk links its own). Only while
// the user waits: loads still out when they click or press a key, or started by that click or key (the chunk, then
// its stylesheet). A chunk warmed by pointing at its button (ui/warm.ts) or loaded in the background shows nothing.

import { h } from "../dom.ts";
import { countChunks } from "../lib/chunk.ts";

export const WAIT_MS = 300;

export function startWaitLine(): () => void {
  const bar = h("div", { class: "loadbar wait-line", "aria-hidden": "true" });
  document.body.append(bar);
  const html = document.documentElement.classList;
  let out = 0;
  /** The user has asked for something since nothing was out; the timer that shows the line. */
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | 0 = 0;
  const watch = () => {
    if (waiting && out) timer ||= setTimeout(() => html.add("waiting"), WAIT_MS);
  };
  // Checked after the handlers and what they chain: a chunk's stylesheet is linked once the chunk is in.
  const settle = () =>
    setTimeout(() => {
      if (out) return;
      waiting = false;
      clearTimeout(timer);
      timer = 0;
      html.remove("waiting");
    });
  const count = (delta: number) => {
    out += delta;
    delta > 0 ? watch() : settle();
  };
  const asked = () => {
    waiting = true;
    watch();
    settle();
  };
  countChunks(count);
  const sheets = new MutationObserver((records) => {
    for (const r of records)
      for (const n of r.addedNodes)
        if (n instanceof HTMLLinkElement && n.rel === "stylesheet" && !n.sheet) {
          count(1);
          n.addEventListener("load", () => count(-1), { once: true });
          n.addEventListener("error", () => count(-1), { once: true });
        }
  });
  sheets.observe(document.head, { childList: true });
  document.addEventListener("click", asked, true);
  document.addEventListener("keydown", asked, true);
  return () => {
    countChunks(() => {});
    sheets.disconnect();
    document.removeEventListener("click", asked, true);
    document.removeEventListener("keydown", asked, true);
    clearTimeout(timer);
    bar.remove();
    html.remove("waiting");
  };
}
