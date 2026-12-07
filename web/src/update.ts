// A new version (§27.4): when a deploy changed the app, a pill in the accent floats over the room under the header
// (improvement 30): the words, Reload, and × for not now. It is fixed, so nothing on the page moves. Put off, it comes
// back with the next deploy, or with this one after SNOOZE.
// The page names its build's script (/assets/app-HASH.js); a newer index.html names another one. It is checked after
// realtime reconnects (a deploy restarts the server), when the tab comes back into view, and every half hour.

import type { Api } from "./api.ts";
import { h } from "./dom.ts";
import * as S from "./strings/update.ts";

/** At most one check this often from the tab coming into view (a reconnect checks anyway). */
const MIN_GAP = 60_000;
const EVERY = 30 * 60_000;
/** After a reconnect, every open tab checks at once: spread over this long. */
const SPREAD = 10_000;
/** How long × puts off the same new version. */
export const SNOOZE = 4 * 60 * 60_000;

/** The build's script in an index.html, e.g. "/assets/app-AB12CD34.js". */
export const appScript = (html: string) => /<script type="module" src="(\/assets\/app[^"]*\.js)"/.exec(html)?.[1];

/**
 * Watch for a new version; the pill goes first in `root` (#app). `current`: this page's script (none: nothing to
 * compare). Returns a function that stops it.
 */
export function startUpdates(
  api: Api,
  root: HTMLElement,
  current = document.querySelector('script[src^="/assets/app"]')?.getAttribute("src"),
  load = () => fetch("/", { cache: "no-store" }).then((r) => r.text()),
): () => void {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The version put off with ×, and until when. */
  let snoozed: { script: string; until: number } | undefined;
  const shown = () => root.querySelector(".update-bar");
  const check = async (force?: boolean) => {
    if (!current || shown() || (!force && Date.now() - last < MIN_GAP)) return;
    last = Date.now();
    // Offline, a server mid-restart, a proxy's error page: no script named, nothing to say yet.
    const next = appScript(await load().catch(() => ""));
    if (!next || next === current || shown()) return;
    if (snoozed && snoozed.script === next && Date.now() < snoozed.until) return;
    const bar = h("div", { class: "update-bar", role: "status" }, [
      h("span", { class: "ub-icon", "aria-hidden": "true" }),
      h("span", { class: "ub-text" }, S.A_NEW_VERSION_OF_THE_APP),
      h("button", { type: "button", class: "ub-reload", on: { click: () => location.reload() } }, S.RELOAD),
      h("button", {
        type: "button",
        class: "ub-close",
        "aria-label": S.NOT_NOW,
        title: S.NOT_NOW,
        on: {
          click: () => {
            snoozed = { script: next, until: Date.now() + SNOOZE };
            bar.remove();
          },
        },
      }),
    ]);
    // First in #app, as the old line was: it is fixed now, so it takes no room there.
    root.prepend(bar);
  };
  const onVisible = () => document.visibilityState === "visible" && void check();
  document.addEventListener("visibilitychange", onVisible);
  const every = setInterval(check, EVERY);
  const offConnect = api.onConnect((reconnect) => {
    clearTimeout(timer);
    if (reconnect) timer = setTimeout(check, Math.random() * SPREAD, true);
  });
  return () => {
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(every);
    clearTimeout(timer);
    offConnect();
    shown()?.remove();
  };
}
