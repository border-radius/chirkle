// App shell and boot (§7.1): restores the session, starts the room sync and unread counts and the tab's unread badge
// (§22.4), wires the router, header and logout (offered on the profile page, §22.2). Without a session the app is open
// to guests, who read the Open Air rooms and can log in or sign up from the header (§23.3).

import { createRoomActions } from "./actions.ts";
import type { Api } from "./api.ts";
import { type Cache, createCache, forgetGone } from "./cache.ts";
import { createCollections } from "./collections.ts";
import type { Ctx } from "./context.ts";
import { clear, h } from "./dom.ts";
import { createDrafts } from "./drafts.ts";
import { startFavicon } from "./favicon.ts";
import { createGroups } from "./groups.ts";
import { createHeader } from "./header.ts";
import { startJumpTo } from "./jump.ts";
import { lazyView } from "./lazy.ts";
import { lazyChunk } from "./lib/chunk.ts";
import { roomTitle } from "./lib/rooms.ts";
import { formatTime, parsePb } from "./lib/time.ts";
import type { User } from "./lib/types.ts";
import { createPrefetch } from "./prefetch.ts";
import { createRenewal } from "./renewal.ts";
import { createRouter, here, type Router, type View } from "./router.ts";
import { startSite } from "./site.ts";
import { type AppState, createStore, initialState, type Store } from "./store.ts";
import * as S from "./strings/app.ts";
import { createSync } from "./sync.ts";
import { avatar } from "./ui/avatar.ts";
import { startWaitLine } from "./ui/wait.ts";
import { createUnread } from "./unread.ts";
import { startUpdates } from "./update.ts";
import { createCollectionView } from "./views/collection.ts";
import { createHomeView } from "./views/home.ts";
import { createRoomView } from "./views/room.ts";
import { createRoomsView } from "./views/rooms.ts";

export interface App {
  store: Store<AppState>;
  router: Router;
  /** End the session and go home, as a guest (what the profile page's Log out does). */
  logOut(): void;
  stop(): void;
}

/** notify.ts's NOTIFY_KEY (§34): someone here turned notifications on. */
export const NOTIFY_KEY = "chat.notify";

/**
 * The pages for logging in, signing up, and the emailed link that sets a new password (§39): never where to go back
 * to after logging in.
 */
const isAuthPage = (path: string) => path === "/login" || path === "/signup" || path.startsWith("/reset-password/");

/** Starts the main view of the mounted layout over (a room that came back, §23.4): one per app. */
interface Panes {
  reload: () => void;
}

/**
 * Page layout (§7.1): the room list as a sidebar next to the main view. New params remount only the
 * main view, so switching rooms keeps the sidebar (and anything typed into it).
 */
/** Rooms kept after you leave them (`keeps`), the latest first out of these many. */
const KEPT_ROOMS = 3;

/**
 * Parked rooms stay in the page, under `content-visibility: hidden`, where the browser supports it: their styles and
 * layout are kept, so coming back restyles and lays out only what changed meanwhile. Taken out of the page, a room's
 * every element was restyled and laid out again on its return: ~200 ms of a switch back at 4× CPU (PERF.md §20).
 * Behind the pane's own background (z-index), out of the flow, and the same size as the room on show, so that showing
 * it again changes no box. Browsers without it (Safari before 18) take the room out of the page, as before.
 */
const HIDE_IN_PLACE = typeof CSS !== "undefined" && CSS.supports?.("content-visibility", "hidden");
const PARKED_STYLE = { position: "absolute", inset: "0", "z-index": "-1", "content-visibility": "hidden" };
/** Parked: also out of the accessibility tree (aria-hidden), and so out of the tests' role and label queries. */
const setParked = (el: HTMLElement, on: boolean) => {
  for (const [k, v] of Object.entries(PARKED_STYLE)) el.style.setProperty(k, on ? v : "");
  if (on) el.setAttribute("aria-hidden", "true");
  else el.removeAttribute("aria-hidden");
};

/**
 * The sidebar and a pane beside it. With `keeps` (rooms), a room you leave for another is kept, hidden (setParked), live
 * (View.park), for the last KEPT_ROOMS: going back puts it back as it was, with what came meanwhile, nothing fetched or
 * built again (PERF.md §5). Not one opened at a message (/r/:id/m/:msgId), which goes to it.
 */
