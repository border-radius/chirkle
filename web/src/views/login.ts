// Login / signup screen (§7.1): /login and /signup, reached from the header (§23.3). The site's logo over a heading
// with its title ("Log in to Chirkle"), the form, and a line under it to switch to the other one: no card, no tabs, and
// no top bar on these pages (UX review 08). Asks for an invite code to sign up while the site is invite-only (§24). Forgot password (§39): "Forgot
// password?" asks for the email to send a link to, and the link's page (/reset-password/:token) sets the new one.
//
// A lazy chunk: app.ts loads it for /login and /signup (at once for someone not signed in).

import { type Api, ApiError, errorMessage, SIGNUP_LOGIN_FAILED } from "../api.ts";
import { clear, h, uniqueId } from "../dom.ts";
import { byLine } from "../header.ts";
import { LIMITS, textLength } from "../lib/limits.ts";
import { DEFAULT_SITE, type User } from "../lib/types.ts";
import type { View } from "../router.ts";
import type { AppState, Store } from "../store.ts";
import * as S from "../strings/login.ts";

type Mode = "login" | "signup" | "forgot" | "reset";
type Field = "name" | "email" | "password" | "invite_code";

interface FieldSpec {
  name: Field;
  label: string;
  type: string;
  autocomplete: string;
  extra?: Record<string, string | number>;
}

const fieldSpecs = (): Record<Mode, FieldSpec[]> => ({
  login: [
    { name: "email", label: S.EMAIL, type: "email", autocomplete: "email" },
    { name: "password", label: S.PASSWORD, type: "password", autocomplete: "current-password" },
  ],
  forgot: [{ name: "email", label: S.EMAIL, type: "email", autocomplete: "email" }],
  reset: [
    { name: "password", label: S.NEW_PASSWORD, type: "password", autocomplete: "new-password", extra: { minlength: LIMITS.passwordMin } },
  ],
  signup: [
    // No `maxlength`: it counts UTF-16 units (an emoji is 2), the server counts characters. Checked on submit.
    { name: "name", label: S.DISPLAY_NAME, type: "text", autocomplete: "nickname" },
    { name: "email", label: S.EMAIL, type: "email", autocomplete: "email" },
    { name: "password", label: S.PASSWORD, type: "password", autocomplete: "new-password", extra: { minlength: LIMITS.passwordMin } },
  ],
});

/** Asked for last on signup, while the site is invite-only (§24). */
const INVITE: FieldSpec = { name: "invite_code", label: S.INVITE_CODE, type: "text", autocomplete: "off" };

const TITLES: Record<Mode, string> = { login: S.LOG_IN, signup: S.SIGN_UP, forgot: S.RESET_PASSWORD, reset: S.SET_NEW_PASSWORD };
const BUTTONS: Partial<Record<Mode, string>> = { forgot: S.SEND_LINK, reset: S.SET_PASSWORD };
const hints = (): Partial<Record<Mode, string>> => ({
  forgot: S.FORGOT_HINT,
  reset: S.resetHint(LIMITS.passwordMin),
});

/** The email a reset token was made for (its claims), or "". */
function tokenEmail(token: string): string {
  try {
    const claims = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { email?: unknown };
    return typeof claims.email === "string" ? claims.email : "";
  } catch {
    return "";
  }
}

