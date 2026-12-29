// The site settings page (§50, views/site.ts) against a real server: what each card saves, the rest of the app following,
// what a refusal says, and that only an admin gets it.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { View } from "../../../web/src/router.ts";
import { type AppState, createStore, initialState, type Store } from "../../../web/src/store.ts";
import { createSiteView, logoProblem } from "../../../web/src/views/site.ts";
import { type SignedUp, signedUp } from "../../support/api.ts";
import { pngFile } from "../../support/files.ts";
import { testServer } from "../../support/server.ts";
import { runSql } from "../../support/sql.ts";

const sql = (q: string, params: Record<string, string> = {}) => runSql(testServer().url, [{ sql: q, params }]);

it("logoProblem: the server's types, up to 1 MB", () => {
  expect(logoProblem(pngFile())).toBe("");
  expect(logoProblem({ type: "image/svg+xml", size: 10 })).toBe("");
  expect(logoProblem({ type: "text/plain", size: 10 })).toMatch(/SVG, PNG/);
  expect(logoProblem({ type: "image/png", size: 1024 * 1024 + 1 })).toMatch(/too large/);
});

describe("site settings page (§50)", () => {
  let root: HTMLElement;
  let me: SignedUp;
  let store: Store<AppState>;
  let view: View | undefined;

  beforeEach(async () => {
    root = document.createElement("main");
    document.body.append(root);
    me = await signedUp("Ada Admin");
    store = createStore<AppState>({ ...initialState(), user: me.user });
  });
  afterEach(async () => {
    view?.unmount();
    view = undefined;
    root.remove();
    localStorage.removeItem("chat.site");
    await sql(
      "UPDATE site SET title = 'Chirkle', logo = '', invite_only = 0, invite_code = '', no_stats = 0, federation = 0, min_android_version = 0",
    );
    await me.api.unsubscribeAll();
  });

  async function mountAdmin() {
    await sql("UPDATE users SET admin = 1, moderator = 1 WHERE id = {:id}", { id: me.user.id });
    view = createSiteView({ api: me.api, store });
    view.mount(root, {});
    await vi.waitFor(() => expect(cards()).toHaveLength(5));
  }
  const cards = () => [...root.querySelectorAll<HTMLElement>("section.card")];
  const card = (title: string) => cards().find((c) => c.querySelector("h2")!.textContent === title)!;
  const input = (name: string) => root.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  const said = (el: Element) => [...el.querySelectorAll('[role="status"]')].map((p) => p.textContent).join("");
  const submit = (name: string, value: string) => {
    input(name).value = value;
    input(name).form!.dispatchEvent(new Event("submit", { cancelable: true }));
  };
  const flip = (title: string) => {
    const box = card(title).querySelector<HTMLInputElement>("input[type=checkbox]")!;
    box.checked = !box.checked;
    box.dispatchEvent(new Event("change"));
    return box;
  };
  const settings = () => me.api.request<Record<string, unknown>>("/api/chat/site");

  it("says so to someone who isn't an admin, with nothing to change", async () => {
    view = createSiteView({ api: me.api, store });
    view.mount(root, {});
    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toMatch(/Only this site's admins/));
    expect(root.querySelector("input")).toBeNull();
  });

  it("the name: checked, saved, and shown by the app at once", async () => {
    await mountAdmin();
    expect(input("title").value).toBe("Chirkle");
    submit("title", "  ");
    expect(said(card("Name and logo"))).toContain("needs a name");
    submit("title", "x".repeat(49));
    expect(said(card("Name and logo"))).toContain("no more than 48");
    submit("title", " Acme chat ");
    await vi.waitFor(() => expect(said(card("Name and logo"))).toContain("Saved."));
    expect(input("title").value).toBe("Acme chat");
    await vi.waitFor(() => expect(store.get().site.title).toBe("Acme chat"));
  });

  it("the logo: uploaded and removed", async () => {
    await mountAdmin();
    const file = root.querySelector<HTMLInputElement>("input[type=file]")!;
    const remove = [...root.querySelectorAll("button")].find((b) => b.textContent === "Remove")!;
    expect(remove.hidden).toBe(true);
    Object.defineProperty(file, "files", { configurable: true, value: [pngFile()] });
    file.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(remove.hidden).toBe(false));
    expect(root.querySelector<HTMLImageElement>(".site-logo img")!.getAttribute("src")).toMatch(/^\/api\/files\/site\//);
    await vi.waitFor(() => expect(store.get().site.logo).not.toBe(""));
    remove.click();
    await vi.waitFor(async () => expect((await settings()).logo).toBe(""));
  });

  it("signing up: invite-only at once, what it means said, then the code", async () => {
    await mountAdmin();
    const signups = card("Signing up");
    expect(signups.textContent).toContain("Anyone who can open the site");
    expect(input("invite_code").form!.hidden).toBe(true);
    flip("Signing up");
    await vi.waitFor(async () => expect(await settings()).toMatchObject({ invite_only: true, invite_code: "" }));
    await vi.waitFor(() => expect(signups.textContent).toContain("nobody can sign up"));
    submit("invite_code", " open-sesame ");
    await vi.waitFor(async () => expect((await settings()).invite_code).toBe("open-sesame"));
    await vi.waitFor(() => expect(signups.textContent).toContain("Signing up needs this code"));
  });

  it("statistics: on means recorded; linking refused goes back off and says why", async () => {
    await mountAdmin();
    expect(card("Usage statistics").querySelector('a[href="/stats"]')).not.toBeNull();
    expect(card("Usage statistics").querySelector("input")!.checked).toBe(true);
    flip("Usage statistics");
    await vi.waitFor(async () => expect((await settings()).no_stats).toBe(true));
    // The test server's Application URL is no public address (§33.2).
    const linking = flip("Linked servers");
    await vi.waitFor(() => expect(said(card("Linked servers"))).toContain("Application URL"));
    expect(linking.checked).toBe(false);
  });

  it("the oldest Android version: a whole number", async () => {
    await mountAdmin();
    submit("min_android_version", "1.5");
    expect(said(card("Android app"))).toContain("whole number");
    submit("min_android_version", "57");
    await vi.waitFor(async () => expect((await settings()).min_android_version).toBe(57));
  });
});
