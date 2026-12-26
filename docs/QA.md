# QA log

The QA passes, security audits and bug reports, oldest first. Bug numbers (BUG-nn) never change: tests and code cite
them. Since QA pass 35 (docs/REFACTOR.md item 55) every bug table has a **Fix in** column, so a fix made on one
client says what the other got: `web`, `app`, `server`, comma-separated, and `web n/a (why)` or `app n/a (why)`
for the client that needed nothing (`n/a (why)` for neither); `—` while not fixed. A row that names the web or the
app names the other too. `tests/unit/qa.test.ts` checks every table from the first one with the column on.

Passes move to `history/` a month on, by month: [`history/QA-2026-10.md`](history/QA-2026-10.md) has those up to pass 11
(BUG-24 … BUG-96). A bug cited in the code or tests is in one of them; `grep -rn "BUG-nn " docs/` finds it.

# QA pass 12 — the room cache without waiting, service messages and the Telegram bridge

Exploratory testing of what changed on 2026-10-15 (the room cache shown without waiting for the network, §7.5, §18.5;
service messages, §5.3) and of the Telegram bridge (§26) in a browser, then a sweep. A production build on a fresh
PocketBase server with the bridge on against the stub Bot API (updates delivered to the webhook as Telegram does), in
Chromium (desktop 1100×720 and a 390×844 phone): every API request held or slowed, private rooms losing a member,
archived rooms, Telegram albums, edits, replies, oversize files and HTML in names, and a randomized run of two users
(one on a phone) sending, editing, deleting, reacting, switching rooms and reloading with 0–250 ms on every request,
then each client's view compared with the server. Numbering continues from BUG-96. Each fix lands with a test that fails
without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-100 | Medium | Room cache | A message sent (or edited) while a kept window showed vanished from your screen when the first page came | Fixed |
| BUG-98 | Medium (privacy) | Room cache | A room you lost access to showed its kept messages again on every load, until the server said no | Fixed |
| BUG-99 | Low | Room cache | Opening a room right after its badge went up put the "New" line on a message already read, then jumped | Fixed |
| BUG-97 | Low | Room cache | A room left (reload, tab closed) within a second of its last change wasn't kept, or was kept without that change | Fixed |

## BUG-100 — A message sent while the kept window showed vanished (Medium)

**Steps:** open a room that shows from the cache on a slow network, and send a message before its first page is in.
**Expected:** the message stays. **Actual:** it went from the list when the page came, though the server had it (a
reload showed it); an edit made meanwhile went back to the old text. Found by the randomized run (Ada's own edited
message missing from her view). **Cause:** the first page replaces the window and was asked for before the send; only
pending sends were carried over. The realtime echo puts a message back when it comes, but not when it was created
before the room's subscription was set up, and the catch-up fetch for that runs only when the subscription is set up
after the page. **Fix:** the newer copies of messages in the page's range (and after it, at the live edge) are kept over
the page's.

## BUG-98 — A room you lost access to kept showing from the cache (Medium, privacy)

**Steps:** Bob reads a private room; Ada takes him out of it; Bob reloads the room (or opens it from history).
**Expected:** "You can't see this room any more", and its messages not shown again. **Actual:** its kept messages and
name showed until the server answered, on every load. Came with showing the cache before the room list is in (the room
record is kept with it). **Fix:** a room that turns out not to be there, or that leaves the loaded room list, is saved
empty. What was kept shows at most once, for a moment, after access is lost while the app is closed.

## BUG-97, BUG-99 (Low)

- **BUG-97:** the window is saved a second after it last changed, so reloading, closing the tab or following a link
  sooner lost it (a room seen for the first time wasn't kept at all). It is now also saved on `pagehide`.
- **BUG-99:** with the counts in, the first unread message is worked out from the kept window, which was wrong when it
  hadn't been prefetched with that count (opened within the second before prefetching runs, or prefetching refused):
  the "New" line showed over a message already read until the server's answer moved it. Prefetching now saves the count
  it fetched for, and the kept window opens at the line only when that count is still the room's.

## Checked and fine

- **Service messages:** a centred line with no buttons, not selectable; reply, reaction, forward, delete, edit and a
  made-up one refused by the API; shown live to a private room's members only, and counted unread only for them.
- **Telegram bridge in the app:** an album of 4 photos as one message with its caption, a 47.7 MB file as a line of
  text, an edit and a reply from Telegram, a stand-in joining a private room; out to Telegram: names and text with
  `<b>` and `&amp;` escaped, a reply, an edit, a delete and a forward.
- **Layout:** a 1500-character word, a 520-character link, bidi overrides, 200 emoji and 40 lines on desktop and
  phone: nothing wider than the screen, long names cut short. Drafts survive a reload.
- **Randomized run** (120 steps each): before the fix, seed 3 found BUG-100 (seeds 2 and 4 were clean); after it, seeds 3 and 12 were consistent with the server in every room for both users.
- Typecheck, lint, unit, integration and Chromium e2e suites, before and after the fixes.

Not fixed: just after a reload, a kept room's record stands in until the room list is in, so a room archived meanwhile
shows its composer for that moment, and a message sent then fails with **Retry**. The sidebar lists only the kept room
until the room list is in.

---

# QA pass 13 — the room cache after the room-switching speedups

Exploratory testing of the room cache (§7.5) after 2026-10-15's changes (rooms not yet kept prefetched once the room
list is in, the cache held in memory too, the first page winning ties over kept copies), 2026-10-16. A production
build on a fresh PocketBase server, in Chromium (desktop 1100×720 and a 390×844 phone): two and three users, several
tabs of one browser, logouts and user switches, private rooms losing members, archived rooms, DMs, attachments,
every message request held or slowed (0–400 ms jitter), offline, back/forward cache, the rate limiter on with 80
rooms unread and 110 rooms in all, and a randomized run (Ada by API sending, editing, deleting and reacting in five
rooms; Bob in the browser switching, reloading, going back and sending, 0–250 ms per request), Bob's room compared
with the server after every step. Each scenario records every message text ever drawn, so a flash of the wrong text
counts. Numbering continues from BUG-100. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-101 | Medium (privacy) | Room cache | A private room you lost access to while the app was open, but weren't in, kept its messages: the next load straight into it showed them until the server said no | Fixed |
| BUG-102 | Medium | Unread | Reloading into a room whose kept window held its unread messages (prefetched) marked all of them read, though only the newest were on screen | Fixed |
| BUG-103 | Low | Room cache | After a reload, an author's new avatar or name never showed in a kept room: the kept copies beat the page's (and were kept again) | Fixed |
| BUG-104 | Low | Room cache | Leaving the page (a reload, a link, closing the tab) within a second of a room's last change often didn't keep it: the BUG-97 save on `pagehide` didn't reach IndexedDB | Fixed |

## BUG-101 — A room you lost access to stayed in the cache (Medium, privacy)

**Steps:** Bob is in a private room's member list and has it kept (opened earlier, or prefetched); he is in another
room when Ada takes him out; later he reloads straight into the room (a bookmark, a restored tab). **Expected:**
"You can't see this room any more", and nothing of it. **Actual:** its messages showed until the server answered.
BUG-98 saved a room empty only when it was the open one; with prefetching of rooms not yet kept, most kept rooms are
never opened. **Fix:** any room that leaves the loaded room list while the app is open is saved empty
(`forgetGone`, cache.ts), for guests too.

## BUG-102 — A reload into a prefetched room read what was never on screen (Medium)

**Steps:** Bob is in the lobby; Ada writes 80 messages in a room, which is prefetched for him; Bob reloads straight
into that room. **Expected:** it opens at the first of the 80 under the "New" line, and they stay unread until he
reaches the bottom (§18.5, as BUG-93). **Actual:** the line was right, but all 80 were read: before the counts are
in, the kept window shows at the bottom, and what shows at the bottom counts as read. **Fix:** while a kept window
shows at the bottom before the server has said where the unread messages start (`unsure`), nothing counts as read;
with nothing unread, it is read as soon as the server says so.

## BUG-103 and BUG-104 (Low)

- **BUG-103:** the first page's copy of a message replaced a kept one only when it was newer (`updated`), so a kept
  room never picked up an author's new avatar or name, and kept the old one again. Found by avatar.spec.ts under
  load. Of the same age, the page's copy now wins; copies changed meanwhile (BUG-100) still stay.
- **BUG-104:** the window saved on `pagehide` (BUG-97, which had only a unit test) was put in a transaction made
  after a promise, and left to commit when the page next ran; when it was going, that often never came. Seen 3 times
  in exploratory runs and then not for ~70 tries alone, but a new e2e test failed 10 of 20 times at 4 workers (with
  IndexedDB calls logged: the put was made, and neither completed nor aborted). The transaction is now made at once
  once the database is open, and committed explicitly: 0 of 12 and 2 of 24 lost in the same setup. A write made as
  the page goes can still be lost under load; the room is then kept as it was a second earlier, or not at all.
  **2026-10-28:** still about 1 in 10 at 4 workers (the put made, the database open, the transaction never completed
  as the page went). What is kept after `pagehide` is now also written to `localStorage`, which is synchronous, and
  the next page moves it to IndexedDB (taken once; dropped on `pageshow` and by `clear()`): 60 of 60.

## Checked and fine

- **Sessions:** logging out and another user logging in in the same tab, a user switch or a logout in another tab, a
  guest logging in: nothing of the previous user drawn, ever, and nothing of theirs kept.
- **Cached rooms:** rapid switching through 8 rooms 40 times with jitter (never another room's message); sending,
  replying, editing, deleting, deleting several, reacting, jumping to the beginning, scrolling into history and
  following a quote while the kept window shows; a message deleted while away (prefetched or warm-up kept) never
  shows its text; a deleted message can't be forwarded from a stale window; the "New" line opened before and after
  prefetching; DMs; images of a kept window after a reload; an archived room opened from the cache has no composer;
  two tabs of one user; back/forward cache; rate limiter on with prefetching (no 429, every room opened loads).
- **Randomized run** (seeds 1, 3, 5 on desktop, 2 and 6 on a phone; 40–60 steps each): Bob's room matched the server
  after every step, no page errors.
- Typecheck, lint, unit, integration and Chromium e2e suites, before and after the fixes.

Not changed, by design: a room whose first
load fails (offline) shows the error and **Retry**, not its kept window. A message edited (or reacted to) while you
were away still shows as kept until the first page is in.

# QA pass 14 — thumbnails kept by the service worker, then the rest of the app

Exploratory testing after attachment thumbnails began to be kept by the service worker (§27.2), 2026-10-17. A
production build on a fresh PocketBase server, in Chromium (desktop 1100×720 and a 390×844 phone, light and dark),
**with the service worker on**, as users have it (the e2e suite blocks it outside `pwa.spec.ts`). Server requests
were counted from PocketBase's request log. Covered: room switches, reloads and token rotation (2 min+), logout and
the next user in the same tab, a logout while thumbnails load, offline, the viewer, forwards and their deleted
originals; API edge cases (blank, invisible, over-long and control-character text, duplicate ids, someone else's
edit, parallel reactions, odd file names, 11 files, empty files, room and display names, bulk delete and forward
limits); UI edge cases (a reply whose message is deleted before sending, over-long text, 11 files, a room archived
or access lost while typing); a screenshot sweep of every page; randomized runs (seeds 11, 21 and 23 on desktop, 12
on a phone, with images); and the whole e2e suite run again with the service worker allowed. Numbering continues
from BUG-104. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-106 | Low | Unread | Under load, a room's badge (and the tab's total) could show one unread message more than there was, until the room was opened | Fixed |
| BUG-107 | Low | Room list | A room you had just created, or a DM just opened, vanished from the list for a moment when a room list reload (a page load, a reconnect) answered before its live event came; a room just hidden showed again | Fixed |
| BUG-108 | Medium (performance) | Prefetching | While a public room is busy, every online user who has it unread refetches its latest page about once a second: 20 idle tabs made each fetch take ~2 s | Fixed (2026-10-29) |
| BUG-105 | Low | Messages | Control characters (NUL, bell, terminal escape codes from pasted output) were kept in message text: shown as nothing or boxes, and refused by Telegram | Fixed |

## BUG-106 — One unread message too many (Low)

**Steps:** Bob is in one room; Ada sends 25 messages to another while Bob's counts are being fetched (a page load, a
reconnect, coming back to the tab). **Expected:** "25 unread". **Actual:** "26 unread", 1 in 10 runs of
`unread.spec.ts` at 6 workers. The counts' answer (taken at `at`) and the live events race: a message counted by
the answer could be added again, either because its event came after the answer (SSE behind the HTTP response) or
because it was created just after `at` but committed before the count ran (and `created > at` was the client's test
for "not counted"). Comparing times can't settle it: a message is committed some time after its `created`.
**Fix:** `GET /api/chat/unread` also returns `ids`, the messages of the last 30 s it accounts for, from the same SQL
statement (one snapshot) as the counts; the client adds a live message only when it isn't among them. 0 of 60 at 6
workers after.

## BUG-107 — A room just created or DM just opened vanished for a moment (Low)

**Steps:** open a DM (or create a room, or hide one) while the room list is reloading: right after a page load, or
after a reconnect. **Expected:** it stays listed. **Actual:** when the reload's answer (taken before) came back
before the room's live event, the room left the list until that event came; a room just hidden showed again. Found
by `people.test.ts`, which failed now and then in full unit runs: the DM it had just opened wasn't in the store. The
reload replayed the live events received meanwhile on its answer (BUG-69), but what the tab itself put in the store
(`actions.ts`) isn't an event. **Fix:** while a reload is out, `sync.ts` notes every room, and every hidden row,
that changes in the store, whatever changed it; the answer takes those from the store as it is then, or leaves them
out if gone from it (the list of events is gone). Comparing only the store before and after wasn't enough: a room
added and then taken away meanwhile (§23.4) came back with the answer, which `access.test.ts` caught.

## BUG-108 — Busy rooms are prefetched by everyone, every second (Medium, performance; fixed 2026-10-29)

**Steps:** ~20 users online with a public room unread but not open; someone writes in it every second or so.
**Actual:** each of their tabs fetches the room's latest page (50 messages, authors expanded) once per message
burst (`DELAY_MS`, 1 s): ~20 page requests per second for one room, each taking ~2 s instead of ~10 ms (seen in an
e2e trace, where tabs leaked by earlier tests did exactly this). It grows with users × busy rooms, and every user who
can see a public room is a candidate. **Not changed yet:** the fix trades the room cache's freshness for load, so it
needs a decision. Options: refetch a room at most every 30–60 s while it stays unread (the first unread message is
still fetched at once); or only at its first unread message, and again when the pointer rests on it in the list.
**Fix (2026-10-29, the owner chose the first):** a room fetched less than `REFETCH_MS` (30 s) ago waits until then,
and is fetched then if still unread; the count going up from none, and a deleted message (BUG-95), still fetch it at
once. A room opened before its kept page caught up opens from the network (its kept count no longer holds, §18.5).
Tests: `prefetch.test.ts` "QA BUG-108" (the first fails without the fix). `app.js` budget 47.35 → 47.40 KB.

## BUG-105 — Control characters in messages (Low)

**Steps:** paste text holding control characters (terminal output with colour codes, a stray NUL) and send it.
**Actual:** kept as is: shown as nothing or as boxes, and Telegram refuses such text, so the bridge couldn't pass
the message on. Names were already cleaned (BUG-38). **Fix:** message text keeps tabs and line breaks (CR LF, a lone
CR and U+2028/2029 become `\n`) and loses every other control character, on create and edit.

## Checked and fine

- **Thumbnails (§27.2):** each fetched once; then none from the server on switching back, reloading, or after the
  file token changed (130 s); the next user in the same tab fetches their own, and never gets the previous user's
  (kept per user, and the cache is deleted on logout, also during loading); a forward's images for someone outside
  the original's room, from the cache after a reload, and gone once the original is deleted; the viewer.
- **API edges:** blank, invisible-only and over-long text refused (2000 code points, emoji included); a message id
  can't be reused; someone else's edit is a 404; an edit to the same text isn't an edit; parallel reactions all
  land; only offered emoji react; `../` and bidi overrides leave file names; 10 files at most; names unique across
  case, width (NFKC) and invisible characters; a bulk delete of someone else's message changes nothing.
- **UI edges:** a reply whose message is deleted before sending is sent as a plain message; over-long text shows
  "N over" and can't be sent; the 11th file is refused with a reason; a room archived while typing hides the
  composer and keeps the text for when it's back; losing a private room while typing shows "You can't see this room
  any more" and nothing of it.
- **Randomized runs** (desktop seeds 11, 21, 23; phone seed 12; 60 steps, Ada sending images 30% of the time): the
  room matched the server after every step, every image on screen loaded, no page errors.
- **The e2e suite with the service worker allowed:** all pass but BUG-106 and two specs that `route()` requests the
  worker makes itself (a thumbnail held, the viewer's stylesheet held), which is why the suite blocks it.
- Typecheck, lint, unit (645, twice) and integration (336) suites pass; the Chromium e2e suite passes in full at 1, 2
  (twice) and 4 workers (55/55), in ~2.7 min at 2 workers instead of ~4.4 (see the e2e change below). Before that
  change, 1–2 specs timed out in most full runs at 2 workers, a different one each time.

Not changed, by design: offline, a reload shows the shell and "Couldn't load this room" with Retry (§7.5), not the
kept window. A thumbnail kept by the worker outlives the message's deletion on that device, until the logout or
until 1000 newer ones push it out; nothing asks for it (a deleted message is never drawn).

Test changes:
- `replies.spec.ts` is marked slow. It takes ~9 s alone (two axe scans) and went over 30 s with the rest of the
  suite running, in several local full runs since 2026-10-12.
- The contexts `openRoom()` makes are closed after each test, by an automatic fixture of the `test` that
  `tests/e2e/fixtures.ts` now exports (specs import `test` from there). They lived as long as the worker's browser: by
  the end of a run each worker had ~20 earlier users online, all fetching a busy room's page on each of its messages
  (BUG-108), so later specs timed out. It is the likely cause of the "load flakes" in local full runs since 2026-10-12.
- `prefetch.test.ts` only hears its own rooms' message events. A message deleted by another test file in a public
  room meanwhile fetched that room too, one `page` call more than the tests count (3 of 6 full unit runs).

# QA pass 15 — search, link previews, who can post, then the rest of the app

Exploratory testing after message search (§29), link previews (§28), who can post (§23.6) and the viewer's "Show in
chat", 2026-10-18. A production build on a fresh PocketBase server with link previews **on** (a stub web site let
through `LINK_PREVIEWS_ALLOW_HOSTS`), in Chromium (desktop 1100×720 and a 390×844 phone, with and without the service
worker). Covered: the REST API around the new fields (filters through a forward's original, search escaping and case
folding against the server's, writers' rules, preview SSRF guards and odd pages); the search bar (paging, picking a
result 150 back, guests, archived rooms, room switches, keyboard); previews live, after an edit, on a forward and when
its original changes; a reader made a writer and back while typing, editing and sending; the viewer's "Show in chat"
from images paged in; the preview worker under sites that never answer (5 minutes of cron); and randomized runs
(seeds 31, 32 on desktop, 33 on a phone with the service worker; 50 steps each, now also changing who can post,
sending links and searching). Numbering continues from BUG-108. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-109 | Medium | Messages | At the bottom of a room, the newest message slid under the composer when it grew: a reaction, an edit, and now every link's preview lines | Fixed |
| BUG-111 | Medium (performance) | Link previews | A pass over sites that never answer outlived the worker's lock, so a second worker fetched the same links alongside; and one message's dead links held up everyone's previews for minutes | Fixed |
| BUG-110 | Low | Link previews | A page's title kept control and bidi characters: terminal codes showed as boxes, and "‮" turned the rest of the title around | Fixed |
| BUG-112 | Low | Search | `\` wasn't escaped: `\%` found messages starting with `\`, `\_` found "a_b", `\\` any backslash | Fixed |
| BUG-113 | Low | Search | "istanbul" didn't find "İstanbul" (lowercased, "İ" is "i" and a combining dot) | Fixed |
| BUG-114 | Low | Search | Two "×" side by side in the search field: the browser's own clear button (`type=search`) and Close | Fixed |
| BUG-115 | Low | Search | Search's styles for its results leaked to the people search sharing the class names: the forward dialog's list was cut at 45% of the screen, and the new-DM search got a scroll box of its own | Fixed |

## BUG-109 — The newest message slid under the composer (Medium)

**Steps:** at the bottom of a room, someone reacts to the last message, edits it longer, or sends a link (its preview
lines come a second later). **Expected:** the list stays at the bottom. **Actual:** the message grew below the screen:
31 px for a reaction, 116 for an edit, 21 per preview line, hidden under the composer until you scrolled. Every message
with a link does this since §28. The controller asked for an anchored render for every change in place, which keeps
what is on screen in place, right for someone scrolled up but not at the live end. The view's `ResizeObserver` only
watches the list's own size (the tray opening, BUG-31), not its content. **Fix:** a change in place (realtime update or
delete, the refresh after a reconnect, your own edit, delete or reaction) scrolls to the bottom when the list is near
it and there is no newer page; scrolled up, it stays anchored. New messages keep their own rules (not followed while
the tab is away).

## BUG-111 — Sites that never answer stalled the preview worker (Medium, performance)

**Steps:** send a dozen messages, each linking to five pages of a site that never answers (or any slow one), then one
ordinary link. **Actual:** each link waits out the 4 s timeout, so the worker spent ~20 s a message; the ordinary link
had no preview after 4½ minutes. The lock is renewed only between passes (10 messages) and taken as stale after 120 s,
so from the third minute a second worker ran the same queue alongside (15 duplicate fetches in a minute), and a third
could follow. Anyone can do this with links to sites they control. **Fix:** the lock is renewed after every message; a
host that doesn't answer isn't asked again for that message (one timeout, not five); and a message's links get 12 s at
most. The queue then moves at least every ~20 s whatever is linked.

## BUG-110 — Control and bidi characters in preview titles (Low)

**Steps:** link a page whose `<title>` holds a bell, terminal colour codes, or a right-to-left override (as `&#7;`,
`&#27;`, `&#x202E;`). **Actual:** kept as is: boxes in the line, and "‮desrever" shown as "reversed", so a page could
make its title read as something else. Message text has been cleaned since BUG-105, names since BUG-38; titles are
anyone's text too. **Fix:** titles go through `tidy`, as names do.

## BUG-112 — The search's escape character wasn't escaped (Low)

