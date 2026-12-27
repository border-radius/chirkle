// The message list DOM (§7.5, §7.6.1, §7.6.2): renders a MessageWindow with author groups and day dividers,
// reusing each message's element until something it shows changes. Owns the per-message UI state (edit box,
// delete confirm, inline errors), shows reactions (§20.3, reactions.ts), attachments (§17.5, attachments.ts) and which
// messages are selected (§21.1); what those buttons *do* is up to the room view. A message's buttons have no listeners of
// their own: the list handles their clicks by their `data-act` (one listener, not one per button), and each toolbar is
// a clone of one built once (PERF.md §5).

import { h, reconcile } from "../../dom.ts";
import { avatarColor } from "../../lib/avatar.ts";
import { linkify } from "../../lib/links.ts";
import { splitMentions } from "../../lib/mentions.ts";
import { emptyForward, forwardHeader, type MessageWindow, onlyEmoji, quoteText, startsGroup } from "../../lib/messages.ts";
import { reactors } from "../../lib/reactions.ts";
import { quickEmoji, rememberEmoji } from "../../lib/recent-emoji.ts";
import { captureAnchor, restoreAnchor } from "../../lib/scroll.ts";
import { dayLabel, formatClock, formatFull, formatTime, parsePb } from "../../lib/time.ts";
import type { Badge, LinkPreview, Message, Quoted, Reaction, User } from "../../lib/types.ts";
import * as S from "../../strings/room-messages.ts";
import { type AvatarUrl, avatar } from "../../ui/avatar.ts";
import { type ActionMenu, createActionMenu } from "../../ui/menu.ts";
import { createAttachments } from "./attachments.ts";
import { composing, editProblem, fitRows, rowsFor } from "./composer.ts";
import { addReactionButton, reactionFocus, reactionRow } from "./reactions.ts";

export interface MsgError {
  text: string;
  /** None for a refusal that would only be refused again (QA BUG-258). */
  retry?: () => void;
}

/** What to render, read fresh on every render. */
export interface ListState {
  win: MessageWindow;
  /** The first load is done (until then, no "beginning of the room" marker). */
  ready: boolean;
  /** The first load failed: show an error with Retry instead of the (empty) window. */
  failed: boolean;
  /** Text of the "beginning of the room" marker: its accessible name. */
  beginning: string;
  /** What the marker shows: a welcome with the room's mark, name and a line under it (null: just the text). */
  intro?: { mark: string; name: string; sub: string } | null;
  /** Highlighted message (/r/:id/m/:msgId). */
  targetId: string | null;
  /** The first unread message: a "New" line goes over it (§18.5). */
  unreadId: string | null;
  /** The selected messages while selecting (§21.1), else null. */
  selected: ReadonlySet<string> | null;
}

export interface MessageList {
  readonly el: HTMLOListElement;
  readonly topSentinel: HTMLElement;
  readonly bottomSentinel: HTMLElement;
  /** `anchor`: keep the message at the top of the viewport in place (content changed above it). */
  render(opts?: { anchor?: boolean }): void;
  startEdit(id: string): void;
  /** Close the edit box (no render). */
  stopEdit(): void;
  /** Show or clear an inline error under a message (no render). */
  setError(id: string, error: MsgError | null): void;
  /**
   * Focus the first of `selectors` found in message `id`: now, or after the next render (`later`), since a
   * message's element is rebuilt when what it shows changes.
   */
  focusIn(id: string, selectors: readonly string[], later?: boolean): void;
  /** A sending message's attachments are this far uploaded, 0 to 1 (§17.4): its progress bar moves (no render). */
  setUpload(id: string, fraction: number): void;
}

/** At most this many characters of a quote are in its accessible name. */
const QUOTE_SPOKEN = 80;

const byId = (id: string) => `li.msg[data-id="${CSS.escape(id)}"]`;

/** A message toolbar's buttons, in order: label, class (and `data-act`), icon. "react" is the reactions' own. */
const TOOLS = [
  ["", "react", ""],
  [S.REPLY, "reply", "reply"],
  [S.FORWARD, "forward", "fwd"],
  [S.PIN, "pin", "pin"],
  [S.SELECT, "select", "check"],
  [S.EDIT, "edit", "edit"],
  [S.REPORT, "report", "flag"],
  [S.DELETE, "delete", "trash"],
] as const;

/** Why a message is reported (§49), as the server takes it, with its button's label. */
const REASONS = [
  ["spam", S.SPAM],
  ["abuse", S.ABUSE],
  ["other", S.OTHER],
] as const;

