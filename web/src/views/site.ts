// Site settings (DESIGN.md §50): /site, the page an admin changes the site's settings on, laid out as Settings
// (views/profile.ts) with its stylesheet: the name and logo, signing up, usage statistics, linked servers and the oldest
// Android app. GET and PATCH /api/chat/site, which refuse anyone else. A switch on its own saves at once; fields have Save.
//
// A lazy chunk: app.ts loads it for /site.

import { ApiError, reasonOf } from "../api.ts";
import type { Ctx } from "../context.ts";
import { type Child, clear, h, uniqueId } from "../dom.ts";
import { textLength } from "../lib/limits.ts";
import type { View } from "../router.ts";
import { createScope } from "../scope.ts";
import { startSite } from "../site.ts";
import * as S from "../strings/site.ts";
import { createPeers } from "./site-peers.ts";

export { loadStylesheet } from "./profile.ts";

const PATH = "/api/chat/site";

/** The site record's limits (§24.1), as lib/limits.ts LIMITS: here, off the critical path. */
export const SITE_LIMITS = {
  title: 48,
  logoBytes: 1024 * 1024,
  logoTypes: ["image/svg+xml", "image/png", "image/jpeg", "image/webp", "image/gif"],
} as const;

/** What GET and PATCH /api/chat/site answer. */
interface Settings {
  title: string;
  /** The logo's path, or "". */
  logo: string;
  invite_only: boolean;
  invite_code: string;
  no_stats: boolean;
  federation: boolean;
  min_android_version: number;
}

/** Why `file` can't be the logo, or "" (the server checks again). */
export function logoProblem(file: Pick<File, "type" | "size">): string {
  if (!(SITE_LIMITS.logoTypes as readonly string[]).includes(file.type)) return S.CHOOSE_AN_IMAGE;
  return file.size > SITE_LIMITS.logoBytes ? S.LOGO_TOO_LARGE : "";
}

