// Home (§7.1): what the pane next to the room list shows when no room is open. Signed in, three cards under the
// greeting start what people do here (UX review 07): a message, a room, Jump to. A guest is told what they can read and
// how to join in (§23.3).

import type { Ctx } from "../context.ts";
import { clear, h } from "../dom.ts";
import { JUMP } from "../jump.ts";
import type { View } from "../router.ts";
import { createScope } from "../scope.ts";
import * as S from "../strings/home.ts";
import { START } from "./rooms.ts";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** A card: its icon, what it does, a line under it; pressed, it sends `event` to the sidebar (or to Jump to). */
const card = (icon: string, label: string, line: (string | Node)[], event: () => Event) =>
  h("button", { type: "button", class: "start-card", on: { click: () => document.dispatchEvent(event()) } }, [
    h("span", { class: `ic ${icon}`, "aria-hidden": "true" }),
    h("strong", {}, label),
    h("span", {}, line),
  ]);

export function createHomeView({ store }: Pick<Ctx, "store">): View {
  const scope = createScope();
  let root: HTMLElement;
  const title = h("h1", {});
  const text = h("p", {});
  const mac = /Mac|iP/.test(navigator.platform);
  // Not for a guest, who can only read.
  const cards = h("div", { class: "start-cards" }, [
    card("i-edit", S.NEW_MESSAGE, [S.WRITE_TO_SOMEONE], () => new CustomEvent(START, { detail: "dm" })),
    card("i-hash", S.NEW_ROOM, [S.FOR_A_TEAM_OR_TOPIC], () => new CustomEvent(START, { detail: "room" })),
    card("i-search", S.JUMP_TO, [S.FIND_ANYTHING, h("kbd", { "aria-hidden": "true" }, mac ? "⌘K" : S.CTRL_K)], () => new Event(JUMP)),
  ]);
  const render = () => {
    const user = store.get().user;
    const name = firstName(user?.name ?? "");
    title.textContent = name ? S.welcome(name) : S.WELCOME;
    cards.hidden = !user;
    if (user) text.replaceChildren(S.PICK_A_ROOM_OR_A_CONVERSATION);
    else
      text.replaceChildren(
        S.READ_ANY_OF_THE_OPEN_AIR,
        h("a", { href: "/login" }, S.LOG_IN),
        S.OR,
        h("a", { href: "/signup" }, S.SIGN_UP),
        S.TO_JOIN,
      );
  };

  return {
    mount(el) {
      root = el;
      render();
      clear(root);
      root.append(h("section", { class: "welcome" }, [title, text, cards]));
      scope.defer(
        store.subscribe((s, prev) => {
          if (s.user !== prev.user) render();
        }),
      );
    },
    unmount() {
      scope.dispose();
      clear(root);
    },
  };
}
