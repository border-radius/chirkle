// A throwaway server with one room that uses every feature a message has, kept running for a look, and photographed
// (desktop and mobile, light and dark) into OUT. Built on scripts/screenshots.ts's approach.
//
//   npm run build && node --no-warnings scripts/demo-chat.ts [outDir] [--keep]
//
// --keep leaves the server running after the photographs (Ctrl-C stops it); it prints the URL and the login.
// --data=DIR keeps the server's data in DIR (an empty one) instead of a throwaway directory, to photograph the same
// messages again later, e.g. before and after a change.

import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Browser, chromium } from "@playwright/test";
import { disableRateLimits, startPocketBase } from "../tests/support/pocketbase.ts";
import { runSql } from "../tests/support/sql.ts";
import { type Api, createApi } from "../web/src/api.ts";
import { newId } from "../web/src/lib/id.ts";
import { toPb } from "../web/src/lib/time.ts";
import type { Room } from "../web/src/lib/types.ts";
import { createClient } from "../web/src/pb.ts";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const KEEP = args.includes("--keep");
const DATA = args.find((a) => a.startsWith("--data="))?.slice("--data=".length);
const OUT = resolve(args.find((a) => !a.startsWith("--")) ?? join(root, "demo-shots"));
const PASSWORD = "password-123";
const MINUTE = 60_000;
const ffmpegDir = (() => {
  try {
    return execFileSync("sh", ["-c", "ls -d $HOME/.local/ffmpeg/*/ 2>/dev/null | head -1"]).toString().trim();
  } catch {
    return "";
  }
})();
const FFMPEG = ffmpegDir ? join(ffmpegDir, "ffmpeg") : "ffmpeg";

interface Person {
  key: string;
  name: string;
  avatar?: [string, string, number];
}
const PEOPLE: Person[] = [
  { key: "alex", name: "Alex Morgan", avatar: ["#7c5cff", "#ff8fb1", 135] },
  { key: "maya", name: "Maya Chen", avatar: ["#ffb347", "#ff5f6d", 160] },
  { key: "leo", name: "Leo Fischer", avatar: ["#43cea2", "#185a9d", 120] },
  { key: "amara", name: "Amara Okafor" },
  { key: "sam", name: "Sam Rivera", avatar: ["#f7971e", "#ffd200", 200] },
  { key: "yuki", name: "Yuki Tanaka" },
  { key: "priya", name: "Priya Nair", avatar: ["#00c6ff", "#0072ff", 140] },
];

type Kind = "photo" | "photo2" | "photo3" | "tall" | "video" | "audio" | "pdf" | "zip";
/** One message. `ago` in minutes. */
interface Line {
  by: string;
  ago: number;
  text: string;
  tag?: string;
  reply?: string;
  files?: Kind[];
  reactions?: [emoji: string, who: string[]][];
  /** Minutes after sending it was edited. */
  edit?: { text: string; after: number };
  delete?: boolean;
  pin?: boolean;
  previews?: { url: string; title: string; icon: "data" | "letter" }[];
  /** A service message (no author): `by` is ignored. */
  service?: boolean;
  /** Forward the message tagged so (in SOURCE) here, as `by`. */
  forward?: string;
}

const DAY = 24 * 60;

/** The source room for forwards. */
const SOURCE: Line[] = [
  { by: "priya", ago: 2 * DAY, tag: "metrics", text: "Weekly numbers: activation is up 12% since the new empty states shipped 📈" },
  { by: "leo", ago: 2 * DAY - 5, tag: "gone", text: "Draft pricing table, please don't share yet" },
];

