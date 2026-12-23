import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JUMP } from "../../../web/src/jump.ts";
import type { View } from "../../../web/src/router.ts";
import { type AppState, createStore, initialState, type Store } from "../../../web/src/store.ts";
import { createHomeView } from "../../../web/src/views/home.ts";
import { START } from "../../../web/src/views/rooms.ts";

const user = { id: "u1", name: "Ada Lovelace", avatar: "" };

describe("home view (§7.1)", () => {
  let root: HTMLElement;
  let store: Store<AppState>;
  let view: View | undefined;

  beforeEach(() => {
    root = document.createElement("div");
    document.body.append(root);
    store = createStore<AppState>({ ...initialState(), user });
  });
  afterEach(() => {
    view?.unmount();
    view = undefined;
    root.remove();
  });

  function mount() {
    view = createHomeView({ store });
    view.mount(root, {});
  }

  it("greets the user by first name and says what to do next", () => {
    mount();
    expect(root.querySelector("section.welcome h1")!.textContent).toBe("Welcome, Ada!");
    expect(root.querySelector("section.welcome p")!.textContent).toMatch(/pick a room/i);
  });

  it("follows a name change", () => {
    mount();
    store.set({ user: { ...user, name: "Grace Hopper" } });
    expect(root.querySelector("section.welcome h1")!.textContent).toBe("Welcome, Grace!");
  });

  it("has cards that start a message, a room or Jump to (UX review 07)", () => {
    mount();
    const cards = [...root.querySelectorAll<HTMLButtonElement>(".start-cards > button")];
    expect(cards.map((c) => c.querySelector("strong")!.textContent)).toEqual(["New message", "New room", "Jump to"]);
    const sent: string[] = [];
    const onStart = (e: Event) => sent.push(`start:${(e as CustomEvent<string>).detail}`);
    const onJump = () => sent.push("jump");
    document.addEventListener(START, onStart);
    document.addEventListener(JUMP, onJump);
    try {
      for (const c of cards) c.click();
      cards[0]!.click(); // again: a new event each time
    } finally {
      document.removeEventListener(START, onStart);
      document.removeEventListener(JUMP, onJump);
    }
    expect(sent).toEqual(["start:dm", "start:room", "jump", "start:dm"]);
  });

  it("shows no cards to a guest, and shows them once they log in", () => {
    store.set({ user: null });
    mount();
    expect(root.querySelector<HTMLElement>(".start-cards")!.hidden).toBe(true);
    store.set({ user });
    expect(root.querySelector<HTMLElement>(".start-cards")!.hidden).toBe(false);
  });

  it("stops listening once unmounted", () => {
    mount();
    view!.unmount();
    view = undefined;
    store.set({ user: { ...user, name: "Grace" } });
    expect(root.textContent).toBe("");
  });
});