function withSidebar(panes: Panes, sidebar: () => View, main: () => View, layoutClass = "", keeps = false): () => View {
  return () => {
    const side = sidebar();
    let pane = main();
    const content = h("div", { class: "pane" });
    /** Where `pane` is mounted: `content`, or with `keeps` an element of its own in it, which goes with it when parked. */
    let at: HTMLElement = content;
    const place = () => {
      if (!keeps) return content;
      const el = content.appendChild(h("div", { class: "kept" }));
      el.style.height = "100%"; // as the pane, for the room's own scrolling (here: the CSS budget is full)
      return el;
    };
    /** Parked rooms by id, the longest parked first. */
    const parked = new Map<string, { view: View; at: HTMLElement }>();
    const drop = (p: { view: View; at: HTMLElement }) => {
      p.view.unmount();
      if (p.at !== content) p.at.remove();
    };
    let root: HTMLElement;
    let current: Record<string, string> = {};
    // A fresh view rather than a remount: late async work of the old one must not see itself as active.
    const fresh = () => {
      drop({ view: pane, at });
      // The same room parked goes too: parked again over it, it would stay, live and hidden, for good (QA BUG-315).
      const same = parked.get(current.id ?? "");
      if (same) drop(same);
      parked.delete(current.id ?? "");
      pane = main();
      at = place();
      pane.mount(at, current);
    };
    const keepable = (p: Record<string, string>) => keeps && !!p.id && !p.msgId;
    return {
      mount(el, params) {
        root = el;
        current = params;
        panes.reload = fresh;
        // Said on the app's root for its styles (the app bar), not found by `#app:has(.layout)`: a :has() on the root
        // made the browser restyle the page on every change in it, a burst of messages ~15× over (PERF.md §17).
        if (el.parentElement) el.parentElement.dataset.layout = layoutClass || "page";
        const aside = h("aside", { class: "sidebar" });
        el.replaceChildren(h("div", { class: `layout ${layoutClass}`.trim() }, [aside, content]));
        side.mount(aside, {});
        at = place();
        pane.mount(at, params);
      },
      update(params) {
        const left = current;
        current = params;
        if (!keepable(left) || !keepable(params) || left.id === params.id || !pane.park) return fresh();
        pane.park();
        if (HIDE_IN_PLACE) {
          content.style.position = "relative"; // what a parked room is placed in
          setParked(at, true);
        } else at.remove();
        parked.set(left.id!, { view: pane, at });
        const back = parked.get(params.id!);
        parked.delete(params.id!);
        if (back) {
          if (HIDE_IN_PLACE) setParked(back.at, false);
          else content.append(back.at);
          pane = back.view;
          at = back.at;
        }
        if (!back?.view.resume?.()) {
          if (back) drop(back);
          pane = main();
          at = place();
          pane.mount(at, params);
        }
        for (const [id, p] of parked) {
          if (parked.size <= KEPT_ROOMS) break;
          parked.delete(id);
          drop(p);
        }
      },
      unmount() {
        if (panes.reload === fresh) panes.reload = () => {};
        for (const p of parked.values()) drop(p);
        parked.clear();
        pane.unmount();
        side.unmount();
        if (root.parentElement) delete root.parentElement.dataset.layout;
        clear(root);
      },
    };
  };
}

/** The rooms kept for opening fast (§7.5), and the thumbnails the service worker kept (sw.ts, FILES). */
function forgetCached(cache: Cache) {
  cache.clear();
  void globalThis.caches?.delete("chat-files").catch(() => {});
}

