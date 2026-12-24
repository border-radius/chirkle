// A collection's page (§31), against a stand-in API: what the viewer pages in, and what a refused Subscribe says. The
// rest is in tests/e2e/collections.spec.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Api, ApiError } from "../../../web/src/api.ts";
import type { CollectionItem } from "../../../web/src/lib/types.ts";
import { PAGE } from "../../../web/src/views/collection/calls.ts";
import { mountCollection } from "../../../web/src/views/collection/page.ts";
import type { ViewerOptions } from "../../../web/src/views/room/viewer.ts";
import { installIntersectionObserver } from "../../support/dom.ts";

const viewer = vi.hoisted(() => ({ opened: null as unknown }));
vi.mock("../../../web/src/views/room/viewer.ts", () => ({
  openViewer: async (o: unknown) => {
    viewer.opened = o;
  },
}));

const item = (n: number): CollectionItem => ({
  id: `item${String(n).padStart(11, "0")}`,
  collection: "c1",
  file: `${n}.png`,
  name: `${n}.png`,
  video: false,
  poster: false,
  created: `2026-12-10 10:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}.000Z`,
});

describe("a collection's page (§31)", () => {
  let root: HTMLElement;
  let ac: AbortController;
  let io: ReturnType<typeof installIntersectionObserver>;
  /** Newest first, as the server lists them. */
  const all = Array.from({ length: PAGE + 5 }, (_, i) => item(PAGE + 5 - i));

  beforeEach(() => {
    root = document.createElement("main");
    document.body.append(root);
    ac = new AbortController();
    io = installIntersectionObserver();
    viewer.opened = null;
  });
  afterEach(() => {
    ac.abort();
    root.remove();
    io.restore();
  });

  async function mount(over: (path: string) => unknown = () => undefined) {
    const request = vi.fn(async (path: string, o: { query?: Record<string, unknown> } = {}) => {
      const other = over(path);
      if (other instanceof Error) throw other;
      if (path.includes("collection_items")) {
        const before = /id < "([^"]+)"/.exec(String(o.query?.filter))?.[1];
        const from = before ? all.findIndex((x) => x.id === before) + 1 : 0;
        return { items: all.slice(from, from + Number(o.query?.perPage)) };
      }
      return { id: "c1", name: "Pets", public: true, owner: "ada", items: all.length };
    });
    await mountCollection(root, {
      api: { request, itemUrl: () => "/x.png", itemPosterUrl: () => "/p.png" } as unknown as Api,
      service: { start() {}, stop() {}, refresh() {}, seen() {} },
      me: () => ({ id: "bob", name: "Bob", avatar: "" }),
      list: () => ({ mine: [], subs: [] }),
      watch: () => () => {},
      when: (c) => c,
      signal: ac.signal,
      id: "c1",
      navigate: () => {},
    });
  }
  const shown = () => [...root.querySelectorAll<HTMLElement>(".coll-cell")].map((c) => c.dataset.item);

  it("the items the viewer pages in are in the grid too, in their place (QA BUG-310)", async () => {
    await mount();
    expect(shown()).toEqual(all.slice(0, PAGE).map((x) => x.id));
    root.querySelector<HTMLButtonElement>(".media-tile")!.click();
    await vi.waitFor(() => expect(viewer.opened).not.toBeNull());
    const o = viewer.opened as ViewerOptions;
    const got = await o.page(true, o.images[0]!.message);
    expect(got.messages).toHaveLength(5);
    expect(shown()).toEqual(all.map((x) => x.id));
  });

  it("a refused Subscribe says what failed (QA BUG-316)", async () => {
    await mount((path) => (path === "/api/chat/subs" ? new ApiError("Too many requests.", 429) : undefined));
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Subscribe")!.click();
    await vi.waitFor(() => expect(root.querySelector(".coll-notice")!.textContent).toBe("Couldn't subscribe. Too many requests."));
  });
});
