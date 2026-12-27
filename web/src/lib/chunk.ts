// Lazy chunks that can be asked for again (QA BUG-327). Chromium keeps a failed import() in its module map: once a
// chunk couldn't be fetched (offline, a dropped connection), every later import() of it fails at once, without asking
// the network, until the page is reloaded. So what loads on first use (the recorder, search, the emoji picker, the
// viewer, …) stayed broken after the connection came back, though each caller tries again on the next click.
//
// After a failure, the chunk is asked for at its URL with a query: another module to the module map, fetched afresh.
// The URL comes from the error's message ("Failed to fetch dynamically imported module: <url>" in Chromium, "error
// loading dynamically imported module: <url>" in Firefox); without one (Safari says none) the failure stands, as
// before. What a retry loads is kept, so the chunk runs once however many callers ask.

/** Told as a chunk starts loading (+1) and as it is in or has failed (−1): the waiting line (ui/wait.ts, §7.9). */
let counted: (delta: 1 | -1) => void = () => {};
export function countChunks(count: typeof counted): void {
  counted = count;
}

/** The chunks loaded by a retry, by their URL. */
const retried = new Map<string, Promise<unknown>>();
let tries = 0;

/**
 * `load` (one `import()` of a lazy chunk, nothing more), asked for again at another URL if it failed. `importAgain`
 * is for tests.
 */
export function lazyChunk<T>(load: () => Promise<T>, importAgain: (url: string) => Promise<unknown> = (url) => import(url)): Promise<T> {
  counted(1);
  const loaded = load().catch((e: unknown) => {
    const url = /https?:\/\/[^\s"']+?\.js\b/.exec(e instanceof Error ? e.message : String(e))?.[0];
    if (!url) throw e;
    let again = retried.get(url);
    if (!again) {
      again = importAgain(`${url}?retry=${++tries}`);
      retried.set(url, again);
      // Failed too (still offline): the next try takes yet another URL.
      again.catch(() => retried.get(url) === again && retried.delete(url));
    }
    return again as Promise<T>;
  });
  const done = () => counted(-1);
  loaded.then(done, done);
  return loaded;
}