**Steps:** search `\%` in a room with "a\%b". **Actual:** "No messages found." (it found messages starting with `\`);
`\_` also found "a_b", and `\\` every message with one backslash. PocketBase's `~` treats `\` as the escape character
of `LIKE`, and only `%` was escaped. **Fix:** `\` is escaped too.

## BUG-113 — "istanbul" didn't find "İstanbul" (Low)

Lowercased, "İ" (U+0130) is "i" followed by a combining dot above, so the stored key was "i̇stanbul", which "istanbul"
as typed (on any keyboard) never matched; only "İstanbul" typed with a capital İ found it. **Fix:** the search key drops
that dot, on the client and the server (`searchKey`); migration `1760000025_search_dotted_i.js` re-keys messages already
stored. Names keep `nameKey` as it is.

## BUG-114 and BUG-115 (Low)

- **BUG-114:** the field was `type=search`, so Chromium and Safari drew their own clear "×" right next to Close, one
  clearing the field, the other closing the bar. It is a text field with `role=searchbox` now: the same to a screen
  reader, and the phone keyboard keeps its Search key (`enterkeyhint`).
- **BUG-115:** the search bar's `.search-results` and `.search-status` styles (§29) use the class names of the people
  search (room-list.css) and came later in the stylesheet, so they applied there too: the forward dialog's list was cut
  at 45vh (324 px on a 720 px screen) and the new-DM search had a scroll box of its own. They apply only inside
  `.room-search` now.

## Checked and fine

- **Filters and forwards:** a list filter through a forward's original (`forward_of.reply_to.text`,
  `forward_of.room.members`, `forward_of.reactions`, `forward_of.room.name`) matches nothing for someone outside the
  original's room: PocketBase applies the related collection's list rule inside the filter. Expanding `forward_of.reply_to`
  shows nothing either.
- **Search:** `%` and `_` literal; client and server fold the same way on Greek final sigma, ß, ligatures, full-width
  and half-width forms, Roman numerals and titlecase digraphs (each sample finds itself); the worst NFKC growth is ×18
  (U+FDFA), so `text_key` (40,000) holds any 2,000-character message; 6 words and a 3,000-character word; guests in Open
  Air rooms; archived rooms; a room switch closes the bar; "Show older results" moves focus to the first of them.
- **Who can post:** a reader can't post, reply, edit, delete (also in bulk) or forward in, but reacts; only the creator
  sets writers, never on create, and never in a DM; a non-member writer of a room made private is dropped; the composer
  goes and comes back live with what was typed; an open edit box closes; a send held while posting changed fails with
  Retry; the room isn't offered as a forward target.
- **Previews:** live for everyone; an edit clears them at once and the new ones come; a forward shows its original's and
  follows its edits; each link once, 5 at most; untitled pages and PDFs get no line; `javascript:` icons and icons
  served as HTML are left out (the site's /favicon.ico instead); local, private and link-local addresses are refused;
  an edit box stays open (with what was typed) while previews or reactions arrive.
- **Show in chat:** from an image paged in three back, goes to its message and focuses its tile.
- **Randomized runs** (seeds 31, 32 desktop, 33 phone with the service worker): the room matched the server after every
  step, the composer matched who may post, no page errors.
- Typecheck, lint, unit, integration and Chromium e2e suites, before and after the fixes.

Not changed, by design or for a decision:
- A link that redirects to a private address is still followed (§28.1 says so: the JSVM can't resolve names or stop
  redirects); with a redirect to the chat server itself, the title "Chat" came back.
- Previews' icons are kept in each message as `data:` URLs (up to 16 KB each, 5 a message), so a page of 50 messages
  full of links can be ~1–2 MB of JSON, and as much in the room cache. Serving icons as files would need a decision.
- Search doesn't ignore accents ("cafe" doesn't find "café"); §29 never said it would.
- A send refused because you may no longer post says "Not sent." with Retry, like any refusal; the reader's banner
  above says why.
- BUG-108 (busy rooms prefetched by everyone) is still open.

# QA pass 16 — the media grid, message permalinks, then the rest of the app

Exploratory testing after the media grid (§30) and timestamp permalinks, 2026-10-21. A production build on a fresh
PocketBase server, in Chromium (desktop 1100×720 and a 390×844 phone, light and dark, with and without the service
worker). Covered: the grid with forwards, deleted messages, PDFs, 230 messages over five months (paging, month headings,
order within a message), the viewer over it (stepping, Escape, Back, "Show in chat" 180 messages back), guests in Open
Air rooms, failing pages (offline, 500), losing access or logging out elsewhere while it is open, double clicks and
double Backs; permalinks clicked, pasted (other rooms' ids, deleted, junk, 300 characters), opened by guests and
non-members, while selecting, with Ctrl, with a draft typed, on unread rooms; and randomized runs (seeds 41 desktop, 42
phone, 43 with the service worker; 50 steps each, now also clicking times and opening the grid). Numbering continues
from BUG-115. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-117 | Medium | Sessions | A reload or a click to another page while the session was being renewed (on every page load) could log you out: about 1 page load in 6 in quick succession | Fixed |
| BUG-116 | Medium (performance) | Media grid | A page of the grid that failed was asked for again at once, ~60 times a second, until it loaded or the grid closed | Fixed |
| BUG-118 | Low | Media grid | After a reload with the grid open, or Forward after Back closed it, Back seemed to do nothing once | Fixed |

## BUG-117 — A page change while the session was renewed logged you out (Medium)

**Steps:** logged in, load a page and go to another one (a reload, a link, a typed URL) within a moment. **Actual:**
in 2 of 12 tries the next page came up as a guest: a private room said "This room doesn't exist.", and the session was
gone for good (`pocketbase_auth` held `{}`). The app renews the session on every start (`renew()`, QA BUG-45). When the
page went away while the answer was arriving, its body never came, and `pb.ts` took a body it couldn't read as `{}`,
so the renewal "succeeded" with no token and saved that: `JSON.stringify({ token: undefined, record: undefined })` is
`{}`. A connection dropping mid-answer did the same, and any other request then "succeeded" with nothing in it.
**Fix:** a success (2xx but 204) whose body can't be read fails with status 0, like any network trouble; a 204, or an
error with no explanation, still reads as `{}`. 0 of 24 tries since.

## BUG-116 — A failed page of the grid was asked for again and again (Medium, performance)

**Steps:** open Media while offline, or while the server answers 500 (or 429, when rate limited). **Actual:** 173
requests in 3 s, the status line flickering between "Loading…" and "Couldn't load media. Retry". After each page the
grid observes its end again (a page with few media leaves it in view), and an `IntersectionObserver` reports what it
starts observing at once, so a failure asked again straight away. The unit test's fake observer doesn't report on
`observe()`, so it never saw it. **Fix:** a failure stops observing until Retry.

## BUG-118 — A media grid entry with no grid on it (Low)

Like the viewer (§17.7), the grid adds a history entry with the same URL, so Back closes it. After a reload while it
was open, or Forward after Back closed it, that entry was still there with no grid: one Back did nothing visible. The
router has passed over such viewer entries since §17.7, not the grid's. **Fix:** the router passes over a grid entry
when no grid is open. The grid closing from itself keeps its (closed) dialog in the page until its own Back has landed,
or the router went Back a second time after "Show in chat" and left the room: caught by `media.spec.ts`.

## Checked and fine

- **Media grid:** forwards show their original's images (as the forwarder's, like the viewer); deleted messages and
  PDFs give no tiles; 159 images from 230 messages over five months all come, once each, newest first, a message's
  files last to first, one heading per month across pages; the viewer from the oldest tile counts "1 / 159"; "Show in
  chat" 180 messages back loads and highlights the message and leaves no dialog or history entry; Escape from the
  viewer comes back to the grid with focus on the tile; a double click opens one grid; losing access or logging out in
  another tab closes the grid and the viewer over it; a guest in an Open Air room sees tiles, authors and the viewer;
  dark mode.
- **Permalinks:** clicking a time goes to `/r/:id/m/:msgId` with the message highlighted, the draft kept and new
  messages still live; Back returns to the room; an old message's link loads history around it and scrolling down
  reaches the newest; a deleted message's link opens at its "Message deleted" place; another room's message id, junk
  and 300-character ids show the latest messages and "That message isn't in this room."; a non-member of a private room gets "This room doesn't exist." and
  nothing of it; a guest's link to a members-only room asks to log in and comes back to the message after; while
  selecting, a click on a time selects; Ctrl+click opens a new tab; a sending message's time isn't a link until it is
  sent; a link to an old message leaves the room's unread count alone until you scroll to the end.
- **Randomized runs** (seeds 41, 42 phone, 43 service worker before the fixes; 44, 45 phone, 46 service worker after):
  the room matched the server after every step, no page errors.
- Typecheck, unit and integration suites before the fixes; `npm run check` and the Chromium e2e suite (62/62) after;
  the e2e suite with the service worker allowed (60/62: `attachments.spec.ts:96` and `:177` route() what the service
  worker fetches itself, as in pass 14).

Not changed, by design or for a decision:
- The grid's video tiles load their metadata (`preload=metadata`, first frame) as soon as they are drawn, not lazily
  like images: a page of 50 messages with ten videos each fetches 500 at once. The room's list does the same.
- After losing access to a room with the viewer open over the grid, one Back stays on the "You can't see this room any
  more." page: it is the room's own entry, same URL.
- BUG-108 (busy rooms prefetched by everyone) is still open.

# QA pass 17 — video posters, then the whole app

Exploratory testing after video posters in the room (§17.5, §30.1), 2026-10-21. A production build on a fresh PocketBase
server with ffmpeg, in Chromium (320, 390, 768 and 1100 px wide, light and dark, with and without the service worker),
plus probes of the API. Covered: posters for MP4, WebM, portrait and landscape videos, a "video" that is a playlist, a
private room's video forwarded to a public one, guests in Open Air rooms, the grid and the viewer over them; a layout
sweep of every page and dialog at four widths in both themes (horizontal overflow, screenshots); sign up, log in,
names, passwords and avatars; composing, editing, replying and drafts; dialogs and modes left open while someone else
changes what they show; going offline and back; one user in two tabs; and randomized runs. Numbering continues from
BUG-118. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-119 | Medium | Sending | A message shown as "Not sent." was gone, with what was written in it, after visiting another room and coming back | Fixed |
| BUG-120 | Medium (privacy) | Viewer | The viewer kept showing (and stepping to) the images of a message deleted while it was open | Fixed |
| BUG-121 | Low | Reactions | The reaction picker stayed open on a message deleted meanwhile, and a pick failed without a word | Fixed |
| BUG-122 | Low | Profile | An avatar that only looks like an image (a renamed file) was refused with PocketBase's message and the stored file name | Fixed |
| BUG-123 | Low | Room | A room that failed to load while offline didn't load by itself once back online if realtime had stayed connected | Fixed |

## BUG-119 — A message not sent was lost on leaving the room (Medium)

**Steps:** offline (or with the server unreachable), send a message: it shows "Not sent. Retry Discard". Back online,
open another room, then come back. **Actual:** the message was gone, and with it the text: the composer and its draft
were cleared when it was sent. Only a send that failed *after* the room had been left was kept for the room's next
view (QA BUG-76); one the view showed as failed went with the view. **Fix:** the view's failed sends are kept the same
way when it goes; the next view shows them with Retry (its attachments by name).

## BUG-120 — The viewer kept a deleted message's images (Medium, privacy)

**Steps:** open an image in the viewer; its author deletes the message. **Actual:** the image stayed, "2 / 2" and
all, and the arrows still stepped to it, while the room showed "Message deleted"; Download gave a 404. Losing access
closes the viewer (pass 16), a delete didn't. **Fix:** the room view passes every update of its messages on to the
viewer, which drops the images of a message that no longer has them (deleted, or a forward whose original was). The
one shown gives way to the next, else the one before; none left, the viewer closes and leaves its history entry.

## BUG-121, BUG-122, BUG-123 (Low)

- **BUG-121:** with the reaction picker open on a message that was then deleted, the picker stayed; picking sent a
  reaction the server refused (400), and the error had nowhere to show (a deleted message has no reactions). **Fix:**
  the picker closes when the message it reacts to is deleted or leaves the list; the composer's picker is left alone.
- **BUG-122:** a file named `photo.png` that isn't an image passes the type check (the browser goes by its name) and
  the server refused it with `"photo_ht448j1ab2.png" mime type must be one of: image/jpeg, …`. **Fix:** that refusal
  says "Choose a JPEG, PNG, WebP or GIF image.", like a wrong type picked.
- **BUG-123:** a room opened while offline says "Couldn't load this room." with Retry. It loaded again by itself only
  on a realtime reconnect; with the browser's offline mode (DevTools, Playwright), or a short outage the event stream
  survives, nothing reconnects, and it stayed so. **Fix:** the browser's `online` event also retries a failed load.

## Checked and fine

- **Video posters:** a video's poster 404s until the worker has made it, then is a JPEG for MP4, WebM and portrait
  videos; a "video" that is an M3U playlist gets none and its tile says "Couldn't load video" with Retry; the poster of
  a PNG, of a path with `../`, without a token in a members' room, or for someone outside a private room: 404; a
  forward's readers get the original's poster, and it is gone once the original is deleted; a guest in an Open Air room
  gets posters without a token; the grid shows no `<video>`; the viewer plays the video.
- **Layout:** no horizontal overflow on any page or dialog at 320, 390, 768 and 1100 px in either theme, with a 400
  character URL, a 500 character word, mixed Arabic and Hebrew text, twelve reactions, long names and file names.
- **Accounts:** a blank name is refused; names are trimmed; an email in another case is "already an account"; logging
  in with another case and spaces around it works; a name over 32 code points is refused before asking; bidi controls
  are stripped from names; a wrong, short or unchanged password is said next to its field; a password change logs other
  sessions out and keeps this one; a 3000×3000 PNG avatar is shrunk and saved; room names blank, over 48, duplicate in
  another case or HTML are handled.
- **Composing:** Up edits your last message; an unchanged or whitespace-only edit isn't marked edited; an edit box closes
  when its message is deleted elsewhere; a reply whose original is deleted before sending goes without its quote (§19);
  drafts survive Back and reload and go once sent; invisible-only text isn't sent; 2,000 characters (also emoji) send.
- **Dialogs and modes:** a selection drops a message deleted elsewhere; forwarding to a room archived meanwhile says
  "This room is archived and read-only."; archiving a room while typing keeps the text for when it is unarchived.
- **API:** `/api/chat/media` with negative, huge, non-numeric limits and junk cursors; reads in the future or garbage;
  forwarding into or out of rooms you can't see; bulk-deleting others' messages; reactions outside the picker's set.
- **Two tabs:** a send shows once in the other; reading in one clears the other's badge; logging out in one logs out
  the other; logging in as someone else there follows.
- **Randomized runs** (seeds 51 desktop, 52 phone, 53 with the service worker; 50 steps each): the room matched the
  server after every step, no page errors.

Not changed, by design or for a decision:
- An edit that failed ("Couldn't save your edit. Retry") is forgotten on leaving the room: the message still shows
  what it said, so nothing looks sent that wasn't.
- Messages deleted while the media grid is open keep their tiles until it is opened again (§30.1: not live); opening
  one says "Couldn't load image." with Retry.
- A name change shows in your other tabs at once, on your other devices on their next load.
- `app.js` went from 43.76 KB to 43.90 KB with these fixes; its budget was raised to 43.91 KB (§13).
- BUG-108 (busy rooms prefetched by everyone) is still open.

# QA pass 18 — media collections

Exploratory testing of media collections (§31), 2026-10-21, after they shipped. A production build on a fresh PocketBase
server with ffmpeg, in Chromium (375, 390 touch and 1100 px wide, light and dark), as owners, followers, people with no
collections and guests, plus probes of the API beyond `collections.test.ts`. Covered: making, renaming, making public
or private and deleting collections; saving from tiles, the viewer and another collection's page, and making one from
the save menu; removing items; following, "new" counts, seen; the picker, attaching, a failed send and Retry, badges
(public, yours private, someone else's private, gone, on a forward); 131 items paged; a video item; long names; two
tabs; keyboard and touch. Numbering continues from BUG-123. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-124 | Medium | Collections | The save menu, the picker and the new-collection dialog were unstyled (browser defaults: thick black border, checkboxes stretched across the row), and a page's tile buttons (Save, Remove) never showed, not even focused | Fixed |
| BUG-125 | Medium | Collections | Someone with no collections and following none waited 2 s for a collection's page every time | Fixed |
| BUG-126 | Medium | Collections | A collection's page didn't follow changes: an item added meanwhile didn't show, and the sidebar said "1 new" for the page you were looking at; renamed, made private or deleted, the page stayed as it was (a follower was offered Subscribe, which failed) | Fixed |
| BUG-127 | Low | Collections | Renaming showed the name as typed (spaces and all) rather than as saved; a refused one said "Failed to save record." and closed the form; any change in the store redrew the actions, closing an open rename form or delete confirmation and dropping focus | Fixed |
| BUG-128 | Low | Collections | Removing items left an empty month heading, an empty collection said nothing, focus fell to the page, and the delete confirmation said "its 1 items" or "its 0 items" | Fixed |
| BUG-129 | Low | Collections | Guests didn't see whose a public collection is (the owner was looked up by the users list rule, signed-in only) | Fixed |
| BUG-130 | Medium | Mobile | On a narrow screen a collection's page had no way back to the rooms but the browser's Back | Fixed |
| BUG-131 | Low | Viewer | The viewer over a collection called every item's author "Unknown" | Fixed |
| BUG-132 | Low | Composer | The picker opened for a message that already has 10 files took no picks and said nothing | Fixed |
| BUG-133 | Low | API | `POST /api/chat/subs` took `on: "false"` or `on: 0` for true and subscribed | Fixed |

## BUG-124 — The collection dialogs were unstyled, and a page's tile buttons hidden (Medium)

`web/styles/collections.css` ended its `.coll-cell:hover .att-save, …, .coll-cell:focus-within` selector list straight
into the dialog rule's comment and selector (an edit that lost the `.coll-remove { opacity: 1 }` rule in between). So
`dialog.coll-dialog` got no rule of its own: the dialogs had the browser's look, and app.css's `input { width: 100% }`
stretched their checkboxes. And since nothing set `opacity: 1` on a page's Save and Remove buttons, they stayed
invisible on hover and on keyboard focus (a stray `.coll-remove { opacity: 1 }` above was overridden). **Fix:** the
rules restored; checkboxes and the name field in the dialogs are sized for their row.

## BUG-125 — A 2 s wait on a collection's page (Medium)

The page waits for the store's collections (your `seen_at` decides what is new) when it opens just after a reload. It
took "none of yours, none followed" for "not loaded yet", so for someone without any it always waited the full 2 s.
**Fix:** `chunkContext().list()` is null until loaded, and the page waits only then.

## BUG-126 — A collection's page didn't follow changes (Medium)

The page drew the collection once. **Fix:** it follows the store (§31.3): an item added meanwhile comes in at the top
(`items(…, newer)`, a cursor after the newest shown; more than a page: drawn again), marked new and seen at once (in a
microtask: not while the store is telling its listeners), so the sidebar has no badge for it; a rename or a change of
Public shows; gone from the list, it is asked for again, and a 404 says it doesn't exist.

## BUG-127, BUG-128, BUG-129, BUG-130, BUG-131, BUG-132, BUG-133 (Low, BUG-130 Medium)

- **BUG-127:** the page now shows the name and Public as the server saved them, a refused change gives the server's
  reason ("You already have a collection with this name.") and keeps the form, and the actions are only drawn again
  when what they offer changes, with focus kept on the same one.
- **BUG-128:** a month heading goes with its last item, an empty collection says "Nothing here yet.", focus moves to the
  next item's Remove (or the actions), and the delete confirmation counts items properly ("Delete “Pets”?" for none).
- **BUG-129:** the page reads the owner's name with the collection (`expand=owner`, which the users view rule lets
  anyone read), not with a users list request.
- **BUG-130:** the page has "← Rooms" on narrow screens, as a room has.
- **BUG-131:** the viewer's caption is "Added <date>" for an item (a message with no author), not "Unknown · <date>".
- **BUG-132:** the picker says "The message has all the files it can take." when it can take none.
- **BUG-133:** `on` must be a boolean when given (400 otherwise).

## Checked and fine

- **API:** names blank, spaces, 60 and 61 characters, control and bidi characters, HTML, 60 emoji; the same name in
  another case on rename; `name_key`, `items`, `owner` from a body; saving to someone else's public (403) or private
  (404) collection, an item of someone else's private one, the same file twice whichever way (409); `/saved` with
  nothing or with someone else's private item (`{}`); removing as someone else or a guest; writing items through the
  records API; attaching the same item twice (one file), 10 files and an item, items as a string, into a room you
  can't post in, as a guest; an edit naming items or `file_sources`; seen with junk, zero, past and future dates; 60
  badge ids (50 answered); a deleted collection leaves its followers' lists; a private collection's items listed by a
  guest (none).
- **Browser:** the new-collection dialog's blank and duplicate names and Escape; saving, unticking and making one from
  the save menu (ticked at once); 131 items paged by scrolling, no duplicates, one month heading; the viewer's arrows
  and a video item's poster and playback; badges for a public, your own private, someone else's private and a deleted
  collection, and on a forward; a pending message's item thumbnails and Retry; switching collections and Back; long
  names in the sidebar, badge and heading; two tabs; Save and Remove shown on touch screens; dark theme.
- Typecheck, lint, unit (654) and integration (407) suites and the Chromium e2e suite (67/67) after the fixes. JS
  budgets: `app.js` 45.96 of 46.05 KB (unchanged), the collections chunk 5.71 of 6 KB.

Not changed, by design or for a decision:
- A collection that turned private stays followed (§31.1): its follower can't unsubscribe until it is public again.
- The picker doesn't mark the items already in the tray; picking one again adds nothing.
- An item removed in another tab keeps its tile on an open page until it is opened again; opening it fails to load.

---

# QA pass 19 — Jump to, Appearance, the tab title, then the whole app

Exploratory testing of the features added since pass 18: Jump to (§32), the Appearance switch (§7.8) and the room name
in the tab title (§22.4), 2026-10-23. A production build on a fresh PocketBase server, in Chromium (390 and 1000–1100 px
wide, the system light or dark under each Appearance choice), as members, DM partners and guests, plus four randomized
runs (desktop and phone, with and without the service worker; switching, reloads, Back, permalinks, the media grid,
sends and now Jump to, checked against the server after every step: no mismatch, no page error). Numbering continues
from BUG-133. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-134 | Medium | Jump to | With nothing typed, rooms came newest-created first, whatever you had been doing: only DMs carry a latest-message time. Ctrl+K Enter went to the newest room, not back to where you were | Fixed |
| BUG-135 | Medium | Layout | A page taller than the window (the profile since Appearance, a long collection) scrolled the whole layout: the sidebar slid away with it and left an empty strip | Fixed |
| BUG-136 | Low | Jump to | Left open in another tab, Jump to kept listing the last user's rooms after logging out (or into another account) | Fixed |
| BUG-137 | Low | Jump to | Holding Ctrl+K opened and closed the dialog on every key repeat | Fixed |
| BUG-138 | Low | Jump to | An emoji in what you typed never matched by letters in order ("🍕z" didn't find "🍕 pizza") | Fixed |
| BUG-139 | Low | Jump to | With more than 50 rooms, the room you are in (listed last) was the one cut off; the e2e test failed on a busy server | Fixed |

## BUG-134 — Jump to's "most recent first" wasn't (Medium)

**Steps:** in a few rooms with messages, open one, then another; press Ctrl+K.
**Expected:** the room you came from first (§32: Ctrl+K Enter goes back).
**Actual:** the rooms in the order they were created, newest first; Ctrl+K Enter opened a room you hadn't been in.
**Cause:** the order went by `last_message_at`, which only DMs have (a hook sets it, §16); a room fell back to its
`created`. The unit tests gave every room a `last_message_at`, so they passed.
**Fix:** `app.ts` notes when each room and collection was last open (the page entered and the page left, since the
first may have opened before it listened), and Jump to sorts by the later of that and the room's own time. In memory
only, forgotten when the session changes.

## BUG-135 — The sidebar scrolled away with a tall page (Medium)

**Steps:** at a window under ~930 px high, open your profile (or a collection with many items) and scroll down.
**Expected:** the page scrolls; the sidebar stays.
**Actual:** `.app-main` scrolled, sidebar and all: the room list slid up and its background ended mid-window.
**Fix:** `.pane` scrolls on its own (`overflow-y: auto`). The room view was always the pane's height, so nothing else
changes; a collection's pages still load as you scroll (130 of 130 items, wide and narrow).

## BUG-136, BUG-137, BUG-138, BUG-139 (Low)

- **BUG-136:** the dialog closes when the user changes (by id: a rename keeps it), and the last-open times are
  forgotten.
- **BUG-137:** a repeated keydown is ignored (still prevented, so the browser's search bar doesn't open either).
- **BUG-138:** the letters of a query are split by code point, as the name is read.
- **BUG-139:** with nothing typed, the others are cut to make room for where you are. Found by `switcher.spec.ts` in
  a full e2e run (70 rooms by then), not alone.

## Checked and fine

- **Jump to:** from the composer, a menu, selection mode, the forward and new-room dialogs, the media grid, the viewer
  and message search (each left behind or closed, and Back right after); a DM by the partner's name; hidden and
  archived rooms only when typed, opening into a working room; collections; the room you are in (no new history
  entry); IME composition Enter (doesn't go); a pointer resting where the list opens doesn't choose; Escape, the
  shortcut again, focus back to the composer; a room created while it is open (found when typed); phone width; guests;
  a draft kept across jumps; axe in both themes, empty and with results.
- **Appearance:** each choice under a light and a dark system, across the room, Jump to, the media grid, a collection;
  another tab follows; arrow keys between the choices with a visible focus ring; `theme-color` follows; no CSP report
  for the inline script; axe on the profile in both themes.
- **Tab title:** room, DM, after a rename (live), after losing access to a private room, on the profile and a
  collection (site title), unread count in front.
- Typecheck, lint, unit (674), integration (407) and the Chromium e2e suite (71) after the fixes; in one full run the
  viewer specs at attachments.spec.ts:456 and :493 timed out waiting for an upload under load, and passed 8/8 alone.

Not changed, by design or for a decision:
- A DM partner's rename shows in the DM's name (sidebar, header, tab title, Jump to) only after a reload, as before
  Jump to; user records aren't followed live.
- The tab title on a collection's page is the site's title alone (§22.4 names only rooms).
- `app.js` is 47.03 KB gzipped (+0.08 KB from these fixes); the budgets were then raised (§13): JS 47.10 KB, CSS 7.10 KB, collections chunk 6.65 KB.

---

# Security audit — external report, 2026-10-23

An outside security review of the server (hooks, migrations), the web client and the scripts at the commit "Pasting
into collection", with reproducers against the pinned PocketBase 0.40.4 (report CHAT-01…CHAT-11). Each finding was
checked against the code, then fixed with a test that fails without the fix. Numbering continues from BUG-139.

| # | Report | Severity | Area | Summary | Status |
|---|---|---|---|---|---|
| BUG-140 | CHAT-01 | High | Collections | An image uploaded into a collection skipped the 25-megapixel check (BUG-24): a 65-byte PNG declaring 30 000×30 000 was taken, and its thumbnail would need gigabytes | Fixed |
| BUG-141 | CHAT-02 | Medium | Push | UnifiedPush delivery followed redirects (`$http.send`), so a registered endpoint could send the server's POST to 127.0.0.1, 169.254.169.254 or the intranet | Fixed |
| BUG-142 | CHAT-03 | Medium | Telegram | "Ann (TG)\u0001" passed the "(TG)" name guard (BUG-86) and was stored as "Ann (TG)": the guard checked the name before it was tidied | Fixed |
| BUG-143 | CHAT-04 | Medium | HTTP | The 32 MB body limit went by `Content-Length`: a chunked body (none) was read up to 201 MB on our own routes and logins, guests' too | Fixed |
| BUG-144 | CHAT-05 | Low | Unread | `GET /api/chat/unread`, the heaviest read, had only the `/api/` rate limit | Fixed |
| BUG-145 | CHAT-06 | Low | Session | A session that ran out while the app was closed was never ended: its drafts, kept rooms and thumbnails stayed (web); on Android a guest saw its rooms and DMs until the list loaded | Fixed |
| BUG-146 | CHAT-07 | Low | Router | `/#//host` crashed the app at start: replaceState refused `//host` as another site's URL | Fixed |
| BUG-147 | CHAT-08 | Low | Telegram | Worker races: an album item delivered twice lost the whole album; a pass over 90 s let a second run take the lock and send the same rows again, and the first run's unlock removed the second's lock | Fixed |
| BUG-148 | CHAT-09 | Info | Collections | `GET /api/chat/saved?item=` for an item that isn't there or can't be seen listed every collection holding an upload of yours | Fixed |
| BUG-149 | CHAT-10 | Info | Collections | An uploaded item's name kept bidi overrides and its full length, unlike attachment names | Fixed |
| BUG-150 | — | Info | Messages | Comments said `:isset` misses field modifiers (`author+`); on 0.40.4 it sees them. The update hook didn't back up the rule for `author` and `room` | Fixed |
| — | CHAT-11 | Info | Collections | `/api/chat/badges` tells a private collection from a missing one | Not changed |

## BUG-140 — Image bombs in collections (High)

**Steps:** `POST /api/chat/items` multipart `{ collection, file }` with a PNG whose header declares 30 000×30 000.
**Expected:** 400, as for an attachment or an avatar. **Actual:** 200; the media worker (or any `?thumb=`) decodes it whole.
**Cause:** collections (§31) came after BUG-24's `assertImagesFit`, and only messages and avatars called it.
**Fix:** a `collection_items` create hook calls it for every upload (a saved copy has none: its file was checked where
it came from). Test: `images.limit.test.ts`, PNG/GIF/JPEG/WebP into a collection, and a 25 MP one still taken.

## BUG-141 — UnifiedPush followed redirects (Medium)

**Cause:** the endpoint's host was checked as a string, then `$http.send` connected (resolving again) and followed any
redirect. **Fix:** delivery goes through the link previews' fetcher (`previews.js` `post`): getent, every address
public, curl pinned to the checked one with `--connect-to`, no redirects. A redirect is answered as its status
(logged). Test: `push.test.ts`, an endpoint answering 307 to another path; nothing reaches it.

## BUG-143 — Chunked bodies past the 32 MB limit (Medium)

**Cause:** `lib/http.js` compared `Content-Length` (−1 for chunked); PocketBase's records API counts its own limit, so
only our routes and the auth routes were open. **Fix:** the middleware runs PocketBase's own limiter at 32 MB (it
counts what is read) for everything but a message create. Chunked bodies aren't refused: the Android app sends one
for a collection upload whose size it can't tell. Test: `messages.files.test.ts`, 40 MB chunked to
`/api/chat/reads` and to a login → 413, a small chunked one → 200.

## BUG-145 — An expired session's leftovers (Low)

**Fix:** `api.forgetExpired()` at start: a stored session that ran out is forgotten and the drafts, room cache and
`chat-files` of its user cleared (web, `app.test.ts`). The Android app had it worse — `rooms.loadSaved()` showed the
expired user's rooms to the guest — and gets the same (`ChatApi.forgetExpired`, `ServicesTest`). The report's second
point (drafts not cleared when someone else logs in) is the same bug: the store's user is only null there after such
a start.

## BUG-147 — Telegram worker races (Low)