/** The room everything is in, oldest first. */
const ROOM: Line[] = [
  { service: true, by: "", ago: DAY + 300, text: "Maya Chen created the room" },
  {
    by: "maya",
    ago: DAY + 240,
    tag: "kickoff",
    pin: true,
    text: "Kickoff for the 2.5 redesign 🎨 Brief and timeline are in the doc: https://example.com/docs/redesign-2-5",
    previews: [{ url: "https://example.com/docs/redesign-2-5", title: "Redesign 2.5 — brief & timeline", icon: "data" }],
  },
  {
    by: "maya",
    ago: DAY + 239,
    text: "Goals, in short:\n• a calmer message list\n• replies that read at a glance\n• the composer on phones, finally",
  },
  { by: "leo", ago: DAY + 200, tag: "palette", files: ["photo", "photo2", "photo3"], text: "First pass at the palette, three directions" },
  {
    by: "sam",
    ago: DAY + 190,
    reply: "palette",
    text: "The middle one! It holds up in dark mode too",
    reactions: [["💯", ["leo", "maya"]]],
  },
  {
    by: "alex",
    ago: DAY + 120,
    tag: "mine",
    text: "Agreed on the middle one. Let's lock it by Friday so engineering can start on tokens.",
  },
  { by: "yuki", ago: DAY + 60, tag: "oops", text: "Ignore this, wrong room", delete: true },
  { by: "amara", ago: DAY + 55, reply: "oops", text: "😄 happens to the best of us" },

  // today
  { by: "priya", ago: 180, forward: "metrics", text: "" },
  { by: "leo", ago: 170, forward: "gone", text: "" },
  { by: "maya", ago: 150, reply: "mine", text: "Friday works. @alex_morgan can you review the type scale before then?" },
  { by: "alex", ago: 140, text: "Will do 👍", edit: { text: "Will do, first thing tomorrow 👍", after: 2 } },
  { by: "yuki", ago: 120, tag: "walk", files: ["video"], text: "Screen recording of the new onboarding walkthrough" },
  { by: "sam", ago: 110, files: ["audio"], text: "Voice note with my notes on it, easier than typing" },
  { by: "priya", ago: 95, files: ["pdf", "zip"], text: "Spec and the exported icons" },
  { by: "leo", ago: 80, tag: "shots", files: ["photo", "tall", "photo2", "photo3", "photo", "photo2"], text: "" },
  { by: "amara", ago: 70, reply: "shots", text: "These are gorgeous. Is the tall one the mobile sidebar?" },
  { by: "leo", ago: 69, text: "Yes! Swipe in from the left" },
  {
    by: "sam",
    ago: 60,
    text: "Links for later: https://example.org/research/reading-patterns and https://news.example.net/design-systems-2026",
    previews: [
      { url: "https://example.org/research/reading-patterns", title: "How people read chat: eye-tracking findings", icon: "data" },
      { url: "https://news.example.net/design-systems-2026", title: "The state of design systems, 2026", icon: "letter" },
    ],
  },
  { by: "maya", ago: 45, text: "🎉", reactions: [["🎉", ["alex", "leo", "sam", "priya", "yuki"]]] },
  { by: "yuki", ago: 30, reply: "walk", text: "Updated the recording with the skip button, same link" },
  {
    by: "priya",
    ago: 22,
    text: "Heads-up @sam_rivera and @leo_fischer: design crit moved to 4pm",
    reactions: [
      ["👍", ["sam", "leo", "alex"]],
      ["🙏", ["amara"]],
      ["👀", ["maya"]],
    ],
  },
  {
    by: "amara",
    ago: 12,
    text: "This is a longer message to see how text wraps across several lines in the list. It goes on a bit, talking about spacing, rhythm, and how the eye moves from one name to the next when a room is busy and everyone is talking at once.",
  },
  { by: "sam", ago: 4, text: "@alex_morgan quick one: can I take the empty-state illustrations?" },
  { by: "sam", ago: 3, text: "No rush" },
];

