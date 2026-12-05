// Lazy chunks start loading as their button is pointed at, focused or pressed, not only once it is clicked (PERF.md
// §5): the few hundred milliseconds between hovering and clicking (or between pointerdown and click on a phone) are
// usually enough for the chunk, its stylesheet included, to be in by the time it is opened. One listener on `root`
// for all of them. A chunk is asked for once; a failed load (offline) is tried again on the next hover.

/** A button (a CSS selector, matched with `closest`) and what loading its chunk takes. */
export type WarmRule = readonly [selector: string, load: () => Promise<unknown>];

export function warmOn(root: HTMLElement, rules: readonly WarmRule[], signal: AbortSignal): void {
  const pending = new Set(rules);
  const warm = (e: Event) => {
    const t = e.target;
    if (!pending.size || !(t instanceof Element)) return;
    for (const rule of pending) {
      if (!t.closest(rule[0])) continue;
      pending.delete(rule);
      rule[1]().catch(() => pending.add(rule));
    }
  };
  for (const type of ["pointerover", "focusin", "pointerdown"]) root.addEventListener(type, warm, { signal, passive: true });
}