export function createSiteView({ api, store }: Pick<Ctx, "api" | "store">): View {
  const vid = uniqueId("site");
  const scope = createScope();
  const { signal } = scope;
  let root: HTMLElement;
  /** Stops the reload of what the rest of the app shows of the site. */
  let stopReload = () => {};

  const status = (text = "") => h("p", { class: "field-status", role: "status" }, text);
  const say = (el: HTMLElement, text: string, error = false) => {
    el.textContent = text;
    el.classList.toggle("error", error);
  };

  /** Save `body`, saying how it went in `el`; the settings as saved, or null. `off`: disabled meanwhile. */
  async function save(body: Record<string, unknown>, el: HTMLElement, off: (HTMLInputElement | HTMLButtonElement)[]) {
    for (const c of off) c.disabled = true;
    say(el, "");
    try {
      const saved = await api.request<Settings>(PATH, { method: "PATCH", body });
      // The sidebar, the login page and the tab's title follow (§24.3), also once this page is left.
      stopReload();
      stopReload = startSite(api, store);
      if (!scope.active) return null;
      say(el, S.SAVED);
      return saved;
    } catch (e) {
      // The server goes by what the file is, not its name.
      const notImage = e instanceof ApiError && e.codes.logo === "validation_invalid_mime_type";
      if (scope.active) say(el, notImage ? S.CHOOSE_AN_IMAGE : reasonOf(e), true);
      return null;
    } finally {
      for (const c of off) c.disabled = false;
    }
  }

  const card = (title: string, children: Child[]) => {
    const id = uniqueId("site-card");
    return h("section", { class: "card", "aria-labelledby": id }, [h("h2", { id }, title), ...children]);
  };
  const switchRow = (label: string, checked: boolean) => {
    const input = h("input", { type: "checkbox", role: "switch" });
    input.checked = checked;
    return { input, el: h("label", { class: "notify-choice" }, [input, label]) };
  };
  /** A labelled field with Save next to it. */
  const field = (input: HTMLInputElement, label: string, note: HTMLElement, submit: (btn: HTMLButtonElement) => void) => {
    const btn = h("button", { type: "submit", class: "primary" }, S.SAVE);
    note.id = `${input.id}-status`;
    input.setAttribute("aria-describedby", note.id);
    const onSubmit = (e: Event) => {
      e.preventDefault();
      if (!btn.disabled) submit(btn);
    };
    return h("form", { class: "profile-name", novalidate: true, on: { submit: onSubmit }, signal }, [
      h("label", { for: input.id }, label),
      h("div", { class: "row" }, [input, btn]),
      note,
    ]);
  };

  function branding(s: Settings) {
    const picture = h("div", { class: "site-logo" });
    const file = h("input", { id: `${vid}-logo`, type: "file", accept: SITE_LIMITS.logoTypes.join(","), class: "visually-hidden" });
    const remove = h("button", { type: "button" }, S.REMOVE);
    const logoStatus = status(S.LOGO_HINT);
    const show = (logo: string) => {
      // Without one, the app's own.
      picture.replaceChildren(h("img", { src: logo || "/icons/icon.svg", alt: "" }));
      remove.hidden = !logo;
    };
    const setLogo = async (logo: File | null) => {
      const saved = await save({ logo }, logoStatus, [file, remove]);
      if (saved) show(saved.logo);
    };
    file.addEventListener(
      "change",
      () => {
        const f = file.files?.[0];
        file.value = ""; // picking the same file again must fire `change` again
        if (!f) return;
        const problem = logoProblem(f);
        if (problem) say(logoStatus, problem, true);
        else void setLogo(f);
      },
      { signal },
    );
    remove.addEventListener("click", () => void setLogo(null), { signal });
    show(s.logo);

    const title = h("input", { id: `${vid}-title`, name: "title", autocomplete: "off" });
    title.value = s.title;
    const titleStatus = status(S.NAME_HINT);
    return card(S.NAME_AND_LOGO, [
      h("div", { class: "profile-avatar" }, [
        picture,
        h("div", {}, [
          h("div", { class: "profile-avatar-actions" }, [file, h("label", { for: file.id, class: "button" }, S.CHANGE_LOGO), remove]),
          logoStatus,
        ]),
      ]),
      field(title, S.SITE_NAME, titleStatus, async (btn) => {
        const value = title.value.trim();
        if (!value) return say(titleStatus, S.NAME_EMPTY, true);
        if (textLength(value) > SITE_LIMITS.title) return say(titleStatus, S.nameTooLong(SITE_LIMITS.title), true);
        const saved = await save({ title: value }, titleStatus, [btn]);
        if (saved) title.value = saved.title;
      }),
    ]);
  }

  function signups(s: Settings) {
    const only = switchRow(S.INVITE_ONLY, s.invite_only);
    const code = h("input", {
      id: `${vid}-code`,
      name: "invite_code",
      autocomplete: "off",
      autocapitalize: "none",
      spellcheck: false,
      maxlength: 100,
    });
    code.value = s.invite_code;
    const hint = h("p", { class: "field-status" });
    const note = status();
    /** What the choices made so far mean, saved or not. */
    const explain = () => {
      hint.textContent = !only.input.checked ? S.SIGNUPS_OPEN : code.value.trim() ? S.SIGNUPS_CODE : S.SIGNUPS_CLOSED;
      form.hidden = !only.input.checked;
    };
    const form = field(code, S.INVITE_CODE, note, async (btn) => {
      const saved = await save({ invite_code: code.value }, note, [btn]);
      if (saved) code.value = saved.invite_code;
      explain();
    });
    const switchNote = status();
    only.input.addEventListener(
      "change",
      async () => {
        const on = only.input.checked;
        const saved = await save({ invite_only: on }, switchNote, [only.input]);
        if (!saved) only.input.checked = !on;
        explain();
      },
      { signal },
    );
    code.addEventListener("input", explain, { signal });
    explain();
    return card(S.SIGNUPS, [hint, only.el, switchNote, form]);
  }

  /** A card with one switch, saved as it is flipped. `inverted`: the setting says "off" (no_stats). */
  function switchCard(
    title: string,
    hint: string,
    label: string,
    key: "no_stats" | "federation",
    s: Settings,
    inverted = false,
    more: Child = null,
    onSaved: (on: boolean) => void = () => {},
  ) {
    const row = switchRow(label, s[key] !== inverted);
    const note = status();
    row.input.addEventListener(
      "change",
      async () => {
        const on = row.input.checked;
        if (!(await save({ [key]: on !== inverted }, note, [row.input]))) row.input.checked = !on;
        else onSaved(on);
      },
      { signal },
    );
    return card(title, [h("p", { class: "field-status" }, hint), row.el, note, more]);
  }

  function android(s: Settings) {
    const version = h("input", { id: `${vid}-android`, name: "min_android_version", inputmode: "numeric", autocomplete: "off" });
    version.value = String(s.min_android_version);
    const note = status(S.VERSION_HINT);
    return card(S.ANDROID_APP, [
      field(version, S.OLDEST_VERSION, note, async (btn) => {
        const value = version.value.trim() || "0";
        if (!/^\d{1,9}$/.test(value)) return say(note, S.WHOLE_NUMBER, true);
        const saved = await save({ min_android_version: Number(value) }, note, [btn]);
        if (saved) version.value = String(saved.min_android_version);
      }),
    ]);
  }

  return {
    mount(el) {
      root = el;
      const body = h("div", { class: "profile-body" }, h("p", { class: "field-status", role: "status" }, S.LOADING));
      clear(root);
      root.append(
        h("section", { class: "profile", "aria-labelledby": `${vid}-heading` }, [
          h("header", { class: "room-header" }, [
            h("a", { href: "/", class: "back ic i-back", "aria-label": S.BACK_TO_ROOMS }),
            h("h1", { id: `${vid}-heading` }, S.SITE_SETTINGS),
          ]),
          body,
        ]),
      );
      api.request<Settings>(PATH, { signal }).then(
        (s) => {
          if (!scope.active) return;
          const peers = createPeers({ api, scope });
          peers.setOn(s.federation);
          body.replaceChildren(
            branding(s),
            signups(s),
            switchCard(
              S.USAGE_STATISTICS,
              S.STATS_HINT,
              S.RECORD_STATISTICS,
              "no_stats",
              s,
              true,
              h("a", { href: "/stats" }, S.OPEN_STATISTICS),
            ),
            switchCard(S.LINKED_SERVERS, S.LINKED_HINT, S.ALLOW_LINKING, "federation", s, false, peers.el, peers.setOn),
            android(s),
          );
        },
        (e: unknown) => {
          if (!scope.active) return;
          const text = e instanceof ApiError && e.status === 403 ? S.ONLY_ADMINS : reasonOf(e);
          body.replaceChildren(h("p", { class: "field-status error", role: "alert" }, text));
        },
      );
    },
    unmount() {
      scope.dispose();
      clear(root);
    },
  };
}