export function createMessageList(opts: {
  state: () => ListState;
  me: () => User | null;
  /** Does the message get an Edit button? */
  editable: (m: Message) => boolean;
  /** Does the message get a Delete button? */
  deletable: (m: Message) => boolean;
  /** Does the message get a Reply button? (§19) */
  repliable: (m: Message) => boolean;
  /** Reply on a message. */
  onReply: (id: string) => void;
  /** Can the message be selected (and forwarded)? (§21) */
  selectable: (m: Message) => boolean;
  /** Select or unselect a message; the first one starts selecting. */
  onSelect: (id: string) => void;
  /** Forward on a message. */
  onForward: (id: string) => void;
  /** Is the message pinned in this room (§45)? */
  pinned: (id: string) => boolean;
  /** May I pin and unpin messages in this room? */
  pinnable: () => boolean;
  /** Pin or Unpin on a message. */
  onPin: (id: string, pin: boolean) => void;
  /** Can I react to the message? (§20) */
  reactable: (m: Message) => boolean;
  /** The message's reactions as they should show (with my changes on their way). */
  reactions: (m: Message) => readonly Reaction[];
  /** A reaction chip was clicked: add (`on`) or take back my `emoji`. */
  onReact: (id: string, emoji: string, on: boolean) => void;
  /** React (or a reactions row's +) was clicked: offer the emoji picker next to `opener`. */
  onPickReaction: (id: string, opener: HTMLElement) => void;
  /** The name of someone not in the window (who reacted), if known yet. */
  nameOf: (userId: string) => string | undefined;
  /** The quote in reply `from` was clicked: show the message it answers (`id`). */
  onOpenQuote: (id: string, from: string) => void;
  onSaveEdit: (id: string, text: string) => void;
  /** Escape in the edit box (after it has closed). */
  onCancelEdit: () => void;
  onDelete: (id: string) => void;
  /** Does the message get a Report button? (§49) Someone else's, sent and not deleted. */
  reportable?: (m: Message) => boolean;
  /** A reason was picked for reporting the message. */
  onReport?: (id: string, reason: "spam" | "abuse" | "other") => void;
  onRetrySend: (id: string) => void;
  onDiscard: (id: string) => void;
  /** Retry button of a failed first load. */
  onRetryLoad: () => void;
  avatarUrl: AvatarUrl;
  /** An author's name was clicked: open the DM with them (§16.5). */
  onMessageUser: (userId: string) => void;
  /** A moderator's menu on the name of someone who takes no DMs (§36): whether they are banned, and Ban or Unban. */
  isBanned?: (userId: string) => Promise<boolean>;
  onBan?: (userId: string, banned: boolean) => void;
  /** URL of an attachment (§37.3). */
  fileUrl: (m: Message, filename: string, thumb?: string) => string;
  /** URL of a video's poster frame (§30.1). */
  posterUrl: (m: Message, filename: string) => string;
  /** A thumbnail was clicked: show the image or video in the viewer (§17.7). */
  onOpenImage: (m: Message, file: string, opener: HTMLElement) => void;
  /** What the badge of a file from collection `id` says (§31); undefined until known. */
  badge?: (id: string) => Badge | undefined;
  /** Save to collection on a tile (§31). */
  onSave?: (m: Message, file: string, opener: HTMLElement) => void;
  signal: AbortSignal;
}): MessageList {
  const { signal } = opts;
  const el = h("ol", { class: "messages", "aria-live": "polite", "aria-busy": "true", "aria-label": S.MESSAGES });
  const topSentinel = h("li", { class: "sentinel", dataset: { sentinel: "top" }, "aria-hidden": "true" });
  const bottomSentinel = h("li", { class: "sentinel", dataset: { sentinel: "bottom" }, "aria-hidden": "true" });
  const beginning = h("li", { class: "beginning" });
  const newLine = h("li", { class: "new-line" }, h("span", {}, S.NEW));
  const loadError = h("li", { class: "load-error", role: "alert" }, [
    S.COULDNT_LOAD_THIS_ROOM_CHECK_YOUR,
    h("button", { type: "button", class: "link", on: { click: () => opts.onRetryLoad() }, signal }, S.RETRY),
  ]);

  // Day dividers ("Today") and time-only stamps depend on the current date: redraw when it changes.
  let midnight: ReturnType<typeof setTimeout> | undefined;
  const scheduleMidnight = () => {
    const next = new Date();
    next.setHours(24, 0, 1, 0);
    midnight = setTimeout(() => {
      render({ anchor: true });
      scheduleMidnight();
    }, next.getTime() - Date.now());
  };
  scheduleMidnight();
  signal.addEventListener("abort", () => clearTimeout(midnight), { once: true });

  // Selecting (§21.1): a click anywhere on a message selects it, rather than following a link or pressing a button.
  el.addEventListener(
    "click",
    (e) => {
      const t = e.target as Element;
      const li = opts.state().selected && !t.matches("input.select") ? t.closest<HTMLElement>("li.msg") : null;
      if (!li?.querySelector("input.select")) return;
      e.preventDefault();
      e.stopPropagation();
      // Focus would stay on the page itself (the message isn't focusable), out of reach of Escape (§21.1).
      focusAfter = { id: li.dataset.id!, selector: "input.select" };
      opts.onSelect(li.dataset.id!);
    },
    { capture: true, signal },
  );

  // Touch screens have no hover: tapping a message shows its actions (like hovering it does), tapping it again or
  // anywhere else hides them. Taps on its links and buttons don't count, but pressing an action hides them. A message
  // without actions (deleted, read-only room…) doesn't light up. A tap is a click right after a touch: a touch screen
  // with a mouse too (a laptop's, desktop Safari's) matches (hover:hover), and its taps still have no hover. Timed by
  // performance.now(): WebKit's synthesized touches have their own timeStamp clock.
  let touched: string | null = null;
  let touchedAt = -Infinity;
  // Where the finger came down (a touch's events all go there). WebKit and Chrome on Android move a tap's click onto a
  // link or button near it (touch adjustment): a tap on a short message's text went to its time's permalink above it.
  let fingerOn: Element | null = null;
  const touchNow = () => (touchedAt = performance.now());
  const touchEnd = (e: TouchEvent) => {
    touchNow();
    fingerOn = e.target as Element;
    // WebKit (iOS Safari too) sends no click for a tap on what takes none, such as the room's name: hide them here.
    if (!el.contains(fingerOn)) touch(null);
  };
  document.addEventListener("touchend", touchEnd, { capture: true, passive: true, signal });
  document.addEventListener("pointerdown", (e) => e.pointerType === "touch" && touchNow(), { capture: true, signal });
  const interactive = "a, button, input, textarea, summary, label, [contenteditable]";
  const touch = (li: HTMLElement | null) => {
    if (touched) el.querySelector(`li.msg[data-id="${CSS.escape(touched)}"]`)?.classList.remove("touched");
    touched = li?.dataset.id ?? null;
    if (!li) return;
    li.classList.add("touched");
    // The buttons show below it: on the last message they would be under the composer.
    li.scrollIntoView({ block: "nearest" });
  };
  document.addEventListener(
    "click",
    (e) => {
      const tap = performance.now() - touchedAt < 1000;
      el.classList.toggle("by-touch", tap);
      if ((!touched && !tap && !matchMedia("(hover:none)").matches) || opts.state().selected) return;
      let t = e.target as Element;
      // A tap on a message's text is a tap on the message, wherever the browser moved the click (a link in the text
      // still gets that help).
      const text = tap ? fingerOn?.closest(".body") : null;
      if (text && el.contains(text) && !text.contains(t) && t.closest(interactive)) {
        e.preventDefault();
        e.stopPropagation();
        t = fingerOn!;
      }
      const li = t.closest<HTMLElement>("li.msg");
      if (!li || !el.contains(li) || t.closest(".actions button")) return touch(null);
      const open = li.dataset.id === touched;
      if (t.closest(interactive)) return open || touch(null);
      touch(open || !li.querySelector(".actions") ? null : li);
    },
    // Before the tapped button's own handler, which may redraw the message (a reaction chip) and take it off the page.
    { capture: true, signal },
  );

  /**
   * Each timestamp parsed and formatted once: every change redraws the whole window, and this was most of its cost.
   * Keyed by `created`; the stamps depend on today's date (time only for today), so a new day starts afresh.
   */
  let times = new Map<string, { ms: number; day: string; time: string }>();
  let timesDay = "";
  const timeOf = (created: string) => {
    let t = times.get(created);
    if (!t) {
      const ms = parsePb(created);
      t = { ms, day: new Date(ms).toDateString(), time: formatTime(ms) };
      times.set(created, t);
    }
    return t;
  };

  let editing: string | null = null;
  /**
   * What is typed in the open edit box, once it differs from the message (null: not yet). The box is rebuilt whenever
   * its message is redrawn (a highlight fading, the quoted message edited…), and must keep it (QA BUG-43).
   */
  let editText: string | null = null;
  let confirmDelete: string | null = null;
  /** The message whose "Report" asks why (§49). */
  let confirmReport: string | null = null;
  const errors = new Map<string, MsgError>();
  const cache = new Map<string, { sig: string; el: HTMLElement }>();
  const dividers = new Map<string, HTMLElement>();
  /** Focus to apply after the next render: message elements are rebuilt when they change. The first selector found wins. */
  let focusAfter: { id: string; selector: string | readonly string[]; caretToEnd?: boolean } | null = null;
  /** Names of the people in the window, for who reacted (rebuilt every render). */
  let names = new Map<string, string>();

  /** Upload progress of sending messages, by id. */
  const uploads = new Map<string, number>();
  const attachments = createAttachments({ ...opts, uploadProgress: (id) => uploads.get(id) ?? 0 });

  /** A button whose click `onAct` handles as `act`. */
  const btn = (label: string, act: string, cls?: string) =>
    h("button", { type: "button", ...(cls ? { class: cls } : {}), dataset: { act } }, label);
  /** The toolbars built so far, by which of TOOLS they have ("101001"): each message gets a clone. */
  const toolbars = new Map<string, HTMLElement>();
  /** Pin or Unpin (§45): pressed while the message is pinned. */
  const pinButton = (pinned: boolean) =>
    h("button", {
      type: "button",
      class: "pin ic i-pin",
      "aria-label": pinned ? S.UNPIN : S.PIN,
      title: pinned ? S.UNPIN : S.PIN,
      "aria-pressed": String(pinned),
      dataset: { act: "pin" },
    });
  function toolbar(has: readonly boolean[], pinned = false): Node {
    const quickList = has[0] ? quickEmoji() : [];
    const key = has.map(Number).join("") + (pinned ? "p" : "") + quickList.join("");
    let bar = toolbars.get(key);
    if (!bar) {
      const quick = has[0]
        ? h(
            "span",
            { class: "quick" },
            quickList.map((emoji) =>
              h(
                "button",
                { type: "button", class: "q", "aria-label": S.react(emoji), title: S.react(emoji), dataset: { act: "quick", emoji } },
                emoji,
              ),
            ),
          )
        : null;
      bar = h("div", { class: "actions" }, [
        quick,
        ...TOOLS.map(([label, act, icon], i) =>
          !has[i]
            ? null
            : act === "react"
              ? addReactionButton(act)
              : act === "pin"
                ? pinButton(pinned)
                : h("button", { type: "button", class: `${act} ic i-${icon}`, "aria-label": label, title: label, dataset: { act } }),
        ),
      ]);
      toolbars.set(key, bar);
    }
    return bar.cloneNode(true);
  }

  /** The clicks on messages' buttons, by their `data-act`. */
  function onAct(b: HTMLElement, id: string) {
    switch (b.dataset.act) {
      case "react":
      case "add-reaction":
        return opts.onPickReaction(id, b);
      case "reaction": {
        const on = b.getAttribute("aria-pressed") !== "true";
        if (on) rememberEmoji(b.dataset.emoji!);
        return opts.onReact(id, b.dataset.emoji!, on);
      }
      case "quick": {
        // A one-tap reaction toggles mine, like its chip would.
        const m = opts.state().win.items.find((x) => x.id === id);
        const mine = !!m && opts.reactions(m).some((r) => r.emoji === b.dataset.emoji && r.users.includes(opts.me()?.id ?? ""));
        if (!mine) rememberEmoji(b.dataset.emoji!);
        return opts.onReact(id, b.dataset.emoji!, !mine);
      }
      case "reply":
        return opts.onReply(id);
      case "forward":
        return opts.onForward(id);
      case "pin":
        return opts.onPin(id, b.getAttribute("aria-pressed") !== "true");
      case "select":
        return opts.onSelect(id);
      case "edit":
        return list.startEdit(id);
      case "delete":
        return askDelete(id);
      case "quote":
        return opts.onOpenQuote(b.dataset.quote!, id);
      case "dm":
        return opts.onMessageUser(b.dataset.user!);
      case "send":
        return opts.onRetrySend(id);
      case "discard":
        return opts.onDiscard(id);
      case "confirm":
        confirmDelete = null;
        return opts.onDelete(id);
      case "cancel":
        return cancelDelete(id);
      case "report":
        return askReport(id);
      case "report-reason":
        confirmReport = null;
        focusAfter = { id, selector: ".actions .report" };
        render();
        return opts.onReport?.(id, b.dataset.reason as "spam" | "abuse" | "other");
      case "cancel-report":
        return cancelReport(id);
      case "retry":
        return errors.get(id)?.retry?.();
    }
  }
  /** The message (its id) of an event in it, and the button with a `data-act` it is on, if any. */
  const at = (e: Event) => {
    const t = e.target as Element;
    const id = t.closest<HTMLElement>("li.msg")?.dataset.id;
    return id && el.contains(t) ? { t, id, b: t.closest<HTMLElement>("[data-act]") } : null;
  };
  el.addEventListener(
    "click",
    (e) => {
      const hit = at(e);
      if (hit?.b) onAct(hit.b, hit.id);
    },
    { signal },
  );
  // The one-tap reactions are my most recent emoji: a message drawn before I last reacted catches up as it is reached.
  let quickIn: Element | null = null;
  const syncQuick = (e: Event) => {
    const li = (e.target as Element).closest?.("li.msg") ?? null;
    if (li === quickIn) return;
    quickIn = li;
    const q = li?.querySelector<HTMLElement>(".actions .quick");
    if (!q) return;
    const want = quickEmoji();
    const buttons = [...q.querySelectorAll<HTMLElement>("button.q")];
    buttons.forEach((b, i) => {
      const emoji = want[i];
      if (!emoji || b.dataset.emoji === emoji) return;
      b.dataset.emoji = emoji;
      b.textContent = emoji;
      b.setAttribute("aria-label", S.react(emoji));
      b.title = S.react(emoji);
    });
  };
  el.addEventListener("pointerover", syncQuick, { signal });
  el.addEventListener("focusin", syncQuick, { signal });
  // Selecting (§21.1): shows what is selected, not what was clicked: a refused one (the limit) stays unchecked.
  el.addEventListener(
    "change",
    (e) => {
      const hit = at(e);
      if (!hit || !(hit.t instanceof HTMLInputElement) || !hit.t.matches("input.select")) return;
      hit.t.checked = !!opts.state().selected?.has(hit.id);
      opts.onSelect(hit.id);
    },
    { signal },
  );
  // Escape in a delete confirm cancels it.
  el.addEventListener(
    "keydown",
    (e) => {
      const hit = e.key === "Escape" ? at(e) : null;
      if (!hit?.t.closest(".confirm")) return;
      e.preventDefault();
      if (confirmReport === hit.id) cancelReport(hit.id);
      else cancelDelete(hit.id);
    },
    { signal },
  );
  // An author's menu (authorEl: a moderator's, on someone who takes no DMs) works once it is first opened. (`toggle`
  // doesn't bubble: caught on its way down.) It offers Ban or Unban, as they are each time it opens (§36).
  const authorMenus = new WeakMap<HTMLDetailsElement, ActionMenu>();
  el.addEventListener(
    "toggle",
    (e) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.open || !d.matches(".author-menu")) return;
      const name = d.querySelector("summary")?.textContent ?? "";
      let menu = authorMenus.get(d);
      if (!menu) {
        d.classList.add("made");
        menu = createActionMenu({ label: name, note: d.dataset.note, el: d, signal });
        authorMenus.set(d, menu);
      }
      const user = d.dataset.user!;
      menu.update([]);
      const { isBanned, onBan } = opts;
      if (!isBanned || !onBan) return;
      isBanned(user).then(
        (banned) => {
          if (signal.aborted) return;
          menu.update([
            banned
              ? { label: S.UNBAN, run: () => onBan(user, false) }
              : {
                  label: S.BAN,
                  confirm: { text: S.banTheyAreSignedOutEverywhere(name), action: S.BAN_ACTION },
                  run: () => onBan(user, true),
                },
          ]);
        },
        () => {}, // not known: no item
      );
    },
    { capture: true, signal },
  );

  function askDelete(id: string) {
    confirmDelete = id;
    confirmReport = null;
    focusAfter = { id, selector: ".confirm .cancel" };
    render();
  }

  function askReport(id: string) {
    confirmReport = id;
    confirmDelete = null;
    focusAfter = { id, selector: ".confirm .cancel" };
    render();
  }

  function cancelReport(id: string) {
    confirmReport = null;
    focusAfter = { id, selector: ".actions .report" };
    render();
  }

  function cancelDelete(id: string) {
    confirmDelete = null;
    focusAfter = { id, selector: ".actions .delete" };
    render();
  }

  function editBox(m: Message): HTMLElement[] {
    // A touch screen has no Esc (and no hint of Enter): Save and Cancel buttons instead (QA BUG-299).
    const touch = matchMedia("(hover: none)").matches;
    const hintText = touch ? "" : S.ENTER_TO_SAVE_ESC_TO_CANCEL;
    const hint = h("p", { class: "hint", "aria-live": "polite" }, hintText);
    const save = (value: string) => {
      const problem = editProblem(value, !!m.files?.length);
      if (problem) {
        // Say why nothing happens (an empty edit is not a delete; over-long text can't be saved).
        hint.textContent = problem;
        hint.classList.add("error");
        return;
      }
      opts.onSaveEdit(m.id, value);
    };
    const cancel = () => {
      editing = null;
      editText = null;
      render();
      opts.onCancelEdit();
    };
    const box = h("textarea", {
      class: "edit-input",
      rows: rowsFor(m.text),
      "aria-label": S.EDIT_MESSAGE,
      value: editText ?? m.text,
      on: {
        input: (e) => {
          editText = (e.currentTarget as HTMLTextAreaElement).value;
          fitRows(e.currentTarget as HTMLTextAreaElement);
          hint.textContent = hintText;
          hint.classList.remove("error");
        },
        keydown: (e) => {
          if (e.key === "Enter" && !e.shiftKey && !composing(e)) {
            e.preventDefault();
            save((e.currentTarget as HTMLTextAreaElement).value);
          } else if (e.key === "Escape" && !composing(e)) {
            e.preventDefault();
            cancel();
          }
        },
      },
      signal,
    });
    if (!touch) return [box, hint];
    const press = (label: string, cls: string, run: () => void) =>
      h("button", { type: "button", class: cls, on: { click: run }, signal }, label);
    return [box, hint, h("div", { class: "confirm" }, [press(S.SAVE, "save", () => save(box.value)), press(S.CANCEL, "cancel", cancel)])];
  }

  /**
   * What a reply shows of the message it answers: the copy in the window when there is one (it follows edits and
   * deletes live), else the one the server expanded. Null when it isn't a reply. A live reply to a message beyond the
   * window has neither until the controller has fetched it: "…" meanwhile, not "Message deleted" (QA BUG-180).
   */
  function quotedOf(m: Message, win: MessageWindow): Quoted | null {
    if (!m.reply_to) return null;
    const inWindow = win.items.find((x) => x.id === m.reply_to);
    return inWindow ?? m.expand?.reply_to ?? { id: m.reply_to, author: "", text: "…", deleted: false };
  }

  /** A sent message's time links to it (/r/:id/m/:msgId); one still sending, or failed, isn't on the server yet. */
  function permalink(m: Message, time: HTMLElement): HTMLElement {
    if (m.status) return time;
    return h("a", { class: "permalink", href: `/r/${m.room}/m/${m.id}` }, [time]);
  }

  function messageNode(
    m: Message,
    groupStart: boolean,
    targetId: string | null,
    quoted: Quoted | null,
    selected: ReadonlySet<string> | null,
  ): HTMLElement {
    const err = errors.get(m.id);
    const selectable = opts.selectable(m);
    /** Selecting: whether this message is one of them (null: it can't be). */
    const picked = selected && selectable ? selected.has(m.id) : null;
    const editable = opts.editable(m);
    const deletable = opts.deletable(m);
    const repliable = opts.repliable(m);
    const reactable = opts.reactable(m);
    /** Pinned in its room (§45), and whether I may pin or unpin it. */
    const pinned = !m.deleted && opts.pinned(m.id);
    const pinnable = !m.deleted && !m.status && !!m.author && opts.pinnable();
    const reportable = !!opts.reportable?.(m);
    const me = opts.me();
    const reactions = m.deleted
      ? []
      : opts.reactions(m).map((r) => ({ ...r, who: reactors(r.users, me?.id ?? "", (id) => names.get(id) ?? opts.nameOf(id)) }));
    const { ms, time } = timeOf(m.created);
    /** Someone else's reply to one of my messages, or a mention of me (§41). Not tinted: the quote's chip or the mention stands out (§19.3). */
    const toMe = !!me && m.author !== me.id && (quoted?.author === me.id || !!m.mentions?.includes(me.id));
    const sig = JSON.stringify([
      m.text,
      m.deleted,
      m.edited_at,
      m.status ?? "",
      m.created,
      time, // changes at midnight ("7:36 PM" → "Oct 10, 7:36 PM")
      groupStart,
      editable,
      deletable,
      repliable,
      reactable,
      pinned,
      pinnable,
      selectable,
      !!selected,
      picked,
      m.forwarded_from ? (m.expand?.forwarded_from?.name ?? "") : "",
      reactions.map((r) => [r.emoji, r.users.length, r.users.includes(me?.id ?? ""), r.who]),
      quoted ? [quoted.expand?.author?.name ?? "", quoteText(quoted)] : null,
      editing === m.id,
      confirmDelete === m.id,
      reportable,
      confirmReport === m.id,
      err?.text ?? "",
      targetId === m.id,
      toMe,
      quoted ? (me && quoted.author === me.id ? (me.avatar ?? "") : (quoted.expand?.author?.avatar ?? "")) : null,
      m.expand?.author?.name ?? "",
      m.expand?.author?.avatar ?? "",
      (m.files ?? []).join("/"),
      (m.previews ?? []).map((p) => [p.url, p.title, p.icon.length]),
      (m.localFiles ?? []).map((f) => f.url || f.file.name).join("/"),
      Object.values(m.file_sources ?? {}).map((c) => opts.badge?.(c) ?? null),
    ]);
    const hit = cache.get(m.id);
    if (hit && hit.sig === sig) return hit.el;

    const author: User = m.expand?.author ?? (me && m.author === me.id ? me : { id: m.author, name: S.UNKNOWN });
    const cls = [
      "msg",
      groupStart && "group-start",
      m.status,
      m.deleted && "deleted",
      toMe && "to-me",
      targetId === m.id && "target",
      picked && "selected",
      pinned && "pinned",
    ]
      .filter(Boolean)
      .join(" ");

    const parts: (HTMLElement | null)[] = [];
    if (picked !== null) {
      parts.push(
        h("input", {
          type: "checkbox",
          class: "select",
          checked: picked,
          "aria-label": S.selectMessageFrom(author.name, formatFull(ms)),
        }),
      );
    }
    if (!groupStart && !m.deleted) {
      // Every line is dated: a continued message has its time in the gutter, under where the avatar would be.
      parts.push(h("time", { class: "gutter-time", datetime: new Date(ms).toISOString(), title: formatFull(ms) }, formatClock(ms)));
    }
    if (groupStart) {
      parts.push(avatar(author, 32, opts.avatarUrl));
      parts.push(
        h("div", { class: "meta" }, [
          authorEl(author, me, !!m.expand?.author, m.room),
          permalink(m, h("time", { datetime: new Date(ms).toISOString(), title: formatFull(ms) }, time)),
        ]),
      );
    }
    // Under the name, over the text (the reply redesign).
    if (quoted) parts.push(quote(quoted, me && quoted.author === me.id ? me : null));
    if (m.forwarded_from && !m.deleted) {
      parts.push(h("div", { class: "forwarded" }, S.forwardedFrom(m.expand?.forwarded_from?.name)));
    }
    if (editing === m.id) {
      parts.push(...editBox(m));
    } else {
      // A forward with nothing to show: its original was deleted (§21.3).
      const gone = m.deleted || emptyForward(m);
      const { header, body } = forwardHeader(m.text);
      if (header && !gone) parts.push(h("div", { class: "forwarded" }, header));
      parts.push(
        gone
          ? h(
              "div",
              // A deleted message is one slim line: who and when follow its label (data-by, shown by the CSS).
              { class: "body placeholder", dataset: m.deleted ? { by: `${author.name}, ${time}` } : {} },
              m.deleted ? S.MESSAGE_DELETED : S.THE_ORIGINAL_MESSAGE_WAS_DELETED,
            )
          : h(
              "div",
              { class: onlyEmoji(body) ? "body jumbo" : "body" },
              bodyText(body, me && m.mentions?.includes(me.id) ? (me.handle ?? "") : ""),
            ),
      );
      if (m.edited_at && !m.deleted)
        parts.push(h("span", { class: "edited", title: S.edited(formatFull(parsePb(m.edited_at))) }, S.EDITED));
      if (pinned) {
        parts.push(h("span", { class: "pinned-mark ic i-pin", title: S.PINNED }, h("span", { class: "visually-hidden" }, S.PINNED)));
      }
    }
    if (!m.deleted) parts.push(attachments(m));
    if (!m.deleted && m.previews?.length) parts.push(previewList(m.previews));
    if (reactions.length) parts.push(reactionRow(reactions, reactable, me?.id ?? ""));
    if (m.status === "failed") {
      // The original went away while this reply was sending: Retry sends it without the quote (§19).
      const replyGone = !!quoted?.deleted;
      parts.push(
        h("div", { class: "send-error" }, [
          replyGone ? S.NOT_SENT_THE_MESSAGE_YOU_REPLIED : S.NOT_SENT,
          btn(replyGone ? S.SEND_WITHOUT_QUOTE : S.RETRY, "send"),
          btn(S.DISCARD, "discard"),
        ]),
      );
    }
    if (selected) {
      // Selecting: no actions on single messages.
    } else if (confirmDelete === m.id) {
      parts.push(
        h("div", { class: "confirm", role: "group", "aria-label": S.CONFIRM_DELETE }, [
          S.DELETE_THIS_MESSAGE,
          // Together, so that a narrow screen wraps both under the question rather than Cancel alone.
          h("span", { class: "bar-actions" }, [btn(S.DELETE_MESSAGE, "confirm", "danger"), btn(S.CANCEL, "cancel", "cancel")]),
        ]),
      );
    } else if (confirmReport === m.id) {
      parts.push(
        h("div", { class: "confirm report-why", role: "group", "aria-label": S.REPORT_MESSAGE }, [
          S.REPORT_THIS_MESSAGE_TO_THE_MODERATORS,
          h("span", { class: "bar-actions" }, [
            ...REASONS.map(([reason, label]) => h("button", { type: "button", dataset: { act: "report-reason", reason } }, label)),
            btn(S.CANCEL, "cancel-report", "cancel"),
          ]),
        ]),
      );
    } else if (editing !== m.id && (reactable || repliable || deletable || selectable || pinnable || reportable)) {
      parts.push(
        toolbar(
          [reactable, repliable, selectable && !emptyForward(m), pinnable, selectable, editable, reportable, deletable],
          pinned,
        ) as HTMLElement,
      );
    }
    if (err) parts.push(h("div", { class: "msg-error", role: "alert" }, err.retry ? [`${err.text} `, btn(S.RETRY, "retry")] : err.text));

    // The name in its author's colour: the palette of the initials avatars, picked from their id like those.
    const li = h("li", { class: cls, dataset: groupStart ? { id: m.id, c: String(avatarColor(author.id)) } : { id: m.id } }, parts);
    if (touched === m.id) li.classList.add("touched");
    cache.set(m.id, { sig, el: li });
    return li;
  }

  /** A service message (§5.3): one line of the app's own, nobody's, with no buttons (so no reply, reaction or select). */
  function serviceNode(m: Message): HTMLElement {
    const sig = `${m.text} · ${timeOf(m.created).time}`;
    const hit = cache.get(m.id);
    if (hit?.sig === sig) return hit.el;
    const li = h("li", { class: "service", dataset: { id: m.id } }, sig);
    cache.set(m.id, { sig, el: li });
    return li;
  }

  /**
   * Message text with its links clickable (§7.6.3), which open in a new tab (the router leaves them alone), and its
   * "@handle"s marked (§41), yours more: `mine`, your handle when the server says it mentions you. A handle given up
   * and taken by you since is someone else's in older messages (QA BUG-265).
   */
  function bodyText(text: string, mine: string): (string | HTMLElement)[] {
    return linkify(text).flatMap((part) =>
      typeof part === "string"
        ? splitMentions(part).map((t) =>
            typeof t === "string" ? t : h("span", { class: t.handle === mine ? "mention me" : "mention" }, t.text),
          )
        : h("a", { href: part.href, target: "_blank", rel: "noopener noreferrer nofollow" }, part.text),
    );
  }

  /** A link's site as shown: its host without "www.". */
  function siteOf(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  /** A line for each link (§28): its favicon and title, opening it like the link in the text. Only http(s), data: icons. */
  function previewList(previews: readonly LinkPreview[]): HTMLElement {
    return h(
      "ul",
      { class: "previews" },
      previews
        .filter((p) => /^https?:\/\//i.test(p.url))
        .map((p) =>
          h(
            "li",
            {},
            h("a", { href: p.url, target: "_blank", rel: "noopener noreferrer nofollow", title: p.url }, [
              p.icon.startsWith("data:image/")
                ? h("img", { src: p.icon, alt: "", width: 14, height: 14 })
                : h("span", { class: "preview-letter", "aria-hidden": "true" }, siteOf(p.url).charAt(0).toUpperCase()),
              h("span", { class: "preview-domain" }, siteOf(p.url)),
              h("span", { class: "preview-dot", "aria-hidden": "true" }),
              h("span", { class: "preview-title" }, p.title),
            ]),
          ),
        ),
    );
  }

  /**
   * A reply's quote of the message it answers (§19): a one-line pill, the author's face, name and text (an icon and
   * "Attachment" for files alone). Your own words quoted are tinted, your name in the accent (the reply redesign).
   * Clicking it shows that message.
   */
  function quote(q: Quoted, mine: User | null): HTMLElement {
    const who = mine ?? q.expand?.author ?? null;
    const name = who?.name ?? "";
    const text = quoteText(q);
    const filesOnly = !q.deleted && !q.text.trim() && !!q.files?.length;
    // Spoken as one line, like it is shown: never the whole of a long message. Not "Reply …" either, which is
    // what the Reply button next to it is called.
    const chars = [...text];
    const spoken = chars.length > QUOTE_SPOKEN ? `${chars.slice(0, QUOTE_SPOKEN).join("").trimEnd()}…` : text;
    return h(
      "button",
      {
        type: "button",
        class: `reply-quote${q.deleted ? " deleted" : ""}${mine ? " mine" : ""}`,
        title: S.SHOW_THE_ORIGINAL_MESSAGE,
        "aria-label": S.quotingShowTheOriginalMessage(name, spoken),
        dataset: { act: "quote", quote: q.id },
      },
      [
        who ? avatar(who, 24, opts.avatarUrl) : null,
        name ? h("span", { class: "reply-author" }, name) : null,
        h("span", { class: "reply-text" }, [filesOnly ? h("span", { class: "i i-media", "aria-hidden": "true" }) : null, text]),
      ],
    );
  }

  /**
   * The author's name: for other (known) users a button opening the DM with them (§16.5), unless they take no DMs
   * (§16.7) or I don't. Guests can't message (§23.3). A moderator bans someone in the DM's menu (§36); for those who
   * take no DMs, who have no DM, the name opens a menu with Ban instead (QA BUG-230), drawn as ui/menu.ts draws it and
   * made to work when first opened (the `toggle` listener above).
   */
  function authorEl(author: User, me: User | null, known: boolean, room: string): HTMLElement {
    // Someone on a linked instance says where (§33.4).
    const where = author.instance ? S.on(author.instance) : undefined;
    const plain = () => h("span", { class: "author", title: where }, author.name);
    if (!me || author.id === me.id || !known) return plain();
    if (!author.no_dms && !me.no_dms) {
      const title = where ? `${S.messageName(author.name)} · ${where}` : S.messageName(author.name);
      return h("button", { type: "button", class: "author", title, dataset: { act: "dm", user: author.id } }, author.name);
    }
    // This instance's people only (§36), not a stand-in (a Telegram sender's, a deleted account: the server refuses to
    // ban them, so the menu would be Ban that fails); an anonymous room's author is the room (§35), no one to ban.
    const standIn = !!author.kind && author.kind !== "person";
    if (!me.moderator || author.instance || standIn || author.id === room) return plain();
    return h("details", { class: "menu author-menu", dataset: { user: author.id } }, [
      h("summary", { class: "author" }, author.name),
      h("div", { class: "menu-items" }),
    ]);
  }

  function divider(ms: number): HTMLElement {
    const label = dayLabel(ms);
    const key = `${new Date(ms).toDateString()}|${label}`;
    let d = dividers.get(key);
    if (!d) {
      d = h("li", { class: "day" }, h("span", {}, label));
      dividers.set(key, d);
    }
    return d;
  }

  /**
   * The beginning of the room: a welcome (the message changes), a tilted tile with the room's mark, "Welcome to #name"
   * and a line under it, read out as the plain sentence. Redrawn only when it changes.
   */
  let beginningSig = "";
  function drawBeginning(label: string, intro: ListState["intro"] | null) {
    const sig = JSON.stringify([label, intro]);
    if (sig === beginningSig) return;
    beginningSig = sig;
    beginning.classList.toggle("room-intro", !!intro);
    if (!intro) {
      beginning.removeAttribute("aria-label");
      beginning.textContent = label;
      return;
    }
    beginning.setAttribute("aria-label", label);
    beginning.replaceChildren(
      h("span", { class: "intro-mark", "aria-hidden": "true" }, intro.mark),
      h("p", { class: "intro-title", "aria-hidden": "true" }, [`${S.WELCOME_TO} `, h("b", {}, intro.name)]),
      h("span", { class: "intro-sub", "aria-hidden": "true" }, intro.sub),
    );
  }

  function render(o: { anchor?: boolean } = {}) {
    if (signal.aborted) return;
    const { win, ready, failed, beginning: beginningText, intro, targetId, unreadId, selected } = opts.state();
    el.classList.toggle("selecting", !!selected);
    if (failed) {
      reconcile(el, [loadError]);
      return;
    }
    // An edit box or delete confirm only stays open while its message can still be changed (it may have been
    // deleted in another tab, or the room archived, meanwhile).
    const canChange = (id: string | null, can: (m: Message) => boolean) => !!id && win.items.some((m) => m.id === id && can(m));
    if (selected || !canChange(editing, opts.editable)) {
      editing = null;
      editText = null;
    }
    if (selected || !canChange(confirmDelete, opts.deletable)) confirmDelete = null;
    if (selected || !canChange(confirmReport, (m) => !!opts.reportable?.(m))) confirmReport = null;
    drawBeginning(beginningText, intro ?? null);
    names = new Map();
    const me = opts.me();
    if (me) names.set(me.id, me.name);
    for (const m of win.items) {
      const a = m.expand?.author;
      if (a) names.set(a.id, a.name);
    }
    const nodes: Node[] = [];
    if (win.hasOlder) nodes.push(topSentinel);
    else if (ready) nodes.push(beginning);
    let prev: Message | undefined;
    let prevDay = "";
    const today = new Date().toDateString();
    if (today !== timesDay || times.size > 2000) {
      times = new Map();
      timesDay = today;
    }
    for (const m of win.items) {
      const { ms, day } = timeOf(m.created);
      const newDay = day !== prevDay;
      if (newDay) nodes.push(divider(ms));
      if (m.id === unreadId) nodes.push(newLine);
      nodes.push(m.author ? messageNode(m, newDay || startsGroup(prev, m), targetId, quotedOf(m, win), selected) : serviceNode(m));
      prev = m;
      prevDay = day;
    }
    if (win.hasNewer) nodes.push(bottomSentinel);

    const anchor = o.anchor ? captureAnchor(el, "li.msg") : null;
    // A redrawn edit box is a new element: give it back the focus and caret the old one had (QA BUG-43).
    const box = document.activeElement;
    const typing = box instanceof HTMLTextAreaElement && box.matches("textarea.edit-input") && el.contains(box) ? box : null;
    const caret = typing && ([typing.selectionStart, typing.selectionEnd, typing.selectionDirection] as const);
    // Likewise a button or checkbox in a redrawn message (it changes whenever someone reacts, §20.3, or it is
    // selected, §21.1): focus its replacement.
    const held =
      !typing && (box instanceof HTMLButtonElement || box instanceof HTMLInputElement) && el.contains(box) ? sameButton(box) : null;
    reconcile(el, nodes);
    if (anchor) restoreAnchor(el, anchor);
    if (typing && caret && !typing.isConnected && editing && !focusAfter) {
      const next = el.querySelector<HTMLTextAreaElement>(`${byId(editing)} textarea.edit-input`);
      if (next) fitRows(next);
      next?.focus();
      next?.setSelectionRange(...caret);
    }
    if (held && box instanceof HTMLElement && !box.isConnected && !focusAfter)
      find(held.id, held.selectors)?.focus({ preventScroll: true });

    // forget elements for messages no longer in the window
    const live = new Set(win.items.map((m) => m.id));
    for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
    attachments.prune();

    if (focusAfter) {
      const target = find(focusAfter.id, focusAfter.selector);
      target?.focus();
      if (focusAfter.caretToEnd && target instanceof HTMLTextAreaElement) {
        // rowsFor() counts only newlines: a long line wrapped in a narrow window (or zoomed in) needs its wrapped rows.
        fitRows(target);
        target.setSelectionRange(target.value.length, target.value.length);
        // The whole message, its "Enter to save" line too: focus only scrolls the box into view (QA BUG-187).
        target.closest("li")?.scrollIntoView?.({ block: "nearest" });
      }
      focusAfter = null;
    }
  }

  /** Where the focused button `b` will be once its message is redrawn: the same button, or the nearest one left. */
  function sameButton(b: HTMLButtonElement | HTMLInputElement): { id: string; selectors: readonly string[] } | null {
    const id = b.closest<HTMLElement>("li.msg")?.dataset.id;
    if (!id) return null;
    if (b instanceof HTMLInputElement) return { id, selectors: ["input.select"] };
    const emoji = b.closest<HTMLElement>(".reactions [data-emoji]")?.dataset.emoji;
    if (emoji) return { id, selectors: reactionFocus(emoji) };
    const cls = b.classList[0];
    const parent = b.parentElement?.classList[0];
    return cls && parent ? { id, selectors: [`.${parent} > .${cls}`] } : null;
  }

  function find(id: string, selector: string | readonly string[]): HTMLElement | null {
    for (const s of typeof selector === "string" ? [selector] : selector) {
      const found = el.querySelector<HTMLElement>(`${byId(id)} ${s}`);
      if (found) return found;
    }
    return null;
  }

  const list: MessageList = {
    el,
    topSentinel,
    bottomSentinel,
    render,
    startEdit(id) {
      editing = id;
      editText = null;
      confirmDelete = null;
      confirmReport = null;
      focusAfter = { id, selector: "textarea.edit-input", caretToEnd: true };
      render();
    },
    stopEdit() {
      editing = null;
      editText = null;
    },
    setError(id, error) {
      if (error) errors.set(id, error);
      else errors.delete(id);
    },
    focusIn(id, selectors, later) {
      if (later) focusAfter = { id, selector: selectors };
      else find(id, selectors)?.focus();
    },
    setUpload(id, fraction) {
      uploads.set(id, fraction);
      const bar = el.querySelector<HTMLProgressElement>(`${byId(id)} progress.att-progress`);
      if (bar) bar.value = fraction;
    },
  };
  return list;
}
