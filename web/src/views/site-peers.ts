// Pairing with other servers (DESIGN.md §50.4): the part of Site settings' Linked servers card (views/site.ts) that lists
// the servers this one is paired with, asked or was asked by, and asks another. An admin accepts or declines a request,
// withdraws one, turns DMs across on or off, and unpairs. /api/chat/peers (pb_hooks/federation/admin.js). The other side
// answers when its admin does, so the list is asked for again while the page is open.

import { type Api, reasonOf } from "../api.ts";
import { h, uniqueId } from "../dom.ts";
import type { Scope } from "../scope.ts";
import * as S from "../strings/site-peers.ts";

const PATH = "/api/chat/peers";
const REFRESH_MS = 10_000;

/** A server as GET /api/chat/peers gives it. */
export interface Peer {
  id: string;
  /** "https://b.example" */
  origin: string;
  /** Its site name, "" until it said. */
  name: string;
  label: string;
  status: "invited" | "requested" | "active" | "suspended";
  dms: boolean;
  last_ok: string;
  last_error: string;
}

const hostOf = (origin: string) => origin.replace(/^\w+:\/\//, "");

/** The address as typed, made an origin: https unless it says otherwise, without a path. */
export function originOf(typed: string): string {
  const t = typed.trim();
  return t && (/^\w+:\/\//.test(t) ? t : `https://${t}`).replace(/^(\w+:\/\/[^/?#]*).*$/, "$1");
}

const goodLabel = (label: string) => /^[^\s()@]{1,8}$/u.test(label);

/** How things are with a peer, and whether that is a problem. */
export function stateOf(p: Peer): { text: string; error: boolean } {
  if (p.status === "requested") return { text: S.ASKS_TO_PAIR, error: false };
  if (p.status === "invited") {
    if (!p.last_error) return { text: S.WAITING, error: false };
    return { text: p.last_error.startsWith(S.UNREACHED_PREFIX) ? S.NOT_DELIVERED : p.last_error, error: true };
  }
  const text = p.status === "active" ? S.PAIRED : S.PAUSED;
  return { text: p.last_error ? `${text}. ${p.last_error}` : text, error: !!p.last_error };
}

export function createPeers({ api, scope }: { api: Pick<Api, "request">; scope: Scope }) {
  const { signal } = scope;
  const list = h("ul", { class: "site-peers", "aria-label": S.PAIRED_SERVERS });
  const loadError = h("p", { class: "field-status error", role: "status" });
  let on = false;
  let shown = "";
  /** Changes on their way: a refresh asked for before one of them would show it undone. */
  let changes = 0;

  const say = (el: HTMLElement, text: string, error = false) => {
    el.textContent = text;
    el.classList.toggle("error", error);
  };
  const labelInput = (value: string) =>
    h("input", { id: uniqueId("peer-label"), name: "label", autocomplete: "off", autocapitalize: "none", maxlength: 8, value });
  const dmsSwitch = (checked: boolean) => {
    const input = h("input", { type: "checkbox", role: "switch", class: "switch" });
    input.checked = checked;
    return { input, el: h("label", { class: "site-peer-dms" }, [input, S.DIRECT_MESSAGES]) };
  };

  /** Run a change with `off` disabled and its error in `note`; the list is asked for again after it. True if it went. */
  async function act(note: HTMLElement, off: Iterable<HTMLButtonElement | HTMLInputElement>, call: () => Promise<unknown>) {
    const controls = [...off];
    // A disabled control loses the focus: given back after.
    const had = controls.find((c) => c === document.activeElement);
    for (const c of controls) c.disabled = true;
    changes++;
    let ok = false;
    try {
      await call();
      ok = true;
    } catch (e) {
      if (scope.active) say(note, reasonOf(e), true);
    } finally {
      changes--;
      for (const c of controls) c.disabled = false;
    }
    if (had && scope.active) had.focus();
    if (ok && scope.active) await refresh(true);
    return ok;
  }

  function row(p: Peer): HTMLElement {
    const path = `${PATH}/${p.id}`;
    const name = p.name || hostOf(p.origin);
    const state = stateOf(p);
    const note = h("p", { class: "field-status", role: "status" });
    const patch = (body: Record<string, unknown>) => () => api.request(path, { method: "PATCH", body });
    const remove = () => api.request(path, { method: "DELETE" });
    const controls = () => el.querySelectorAll<HTMLButtonElement | HTMLInputElement>(":is(button,input)");

    const dms = dmsSwitch(p.dms);
    dms.input.addEventListener(
      "change",
      async () => {
        const want = dms.input.checked;
        if (!(await act(note, controls(), patch({ dms: want })))) dms.input.checked = !want;
      },
      { signal },
    );
    const button = (text: string, run: () => void, cls = "") =>
      h("button", { type: "button", class: cls, on: { click: run }, signal }, text);
    const actions = h("div", { class: "site-peer-actions" });

    /** Unpairing asks first, in place of its button. */
    const offerUnpair = () => actions.replaceChildren(button(S.UNPAIR, askUnpair, "danger"));
    const askUnpair = () => {
      const cancel = button(S.CANCEL, () => {
        offerUnpair();
        actions.querySelector("button")!.focus();
      });
      actions.replaceChildren(
        h("p", { class: "site-peer-confirm" }, S.unpairQuestion(name)),
        cancel,
        button(S.UNPAIR_ACTION, () => void act(note, controls(), remove), "danger"),
      );
      cancel.focus();
    };

    let accept: HTMLElement | null = null;
    if (p.status === "requested") {
      const label = labelInput(p.label);
      const submit = (e: Event) => {
        e.preventDefault();
        const value = label.value.trim();
        if (!goodLabel(value)) return say(note, S.ENTER_A_LABEL, true);
        void act(note, controls(), patch({ status: "active", label: value }));
      };
      accept = h("form", { class: "profile-name", novalidate: true, on: { submit }, signal }, [
        h("label", { for: label.id }, S.LABEL),
        h("div", { class: "row" }, [
          label,
          h("button", { type: "submit", class: "primary" }, S.ACCEPT),
          button(S.DECLINE, () => void act(note, controls(), remove)),
        ]),
      ]);
    } else if (p.status === "invited") {
      actions.append(button(p.last_error && p.last_ok ? S.REMOVE : S.WITHDRAW, () => void act(note, controls(), remove)));
    } else offerUnpair();

    const el = h("li", { class: "site-peer", dataset: { id: p.id } }, [
      h("div", {}, [
        h("strong", {}, name),
        h("p", { class: "field-status" }, `${hostOf(p.origin)}${p.status === "requested" ? "" : ` · (${p.label})`}`),
        h("p", { class: state.error ? "field-status error" : "field-status" }, state.text),
      ]),
      dms.el,
      accept,
      actions,
      note,
    ]);
    return el;
  }

  /** Someone is typing in the list, or being asked whether to unpair: it isn't drawn again under them. */
  const inUse = () => !!list.querySelector(".site-peer-confirm, input[name=label]:focus");

  /** Ask for the list and show it if it changed. `force`: after a change here, whatever has the focus. */
  async function refresh(force = false) {
    if (changes || (!force && inUse())) return;
    try {
      const { peers } = await api.request<{ peers: Peer[] }>(PATH, { signal });
      if (!scope.active || changes || (!force && inUse())) return;
      loadError.textContent = "";
      const now = JSON.stringify(peers);
      if (now === shown && !force) return;
      shown = now;
      // Drawn again, a switch just flipped keeps the focus.
      const active = document.activeElement;
      const focused = list.contains(active) && active?.matches(".switch") ? active.closest<HTMLElement>("li")?.dataset.id : "";
      list.replaceChildren(...peers.map(row));
      list.hidden = !peers.length;
      if (focused) list.querySelector<HTMLElement>(`li[data-id="${focused}"] .switch`)?.focus();
    } catch {
      if (scope.active && !shown) loadError.textContent = S.COULDNT_LOAD;
    }
  }

  // Asking another server.
  const address = h("input", {
    id: uniqueId("peer-origin"),
    name: "origin",
    inputmode: "url",
    autocomplete: "off",
    autocapitalize: "none",
    spellcheck: false,
    maxlength: 255,
    placeholder: S.ADDRESS_EXAMPLE,
  });
  const label = labelInput("");
  const labelHint = h("p", { class: "field-status", id: `${label.id}-hint` });
  label.setAttribute("aria-describedby", labelHint.id);
  const showHint = () => (labelHint.textContent = S.labelHint(label.value.trim() || "B"));
  label.addEventListener("input", showHint, { signal });
  showHint();
  const dms = dmsSwitch(true);
  const askBtn = h("button", { type: "submit", class: "primary" }, S.ASK_TO_PAIR);
  const askNote = h("p", { class: "field-status", role: "status" });
  const submitAsk = async (e: Event) => {
    e.preventDefault();
    if (askBtn.disabled) return;
    const origin = originOf(address.value);
    const l = label.value.trim();
    if (!origin) return say(askNote, S.ENTER_ITS_ADDRESS, true);
    if (!goodLabel(l)) return say(askNote, S.ENTER_A_LABEL, true);
    say(askNote, S.ASKING);
    const body = { origin, label: l, dms: dms.input.checked };
    if (!(await act(askNote, [askBtn], () => api.request(PATH, { method: "POST", body }))) || !scope.active) return;
    say(askNote, "");
    address.value = "";
    label.value = "";
    showHint();
  };
  const form = h("form", { class: "site-pair", novalidate: true, on: { submit: (e) => void submitAsk(e) }, signal }, [
    h("h3", {}, S.PAIR_WITH_A_SERVER),
    h("p", { class: "field-status" }, S.PAIR_HINT),
    h("div", { class: "site-pair-fields" }, [
      h("div", { class: "profile-name" }, [h("label", { for: address.id }, S.ADDRESS), h("div", { class: "row" }, address)]),
      h("div", { class: "profile-name" }, [h("label", { for: label.id }, S.LABEL), h("div", { class: "row" }, label)]),
    ]),
    labelHint,
    dms.el,
    askBtn,
    askNote,
  ]);

  list.hidden = true;
  const timer = setInterval(() => {
    if (on && document.visibilityState === "visible") void refresh();
  }, REFRESH_MS);
  scope.defer(() => clearInterval(timer));

  return {
    el: h("div", { class: "site-linked" }, [list, loadError, form]),
    /** Linking is on or off: off, nobody can be asked, but the servers still listed can be removed. */
    setOn(value: boolean) {
      on = value;
      form.hidden = !value;
      void refresh();
    },
  };
}
