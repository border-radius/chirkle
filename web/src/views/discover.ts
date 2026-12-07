// Discover collections (DESIGN.md §46, improvement 32): /discover, a page of everyone's public collections in place of
// the room, opened by the compass in the sidebar's Collections heading. A frosted heading with search, Popular / New /
// Following, and a grid of cards like the sidebar's (a 2×2 mosaic of the newest pictures, the name, the owner's face
// and name, how many items) with Follow on each mosaic's corner, which keeps the collection in your sidebar. On a phone
// it takes the screen, with a way back to the room list.
//
// A lazy chunk (app.ts) with its stylesheet (styles/discover.css, which Room groups' page uses too).

import { errorMessage } from "../api.ts";
import type { Ctx } from "../context.ts";
import { clear, h } from "../dom.ts";
import type { CollectionItem } from "../lib/types.ts";
import type { View } from "../router.ts";
import { createScope, type Scope } from "../scope.ts";
import * as S from "../strings/discover.ts";
import { avatar } from "../ui/avatar.ts";

declare const DISCOVER_CSS: string;

/** The stylesheet, linked once: the page shows once it is in (or failed), so never unstyled. */
let sheet: Promise<void> | null = null;
export function loadStylesheet(): Promise<void> {
  sheet ??= new Promise((resolve) => {
    const failed = () => {
      link.remove();
      sheet = null;
      resolve();
    };
    const link = h("link", { rel: "stylesheet", href: DISCOVER_CSS, on: { load: () => resolve(), error: failed } });
    document.head.append(link);
  });
  return sheet;
}

type Sort = "popular" | "new" | "following";

/** A card, as GET /api/chat/discover answers. */
export interface Card {
  id: string;
  name: string;
  items: number;
  last_added: string;
  owner: { id: string; name: string; avatar?: string };
  followers: number;
  following: boolean;
  mine: boolean;
  preview: Pick<CollectionItem, "id" | "file" | "video" | "poster">[];
}