export function startApp(deps: { api: Api; root: HTMLElement }): App {
  const { api, root } = deps;
  // A session that ran out while the app was closed was never ended (endSession): what it left goes now.
  const expired = api.forgetExpired();
  const store = createStore<AppState>({ ...initialState(), user: api.currentUser(), away: document.visibilityState === "hidden" });
  const cache = createCache();
  const sync = createSync({ api, store, cache });
  const unread = createUnread({ api, store });
  const collections = createCollections({ api, store });
  const groups = createGroups({ api, store });
  const drafts = createDrafts(() => store.get().user?.id ?? "");
  if (expired) {
    drafts.clear(expired);
    forgetCached(cache);
  }
  const offGone = forgetGone(cache, store);
  const prefetch = createPrefetch({ api, store, cache });
  const panes: Panes = { reload: () => {} };
  /** Notifications (§34), a lazy chunk loaded only once they are on: its stop. */
  let notify: Promise<() => void> | null = null;
  const startNotify = () => {
    try {
      if (notify || !store.get().user || !localStorage.getItem(NOTIFY_KEY)) return;
    } catch {
      return;
    }
    const loading = lazyChunk(() => import("./notify.ts")).then(
      (m) => m.startNotify({ api, store, title: roomTitle, navigate: (path) => router.navigate(path) }),
      () => {
        if (notify === loading) notify = null; // tried again next time
        return () => {};
      },
    );
    notify = loading;
  };
  const stopNotify = () => {
    void notify?.then((stop) => stop());
    notify = null;
  };
  /** Start following the rooms (and, signed in, the unread counts and prefetching, §7.5) as whoever is logged in now, or as a guest. */
  let running = false;
  const startSession = () => {
    running = true;
    sync.start();
    if (!store.get().user) return;
    unread.start();
    collections.start();
    groups.start();
    prefetch.start();
    startNotify();
  };
  /** The page a guest was on before going to log in or sign up: where logging in takes them back to (§23.3). */
  let lastPage = isAuthPage(here()) ? "/" : here();
  const onNavigate = (path: string) => {
    if (!isAuthPage(path)) lastPage = path;
    // Who you are, at the sidebar's foot (your saved messages, §16.8) and in the app bar (your settings): lit while there.
    for (const a of root.querySelectorAll("a.me-link")) {
      if (path === a.getAttribute("href")) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    // Discover and Room groups (§46, §47): their sidebar buttons are lit while their page is open.
    for (const b of root.querySelectorAll<HTMLElement>("button[data-page]"))
      b.setAttribute("aria-pressed", String(path === b.dataset.page));
  };

  const header = createHeader({ api, store });
  const main = h("main", { class: "app-main" });
  clear(root);
  root.append(header.el, main);

  /** Drop everything that belonged to the logged-in user. The session itself is left as it is. */
  function endSession() {
    if (!running) return; // logging out ends it before the auth change would (QA BUG-62)
    running = false;
    // Reads still waiting go out now, while the session is there. After another tab switched it to someone else,
    // this sends nothing: a reader only sends as the user it was opened for.
    unread.flush();
    unread.stop();
    collections.stop();
    groups.stop();
    prefetch.stop();
    stopNotify();
    sync.stop();
    void api.unsubscribeAll().catch(() => {});
    drafts.clear(store.get().user?.id ?? "");
    forgetCached(cache);
    // Loads still out count themselves back down as they end.
    store.set({ ...initialState(), site: store.get().site, listLoads: store.get().listLoads });
  }

  /**
   * Someone else is logged in now (or nobody): everything that belonged to the previous one goes, the rooms are
   * followed again as the new one (or as a guest), and the views start over.
   */
  function switchTo(next: User | null, after = "/") {
    const fromAuthPage = isAuthPage(here());
    endSession();
    if (next) store.set({ user: next });
    startSession();
    // Logged in from the login page: back to the room you were reading. Logged out: home (or `after`).
    if (next && fromAuthPage) history.replaceState(null, "", lastPage);
    if (!next) {
      history.replaceState(null, "", after);
      // After a logout, whoever logs in next starts from home, not from the page the previous user was on (their
      // profile, a room; QA BUG-59). An expired session is logged back into where it was.
      if (!isAuthPage(after)) lastPage = "/";
    }
    router.remount();
  }

  /** `after`: where to go, as a guest. */
  function logOut(after = "/") {
    // End the session before clearing it, so the auth-change listener below sees nothing left to do.
    endSession();
    api.logOut();
    switchTo(null, after);
  }
  /** The session ran out or was revoked: the login page, and back to this page once logged in again. */
  const expire = () => logOut("/login");

  const renewal = createRenewal({ api, store, expire });
  const onVisible = () => {
    // Before the room view's own listener (registered later) reads what is on screen.
    store.set({ away: document.visibilityState === "hidden" });
    if (document.visibilityState === "visible") renewal.visible();
  };

  /**
   * The session is shared by every tab of this browser. When another tab logs out or logs in as someone else,
   * follow it: otherwise this tab would keep showing one user while its requests go out as another (or as nobody).
   */
  function onAuthChange() {
    const next = api.currentUser();
    const cur = store.get().user;
    if (next?.id === cur?.id) {
      // Same user: our own login/refresh, or a profile change (here or in another tab, BUG-33): followed, the handle and
      // being a moderator too (QA BUG-317). Both come from api.ts toUser, so their keys are in the same order.
      if (JSON.stringify(next) !== JSON.stringify(cur)) store.set({ user: next });
      return;
    }
    // Views mounted for the previous user (or the guest) hold its subscriptions and state: they start over.
    switchTo(next);
  }

  const ctx: Ctx = {
    api,
    store,
    sync,
    unread,
    collections,
    groups,
    actions: createRoomActions({ api, store }),
    navigate: (hash) => router.navigate(hash),
    reopen: () => panes.reload(),
    drafts,
    cache,
    logOut,
    notify: startNotify,
    early: prefetch,
  };
  const rooms = () => createRoomsView(ctx);
  /** "Mentions & replies" (§41): a lazy chunk, given what it needs of app.js. */
  const inboxPage = (): View => {
    let stop = new AbortController();
    return {
      mount(el) {
        stop = new AbortController();
        const { signal } = stop;
        el.replaceChildren(h("p", { class: "empty", role: "status" }, S.LOADING));
        lazyChunk(() => import("./views/inbox.ts")).then(
          (m) =>
            void (
              !signal.aborted &&
              m.mountInbox(el, {
                api,
                store,
                signal,
                avatar: (u) => avatar(u, 32, api.avatarUrl),
                roomName: (id) => {
                  const r = store.get().rooms.get(id);
                  return r ? roomTitle(r, store.get().user) : "";
                },
                when: (c) => formatTime(parsePb(c)),
              })
            ),
          () => {
            if (!signal.aborted) el.textContent = S.COULDNT_OPEN_YOUR_MENTIONS_AND_REPLIES;
          },
        );
      },
      unmount() {
        stop.abort();
      },
    };
  };
  const roomPage = withSidebar(panes, rooms, () => createRoomView(ctx), "", true);

  /** The login and signup page (a lazy chunk), started at once for someone not signed in: it is what they may want first. */
  let loginChunk: Promise<typeof import("./views/login.ts")> | null = null;
  const loadLogin = () => {
    loginChunk ??= lazyChunk(() => import("./views/login.ts")).catch((e: unknown) => {
      loginChunk = null;
      throw e;
    });
    return loginChunk;
  };
  if (!store.get().user) void loadLogin().catch(() => {});
  const authPage = (mode: "login" | "signup" | "reset") => () =>
    lazyView(
      () =>
        loadLogin().then((m) =>
          m.createLoginView({
            api,
            store,
            mode,
            onLogin: (user) => {
              // Usually followed already: logging in changed the session (onAuthChange).
              if (store.get().user?.id !== user.id) switchTo(user);
              router.navigate(lastPage);
            },
          }),
        ),
      S.COULDNT_OPEN_THIS_PAGE_CHECK_YOUR,
    );
  /** Settings (a lazy chunk). */
  const profilePage = () =>
    lazyView(
      // Shown once its stylesheet is in (all of Settings' styles are in it), so never unstyled.
      () =>
        lazyChunk(() => import("./views/profile.ts")).then(async (m) => {
          await m.loadStylesheet();
          return m.createProfileView(ctx);
        }),
      S.COULDNT_OPEN_SETTINGS_CHECK_YOUR_CONNECTION,
    );
  /** Site settings, an admin's (§50): a lazy chunk, with Settings' stylesheet. */
  const sitePage = () =>
    lazyView(
      () =>
        lazyChunk(() => import("./views/site.ts")).then(async (m) => {
          await m.loadStylesheet();
          return m.createSiteView(ctx);
        }),
      S.COULDNT_OPEN_SETTINGS_CHECK_YOUR_CONNECTION,
    );
  /** An invite link's page (§44, a lazy chunk). */
  const invitePage = () =>
    lazyView(() => lazyChunk(() => import("./views/invite.ts")).then((m) => m.createInviteView(ctx)), S.COULDNT_OPEN_THIS_PAGE_CHECK_YOUR);
  /** Discover collections (§46) and Room groups (§47): lazy chunks, shown once their stylesheet is in. */
  const discoverPage = () =>
    lazyView(
      () =>
        lazyChunk(() => import("./views/discover.ts")).then(async (m) => {
          await m.loadStylesheet();
          return m.createDiscoverView(ctx);
        }),
      S.COULDNT_OPEN_THIS_PAGE_CHECK_YOUR,
    );
  const groupsPage = () =>
    lazyView(
      () =>
        lazyChunk(() => import("./views/groups.ts")).then(async (m) => {
          await m.loadStylesheet();
          return m.createGroupsView(ctx);
        }),
      S.COULDNT_OPEN_THIS_PAGE_CHECK_YOUR,
    );
  /** A room group's invite link (§47.3), a lazy chunk with the room invite page. */
  const joinPage = () =>
    lazyView(() => lazyChunk(() => import("./views/invite.ts")).then((m) => m.createJoinView(ctx)), S.COULDNT_OPEN_THIS_PAGE_CHECK_YOUR);
  /** A guest's list is the Open Air rooms: loaded and empty, the server has none. */
  function noOpenAir() {
    const s = store.get();
    return !s.user && s.roomsStatus === "ready" && !s.rooms.size;
  }
  const router = createRouter({
    onNavigate,
    root: main,
    isAuthed: () => store.get().user !== null,
    noOpenAir,
    routes: [
      { pattern: "/login", public: true, guestOnly: true, view: authPage("login") },
      { pattern: "/signup", public: true, guestOnly: true, view: authPage("signup") },
      // The emailed link (§39): logged in or not, it sets that account's password.
      { pattern: "/reset-password/:token", public: true, view: authPage("reset") },
      // Guests see the Open Air rooms (§23.3); a room they can't see says it doesn't exist.
      // ...unless there are none: then there is nothing to read, and they go to log in (and back here after).
      { pattern: "/", public: true, openAir: true, view: withSidebar(panes, rooms, () => createHomeView(ctx), "home") },
      { pattern: "/r/:id", public: true, openAir: true, view: roomPage },
      { pattern: "/r/:id/m/:msgId", public: true, openAir: true, view: roomPage },
      { pattern: "/c/:id", public: true, view: withSidebar(panes, rooms, () => createCollectionView(ctx)) },
      // A private room's invite link (§44): guests are asked to log in or sign up, and come back to it.
      { pattern: "/invite/:token", public: true, view: withSidebar(panes, rooms, invitePage) },
      { pattern: "/me", view: withSidebar(panes, rooms, profilePage) },
      { pattern: "/site", view: withSidebar(panes, rooms, sitePage) },
      { pattern: "/inbox", view: withSidebar(panes, rooms, inboxPage) },
      { pattern: "/discover", view: withSidebar(panes, rooms, discoverPage) },
      { pattern: "/groups", view: withSidebar(panes, rooms, groupsPage) },
      // A room group's invite link (§47.3): as a room's, guests are asked to log in or sign up, and come back to it.
      { pattern: "/join/:token", public: true, view: withSidebar(panes, rooms, joinPage) },
    ],
  });

  // The guest's list loaded empty: off to log in. (A room appearing later lets them back; nothing else moves them.)
  let wasEmpty = noOpenAir();
  const offOpenAir = store.subscribe(() => {
    if (noOpenAir() === wasEmpty) return;
    wasEmpty = !wasEmpty;
    if (wasEmpty) router.refresh();
  });
  const stopJumpTo = startJumpTo({ api, store, root, navigate: (path) => router.navigate(path) });
  const offAuth = api.onAuthChange(onAuthChange);
  // A file dropped where nothing takes it must not make the browser open it and leave the app (QA BUG-27).
  // The room and the profile picture handle their own drops; this only cancels the browser's default.
  const swallowFileDrag = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
  };
  window.addEventListener("dragover", swallowFileDrag);
  window.addEventListener("drop", swallowFileDrag);
  document.addEventListener("visibilitychange", onVisible);
  const onStorage = (e: StorageEvent) => (e.key === NOTIFY_KEY || e.key === null) && startNotify();
  window.addEventListener("storage", onStorage);
  const stopSite = startSite(api, store);
  const stopFavicon = startFavicon(store);
  const stopUpdates = startUpdates(api, root);
  const stopWaitLine = startWaitLine();
  startSession();
  router.start();

  // A restored session is checked (and renewed) once the room list is in.
  renewal.renewSoon();
  // A live connection the server closed may have been a ban's (§36) or a revoked session's: checked again.
  const offConnect = api.onConnect((reconnect) => reconnect && renewal.renew());

  return {
    store,
    router,
    logOut,
    stop() {
      offAuth();
      offConnect();
      renewal.stop();
      window.removeEventListener("dragover", swallowFileDrag);
      window.removeEventListener("drop", swallowFileDrag);
      document.removeEventListener("visibilitychange", onVisible);
      stopJumpTo();
      offOpenAir();
      window.removeEventListener("storage", onStorage);
      stopNotify();
      header.stop();
      stopFavicon();
      stopUpdates();
      stopWaitLine();
      stopSite();
      offGone();
      router.stop();
      unread.stop();
      collections.stop();
      groups.stop();
      prefetch.stop();
      sync.stop();
      clear(root);
    },
  };
}