const pb = await startPocketBase({
  publicDir: join(root, "pb_public"),
  fixtureRoute: true,
  env: { FFMPEG },
  ...(KEEP ? { port: 8199 } : {}),
  ...(DATA ? { dataDir: resolve(DATA) } : {}),
});
let browser: Browser | undefined;
let stopped = false;
async function stop() {
  if (stopped) return;
  stopped = true;
  await browser?.close();
  await pb.stop();
}
try {
  await disableRateLimits(pb.url);
  browser = await chromium.launch();
  const now = Date.now();

  const apis = new Map<string, Api>();
  const ids = new Map<string, string>();
  for (const p of PEOPLE) {
    const api = createApi(createClient(pb.url));
    const user = await api.signUp({ email: `${p.key}@example.com`, password: PASSWORD, name: p.name });
    if (p.avatar)
      await api.setAvatar(new File([await render(browser, avatarHtml(p.avatar), 256, 256)], `${p.key}.png`, { type: "image/png" }));
    apis.set(p.key, api);
    ids.set(p.key, user.id);
  }
  const as = (key: string) => apis.get(key)!;

  const media = await makeMedia(browser);
  const fileOf = (k: Kind): File => {
    const [name, type, bytes] = media[k];
    return new File([bytes], name, { type });
  };
  const favicon = `data:image/png;base64,${Buffer.from(await render(browser, faviconHtml(), 32, 32)).toString("base64")}`;

  const times: { id: string; at: number; edited?: number }[] = [];
  const sql: { sql: string; params?: Record<string, string | number> }[] = [];
  const tags = new Map<string, string>();

  async function post(room: Room, lines: Line[]) {
    for (const l of lines) {
      const at = now - l.ago * MINUTE;
      if (l.service) {
        const id = newId();
        sql.push({
          sql: "INSERT INTO messages (id, room, author, text, created, updated) VALUES ({:id}, {:room}, '', {:text}, {:at}, {:at})",
          params: { id, room: room.id, text: l.text, at: toPb(at) },
        });
        continue;
      }
      let id: string;
      if (l.forward) {
        const [fwd] = await as(l.by).forward([tags.get(l.forward)!], room.id);
        id = fwd!.id;
      } else {
        id = newId();
        const files = l.files?.map(fileOf);
        const replyTo = l.reply ? tags.get(l.reply) : undefined;
        await as(l.by).send({ id, room: room.id, text: l.text, ...(files ? { files } : {}), ...(replyTo ? { replyTo } : {}) });
      }
      for (const [emoji, who] of l.reactions ?? []) for (const k of who) await as(k).react(id, emoji, true);
      if (l.edit) await as(l.by).edit(id, l.edit.text);
      if (l.pin) await as(l.by).setPin(id, true);
      if (l.tag) tags.set(l.tag, id);
      if (l.previews) {
        const previews = l.previews.map((p) => ({ url: p.url, title: p.title, icon: p.icon === "data" ? favicon : "" }));
        sql.push({ sql: "UPDATE messages SET previews = {:p} WHERE id = {:id}", params: { id, p: JSON.stringify(previews) } });
      }
      times.push({ id, at, ...(l.edit ? { edited: at + l.edit.after * MINUTE } : {}) });
    }
    // Deletes last, so replies quote a deleted message and forwards show a deleted original.
    for (const l of lines) if (l.delete && l.tag) await as(l.by).softDelete(tags.get(l.tag)!);
  }

  const source = await as("priya").createRoom("metrics", "public");
  await post(source, SOURCE);
  const room = await as("maya").createRoom("design", "public");
  await post(room, ROOM);
  await as("leo").softDelete(tags.get("gone")!);
  const general = await as("alex").createRoom("general", "public");
  await post(general, [{ by: "yuki", ago: 300, text: "Welcome aboard, Priya! 👋" }]);

  // Hidden & archived: a room of Yuki's Alex hid, and one of Alex's own, archived.
  const random = await as("yuki").createRoom("random", "public");
  await post(random, [{ by: "yuki", ago: 2 * DAY, text: "Anyone up for lunch?" }]);
  await as("alex").hideRoom(random.id);
  const brand = await as("alex").createRoom("brand-2025", "public");
  await post(brand, [{ by: "alex", ago: 3 * DAY, text: "Last year's brand work, for reference" }]);
  await as("alex").setArchived(brand.id, true);

  // Alex's DMs: Maya and Priya read, two new from Leo.
  const dm = async (key: string, lines: Line[]) => {
    const r = await as("alex").openDm(ids.get(key)!);
    await post(r, lines);
    return r;
  };
  const dmMaya = await dm("maya", [
    { by: "maya", ago: 400, text: "Got a minute for the type scale later?" },
    { by: "alex", ago: 390, text: "Sure, after lunch" },
  ]);
  const dmLeo = await dm("leo", [
    { by: "alex", ago: 90, text: "Can you send me the sidebar export?" },
    { by: "leo", ago: 8, text: "Here you go, both sizes" },
    { by: "leo", ago: 7, text: "Shout if the dark one looks off" },
  ]);
  const dmPriya = await dm("priya", [{ by: "priya", ago: 600, text: "Thanks for the review yesterday 🙏" }]);

  // Collections: two of Alex's (one private), and Maya's, which Alex follows, with three new since.
  const coll = (key: string, name: string, isPublic: boolean) =>
    as(key).request<{ id: string }>("/api/collections/collections/records", {
      method: "POST",
      body: { owner: ids.get(key), name, public: isPublic },
    });
  const add = (key: string, collection: string, k: Kind) =>
    as(key).request("/api/chat/items", { method: "POST", body: { collection, file: fileOf(k) } });
  const moodboard = await coll("alex", "Moodboard", true);
  for (const k of ["photo", "photo2", "photo3", "tall", "photo"] as Kind[]) await add("alex", moodboard.id, k);
  const type = await coll("alex", "Type specimens", false);
  for (const k of ["photo2", "photo3"] as Kind[]) await add("alex", type.id, k);
  const inspiration = await coll("maya", "Inspiration", true);
  await add("maya", inspiration.id, "photo");
  await as("alex").request("/api/chat/subs", { method: "POST", body: { collection: inspiration.id, on: true } });
  await as("alex").markSeen(inspiration.id);
  await new Promise((r) => setTimeout(r, 1100));
  for (const k of ["photo2", "photo3", "tall"] as Kind[]) await add("maya", inspiration.id, k);

  const alex = ids.get("alex")!;
  const readAt = now - 13 * MINUTE; // the last two of Sam's are new
  await runSql(pb.url, [
    ...sql,
    { sql: "DELETE FROM link_queue" },
    { sql: "UPDATE users SET created = {:at}, updated = {:at}", params: { at: toPb(now - 7 * DAY * MINUTE) } },
    ...times.map(({ id, at, edited }) => ({
      sql: "UPDATE messages SET created = {:at}, updated = {:at}, edited_at = CASE WHEN edited_at != '' THEN {:ed} ELSE '' END WHERE id = {:id}",
      params: { id, at: toPb(at), ed: toPb(edited ?? at) },
    })),
    { sql: "UPDATE rooms SET created = {:at}, updated = {:at}", params: { at: toPb(now - 3 * DAY * MINUTE) } },
    { sql: "UPDATE rooms SET last_message_at = COALESCE((SELECT MAX(created) FROM messages m WHERE m.room = rooms.id), created)" },
    { sql: "DELETE FROM room_reads WHERE user = {:me}", params: { me: alex } },
    ...[source.id, general.id, dmMaya.id, dmPriya.id, random.id, brand.id].map((r) => ({
      sql: "INSERT INTO room_reads (id, user, room, last_read_at) VALUES ({:id}, {:me}, {:room}, {:at})",
      params: { id: newId(), me: alex, room: r, at: toPb(now) },
    })),
    {
      sql: "INSERT INTO room_reads (id, user, room, last_read_at) VALUES ({:id}, {:me}, {:room}, {:at})",
      params: { id: newId(), me: alex, room: room.id, at: toPb(readAt) },
    },
    {
      sql: "INSERT INTO room_reads (id, user, room, last_read_at) VALUES ({:id}, {:me}, {:room}, {:at})",
      params: { id: newId(), me: alex, room: dmLeo.id, at: toPb(now - 30 * MINUTE) },
    },
  ]);
  // Give the server a moment to make the video's poster.
  await new Promise((r) => setTimeout(r, 4000));

  await mkdir(OUT, { recursive: true });
  const shots: { name: string; width: number; height: number; tallHeight: number; touch: boolean }[] = [
    { name: "desktop", width: 1440, height: 900, tallHeight: 2000, touch: false },
    { name: "mobile", width: 390, height: 844, tallHeight: 4200, touch: true },
  ];
  for (const s of shots)
    for (const scheme of ["light", "dark"] as const) {
      for (const tall of [false, true]) {
        // Opening the room marks it read: put the "New" line back each time.
        await runSql(pb.url, [
          {
            sql: "UPDATE room_reads SET last_read_at = {:at} WHERE user = {:me} AND room = {:room}",
            params: { at: toPb(readAt), me: alex, room: room.id },
          },
        ]);
        const ctx = await browser.newContext({
          viewport: { width: s.width, height: tall ? s.tallHeight : s.height },
          deviceScaleFactor: 2,
          hasTouch: s.touch,
          colorScheme: scheme,
          serviceWorkers: "block",
          locale: "en-US",
          timezoneId: afternoon(),
        });
        const page = await ctx.newPage();
        await page.goto(`${pb.url}/login`);
        await page.getByLabel("Email").fill("alex@example.com");
        await page.getByLabel("Password").fill(PASSWORD);
        await page.getByRole("button", { name: "Log in" }).click();
        await page.waitForURL((u) => u.pathname === "/");
        await page.goto(`${pb.url}/r/${room.id}`);
        await page.getByText("No rush").waitFor();
        await page.waitForLoadState("networkidle");
        // Not lazy ones out of sight (the sidebar's collection mosaics on a phone's room page): they never load.
        await page.waitForFunction(() => [...document.images].every((i) => i.complete || (i.loading === "lazy" && !i.checkVisibility())));
        await page.mouse.move(0, 0);
        await new Promise((r) => setTimeout(r, 500));
        const file = join(OUT, `${s.name}-${scheme}${tall ? "-full" : ""}.png`);
        await page.screenshot({ path: file });
        console.log(file);
        if (!tall && scheme === "light") {
          // The page as rendered, frozen into one self-contained file (CSS, fonts and images inlined, no scripts).
          await writeFile(join(OUT, `${s.name}.snapshot.html`), await page.evaluate(freeze));
          if (!s.touch) {
            const target = page.locator("li.msg", { hasText: "Heads-up" });
            await target.hover();
            await new Promise((r) => setTimeout(r, 300));
            await page.screenshot({ path: join(OUT, `${s.name}-${scheme}-hover.png`) });
          }
        }
        await ctx.close();
      }
    }
  if (KEEP) {
    console.log(`\nServer: ${pb.url}  (log in as alex@example.com / ${PASSWORD})\nCtrl-C to stop.`);
    process.on("SIGINT", () => void stop().then(() => process.exit(0)));
    process.on("SIGTERM", () => void stop().then(() => process.exit(0)));
    await new Promise(() => {});
  }
} finally {
  if (!KEEP) await stop();
}

