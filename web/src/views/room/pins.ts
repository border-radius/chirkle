// The pin bar (§45): a part of the room header pill, after the room name, while the room has pinned messages (the
// floating header redesign; room.ts puts it there, and its list under the pill). It shows one pin at a time, newest
// first: its text (or "Attachment"), and "2 of 3" when there are more. Clicking it goes to that message, however far
// back, and moves on to the next older pin, so clicking again walks through them all. With more than one, a button
// lists them all, and whoever may pin (lib/rooms.ts canPin) gets an Unpin button. The pins come with the room, so
// a change anyone makes shows here live. A lazy chunk (room.ts loads it the first time a room has pins), with a
// stylesheet of its own (web/styles/pins.css).

import { h } from "../../dom.ts";
import { canPin, pinsOf } from "../../lib/rooms.ts";
import type { Pin, Room, User } from "../../lib/types.ts";
import * as S from "../../strings/room-pins.ts";

declare const PINS_CSS: string;

let sheet: Promise<void> | null = null;
let lists = 0; // for each bar's list id
/** Links pins.css once; resolves when it has loaded (or failed, to be tried again next time). */
export function loadStylesheet(): Promise<void> {
  sheet ??= new Promise((resolve) => {
    const failed = () => {
      link.remove();
      sheet = null;
      resolve();
    };
    const link = h("link", { rel: "stylesheet", href: PINS_CSS, on: { load: () => resolve(), error: failed } });
    document.head.append(link);
  });
  return sheet;
}

export interface PinBar {
  readonly el: HTMLElement;
  /**
   * The list of all pins the chevron opens: the room puts it under the header pill (the floating header redesign), as
   * the bar itself is a part of the pill. It works wherever it is.
   */
  readonly list: HTMLElement;
  update(room: Room | undefined, me: User | null): void;
  /** Shows this pin (one just made): later updates keep it. */
  show(message: string): void;
}

export function createPinBar(opts: {
  /** Go to the pinned message. */
  onOpen: (messageId: string) => void;
  /** Unpin it. */
  onUnpin: (messageId: string) => void;
  signal: AbortSignal;
}): PinBar {
  const { signal } = opts;
  const listId = `pin-list-${++lists}`;
  const label = h("span", { class: "pin-label" });
  const text = h("span", { class: "pin-text" });
  const main = h("button", { type: "button", class: "pin-main ic i-pin" }, [label, text]);
  const more = h("button", {
    type: "button",
    class: "icon-button pin-more ic i-chev",
    "aria-label": S.ALL_PINNED_MESSAGES,
    title: S.ALL_PINNED_MESSAGES,
    "aria-expanded": "false",
    "aria-controls": listId, // the list is under the header pill, not next to it
  });
  // The x icon, not a "×" character: a glyph sits on the text's baseline, lower than the icons beside it.
  const unpin = h("button", { type: "button", class: "icon-button pin-unpin ic i-x", "aria-label": S.UNPIN, title: S.UNPIN });
  const list = h("ul", { id: listId, class: "pin-list", hidden: true, "aria-label": S.PINNED_MESSAGES });
  const el = h("div", { class: "pin-bar", hidden: true, role: "region", "aria-label": S.PINNED_MESSAGES }, [
    h("div", { class: "pin-row" }, [main, more, unpin]),
    list,
  ]);

  let pins: readonly Pin[] = [];
  /** The pin shown, by its message: stays put when others are pinned or unpinned. */
  let current = "";
  let shownKey = "";

  const snippet = (p: Pin) => p.text || S.ATTACHMENT;
  const indexOf = () =>
    Math.max(
      0,
      pins.findIndex((p) => p.message === current),
    );

  function draw() {
    const i = indexOf();
    const p = pins[i];
    el.hidden = !p;
    if (!p) {
      setList(false);
      return;
    }
    current = p.message;
    label.textContent = pins.length > 1 ? S.pinnedOf(i + 1, pins.length) : S.PINNED_MESSAGE;
    text.textContent = snippet(p);
    main.title = snippet(p);
    main.setAttribute("aria-label", `${label.textContent}: ${snippet(p)}`);
    more.hidden = pins.length < 2;
    if (pins.length < 2) setList(false);
    if (!list.hidden) fillList();
  }

  function fillList() {
    list.replaceChildren(
      ...pins.map((p) =>
        h(
          "li",
          {},
          h(
            "button",
            {
              type: "button",
              class: p.message === current ? "current" : "",
              dataset: { message: p.message },
            },
            snippet(p),
          ),
        ),
      ),
    );
  }

  function setList(open: boolean) {
    list.hidden = !open;
    more.setAttribute("aria-expanded", String(open));
    el.classList.toggle("open", open);
    if (open) fillList();
  }

  main.addEventListener(
    "click",
    () => {
      const p = pins[indexOf()];
      if (!p) return;
      opts.onOpen(p.message);
      // On to the next older one (back to the newest after the last).
      const next = pins[(indexOf() + 1) % pins.length];
      if (next) current = next.message;
      draw();
    },
    { signal },
  );
  more.addEventListener("click", () => setList(list.hidden !== false), { signal });
  unpin.addEventListener(
    "click",
    () => {
      const p = pins[indexOf()];
      if (p) opts.onUnpin(p.message);
    },
    { signal },
  );
  list.addEventListener(
    "click",
    (e) => {
      const b = (e.target as Element).closest<HTMLElement>("button[data-message]");
      if (!b) return;
      current = b.dataset.message!;
      setList(false);
      draw();
      opts.onOpen(current);
    },
    { signal },
  );
  // On the bar and on the list (which the room puts elsewhere): Escape closes the list.
  const closeOnEscape = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || list.hidden) return;
    e.preventDefault();
    setList(false);
    more.focus();
  };
  el.addEventListener("keydown", closeOnEscape, { signal });
  list.addEventListener("keydown", closeOnEscape, { signal });

  function update(room: Room | undefined, me: User | null) {
    pins = pinsOf(room);
    unpin.hidden = !room || !canPin(room, me);
    const key = JSON.stringify([pins, unpin.hidden]);
    if (key === shownKey) return;
    shownKey = key;
    draw();
  }

  function show(message: string) {
    current = message;
    // Not in the list yet: the room's update draws it.
    if (pins.some((p) => p.message === message)) draw();
  }

  return { el, list, update, show };
}