/** `store`: where the site's branding and signup policy are (§24); the defaults without one. */
export function createLoginView(deps: { api: Api; onLogin: (user: User) => void; mode?: Mode; store?: Store<AppState> }): View {
  const FIELDS = fieldSpecs();
  const HINTS = hints();
  let ac: AbortController | null = null;
  let mode: Mode = deps.mode ?? "login";
  let busy = false;
  /** The reset link's token (mode "reset"); where the forgot form's link went, once sent. */
  let token = "";
  let sentTo = "";
  const values: Record<Field, string> = { name: "", email: "", password: "", invite_code: "" };
  const site = () => deps.store?.get().site ?? DEFAULT_SITE;
  /** The server has no Open Air rooms (the guest's list loaded empty): "Just looking?" would only come back here. */
  const nothingToRead = () => {
    const s = deps.store?.get();
    return !!s && !s.user && s.roomsStatus === "ready" && !s.rooms.size;
  };
  const fieldsOf = (m: Mode) => (m === "signup" && site().inviteOnly ? [...FIELDS.signup, INVITE] : FIELDS[m]);
  let offStore = () => {};
  const prefix = uniqueId("login");
  let root: HTMLElement;

  type Errors = { form?: string; fields?: Record<string, string> };
  /** What the form on screen says is wrong. */
  let said: Errors = {};

  function render(errors: Errors = {}) {
    said = errors;
    // What is typed (autofill may not say so), and the field being typed in: the form is drawn again under it when the
    // site comes in (QA BUG-314).
    for (const i of root.querySelectorAll<HTMLInputElement>("form.auth-form input")) values[i.name as Field] = i.value;
    const typing = document.activeElement;
    const at = typing instanceof HTMLInputElement && root.contains(typing) ? typing : null;
    const caret = at && ([at.selectionStart, at.selectionEnd] as const);
    ac?.abort();
    ac = new AbortController();
    const { signal } = ac;
    const toMode = (m: Mode) => () => {
      mode = m;
      sentTo = "";
      render();
    };
    // Log in ⇄ Sign up, keeping what was typed; the focus goes to the first field, as the link it was on is gone.
    const switchTo = (m: Mode, label: string) =>
      h(
        "button",
        {
          type: "button",
          class: "link",
          on: {
            click: () => {
              toMode(m)();
              root.querySelector<HTMLInputElement>("input")?.focus();
            },
          },
          signal,
        },
        label,
      );

    const submit = h("button", { type: "submit", class: "primary", disabled: busy }, BUTTONS[mode] ?? TITLES[mode]);
    const forgot =
      mode === "login" && site().passwordReset
        ? h("button", { type: "button", class: "link auth-forgot", on: { click: toMode("forgot") }, signal }, S.FORGOT_PASSWORD)
        : null;

    const fields = fieldsOf(mode).map((f) => {
      const id = `${prefix}-${f.name}`;
      const errId = `${id}-error`;
      const error = errors.fields?.[f.name];
      const label = h("label", { for: id }, f.label);
      return h("div", { class: "field" }, [
        // "Forgot password?" on the Password label's line (UX review 08).
        f.name === "password" && forgot ? h("div", { class: "field-head" }, [label, forgot]) : label,
        h("input", {
          id,
          name: f.name,
          type: f.type,
          autocomplete: f.autocomplete,
          required: true,
          value: values[f.name],
          "aria-invalid": error ? "true" : null,
          "aria-describedby": errId,
          ...f.extra,
          on: { input: (e) => (values[f.name] = (e.target as HTMLInputElement).value) },
          signal,
        }),
        h("p", { id: errId, class: "field-error" }, error ?? ""),
      ]);
    });

    const form = h(
      "form",
      {
        class: "auth-form",
        "aria-label": TITLES[mode],
        on: {
          submit: (e) => {
            e.preventDefault();
            // Read the inputs now: autofill/password managers may not fire input events.
            for (const f of fieldsOf(mode)) values[f.name] = (form.elements.namedItem(f.name) as HTMLInputElement).value;
            void onSubmit(submit);
          },
        },
        signal,
      },
      [
        HINTS[mode] ? h("p", { class: "auth-hint" }, HINTS[mode]) : null,
        ...fields,
        h("p", { role: "alert", class: "form-error" }, errors.form ?? ""),
        submit,
      ],
    );
    // The link was sent: say where, in place of the form.
    const sent = sentTo ? h("p", { role: "status", class: "auth-hint" }, S.linkSent(sentTo)) : null;
    const back =
      mode === "forgot"
        ? h("button", { type: "button", class: "link auth-back", on: { click: toMode("login") }, signal }, S.BACK_TO_LOG_IN)
        : h("a", { href: "/login", class: "auth-back" }, S.BACK_TO_LOG_IN);

    const { title, logo } = site();
    const heading = mode === "login" ? S.logInTo(title) : mode === "signup" ? S.signUpFor(title) : TITLES[mode];
    const other =
      mode === "login"
        ? h("p", { class: "auth-switch" }, [S.NEW_HERE, " ", switchTo("signup", S.CREATE_AN_ACCOUNT)])
        : mode === "signup"
          ? h("p", { class: "auth-switch" }, [S.HAVE_AN_ACCOUNT, " ", switchTo("login", S.LOG_IN)])
          : back;
    clear(root);
    root.append(
      h("section", { class: "auth" }, [
        h("h1", { class: logo ? "has-logo" : "" }, [logo ? h("img", { src: logo, alt: "", class: "brand-logo" }) : null, heading]),
        byLine(site(), "p"),
        h("div", { class: "auth-card" }, [sent ?? form, other]),
        h("p", { class: "auth-skip", hidden: nothingToRead() }, h("a", { href: "/" }, S.JUST_LOOKING)),
      ]),
    );
    const again = at && root.querySelector<HTMLInputElement>(`input[name="${at.name}"]`);
    if (!again) return;
    again.focus();
    // The caret where it was; an email field doesn't tell: at the end, where setting the value puts it.
    const { value } = again;
    again.value = "";
    again.value = value;
    if (caret && caret[0] !== null) again.setSelectionRange(caret[0], caret[1]);
  }

  async function onSubmit(button: HTMLButtonElement) {
    if (busy) return;
    if (mode === "signup" && textLength(values.name.trim()) > LIMITS.userName) {
      render({ fields: { name: S.nameTooLong(LIMITS.userName) } });
      return;
    }
    if (mode === "signup" && new TextEncoder().encode(values.password).length > LIMITS.passwordMaxBytes) {
      render({ fields: { password: S.PASSWORD_TOO_LONG } });
      return;
    }
    busy = true;
    button.disabled = true;
    /** Which form was sent: another may show by the time the answer comes, which isn't about it (QA BUG-313). */
    const sent = mode;
    try {
      if (mode === "forgot") {
        const email = values.email.trim();
        await deps.api.requestPasswordReset(email);
        busy = false;
        if (!ac || ac.signal.aborted) return; // unmounted meanwhile
        if (mode === sent) sentTo = email;
        render();
        return;
      }
      if (mode === "reset") {
        await deps.api.confirmPasswordReset(token, values.password);
        const email = tokenEmail(token);
        try {
          // Logged out everywhere, this tab included: log in with the new password.
          const user = await deps.api.logIn(email, values.password);
          busy = false;
          deps.onLogin(user);
        } catch {
          busy = false;
          mode = "login";
          values.email = email;
          render({ form: S.PASSWORD_CHANGED });
        }
        return;
      }
      const user =
        sent === "login"
          ? await deps.api.logIn(values.email, values.password)
          : await deps.api.signUp({
              name: values.name,
              email: values.email,
              password: values.password,
              ...(site().inviteOnly ? { inviteCode: values.invite_code } : {}),
            });
      busy = false;
      button.disabled = false;
      deps.onLogin(user);
    } catch (e) {
      busy = false;
      if (!ac || ac.signal.aborted) return; // unmounted meanwhile
      if (e instanceof ApiError && e.codes.auth === SIGNUP_LOGIN_FAILED) {
        // The account exists now: signing up again would only say the email is taken.
        mode = "login";
        render({ form: S.createdButNotLoggedIn(errorMessage(e)) });
        return;
      }
      if (mode !== sent) return render();
      // Errors for fields on screen go next to them; anything else (network, rate limit, …) above the button.
      const all = e instanceof ApiError ? e.fields : {};
      const fields = Object.fromEntries(Object.entries(all).filter(([k]) => fieldsOf(mode).some((f) => f.name === k)));
      // PocketBase says "Value must be unique." (QA BUG-49).
      if (mode === "signup" && e instanceof ApiError && e.codes.email === "validation_not_unique") {
        fields.email = S.EMAIL_TAKEN;
      }
      // A refused login is a 400 without field errors; PocketBase's "Failed to authenticate." doesn't say why (QA BUG-40).
      const badLogin = mode === "login" && e instanceof ApiError && e.status === 400;
      // The site became invite-only after this page loaded (§24): no code field on screen to put the error next to.
      const invite = e instanceof ApiError && !fields.invite_code ? all.invite_code : undefined;
      // A reset link that ran out (30 minutes) or was used already.
      const expired = mode === "reset" && e instanceof ApiError && e.codes.token ? S.LINK_EXPIRED : "";
      const form = Object.keys(fields).length ? "" : invite || expired || (badLogin ? S.WRONG_LOGIN : errorMessage(e));
      render({ form, fields });
    }
  }

  return {
    mount(el, params) {
      root = el;
      token = params.token ?? "";
      // For the app's styles: no :has(.auth) on its root (PERF.md §17, app.ts withSidebar).
      if (el.parentElement) el.parentElement.dataset.auth = "";
      render();
      // The site loaded (or changed) while on this page: its title, and maybe the invite code field.
      offStore =
        deps.store?.subscribe((s, prev) => {
          if (s.site !== prev.site && !busy) render(said);
          const skip = root.querySelector<HTMLElement>(".auth-skip");
          if (skip) skip.hidden = nothingToRead();
        }) ?? (() => {});
    },
    unmount() {
      offStore();
      ac?.abort();
      ac = null;
      if (root.parentElement) delete root.parentElement.dataset.auth;
      clear(root);
    },
  };
}