**Fix:** `bringOver` drops repeated message ids; the lock carries its run's id, is renewed after every album and send,
and is let go only by its run (a run that lost it stops at its next item); each send is claimed in a transaction
(`locked_until`, 10 min) before it goes, so no two passes send one row. Tests: an album item delivered twice; a
claimed row isn't sent until its claim runs out. Not changed: the webhook still brings over a chat's earlier albums
when a later message comes (a single message's files are downloaded there too): that is what keeps a group's
messages in order.

## BUG-142, BUG-144, BUG-146, BUG-148, BUG-149, BUG-150

- **BUG-142:** the guard checks `nameKey(tidy(name))`, the name as stored. Test: C0/C1 controls, ZWSP, RLO after "(TG)".
- **BUG-144:** `GET /api/chat/unread` 120 per 60 s per IP, as reads (migration `1760000031_unread_limit.js`).
- **BUG-146:** `here()` makes any run of leading slashes or backslashes one. Test: `router.test.ts` (it threw
  `SecurityError` before).
- **BUG-148:** `{}` when the item isn't one you may see.
- **BUG-149:** the name is cleaned with `tidy`, `unescapeUploadName` and `clipFileName`, as attachments' are.
- **BUG-150:** comments in `messages.js`, `rooms.js` and DESIGN.md §16/§19 corrected; `beforeMessageUpdate` refuses a
  change of `author` or `room`, superusers included. Test: `messages.edit.test.ts`.

## Not changed

- **CHAT-11:** `/api/chat/badges` answers `{ private: true }` for a private collection and `null` for a missing one.
  That difference is what the room shows ("Private collection", or no badge), and the ids it reveals are in every
  message's `file_sources` already; 15 random characters can't be enumerated.

---

# QA pass 20 — the web app and the Android app, after the audit fixes

Exploratory testing of both clients on 2026-10-24, after room list folding and unread-first (§7.1, ANDROID.md §20),
the Android app's notifications by WorkManager (ANDROID.md §21) and the security audit's fixes. The web: a production
build on a fresh PocketBase, in Chromium (390 and 1100 px wide, light and dark), four randomized runs (desktop and
phone, with and without the service worker), a fuzz of every custom route (odd bodies, types, ids, queries; with and
without a session), races (both sides opening one DM, six people reacting at once, an edit racing a delete), axe on a
folded list. Android: the JVM suites, and by hand on the emulator (Android 9) against a seeded server, notifications
included. Numbering continues from BUG-150. Each fix lands with a test that fails without it.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-151 | Low | Session (web) | Signed out elsewhere (a password change) within 30 s of this tab's last session check, a refused send was never followed by a check: the tab kept looking signed in, every send "Not sent" | Fixed |
| BUG-152 | Low | Jump to (Android) | The rooms "you just had open" were remembered for the whole process: the next person on the phone, or another account on the same server, got them first (the web's BUG-136, not ported) | Fixed |
| BUG-153 | Medium | Notifications (Android) | A check that failed part way (offline) had already saved what it found as seen: those DMs and replies were never notified | Fixed |
| BUG-154 | Low | Notifications (Android) | A notification showed the time of the check, up to 15 minutes after the message | Fixed |
| BUG-155 | Medium | Viewer (Android) | The viewer kept the images of a message deleted while it was open (the web's BUG-120, privacy) | Fixed |
| BUG-156 | Low | Room (Android) | A message's menu or reaction picker stayed open on a message deleted meanwhile; what it offered was then refused (the web's BUG-121) | Fixed |
| BUG-157 | Medium | Unread (Android) | A message that came while the app was in the background stayed unread after coming back to it, on screen, in the room: on the list, the web, every device | Fixed |
| BUG-158 | Medium | Session (Android) | A success that wasn't the server's answer (a captive portal's or a proxy's page) read as `{}`: a renewal then threw outside any handler, which ends the app, and lists came back empty (the web's BUG-117) | Fixed |
| BUG-159 | Low | Jump to (Android) | Holding Ctrl+K on a hardware keyboard opened and closed Jump to on every key repeat (the web's BUG-137) | Fixed |
| BUG-160 | Medium | Cache (Android) | A private room you were taken out of stayed kept on the device, and showed its messages when opened from a link or a notification until the server refused (the web's BUG-101, privacy) | Fixed |

## BUG-151 — A refused send just after a session check (Low)

**Steps:** open a room (the session is checked at start); within 30 s, change the password on another device; send.
**Expected:** the login screen (BUG-51). **Actual:** "Not sent", and the tab stayed so until another refusal came
30 s after the check, or the tab came back after 5 minutes. **Cause:** `onRejected` checks at most every 30 s, and a
refusal sooner than that was dropped, not put off. **Fix:** it is checked once the 30 s are up (`app.test.ts`, fake
timers). A revoked tab's open event stream gets nothing meanwhile (checked: a private room's new message didn't reach
it).

## BUG-153 — A notification check that failed part way (Medium)

**Steps:** a DM comes; the check runs, and the network goes while it fetches the read positions (or a room).
**Expected:** the next check notifies it. **Actual:** never notified: the check had saved the messages it found as
seen before going on. **Fix:** `NotifyCheck` saves its state once it is through. A room that can't be fetched for
being offline fails the check (WorkManager tries again); only one refused (gone, or no longer yours) is skipped.
`NotifyCheckTest` fails the requests in between.

## BUG-155 — The Android viewer kept a deleted message's images (Medium, privacy)

The web's BUG-120, never ported: the room viewer loaded its images once. **Fix:** it follows the room's messages; a
message deleted (or a forward whose original was) takes its images and videos with it, the next shows (or the one
before), none left closes it. Checked live on the emulator too ("3 of 3" became "2 of 2" on the image before).

## BUG-157 — Background messages stayed unread on Android (Medium)

**Steps:** in a room on the phone, go to the home screen; someone writes there; come back within a minute.
**Expected:** the message, read. **Actual:** the message, on screen, and a badge on the room for good (here, on the
web and every device), since the server never got the read. **Cause:** realtime stays up for a while in the background
(ANDROID.md §9.1), so the message came while the app was away and wasn't read; coming back changed neither of the
things the room reported reads on (the list's rows, being at the bottom). **Fix:** coming back reports again
(`UiFeaturesTest`). The web reads such messages on coming back already (checked).

## BUG-158 — Android read a page that wasn't the server's answer as an empty one (Medium)

**Steps:** the server's address answers 200 with a page of its own (a Wi-Fi sign-in page, a misconfigured proxy, a site
serving its index for every path). **Actual:** `PbClient` took a body it couldn't parse as `{}`. A list request then
"succeeded" with nothing in it; the session renewal at start read `record` from it and threw a `NullPointerException`,
which `checkSession` (catching only `ApiError`) let out of a coroutine in the app's scope, where it ends the app.
**Fix:** as the web's BUG-117: a success other than 204 without a JSON body fails with status 0, like network trouble;
`checkSession` ends the session only on a refusal and leaves it as it is on anything else. Test: `ChatApiTest`.

## BUG-160 — Android kept a room you were taken out of (Medium, privacy)

The web's BUG-101, never ported: only the open room was saved empty on losing access (BUG-98's port); a room kept by
prefetching or an earlier visit kept its messages on the device, and showed them when opened from a link or a
notification until the server's answer. **Fix:** a room that leaves the loaded room list while the app runs is kept
empty (`ChatServices`, as `forgetGone`). Test: `ServicesTest`.

## BUG-152, BUG-154, BUG-156, BUG-159 (Low)

- **BUG-152:** one `RecentlyOpened` per account (`ChatServices.opened`), cleared when the session changes.
- **BUG-154:** the notification's message carries its own time (`UiNotifyTest`).
- **BUG-156:** the room closes a message's menu and reaction picker when the message is deleted or leaves the list.
- **BUG-159:** a repeated key press is ignored (`UiPortsTest` presses Ctrl+K with a repeat count).

The Android ports (BUG-152, BUG-155, BUG-156, BUG-158, BUG-159, BUG-160) were found by going through every web fix
since the app was built (BUG-109 on) for the ones it lacked.

## Checked and fine

- **Folding and unread first (web):** a room getting a message moves first; folded, a section lists its unread rooms
  and the open one, a new one appears, a read one leaves; the choice survives a reload; focus stays on the heading
  when folding by keyboard; DMs and collections fold too; phone width; axe in both themes with every section folded.
- **Session (web):** an expired stored session at start is forgotten with its drafts (BUG-145); a garbled stored
  session; `/#//host` (BUG-146); a password change elsewhere logs the other browser out once 30 s have passed.
- **Media grid and viewer history (web):** every sequence of open, a tile, Escape or Back, the arrows, at both widths
  with the service worker: each layer closes in turn (the randomized run's "still open" was the viewer's ArrowLeft
  leaving the viewer open, so Escape closed only it).
- **Routes:** no 5xx and nothing private for odd bodies (empty, `null`, arrays, broken JSON), odd values (huge
  numbers, 5 000 characters, NUL, filter syntax, `%`, ids of rooms one can't see), long and odd queries, with no
  session, a garbled one, or someone else's; `/assets/../` stays in its folder.
- **Races:** both people opening their DM at once (×10) get one DM; six people reacting at once count right; an edit
  and a delete at once end deleted.
- **Android on the emulator:** the notifications of ANDROID.md §22.1; attaching through the system picker; a new
  profile picture through it; a draft across a rotation; the room filled in after the background, and a DM started
  meanwhile listed with its badge.
- **Regressions:** pass 19's Jump to and theme scripts, axe on the profile and Jump to.
- After the fixes: typecheck, lint, unit (678), integration (415) and the Chromium e2e suite (71); Android: 76 JVM tests
  in `:core:data` and 39 in `:app` (twice in a row), lint, the release APK 3.14 MB of 6 MB. `app.js` is 47.24 of 47.25 KB:
  no budget was raised.

Not changed, by design or for a decision:
- Unread first moves a room you open back to its place by name at once, and new messages reorder the list under the
  pointer.
- Folded sections are kept per browser, not per person.
- Under a "Yesterday" divider, message times still carry their date (the web's `formatTime`, matched by the app).

---

# QA pass 21 — the Android app

Exploratory testing of the Android app on 2026-10-25: by hand on the emulator (Android 9, ANDROID.md §18.1) against
the seeded server (rooms, the viewer, downloads, search, the soft keyboard, an audio file that can't play, the network
dropped and back, a cold start after the process was killed), the JVM suites, and a read through the app's code against
the web's. No web fix since the last sweep (BUG-150) was left unported. Numbering continues from BUG-160. Each fix lands
with a test that fails without it, except where noted.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-161 | Medium | Files (Android 8–9) | Download (a file chip, the viewer's button) did nothing: the shared Downloads folder needs the storage permission before Android 10, the download manager refused, and the refusal was swallowed | Fixed (by hand on the emulator) |
| BUG-162 | Medium | Unread | A read that failed on its way (the network back a moment after the message showed) was never sent again while the room on screen didn't change: the room stayed unread on the server, so on every device | Fixed |
| BUG-163 | Medium | Room | Going to a message (a search result, a quote, the first unread one) could leave it off the top of the list when the messages after it were tall; a first unread message off screen was then read unseen. The keyboard also stayed up after picking a search result | Fixed |
| BUG-164 | Medium | Attachments (Android 8) | Photos sent from Android 8 and 8.1 arrived sideways: their EXIF orientation was ignored, then dropped by re-encoding (profile pictures too) | Fixed |
| BUG-165 | Low | Audio | An audio file that failed to play once (offline, an expired file token) could never play in that room again: Play restarted the same broken player | Fixed (by hand on the emulator) |
| BUG-166 | Low | Accounts | A sign-in or renewal answered with JSON that wasn't a session (another site, a proxy) threw outside any handler while the idle accounts were renewed at launch, ending the app | Fixed |
| BUG-167 | Low | Profile | A picture that couldn't be read (gone from its provider, permission taken back) ended the app | Fixed (by reading: the picker can't be driven) |
| BUG-168 | Low | Room | A link or a notification to the room already open left no room active once the old screen closed: messages arriving in the room on screen counted as unread, its notification wasn't taken away | Fixed |
| BUG-169 | Low | Room | The "New" line faded out after leaving the list, drawn across the first unread message's text for 0.7 s | Fixed (seen on the emulator; no test) |
| BUG-170 | Low | Collections | A collection followed (from another device) just after the app read the list, before its live subscription was in, never showed until the next reconnect | Fixed |

## BUG-161 — Downloads did nothing on Android 8 and 9 (Medium)

**Steps:** on Android 9, open an image in the viewer and tap Download (or tap a file in a room). **Expected:** the
file downloads. **Actual:** nothing, not even a message; the log has `SecurityException: No permission to write to
/storage/emulated/0/Download/…: Neither user … nor current process has android.permission.WRITE_EXTERNAL_STORAGE`.
**Fix:** one `download()` for the room and the viewer: before Android 10 the file goes to the app's own Downloads
folder, which needs no permission (the download's notification opens it); a toast says it started, or that it couldn't.

## BUG-162 — A read that failed was never sent again (Medium)

**Steps:** a room open at its bottom; the network drops; a message comes as it returns. **Expected:** read, once on
screen. **Actual:** shown, but unread on the server, the room list, the web and every device; the server's log had no
read at all. **Cause:** the reader's request failed (the network not quite back), and a failed read was only retried
with the next report of what is on screen, which nothing brought since the screen didn't change (the web's `unread.ts`
works the same way, and relies on a reconnect's gap fill re-rendering). **Fix:** the reader sends it again by itself,
after 2 s and then doubling up to a minute, until it is in or refused (`ServicesTest` fails the first request).

## BUG-163 — The message gone to was off screen (Medium)

**Steps:** search a room for a message followed by images (or long messages), pick it. **Expected:** the message, in
view, highlighted. **Actual:** the two messages after it, the message itself above the top. The list put the row two
below the target at its bottom; tall rows (and the keyboard, still up) pushed the target out. The room opens at the
first unread message the same way, and with reading only what is on screen (DESIGN.md §18.3) a first unread message
off the top counted as read. **Fix:** the target's bottom edge goes to the bottom, then the list is raised a quarter of
its height as far as the target stays whole; picking a result also puts the keyboard away (`UiFeaturesTest`).

## BUG-164 — Photos from Android 8 arrived sideways (Medium)

Before Android 9 images are decoded with `BitmapFactory`, which ignores EXIF; re-encoding them (to drop the GPS
location, §15.3) then dropped the orientation too. **Fix:** turned upright from the EXIF orientation before re-encoding,
as `ImageDecoder` does on 9+ (`ImagePrepTest`, all on the old path).

## BUG-165 to BUG-170 (Low)

- **BUG-165:** the second tap logged `start called in state 0` and error -38. A failed player is now released, and the
  next tap prepares a new one with a fresh file token (checked on the emulator: a new prepare, not -38). Not a crash:
  first thought to be one from the code, `start()` in the error state reports an error instead of throwing.
- **BUG-166:** `ChatApi.auth` reads a session or fails with status 0; the idle accounts' renewal ends a session only
  when it is refused (`ChatApiTest`: `{"status":"ok"}`, a list, a token that isn't a string).
- **BUG-167:** "Couldn't read that image." instead.
- **BUG-168:** the new screen of the room opens before the old one goes; the old one's close cleared the active room.
  The services keep the open room screens in order (`ServicesTest`).
- **BUG-169:** the line now fades in its own place in its last 0.7 s, then goes.
- **BUG-170:** found by `CollectionsTest` failing in full runs (the follow came while the subscription was on its
  way). Once subscribed, the list is read once more, as the room catches up after its subscription (QA BUG-61). A new
  `CollectionsTest` holds the subscription back 1.5 s. The web's `collections.ts` had the same gap: fixed the same way
  on 2026-10-28 (`tests/component/collections.test.ts`).

## Checked and fine

- Sending, the soft keyboard's Enter (a new line; only a hardware keyboard's sends), search, the viewer and its
  counter, a message missed while the network was down (shown once it was back), a cold start after the process was
  killed (signed in, the room list, the badges).
- After the fixes: 84 JVM tests in `:core:data` and 46 in `:app`, three full runs in a row; lint without errors; the
  release APK 2.99 MB of 6 MB.
- The UI harness's `openRoom` uses the row's click action: scrolled to from below, a row stops under the top bar,
  where a tap lands on the bar (a full run's failure, not the app's).

Not changed, by design or for a decision:
- Images uploaded straight into a collection keep their EXIF (GPS location included), on the web and on Android:
  neither re-encodes them as attachments are (§15.3). Re-encoding would also scale them down to 2048 px.
- The web had BUG-162's and BUG-170's weaknesses too (`unread.ts`, `collections.ts`): not changed in this pass, which
  was the app's. Ported on 2026-10-28: a failed read is sent again after 2 s, doubling up to a minute, until it is in
  or refused; the collections list is read once more once subscribed (`tests/component/unread.test.ts`, `collections.test.ts`).
- On the emulator (software CPU) Android's 10 s stop timeout passes before the activity has saved its state, so after
  the process is killed it starts at the room list. Settings saves its state there; a phone is fast enough.

---

# QA pass 22 — after refactor round 4

Exploratory testing of both clients on 2026-10-29, after REFACTOR items 33–46: the pages, search, the room list and
the app's notification check as routes (`pb_hooks/lib/lists.js`), the room writes split out of both controllers
(`writes.ts`, `RoomWrites.kt`), `app.ts` and the collection page split, the cache's `localStorage` fallback (BUG-104),
the shared worker lock and the hooks gathered in `main.pb.js`. Against the seeded server: a fuzz of the new routes (odd
kinds, cursors, limits, `q`, room ids, 2,000 rooms, `expand`/`fields` reaching for other people's emails), the room
list and every room's pages compared with the records API for a member, a non-member and a guest; the web in
Chromium (1100 and 390 px); the Android app on the emulator (Android 9). The code that moved in round 4 was compared
line by line with the commit before it ("Store aspect ratio of the media", read out of `.git`). Numbering continues
from BUG-170.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-171 | Low | Server API | A page asked for with a `kind` every JavaScript object has (`toString`, `constructor`, `__proto__`) failed with "Something went wrong while processing your request." instead of "Unknown page kind." (still a 400) | Fixed |

## BUG-171 — Page kinds from the object's prototype (Low)

**Steps:** `GET /api/chat/rooms/{room}/messages?kind=toString`. **Expected:** 400 "Unknown page kind.". **Actual:**
400 "Something went wrong while processing your request.": `KINDS["toString"]` is the object's own method, so the
handler went on and failed on its missing `params`. Nothing was read or leaked. **Fix:** only `KINDS`' own keys count
(`lists.test.ts`).

## Checked and fine

- **The new routes:** no 5xx for any odd value; a page past the end, `limit` 0 or 10^18, `page` 2^53; 5,000 words or
  30,000 characters of `q`; 2,000 room ids to `notifiable` (the first 50 count). No email but the caller's own through
  any `expand`/`fields` of `rooms`, `messages` or `notifiable`. The room list and each room's newest 200 messages are
  the records API's, for Alice, Bob and a guest.
- **Web:** search with `%` (literal), "ISTANBUL" finding "İstanbul" and going to it 117 messages back (on screen at
  both widths); "Show older results" through 50+, 100+ to all 120; the viewer's three images, a forward's among them,
  oldest first; a message sent just before a reload is there after it; a guest searching an Open Air room on a phone,
  and refused a public one.
- **Android on the emulator:** the room list, pages and gap fill through the routes; search "istanbul" (`q`, typed a
  letter at a time) and going to the result at the beginning of the room; a DM and a reply to Alice sent while the app
  was in the background notified by the periodic check through `GET /api/chat/notifiable`.
- **An app from before the routes:** the app as it was before the rename (`org.chat.android`, still installed on the
  emulator from an earlier pass, signed in as Alice) went on checking for notifications every 15 minutes with the old
  records filter, and was answered (200): an installed app keeps working, as docs/API.md promises.
- **Moved code:** `writes.ts` and `RoomWrites.kt` are the old controllers' writes, line for line, apart from reaching
  the window through the controller (`put`, the `Host` object): the same window assignments, the same per-message
  queues (the app's on the main thread), `posting()` still false while the room isn't loaded.
- After the fix: `lists.test.ts` 8/8; the suites as at the end of REFACTOR item 46 (web unit 314, component 423 of 425
  with the two unread-count load flakes passing alone, integration 444, e2e 76; Android 150).

Not changed, by design:
- With the network gone, a room kept on the device isn't shown: the room cache only fills the screen while a room
  loads (DESIGN.md §27), so it says "Couldn't load this room." with Retry.
- A room with unread messages opens at the first of them (§18.5), also after going far back through search and
  reloading: an edit to the newest message, not loaded then, shows once the window reaches it.

# Security audit — internal, 2026-10-29

A deep review of the server (rules, hooks, routes, federation, the Telegram bridge, the outbound fetchers), the web
client and the Android app, with each suspicion tried against throwaway PocketBase 0.40.4 servers; for linked
instances, a fake paired peer sending signed inbox events. Numbering continues from BUG-171. The three federation
findings need a paired instance acting in bad faith (or taken over): pairing needs both admins, but a peer was meant
to speak only for its own people (DESIGN.md §33.6), and these let it speak for ours.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-172 | Medium-High | Federation | A home's later `room` event re-set a DM mirror's members: naming a third person of ours let them read the DM's history | Fixed |
| BUG-173 | Medium | Federation | A home could send a message authored by one of the mirror's own people, shown under their name | Fixed |
| BUG-174 | Medium | Federation | A home could edit what the mirror's own people wrote in its room | Fixed |
| BUG-175 | Low-Medium | Android | A share (`EXTRA_STREAM`) of a `file://` URI was read with the app's own rights: another app could share the app's database for the user to send | Fixed |

## BUG-172 — DM members re-set by the home (Medium-High)

**Steps:** a peer opens a DM with Xavier (B), who replies; it sends the DM's `room` event again with members
`[its person, Xavier, Yvonne]`. **Expected:** the DM stays between the two. **Actual:** Yvonne saw it, with Xavier's
reply. **Cause:** `applyRoom` (federation/mirror.js) checked "one of yours, one of ours" only when it made the mirror,
then set `members` from every event. **Fix:** a DM's members are set only when its mirror is made.

## BUG-173 — Writing as one of ours (Medium)

**Steps:** a `message` event in a shared room with author `<Xavier's id>@<B's host>`. **Actual:** shown on B as
Xavier's. **Cause:** on a mirror `userOf` takes any global id, and one with this instance's host is that local user.
**Fix:** `applyMessage` refuses (403) an author of this instance; the home never sends our people's messages back.

## BUG-174 — Editing what one of ours wrote (Medium)

**Steps:** an `edit` event naming a message Xavier wrote in the mirror. **Actual:** his text changed, marked edited.
**Cause:** the own-people check in `target()` ran on the home only. **Fix:** `applyEdit` refuses (403) an edit of a
message by one of this instance's people. A `delete` still applies: the home's superusers may moderate their room.
Test for 172–174: `federation.test.ts` "a home speaking for our people".

## BUG-175 — Sharing the app's own files into a room (Low-Medium, Android)

**Steps:** another app sends `ACTION_SEND` with `EXTRA_STREAM` = `file:///data/data/com.chirkle.android/databases/…`.
**Actual:** the composer attached the app's cached rooms and messages, ready to send. **Cause:**
`RoomViewModel.copy()` opened any URI. **Fix:** only `content://` URIs of other apps' authorities
(`isForeignContent`, Files.kt); others are skipped as an unreadable file is. Test: `HelpersTest`.

## Checked and fine

- Filters on hidden fields (`tokenKey`, `name_key`, `dm_key`, `remote_id`, `invite_code`, `origin`) are refused;
  `email` filters are masked by `emailVisibility`; `verified` and `email` can't be set by their user; batch is off.
- HTML and SVG attachments are served as attachments with PocketBase's sandbox CSP; SVG avatars are refused.
- Every custom route checks the room (or the list rule) before it reads; collections check their view rules.
- Link previews and federation connect only to the checked public IPv4 address, no redirects by curl, no globbing or
  proxy, bodies capped. Pairing asks back; codes are single-use and compared in constant time; requests are HMAC-signed
  over method, path, date and body.
- Web: no HTML sinks, strict CSP, only http(s) links (`noopener`), preview icons only as `data:image/`.
- Android: https only in release, the session sealed with a Keystore key, backups exclude everything, immutable
  PendingIntents, no WebView.

Not changed (hardening, noted): logins are limited per IP only (`*:auth`, 2 per 3 s); `TRUSTED_PROXY` defaults to
X-Forwarded-For, which without a proxy lets clients choose their IP; `/_/` is public; ffmpeg runs as the server's
user; any app may send the exported activity `Notifications.OPEN` (it only opens a room).

# QA pass 23 — the whole product, linked instances most

Exploratory testing on 2026-10-30 against the seeded server (Chromium at 1100, 390 and 320 px) and two linked
instances made for it (A and B, paired, with a ticker in place of their cron jobs): a room shared from A, messages,
replies, reactions, edits, deletes and images both ways, a DM opened by address, the home renaming the room, A
suspending B and resuming, the share ended, the pair unpaired. Also: messaging edge cases (multiline, RTL, 300-letter
words, 2,001 characters, a blank edit, a reply whose original goes, reactions toggled seven times and by two people at
once), forwarding several, hiding and archiving from the room list, failed edits, deletes and reactions, collections
(the same item twice, a collection turned private, odd `items`), link previews, a fuzz of every custom route (1,422
requests), and a layout sweep of every screen and dialog at 320 px. Numbering continues from BUG-175. The Android
changes were checked with unit and screen tests only: the app wasn't installed on the emulator this time.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-176 | Low | Avatars (web, Android) | A stand-in "Ann (B)" had the initials "A(": the label's bracket counted as a word | Fixed |
| BUG-177 | Low | Replies (web) | The italic "Message deleted" in a reply's quote lost the end of its last letter | Fixed |
| BUG-178 | Medium | DMs (web, Android) | A DM closed because one of the two takes no DMs (turned on later, or a linked instance unpaired) still showed the composer; every message ended "Not sent." with a Retry that could never work, and the DM was offered to forward to | Fixed |
| BUG-179 | Low | Jump to, search (web) | In Safari, the Enter that confirms a Japanese or Chinese word (keyCode 229) went to the room chosen in Jump to, and ran the message search on the unfinished word | Fixed |

## BUG-176 — Initials of a label (Low)

**Steps:** a person of a linked instance writes in a shared room: "Ann (A)". **Expected:** "A". **Actual:** "A(",
in the messages, the DM list and the room header; Telegram's "Ann (TG)" too. **Fix:** `initials()` (web
`lib/avatar.ts`, Android `Avatars.kt`) leaves out a word in brackets and punctuation before a word (`avatar.test.ts`,
`HelpersTest`).

## BUG-177 — The clipped italic (Low)

**Steps:** reply to a message, then its author deletes it. **Actual:** the quote read "Message deletea": the slanted
"d" leans past the end of the box, which clips (it cuts long quotes with an ellipsis). **Fix:** a little padding at the
end of the italic text (`replies.css`).

## BUG-178 — A closed DM looked open (Medium)

**Steps:** Bea (B) and Ann (A) have a DM; A's admin unpairs B (or, on one instance, Ann sets `no_dms`). Bea writes in
the DM. **Expected:** the DM says it takes no messages, as a room you may not post in says so (§23.6). **Actual:** the
composer, and "Not sent." under every message, Retry failing each time; the server's reason ("Ann (A) doesn't take
direct messages.") was never shown, and the forward dialog still offered the DM. **Fix:** `dmClosed()` (web
`lib/rooms.ts`, Android `Rooms.kt`): such a DM shows the reason where the composer was, and isn't a forward target
(web: `rooms.test.ts`, `access.test.ts` "a DM that takes no messages"; Android: `LinkedTest`).

## BUG-179 — Enter confirming an IME word (Low)

**Steps:** Safari, Jump to (Ctrl+K), type Japanese with an input method, press Enter to pick the word. **Actual:** it
went to the first room listed. Safari ends the composition before that keydown, so only `keyCode` 229 tells it apart;
the composer already checks it (QA BUG-77), the switcher checked `isComposing` only, and message search nothing.
**Fix:** both skip that Enter (`switcher.test.ts`).

## Checked and fine

- **Linked instances:** a shared room backfilled; text, a reply (quoted on the other side), reactions (counted once
  when both sides add the same emoji, "Bea (B) reacted" on A), an edit, a delete and an image each way, in 3–4 s with
  the image's shape kept; `bea@host` found in New message whatever its case or a space after it, "There's nobody
  called nobody on …", "This instance isn't linked to …"; a DM both ways; the home's rename reaching the mirror ("lobby
  renamed (A)"), a mirror's user refused a rename; suspended, "… can't be reached right now" on the mirror and a
  message written meanwhile delivered on resuming; the share ended (archived mirror, service messages on both sides,
  the home's remote members gone).
- **Messages:** shift+Enter line breaks, RTL with a link, a 300-letter word wrapped at 320 px, 2,001 characters
  refused before sending, a blank edit refused with its reason, a reply to a deleted message; reactions toggled
  quickly ending as the server has them, on both screens; failed edits, deletes and reactions say so with Retry, and
  nothing changed on the server.
- **Collections:** the same item twice in one message is one file; an item of a collection turned private is
  refused ("no longer available"); `items` not a list of ids refused; images' shapes kept in `file_dims`.
- **Routes:** no 5xx in 1,422 requests with odd bodies and ids (the only "Something went wrong" answers are to bodies
  that aren't JSON, PocketBase's own 400).
- **Layout:** no horizontal overflow at 320 px on any screen, menu or dialog.

Not changed:
- **Someone's new name or picture shows to others only after a reload** (messages, the DM list): users can read only
  their own record, so no realtime event reaches anyone else. Live profile changes would need a topic of their own
  (as `chat/badges`); it is a feature to decide on.
- The same page linked as `https://x.com`, `https://x.com/` and `https://X.com/#a` gets a preview line each: links
  count once by their text (§28.1), not by where they lead.
- A room hidden from the list has no unread badge in Hidden (§18.4), and unarchived it is hidden again, as designed.

`app.js` budget 47.40 → 47.55 KB and `app.css` 7.10 → 7.15 KB (the user: "raise budget if needed").

# QA pass 24 — server, web and Android

Exploratory testing on 2026-10-31 against the seeded server, aimed first at what changed since pass 23 (the perf
pass: live replies without their quote, room pages' checked-rooms mark, workers woken by saves, the keepalive), then
the rest: Chromium at 1100 px, and the Android app installed (debug build, AOT-compiled) on the API 28 emulator as
Alice, with Bob's side scripted. Also: a fuzz of every custom route and the room-page parameters (2,908 requests), a
forward of a private room's reply into a public room read through `expand=forward_of[.reply_to]` (route and records
API), `file_dims` of rotated and big-endian EXIF JPEGs, WebP, GIF and PNG, link previews and media posters after a
save, hiding and unhiding on Android, a password changed elsewhere (web and Android), and every automated suite
(static checks, 748 unit and component tests, 448 integration tests, 76 Chromium e2e specs, the app's unit and
Robolectric tests). Numbering continues from BUG-179.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-180 | Low | Replies (web) | A live reply to a message beyond the window quoted it as "Message deleted" until its quote was fetched, and for good if that failed | Fixed |
| BUG-181 | Medium | Replies (Android) | A reply's quote never followed its original: edited, it kept the old text; deleted, the deleted text stayed in every reply on screen | Fixed |
| BUG-182 | Medium | Replies (Android) | "Replying to" kept the original as it was: edited, the bar showed the old text; deleted, the bar stayed, and the reply then failed ("the message you replied to was deleted"). Archiving left the reply to come back on unarchiving | Fixed |
| BUG-183 | Medium | Session (Android) | A session revoked elsewhere (the password changed on another device) went unnoticed while the app ran: rooms of yours said "This room doesn't exist", and only a write or a restart signed out | Fixed |

## BUG-180 — "Message deleted" for a quote on its way (Low)

**Steps:** a room scrolled to its newest messages; someone replies to a message far back. **Actual:** the quote read
"Message deleted" (in the deleted style) for the time it took to fetch the original (seen with an 800 ms delay), and
stayed so if the fetch failed. Live events come without the quote since 2026-10-30 (PERF.md §2.3), and the quote's
fallback for "nothing known" was a deleted message. **Fix:** "…" meanwhile (`quotedOf` in `views/room/messages.ts`;
`replies.test.ts`). Android shows no quote until it is in.

## BUG-181 — The Android quote stood still (Medium)

**Steps:** Bob replies to his message "msg 128", then edits it to "msg 128 EDITED" (or deletes it), with Alice in the
room on Android. **Actual:** Alice's quote kept "msg 128" (or the deleted text) until the room was loaded again. The
web quotes the window's copy of the original when there is one (DESIGN §19.3); the app only ever showed the copy the
reply came with. **Fix:** the room's rows quote the window's copy (`RoomViewModel.quoting`; `UiFeaturesTest`).

## BUG-182 — The Android reply bar stood still (Medium)

**Steps:** Alice taps Reply on Bob's message; Bob edits it, then deletes it; Alice sends. **Actual:** the bar kept the
old text, stayed open after the delete, and the message failed "Not sent: the message you replied to was deleted"
with "Send without quote". The web's bar follows the original and closes when it goes (`reply.ts`). **Fix:** the reply
(and an edit in progress) follow the window and the room: edited, the new text; deleted, archived or no longer
allowed, they end (`RoomViewModel.follow`; `UiFeaturesTest`).

## BUG-183 — A revoked session on Android (Medium)

**Steps:** Alice signed in on the app; on another device she changes her password (which revokes every other
session). In the app she opens a room from the list. **Actual:** "This room doesn't exist." PocketBase reads a token it
refuses as no token, so reads answer as to a guest; the app checked its session only at start and after a refused
change (the web also checks when a tab comes back after 5 minutes, QA BUG-51, and a refused file token signs it out).
**Fix:** the app checks the session when it comes back after 5 minutes (`ChirkleServices.setVisible`), and when a room
"doesn't exist" while signed in (`ChirkleApi.suspectSession`); revoked, it signs out (`ServicesTest`). Tried on the
emulator: signed out on opening the room. The not-found test also passes without its fix (in the test, the room's
other requests sign out first); the emulator case is the one it fixed.

## Checked and fine

- **Live replies (web):** quotes of replies to old, recent, edited and deleted messages, kept through a reaction and a
  reload. **Pages' checked-rooms mark:** the private original of a forward, read through `expand=forward_of` and
  `forward_of.reply_to` on the room page route and the records API, comes without its reactions and reply; a client
  can't send the mark (it starts with a per-process secret).
- **Workers:** a link's preview in 1 s after a send and 2 s after an edit; a video's poster and size and an image's
  shape within the first poll. `file_dims` right for EXIF orientations 3, 6 and 8 (little- and big-endian, a 70 KB
  segment first), WebP, GIF and PNG.
- **Routes:** no 5xx in 2,908 requests; the only "Something went wrong" answers are PocketBase's own, to bodies that
  aren't JSON and to `fields` it can't parse (as on the records API). Tick routes refuse users.
- **Android:** live replies (quoted from the window or fetched), an edit in progress closing when its message is
  deleted elsewhere, hide and unhide, the Hidden section, signing in again after a revoked session; the keepalive
  event is dropped by `Realtime.dispatch`.
- **Suites:** all green; `attachments.spec.ts` "the image viewer…" timed out once in the full run (its new-tab wait,
  with the emulator running) and passed 3/3 alone.

# QA pass 25 — server, web and Android after the redesign

Exploratory testing on 2026-10-31, aimed first at the "Chirkle Sidebar Redesign" (DESIGN.md §7.1, §7.8; ANDROID.md
§36) that landed the same day: the web at 1280 and 390 px in both themes, signed in and as a guest, with axe on the
room, its menus, Settings, Jump to and Hidden & archived; the app's room list, room and action sheet on Robolectric
screenshots in both themes. Then the rest: live messages, replies, edits and reactions with Bob scripted, hiding and
unhiding, search, Room access, the media grid, collections, the font assets' headers, and a concurrent write test of
the server (120 sends, 15 reactions on one message, 30 edits and 30 deletes at once, read marks: no 5xx, nothing lost).
Every automated suite before and after the fixes (static checks, unit and component, integration, 77 Chromium e2e
specs, the app's unit and Robolectric tests). Numbering continues from BUG-183.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-184 | Low | Room (web) | "Jump to latest" and "New messages" showed two arrows: the redesign's icon and the "↓" still in the text | Fixed |
| BUG-185 | Low | Settings (web) | The notification card's description stood above its "Notifications" heading | Fixed |
| BUG-186 | Low | Replies (web) | A quote of a short message clipped its author ("Alice M…" for "while offline 1") | Fixed |
| BUG-187 | Low | Editing (web) | Editing the newest message left "Enter to save · Esc to cancel" hidden under the composer | Fixed |
| BUG-188 | Low | Room list (web) | A guest's "Open Air rooms" heading kept the old large heading, not the redesign's section heading | Fixed |
| BUG-189 | Low | Accessibility (web) | "Notify of every message" was a `menuitemcheckbox` outside any menu (axe: aria-required-parent, critical) | Fixed |
| BUG-190 | Low | Accessibility (web) | An item chosen from a "⋯" menu by keyboard (Hide, Unhide, Archive…) dropped the focus to the top of the page | Fixed |
| BUG-191 | Medium | Font (web, Android) | Inter's contextual alternates changed people's text as drawn: "qa23-mvu32x1n" showed as "qa23-mvu32×1n", "a->b" as "a→b" | Fixed |
| BUG-192 | Low | Collections (web) | A private collection was marked with a 🔒 emoji (an empty box without an emoji font) where the rest of the app has the lock icon | Fixed |

## BUG-184 — Two arrows (Low)

**Steps:** scroll up in a room. **Actual:** the button read "↓ ↓ Jump to latest": the redesign gave it an arrow icon
(`ic i-down`) and kept the arrow in its text. **Fix:** the text without it (`renderPill` in `views/room.ts`; the
component tests' expected texts).

## BUG-185 — The hint above its heading (Low)

**Steps:** open Settings. **Actual:** the Notifications card began with "For DMs, replies to you…", then the heading.
The legend is floated (so it lays out with the rest), which makes it a flex item, and the hint's `order: -1` put the
hint before it. **Fix:** the legend `order: -2` (`profile.css`).

## BUG-186 — The clipped author (Low)

**Steps:** Bob replies to Alice's "while offline 1". **Actual:** the quote read "Alice M… while offline 1". The
author's `max-width: 40%` was a percentage of the quote, which is only as wide as its content: with a short text, 40%
of it is less than the name. **Fix:** the author gives way much less than the text (`flex-shrink: 0.15`) and is held
to 20em (`replies.css`). Seen in Chromium: every quote's author whole.

## BUG-187 — The hint under the composer (Low)

**Steps:** at the bottom of a room, press ↑ to edit your last message. **Actual:** the edit box showed, its "Enter to
save · Esc to cancel" line 28 px below the list's bottom: focusing the box scrolls only the box into view. **Fix:** the
whole message is scrolled into view when editing starts (`startEdit`'s focus in `messages.ts`).

## BUG-188 — The guest's heading (Low)

**Steps:** open the app signed out. **Actual:** "Open Air rooms" in a large bold heading out of line with the rows; the
signed-in sections' headings are small, dim fold buttons, and the guest's heading (which doesn't fold) had none of
their style. **Fix:** `.section-title`, set like the others without the chevron (`rooms.ts`, `room-list.css`).

## BUG-189 — A menu item outside a menu (Low)

**Steps:** open a room's "⋯" menu; run axe. **Actual:** aria-required-parent (critical): the redesign made "Notify of
every message" a `menuitemcheckbox`, but the menu is a disclosure of buttons, not a `role=menu`. **Fix:** a
`role="switch"` button with `aria-checked` (`ui/menu.ts`; `menu.test.ts`). axe clean with the menu open.

## BUG-190 — Focus lost after a menu action (Low)

**Steps:** with the keyboard, open a hidden room's "⋯" and choose Unhide (or Hide room in the header menu). **Actual:**
the focus went to the page's start. Closing the menu redraws its items, so the focused button is gone before the
action runs. **Fix:** the focus goes back to the menu's toggle first, and the room list puts it back when the row moves
(`runItem` in `ui/menu.ts`; `menu.test.ts`).

## BUG-191 — Inter's alternates (Medium)

**Steps:** a room named "qa23-mvu32x1n", a user "user-38x0c69", a message "a->b <- 3x". **Actual:** drawn as
"qa23-mvu32×1n", "user-38×0c69", "a→b ← 3x" on the web and in the app: Inter's contextual alternates (`calt`) turn an
"x" between digits into a multiplication sign and "->" into an arrow. People's names and messages must show as typed
(and as they copy). **Fix:** `font-feature-settings: "calt" 0` on `:root` (`tokens.css`; `tests/unit/build/fonts.test.ts`
checks nothing turns it back on), and `fontFeatureSettings = NO_CALT` on every style of the app's typography
(`Theme.kt`; `UiPortsTest`; ANDROID.md §37). Seen on both: "32x1n" with a plain x.

## BUG-192 — The lock emoji (Low)

**Steps:** open a private collection; attach from one. **Actual:** "🔒 Private" in the collection's line, " 🔒" in the
save dialog and on an attachment's badge, an emoji (an empty box where there is no emoji font, as in the screenshots of
this pass) where the room list and everything else since the redesign use the lock icon. **Fix:** "Private" in words
on the collection page and in the save dialog (the collections chunk is at its budget), the lock icon on the badge
(`attachments.ts`, `collections.css`).

## Checked and fine

- **Server:** concurrent sends, reactions (twelve "on" and three "off" at once leave exactly three people), edits,
  deletes and read marks; the self-hosted fonts are served as `font/woff2`, immutable, and a missing one is a 404 with
  `no-store`. The unread route's fields come in any order (a Go map), not a bug.
- **Web:** the redesigned sidebar, Hidden & archived (count, unhide, the row's menu), the room menu, Room access, search,
  the media grid, the attach menu, live edits and reactions, the to-me card (wrapping at 390 px), Settings, sign-up;
  axe clean on Settings, Jump to, the room with Hidden & archived open and a row menu open, and the dark theme.
- **Android:** the room list (pill, sections and their "+", Hidden & archived open with both parts), the room (to-me
  cards, quotes, reactions, the NEW line, the composer) and the action sheet, light and dark. The app's quotes put the
  author on its own line, so BUG-186 isn't there.
- **Suites after the fixes:** 751 unit and component, 448 integration, the app's unit and Robolectric tests, static checks and
  the build all green; e2e 76/77: `attachments.spec.ts` "the image viewer…" timed out on its last step, Ctrl+click opening
  the image in a new tab (as in pass 24), and failed 3 of 9 runs alone, always there: the new tab not reported, or left on
  about:blank. Driving the same Ctrl+click over CDP couldn't tell a missing tab from one reported late, so it stays a
  suspected harness flake, not a product bug; worth a look on a real browser.
- **Not tested this pass:** the emulator (not started; the screens were seen on Robolectric) and linked instances.

# User report 2026-10-31 — Firefox

Reported by the user from Firefox after the redesign. Reproduced in Playwright's Firefox (and the same in Chromium)
except where noted.

| ID | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-193 | Low | Room (web) | The composer's top line sat 1px above the sidebar foot's: 68px row + its 1px border against a 68px foot | Fixed |
| BUG-194 | Low | Replies (web) | A quote over a reply that starts a group began 6px left of the message's text | Fixed |
| BUG-195 | Medium | Jump to (web) | With many rooms and nothing typed, the list squeezed the field to a sliver at the top of the dialog | Fixed |
| BUG-196 | Low | Room list (web) | Each row's ⋯ menu looked out of place; everything in it is in the room's own menu | Removed |

**BUG-193:** `.composer-row` is 67px (padding 13px on top), so with the border it is 68px like `.side-foot`. The user saw
a bigger difference, which didn't happen here with any default font size, minimum font size or device pixel ratio.
Firefox with classic (non-overlay) scrollbars can make a one-row textarea taller to leave room for a horizontal scrollbar,
so the composer's textarea now has `overflow-x: hidden`. Headless Firefox always uses overlay scrollbars, so that part
is untested. **BUG-194:** the curve is 26px wide (20px on phones, with a −26px margin), so the curve plus the gap make
up the quote's offset. **BUG-195:** the field is `flex: none` and the dialog fits under its 140px top margin.
**BUG-196:** rows in Rooms and Direct messages have no menu; hidden and archived rows keep their one button (Unhide,
else Unarchive for the owner). The "two arrows" on "Jump to latest" is BUG-184, already fixed; an older build or the
service worker's cached copy still shows it until the page reloads.

# Polish pass 2026-11-01

Overnight, unattended (the user: "look at every detail in web and android app and polish. make it pixel perfect"). Every
board in `docs/design-frames/` rendered next to the app at the same size (1440×900 and 390×844 for the web, 411 dp
Robolectric shots for the app), dark and light, and the differences fixed. No new bug numbers: two were bugs, the rest
spacing and styling.

- **Bugs:** Jump to still showed 🔒 and 🌐 as emoji for private and Open Air rooms (now the icon masks, on a tile); the
  guest banner's "Log in" and "sign up" links were flex items, so the banner's 12px gap opened around them mid-sentence.
- **Web:** sidebar spacing (section heads, the top's inset line, the foot), DM avatars 22px, collection rows with a
  tinted tile and an item count; message avatars 36px; the header's members divider; the attach menu's tiles and
  hints; the room menu's hints (Notify) and value (Room access shows the room's visibility); the access dialog
  restyled (head with ×, bordered member card, footer bar), its styles now a lazy stylesheet (`web/styles/access.css`);
  Jump to (field with Esc, 46px rows, tiles, key hints); message search (author avatars, field with its icon, "Show
  older results" pill); the media grid's title ("Media in #room") and × button; the collection page header (tinted
  tile, primary Upload, icon-only delete); profile avatar buttons; selection bar icons (Forward, Delete) and the
  checkbox lined up on a reply-to-you card; the forward dialog's rows; phone room list rows 48px with 15px names.
- **App:** collection tiles with counts, 48 dp rows, no ⋮ on Rooms and DM rows (ANDROID.md §38).
- **Tests changed:** e2e `headerAction` matches an item by the start of its name (a hint or value may follow);
  "Creator" is capitalised; component tests read menu labels without hints; "Add people" without "+".
- **Budgets** raised while the user was asleep, confirmed by them afterwards ("raise budget"): `app.css` 10.60 → 11.05 KB, access chunk 3 → 3.05 KB,
  collections 6.65 → 6.70 KB script and 1.5 → 1.95 KB stylesheet (DESIGN.md §7.7, §13).
- **Harness note:** e2e run without `FONTCONFIG_FILE` fails every login (the browser draws no text and keeps no input
  values); see the dev-container notes.


# QA pass 26 — 150% browser zoom

2026-11-01, user: "test webapp with 150% zoom in browser. is everything works and looks properly?" Browser zoom shrinks
the CSS viewport and raises the pixel ratio, so the built app was driven in Chromium at the viewports 150% leaves on
common screens: 1280×640 (1920×1080 window), 960×540 (1440×900), 911×452 (1366×768), 853×400 at ratio 2.25 (a
1080p laptop already at 150% system scaling) and 683×450 (a small window: the phone layout, with a mouse). Light and
dark; the room, message toolbar, edit, delete, reply, forward, selection, reactions and the emoji picker, the room
menu, Room access, Jump to, search, the media grid and viewer, collections, Hidden & archived, DMs, Settings, login and
the guest view. Nothing ran off screen; tall dialogs (Room access, media, forward) scroll inside their head and foot.
Note for the harness: a bare headless shell reports `hover: none`, so the hover toolbar never shows; start it with
Playwright's `--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4`.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-197 | Low | Editing (web) | Editing a message that wraps opened a one-line edit box with the rest scrolled out of sight | Fixed |
| BUG-198 | Low | Emoji picker (web) | With space-taking (classic) scrollbars the picker scrolled sideways by a pixel and showed a horizontal scrollbar | Fixed |
| BUG-199 | Low | Collections (web) | In a pane under ~640px the header's buttons squeezed the name to "Moodb/oard" and the line under it to three lines | Fixed |
| BUG-200 | Low | Collections (web) | On a phone "← Rooms" broke over two lines (it took the room header's 44px icon-button width) | Fixed |

**BUG-197:** the box got `rows` from its newlines only; it is now sized with `fitRows` (wrapped lines too) when it
opens and when a redraw replaces it (`views/room/messages.ts`). **BUG-198:** the grid's columns are `1fr` (they share
what the scrollbar leaves) and the scroller hides sideways overflow. **BUG-199:** the collection page is a size
container; below 40rem the buttons take a row of their own under the tile and name. **BUG-200:** the back link is the
same arrow icon as a room's and Settings' (DESIGN.md §31 updated). `collCss` 1.94/1.95 KB after dropping two
`justify-content` rules that never applied. Not a bug: a private collection tile's first thumbnail request is a 404 and
retries with a fresh file token by design.

# QA pass 27 — web, after the speed pass

2026-11-03, user: "test web app heavily. list all bugs. then fix them. raise budgets if needed". The built app on a
seeded server (8 people, 7 rooms, a 400-message room, DMs, collections), driven in Chromium by scripts, with a second
user writing through the API; the same day's speed pass (rooms kept after you leave them, read tracking by what is on
screen, prefetch on hover/press, ETag pages, delegated message listeners, lazy author menus, the lazy emoji picker) got
most of the attention. All three e2e suites ran too (Chromium, and Firefox and WebKit locally).

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-201 | Low | Tooling (server) | `npm run typecheck` (so `npm run check`) failed on the clean tree: two JSDoc types in `lib/http.js` and `lib/lists.js` | Fixed |
| BUG-202 | Low | Jump to (web) | The picked row's note ("Archived", a collection's owner) was 4.4:1 on the row's tint in the light theme | Fixed |
| BUG-203 | Low | Settings (web) | After a rename the Session card still said "Signed in as" the old name | Fixed |
| BUG-204 | Low | Room list (web) | A collection holding one item was read out as "1 items" | Fixed |
| BUG-205 | Medium | Jump to (web) | Typed right after Ctrl+K while the dialog's chunk loaded, the text went into the composer, and Enter sent it to the room | Fixed |
| BUG-206 | Low-Medium | Server | The `Link` header was read once per JS runtime: after a new build was put in place without a restart (README's rsync of `pb_public/`), every page preloaded the last build's script and stylesheet (404s once they're gone) | Fixed |

**BUG-201:** `links` is typed, and `tagged()` takes what `findRecordsByFilter` returns. **BUG-202:** the note is
`--muted` on the picked row (4.84:1); the two `.switcher small` rules are one, so `app.css` stays at 11.04 KB.
**BUG-203:** the line is redrawn when the user changes (here or in another tab). **BUG-205:** `jump.ts` holds the keys
typed while the chunk loads (a capture listener on the document) and puts them in the field once it shows; Enter does
nothing meanwhile, Escape gives the dialog up and lets later keys through (DESIGN.md §32). With a 300 ms chunk the whole
query used to land in the composer. **BUG-206:** `preloads()` reads index.html again when its modification time
changes (PERF.md §5). The Android app has neither BUG-203 (no such line) nor BUG-204 (its counts say "1 item").

**Checked and fine**
- **Rooms kept after you leave them:** messages, edits, deletes and reactions that come while a room is parked show
  when you go back; a burst of 30 while away lands at the first new one under the New line, the badge counting down as
  they come into view; drafts, search, selection and scroll position stay; reply, edit, react, forward and delete work
  in a room put back; a room you lose access to while parked says it doesn't exist, not its old copy; a real disconnect
  (the server stopped, 60 messages written meanwhile) is filled in order with no duplicates; random clicking through 8
  rooms (72 clicks) and Back/Forward spam always left one room, matching the URL and the sidebar; desktop ↔ phone
  resizes keep the list pinned.
- **Read tracking:** a background tab reads nothing (title and badge count up) until it is visible; opening at the
  first unread reads only what is on screen; history paging back to the first of 400 messages.
- **Prefetch and pages:** a hinted page followed by a new message shows the message; a slow open with a message sent
  meanwhile shows it; the room route refuses unknown kinds (`constructor`, `__proto__`) and missing cursors, clamps
  `limit`, answers `If-None-Match` lists, and a weak or bare tag with the whole page; guests get no messages of a room
  they can't read, tag or not.
- **Elsewhere:** composer (Shift+Enter, Up to edit, Ctrl+Up/Down replies, over-limit text, unbroken 2000-character
  words and long links at 390 px), edit edge cases (unchanged sends nothing, blank and over-long are refused),
  creating rooms (duplicate name refused) and DMs, archive/unarchive, hide/unhide, author menus by mouse and keyboard,
  focus after every way of switching rooms, guest links to rooms and collections they can't see, password and name
  errors in Settings. axe (WCAG 2.1 AA): room, room menu, media, search, Settings, a collection, Jump to, guest home
  and room, login and sign-up, light and dark, 1280 and 390 px wide: only BUG-202.
- **Suites after the fixes:** `npm run check` green (typecheck, lint, 759 unit and component, 453 integration, build:
  JS 48.10/49.75 KB, CSS 11.04/11.05 KB, no budget raised). E2E Chromium 78 passed, 1 skipped. Locally, Firefox 74
  passed and WebKit 72; the failures were the known local-only media specs (Firefox's video poster, WebKit's audio: no
  codecs here), Firefox `signup.spec.ts` once (5 of 6 alone: Playwright's Firefox missing a pushState now and then), and
  WebKit `room_access.spec.ts:26`, which takes ~17 s of its 30 s alone and timed out under parallel load (4 of 4 run
  one at a time).

# QA pass 28 — server, web and Android, after collection previews and swipe to accounts

2026-11-03, user: "collection icons in android app should not just be blank squares, but preview media in collections
(like 4 of the first ones) … also left swipe on the room list should open account switch view. after you're done, test
everything heavily (server, web app, android app), list all bugs, fix them. raise budgets if needed. also bump android
app version." Built first (ANDROID.md §44, DESIGN.md §31.2: `preview` on `GET /api/chat/collections`), then tested:
the server's suites and new probes, the web's suites and scripted runs, the app's Robolectric suite and the debug build
(0.1.2) on the API 28 emulator against a seeded server with collections (pictures, a video) and an anonymous room.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-207 | Low-Medium | Server, collections | A video item's poster, made by the media worker after the save, never reached the room list: nothing about the collection changed, so the app's tile showed a dark ▶ quarter until something else did | Fixed |
| BUG-208 | Medium | Android, collections | An item's picture (`ItemPicture`) took the file token only if one was already fetched: shown before any other screen had asked for one (the room list's tiles right after launch), protected items answered 404 and stayed blank | Fixed |
| BUG-209 | Low | Android, room list | Scrolled up, rows showed through the status bar and around the search pill: the top bar was transparent outside the pill | Fixed |

**BUG-207:** the media worker (`lib/media.js` `itemThumbs`) and a save that copies a poster along (`saveItem`) now save
the item's collection again, unchanged (`posterReady`): its realtime update reaches the owner and its followers, and the
app's list asks again. `collections.test.ts` checks the event and the preview's `poster` (it failed without the fix).
**BUG-208:** `ItemPicture` waits for `tokens.ensure()` (null until then; a guest's "" still loads public items), as the
viewer does. Found on Robolectric: the tiles stayed blank with a 404 on every thumbnail. **BUG-209:** the top bar has
the list's background from the top of the screen.

Before it shipped, the preview query itself was fixed: SQLite planned it as a scan of every item with the subquery run
for each; `CROSS JOIN` makes it walk the given collections and seek `(collection, created)`, and a plan test holds that.

**Checked and fine**
- **Previews on the device:** one item fills the tile, two to four share it newest first, a video shows its poster
  with ▶ (once BUG-207 was fixed), the lock and "1 new" read over pictures; Bob adding to a followed collection and
  Alice removing three items both redrew the tiles live; a tile still opens its page, in the same order.
- **Swipe left:** opens Accounts on the device (slow `input swipe`; quick ones land as taps on TCG, as before) and in
  `UiAccountsTest`, where a short drag springs back and a swipe right on Accounts goes back to the rooms.
- **Anonymous rooms (made this morning, server-only):** on the device and in Chromium others' messages show as the room,
  grouped, with no author menu; Alice's own stay hers; a live message from Bob arrives as the room. The reaction and
  forward routes answer through enrich, so they hide the author too.
- **Version:** the debug build on the emulator reports 0.1.2 (versionCode 3).
- **Suites:** typecheck, lint, 759 unit and component tests, 467 integration tests, then `collections.test.ts` again
  after the fixes (25 of 25, the video ones with ffmpeg),
  build within every budget (no web code changed). Android: 163 tests, release APK 3.46 MB of 6. E2E Chromium 77 passed,
  1 skipped, and `attachments.spec.ts:184` failed: in this container Chromium's browser process segfaults
  (`SEGV_MAPERR`, seen with `DEBUG=pw:browser`) when Ctrl+click opens the image in a new tab, about 1 run in 3 even
  alone. That's the environment, not the app (the same spec was flaky in pass 27's notes).

# QA pass 29 — moderators

2026-11-03, user: "test this feature heavily. list all bugs. fix them. raise budget if needed", about moderators
(DESIGN.md §36, ANDROID.md §45), built earlier the same day. The checks:
- server probes for every rule and route;
- a new Chromium e2e spec, `moderators.spec.ts`: two to three browsers each, including a banned user's open tab, run
  three times over;
- component tests;
- Robolectric tests against a real server.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-210 | High | Web, Android | A banned user's open tab or app stayed signed in. The ban closed their live connection, but it reconnected as a guest and the room list reloaded with a guest's view. Nothing signed them out until a write, a renewal (hours) or the tab coming back | Fixed |
| BUG-211 | Medium | Server | A banned user logging in was told "The request doesn't satisfy the collection requirements to authenticate." | Fixed |
| BUG-212 | Medium | Web, Android | A moderator deleting their own message in a room where they can't post (only some people post) failed and the message came back. The clients sent their own messages through the records API, whose rule wants posting rights | Fixed |
| BUG-213 | Medium | Web, Android | A moderator opening a public room's access in someone else's room saw its creator as "Unknown": the creator is expanded only as a member, and before moderators the creator was always the viewer | Fixed |
| BUG-214 | Low | Web, Android | Making someone else's room private, a moderator read "Only you and the people you add will see this room"; its creator keeps it too | Fixed |
| BUG-215 | Low | Server | A moderator couldn't unban someone a superuser had banned if that person was a moderator, from a linked instance or a stand-in: the ban route's checks applied to unbanning too | Fixed |
| BUG-216 | Low | Server | With the Telegram bridge off, its stand-ins could be banned (the check asked the bridge's module, loaded only while it is on) | Fixed |
| BUG-217 | Low | Web, Android | In a copy of another instance's room, a moderator was offered *Delete* on that instance's people's messages, which the server refuses (their home moderates them) | Fixed |
| BUG-218 | Low | Server | A moderator could delete service messages (the app's own lines) through `POST /api/chat/delete`; nobody else can | Fixed |

**BUG-210:** both clients now check the session again whenever the live connection comes back (web `app.ts`
`api.onConnect` → `renewal.renew()`; Android `ChirkleServices` collects `api.connects` → `checkSession()`). The ban's
refreshed token key makes that check answer 401, and the client logs out. This also catches sessions revoked
elsewhere (a password change) sooner. With either fix taken out, its test failed (`moderators.spec.ts` "bans an
author", `UiModeratorsTest` "a banned user's open app is signed out").

**BUG-211:** `lib/moderation.js` `refuseBanned` answers 403 "This account is banned." It does so for a password login
only once the password checks out, so a stranger learns nothing; a wrong password still gets "Failed to
authenticate." OAuth2 sign-ins get the same answer.

**BUG-212:** an own message goes through the records API only while you can post; otherwise it goes to the delete
route.

**BUG-213:** before opening the dialog for someone else's room, the web looks the creator up (`usersById`) and passes
them in as an expanded member. That changes nothing that is saved. The app's access screen does the same in a
`LaunchedEffect`.

**BUG-214:** the warning now says "Only its creator and the people added will see this room" to anyone but the
creator.

**BUG-215:** only *banning* refuses moderators, other instances' people and stand-ins.

**BUG-216:** `isStandIn` reads `tg_people` itself.

**BUG-217:** `deletable` leaves out a mirror's remote authors (`shared.home` and `expand.author.instance`).

**BUG-218:** the route refuses service messages ("Service messages can't be deleted.").

The access dialog's script went from 3.05 KB to 3.08 KB with BUG-213 and BUG-214: its budget is raised to 3.10 KB, the
user's call ("raise budget if needed").

**Checked and fine**
- **Rules:**
  - a moderator can't rename a room, even with a `name+` modifier;
  - they can't set `anonymous`, `shared` or `kind`;
  - they can't touch DMs, and can't delete in archived rooms, DMs or private rooms they aren't in;
  - their powers end with the flag, or with a ban;
  - a moderator who makes a room private through the API without themselves loses it, as the creator would (the
    clients start them in the list).
- **Live deletes:** a moderator's deletes, one or several selected, reach other open tabs at once.
- **Ban and unban:** the menu offers Ban or Unban as the user now is, and unbanning lets them log in again.
- **Others:** someone who isn't a moderator gets no Ban, no Delete on others' messages and no access settings.
- **Linked instances:** a home moderator's delete of a remote member's message goes to the mirrors like a superuser's
  (`applyDelete` takes the home's word). A mirror's room settings stay its superusers' alone.

**Suites:**
- typecheck and lint;
- 767 unit and component tests;
- 484 integration tests;
- E2E Chromium: the moderator, room access, archive, session, reconnect, edit, forward, linked and a11y specs, 19 of
  19, and the moderator spec 12 of 12 when run three times over;
- the build is within every budget (`app.js` 48.62 KB).
- Android: all 168 tests pass. In the first full run `UiFeaturesTest` "hiding a room" timed out under load. It passed
  alone twice and in the full rerun.

# QA pass 30 — shared files, no file tokens

2026-11-04, user: "go ahead. also change apps to remove token from url. bump android version. after you're done test
apps and server heavily. list all bugs. fix them", about shared files (DESIGN.md §37, ANDROID.md §47). The checks:
- the whole integration suite, with the token and access tests rewritten for access by URL;
- new tests: the migration down and up, locally and in S3;
- hand probes of every way a client could name a file it doesn't have;
- a concurrency stress run of saves, unsaves, attaches, forwards and deletes, then the refs checked against every
  name in the database and every folder in storage;
- component tests, Chromium e2e and the Android tests against a real server.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-219 | High | Server | A message with 10 files of 20 MB was refused (413). PocketBase holds a create's body to its fields' sizes, and `files`, now JSON, was small | Fixed |
| BUG-220 | Medium | Server | New images lost their shape (`file_dims` came back `{}`): a JSON field's `get` gives raw bytes | Fixed |
| BUG-221 | High | Server | An edit could change a message's files (`files-`, `files+`, an upload): the field no longer refused it once JSON | Fixed |
| BUG-222 | Medium | Server, Android | Pages with `files=1` (the viewer's paging, §17.7) listed every message: `files:length` means nothing on a JSON field | Fixed |
| BUG-223 | High | Server | Deleting one message (or item, or collection) twice at once unlinked its files twice: a file was deleted while a collection item still named it, and the item showed nothing | Fixed |
| BUG-224 | Low | Server | Saving to a collection while the message was being deleted could give the item a file just deleted (found reading the code; not reproduced) | Fixed |
| BUG-225 | High | Server | The migration copied every stored file at startup: on chat.th61.com (S3) the site was down about 5 minutes for 259 messages with files, and a restart meanwhile began again (found deploying) | Fixed |

**BUG-219:** `messages.files` has `maxSize` 10 × 20 MB, so the body limit fits the most a message may carry. Each file
is still held to 20 MB (`files.fromUploads`). Test: `messages.files.test.ts` (10 files of 20 MB).

**BUG-220:** `setMessageFiles` reads `dims` with `getString` and parses it.

**BUG-221:** `beforeMessageUpdateRequest` refuses uploads and any of `files`, `+files`, `files+`, `files-` in the
body ("Attachments can't be changed.").

**BUG-222:** the route filters `files != "[]"` (every message has at least `[]`). The app's records API filter, for
servers from before the routes, had the same fault on a server with this schema. It is now
`(files:length > 0 && files != "[]")`, which was checked against both schemas (a server migrated down and one up).
Tests: `lists.test.ts`, `LegacyServerTest`, `LegacyPagesTest`.

**BUG-223:** the stress run left two items naming files that were gone. Two `deleted: true` updates of one message
had both loaded it with its files, and both unlinked them. What is unlinked is now read in the save's transaction
(`files.namedBy`): nothing for a message deleted already or a record that is gone. The same applies to items and
messages deleted outright. Test: `collections.test.ts` (8 deletes at once, then items and collections). The stress run
then left refs equal to the names in the database, 4 runs of 120 operations, with no folder in storage without a row.

**BUG-224:** `addItem` finds the file again in its transaction, and answers 404 if it is gone.

**BUG-225:** the migration changes only the database. Each row's `src` says where its file still is; it is served from
there, and the media worker moves it in the background (DESIGN.md §37.5). `1760000042_files_src.js` adds `src` where the
earlier version ran. Tests: `media.test.ts`, `media.s3.test.ts`.

**Checked and fine**
- **Claims:** a client can't make a message or item name a file it doesn't have:
  - JSON `files` and form `files` with a stored name are ignored;
  - `files+` is ignored too;
  - edits are refused;
  - a `file_names` edit is put back;
  - `collection_items` and `files` refuse records API writes and reads;
  - `/api/files/files/…` is 404;
  - a stored name under another message's URL is 404.
- **URLs:**
  - the original name, or another suffix, is 404;
  - an attachment opens through a forward's own id or the original's;
  - a deleted message's URL is 404 while an item keeps the file;
  - a `?token=` from an old page or app changes nothing.
- **Storage:** with S3 a deleted file leaves the bucket a moment after the answer (PocketBase deletes in the
  background). The migration moves files within the bucket, merges a saved copy into its message's file, and the
  media worker removes the old folders.
- **Android:** 0.1.4 asks a server once whether it wants tokens. This one answers 403 for `files`, an older one 404.
  0.1.2 and 0.1.3 still get tokens from `/api/files/token`, which are ignored.

**Suites:**
- typecheck, lint and the HTML sinks check;
- 761 unit and component tests;
- 490 integration tests, the S3 ones included;
- E2E Chromium: 82 of 83 pass. The image viewer's final Ctrl-click to a new tab is the flake known since 2026-11-03
  (1 in 4 alone, also before these changes); the attachments and PWA specs pass twice over apart from it;
- the build is within every budget: `app.js` 48.10 KB, down from 48.6 KB without the token cache.
- Android: all 175 tests pass, and the release build works. Two failures in the first full run:
  - `RoomScenariosTest` hit a load flake: it passed alone and in the rerun, and 300 concurrent sends to a server all
    answered 200;
  - `UiCollectionsTest` expected *Saved in* without the collection the item was opened from. That collection has the
    file now (§37.1), so the test was updated.

## BUG-226 (2026-11-04, user report)

| ID | Severity | Area | Problem | Status |
|---|---|---|---|---|
| BUG-226 | High | Android | The app sometimes crashed when switching accounts | Fixed |

**BUG-226:** `ChirkleApi.send` and the `subscribe*` calls caught every `Exception` and rethrew it as `ApiError`,
including `CancellationException`. Switching accounts cancels the old account's scope, so a request in flight at that
moment came back as `ApiError(status 0)` inside a cancelled coroutine. Coroutines hand such an exception to the uncaught
handler, which ends the app. It only happened when a request was in flight at that moment, which is why the crash was
intermittent. `toApiError()` now rethrows a cancellation instead of wrapping it. Test: `UiAccountsTest` (switching
accounts while requests are in flight), which failed every run before the fix.

# QA pass 31 — server, web and Android

2026-11-05, user: "test server, web app and android app heavily, list all bugs. then fix them. raise budgets if
needed." The checks:
- every suite first, on the unchanged tree: typecheck, lint, 761 unit and component tests, 485 integration tests,
  the build, E2E Chromium (82 passed, 1 skipped) and the Android tests;
- anonymous rooms probed for leaks: back-relation expands from rooms and messages (`messages_via_room`,
  `messages_via_reply_to`), nested expands, `fields`, an upper-case `AUTHOR` filter, the list routes and the media grid;
- 1,886 requests with odd parameters (empty, huge, negative, NUL, quotes, paths, wrong JSON types) to every custom
  route, signed in and as a guest;
- 200 sign-ups at once, 40 at a time;
- the web app driven in Chromium at 1280 and 390 px wide, light and dark, as a member and as a moderator, with axe
  run on the moderator's menus, the collections, Settings and an anonymous room;
- Android screens (Robolectric shots) of an anonymous room and a moderator's message sheet.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-227 | Medium | Web | An author's menu on the last messages opened under the composer: a moderator's *Ban…* was hidden there | Fixed |
| BUG-228 | Low | Web | A room opened from a link, Jump to or Back could be far down the sidebar, its row out of sight | Fixed |
| BUG-229 | Low | Web (a11y) | A collection's month headings were `h3` under the page's `h1` (axe: heading-order) | Fixed |
| BUG-230 | Medium | Web, Android | A moderator couldn't ban someone who takes no DMs: their name had no menu on the web, and the app's sheet had no Ban | Fixed |

**BUG-227:** `ui/menu.ts` `place()` opens a menu upwards (`.up`) when its items would run past the bottom of the
nearest scrolling box (the message list ends at the composer) and there is more room above. It is placed again when
its items change (Ban arrives once the ban state is known) or a confirm step shows.

**BUG-228:** `views/rooms.ts` `reveal()` scrolls the sidebar once when the open room or collection changes, just enough
to show its row. A row not listed yet, or out of sight (a folded section, the narrow layout's room page), is tried
again on the next render.

**BUG-229:** month headings on a collection's page are `h2` (the media dialog's stay `h3`, under its `h2` title).

**BUG-230:** both clients hid the name's menu (web) or the Ban item (app) for anyone with `no_dms`, which covers Telegram
stand-ins and also people who turned DMs off. A moderator now gets a menu with Ban alone for such a person (no
*Message*). For a Telegram stand-in the server still refuses and says why ("Only people who sign in here can be banned.").
Tests: `tests/component/views/room/moderators.test.ts`, `UiModeratorsTest`.

`app.css` went from 11.04 KB to 11.05 KB with BUG-227 and was then over its 11.05 KB budget. The budget is raised to
11.15 KB (the user's call: "raise budgets if needed").

**Checked and fine**
- **Anonymous rooms:** messages reached through any expand, filter or route show the room as their author. A
  moderator's author menu and the app's sheet offer no Ban on the room stand-in.
- **Robustness:** no route answered 5xx to the odd parameters, and the server log shows only the expected refusals.
  All 200 concurrent sign-ups succeeded.
- **Shared files:** a file being moved by the media worker while it is deleted is cleaned up (`move` checks the row
  in its transaction).

**Suites:**
- typecheck, lint and the HTML sinks check;
- 762 unit and component tests;
- E2E Chromium: 82 passed, 1 skipped, in the full run with every fix. A first run with the fixes failed two collections specs: the code that drops an
  emptied month still looked for `H3`. Fixed, and the spec passes 5 of 5.
- the build is within every budget: `app.js` 48.37 KB, `app.css` 11.05/11.15 KB.
- Android, all 177 tests:
  - in two full runs, `ServicesTest` "a live reply to a message beyond the window" (waiting 10 s for the room) and
    `CollectionsTest` (a sign-up's login hit network trouble, status 0) each failed once;
  - each passed alone (the first 3 of 3), and the `core:data` suite then passed twice in a row in full;
  - the 200 concurrent sign-ups above didn't reproduce the second.

# QA pass 32 — a UI/UX review of the web and the app

2026-11-06, user: "investigate ui/ux defects in web and android app. list them", then "fix all defects". The web
app was driven in headless Chromium at 1280, 390 and 320 px, light and dark, signed in and as a guest, with long
room and person names, long words and URLs, right-to-left text and blank lines, and axe run on the main screens. The
app was looked at in Robolectric screenshots at 411dp, 360dp, 320dp (dark) and font scale 1.5.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-231 | Medium | Web | A long room name widened the sidebar (280 → 454 px) for everyone who could see the room | Fixed |
| BUG-232 | Low | Android | Under ~330dp the message sheet's "Add reaction" (+) was squeezed to nothing | Fixed |
| BUG-233 | Low | Android | No "Jump to beginning" in the room menu (the web has it; PARITY.md didn't say) | Fixed |
| BUG-234 | Low | Web | On a phone the selection bar's Cancel wrapped onto a line of its own | Fixed |
| BUG-235 | Low | Web | On a phone a message's delete confirmation wrapped Cancel onto a line of its own | Fixed |
| BUG-236 | Low | Web | The composer's placeholder was cut off mid-word for a long room or person name | Fixed |
| BUG-237 | Low | Web | The collection dialogs had a text "×" close, a plain checkbox and a quiet Create, unlike the others | Fixed |
| BUG-238 | Low | Web | On a phone Settings › Appearance squeezed its hint into a five-line column | Fixed |
| BUG-239 | Low | Web | The login page's top bar repeated Log in and Sign up, the page's own tabs | Fixed |
| BUG-240 | Low | Web (a11y) | A phone's home (the room list) had no level-one heading (axe: page-has-heading-one) | Fixed |
| BUG-241 | Low | Android | Profile: a "Display name" heading over a field labelled "Display name" | Fixed |

**BUG-231:** `.sidebar` is `flex: 0 0 280px`, but a flex item's minimum width is its content's, so a row's name never
got its "…". `min-width: 0` on it. E2E: `smoke.spec.ts`.

**BUG-232, 233, 241:** ANDROID.md §50.

**BUG-234, 235:** the buttons are in one `.bar-actions` group, so a narrow screen wraps them together under the count
or the question. Under 400 px the selection bar's buttons drop their icons, and the count and buttons fit one line at
390 px. E2E: `mobile.spec.ts`.

**BUG-236:** browsers ignore `text-overflow` on a textarea's placeholder. `composer.ts` measures it with a canvas, in
the textarea's font, and cuts it with "…" to the box, again when the box is resized. The font comes from the longhands:
the `font` shorthand reads "" while `font-feature-settings` is set (BUG-191). E2E: `mobile.spec.ts`.

**BUG-237:** the close button is the icon others have (New collection, Save to collection, the picker), Create is
primary, and Public is a switch styled like Settings' (`input.switch`). A segmented Private/Public choice, like New
room's, would have put the collections chunk over its budget.

**BUG-238:** under 480 px Auto / Light / Dark goes under the hint.

**BUG-239:** the app bar's Log in and Sign up are hidden on the login page.

**BUG-240:** on a phone the home's pane is clipped out of sight instead of `display: none`, so its "Welcome" stays
the page's `h1`; its text (a guest's links) is still hidden.

Not changed: runs of blank lines in a message keep their height on both clients (people may mean them).

**Suites:**
- typecheck, lint (only the warnings from before) and the HTML sinks check;
- 762 unit and component tests;
- E2E Chromium: 83 passed, 1 skipped, 1 failed: `attachments.spec.ts:186` at its Ctrl-click (a new tab), the
  container's known Chromium flake there (QA pass 28). Alone it passed 2 of 3, failing at the same line.
- the build is within every budget: `app.js` 48.58 KB, `app.css` 11.15/11.15 KB (no room left), the collections chunk
  6.72/6.75 KB and 1.98/2.00 KB;
- Android: all 179 tests (2 new).

# QA pass 33 — media on the web and the app

2026-11-07, user: "test app heavily. list all bugs. like play icon on videos in media grid. fix all bugs. raise budget
if needed." The web app was driven in headless Chromium (1280 px, 390 px and 360 px, light and dark) against a copy of
the emulator's seeded server with a room of images, videos (wide, tall, one ffmpeg can't read), albums of three and
six, forwards and a collection of them; deletes and forwards' originals were removed from another client while the
grid, the viewer and a collection page were open. The app ran on the API 28 emulator (a fresh debug build) until
software video decoding stalled it, then in Robolectric screenshots at 360dp.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-242 | Medium | Web | Videos' play marks were the "▶" character (an emoji on Apple, Android and Windows), and differed by place: a round badge in the room, a small pill in a corner of the media grid, a bare grey glyph on collection pages and in the picker, hard to see on posters | Fixed |
| BUG-243 | Low | Web | Keys typed just after clicking Search, while its chunk loaded, were lost ("the" came out as "" on a desktop, "e" on a phone) | Fixed |
| BUG-244 | Medium | Web, Android | The media grid kept the tiles of a message deleted while it was open (or of a forward whose original was); opened, one said "Couldn't load image" (a 404) | Fixed |
| BUG-245 | Low | Android | Jump to didn't find collections; the web's does (DESIGN.md §32) | Fixed |
| BUG-246 | Low | Web | On a phone a collection page's Delete wrapped onto a line of its own (390 px), Make public too (360 px), and the grid wasn't in line with the header | Fixed |
| BUG-247 | Medium | Android | A message with four or more images or videos was one row: on a 360–411dp phone its last tiles and their "+N" were off screen | Fixed |
| BUG-248 | Low | Android | A private collection's lock, on its tile in the room list, covered the last quarter's play badge | Fixed |
| BUG-249 | Medium | Web | A video attached from a collection before it had a poster was sent as a file's chip that became a 240 px tile once sent: the room was left 140 px above its bottom, "Jump to latest" showing, the message half hidden | Fixed |

**BUG-242:** `.att-play` (attachments.css) is now the one play badge: a dark disc, at most 40% of the tile, with a
triangle drawn by a mask (the app's `ChirkleIcons.Play` path), centred on the room's tiles, the media grid's, the
collection page's and the picker's; the span is empty. media.css and collections.css lost their own `span` rules.
Component: `media.test.ts` (the grid's video tile has `.att-play`, no text).

**BUG-243:** `openSearch()` (room.ts) holds the printable keys and Backspace typed while the chunk loads, as Jump to
does (BUG-205), and puts them in the field once it shows.

**BUG-244:** the grid takes a `follow` callback as the viewer does: the room view tells it of every message event
while it is open, and a message's tiles whose files it no longer has (deleted, gone, a forward emptied) go, with a
month heading left empty, and "No photos or videos here yet." when none are left. The app's `MediaScreen` subscribes to
the room's messages the same way (ANDROID.md §54). Component: `media.test.ts`; Android: `UiPortsTest`.

**BUG-245, 247, 248:** ANDROID.md §54.

**BUG-249:** a message on its way shows a collection's video with no poster as a plain tile with the play badge, the
same height as the tile it becomes, so nothing moves once it is sent (attachments are drawn at a fixed height for
that reason; the room only follows the list's own size, not its content's). The app already drew a dark tile. E2E:
`collections.spec.ts` (fails without the fix).

**BUG-246:** under 720 px Delete (only its icon) sits by the back arrow at the header's top right, the other buttons
are 12 px narrower, and the grid has the header's 16 px sides. The collections stylesheet went from 1.97 KB to 2.01
KB: its budget was raised from 2 KB to 2.05 KB (DESIGN.md §7.7, the user's "raise budget if needed").

## Checked and fine

- The Android media grid's wide posters looked like tiles with rounded corners: they are the test video's own circle,
  centre-cropped.
- Videos sent from the web show their first frame until the server's poster is made (the poster's 404 meanwhile is
  expected); a video ffmpeg can't read is a plain tile with the badge in the grid and on collections, and "Couldn't
  load video" in the room.
- A collection page drops an item removed elsewhere, live; emoji by name (":fi", arrows, Enter) works.
- The emulator logged out an account whose session the copied server didn't accept: the right thing (no app bug).
- Video playback on the TCG emulator: a black viewer and a stalled guest (software decoding). Environment, not the app.

## Tests

- Unit and component: 782 passed (2 new cases in `media.test.ts`). One run of three failed `app.test.ts` "a refused
  change with a good session … checks at most every 30 s" under load; alone it passed 4 of 4 (no change there).
- E2E Chromium: `media`, `collections` (1 new, BUG-249: fails without the fix), `attachments`, `search`, `mobile`: 26
  passed, 1 skipped (by design); `a11y`, `theme`, `smoke`, `forward`, `switcher`: 10 passed.
- Android: all unit and Robolectric tests (2 new: `UiPortsTest`, `JumpTest`). `ServicesTest` "a private room you are
  taken out of is kept empty" timed out once while e2e ran beside it; alone it passed.
- Server: no change, integration tests not rerun.
- Build: every budget met: `app.js` 49.04/49.75 KB, `app.css` 11.04/11.25 KB, collections 6.72/6.75 KB and
  2.01/2.05 KB (raised), media 1.87/3 KB and 0.71/1 KB.

## BUG-250 (2026-11-09, user report)

| ID | Severity | Area | Problem | Status |
|---|---|---|---|---|
| BUG-250 | High | Server | autism.th61.com was slow at about 20% CPU: room pages took 0.2–0.6 s, then 6–46 s in bursts; 8 opened at once took 10–34 s each, while `/api/health` and the other routes stayed at about 140 ms | Fixed |

**BUG-250:** four router middlewares in `main.pb.js` had JS handlers (headers, the body limit, the anonymous rooms'
probe check, files). PocketBase runs a JS handler in a runtime from its pool (`--hooksPool=100`), and a middleware keeps
it until `e.next()` returns, which is the whole request. So each open realtime connection held 4 runtimes for as long
as it stayed open, and each file on its way from S3 (0.3–1 s, more when 10–20 load at once) held 4 too. Room pages
enrich each message with a JS hook, one runtime per call: with the pool taken, each call made a new runtime (PERF.md
§2.1). Locally, 25 open realtime connections were enough: a page went from 23 to 87 ms with nothing else running.
Fixed by having no JS router middleware (PERF.md §6): the headers are set by the routes that serve pages, PocketBase's
own limit sizes each create and update by the collection's fields (DESIGN.md §17.1), the probe check is in the record
request hooks and the routes that enrich, and messages' and items' files have routes of their own. With 120 realtime
connections open a page is 23 ms, as with none. Tests: `tests/unit/build/hooks.test.ts` (no `routerUse` with a JS
handler), `anonymous.test.ts` (the probe check on an auth refresh, an update and our lists; it ran on every request
before), `messages.files.test.ts` (an avatar over the users route's limit is a 413). Files are served by collection
name only, as the apps and DESIGN.md §37.2 have them: `/api/files/{collection id}/…` (the PocketBase SDK's
`files.getURL`) is a 404 for messages' and items' files now, and tests build names (`helpers.ts` `byName`).

# QA pass 34 — mentions, handles and the lazy pages

2026-11-10, user: "test app heavily. list all bugs. then fix them". The day's new code got the most attention: handles,
mentions and Mentions & replies (DESIGN.md §41, ANDROID.md §60) and the pages moved into lazy chunks (profile, login,
the forward picker, people search). The server was driven over its API on a copy of the emulator's seeded data (mentions
and replies made, edited out, deleted, forwarded, reacted to and taken back; anonymous and private rooms; inbox paging,
`inbox/seen` with bad dates; `mentionable` with `%`, `_`, `@`, long queries and rooms you can't see; handles set to
reserved, taken, upper-case, accented and short ones; sign-ups with Cyrillic, Greek, Polish, Nordic, Turkish, Chinese
and Arabic names). The web ran in headless Chromium (1280 px, 390 px and 360 px, light and dark) with a second user
acting live, and with chunk loads slowed by 1.5 s. The app ran in Robolectric screenshots at 360dp, also 380dp high
(a phone with its keyboard up).

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-251 | Low | Web | On a phone each Mentions & replies row was one line cut with "…": the room's name ("#gene…", "reacted ❤ to your messa…") and the time didn't show | Fixed |
| BUG-252 | Low | Web | Keys typed just after New message, while the people search's chunk loaded, were lost (the search came up empty) | Fixed |
| BUG-253 | Medium | Android | The "@" list grew to eight rows over the field: on a phone with its keyboard up it took the screen, the top bar and the message list went and the text field and Send were squashed to a line | Fixed |
| BUG-254 | Low | Web, Android | A row taken away while Mentions & replies was open (its message deleted, the mention edited out, the reaction taken back) stayed, leading to a message that isn't there | Fixed |
| BUG-255 | Low | Server | A handle made from a name dropped letters Unicode doesn't decompose: "Łukasz Ćwik" got `ukasz_cwik`, "Ø Æ" and Greek names `user2`, `user3`… | Fixed |
| BUG-256 | Low | Server | The migration that gave everyone a handle didn't skip the reserved ones: an account named All, Here, Room… got `all`, `here`, `room`, so "@all" mentioned that one person | Fixed |

**BUG-251:** the row's first line (who, what, where, when) wraps; the time doesn't break. The quote and the message stay
one line. (The app's rows already wrapped.)

**BUG-252:** `holdKeys()` (dom.ts) keeps printable keys and Backspace typed while a chunk loads and `typeInto()` puts
them in the field once it shows, as the room's search did (BUG-243, now using it too). New message holds them from the
press until the search shows, or until it is closed. Component: `rooms.test.ts`.

**BUG-253:** `People` (Composer.kt) is at most 200dp high (four rows and half the next, which says there are more) and
scrolls. Seen in a Robolectric screenshot at 360×380dp, before and after.

**BUG-254:** the page (web `views/inbox.ts`, app `InboxScreen`) listens to `chat/inbox` while open and drops a row
told `delete`. The app's `subscribeInbox` now hands over the event (`InboxEvent`: action, id, room). Component:
`inbox.test.ts`; Android: `UiMentionsTest`.

**BUG-255:** `handleFrom` (handles.js, and its copy in `1760000045_mentions.js`) spells ł, ø, æ, œ, đ, ð, þ, ı, ħ, ŧ, ŋ
and Greek letters in Latin after dropping accents: `lukasz_cwik`, `orjan_aesir_thor_dad`, `sokratis_alfa`
(`shared/vectors/mentions.json`). Existing handles are kept.

**BUG-256:** `1760000045_mentions.js` now counts the reserved handles as taken, and `1760000046_reserved_handles.js`
gives an account holding one the next free one (`all2`, `all3`…), as a new account gets. Tried on a copy of the
seeded data with two accounts set to `all` and `here`.

## Checked and fine

- Mentions follow edits (added, removed), a reply that also mentions its parent's author tells them once (a reply), a
  forward mentions no one, a deleted message takes its rows, a reaction taken back takes its row; an anonymous room
  shows the room as the actor; a private room's non-member is never mentioned; your own "@" mentions no one.
- `inbox/seen` with garbage, a date in 2099, a number or null keeps to now; paging by cursor lists each row once.
- Live on the web: the room's "@" and the inbox count follow a mention, its edit out, a delete, a reply, a reaction and
  its undo, and a read on another device.
- Handles: "@NewName" saves as `newname`, taken/short/accented/too long are refused with the reason, a rename keeps
  the handle; people search finds "@bob_ok".
- A client's `mentions` on a create is replaced by the server's (an update changing it is a 400): DESIGN.md §41.2 and
  API.md said both were refused, now they say so.
- Every "@word" is drawn as a mention, also one no account has: as DESIGN.md §41.2 says.
- `npm run typecheck` and `biome check` failed on code from before this pass (`telegram/reactions.js`: `console` and a
  missing return type; `scripts/build.mjs` import order): fixed so that `npm run check` runs.
- `tests/e2e/search.spec.ts` hung on `.forward-list`, which the forward dialog no longer leaves in the page since it
  became a lazy chunk the same day: the spec now checks a stand-in list of the same classes.

## Tests

- typecheck, `biome check` (warnings from before only), the HTML sinks check; build within every budget: `app.js`
  46.42/49.75 KB, `app.css` 11.23/11.25 KB, inbox 1.41/2 KB and 0.45/1 KB.
- Unit and component: 806 passed (new: `rooms.test.ts` BUG-252, `inbox.test.ts` BUG-254; `vectors.test.ts` runs the
  new `handleFrom` cases).
- Server integration: `mentions`, `lists`, `schema`: 31 passed. Migration `1760000046` tried on a data copy.
- E2E Chromium: `mentions`, `search`, `dm`, `smoke`, `forward`, `mobile`, `a11y`: all passed.
- Android: all 196 unit and Robolectric tests (new: `UiMentionsTest` BUG-254). `UiFeaturesTest` "messages are forwarded…"
  failed in two full runs (passing alone): the picker lists every room of the shared test server, and the target was
  beyond the lazy list's composed rows. A test bug, not the app's: the test now types the room's name first.

# BUG-257 — a group that became a supergroup

2026-11-10, user: a room linked to a Telegram group sent each message 10 times to the group, the group's messages
didn't come to the room, and the logs were full of `GoError: chat_id: Value must be unique; part: Value must be
unique; tg_message_id: Value must be unique`.

| # | Severity | Area | Summary | Status |
|---|---|---|---|---|
| BUG-257 | High | Telegram | After a group became a supergroup, the room's messages went to it up to 8 times each and its messages didn't come over | Fixed |

**BUG-257:** `moveLink` (links.js, BUG-89) moved the old group's `tg_messages` to the supergroup's chat id, but a
supergroup numbers its messages afresh, so its new messages took ids the old rows had. Inbound, `bringOver` took them
for repeat deliveries and dropped them. Outbound, `remember` failed on the unique (chat_id, tg_message_id, part) after
the message had gone out; the worker counted that as passing and sent it again, up to `MAX_TRIES`. Worse, a room
delete, edit or reaction of an old message would have hit the new group's message with its id.
- `moveLink` moves only the queue (not album items, which are brought over first under the old id).
- `remember` replaces a row with the id Telegram has just given, in a transaction, and logs a failure instead of
  throwing. Inbound, a mapping made over 5 minutes before the Telegram message's date is stale (`current`): it is
  passed over for repeat deliveries, replies and edits, and `forgetStale` drops it when the message comes over.
- `1760000047_telegram_supergroup_ids.js` drops the moved rows where the logs show the collisions: a chat's rows from
  before its link was last saved or its first such failure, whichever is earlier.
- Tests: `telegram.test.ts` "a supergroup's ids, which start over…", `telegram.migration.test.ts`.

# QA pass 35 — the whole app, after an architecture audit

2026-11-11, user: "audit app as a software architect … after that test app heavily. list all bugs. fix them". The
audit is docs/REFACTOR.md round 5. The baseline was green (`npm run check`: 814 unit and component, 522 integration;
every budget met). Then: the full e2e suite in Chromium, Firefox and WebKit; the server driven over its API on a probe
server (handles, mentions and the inbox with bad dates and cursors; page routes with bad kinds, cursors and limits;
reactions with odd emoji and in bulk; forwards, deletes, bans by and of moderators; anonymous and private rooms; DMs to
yourself, nobody and someone who takes none; names and room names with bidi, zero-width, control and combining
characters; passwords at and over PocketBase's length; 5,000 inbox rows for the counts' speed); the web in headless
Chromium at 1100 px and 390 px, light and dark, by script (mentions typed, Jump to, room search, inbox paging, the
settings, stats, collections, guest pages, the reset link) with axe on every page and open dialog; the app's 204 unit
and Robolectric tests.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-258 | Medium | Server, Web, Android | One person could put every emoji (~1,800) on a message: the message drew rows of them and its author got a Mentions & replies row for each | server, web, app | Fixed |
| BUG-259 | Medium | Web | The sidebar's "Ctrl K" key badge failed 4.5:1 contrast in the light theme (two e2e specs' axe scans failed) | web, app n/a (no key hints) | Fixed |
| BUG-260 | Medium | Android | A reaction that failed went back to how it was without a word: the app always took it for done | app, web n/a (says why already, BUG-258) | Fixed |
| BUG-261 | Low | Web | In the "@" list a long name wrapped to three lines and the handle was cut off at the list's edge | web, app n/a (its rows were cut already) | Fixed |
| BUG-262 | Medium | Web, Android | "@you" in a message to you was under 4.5:1 (4.14 light, 4.33 dark): the accent on the tint, on a message tinted as yours | web, app | Fixed |
| BUG-263 | Low | Web | The statistics' "Peak today" with nobody online said "0 at 02:45 AM" | web, app n/a (no statistics page) | Fixed |
| BUG-264 | Low | Web | The room menu's "Notify of every message", off, said "only replies to you": mentions notify too since §41 | web, app n/a (its menu item has no "off" wording) | Fixed |
| BUG-265 | Low | Web, Android | "@handle" was marked as you by the text alone: a handle you took after someone gave it up showed their older mentions as yours | web, app | Fixed |
| BUG-266 | Low | Web | On a phone the sidebar's Jump to row showed a "Ctrl K" key badge (touch screens show no key hints) | web, app n/a (no key hints) | Fixed |
| BUG-267 | Low | Server, Web, Android | A password over 72 bytes (a password manager's, or 37 Cyrillic letters) was refused without a reason: "Failed to create record." on signup, "Invalid value." on a change | server, web, app | Fixed |

**BUG-258:** `POST /api/chat/reactions` took any number of the picker's emoji from anyone (DESIGN.md §20 said "as many
different ones as they like"). Now at most 20 different emoji on a message (`overLimit`, lib/reactions.js), refused with the reason on `emoji`; taking one back always works. A linked instance's
`react` events are held to the same (federation/messages.js `applyReact`). The web shows the reason under the message
without Retry (`writes.react` resolves it, `MsgError.retry` is optional now); the app as a toast. Tests: `reactions.test.ts`
(integration) "takes at most 20 different emoji…", `reactions.test.ts` (component) "a reaction the server refuses
says why", `ServicesTest` "a refused reaction says why".
Changed the same day (user): a first fix also took at most 10 from one person; instead, all of one person's reactions
to a message are one row in Mentions & replies (lib/inbox.js, migration `1760000048_inbox_reactions_merged.js`), so
there is no per-person limit. Tests: `mentions.test.ts` "one person's reactions to a message are one row…",
`inbox.migration.test.ts`.

**BUG-259:** `.jump-button kbd` (the user's Jump to button of 2026-11-10) was `--muted` at `opacity: 0.75`, under
4.5:1 on the sidebar. It is quieter by colour now (`--muted`, `--text` on hover). `a11y.spec.ts` and `forward.spec.ts`
(light) pass again.

**BUG-260:** `RoomWrites.react` dropped the pending change and then asked whether it was still the latest, which it
never was any more, so the deferred always said "done" and `RoomViewModel` never showed "Couldn't add your … reaction".
It asks first now. Test: `ServicesTest` (with BUG-258).

**BUG-261:** the name and the handle are one line each, cut with "…" (`.emoji-suggest .who/.handle`, emoji.css). The
app's rows already did.

**BUG-262:** `.mention.me` is in the text's colour on the tint (web), and the app's `linked()` takes `mineColor`
(`onSurface`). Test: `mentions.spec.ts` runs axe's colour check on the message in both themes.

**BUG-263:** `peak()` (stats/data.ts) gives no time for a peak of 0. Test: `stats.test.ts`.

**BUG-264:** "Off — only mentions and replies to you". Test: `header.test.ts`.

**BUG-265:** a message's "@handle" is yours (`.mention.me`, the app's highlight) only when the server listed you in its
`mentions`, as the message's "to you" tint already was. Test: `mentions.test.ts` (component) "a handle you took since…".

**BUG-266:** the touch-screen rule that hides key hints (selection.css) covers `.jump-button kbd`. Test:
`mobile.spec.ts` (no visible `kbd` on the phone's room list).

**BUG-267:** PocketBase stores bcrypt hashes and takes at most 71 bytes; past 72 it fails while reading the request,
before any hook, with no field error. The hooks now refuse 72 bytes and more with "Use at most 71 characters (fewer if
some aren't plain Latin letters, digits or punctuation)." on signup (at 72), on `POST /api/chat/password` and on the
reset link's confirm (`checkPasswordLength`, lib/users.js); the web's and the app's signup forms check it first, since
the server can't say it past 72 (`passwordMaxBytes` in shared/contract.json, `LIMITS`, `Limits`). `loginJs` budget 2.30
→ 2.35 KB (2.33). Tests: `accounts.test.ts`, `password_reset.test.ts`, `login.test.ts`, `contract.test.ts`,
`ContractTest`, `UiFeaturesTest` "signing up logs you in".

## Checked and fine

- Inbox: mentions added and edited out, replies, rows going with a moderator's delete, anonymous rooms showing the room
  as the actor, `inbox/seen` with junk dates, paging past 30 without duplicates; `mentionable` in an anonymous room is
  empty; private rooms' non-members aren't mentioned.
- Moderators: can't ban themselves or another moderator; a ban ends the sessions; unban lets them in again.
- Names: bidi and zero-width characters are dropped, control characters become spaces, full-width "ＡＮＮ" and "a\nb"
  collide with "ANN" and "a b".
- Page routes refuse unknown kinds and missing cursors; limits are clamped.
- Not bugs: the Firefox and WebKit video specs (no ffmpeg on PATH locally / no media codecs in the local WebKit); a
  WebKit run of `collections.spec.ts:329` that came back as a guest after "WebKit encountered an internal error" and a
  12 s stall (the local WPE build under load).
- Measured, not fixed: `GET /api/chat/unread` grows with the inbox (7 ms empty, ~40 ms with 5,000 rows read, ~100 ms
  unread): REFACTOR.md item 49.
- Left as they are: "admin", "support" and "moderator" can be handles (only all/everyone/here/room/channel are
  reserved, DESIGN.md §41.1); a name made only of combining marks is accepted (it shows as floating accents).

# QA pass 36 — flaky tests, 2026-11-12

The unit and component suites were run 11 times, the integration suite twice and the Chromium e2e suite four times
(and single specs up to 16 times at 4 workers), on the tree as committed, to find the tests that fail now and then.
Five did. Each was traced to its cause; two of the causes were app bugs.

| # | Test | Rate | Cause | Fix |
|---|---|---|---|---|
| — | `room-controller.test.ts` "with the count in, opens the kept window at the first unread message…" | 2 in 6 | The test assumed the room's realtime subscription is in before its first page. When the page wins, the controller rightly fetches a catch-up page (QA BUG-61), so `page` was called twice | The test waits for the subscription first |
| — | `app.test.ts` BUG-33 "a profile change in another tab…" | 1 in 6 | It changed the shared session as soon as the session refresh was *called*; the refresh's answer, still on its way, saved the server's copy over it | `instrument().settled(op)`: wait for the answer |
| — | `app.test.ts` BUG-51 "a refused change with a good session keeps you logged in…" | 2 in 6 | Same race: the refresh landed between sending the refused change and its refusal, so the refusal came back with an old token, which `onRejected` rightly ignores; no second check | Same (five waits in the file) |
| BUG-268 | `switcher.spec.ts` "jump to (§32): … Ctrl+K Enter goes back" | 1 in 4 | Real: Jump to ranked a room by the later of when it was last open and when it was *made*. Another test's new public room outranked the room you had just left, so Ctrl+K Enter went there | See below |
| BUG-269 | `notify.spec.ts` "the pop-up is the worker's…" | 1 in 4 | Real: the notifications' live listener was never bound (see below), so no message reached it | See below |
| — | `attachments.spec.ts` "the image viewer…" (the final Ctrl-click) | 1 in 4–8 | Environment: Chromium's headless shell segfaults (`Received signal 11 SEGV_MAPERR`, after GPU shared-image errors) opening a tab by a modified click here, and the tab never comes. The app's handler was right | The test checks the app's side: the click isn't taken (`defaultPrevented` false, no viewer) on a `target=_blank` link to the file. 16 of 16 since |

After the fixes: unit + component 5 of 5 runs clean (824 tests; 3 of 6 failed before), Chromium e2e 89 of 89 in
the runs since, the viewer spec 16 of 16 and the notify spec 16 of 16 alone. The integration suite had no flakes in
two runs (535 tests).

## BUG-268 — Ctrl+K Enter didn't go back once someone made a room (Medium)

**Steps:** open room A, then room B; meanwhile anyone makes a public room C. Ctrl+K, Enter.
**Expected:** back to A (§32: "Ctrl+K Enter goes back to where you were before").
**Actual:** C, a room you never opened: its creation time was newer than when you left A.
**Fix (web and Android):** a room whose only time is its creation (never opened in this tab or app, no latest message)
comes after everything with activity or opened here (`made` in `views/switcher.ts` and `Jump.kt`); among those, newest
first as before. A collection with nothing in it, never opened, has no time at all and goes with them (Android's
`JumpTest` caught it ranking above such a room). Typed queries rank by the match first, as before. Tests:
`switcher.test.ts` (two cases), `JumpTest.kt`.

## BUG-269 — A second live listener on a topic, added while connecting, heard nothing (Medium)

**Steps:** turn notifications on, then log in (or reload) and have someone send you a DM at once.
**Expected:** a pop-up. **Actual (sometimes):** none, and none for any later message either, until the connection
dropped and came back. The trace showed the notifier never got any event.
**Cause:** `web/src/pb.ts` binds each listener to the EventSource when its subscriptions are sent. A `subscribe()`
made while the connection's first POST was on its way only queued behind it; the POST then binds the listeners it
saw, and nothing is sent again for a topic already in the set (`chat/messages`, which the unread counts subscribe to
first). The notifications chunk, loading just then, stayed unbound. A room view opened during a reconnect could lose
its live messages the same way.
**Fix:** once the connection's subscriptions are in, every listener is bound (binding is idempotent). Test:
`pb.test.ts` "QA BUG-269". Android dispatches from its listener map at event time and wasn't affected. REFACTOR item
60 suggests doing the same on the web.

# Security audit — internal, 2026-11-12

A review of what changed since the audit of 2026-10-29: anonymous rooms (§35), moderators and bans (§36), shared
files (§37), password reset (§39), statistics and metrics (§40, §42), mentions and the inbox (§41), retention, and the
Go server (item 47), with each suspicion tried against a throwaway server (scripts in the session, not kept). Numbering
continues from BUG-269.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-270 | Medium | Realtime | A realtime client that stops reading blocks every JS hook that sends to it: a message mentioning, replying or reacting to its person never got an answer, and held a JS runtime | server | Fixed |
| SEC-2 | Low | Handles | Anyone can take `@admin`, `@moderator`, `@support`, `@chirkle`; only the group words are reserved | server, web n/a (the server checks handles), app n/a (the server checks handles) | Fixed 2026-11-22 |
| SEC-3 | Low | Accounts | A signup may use an `@telegram.invalid` or `@federation.invalid` address and is then treated as a stand-in in places (no inbox, reset mail skipped) | server, web n/a (the server checks addresses), app n/a (the server checks addresses) | Fixed 2026-11-22 |
| SEC-4 | Low | Search | A guest's search in an Open Air room is up to five `LIKE '%…%'` scans of the room per request, limited only by PocketBase's general per-IP limit | server, web, app | Fixed 2026-11-22 |

## BUG-270 — A stalled realtime reader blocks hooks (Medium)

**Steps:** as Eve, open `/api/realtime`, subscribe to `chat/inbox` (and anything busy, e.g. `messages/*`), then stop
reading the stream. Once the connection's buffers are full (here ~10 MB of events; a client that sets a tiny TCP
window gets there in seconds), Bob sends a message that mentions @eve.
**Expected:** Bob's message is sent. **Actual:** his request never answered (15 s and counting; the message was
saved). Every further mention, reply or reaction to Eve pinned another request and a JS runtime of the pool, and any
collection's badge change (sent to every listener, guests too) or keepalive pass would hang the same way.
**Cause:** PocketBase's realtime client has an unbuffered channel read by the connection's SSE loop, and it clears
the connection's write deadline. A loop stuck in a write never reads its channel again, nor its idle and lifetime
timers. PocketBase's own record events send in goroutines (which then leak); the JS hooks send inline
(`lib/inbox.js tell`, `lib/collections.js tellBadges`, `lib/access.js dropLostAccess`, `lib/keepalive.js`).
**Fix (server, Go):** `server/realtime.go`. Every connection's client is wrapped with a buffered channel (512 events,
as live messages had), so `Send` never waits; a client that falls that far behind is discarded, and its app reconnects
and catches up as after any drop. Each SSE write gets a 30 s deadline, so a connection that takes nothing for that
long ends and is unregistered. After: the same steps, Bob's message answered in 7 ms. Tests: `server/realtime_test.go`.

## Reported, then fixed (2026-11-22)

- **SEC-2 (handles):** `lib/handles.js RESERVED` has only `all`, `everyone`, `here`, `room`, `channel`. A name like
  `@admin` or `@support` lends a stranger authority in a mention. Suggestion: reserve a few more for new handles
  (existing ones stay, as migration 46 did), and show moderators' handles with their badge. A product call.
  **Fix:** `lib/handles.js` reserves staff words for new handles and changes (`STAFF`: admin, administrator,
  chirkle, help, mod, moderator, official, root, security, staff, support, system and plurals; DESIGN.md §41.1). An
  account that had one keeps it and is mentioned by it; one made from such a name gets the next free one (`moderators2`).
  The badge by moderators' handles is still a product call. Test: `mentions.test.ts` "staff words aren't given…".
- **SEC-3 (stand-in addresses):** stand-ins are told apart by their e-mail domain (`lib/inbox.js hasInbox`,
  `lib/users.js skipStandInReset`). A person who signs up with such an address only hurts themselves today (no
  inbox, no reset mail), but any future rule that trusts the domain would be theirs to use. REFACTOR item 50
  (`users.kind`) removes it; meanwhile the signup hook could refuse `.invalid` addresses.
  **Fix:** item 50 has since made `kind` the only test of a stand-in. Now a person's address can't be `….invalid`
  either: refused on signup, on a superuser's create and on an e-mail change (`lib/users.js refuseMadeUpEmail`, at
  request-email-change and again on save). Test: `users.test.ts` "made-up addresses (QA SEC-3)".
- **SEC-4 (search cost):** `server/lists.go searchWhere`: each word is a substring match over the room's `text_key`.
  Fine for today's rooms; a guest repeating searches in a very large Open Air room costs a scan each. A per-IP rule
  for `GET /api/chat/rooms/*/messages?q=` (or an FTS index) when rooms get big.
  **Fix:** `server/searchlimit.go`: each caller (a person by account, a guest by IP; superusers exempt) has 20
  searches at once, refilled one every 2 s, then 429. A search is a page with words in `q`, or a records API list of
  messages filtering on `text_key` (apps from before the routes). It follows the settings' rate limit switch. The web
  and the app say "Too many attempts…" on a 429 instead of "Check your connection" (DESIGN.md §29.1). Tests:
  `searchlimit_test.go`, `search.test.ts` "search limit (QA SEC-4)", the room search component test, `UiFeaturesTest`
  "too many searches…".

## Checked and fine

- Anonymous rooms: no real author through `expand` to any depth (`reply_to.reply_to.reply_to.author`), on the records
  API, the Go pages, `notifiable`, the inbox, the media grid, "@" suggestions, or a forward out of the room; filters
  and sorts naming an author (also through back-relations and `@collection`) are refused.
- Private rooms: reads, first-unread, pages, media, "@" suggestions, reactions, forwards, deletes and hiding are all
  refused or empty for a non-member; a mention of a non-member makes no inbox row; unread counts leave the room out.
- Accounts: direct changes of `email`, `verified`, `moderator`, `banned`, `instance` are refused; handles are ASCII;
  a guest sees no e-mail and can't list users; `POST /api/chat/password` is limited (5 a minute).
- Every superuser and moderator route refuses a plain user (stats, metrics, the ticks, ban).
- Files: an uploaded SVG and HTML are served as attachments with a sandbox CSP and `nosniff`; a deleted message's
  files (and thumbnails) are 404.
- Collections: following a private one, adding to someone else's: refused.
- Password change: PocketBase drops the realtime auth of every connection whose token key changed; the changing tab
  re-sends its subscriptions with its new token (`pb.ts`).
- Android: backups leave out the session, the database and files; cleartext is off in release builds.
- Linked instances get real authors of anonymous rooms by design (DESIGN.md §35).

# QA pass 37 — heavy testing, 2026-11-12

After the flaky-test hunt and the audit: the API and the Go routes probed against a throwaway server (metrics in JSON
and Prometheus, ETags and 304s, bad list parameters, retention, unread counts; mentions and replies in the inbox
through edits, deletes, self-mentions, private rooms and membership changes, handle case and punctuation), and the web
app driven by script in Chromium at desktop and phone sizes, light and dark, with screenshots of each screen.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-271 | Low | Web | A reply's quote that continues a group (no name above it) ran 32px past the message column, under the window's edge on a phone | web, app n/a (its quote stays in the message column) | Fixed |

## BUG-271 — A reply's quote past the column (Low)

**Steps:** send a long message, then reply to it yourself right away (the reply continues your group: no name, no
avatar). **Expected:** the quote is cut with "…" at the column's edge, like the text. **Actual:** it ran 32px further,
over the gutter and, on a phone, under the window's edge. **Cause:** `replies.css`: a group's first message lets its
quote reach left to the avatar (`margin-left: -32px`, `max-width: calc(100% + 32px)`); a later message took back the
margin but kept the width. **Fix:** `max-width: 100%` there too. Test: `replies.spec.ts` "QA BUG-271" (fails without).

# QA pass 38 — heavy testing, 2026-11-12

Web, server and Android after QA pass 37. Suites first: unit + component 827/827, Go, integration 537/537, e2e 89/90
(one test race, below), Android unit and Robolectric all green. Then by hand: the web driven by script in Chromium
(two people and two tabs, desktop and phone sizes, light and dark: a private room made and shared, messages of every
shape, reactions, edits, deletes, search, media, attachments and the viewer, forwarding, collections, DMs, the
profile's checks, signup's checks, a guest in an Open Air room, missing rooms, messages and collections, `/stats` as a
moderator and as a superuser; live edits, deletes, reactions, archiving and a room going private seen by the other
side); every custom route fed bad and hostile parameters (no 500s, nothing slower than a few ms, no e-mail through
`fields`, `_` and `%` searched literally); and the app on Robolectric with screenshots of the room list, a room, the
message sheet, the room menu and access screen, search, the emoji suggestions and Mentions & replies. Numbering
continues from BUG-271.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-272 | Low | Web, Android | Enter (Done on Android) in a people search picked nobody: New message, Add people, and the web's forward dialog; on the web a name typed and Enter pressed while the search was loading was lost | web, app | Fixed |
| BUG-273 | Low | Web | The people search in Room access was named "Find someone to message" for screen readers | web, app n/a (its people search is titled for each use) | Fixed |
| BUG-274 | Low | Android | The room menu offered "Members" in public and Open Air rooms, opening an empty screen | app, web n/a (right already) | Fixed |
| BUG-275 | Low | Web | `/stats` asked a moderator's session for the server metrics every 30 s and was refused (a 403 and a console error each time) | web, app n/a (no statistics page) | Fixed |

## BUG-272 — Enter in a people search did nothing (Low)

**Steps:** New message, type "bob" (one Bob found), press Enter. The same in Room access → Add people, and in Forward
("gen" for #general). **Expected:** as in Jump to, Enter takes the first match. **Actual:** nothing; only ↓ then
Enter, or a click, picked someone. The app's New message and Add people likewise (its forward sheet did pick on Done).
Typed fast right after New message, the name and Enter came before the search's lazy chunk: the name was kept
(BUG-252) but the Enter was lost. **Fix:** `ui/user-search.ts`: Enter in the field picks the first person found for
what is typed, searching at once if the debounce hasn't run; `views/room/forward.ts`: Enter forwards to the first
target, with something typed; `dom.ts holdKeys/typeInto`: an Enter after typed text is held too and replayed into the
field after the text (also the room search's). App: `UserSearchDialog` picks on Done from the current query's
results (ANDROID.md §69). Tests: `tests/unit/ui/user-search.test.ts`, `dom.test.ts` "holdKeys / typeInto";
`UiFeaturesTest` "Done in the people search…".

## BUG-273 — The member search's name (Low)

Room access's people search reused New message's label, so a screen reader announced "Find someone to message" when
adding a member. **Fix:** `createUserSearch` takes a `label`: "Find someone to add as a member", "Find someone who can
post". Tests: `user-search.test.ts`; `room_access.spec.ts` finds the fields by those names.

## BUG-274 — An empty Members screen (Low, Android)

**Steps:** in the app, open someone else's public room, ⋮ → Members. **Expected:** as on the web, no such item outside
private rooms. **Actual:** a screen titled "Members of #room" with nothing on it. **Fix:** `RoomMenu` offers it to
others only in a private room, as "Members (n)"; and no "Hide room" for an archived room, as on the web (ANDROID.md
§69). Test: `UiFeaturesTest` "a public room's menu has no Members…".

## BUG-275 — `/stats` and the metrics (Low)

**Steps:** sign in as a moderator, open `/stats`. **Actual:** `GET /api/chat/metrics` with the moderator's token on
every refresh (30 s), refused with 403, each logged as a console error. **Fix:** `stats/main.ts` asks for the metrics
only with a stored superuser session (`record.collectionName` `_superusers`). Checked in Chromium: a moderator's page
makes no metrics request; a superuser's still shows the Server card.

## Test fixed

- `replies.spec.ts` "QA BUG-271" failed once in the full run with `right` 0 and `edge` NaN: it measured the reply's
  row while it was still sending, and the row drawn while sending is replaced by the saved one, so it measured a
  detached element. It now waits for the row to be sent and its quote to show. Passed 2/2 after.

## Checked and fine

- Realtime across people and tabs: an edit of the original updates its replies' quotes, a delete shows "Message
  deleted" in them, three reactions at once all land and show, one tab reading a room clears the other's badge,
  archiving and unarchiving swap the composer live, a room made private leaves a non-member's list and view at once.
- Custom routes with bad input: unknown page kinds and cursors, negative and huge limits and pages, `fields` naming
  e-mails (empty for others), 500-room `notifiable`, reads with bad or future dates (clamped), reactions with
  non-offered emoji, forwards and deletes of others' or private messages, DMs with yourself or nobody, metrics and
  stats for non-moderators.
- Signup: blank, malformed, short and over-long values each say why; a mixed-case e-mail signs up.
- Very long names (room, person, a word of 60 letters) on a 360px phone: cut with "…", no sideways scroll.
- Room names stay unique across private rooms (DESIGN.md: accepted).

## Noted, not changed

- `server/reads.go` commits read marks in batches of up to 256; if one save failed, every mark in that batch would
  get an error. Only a superuser deleting a room or an account while its mark waits (milliseconds) can make one fail,
  so it is left as it is.

# QA pass 39 — heavy testing, 2026-11-15

After the day's changes (every screen's text moved into strings modules and `strings.xml`, REFACTOR item 56; room
access as one viewer type; `users.kind`; the federation's downloads in Go; the unread index). Suites first, all at nice
19 with two workers: typecheck and lint, unit + component 878/878, Go, integration 546/546, Chromium e2e 91/91, Android
unit and Robolectric all green. Then: the API probed on a throwaway server (`kind` sent on signup and profile changes;
pages, reads, reactions, deletes, forwards, DMs, handles, the inbox, collections and the password route with bad and
hostile input; 20 people reacting to one message at once, reactions racing an edit and a delete; read marks sent out of
order); the Go federation downloads read against the JS checks they copy; the strings move diffed (old literals against
the new resources, placeholders and plurals against each call); the web in headless Chromium at 1100 px light and
390 px dark (every screen, text scanned for `undefined`/`NaN`/placeholders, sideways overflow, console errors; a guest
in an Open Air room through live messages, edits, reactions, deletes, the room closed and archived); and the app walked
screen by screen on Robolectric (room list, room, message sheets, room menu, search, media, the "@" and ":" lists,
selection, Mentions & replies, Jump to, New room, New collection, accounts, profile), its text printed and read.
Numbering continues from BUG-275.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-276 | Medium | Android | A message sent with ":name" or "@an" before the caret left its emoji or people over the empty composer; tapping one (or Enter on a keyboard) crashed the app | app, web n/a (its lists close on send) | Fixed |
| BUG-277 | Low | Web | `/stats` said "1 people posted" and "1 slow clients dropped since the start" | web, app n/a (no statistics page) | Fixed |
| BUG-278 | Low | Web, Android | Text left inline by the strings move, which the guard missed: `/stats`' "24 hours", "7 days", "30 days", the reaction list's "1 person" / "others" / "people" (both), the collection picker's ", video", the app's "creator", "private" (a screen-reader label) and "1 item" | web, app | Fixed |

## BUG-276 — A sent ":name" or "@an" crashed the app on a tap (Medium, Android)

**Steps:** in a room, type `lol :fir` (the emoji list shows), and tap Send without picking one. **Expected:** the
message goes and the list closes, as on the web. **Actual:** the list stayed over the empty composer; tapping an emoji
in it (or Enter with a hardware keyboard, which picks) threw `StringIndexOutOfBoundsException` and the app closed. The
same for "hi @an" and its people, and after starting or cancelling an edit. **Cause:** `RoomViewModel.submit()`,
`startEdit()` and `cancelEdit()` replace the text without working the lists out again, and `pickSuggestion` /
`pickPerson` cut the text at where the ":" or "@" had been. **Fix:** the three work the lists out again (`suggest()`),
and a pick goes only into the ":name" or "@an" it was offered for (ANDROID.md §72). Test: `UiPortsTest` "sending
closes the emoji and people offered…" (fails without).

## BUG-277, BUG-278 (Low)

- **BUG-277:** `peoplePosted` and `slowClientsDroppedSinceTheStart` (strings/stats-main.ts) take the count as well as
  its formatted text. From before the strings move. Test: `stats.test.ts` "tile notes".
- **BUG-278:** `strings.test.ts` took one lowercase word (`"private"`, `"creator"`) and a count with its noun (`"1 item"`)
  for code. It now counts as text anything given to `contentDescription`, `textContent`, `aria-label`, `title`,
  `placeholder` or `Text(`, and any "number word" phrase; what it then found moved to the strings modules
  (`lib-reactions.ts` `others`/`people`, `Strings.kt` the same, `stats-main.ts`, `collection-picker.ts` `tile`;
  `rooms_items` is a plural now, `rooms_private`, `room_creator`).

## Test fixed

- `UiFeaturesTest` "the forward picker searches rooms…" timed out once in the full Android run (it passed alone and with
  its class): with every test's public rooms on the shared server, the room it had just made was below the rows the
  picker's lazy list composes. It now scrolls to it (`ui.reveal`). The full run passed after.

## Checked and fine

- `kind` from a client is dropped (a hidden field), on signup and on a profile change; stand-ins are made with theirs.
- Concurrency: 20 reactions at once on one message (different and the same emoji), reactions racing an edit, reactions
  racing a delete: nothing lost, the delete wins. A read mark older than the room's stays behind it.
- Bulk routes: a forward into a room you may not post in, into a private room you aren't in, into an archived room;
  500 copies of one id in a delete; edits, reactions and replies to a deleted message. Readers react in a "selected
  posters" room by design (§23.6).
- The Go federation downloads match `net.js verify` and `config.js enabled` (the date parse differs only for hex and
  odd values no peer sends).
- The strings move: no placeholder count off, no plural used without its count, the one leading space kept in quotes;
  the build's inlining leaves calls with conditions alone.
- Web: every screen in both themes and sizes; a guest gets live messages, edits, reactions and deletes in an Open Air
  room, loses it the moment it stops being Open Air, and an archived one leaves the guest home live.
- Not bugs: `POST /api/chat/password` takes no confirmation (the clients compare the two fields); the app's inbox row
  puts two spaces before the time on purpose.

# QA pass 40 — flaky tests, 2026-11-15

The unit and component suites were run 6 times (879/879 each), the integration suite twice (546/546) and the Android
unit tests 4 times in full and 16 times for `:core:data` alone, at one Gradle worker, to find the tests that fail now
and then. The Chromium e2e runs were stopped for lack of memory partway through the first (38 passed, none failed), so
the browser suite wasn't covered this time. The web suites had no flakes. Three Android tests failed now and then
(3 in 20 runs), each in a different place, all from one app bug. Numbering continues from BUG-278.

| # | Test | Rate | Cause | Fix |
|---|---|---|---|---|
| BUG-279 | `CollectionsTest` "a follow made while the list's subscription is on its way…" (its signup's login), `NotifyCheckTest` "finds new DMs…" (a `markRead`), `ServicesTest` "after following quotes…" (a send) | 3 in 20 module runs, a different test each time | Real: an answer whose call was cancelled as it arrived was never closed, and a later request on its connection read the old body as its status line | See below |

## BUG-279 — A request failed with "Something went wrong." after another was cancelled (Medium, Android)

**Steps:** any request the app cancels just as its answer arrives (a screen closed, the services stopped, a search
replaced while it loads), then more requests to the server.
**Expected:** they go through. **Actual (sometimes):** one later request, any of them (a login, a send, a read mark),
failed as network trouble, `ProtocolException: Unexpected status line: {"data":{},"message":"Only superusers can
perform this action.","status":403}HTTP/1.1 200 OK`: the cancelled call's body, unread, in front of the next answer on
the same connection. Tracing every call's connection (an OkHttp `EventListener`) showed it: `needsFileTokens()` got its
403's headers (`Content-Length: 77`), its coroutine was cancelled, its body was never read or closed, and 4 s later a
send was given that connection. A raw-socket stress test of the server (960 answers, PocketBase's empty-list throttle
hit 272 times) had found its framing right.
**Cause:** `PbClient.send` dropped the `Response` unclosed in two places. `Call.await()` resumed with it, and a
cancellation that came before the caller ran threw the value away (coroutines' prompt cancellation). And
`withContext(Dispatchers.IO) { response.use { … } }`, cancelled before its block started, never got to the `use`.
**Fix:** `await()` closes an answer its caller won't get (`resume(response) { … close() }`), and `send` closes it when
the read is cancelled. Test: `PbClientTest` (MockWebServer: the caller's thread busy when the answer comes, then
cancelled; the connection must be idle and the next answer read right; fails without). After: `:core:data` 10 of 10
runs and the full Android run clean. The web is not affected (the browser owns its connections).

# QA pass 41 — heavy testing, invite links and your data first, 2026-11-16

After room invite links (§44) and your data / deleting your account (§43). Suites first, at nice 19 with two workers:
typecheck and lint, unit + component 899/899, Go, integration 564/564, the Android invite and profile screen tests.
Then: the routes probed on a throwaway server (odd bodies — none, `null`, `[]`, a string — on every new route; a
superuser's session on each; `days` as `"7"` and `7.0`; a member taken out and joining again; a banned person joining;
live messages, unread counts and the room list right after a join; a deleted account's DM, room, link and people
search; an account deleted while an export is queued, with three public collections, as a member and writer of
archived rooms and as the creator of an archived room with a link; an export after a reply to a deleted message, by
HEAD and by a range; an old file token after a password change); the web walked in headless Chromium at 1100 px light
and 390 px dark (the access dialog from public to private, Create, Copy with the clipboard refused, New link, an
archived room's dialog; the invite page as a guest, after signing up from it, signed in, revoked while open, a bad and
an empty token, the creator's own link; Settings' Prepare, Download, Prepare again, deleting with nothing chosen, a
wrong password and the right one; the other person's room list, DM, room, "@" list and Mentions & replies after; the
deleted account logging in; signing up as "deleted Account"), screenshots read; and the app's invite screen, access
screen section and profile screen read against the web's and against a server from before them. Numbering continues
from BUG-279.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-280 | Medium | Server | Someone the creator took out of a private room joined again at once with the room's invite link, which still worked | server, web n/a (the server refuses), app n/a (the server refuses) | Fixed |
| BUG-281 | Low | Server | A deleted account's invite links kept working, "Deleted account invited you", adding people to a room nobody may manage any more | server, web n/a (the server deletes them), app n/a (the server deletes them) | Fixed |
| BUG-282 | Low | Web, Android | An archived room's access dialog offered the link's address, Copy and New link (refused: "This room is archived.") though the link doesn't work while archived | web, app | Fixed |
| BUG-283 | Low | Web, Android | "Prepare again" within 10 minutes of an export did nothing visible (the server answers the same one by design) | web, app | Fixed |
| BUG-284 | Low | Web | On a phone, Settings' "Your data" text was squeezed into a column a few words wide beside its two buttons, and "Log out" broke over two lines | web, app n/a (its screen is a column) | Fixed |
| BUG-285 | Low | Android | On a server from before §43 and §44 the app showed Your data, Delete account and the invite link section, whose buttons could only fail | app, web n/a (always its own server's) | Fixed |
| BUG-286 | Low | Web | The Delete account choices' radios took every input's full width: the dot sat in the middle of the card, its words pushed to the right | web, app n/a (its own radio rows) | Fixed |

## BUG-280 — Taken out of a private room, back in with its link (Medium)

**Steps:** Ada makes an invite link for her private room; Bob joins by it; Ada takes Bob out in Room access and saves;
Bob opens the link again. **Expected:** Bob stays out (Ada just removed him). **Actual:** Join the room put him back,
and counted a use. **Cause:** the link knows nothing of removals: any signed-in person who isn't a member joins.
**Fix:** `room_invites.barred` (migration 55): an update of a private room by a request (Room access' Save, the API)
bars from the room's working link whoever it took out of the members; for them preview and join answer the link's
404. Added back by hand, they are no longer barred; a new link starts with nobody barred. The server's own saves (a
join, an account's delete) bar nobody. Test: `invites.test.ts` "someone taken out of the members can't come back with
the link…" (fails without).

## BUG-281 — A deleted account's invite links (Low)

**Steps:** Ada, creator of a private room, makes a link, then deletes her account. **Expected:** the link stops, as her
other personal things do. **Actual:** it kept working, "Deleted account invited you to this private room", and added
people to a room that only moderators may now manage. **Fix:** `erase()` deletes the invite links the account made
with the rest of its small rows (§43.3). Test: `account_delete.test.ts` "the invite links it made stop working…".

## BUG-282 — An archived room's link (Low, Web and Android)

**Steps:** a private room with a link is archived; its creator opens Room access. **Expected:** it says the link
doesn't work while archived. **Actual:** the address, Copy link and New link as usual; New link answered "Couldn't
change the link: This room is archived.", and a copied link led to "This invite link doesn't work". **Fix:** archived,
the section says "The room is archived: its link doesn't work until the room is unarchived." and offers only Revoke
(web `access.ts`, app `InviteSection`). Tests: `access.test.ts` "an archived room's link can only be revoked…",
`UiInvitesTest` the same.

## BUG-283 — "Prepare again" that did nothing (Low, Web and Android)

The server answers an export asked for again within 10 minutes of being made with that one (§43.2: tapping often costs
one). The page showed the same "Ready: …" line, as if the button were broken. Now, when the answer is the export
already shown, the line adds "It was prepared less than 10 minutes ago, so this one is still the newest." Tests:
`profile.test.ts` "Prepare again within 10 minutes…", `UiFeaturesTest` "your data is prepared in the background…".

## BUG-284, BUG-285, BUG-286 (Low)

- **BUG-284:** the "Your data" card reused `.profile-session`'s row (text, then one button) with two buttons. It now
  wraps (`account.css`: the text takes 16rem or the whole row, the buttons under it on a phone), and a session card's
  button keeps its width (`profile.css`). Test: `mobile.spec.ts` "on a phone, Settings' cards keep their text
  readable…".
- **BUG-285:** the app talks to servers from before a feature (ANDROID.md §31); these two had no fallback. A 404 from
  `GET /api/chat/export` hides both account sections, and from the room's invite route hides the invite section
  (ANDROID.md §75). Checked by reading: `LegacyServerTest`'s legacy server keeps this repository's JS routes, so no
  automated test covers it.
- **BUG-286:** `base.css` gives every `input` the full width and a field's padding; the radios inherited it. They are at
  their own size now (`account.css`). Test: the same `mobile.spec.ts` test.

## Checked and fine

- Every new route answers a JSON `null`, `[]` or a string body with its field errors or a 400 (a `null` body gave
  "Something went wrong while processing your request." on the account routes and the older ones that read the body
  without a fallback; they now treat it as an empty body). A superuser's session is refused by each (403/401).
- A banned person's session doesn't reach the join (401); `days` must be the number 1, 7 or 30 (`"7"` is refused,
  `7.0` is 7).
- After a join: the new member hears the room's next message live, has it in `GET /api/chat/rooms` and counts it
  unread.
- Deleting an account that is a member or writer of archived rooms, or the creator of an archived room with a link,
  works; its messages there are deleted with "delete". An export queued when the account goes is deleted with it.
- The export file: `application/json`, attachment, HEAD and ranges served; a file token from before a password change
  is refused.
- Web: the invite page as a guest at 390 px in dark (no overflow), signing up from it comes back to it, a link revoked
  while the page is open says so on Join, a bad token says the link doesn't work, `/invite/` goes home, the creator's
  own link says they're in. A deleted account can't log in ("Wrong email or password."), its name is refused at
  signup in any case, it isn't offered by "@", and its DM says it takes no messages.

## Noted, not changed

- The invite page's 👋 (the greeting's `.welcome::before`) also shows over "This invite link doesn't work".

# QA pass 42 — heavy testing, 2026-11-20

After animated WebP (§15.3, §17.5), the Telegram download retries (§26.4), the 401 session check (ANDROID.md §78), the
sidebar icons, the app's scroll fixes (ANDROID.md §76) and its notification alias (§79). Suites first, at nice 19:
typecheck, lint and the sink guard; unit + component; Go; integration 576/576; Chromium e2e 92/92 (1 skipped); the
Android unit tests (94: two failed, BUG-287's first test and BUG-289). Then, on a throwaway server with the production
build in headless Chromium: WebPs sent from the composer (lossless and lossy with transparency, animated, plain), the
sidebar measured at 390, 800 and 1100 px, light and dark, screenshots read; a password changed elsewhere with a tab
open on a private room (what it still hears, its room list); every room request held or slowed, the realtime subscribe
alone held 3 s; and a randomized run of two users (one at 390 px) over three rooms, 0–250 ms on every request:
sending, editing (Up arrow), reloading and switching in the page, edits, deletes, reactions and sends "from another
device", then each client's window compared with the server, 12 seeds. Numbering continues from BUG-286.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-291 | Medium | Telegram | A group's post came over twice when Telegram sent it again while its files were still downloading, and the bridge sent the first copy back to the group | server, web n/a (the server bridges), app n/a (the server bridges) | Fixed |
| BUG-290 | Medium | Web, Android, room | An edit, a delete or a reaction made while a room's realtime subscription was being set up never showed: a deleted message kept its text until a reload | web, app | Fixed |
| BUG-289 | Medium | Android, Mentions & replies | Opening Mentions & replies scrolled the list inside a frame (ANDROID.md §76's fix): under test the screen never laid out, and its swipe test failed | app, web n/a (the browser keeps its place by itself) | Fixed |
| BUG-287 | Low | Web, Android, uploads | A still WebP with transparency (a sticker, a logo) was re-encoded as JPEG: its transparent parts arrived black | web, app | Fixed |
| BUG-288 | Low | Web, sidebar | On a phone, "Hidden & archived" sat 4 px right of the section heads above it, and 8 px further down | web, app n/a (its own rows) | Fixed |

## BUG-291 — A group's posts doubled, in the room and back in the group (Medium, Telegram)

**Steps:** a group linked to a room (here a channel's discussion group, whose posts come with photos and videos);
a post whose files take long to download. **Expected:** it comes over once, and nothing goes back to the group.
**Actual:** the room had it twice and the bot posted it in the group again. **Cause:** Telegram sent the update again
when the webhook didn't answer in time, while the first was still downloading. Neither saw the other's mapping before
downloading; the second saved after the first, and its `forgetStale` deleted the first's mapping as if it were stale.
The worker then found the first message came from nowhere and sent it to the group. **Fix:** `bringOver` checks
again in its save's transaction (writes go one at a time) and leaves a message brought over meanwhile. Test:
`telegram.test.ts` "… comes over once, and isn't sent back (QA BUG-291)" (fails without; the stub's `slowFile`).

## BUG-290 — Changes made while the room's subscription was set up (Medium, Web and Android)

**Steps:** open a room on a slow network (the subscribe request takes a moment longer than the page); meanwhile
someone edits a message on screen, deletes another and reacts to a third. **Expected:** all three show once the room
is live. **Actual:** none did, until a reload; the deleted message kept its text. Found by the randomized run (Ada's
window had a message's text from before Bob's edit), then held: the realtime subscribe alone 3 s. **Cause:** the page
and the subscription are set up side by side, and what changes between the page's read and the server having the
subscription reaches neither. QA BUG-61's catch-up fetched only messages newer than the window. **Fix:** the catch-up
also fetches what changed in the window since its newest `updated` (the reconnect's `refreshWindow`), web
`controller.ts` and the app's `RoomController`. One small request, after the room shows, only when the subscription
came after the page. Tests: `load.test.ts` "QA BUG-290: …" (fails without), `ServicesTest` "QA BUG-290 …" (the
subscribe held by an interceptor).

## BUG-289 — Mentions & replies under test (Medium, Android)

`UiMentionsTest` "swiping Mentions and replies to the right goes back to the rooms" failed on every run: "performMeasureAndLayout
called during measure layout", the first page never shown. §76 made a page from the top call `list.scrollToItem(0)` in
the load's coroutine, in the same moment as `items` changed: the list was measured again at once, with the old rows,
and here inside a frame. On a phone that scroll also comes before the new rows, the very order §76 meant to avoid.
**Fix:** the load bumps a counter and a `LaunchedEffect` on it scrolls, after the new rows are composed
(`InboxScreen`). Test: that `UiMentionsTest` (fails without).

## BUG-287, BUG-288 (Low)

- **BUG-287:** `prepareImage` (web) and `ImagePrep` (app) re-encode every still WebP as JPEG (QA BUG-26: PocketBase
  thumbnails a WebP as PNG), which has no transparency. A WebP whose header says it has some (VP8X's alpha flag, or
  VP8L's alpha bit, `webpHasAlpha`) is now re-encoded as PNG, as a PNG is. Tests: `image.test.ts` "webpHasAlpha" and
  "BUG-287: …", `ImagePrepTest` (a transparent WebP from `Bitmap.compress`; Robolectric doesn't run `ImageDecoder`,
  so the decision, `asPng`, is what is tested).
- **BUG-288:** `narrow.css` takes the section heads' side padding off; Hidden & archived's summary kept its own margin
  (`18px 6px 0 4px`). It is now `10px 0 0` there. Test: `mobile.spec.ts` "on a phone, Hidden & archived lines up…".

## Checked and fine

- An animated WebP is sent as it is and its tile loads the file; a plain still WebP still becomes JPEG.
- A tab whose session was revoked by a password change elsewhere hears nothing more of a private room it shows, and
  doesn't learn of a new private room it is in (the server drops its subscriptions). It finds out on a refused change or
  after 5 minutes away, as designed (§22.2); the app now within moments (ANDROID.md §78).
- An edit made while away from a room, during a slow switch or during a slow reload shows.
- The randomized run, after the fix: no missing, extra or stale messages, edits or reactions in either client.
- `ServicesTest`'s BUG-160 test timed out once with e2e running alongside; it passed alone twice.

## Noted, not changed

- With every API request routed through Playwright and held, Chrome warns that the `modulepreload`ed chunks weren't
  used within seconds: they are `app.js`'s static imports, used when it runs; not seen without the routing.
- The empty home's 👋 shows as a box in headless Chromium without an emoji font (the machine's fonts, not the app).

# QA pass 43 — heavy testing, 2026-11-23

After the text size (§7.8), Radix violet, the room rows' visibility marks, reactions seen in their room (§41.4),
reactions without chips (§20.3), compressed answers (PERF.md §15) and the search limit (SEC-4). Suites first, at nice
19: typecheck, lint and the sink guard; unit + component 919/919; Go; integration 583/583; the Android unit and
Robolectric tests; Chromium e2e after the fixes. Then, on a throwaway server with the production build: compression
probed with raw requests (gzip and plain pages with one ETag, `If-None-Match` → 304, HEAD, the assets' `.br`/`.gz` by
`Accept-Encoding` including `br;q=0` and `identity`, `If-Modified-Since`, ranges, 404s, error answers); the search
limit with rate limits on (25 searches at once as a person and as a guest of an Open Air room: 20 answered, then one
every 2 s; plain pages never counted); reactions seen step by step (a reaction to a read message, the room marked again
at the same position, a reaction to a message after the mark, unreact and react again) and `POST /api/chat/reads` with
odd bodies; and the web in headless Chromium at 1100 px light/dark, 800 px and 390 px (touch), at Small, Medium and
Large text, every screen and popup (room and attach menus, the author menu, the emoji picker, the "@" and ":" lists, a
message's buttons, search, room access, Jump to, Settings, Mentions & replies) measured for anything past the window's
edges, screenshots read. Numbering continues from BUG-291.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-292 | Medium | Web, menus | At the Large text size on a phone, the room menu ran 39 px off the left edge (its icons cut off) and the attach menu off the right | web, app n/a (Compose's menus fit the screen) | Fixed |
| BUG-293 | Low | Web, composer | At the Medium and Large text sizes on a phone, the composer's "@" and ":" lists ran past the right edge, the handles cut off | web, app n/a (its lists fill the composer's width) | Fixed |
| BUG-294 | Medium | Android, room | Tapping the quote of a far original opened the history around it, but not with the original on screen: it sat at the top edge or off it, and you had to scroll to find it | app, web n/a (it scrolls the DOM row into view) | Fixed |

## BUG-292 — Menus off the screen at a larger text size (Medium)

**Steps:** Settings → Text size → Large, on a phone (390 px); open a room's ⋯ menu, or the composer's attach menu.
**Expected:** the menu on screen. **Actual:** the room menu reached from -39 px (its icons and the start of its labels
cut off), the attach menu to 429 px. **Cause:** `.menu-items` has `min-width: 17.5rem`, which at 150% is 420 px, wider
than the phone; anchored at its right (or left) edge, it ran out the other side. **Fix:** `min-width` and `max-width`
are at most `100vw - 1rem` (`menus.css`). Test: `mobile.spec.ts` "on a phone at the Large text size…" (fails without).

## BUG-293 — The "@" and ":" lists past the right edge (Low)

**Steps:** Text size Medium or Large, on a phone; type "@" (or ":fi") in the composer. **Expected:** the list on
screen. **Actual:** it started at the textarea's left edge (68–81 px, after the attach button) and, 18rem wide, ended at
428–447 px: the handles were cut off. **Cause:** `.emoji-suggest`'s width was capped at the window's, but not its left
edge. **Fix:** its `left` is moved left as far as it takes to end 0.5rem inside the window (`emoji.css`). Test: the same
`mobile.spec.ts` test (fails without).

## BUG-294 — A far original not on screen after tapping its quote (Medium, Android)

**Steps:** in a room of 600 messages, at the bottom, tap the quote of a reply to message 3 (or any original outside
the messages loaded). **Expected:** the original on screen, a quarter of the list above the bottom, highlighted.
**Actual:** the history around it opened, but the original was at the top edge, cut off (or above it, out of view).
An original already loaded was fine. **Cause:** `RoomScreen`'s `Scroll.Target` took the target's index from
`vm.rows`, which has the new window at once, and scrolled the list before it was composed with it: `scrollToItem`
and the quarter raise were measured on the old rows (other messages, other heights), and the new rows then came in
under that position (logged on the emulator: index 33 + 56 px, the target at 1776 of 1832 px). Second, near the start
of the history the list can't bring the target down to the bottom, and the raise still lifted it a quarter more.
**Fix:** the scrolls wait for the rows the list was composed with (`composed`, set in a `SideEffect`; `Scroll.Bottom`
already waited for its newest row), for up to 5 s (1 s timed out on the emulator, leaving the list unscrolled), and the
raise only brings the target up to the quarter line. Checked on the emulator: originals 3, 20, 300 and 500 messages
back from the bottom. Test: `UiFeaturesTest` "a quote of an original outside the window shows the original" (it passes
without the fix too: Robolectric composes before the scroll runs, so the race shows only on a device).

## Checked and fine

- Compression: a page's ETag is the same gzipped and plain, and a gzipped client's `If-None-Match` gets a bodiless 304;
  assets go precompressed by preference (brotli unless refused), 304 and 206 as before; errors and HEADs untouched.
- The search limit counts searches only (a `q` of punctuation is a search of it, as the page treats it), by account or
  by guest IP, and says "Too many searches. Wait a moment and try again."
- Reactions seen: a reaction to a read message is new until the room is marked again (even at the same position);
  one to a message after the read position stays new until that is read; a reaction taken back and given again is new.
- `POST /api/chat/reads` refuses a number or empty `at`, clamps a future one to now, never moves back for a past one.
- The rows' marks ("#" public, a lock private, a globe Open Air), reactions without chips and the violet in both
  themes; no sideways scroll on any screen at any text size; no console errors.

## Noted, not changed

- A HEAD of a message page has no `Content-Length` (net/http drops the body; clients don't HEAD pages).
- Emoji show as boxes in headless Chromium without an emoji font (the machine's fonts, as before).

# QA pass 44 — heavy testing, 2026-11-28

Suites first, at nice 19: typecheck, lint and the sink guard; unit + component 928/928; Go; integration 582/582 (6
skipped); Chromium e2e 95/95; the Android unit and Robolectric tests (`:core:data` 137, `:app` 99). All green before
any change. Then, on a throwaway server with the production build and made-up people (400 messages in a room, mentions,
replies, links): two people side by side in Chromium, Firefox and WebKit sending, editing, replying, reacting, deleting,
searching, Jump to, Mentions & replies, DMs from an author's name, new rooms and their access dialog, attachments (two
images, a video and a text file in one message), the viewer and the media grid; the web at 1100 px and 390 px (touch),
light and dark, every screen's popups measured for anything past the window's edges; odd content (a 100-character word,
a 200-character link, mixed RTL, Zalgo, markup as text, blank lines, a 45-character room name); a guest's home, an
Open Air room, a public room, a missing room and collection. The Android app (debug build) on the Android 9 emulator
against the same server: adding an account on a second server, the folded room list's unread rooms and live counts,
a room at its first unread, sending, the message sheet's Edit and Reply, Settings (a taken name, Dark, Large), and the
console of every page and the app's logcat throughout. Numbering continues from BUG-294.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-296 | Medium | Android, room | Reply or Edit from a message's sheet put the cursor in the message box but left the keyboard closed: you had to tap the box again | app, web n/a (its buttons focus the box itself, no sheet) | Fixed |
| BUG-299 | Medium | Web, phone | Editing a message on a phone had no way to cancel: no Esc on a phone's keyboard, no button; the hint said "Enter to save · Esc to cancel" | web, app n/a (its bar has ✓ and ×) | Fixed |
| BUG-295 | Low | Web, attachments | After sending a video with other files, the sender's tab asked for the video's revoked local preview about 30 times over 15 s (a console error each) | web, app n/a (no blob: previews) | Fixed |
| BUG-297 | Low | Android, composer | The edit bar said "Enter to save · Esc to cancel" on a phone without a hardware keyboard, where Enter makes a new line and there is no Esc | app, web | Fixed |
| BUG-298 | Low | Web, room | On a phone, "Beginning of #…" for a long room name, a load error or a service line ran from edge to edge of the screen: no gutter | web, app n/a (its notice has the list's padding) | Fixed |

## BUG-296 — The keyboard stayed closed after Reply or Edit (Medium, Android)

**Steps:** in a room, long-press a message, tap Reply (or Edit on your own). **Expected:** the message box focused,
with the keyboard open, as after tapping the box. **Actual:** the cursor was in the box, but no keyboard: tapping the
box once more opened it (`mInputShown=false` on the emulator). **Cause:** the sheet's items asked the box for focus
straight away, while the sheet (a window of its own) still had the window focus: Compose moved its focus, but the
keyboard is only shown for the focused window. **Fix:** the items count a request (`focusAsked`); an effect waits a frame
and for the room's window to have the focus again, then focuses the box and shows the keyboard (`RoomScreen`). Checked on
the emulator (`mInputShown=true` for both). Test: `UiFeaturesTest` "edits show as edited" checks the box is focused
(Robolectric has no keyboard, so the keyboard itself is checked on the emulator only).

## BUG-299 — No way to cancel an edit on a phone (Medium, Web)

**Steps:** on a phone (390 px, touch), tap your message, Edit. **Expected:** a way to save and to cancel. **Actual:** the
box and "Enter to save · Esc to cancel" under it: no buttons, and a phone's keyboard has no Esc, so the only ways out were
saving or leaving the room. **Fix:** on a screen without hover (`(hover: none)`, as the key hints of BUG-266), the edit
box has Save and Cancel buttons (the delete confirm's style, Save in the accent) and no key hint; a mouse and keyboard
keep the hint (`messages.ts`, `composer.css`). Test: `mobile.spec.ts` "on a phone, editing a message has Save and Cancel
buttons…" (fails without).

## BUG-295 — A sent video's preview asked for again and again (Low, Web)

**Steps:** attach two images, a video and a file, send. **Expected:** nothing in the console. **Actual:** 14–30
`net::ERR_FILE_NOT_FOUND` for the video's `blob:` URL over about 15 s, with a growing gap (300 ms, 350 ms, …). One video
alone mostly didn't. **Cause:** once the server has the files, the server's copy of the message replaces the pending one
and its previews are revoked at once; the pending copy's `<video>` (its first frame, `preload=metadata`) was often still
loading, and Chromium retries a failed media load about 30 times even out of the page. **Fix:** a sent message's previews
are released a minute later (`revokeLocal(msg, 6e4)`, `writes.ts`); discarding a failed send and leaving the room still
release them at once. Test: `attachments.test.ts` "a pending message shows local previews…" (the release is put off by a
minute).

## BUG-297, BUG-298 (Low)

- **BUG-297:** Android's edit bar showed the web's key hint on a touch screen (the web's side is BUG-299). It shows it only with a hardware keyboard
  (`keyboard == QWERTY`, not hidden), else the message being edited, as the reply bar shows its quote (`Composer`). The
  emulator has a hardware keyboard, so it shows the hint there. Test: `UiFeaturesTest` "edits show as edited".
- **BUG-298:** `.beginning`, `.load-error` and `.service` had no side padding (`room.css`): a long word wrapped against
  the screen's edges (2.5 px from them on a phone). They have 1rem. Test: `mobile.spec.ts` "on a phone, "Beginning of #…"
  keeps a gutter…" (fails without).

The budget: the critical path was at exactly 66.00 KB, and BUG-295, BUG-298 and BUG-299 (all in the room view, which
loads first) took it to 66.12 KB: raised to 66.25 KB (docs/history/BUDGETS.md).

## Checked and fine

- Two people live in all three engines: sends, edits, replies with their quote, reactions, deletes and their
  placeholder, search highlighting each word, Jump to, Mentions & replies, a DM opened from an author's name.
- Odd content shows as text and wraps: markup, an `onerror` attribute, RTL, Zalgo, blank lines and indents, a long link.
- A guest sees the Open Air rooms, reads one with the "You're reading as a guest" line, and gets "This room doesn't
  exist" for a public room, a missing one and a missing collection (their 404s are the expected answers).
- Android: a second server's account beside the first, the folded Rooms section listing only unread rooms, live counts
  and the "@" mark, the room opening at its first unread, sending, a taken display name explained under the field, Dark
  and Large; the list's last row clears the navigation bar.

## Noted, not changed

- WebKit logged "Refused to apply a stylesheet…" (`style-src-elem`, inline) on every screenshot: Playwright's own style
  for hiding the caret, not the app's (no screenshot, no error).
- At the Large text size the Android room title has little room beside the three header buttons ("#ge…" for #general):
  Large scales the whole interface, buttons too, as on the web.
- The emulator's helper `~/.local/bin/emu-pb.sh` starts plain `bin/pocketbase` (no Go routes), so the app talks to it as
  to an old server (no unread counts, the records API for pages); this pass used `bin/chirkle-server` on another port.

# QA pass 45 — heavy testing, the parts pass 44 left, 2026-11-28

The same server and people as pass 44, on what it didn't cover: selecting several messages, forwarding them to a DM
and deleting them; collections (making one, uploading into it, a file that isn't an image, making it public, another
person subscribing, "1 new" live); Jump to (recency, filtering, "Nothing found.", Escape); the profile page (a handle's
rules and a taken one, an empty or long display name, markup as a name, the password's three errors, a picture of the
wrong type, adding and removing one); a private room, its access dialog, an invite link copied, opened by someone
signed in, by a guest, and revoked; Mentions & replies and opening an item at its message; hiding a room, archiving and
unarchiving it as seen by someone else; the composer's keys (↑ to edit the last message, Esc, Ctrl+↑/↓ through replies,
@ and : suggestions, Ctrl+/); sending while offline and Retry; every dialog at 360 px with touch. The Android app on the
emulator: the forward sheet, switching between accounts on two servers, the room list's private rooms and collections.
Numbering continues from BUG-299.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-300 | Low | Web, forward | The Forward dialog showed "#" for every room, a private or Open Air one too, where everything else shows its lock or globe (§23) | web, app n/a (its sheet shows them) | Fixed |
| BUG-301 | Low | Web, sidebar | The open collection's item count was grey on the light theme's purple row: 1.2:1, hardly readable | web, app n/a (no open row in its list) | Fixed |
| BUG-302 | Low | Android, avatars | A picture that failed to load left an empty coloured circle, not the initials (§15) | app, web n/a (it falls back on `error` already) | Fixed |

## BUG-300 — "#" for every room in the Forward dialog (Low, Web)

**Steps:** select a message, Forward. **Expected:** each room with the icon it has in the sidebar and Jump to: "#",
the lock, the globe ("shown everywhere with the same names and icons", §23). **Actual:** "#" for all of them, an Open
Air room and your private rooms too; the Android app's sheet shows them. **Fix:** a private or Open Air room's tile has
the lock or globe (`forward.ts`), the switcher's size (`selection.css`). Test: `user-search.test.ts` "forward dialog:
each room's icon says who can see it".

## BUG-301 — The open collection's count unreadable (Low, Web)

**Steps:** light theme, open a collection with items. **Expected:** its row's count readable, like the name.
**Actual:** the count kept `--dim` on the row's accent fill: 1.24:1. **Fix:** on the open row it takes `--row-on-icon`
(white on the light theme's accent, the accent on the dark theme's well) (`room-list.css`). Test: `collections.spec.ts`
"make one, save from the chat…" measures it (4.5:1 at least; fails without). axe passed it before: it leaves out a text
node that sits beside a visually hidden word.

## BUG-302 — An empty circle for a picture that doesn't load (Low, Android)

**Seen:** on the emulator's Accounts screen, the account on the other server had an empty teal circle where its
picture should be; once that account was in use the picture showed, and then on the Accounts screen too (it couldn't
be made to fail again). **Cause:** `Avatar` showed the initials only for someone without a picture; with one, it drew
the picture on the coloured circle, so a picture that never came left the circle bare. The web swaps a failing picture
for the initials (§15). **Fix:** `AsyncImage`'s `onError` shows the initials (`Avatar.kt`). Test: `UiFeaturesTest` "a
picture that doesn't load shows the initials" (a file the server doesn't have; fails without).

## Checked and fine

- Selecting three messages, forwarding them to a DM (the other person's DM count goes up live), and deleting two with
  the confirm step.
- Collections: a text file refused by name, the rest uploaded; subscribing, "1 new" live in the subscriber's sidebar and
  "1 new since your last visit" on the page.
- The profile page's messages for every wrong handle, name and password; a video refused as a picture.
- An invite link: the page for someone signed in, Join, the creator's member count live; a guest asked to log in; a
  revoked link "doesn't work" (the 404s are the expected answers).
- Archived: the other person loses the composer, Edit and reactions, and gets them back on unarchive.
- Offline: "Not sent." with Retry and Discard; Retry sends it after the other person's newer message.

## Noted, not changed

- WebKit downloads the preloaded font twice (and warns it was "preloaded … but not used"): it fetches a same-origin
  `@font-face` without CORS, so the preload (`crossorigin`, which Chromium and Firefox need to use it) never matches.
  Without `crossorigin` WebKit matches and Chromium double-downloads; a 48 KB font, once per browser (it is cached as
  immutable).
- After a fresh install of the debug build, the emulator took about 30 s to show the room list (no baseline profile
  yet, a debug build), with the emulator busy; not measured with a release build.
- On the web, Jump to's "most recent first" is kept in memory: after a reload, rooms are ordered by their last message
  until opened again (§32, as designed).

# QA pass 46 — heavy testing, room groups and Discover, 2026-12-12

All the suites first (`npm run check`, the Playwright e2e suite, the console client's against a real server), then the
0.10.x features through the API and in Chromium on a fresh `bin/chirkle-server`: room groups (names: lengths, emoji,
control and bidi characters, 51 groups; links: guests, joining twice, the owner joining, someone taken out and added
back, a group renamed or remade with the same id, an archived or public room in it, every wrong `days`; adding people:
yourself, unknown, banned, a DM in the group, someone else's private room put in your own group), Discover (search in
other scripts and accents, `%`, every odd `page` and `sort`), and the Room groups page (icons, the invite panel, the
people search under live changes). Numbering continues from BUG-302.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-303 | Medium | Server, Discover | Searching by owner found nobody whose name has a letter beyond ASCII (Cyrillic, "É"…), even typed exactly | server, web n/a (nothing to change), app n/a (no Discover) | Fixed |
| BUG-305 | Medium | Web, room groups | Add people: a live change (a message, a rename) emptied the search, its results and hid whom you had picked | web, app n/a (no groups yet) | Fixed |
| BUG-304 | Low | Web, room groups | The Room groups page showed "#" for every room, private and Open Air ones too (as BUG-300 in Forward) | web, app n/a (no groups yet) | Fixed |
| BUG-306 | Low | Web, room groups | Logged out and in while a group save was out, your groups stopped following your other tabs until a reload | web, app n/a (no groups yet) | Fixed |

## BUG-303 — Discover didn't find owners by a name beyond ASCII (Medium)

**Steps:** someone named "Ирина" or "Élodie" makes a public collection; in Discover search "Ирина" (or "ирина",
"élodie"). **Expected:** their collections. **Actual:** "Nothing matches". **Cause:** the query is folded as names are
(`nameKey`, Unicode), but the owner's name was compared with SQLite's `LOWER()`, which folds ASCII letters only, so
"Ирина" became "ирина" on one side and stayed "Ирина" on the other; an ASCII part of the name matched. User search had
the same in QA BUG-55. **Fix:** match the owner's `users.name_key`, folded the same way (`collections.js`). Test:
`collections.test.ts` "finds a collection by its owner's name with letters beyond ASCII…" (fails without).

## BUG-305 — The group's people search lost under a live change (Medium, Web)

**Steps:** Room groups, a group's invite panel, Add people, search someone and pick them; then anything changes live
(a message in any room, a room renamed). **Expected:** the search, its results and your pick stay. **Actual:** the page
is drawn again for any change to the rooms (it holds off only while the search field has the focus, and the pick moved
it to the button): the field emptied, the list went back to the people you share rooms with, and the one picked
vanished from sight while "Add … to 1 room" still named them. **Fix:** each panel's query and results are kept across
redraws (a search still out is asked again), and those picked are listed first (`views/groups.ts`). Test:
`groups.test.ts` (component) "keeps the people search, what it found and who is picked…".

## BUG-304 — "#" for every room on the Room groups page (Low, Web)

**Steps:** a private and an Open Air room; open Room groups. **Expected:** the lock and the globe, as in the sidebar
next to it (§23). **Actual:** "#" for all. **Fix:** the row's icon by the room's visibility, with its name for screen
readers (`views/groups.ts`, `discover.css`). Test: `groups.test.ts` (component) "marks a private room with its lock…".

## BUG-306 — Groups no longer live after logging out during a save (Low, Web)

**Cause:** `stop()` set the count of saves out to 0, and the save from before then took it to -1 when it finished;
with it non-zero, every live change and reload of your groups was ignored until the page was reloaded. **Fix:** only a
save of the running session counts down (`groups.ts`). Test: `tests/unit/groups.test.ts` (fails without).

## Test fixed

- `mobile.spec.ts` "a long room name in the composer's placeholder…" measured the selection bar's buttons before the
  lazily loaded bar had drawn them (0 found, so 0 lines) when the machine was busy; it waits for Cancel now.

## Checked and fine

- Group links: guests preview but can't join; joining again or as the link's owner counts no use; someone taken out of
  one room is offered only the others and isn't put back, until added back by hand (the route or the members list);
  a renamed group's link dies and stays dead when a group of the old id is made again; archived, public and DM rooms
  are never joined; Bob can't invite to (or add himself to) Alice's private room by putting it in a group of his.
- Discover: `%` and `_` are letters, odd pages answer, a bad sort is a 400.
- The console client's suite against the server, with its workers on (with `ACCOUNT_CRON=off` the export test waits
  forever, as expected).

## Noted, not changed

- A banned person's public collections stay in Discover (their messages stay too; a ban ends sessions, it doesn't hide
  what they made). For a decision.
- Discover's "Show more" pages by offset: following cards on Popular reorders it, so the next page can repeat or skip
  one. Rare and harmless; keyset paging would fix it.

# QA pass 47 — heavy testing, answers that come late or not at all, 2026-12-23

All the suites first, on the code as it was: `npm run check`, the Playwright e2e suite, the console client's against a
real server, the app's data and UI tests: all green. Then the web views, the room controller and the app's screens read
for what a slow, failed or overtaken answer does, and for what a change made meanwhile does. Each bug below was first
shown by a test that failed on the unfixed code, in each client named in "Fix in", except where its section says
otherwise. Numbering continues from BUG-306.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-307 | Medium | Mentions & replies | Something new while older rows were shown took some of them off the list, and Show older skipped them | web, app | Fixed |
| BUG-309 | Medium | Web, profile | A moderator who changed their name, picture or handle lost the moderator's tools until a reload | web, app n/a (keeps the whole session) | Fixed |
| BUG-310 | Medium | Web, collections | Items the viewer stepped on to were missing from the grid, for good | web, app n/a (its viewer has its own list) | Fixed |
| BUG-311 | Medium | Room groups | An open invite panel named the group's old rooms after one was moved in, while its link let people into the new one too | web, app | Fixed |
| BUG-322 | Medium | App, collections | The network failing just as more than a page was added to an open collection ended the app | web n/a (handles it), app | Fixed |
| BUG-325 | Medium | Rooms | Sent from history while the latest messages couldn't be loaded, a message hid all those in between; and the failure wasn't said | web, app | Fixed |
| BUG-326 | Medium | Rooms | After a reconnect, missed messages were skipped for good when a page failed, or a new one came while over 50 were fetched | web, app | Fixed |
| BUG-308 | Low | Mentions & replies | What came, or was taken away, while a page was loading was missed; a failed first load had no Retry (web) | web, app | Fixed |
| BUG-312 | Low | Web, people search | Emptying the field while a search was out said "Couldn't search" | web, app n/a (ends on "Type a name.") | Fixed |
| BUG-313 | Low | Web, log in | An answer that came after switching forms showed on the other form | web, app n/a (can't switch meanwhile) | Fixed |
| BUG-314 | Low | Web, log in | The site's settings coming in took the focus from the field being typed in, and the error shown | web, app n/a (Compose keeps both) | Fixed |
| BUG-315 | Low | Web, rooms | A kept room opened at a message and left again was there twice, one live and hidden until a reload | web, app n/a (keeps no views) | Fixed |
| BUG-316 | Low | Web, collections | A refused Subscribe read "subscribe Too many requests." | web, app n/a (has its own words) | Fixed |
| BUG-317 | Low | Web | A handle changed in another tab, or being made a moderator, wasn't followed | web, app n/a (has no tabs) | Fixed |
| BUG-318 | Low | Web, room groups | "Couldn't save your groups" stayed in the sidebar after a later save worked | web, app n/a (a snackbar, which goes) | Fixed |
| BUG-319 | Low | Web, home | New message and New room did nothing when their form was open already | web, app n/a (no home cards) | Fixed |
| BUG-320 | Low | Mentions & replies | What came while the tab or the app was in the background counted as seen | web, app | Fixed |
| BUG-321 | Low | App, searches | Typing on while a search was out showed "Couldn't load" or "Couldn't search" for a moment | web n/a (drops the old one), app | Fixed |
| BUG-323 | Low | Message search | A failed search kept the last one's results and couldn't be tried again; in the app, Search pressed early got stuck | web, app | Fixed |
| BUG-324 | Low | Web, sidebar | Mentions & replies kept the old name of someone renamed | web, app n/a (drawn from the store) | Fixed |

## BUG-326 — Missed messages skipped after a reconnect (Medium)

**Steps:** (1) lose the connection, miss a message, reconnect while the fetch of what was missed fails, then get a new
message; or (2) miss more than 50, and get a new one while the first page of them is fetched. **Expected:** everything,
in order, or a way to load the rest. **Actual:** the new message went right after the last one before the gap; what was
between wasn't shown, nor fetched by the next reconnect, until the room was opened again. In (2) with 60 missed, 10 were
gone. **Cause:** each page was asked for from the window's last message, which by then was the new one. **Fix:**
`gapFill` goes on from the last message of the page before; when a page fails, the window ends at the gap, as history
does ("Jump to latest", and scrolling loads on), and the next reconnect goes on from there (`controller.ts`,
`RoomController.kt`). Tests: `room/load.test.ts` "no gaps in the history", `EdgesTest.kt`.

## BUG-325 — A message sent from history hid those in between (Medium)

**Steps:** open an old message by its link, send something while the latest page fails to load. **Actual:** it was put
right after the old messages, and scrolling down went on from it, past everything between; "Jump to latest" failing
said nothing at all. **Fix:** the message waits aside until the window is at the live edge, as unsent ones do; a failed
jump says "Couldn't load the latest messages. Check your connection." The app sends through its outbox and had only the
silent jump, fixed there by the same change without a test of its own. Test: `room/load.test.ts`.

## BUG-307, BUG-308, BUG-320 — Mentions & replies while things change (Medium, Low, Low)

**Cause:** something new loads the first page again. It replaced the whole list but kept how far Show older had got
(307); it was ignored while another page was loading, as was a row's removal (308); and it marked everything seen in a
hidden tab (320). **Fix:** the first page is put over the rows shown, unless more than a page is new (the list then
starts over); a load asked for meanwhile follows; rows taken away stay away; nothing is seen while away, and it is on
coming back (`views/inbox.ts`, `InboxScreen.kt`). Tests: `inbox.test.ts`, `UiSlowAnswersTest.kt`. In the app, the
removal in 308 was hidden before by the list loading again, and showed once 307 was fixed; something new there was
caught up with anyway.

## BUG-309, BUG-317 — You, half updated (Medium, Low, Web)

**Cause:** a profile change was answered with the fields the profile page shows, and that replaced you in the store,
without `moderator` and `no_dms` (309); changes from other tabs were compared by name and picture only (317).
**Fix:** `api.ts` answers with the session's user; `app.ts` compares all of it. Tests: `profile.test.ts`,
`app.test.ts`.

## BUG-310, BUG-316 — The collection page (Medium, Low, Web)

**Steps (310):** a collection of more than a page; open the last item shown, step on, close the viewer, scroll down.
**Actual:** the page the viewer fetched was never drawn, and the next one was drawn after the gap. **Fix:** every item
fetched that isn't in the grid is drawn, whoever fetched it. 316 joined a word meant for code to the reason. Test:
`collection-page.test.ts`.

## BUG-311 — The invite panel's old rooms (Medium)

**Steps:** Room groups, a group's invite panel open ("Joins #a."); move #b into the group. **Expected:** "Joins #a and
#b.". **Actual:** "Joins #a.", though a link goes by the group as it is when opened, so #b was shared too without a word.
**Fix:** the panel asks again when the group's rooms, or who can see them, change, once the save is in. Tests:
`groups.test.ts`, `UiSlowAnswersTest.kt`.

## BUG-321, BUG-322, BUG-323 — Searches, and the app's collection page (Low, Medium, Low)

- 321: `runCatching` also catches a coroutine's cancellation, so a search typed over "failed". `attempt` (core/data)
  lets it through; used by Discover, the people and forward searches, message search and the collection page.
- 322: the second of two requests in `CollectionScreen.newer` had no catch.
- 323: the words counted as searched before their results were in. Tests: `room/search-retry.test.ts`,
  `UiSlowAnswersTest.kt`.

## BUG-312 to BUG-315, BUG-318, BUG-319, BUG-324 (Low, Web)

Tests, in that order: `user-search.test.ts`, `login.test.ts` (313 and 314), `app.test.ts`, `groups.test.ts`,
`rooms.test.ts` (319 and 324).

## Test fixed

- `UiGapsTest` "select several messages, forward them together…" went on once the server had the forward, though the
  app might not have its answer yet and still be selecting: it failed now and then in full runs, and every time with
  that answer slowed down, on the old code too. It waits for "2 messages forwarded." now.

## Checked and fine

- The console client's reconnect: one page of 200, and past that the room is in history until you go to the latest.
- By reading only: edits, deletes and reactions going one at a time per message; drafts; the access dialog; pins;
  notifications between tabs; the server's reactions and room access rules.

## Not covered

- The Telegram bridge, linked instances and the Go server had their suites run, but weren't read again. The app was
  tested under Robolectric, not on a phone.

# QA pass 48 — heavy testing, 0.15–0.17 (saved messages, voice, kept attachments), 2026-12-27

All the suites first, on 0.17.2 as it was: `npm run check` (unit + component 1013/1013, integration 606 with 6
skipped, Go, the budgets), the Playwright e2e suite (106 passed, 1 skipped), the app's unit and Robolectric tests, and
the console client's against a real server (one failure, see "Test fixed"). Then, on a fresh `bin/chirkle-server` with
the production build and made-up people, in Chromium with a stand-in microphone (desktop 1100×720, phones at 320–412 px
with touch, a tablet at 768): the API by hand (odd text lengths, NUL and bidi characters, spoofed authors, others'
edits, odd page kinds, limits and searches, bad bodies; saved messages renamed, archived, made public, given members,
hidden, invited to, pinned in, put in a group; a dozen people reacting to one message at the same moment, eight pins at
once, an edit racing reactions), saved messages and Forward to them, a guest at every route on a server with no Open
Air rooms and their way back after logging in, attachments kept in a room's composer through room switches past the
kept rooms and through a send, sending offline, and the voice recorder: record, pause, send, Escape, the backdrop,
offline, Back, and the player on every width. Numbering continues from BUG-326.

| # | Severity | Area | Summary | Fix in | Status |
|---|---|---|---|---|---|
| BUG-327 | Medium | Web | A feature that loads on first use (the recorder, search, the emoji picker, Forward, the viewer, …) and failed to load offline kept failing once the connection was back, until a reload | web, app n/a (no chunks loaded on use) | Fixed |
| BUG-328 | Medium | Web, voice | Back while recording left the recorder open, still recording, over the other room, and Send posted to the room left | web, app n/a (the recorder is a sheet of the room's screen: Back closes it) | Fixed |
| BUG-329 | Low | Web, audio | On a phone, or beside the sidebar on a tablet, the audio player left its name 0–60 px: "Voice message" read "V…", or nothing at 320 px | web, app n/a (no time shown until played: the name keeps the row) | Fixed |

## BUG-327 — A feature that failed to load offline stayed broken (Medium, Web)

**Steps:** in a room, go offline, Attach › Record audio: "The recorder couldn't be opened." Come back online and try
again. **Expected:** the recorder. **Actual:** the same error, every time, until the page was reloaded. The same for
every lazy chunk first asked for offline: search, the emoji picker, Forward, the access dialog, the viewer and media
grid, the collection pages, Discover, Room groups, the profile page. **Cause:** Chromium keeps a failed `import()` in
its module map, so later imports of the chunk's URL fail at once without asking the network; the app's callers (and
`warm.ts`) try again on the next use, which can't work. **Fix:** every lazy import goes through `lazyChunk`
(`lib/chunk.ts`): after a failure it asks for the chunk at its URL with a `?retry=` query, another module to the
browser, taking the URL from the error's message (Chromium's and Firefox's say it; without one, as in Safari, the
failure stands as before). What a retry loads is kept, so a chunk runs once. The recorder's error also goes once it
opens. Tests: `voice.spec.ts` "the recorder opens once the connection is back…" (fails without),
`tests/unit/lib/chunk.test.ts`.

## BUG-328 — The recorder stayed open over another room (Medium, Web)

**Steps:** open room A from room B, start a voice message, press the browser's Back. **Expected:** the recorder closes,
throwing the recording away, as leaving the room any other way does. **Actual:** room B showed under the recorder,
still recording with the microphone on; Send posted the recording to room A, which you had left. Jump to (Ctrl+K) works over the
recorder and leaves the room the same way; the collection picker and save menu had the same gap (seen in the code,
not tried). **Cause:** a
room left is kept (parked, §7.5), not torn down, and these closed only on teardown; `park()` closed the pickers,
Forward and the access dialog only. **Fix:** `park()` also closes the recorder (`composer.closeRecorder`) and the
collection dialogs (`closeDialogs` in `room/badges.ts`), also when their chunk is still loading. Test: `voice.spec.ts`
"leaving the room with Back while recording…" (fails without); Jump to over the recorder was checked by hand
after the fix.

## BUG-329 — The audio player's name squeezed out (Low, Web)

**Steps:** a voice message (or any audio file) on a phone. **Expected:** "Voice message" readable. **Actual:** the card
is 22rem wide only where there is room; in a 265 px message column the play button, the time, 1× and the download link
left the name 35 px ("…"), 0 px at 320 px, 56 px beside the sidebar at 768 px. **Fix:** the card's list item is a size
container; narrower than 22rem, the name and time take the first row and the seek bar, speed and download the second
(`attachments.css`): 98 px at 320, all of it from 360 px on. Test: `mobile.spec.ts` "on a phone, an audio player shows
the whole of a voice message's name" (fails without).

The budget: the critical path went from 74.26 KB to 74.91 KB of 75 KB (BUG-327's 35 wrapped imports and helper,
BUG-329's container rules); not raised.

## Test fixed

- The console client's `TestFindingThings` failed in full runs (twice in a row here), never alone: Bob signed up before
  Ada's 230 messages, so the room had 100+ unread for him, and when the counts came in before the test pressed Ctrl+K
  the client rightly opened the room at its first unread (the needle), where "hay 229" isn't. Bob signs up after them
  now. With it, the client's suite passes against the server.
- `attachments.spec.ts` "an audio file's long name…" checked the one-row player at 390 px too (the time before the speed
  button); BUG-329 puts the time over the speed and download buttons in a narrow card, so there it checks the time
  stays inside the card.

## Checked and fine

- The API: blank and whitespace-only text refused, 2000 characters taken and 2001 refused, another's author or edit
  refused, `created` not changeable, unknown page kinds and missing cursors a 400, searches with quotes and SQL as
  text; saved messages can't be renamed, archived, made public, given members, invited to or added to through a
  group, still take notes with DMs turned off, and nobody else can read them.
- Twelve people reacting at the same moment, eight pins at once, an edit with five reactions: nothing lost.
- Saved messages first in Forward, "Forwarded from" kept; a guest sent to the login page from every route and back to
  the message link asked for after logging in.
- Kept attachments: back after six other rooms (past the three kept views), gone after sending; sent offline, the
  message keeps its file with "Not sent.", Retry and Discard.
- The recorder lets go of the microphone on Send, Cancel, Escape and the backdrop; ten files and long names on a
  360 px phone stay within the screen.

## Not covered

- Firefox and WebKit (not installed here; CI runs the new tests in both: WebKit skips the recorder's, having no
  MediaRecorder). The app on a phone: its tests were run under Robolectric only. The Telegram bridge and linked
  instances, again.
