// Site settings' paired servers (§50.4, views/site-peers.ts) with a fake API: what each row says and offers, what is
// sent, and that a refresh doesn't take away what is being typed. Real pairing: tests/integration/federation.test.ts and
// tests/e2e/linked.spec.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Request } from "../../../web/src/api.ts";
import { createScope, type Scope } from "../../../web/src/scope.ts";
import { createPeers, originOf, type Peer, stateOf } from "../../../web/src/views/site-peers.ts";

const peer = (p: Partial<Peer> = {}): Peer => ({
  id: "p1",
  origin: "https://b.example",
  name: "B chat",
  label: "B",
  status: "active",
  dms: true,
  last_ok: "2026-12-29 10:00:00.000Z",
  last_error: "",
  ...p,
});

it("originOf: https unless said, no path", () => {
  expect(originOf(" b.example ")).toBe("https://b.example");
  expect(originOf("https://b.example/r/abc")).toBe("https://b.example");
  expect(originOf("http://b.example:8090/")).toBe("http://b.example:8090");
  expect(originOf("  ")).toBe("");
});

it("stateOf: a request undelivered, declined, waiting; a peer in trouble", () => {
  expect(stateOf(peer({ status: "invited" })).text).toMatch(/Waiting/);
  expect(stateOf(peer({ status: "invited", last_error: "Can't be reached yet: timeout" })).text).toMatch(/Tried again/);
  expect(stateOf(peer({ status: "invited", last_error: "b.example declined." }))).toEqual({ text: "b.example declined.", error: true });
  expect(stateOf(peer({ last_error: "500" }))).toEqual({ text: "Paired. 500", error: true });
  expect(stateOf(peer({ status: "suspended" })).text).toBe("Paused");
});

describe("the list (§50.4)", () => {
  let scope: Scope;
  let peers: Peer[];
  let sent: [string, string, unknown][];
  let refuse: ApiError | null;
  let el: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    scope = createScope();
    sent = [];
    refuse = null;
  });
  afterEach(() => {
    scope.dispose();
    el.remove();
    vi.useRealTimers();
  });
  const mount = async (list: Peer[], on = true) => {
    peers = list;
    const request = async (path: string, r: Request = {}) => {
      if (!r.method) return { peers };
      sent.push([r.method, path, r.body]);
      if (refuse) throw refuse;
      return {};
    };
    const view = createPeers({ api: { request: request as never }, scope });
    el = view.el;
    document.body.append(el);
    view.setOn(on);
    await vi.advanceTimersByTimeAsync(0);
  };
  const button = (text: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === text);
  const click = async (text: string) => {
    button(text)!.click();
    await vi.advanceTimersByTimeAsync(0);
  };

  it("unpairs once confirmed", async () => {
    await mount([peer()]);
    await click("Unpair…");
    expect(el.textContent).toContain("Unpair B chat?");
    await click("Cancel");
    expect(sent).toEqual([]);
    await click("Unpair…");
    peers = [];
    await click("Unpair");
    expect(sent).toEqual([["DELETE", "/api/chat/peers/p1", undefined]]);
    expect(el.querySelectorAll("li")).toHaveLength(0);
  });

  it("accepts a request with a label, keeping what is typed through a refresh, and says why it couldn't", async () => {
    await mount([peer({ status: "requested", label: "b" })]);
    const label = el.querySelector<HTMLInputElement>("li input[name=label]")!;
    expect(label.value).toBe("b");
    label.focus();
    label.value = "Bee";
    peers = [...peers, peer({ id: "p2", origin: "https://c.example" })];
    await vi.advanceTimersByTimeAsync(10_000);
    expect(el.querySelector<HTMLInputElement>("li input[name=label]")!.value).toBe("Bee");
    refuse = new ApiError("Failed", 400, { status: "The request has expired." });
    await click("Accept");
    expect(sent).toEqual([["PATCH", "/api/chat/peers/p1", { status: "active", label: "Bee" }]]);
    expect(el.querySelector("li")!.textContent).toContain("The request has expired.");
  });

  it("DMs refused go back", async () => {
    await mount([peer()]);
    refuse = new ApiError("No", 500);
    const box = el.querySelector<HTMLInputElement>("li input[type=checkbox]")!;
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent[0]![2]).toEqual({ dms: false });
    expect(box.checked).toBe(true);
  });

  it("asks another server; linking off, nobody can be asked but a peer can be removed", async () => {
    await mount([]);
    await click("Ask to pair");
    expect(el.textContent).toContain("Enter the other server's address.");
    const form = el.querySelector<HTMLFormElement>("form.site-pair")!;
    form.querySelector<HTMLInputElement>("input[name=origin]")!.value = "c.example";
    form.querySelector<HTMLInputElement>("input[name=label]")!.value = "a b";
    await click("Ask to pair");
    expect(el.textContent).toContain("Enter a label");
    form.querySelector<HTMLInputElement>("input[name=label]")!.value = "C";
    await click("Ask to pair");
    expect(sent).toEqual([["POST", "/api/chat/peers", { origin: "https://c.example", label: "C", dms: true }]]);
    scope.dispose();
    scope = createScope();
    el.remove();
    await mount([peer()], false);
    expect(el.querySelector<HTMLFormElement>("form.site-pair")!.hidden).toBe(true);
    expect(button("Unpair…")).toBeDefined();
  });
});