/** Runs in the page: the document as one static HTML file, everything it loads inlined as data: URLs. */
async function freeze(): Promise<string> {
  const toData = async (url: string): Promise<string> => {
    try {
      const blob = await (await fetch(url)).blob();
      return await new Promise<string>((ok) => {
        const r = new FileReader();
        r.onload = () => ok(r.result as string);
        r.readAsDataURL(blob);
      });
    } catch {
      return url;
    }
  };
  const inlineUrls = async (css: string, base: string): Promise<string> => {
    const found = [...css.matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)/g)].filter((m) => !m[2]!.startsWith("data:"));
    const map = new Map<string, string>();
    for (const m of found) if (!map.has(m[2]!)) map.set(m[2]!, await toData(new URL(m[2]!, base).href));
    return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (all, _q, u: string) => (map.has(u) ? `url("${map.get(u)}")` : all));
  };
  let css = "";
  for (const sheet of [...document.styleSheets]) {
    try {
      const text = [...sheet.cssRules].map((r) => r.cssText).join("\n");
      css += `${await inlineUrls(text, sheet.href ?? location.href)}\n`;
    } catch {}
  }
  const doc = document.documentElement.cloneNode(true) as HTMLElement;
  const live = [...document.querySelectorAll("*")];
  const copies = [doc, ...doc.querySelectorAll("*")];
  // Keep where each scroller was (the message list sits at its bottom).
  live.forEach((el, i) => {
    if (el.scrollTop > 0) copies[i]!.setAttribute("data-scroll-bottom", String(el.scrollHeight - el.clientHeight - el.scrollTop));
    if (el === document.activeElement && el !== document.body) copies[i]!.setAttribute("data-focus", "");
  });
  for (const el of doc.querySelectorAll("script, link[rel=stylesheet], link[rel=modulepreload], link[rel=preload], style, noscript"))
    el.remove();
  for (const img of doc.querySelectorAll("img")) {
    const src = img.getAttribute("src");
    if (src && !src.startsWith("data:")) img.setAttribute("src", await toData(new URL(src, location.href).href));
    img.removeAttribute("srcset");
    img.removeAttribute("loading");
  }
  for (const v of doc.querySelectorAll("video, audio")) {
    const poster = v.getAttribute("poster");
    if (poster && !poster.startsWith("data:")) v.setAttribute("poster", await toData(new URL(poster, location.href).href));
    v.removeAttribute("src");
    v.removeAttribute("autoplay");
  }
  for (const el of doc.querySelectorAll("[style*='url(']"))
    el.setAttribute("style", await inlineUrls(el.getAttribute("style")!, location.href));
  for (const a of doc.querySelectorAll("a[href]")) a.setAttribute("href", "#");
  doc.removeAttribute("data-theme");
  const head = doc.querySelector("head")!;
  const style = document.createElement("style");
  style.id = "app-css";
  style.textContent = css;
  head.append(style);
  head.insertAdjacentHTML("afterbegin", '<meta charset="utf-8">');
  head.insertAdjacentHTML(
    "beforeend",
    `<script>const settle=()=>{for(const el of document.querySelectorAll("[data-scroll-bottom]"))el.scrollTop=el.scrollHeight-el.clientHeight-+el.dataset.scrollBottom;};addEventListener("DOMContentLoaded",()=>{document.querySelector("[data-focus]")?.focus({preventScroll:true});settle();document.fonts.ready.then(settle);addEventListener("load",settle);addEventListener("resize",settle);});document.addEventListener("click",e=>{if(e.target.closest("a,button,summary"))e.preventDefault();},true);</script>`,
  );
  return `<!doctype html>\n${doc.outerHTML}`;
}