/** The tints of a mosaic's empty squares, by the collection's id, so a card keeps its colour. */
const HUES = ["#e8a33d", "#7b3fe4", "#22803a", "#1d63d8", "#c42a7c", "#d9480f", "#00796b", "#5536d0"];
const hueOf = (id: string) => HUES[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

/** Typing waits this long before it searches. */
const SEARCH_MS = 250;

export function createDiscoverView({ api, store, collections }: Pick<Ctx, "api" | "store" | "collections">): View {
  let scope: Scope = createScope();
  let root: HTMLElement | null = null;
  let sort: Sort = "popular";
  let query = "";
  let page = 1;
  let cards: Card[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const grid = h("ul", { class: "disc-grid" });
  const status = h("p", { class: "disc-status", role: "status" });
  const more = h("button", { type: "button", class: "disc-more", on: { click: () => void load(page + 1) } }, S.SHOW_MORE);
  const search = h("input", {
    type: "search",
    placeholder: S.SEARCH_PUBLIC_COLLECTIONS,
    "aria-label": S.SEARCH_PUBLIC_COLLECTIONS,
    on: {
      input: () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          query = search.value.trim();
          void load(1);
        }, SEARCH_MS);
      },
    },
  });
  const tabs = (["popular", "new", "following"] as const).map((v) =>
    h(
      "button",
      {
        type: "button",
        role: "tab",
        "aria-selected": String(v === sort),
        dataset: { sort: v },
        on: {
          click: () => {
            if (sort === v) return;
            sort = v;
            for (const t of tabs) t.setAttribute("aria-selected", String(t.dataset.sort === sort));
            void load(1);
          },
        },
      },
      [S.sortLabel(v), v === "following" ? h("span", { class: "n" }) : null],
    ),
  );
  /** How many you follow, on the Following tab (from the sidebar's list). */
  const following = () => {
    const n = store.get().collections?.subs.length ?? 0;
    const el = tabs[2]?.querySelector(".n");
    if (el) el.textContent = n ? String(n) : "";
  };

  const page$ = h("section", { class: "discover", "aria-labelledby": "disc-title" }, [
    h("header", { class: "disc-head" }, [
      h("a", { href: "/", class: "back ic i-back", "aria-label": S.BACK_TO_ROOMS }),
      h("span", { class: "disc-mark", "aria-hidden": "true" }),
      h("h1", { id: "disc-title" }, S.DISCOVER),
      h("label", { class: "disc-search" }, [h("span", { class: "ic i-search", "aria-hidden": "true" }), search]),
    ]),
    h("p", { class: "disc-lead" }, S.LEAD),
    h("div", { class: "disc-sorts", role: "tablist", "aria-label": S.SORT }, tabs),
    status,
    grid,
    more,
  ]);

  function thumbs(c: Card) {
    return h(
      "span",
      { class: "thumbs", "aria-hidden": "true" },
      [0, 1, 2, 3].map((i) => {
        const it = c.preview[i];
        const src = !it ? "" : it.video ? (it.poster ? api.itemPosterUrl(it) : "") : api.itemUrl(it, "240x240");
        return src ? h("img", { src, alt: "", loading: "lazy", decoding: "async" }) : h("i", {});
      }),
    );
  }

  function followButton(c: Card) {
    const b = h("button", {
      type: "button",
      class: "disc-follow",
      "aria-pressed": String(c.following),
      "aria-label": S.followLabel(c.following, c.name),
      on: {
        click: async () => {
          const on = !c.following;
          b.disabled = true;
          try {
            await api.request("/api/chat/subs", { method: "POST", body: { collection: c.id, on } });
            c.following = on;
            c.followers += on ? 1 : -1;
            b.setAttribute("aria-pressed", String(on));
            b.setAttribute("aria-label", S.followLabel(on, c.name));
            b.textContent = on ? S.FOLLOWING : S.FOLLOW;
            collections.refresh();
            status.textContent = "";
          } catch (e) {
            status.textContent = S.couldntFollow(on, c.name, errorMessage(e));
          }
          b.disabled = false;
        },
      },
      signal: scope.signal,
    });
    b.textContent = c.following ? S.FOLLOWING : S.FOLLOW;
    return b;
  }

  function card(c: Card) {
    const face = avatar({ id: c.owner.id, name: c.owner.name, avatar: c.owner.avatar ?? "" }, 24, api.avatarUrl);
    const li = h("li", {}, [
      h("a", { href: `/c/${c.id}`, class: "disc-card" }, [
        thumbs(c),
        h("span", { class: "disc-name" }, c.name),
        h("span", { class: "disc-meta" }, [
          face,
          h("span", {}, c.mine ? S.YOU : c.owner.name),
          h("span", { class: "disc-n" }, S.items(c.items)),
        ]),
      ]),
      c.mine ? null : followButton(c),
    ]);
    li.style.setProperty("--hue", hueOf(c.id) ?? HUES[0]!);
    return li;
  }

  function render() {
    grid.replaceChildren(...cards.map(card));
    if (!cards.length) status.textContent = query ? S.nothingMatches(query) : S.empty(sort);
    more.hidden = !hasMore;
  }

  let hasMore = false;
  let issued = 0;
  async function load(n: number) {
    const s = scope;
    const seq = ++issued;
    more.disabled = true;
    if (n === 1) status.textContent = S.LOADING;
    try {
      const q = new URLSearchParams({ sort, page: String(n) });
      if (query) q.set("q", query);
      const res = await api.request<{ items: Card[]; more: boolean }>(`/api/chat/discover?${q}`, { signal: s.signal });
      if (!s.active || seq !== issued) return;
      page = n;
      cards = n === 1 ? res.items : [...cards, ...res.items];
      hasMore = res.more;
      status.textContent = "";
      render();
    } catch (e) {
      if (!s.active || seq !== issued) return;
      status.textContent = S.couldntLoad(errorMessage(e));
    }
    more.disabled = false;
  }

  return {
    mount(el) {
      root = el;
      scope = createScope();
      clear(el);
      el.append(page$);
      following();
      scope.defer(store.subscribe((s, prev) => s.collections !== prev.collections && following()));
      scope.defer(() => clearTimeout(timer));
      void load(1);
    },
    unmount() {
      scope.dispose();
      if (root) clear(root);
      root = null;
    },
  };
}