function afternoon(): string {
  const zones = [
    "Pacific/Honolulu",
    "America/Los_Angeles",
    "America/Chicago",
    "America/New_York",
    "America/Sao_Paulo",
    "Atlantic/Azores",
    "Europe/London",
    "Europe/Berlin",
    "Europe/Athens",
    "Asia/Dubai",
    "Asia/Kolkata",
    "Asia/Bangkok",
    "Asia/Shanghai",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Pacific/Auckland",
  ];
  const hour = (tz: string) =>
    Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return zones.reduce((a, b) => (Math.abs(hour(b) - 15) < Math.abs(hour(a) - 15) ? b : a));
}

async function render(b: Browser, html: string, w: number, h: number): Promise<Uint8Array<ArrayBuffer>> {
  const page = await b.newPage({ viewport: { width: w, height: h } });
  try {
    await page.setContent(html);
    return new Uint8Array(await page.screenshot());
  } finally {
    await page.close();
  }
}

async function makeMedia(b: Browser): Promise<Record<Kind, [string, string, Uint8Array<ArrayBuffer>]>> {
  const dir = join(tmpdir(), `demo-media-${process.pid}`);
  await mkdir(dir, { recursive: true });
  const ff = (out: string, ...a: string[]) => execFileSync(FFMPEG, ["-y", "-loglevel", "error", ...a, join(dir, out)]);
  ff("walkthrough.mp4", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=4", "-pix_fmt", "yuv420p", "-c:v", "libx264");
  ff("notes.ogg", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:a", "libopus");
  return {
    photo: [
      "dusk.png",
      "image/png",
      await render(b, sceneHtml(["#2b1055", "#d4418e", "#ffb36b"], ["#5b2a6e", "#3a1a52", "#1f0f33"]), 1200, 800),
    ],
    photo2: [
      "meadow.png",
      "image/png",
      await render(b, sceneHtml(["#a8e6ff", "#d9f5ff", "#fff7d6"], ["#9ccc65", "#689f38", "#33691e"]), 1200, 800),
    ],
    photo3: [
      "lagoon.png",
      "image/png",
      await render(b, sceneHtml(["#0f3057", "#00587a", "#7fd1c7"], ["#00587a", "#08435e", "#04293a"]), 1200, 800),
    ],
    tall: [
      "sidebar.png",
      "image/png",
      await render(b, sceneHtml(["#1b2a49", "#465881", "#c9d1e5"], ["#3a4a6b", "#26334f", "#121a2c"]), 600, 1200),
    ],
    video: ["walkthrough.mp4", "video/mp4", new Uint8Array(await readFile(join(dir, "walkthrough.mp4")))],
    audio: ["notes.ogg", "audio/ogg", new Uint8Array(await readFile(join(dir, "notes.ogg")))],
    pdf: ["redesign-spec.pdf", "application/pdf", new TextEncoder().encode(minimalPdf())],
    zip: ["icons-export.zip", "application/zip", new Uint8Array([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)])],
  };
}

function minimalPdf(): string {
  return "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
}

function avatarHtml([a, b, angle]: [string, string, number]): string {
  return `<body style="margin:0;width:256px;height:256px;background:linear-gradient(${angle}deg,${a},${b});overflow:hidden">
<div style="position:absolute;left:78px;top:46px;width:100px;height:100px;border-radius:50%;background:rgb(255 255 255/.85)"></div>
<div style="position:absolute;left:28px;top:160px;width:200px;height:180px;border-radius:50%;background:rgb(255 255 255/.85)"></div></body>`;
}

function faviconHtml(): string {
  return `<body style="margin:0;width:32px;height:32px;background:#4c6ef5;border-radius:6px;display:grid;place-items:center;font:700 20px sans-serif;color:#fff">E</body>`;
}

function sceneHtml(sky: string[], hills: string[]): string {
  const stops = sky.map((c, k) => `<stop offset="${k / (sky.length - 1)}" stop-color="${c}"/>`).join("");
  return `<body style="margin:0;overflow:hidden"><svg viewBox="0 0 1200 800" preserveAspectRatio="none" style="width:100vw;height:100vh;display:block" xmlns="http://www.w3.org/2000/svg">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient></defs>
<rect width="1200" height="800" fill="url(#sky)"/>
<circle cx="760" cy="420" r="150" fill="#fff6d5" opacity=".85"/>
<path d="M0 560 L180 400 L320 500 L470 330 L640 520 L780 420 L940 540 L1080 380 L1200 470 V800 H0Z" fill="${hills[0]}"/>
<path d="M0 640 L150 540 L300 610 L460 500 L620 630 L800 540 L980 650 L1200 560 V800 H0Z" fill="${hills[1]}"/>
<path d="M0 720 L200 650 L420 710 L640 640 L860 720 L1060 660 L1200 700 V800 H0Z" fill="${hills[2]}"/>
</svg></body>`;
}
