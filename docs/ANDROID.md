# Chirkle — Android App Design Document

| | |
|---|---|
| **Status** | **Active (frozen 2026-10-21, unfrozen 2026-10-23, §18): web features and fixes are ported, see [`CLAUDE.md`](../CLAUDE.md).** Built (2026-10-18): what changed in implementation is §16. Several servers and accounts: §17 (2026-10-19) |
| **Date** | 2026-10-18 |
| **Scope** | A native Android client with the web app's features (§1–§14); the server additions it needs: push notifications §8, App Links §9.4, minimum app version §12.4 |

Code and tests cite this document by section number, prefixed `A` to tell it from [`DESIGN.md`](DESIGN.md) (e.g.
`A§6.3`); `§n` alone means DESIGN.md. **Don't renumber sections:** append new ones, and mark obsolete ones as such
instead of deleting them.

---

## 1. Summary

The Android app is a native client for any server running the chat (several at once, §17), written in **Kotlin** with
**Jetpack Compose**. It does everything the web app does, with the same rules and limits, and adds notifications of
DMs and replies (which a phone chat app can't do without), found by a periodic background check, without Google
services (§21).

It is built to be **lightweight and fast**: a download under 6 MB, a first frame in under 500 ms, a room that was open
before shown in under 100 ms. Every screen reads a local SQLite database first; the network only writes to it.

An earlier Expo (React Native) app was removed on 2026-10-18. This one replaces it: native code is how we meet the size
and speed goals.

## 2. Goals and non-goals

### Goals

1. **Parity with the web app.** Every feature in the README works the same way (§3 lists them all). Access control stays
   in PocketBase API rules; the app enforces the same limits as `web/src/lib/limits.ts` before the server does.
2. **Lightweight.** ≤ 6 MB download. No heavy DI framework, no RxJava, no Retrofit, no WebView for any screen, no
   Firebase or Google Play services (§21).
3. **Fast.** The budgets of §11, measured in CI and failing the build when missed, like the web's bundle budget (§7.7).
4. **Offline-tolerant.** The room list and each room's latest messages come from the local database, then the network
   fills in. Sends queue and retry safely (§17.4's client IDs).
5. **Small server footprint.** Three additions only: push (§8), the App Links file (§9.4) and a minimum app version
   (§12.4). No route the web app doesn't use is added for the app's convenience.
6. **Tested** against a real, throwaway PocketBase, like the web app (§13).

### Non-goals (v1)

These are left out on purpose. The design should not block them later.

- A tablet two-pane layout beyond what adaptive Compose gives (v1.1)
- Wear OS, Android Auto, home screen widgets
- Features the web app lacks: typing indicators, presence, calls, mentions, per-room mute (voice messages came to both
  in 0.16 and 0.17, §109)
- iOS (Kotlin Multiplatform could share `:core:data` later; nothing here should depend on Android in that module
  beyond Room and WorkManager)

## 3. Feature parity

Each web feature, the Android screen or mechanism for it, and the API it uses. Only deep links need server work.

| Web feature (DESIGN.md) | Android | API |
|---|---|---|
| Sign up, log in, invite code, session restore (§22, §24.2) | Login / Sign up screen; token in DataStore, encrypted (§10); `authRefresh` after launch, off the critical path | `users` auth, `site.invite_only` |
| Branding: title and logo (§24) | Site record cached; shown in the top bar and on the login screen | `site` |
| Room list: create, hide, archive, unread counts (§5, §18) | Rooms screen; live; hide from the row's menu; badges | `rooms`, `hidden_rooms`, `GET /api/chat/unread` |
| Room access: Private / Public / Open Air, members, who can post (§23, §23.6) | Room access sheet: three radio cards, add/remove people, the same warnings; read-only Members for others | `rooms.update` (visibility, members, writers) |
| Guests read Open Air rooms (§23.3) | Signed-out home lists Open Air rooms; read-only room; "Log in to post" bar | public rules on `rooms`, `messages` |
| Live messages, edits, soft deletes (§7.5, §7.6.1–2) | Realtime into the DB; the UI observes the DB | `/api/realtime`, `messages` |
| Full history, keyset paging (§6, §7.5) | Paging 3, both directions, `(created, id)` cursors | `messages.getList` |
| Open at the first unread, "New" line, Jump to latest (§18.5, §22.7) | Initial window around the first unread; divider item that fades; button when scrolled up | `GET /api/chat/unread/{room}`, `POST /api/chat/reads` |
| Direct messages, close and reopen (§16) | "New message" user search; DM rows in the list | `POST /api/chat/dms`, `GET /api/chat/users` |
| Avatars, profile, unique name, password, log out (§15, §22.1–2) | Profile screen; photo picker, crop and resize on the device to §15.3's sizes | `users.update`, `POST /api/chat/password` |
| Search in a room or DM (§29) | Search bar in the room's top bar, 50 results a page; picking one opens the history around it | `messages` with `text_key` filters |
| Replies, jump to the original (§19) | Long press → Reply; tap the quote to load around the original | `reply_to`, `expand` |
| Clickable links (§7.6.3) | Same rules as `lib/links.ts` (http, https, www. only); open in Custom Tabs | client only |
| Link previews (§28) | Favicon (`data:` URL) and title under the message | `messages.previews` |
| Emoji picker and reactions (§20) | `emoji2-emojipicker` in the composer; reaction chips; quick reactions in the long-press menu | `POST /api/chat/reactions` |
| Attachments: 10 files of 20 MB, progress, thumbnails, "+N", audio (§17) | System photo picker and document picker; upload with progress (§8.3); 4-tile grid; inline audio player | `messages.create` multipart, file tokens |
| Image and video viewer, swipe (§17.7) | Full-screen pager, pinch zoom; Media3 for video, in a module loaded on first use | protected files |
| Select up to 50, forward, delete together (§21) | Selection mode from long-press; forward target picker | `POST /api/chat/forward`, `POST /api/chat/delete` |
| Unread counts in sync across devices (§18.3) | `room_reads` events; launcher badge from the total (instead of the favicon, §22.4) | `room_reads`, `/api/chat/unread` |
| Drafts kept per room (§22.3) | Saved to the DB as you type, restored on open; attached files and collection items kept in memory (`Drafts.setAttached`) while visiting other rooms | client only |
| Fast room switching, prefetch (§7.5, room cache) | The DB is the cache; unread rooms prefetched (§6.3) | as above |
| Telegram bridge (§26) | Nothing extra: stand-in users and service messages (a message not delivered to a group, too) render as on the web | server only |
| Light and dark themes (§7.8) | Material 3 with the web's colours, following the system; dynamic colour off | client only |
| Paths `/r/:id`, `/r/:id/m/:msgId` (§7.1) | Android App Links on the server's domain (§9.4) | `assetlinks.json` |
| Installable PWA (§27) | Not needed: the app is the installed app | — |

**Beyond the web:** push notifications (§8). DESIGN.md §2 lists them as a non-goal for the web app; on a phone they are
what makes a chat app usable. Hidden rooms stay silent, as §13 decided.

## 4. Architecture

```
┌──────────────────────────── Android app ─────────────────────────────┐
│                                                                      │
│  Compose UI (Navigation 3)                                           │
│  login / rooms / room / search / viewer / profile / room access      │
│        │  observes UiState (StateFlow)                               │
│        ▼                                                             │
│  ViewModels  ◄──── Flow ────────────────────┐                        │
│        │                                    │                        │
│        ▼                                    │                        │
│  Repositories (rooms, messages, unread, account, search, site)       │
│        │                  │                 │                        │
│        ▼                  ▼                 │                        │
│  PbClient            WorkManager ──► Room DB (rooms, messages,       │
│  (OkHttp REST + SSE)  (sends, uploads,       reactions, drafts,      │
│        │               notify checks)        send queue)             │
└────────┼─────────────────────▲───────────────────────────────────────┘
         │ REST (JSON)  SSE    │ every ~15 min: DMs and replies (§21)
┌────────▼─────────────────────┴──┐
│  PocketBase (unchanged API)     │
└─────────────────────────────────┘
```

**One rule:** the UI reads only the local database. Network pages, realtime events and pushes all write into Room, and
its Flow queries carry the change to the screen. It is the web's room cache (§7.5) made the default for every screen:
nothing waits for the network to show what is already known.

**Why native Kotlin + Compose:** the smallest download and fastest start Android allows, and the platform's own APIs
for what a chat app needs (notifications with inline reply, the photo picker, background uploads). Rejected:

- **A WebView around the PWA:** not native, slow to start, weak notifications.
- **React Native / Expo, Flutter:** a bigger download and start cost (and we just removed an Expo app).
- **Kotlin Multiplatform shared with the web:** the web app is vanilla TypeScript; there is nothing to share.

## 5. Tech stack

| Concern | Choice | Why |
|---|---|---|
| Language | Kotlin 2.2 (K2), coroutines and Flow | Structured concurrency fits realtime and paging |
| UI | Jetpack Compose (BOM), Material 3, adaptive layouts | Declarative, no XML; one theme for light and dark |
| Navigation | Navigation 3 | The back stack is state we own; simple deep links |
| HTTP | OkHttp 5 + kotlinx.serialization | Small and fast; about 20 calls don't need Retrofit |
| Realtime | `okhttp-sse` | PocketBase realtime is Server-Sent Events, the protocol `pb.ts` speaks |
| Database | Room (SQLite, KSP) | Rooms, messages, drafts and the send queue; Flow queries drive the UI |
| Paging | Paging 3 with a `RemoteMediator` | Keyset pages both ways, the DB as the single source |
| Images | Coil 3 on the same OkHttp | Compose-first, memory and disk caches, small |
| Video and audio | Media3 ExoPlayer, its own module (§4.1) | Kept out of cold start, like the web's lazy viewer chunk |
| Background work | WorkManager | Sends and uploads survive process death; progress notifications |
| Settings and token | DataStore + an Android Keystore key (AES-GCM) | Not the deprecated `security-crypto` |
| DI | A hand-written `AppGraph`, constructor injection | No Hilt/Dagger start-up or size cost for ~15 singletons |
| Emoji | `emoji2`, `emoji2-emojipicker` | Current emoji on old Android, the system's picker UI |
| Notifications | A periodic WorkManager check (§21); no FCM | Works on every phone and every server, de-Googled ones included, with no push credentials |
| Build | Gradle version catalog, AGP 8, R8 full mode, Baseline Profiles | Small download, fast start |
| Lint | ktlint, detekt, Android lint, Compose lint | What Biome is on the web side |

**SDK levels:** minSdk 26 (Android 8.0, ~97% of active devices), targetSdk and compileSdk 36. Exact library versions
are pinned in `android/gradle/libs.versions.toml` when implementation starts, as `scripts/fetch-pocketbase.sh` pins
PocketBase.

### 5.1 Modules

```
android/
  app/              Activity, AppGraph, navigation, theme, push service, deep links
  core/data/        PbClient, Room DB, repositories, sync engine (§6), send queue
  core/ui/          colours and type, avatar, message row, linkified text, emoji
  feature/auth/     login, sign up, guest home
  feature/rooms/    room list, new room, new DM
  feature/room/     messages, composer, search, selection, room access
  feature/profile/  profile, password
  feature/viewer/   image and video viewer, Media3 (loaded on first use)
```

Few modules, for build speed. A feature module never imports another; they meet in `:app`'s navigation.

## 6. Data layer

### 6.1 `PbClient`

A port of `web/src/pb.ts` (§6): JSON or multipart requests with the auth header; a `filter()` that binds parameters as
`pb.filter()` does (never string concatenation, which prevents filter injection); the realtime protocol (one SSE
stream, the `PB_CONNECT` client id, subscriptions POSTed to `/api/realtime` and resent after reconnects with the same
backoff). It asks for the web's `MSG_FIELDS`, so it never pulls anyone's email. Every answer is closed, also one whose
call was cancelled as it arrived: left unread, its body would be read by the next request on that connection as its
status line (QA BUG-279).

**Text folding** for search (§29.1) and display names (§22.1) is a port of `foldKey` / `nameKey`: no invisible
characters, NFKC (`java.text.Normalizer`), upper then lower case, the dotted İ dropped. The web's unit cases for them
are ported as fixtures, so the two can't drift apart.

### 6.2 Database

| Table | Holds | Kept |
|---|---|---|
| `rooms` | id, name, visibility, archived, created_by, members, writers, hidden, unread, last activity | all the user can see |
| `messages` | `MSG_FIELDS` + reply, forward, files, reactions, previews; `state` (sent / pending / failed) | the latest 200 per room, for the last 30 rooms opened |
| `users` | id, name, avatar | those referenced by kept messages |
| `drafts` | room → text, reply target | until sent or cleared |
| `outbox` | client message id, room, text, files (content URIs), attempts | until the server has it |
| `site` | title, logo, invite-only flag, `min_android_version` | one row |

Messages are keyed by server id; an optimistic send uses the client-made id it will keep on the server (§17.4), so the
row never changes key and the list never jumps. A trim job drops what falls outside "Kept" after each room close.

### 6.3 Sync

1. **Launch:** show the kept room list; fetch rooms, hidden rooms and `/api/chat/unread` in parallel; prefetch the
   latest page of rooms with unread messages, as `prefetch.ts` does. To stay out of the prefetch herd (QA BUG-108;
   the web now fetches such a room at most every 30 s), a message in a room that isn't open only bumps its count; its page is fetched at launch, on a
   push, or when the room opens, never once per message.
2. **Open a room:** show the kept window at once, positioned by §18.5's rule; fetch the first unread anchor and the
   latest page in one round trip; subscribe the room's messages.
3. **Scroll:** the `RemoteMediator` fetches older or newer pages by `(created, id)` cursor with `skipTotal`.
4. **Reconnect:** after `PB_CONNECT`, resubscribe and fetch a newer page from each open room's newest kept message to
   fill the gap (`sync.ts`).
5. **Read:** `POST /api/chat/reads` up to the newest message on screen (§18.3, as far as the list shows: §25),
   debounced to 1 s. `room_reads`
   events from other devices update the counts.

**Lessons from the web, applied from the start:** one request to open a room (room cache latency, 2026-10-15), no
per-record server work on list fetches (the hooks pool, 2026-10-14), filters that use the indexes (the reply cross join,
2026-10-16).

## 7. Screens

Compose screens, one `ViewModel` and one immutable `UiState` each. Routes mirror the web's paths (§7.1), so a deep link
is a route.

| Route | Screen | Notes |
|---|---|---|
| `Login`, `SignUp` | Email and password; invite code when the site asks for one | branding from the site record |
| `Home` (guest) | Open Air rooms | log in or sign up to join in |
| `Rooms` | Rooms and DMs, unread badges, archived section | new room (with "Who can see it"), new DM |
| `Room(id, msgId?)` | Messages, composer, search, selection | `msgId` opens around a message (§6 "One message") |
| `RoomAccess(id)` | Visibility, members, who can post | creator edits; others read |
| `Viewer(roomId, msgId, file)` | Images and videos of the room, swipe between them | `:feature:viewer` |
| `Profile` | Avatar, name, password, log out | |

### 7.1 Message list (hot path)

- A `LazyColumn` with `reverseLayout = true`, so new messages land at the bottom without scroll math; item keys are
  message ids, `contentType` per kind (text, media, service, deleted, "New" line, day header).
- Rows take `@Immutable` models built off the main thread; time strings come from formatters created once (the web's
  `Intl.DateTimeFormat` rule, §7.7).
- Grouping (same author within 5 minutes, no avatar repeat) and day headers are computed in the repository, not in
  composition.
- About 300 messages in memory at once, like the web's DOM window (§7.5).
- Pinning: when you are at the bottom, new messages keep you there; scrolled up, they don't move you and the Jump to
  latest button counts them (§22.7; the scroll pinning fixes of QA pass 15 apply). A message you send is followed once
  the outbox has read it back from the database and the list has composed its row: scrolled before that, the lazy list
  keeps the old bottom row in place and the new message lands under the composer.

### 7.2 Composer

Multi-line field with the 2,000-character limit counted in code points (`textLength`); emoji, attach, send. One rounded
field holds emoji at its start and attach at its end, both kept at the bottom as the text grows to six lines, then the
send circle: the text gets the width. Enter makes
a new line; a hardware keyboard sends with Enter and Ctrl+Up/Down pick the reply as on the web, and Ctrl+/ anywhere in
the room focuses the field (web §7.6; no key badge, as the app is for touch screens; `UiPortsTest`). Replying and editing
show a bar above the field. A room you may only read shows why instead of the composer (archived, Open Air guest, not a
writer: §23.6).

### 7.3 Images and files

Thumbnails use the server's thumb sizes (§17.5), never full images in the list. File URLs carry a short-lived file
token (§17.3) fetched and shared like `lib/token.ts` (renewed after 2 minutes). Coil's cache key is the URL **without**
the token, so a room switch or a new token never downloads a thumbnail again, as the service worker does on the web
(§27.2). Full files (viewer, downloads, video) go to the server with a fresh token.

## 8. Push notifications (server addition)

The web app has none (§2); the app needs them. The server work is a collection, a hook and a worker, built like link
previews (§28.1).

### 8.1 Data model

| Collection | Field | Type |
|---|---|---|
| `push_tokens` | `user` | relation → users, required, cascade delete |
| | `token` | text, required, unique |
| | `provider` | select `fcm` / `unifiedpush` |
| | `updated` | autodate |
| `push_queue` | `message` | relation → messages, cascade delete |

Rules on `push_tokens`: create, delete and view by the owner (`user = @request.auth.id`); no list. The app registers
its token after the first frame of a session and deletes it on log out. FCM `UNREGISTERED` answers delete the row.

### 8.2 Hook and worker

- `onRecordAfterCreateSuccess` on `messages` adds a `push_queue` row in the save's transaction (not for service
  messages, not for Telegram stand-ins' own devices, since they have none).
- A cron job sends the queue, one run at a time (a lock in the app store, as `previews.js` does): for each message,
  every user who can see the room (`canSee()` in `pb_hooks/lib/access.js`), but not its author, not those who hid the
  room, and not those whose `room_reads` is already past it.
- The payload carries **ids only** (room, message). The app fetches the message with its own session, so message text
  never passes through Google. DMs go at high priority, rooms at normal priority.
- Settings: `FCM_SERVICE_ACCOUNT` (JSON) turns FCM on; without it nothing is queued. UnifiedPush tokens are endpoint
  URLs, POSTed to directly, with the same address checks as link previews (§28.1), and with their fetcher (curl, the
  checked address pinned): a redirect isn't followed (QA BUG-141), so an endpoint must answer where it is registered.

**Superseded on 2026-10-24 (§21):** the app no longer uses FCM or any push service; it checks for news itself.
**Removed on 2026-10-28** (docs/REFACTOR.md round 4): `push_tokens`, `push_queue`, `pb_hooks/lib/push.js` and
`lib/google.js` are gone (migration `1760000038_drop_push.js`). This section describes what was built.

### 8.3 On the device

- ~~A `FirebaseMessagingService` (or UnifiedPush receiver) enqueues an expedited job~~ A periodic WorkManager job
  (§21) asks each account's server for new DMs and replies to you, then notifies.
- `MessagingStyle` notifications, one channel per kind (Direct messages, Replies), grouped per room, with **Reply**
  (`RemoteInput`, sent through the outbox) and **Mark as read**.
- Opening a room, or reading it on another device (a `room_reads` event while the app runs, or the next check), clears
  its notification. The launcher badge is the unread total.

## 9. Platform integration

### 9.1 Realtime in the foreground only

One SSE connection while the app is visible, tied to `ProcessLifecycleOwner`; it closes 5 s after the app goes to the
background. No connection, no wake locks, no foreground service in the background: a periodic check covers it (§21).

### 9.2 Sending and uploads

A send writes the message as pending, with its client id, and enqueues a WorkManager job that posts it. A retry reuses
the id, so the server never makes a duplicate (§17.4). Messages with files upload in an expedited job with a progress
notification; the row shows the progress bar. A failed send shows "Couldn't send · Retry".

### 9.3 Sharing into the app

A share target (`ACTION_SEND`, `ACTION_SEND_MULTIPLE`) for text and files opens a room picker, then the composer with
them attached: the Android form of dropping files on the web composer. Only other apps' `content://` files are taken:
a `file://` URI or one of the app's own providers would be read with the app's rights, so another app could have its
database sent to a room (QA BUG-175).

### 9.4 App Links (server addition)

`/.well-known/assetlinks.json`, served by a hook from `ANDROID_APP_ID` (`com.chirkle.android` when unset) and `ANDROID_CERT_SHA256` (unset → 404).
The app declares the server's host for `/r/*`, so a link to a room or a message opens in the app.

## 10. Security considerations

- The auth token is encrypted with a Keystore key and never logged. Backups (`dataExtractionRules`) leave out the
  database and the token.
- HTTPS only (network security config); cleartext is allowed for `127.0.0.1` and `10.0.2.2` in debug builds only.
- Message text is shown as text. Links follow the web's allow-list (§7.6.3) and open in Custom Tabs, never in the app.
- File tokens as in §7.3, only for a server from before shared files (§47); a URL with a token is never written to the
  disk cache key.
- Log out clears the database, Coil's caches, pending work, notifications and the check's state, as the web clears
  IndexedDB and the service worker's cache. So does a session found expired at start (the app not opened before it
  ran out): it is forgotten and its data cleared before anything shows, its rooms and DMs included (QA BUG-145, as
  the web's `forgetExpired`).
- Access control stays on the server: the app hides what you can't do, but never relies on it.
- An opt-in setting sets `FLAG_SECURE` on screens with messages.
- A notification's tap opens its room only through a non-exported alias of the exported `MainActivity` (§79).

## 11. Performance budget (enforced in CI)

The reference device is a Pixel 6a-class phone on Android 14.

| Metric | Budget | Measured by |
|---|---|---|
| Download size, per ABI | **≤ 6 MB** | `bundletool get-size total` |
| Cold start to first frame | **≤ 500 ms** | Macrobenchmark `StartupTimingMetric`, median of 10 |
| Cold start to the kept room list | ≤ 700 ms | `reportFullyDrawn()` |
| Opening a kept room | **≤ 100 ms** to the first message | Macrobenchmark trace section |
| Opening a room not kept | 1 round trip | integration test counting requests |
| Scrolling 300 messages with images | < 1% slow frames | `FrameTimingMetric` |
| Memory (PSS) in a busy room | ≤ 150 MB | `dumpsys meminfo` |
| Network when idle | 1 SSE connection | integration test |

How:

- Baseline and startup profiles for log in, the room list, opening a room and scrolling.
- R8 full mode and resource shrinking; serialization generated at compile time, no reflection.
- Nothing at start but the first screen: `AppGraph` builds singletons on first use, no `ContentProvider` initialisers,
  the notification check scheduled after sign-in.
- Media3 and the viewer in their own module, loaded on first use.
- A new dependency needs its size in the PR description, as a new web dependency does (§8.1).

## 12. Build, release and versions

### 12.1 Repository

The app lives in `android/` in this repo, so a schema change and its client change land in one commit.
`docs/schema.snapshot.json` is the contract: CI runs the app's API tests whenever it changes.

### 12.2 Scripts

| Command | What it does |
|---|---|
| `./gradlew assembleDebug` | Debug build pointed at `http://10.0.2.2:8090` (the dev server from the emulator) |
| `./gradlew check` | ktlint, detekt, lint, unit and Robolectric tests |
| `./gradlew pixel6Api34DebugAndroidTest` | E2E on a Gradle Managed Device against a real PocketBase |
| `./gradlew :benchmark:connectedCheck` | Macrobenchmarks and the budgets of §11 |
| `./gradlew bundleRelease` | Signed AAB, fails over the size budget |

### 12.3 Release

AAB to Google Play (internal, closed, then production with a staged rollout) and a signed APK on GitHub Releases
(the same build: it needs no Google services, §21). F-Droid builds it from source (§28).

### 12.4 Minimum app version (server addition)

`site.min_android_version` (number, default 0), readable like the rest of the site record (§24.1). An older app shows
"Update required" with a link to the store instead of a screen that could break on a changed schema.

## 13. Testing strategy

As on the web (§9): every run starts its own PocketBase on a free port with a temp data dir; no fakes except a stub FCM
endpoint.

| Layer | Tools | Covers |
|---|---|---|
| Unit | JUnit 5, Turbine, kotlinx-coroutines-test | linkify, cursors, unread math, reaction merge, folding, drafts, outbox (cases ported from `tests/unit`) |
| Data integration | JVM tests, the real server started by Gradle from `bin/chirkle-server` | PbClient, SSE reconnect and gap-fill, paging both ways, the access rules as the app sees them |
| UI | Compose UI tests on Robolectric | each screen's states: empty, loading, error, guest, archived, read-only |
| End-to-end | Compose tests on a Gradle Managed Device, real PocketBase | the parity scenarios of `tests/e2e`: send, edit, reply, react, forward, attach, search, room access, guests |
| Screenshots | Roborazzi | every screen in light, dark and at 200% font size |
| Performance | Macrobenchmark, Baseline Profile generator | §11 |
| Accessibility | Compose accessibility checks, a TalkBack pass per release | labels, 48 dp touch targets, contrast |
| Server | `tests/integration/push.test.ts` | §8: who gets a push, hidden and read rooms skipped, ids only, tokens owner-only |

**Parity guard:** `android/PARITY.md` maps each web e2e spec to its Android test. A web feature without an Android
entry fails review.

**CI:** jobs in `.github/workflows/ci.yml`, started with the web jobs: `android-lint` (`./gradlew lint`), `android-test`
(`:app:test` and `:core:data:test`, one job each; the other modules have no tests) and `android-size`
(`:app:checkApkSize`). The managed-device run is not in CI yet (see "Not yet" below). Macrobenchmarks run nightly on Firebase Test Lab.

## 14. Milestones

Estimates for one Android developer: about 13 weeks to a closed beta with full parity.

| # | Deliverable | Weeks | Done when |
|---|---|---|---|
| A1 | Foundation: `android/`, PbClient and SSE, auth, site record, Room DB, `AppGraph`, CI with the size check | 2 | log in and out against the dev server; CI green |
| A2 | Core chat: room list, unread counts, send/edit/delete, paging both ways, realtime, drafts, prefetch | 4 | **internal alpha:** the team uses it every day |
| A3 | Rich messages: replies, reactions, attachments, viewer, link previews, search | 3 | their parity e2e tests green |
| A4 | Rooms and people: DMs, room access, guests and Open Air, selecting and forwarding, profile and avatar | 2 | their parity e2e tests green |
| A5 | Push and polish: §8 server and app, App Links, share target, budgets, accessibility, screenshots | 2 | **closed beta:** `PARITY.md` at 100%, §11 green |

## 15. Decisions and open questions

### Decided (2026-10-18)

| Topic | Decision |
|---|---|
| Native or cross-platform | Native Kotlin and Compose (§4). |
| Source of truth on the device | The local database; the UI never renders a network response directly (§4). |
| Push content | No push: the app fetches what is new itself, with its own session (§21). |
| Background connection | None; realtime only in the foreground, a check about every 15 minutes otherwise (§9.1, §21). |
| Hidden rooms | Silent on Android too: no badge, no notification (§13 of DESIGN.md). |
| Where the code lives | This repo, `android/` (§12.1). |

### Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Web features keep landing during the build | parity moves | `PARITY.md` in review; the app's API tests run on every schema snapshot change |
| Mobile networks and Doze drop SSE | missed live updates | gap-fill on every reconnect (§6.3); the periodic check in the background |
| The check is late (15 min at best; Doze and app standby stretch it) | slow notifications | accepted for no Google (§21); open question 8 |
| Hand-written DI grows messy | slower changes | `AppGraph` stays one file; revisit Metro or kotlin-inject past 30 bindings |
| The download creeps past 6 MB | misses the goal | the CI size gate; a size note for every new dependency |

### Still open

1. **Accounts:** who owns the Play Console account? (No Firebase project any more, §21.)
2. ~~**UnifiedPush:** at launch or after the beta?~~ No push at all for now (§21; open question 8).
3. **Package name and default server** (for example `com.<org>.chat`; the default server is also the App Links host, §17.3).
   The package is `com.chirkle.android` since the rename (§27); the default server is still open.
4. **Web Push:** should the web app get notifications too, from the same `push_queue`?
5. **Per-room mute:** the web has hide only. Add mute to both clients, or keep hide as the one control?

## 16. Implementation (2026-10-18)

The app is in `android/`, built to this document. This section records what implementation changed, and why; the
sections above are otherwise as designed.

### 16.1 Versions

Pinned in `android/gradle/libs.versions.toml`. Current AndroidX (Compose BOM 2026.09, OkHttp 5.5) requires AGP 9.1+
and compileSdk 37, so §5's "Kotlin 2.2, AGP 8" became:

| | |
|---|---|
| Build | Gradle 9.8.1, AGP 9.4.1 (Kotlin built in: the `kotlin-android` plugin is only on the classpath, for its version), JDK 17 bytecode, built with JDK 21 |
| Kotlin | 2.4.21; KSP 2.3.12 (Room) |
| SDK | minSdk 26, targetSdk 36, compileSdk 37 |
| Modules | as §5.1, plus `:core:testing` (the throwaway PocketBase and test users, for every module's JVM tests) |

### 16.2 Changes to the design

| Design said | Built | Why |
|---|---|---|
| Paging 3 with a `RemoteMediator`; the UI reads only the database (§4, §6.3, §7.1) | `RoomController` (`core/data/.../repo/RoomController.kt`), a port of the web's `controller.ts`: a window of up to 300 messages in memory; the database keeps each room's latest page (the web's room cache, §7.5) and the screen shows it at once | A window opened around a message far back (a reply's quote, a search result) leaves gaps in what is stored, which a `RemoteMediator` over one table can't represent. The web's controller already handles every case (stale windows, the first unread message, gap fill, QA BUG-61, BUG-96, BUG-100, BUG-102), and porting it keeps the two clients alike. The room list, unread counts, drafts, the outbox and the site still come from the database at launch |
| Tables per record kind (§6.2) | `rooms`, `kept` (a room's latest page), `outbox`, `drafts`, `kv`; records stored as the JSON the server sent | One decoder for network and disk; nothing to migrate when the server adds a field |
| DataStore + Keystore for the token (§5, §10) | The session in a file (`noBackupFilesDir/session.bin`), AES-GCM with an Android Keystore key | DataStore brought a native library and 250 KB for one value |
| `emoji2-emojipicker` (§3, §5) | The web's own picker list (`lib/Emoji.kt`, checked against `pb_hooks/lib/emoji.js`) | The server accepts exactly those emoji as reactions (§20.1): the system picker would offer emoji it refuses |
| JUnit 5 (§13) | JUnit 4 | Robolectric runs on JUnit 4 only |
| Push payload, server worker (§8.2) | As designed; FCM's OAuth token is signed in the hooks (`pb_hooks/lib/google.js`, RS256 with BigInt, about 12 ms an hour) | The JSVM has no RSA, and a sidecar would break goal 5 |
| A WorkManager job for every send (§9.2) | Sends are posted in-process at once, and a WorkManager job (unique, appended) drains the outbox after a process death or offline | The same guarantees without a job's start-up delay on every message. Offline, a message waits (pending); only a server refusal shows "Not sent · Retry" |
| Upload progress notification (§8.3, §9.2) | The row's progress bar; a notification only when Android runs the job as a foreground service (before Android 12) | |
| ktlint, detekt, Compose lint (§5) | Android lint (`./gradlew check`) | Not added yet: see §16.4 |

### 16.3 Server additions

As §8.1, §9.4 and §12.4 describe: migration `1760000026_push.js`, `pb_hooks/lib/push.js`, `pb_hooks/lib/google.js`,
tested by `tests/integration/push.test.ts` against a stub FCM that checks the token's signature with the service
account's public key. The push parts were removed on 2026-10-28 (§8 note): what is left is App Links (`lib/site.js`)
and the minimum version, tested by `tests/integration/android.test.ts`. The FCM, UnifiedPush and `PUSH_*` settings
below no longer exist.

| Setting | Effect |
|---|---|
| `FCM_SERVICE_ACCOUNT` | A Firebase service account's JSON: FCM pushes on |
| `UNIFIEDPUSH=on` | UnifiedPush endpoints (public https addresses only, as link previews, §28.1) |
| `FCM_ENDPOINT`, `PUSH_ALLOW_HOSTS`, `PUSH_CRON=off` | Tests: a stub FCM, stub endpoints on 127.0.0.1, pushes only on `POST /api/push/tick` |
| `ANDROID_APP_ID`, `ANDROID_CERT_SHA256` | `/.well-known/assetlinks.json` (fingerprints comma-separated; the app id is `com.chirkle.android` when unset); 404 without fingerprints |
| `site.min_android_version` | Set by an admin: older apps show "Update required" |

~~The app reads Firebase's settings from Gradle properties (`chat.fcm.*`).~~ Firebase was removed on 2026-10-24
(§21). `chirkle.server` and `chirkle.appId` set the release build's server and package
(open question 3).

### 16.4 Status against the milestones

| | |
|---|---|
| Done | A1–A4 in code: every screen of §7, the parity features of §3, guests, deep links, the share target, push (server and app), FLAG_SECURE, the size gate. Release APK 3.1 MB (universal) |
| Tested | 58 JVM tests in `:core:data` (the web's unit cases for links, folding, search, reactions, files, avatars and emoji; the API, realtime and reconnects, the services and the room controller against PocketBase); 22 in `:app`, 19 of them the screens on Robolectric against PocketBase (log in, sign up, send, reply, edit, delete, react, search, forward, DMs, hide, archive, room access, profile, guests, and §17's accounts: adding one on another server, switching, a bad address, logging out to another account); 12 push integration tests on the server. `android/PARITY.md` maps the web's e2e specs to them. Robolectric's main looper is paused: the UI tests move its clock on as they wait (`UiHarness.pump`), or no delay in the app would ever end |
| Not yet | Managed-device E2E (§12.2: it needs a device or emulator, which the development machine lacked); Macrobenchmarks and Baseline Profiles came later (§33); Roborazzi screenshots; ktlint and detekt; UnifiedPush on the device (the server side is done); a TalkBack pass. §11's budgets other than size are therefore unmeasured |

## 17. Servers and accounts (2026-10-19)

The app was designed for one server, fixed at build time (§1, §12.2). It now works with **any server running the
chat**, and with **several accounts at once**, on one server or many. This section replaces what §1, §6.2, §8.3, §9.4,
§10 and §12.2 say about "the server"; those sections otherwise stand.

### 17.1 Accounts

An **account** is a server address and, once someone logs in or signs up there, a user. Each account has its own:

| | Where |
|---|---|
| Session (token and auth record) | `accounts/<id>.bin` in no-backup storage, encrypted like the one session was (§10) |
| Database (§6.2): rooms, kept pages, outbox, drafts, kv | `account-<id>.db` |
| Outbox files | `files/outbox/<id>/` |
| Notification check (§21) | its state (last check, ids seen) in its own kv |

The list of accounts and which is active are in `accounts.bin` (no-backup, encrypted: it says which servers you use).
Device settings (screenshots, §10) are the device's, in that file too, not an account's.

- **One account is active.** Its services run as before (§6.3, §9.1: realtime in the foreground, sync, prefetch).
  The others are idle: no connection. The periodic check (§21) is how they get news; switching to one starts it.
- **An account without a user** is a guest on that server (Open Air rooms, §23.3, and the Log in screen). There is at
  most one, the active one: switching away from it removes it.
- **The same user on the same server twice** is one account: logging in again replaces the older entry.
- **Logging out** ends that account's session and clears its data (§10), and leaves you on that server's Log in
  screen, which lists your other accounts to switch to.

### 17.2 Choosing a server

- **First launch:** the build's default server (`chirkle.server`, §12.2) when it has one, on the Log in screen; without
  one, the app asks for a server first.
- **Log in and Sign up** show the server they act on, with **Change server**.
- **Accounts** (the brand at the top of the room list; it was in the profile until 2026-10-23) lists your accounts
  (name, server), switches between them, and has **Add account**: choose a server, then log in or sign up there. Backing out of it returns to the account you were on.
- The rooms screen shows the active account's server under its title when you have more than one account.

An address is checked before it is used:

1. `chat.example.org` means `https://chat.example.org`; a pasted room link (`…/r/…`) or admin link (`…/_/`) means its
   server. Query and fragment go.
2. Release builds take **https only**; debug builds take http too (any host: a dev server on the LAN).
3. `GET /api/health` must answer, then the site record (§24.1) must be readable: a server that isn't running the chat
   says so ("That address isn't a chat server.") instead of failing later.

### 17.3 Links

- **App Links** (§9.4) can only be verified for hosts listed in the app's manifest at build time: the default
  server's. Links on other servers open in the browser, as they did before the app was installed.
- A link the app gets (App Link, share, notification) opens in the account on that server (host and path prefix),
  the active one first, switching to it when needed. A link to the default server with no account there opens it as a
  guest.

### 17.4 Push across servers

**Superseded on 2026-10-24 (§21):** no pushes; the check asks every signed-in account's server in turn. Notifications
stay per account and room, as below.

- Each account registers the device's token with its own server. **The payload adds `user`** (the recipient's id):
  the app finds the account by user id (ids are random 15-character strings: unique across servers in practice) and
  fetches the message with that account's session. A payload without `user` (an older server) goes to the active
  account.
- `push_tokens` is unique per **(token, user)**, not per token (migration `1760000027_push_tokens_per_user.js`): two
  accounts on one server share the device's token. Registering again as the same user replaces that user's row.
- Logging out of one account deletes its row; the device's FCM token is only deleted when no account is left.
- Notifications are per account and room, grouped per account; with more than one account they show which one
  (name · server). Reply and Mark as read act as that account.
- **FCM needs the app's Firebase credentials on the server** (`FCM_SERVICE_ACCOUNT`): only servers whoever publishes
  the app gives them to. Other servers can push through **UnifiedPush** (its server side is done, §16.3; the app side
  is not yet, §16.4), or not at all: the app still works, without notifications. A relay for FCM pushes is open
  question 6.

### 17.5 Security

- Each server sees only its own account's credentials and requests. A session is never sent to another server: every
  request is built from its own account's address.
- An account's data is cleared on its log out, as the one session's was (§10); other accounts are untouched.
  Notifications and pending work of one account are cancelled without touching the others'.
- File URLs and image cache keys include the server's address, so two servers' files never share a cache entry.
- Typing a server's address trusts it with what you send there, as a browser does; https is required in release.

### 17.6 Still open

6. ~~**Push for servers without the app's FCM credentials:**~~ (moot since §21: no FCM) ship UnifiedPush on the device, run a push relay that holds
   the credentials (servers would authenticate to it), or both?
7. **Sharing into another account:** shares go to the active account's rooms; should the picker offer every account?

### 17.7 Implementation (2026-10-19)

`core/data` `repo/Accounts.kt` (the accounts, their index and lifecycle), `lib/Servers.kt` (addresses and links);
`app` `AppAccounts.kt` (where they live on the device); `feature/auth` `ServerScreen.kt`; `feature/profile`
`AccountsScreen.kt`; `AppRoot` in `nav/ChirkleNav.kt` (a back stack per account). Tested by `AccountsTest` and `ServersTest`
(`:core:data`) and `UiAccountsTest` (`:app`); the tests use the test server by two addresses (127.0.0.1 and
localhost) as two servers. An idle account's session is renewed each time the app starts (one the server refuses is
removed, as a log out would). Nothing migrates the single session of the 2026-10-18 build: it never shipped.

## 18. Unfrozen: emulator, fixes and polish (2026-10-23)

The app was frozen from 2026-10-21 to 2026-10-23 (web work only). On unfreezing it, it was run on an emulator for the
first time, tested by hand on it, polished, and given the web features added while it was frozen.

### 18.1 The emulator on the development machine

The development container has no `/dev/kvm`, so the emulator runs in software (QEMU TCG, `-accel off`, with
`-qemu -accel tcg,thread=multi` for four guest CPUs). Android 14 and 11 images do not survive it: zygote exits, or
system services time out (ANRs) and system_server restarts in a loop. The Android 9 image (`android-28;default;x86_64`)
boots in about 15 minutes and stays up. Apps run slowly (a frame can take seconds), so after installing a debug build,
`adb shell cmd package compile -m speed -f <package>` compiles it ahead of time first. Input from `adb shell input`
is dropped when it comes faster than the app takes it: text is typed a few characters at a time. With KVM, any
current image works and none of this applies.

### 18.2 Bugs fixed

| Bug | Fix |
|---|---|
| The viewer: swiping to the next image didn't work (the zoom gesture took every drag) | One finger pans only when zoomed in; at an edge the drag goes to the pager; two fingers zoom about their centre; double tap zooms on the tapped point |
| The viewer: videos were stretched to the screen | Media3's `ContentFrame` fits them; play/pause follows the player; a seek bar with times |
| The viewer: dark status bar icons on black | Light icons; the system bars hide with the viewer's own bars |
| Search: picking a result left the results over the messages, hiding the one gone to | They make way; focusing the field shows them again |
| Search: a narrower query that found the same messages kept the old highlight ("gre" of "green") | The highlighted words are Compose state |
| A single image was letterboxed in a fixed 240 dp box | The tile takes the picture's shape (at most 320 × 240 dp), remembered so a row doesn't jump when it comes back |
| A single video was a dark square | Its poster (`/api/chat/posters`, §30.1), in the video's shape |
| Bottom sheets (message actions, emoji, forward): the last row under the navigation bar (Android ≤ 10) | `ChirkleSheet` pads with the navigation bar's height from the screen behind it |
| Bottom sheets: menu rows on another background than the sheet | Transparent rows |
| Back in a room during search, selection or an edit left the room | Back closes search, ends the selection, cancels the edit; only then leaves |
| Bottom sheets opened half way, cutting off their last rows (Delete, the last rooms to forward to) | They open all the way (their content is short or scrolls) |
| The emoji picker showed empty boxes on older Android (emoji newer than the system font) | It leaves out the emoji the device can't draw (`Glyphs`); bundling an emoji font would cost 10 MB |
| With Dark chosen, the app started on a light window (the theme is read after the first frame) | The choice is mirrored in a small preference read in `onCreate`: the window, the system bars and (Android 12+) the splash follow it; `uiMode` changes are handled in place |
| Sharing into the app: after choosing a room, the "Share to" picker came straight back over it | Choosing a room sets the share's target, which re-ran the effect that opens the picker; it now opens only for a share without one (`UiPortsTest`) |
| Adding people to a room: someone just added was still offered as if not added | They are shown with a check; a tap takes them out again |
| The room list was empty while it loaded | A spinner on the first load |
| The themed launcher icon (Android 13+) was a blob: the dots were drawn in colour, not cut out | `ic_launcher_monochrome` with the dots cut out |
| `UiFlowTest` waited without moving the main looper on | It uses the harness's `waitFor` (which pumps, and prints the screen on a timeout) |

### 18.3 Polish

Nunito (the rounded face of the web's font stack, one variable font, 277 KB) for all text; Material's shared X-axis
transitions between screens; the brand mark (the launcher icon's bubble; the web's logo since §39) on Log in, the server
choice and the room list when the site has no logo; vector room marks (#, lock, globe) instead of emoji; the other
person's avatar or the room's mark in the forward and share pickers; the send button a filled accent circle;
"Logging in…" / "Checking…" on buttons while busy; a password visibility toggle; "(edited)" inline after the text;
an add-reaction chip after a message's reactions; swipe right to reply (replaced by swipe back, §40); the message being acted
on shown at the top of its action sheet, Delete in red; the other person's avatar in a DM's header; the room's picture over "Beginning of …"; images about to be sent as thumbnails in the composer; the "New" line fades out; icons in the + menu; New room focuses its name; emoji category tabs; an inline audio player with progress and
times; the viewer's bars fade, with the author, time and file name, and a Download button; notifications tinted with
the accent; the app's version at the end of the profile.

### 18.4 Web features ported

| Web | App |
|---|---|
| Appearance: System, Light, Dark (DESIGN.md §7.8) | Profile → Appearance; kept in the device settings (`DeviceSettings.theme`, the account index's `theme`), the system bars follow it |
| Text size: Small, Medium, Large (DESIGN.md §7.8, 2026-11-22) | Profile → Text size; kept in the device settings (`DeviceSettings.textSize`, the account index's `textSize`, Small when missing: the app's default stays Small, while the web's is Medium since 2026-12-04). MainActivity multiplies the density by 1, 1.25 or 1.5 (`TextSize.scale`), so every dp and sp grows (spacing, icons, avatars, not just text), as the web sizes everything in rem |
| Media grid (§30) | The room's 🖼 button → `MediaScreen`: `GET /api/chat/media/{room}`, month headings, 60 a page, posters, a tile opens the viewer |
| Jump to (§32) | The room list's search button (or Ctrl+K / Ctrl+P): `lib/Jump.kt` ports `targets`/`matches`/`score` (the same cases: `shared/vectors/jump.json`); rooms you just had open come first (`ChirkleServices.opened`, per account, forgotten when the session changes: QA BUG-152) |
| Media collections (§31) | §19 |

### 18.5 Tests

`VectorsTest` (`:core:data`): the web's Jump to cases (`jump.json`). `UiPortsTest` (`:app`): Jump to, the media grid and the viewer
from it, an empty grid, Appearance, and sharing into a room. 63 JVM tests in `:core:data` and 27 in `:app` pass; Android
lint adds no warning. The release APK is 3.48 MB (Nunito is most of the 0.24 MB added; budget 6 MB).

On the Android 9 emulator, by hand: log in, sign up (and its validation), the room list (light and dark), rooms and a DM,
sending text, emoji and images, replying (from the sheet and by swiping), starting an edit, reacting, forwarding, search,
the viewer (swiping, a video with its controls), the audio player, the media grid, Jump to, room access
(private, adding a member), creating a room, hiding one, Appearance, guests in an Open Air room, a link to a room,
sharing text in, realtime messages from another user. Not on the device: pinch zoom (adb has no multi-touch), saving
an edit and deleting (both covered by `UiFeaturesTest`), push notifications (no Firebase credentials here).

## 19. Media collections (2026-10-23)

DESIGN.md §31, the last web feature the app lacked, ported from `web/src/collections.ts` and
`web/src/views/collection/lazy.ts`. The server is unchanged.

### 19.1 Data

- Models (`Models.kt`): `MediaCollection` (not `Collection`, which Kotlin already has), `Collections`,
  `CollectionItem`, `CollectionMeta`, `Badge` and `SaveFrom` (a message's file, or an item). `Message.fileSources`
  (`file_sources`, now in `MSG_FIELDS`), and `Message.localItems`, the items a message on its way attaches.
- `ChirkleApi`: `collections`, `markSeen`, `badges`, `collection`, `createCollection`, `updateCollection`,
  `deleteCollection`, `collectionItems` (60 a page, cursor on `(created, id)`, older or newer), `itemIdsSince`,
  `saveItem`, `uploadItem`, `removeItem`, `savedIn`, `follow`, `itemUrl`, `itemPosterUrl`,
  `subscribeCollections` (yours, your subscriptions, and one topic per collection you follow), `subscribeBadges`
  (the `chat/badges` topic: a collection's id once it is made public or private, renamed or deleted). `NewMessage.items`: a
  JSON list in a JSON body, a JSON string in a form.
- `CollectionsSync` (`repo/`) ports `collections.ts`. It is started with the session for a signed-in user, keeps
  `AppState.collections`, refetches 250 ms after a live change and on every reconnect, and `seen()` clears a badge at
  once.
- The outbox keeps a message's items with it (`Outgoing.items`), so Retry sends the same ids.
- `Badges` (`repo/`), one per room screen: it asks `/api/chat/badges` once per collection while the room is open, in
  batches of at most 50. From the first badge on it listens to `chat/badges` and asks again about the ids it shows (the
  old badge stays until the answer), and about all of them after a reconnect, as on the web: made public, private or
  renamed, a badge follows live.

### 19.2 Screens

| Web | App |
|---|---|
| Sidebar section | The room list's Collections section, after Rooms: yours (a lock when private), then those you follow with their owner and a "99+" badge of new items. Its "+" (and the New button's "New collection") opens `NewCollectionDialog` |
| `/c/:id` | `CollectionScreen` (`feature/room`): name, whose it is, Public or Private, count; month headings; new items ringed with a dot and "*n* new since your last visit", sent as seen while the app is in view; follows the store (items added come in at the top; items taken out elsewhere leave; private or deleted: "This collection doesn't exist."). The owner gets Upload in the bar (the photo picker, several at once, one at a time with the percentage, images and videos of 20 MB at most, a 429 waited out) and Rename, Make public/private and Delete in the menu, plus × on each tile. Others get Subscribe / Unsubscribe |
| Save on a tile, in the viewer | A round collections button on every image and video tile of a message, on every tile of a collection page and in the viewer's bar (signed in only) → `SaveToCollectionSheet` (`core/ui`): tick to save, untick to take out, or make a new private one there |
| Attach from collections | The + menu's "From a collection" (a fourth button next to + would leave the phone's text field too narrow) → `CollectionPickerSheet`: a chip per collection, a grid, at most what the message still takes; the items join the tray after the files |
| The badge | Over a tile from a collection: the name with a lock for your private one, which opens the collection; "Private collection" (not tappable) for someone else's private one; nothing for one that is gone |
| Viewer | `CollectionViewerScreen`: the items around the one opened, oldest first, captioned "Added …" |
| Links | `/c/:id` links open the collection page (`routeOf`, the manifest's App Links) |

The web's drag-and-drop and paste upload have no phone equivalent. Guests see public collections and badges, but
can't save, subscribe or attach.

### 19.3 Tests and checks

`CollectionsTest` (`:core:data`): saving and `/saved` (409 twice, taking it out), paging both ways, the store's list
with live new counts, seen, and a collection turning private, and attaching through the outbox with `file_sources` and
badges for the owner, another user, and a deleted collection. `UiCollectionsTest` (`:app`): making a collection
from the room list and saving a room's image to it; a badge leading another user to a public collection, subscribing,
the room list's "1 new" and the page's "1 new since your last visit" until seen; attaching from the picker and the
sent message's badge; saving and unsaving from the viewer opened on a collection page. `RoutesTest`, `ServersTest`:
`/c/` links. Upload isn't covered: Robolectric can't drive the photo picker.

Robolectric found one problem in sheets. A sheet is its own window, and in tests its coroutines finished on a
background thread, so its state sometimes never reached the screen. The save and picker sheets now run on
`services.main`, as the services do.

67 JVM tests in `:core:data` and 32 in `:app` pass; release lint passes. While here, the viewer's seek bar got the
Media3 opt-in that release lint required. The release APK is 3.53 MB (+0.05 MB; budget 6 MB). Not yet tried on the
emulator.

## 20. Room list folding, unread first, accounts screen (2026-10-23)

- **Folding** (the web's, DESIGN.md §7.1): the Direct messages, Rooms and Collections headings fold their section;
  folded, it lists only the rooms with unread messages (collections you follow with new items). Which sections are
  folded is a device setting (`DeviceSettings.folded`, kept in the accounts index like the theme), as the web keeps it
  in the browser.
- **Unread first**, on the web too: `roomSections` takes the unread counts and lists rooms and DMs with a badge first,
  each group in its usual order (by name, by activity). Prefetch warms them first too.
- **Accounts** moved from the profile to their own screen (`AccountsScreen`, route `AccountList`), opened by tapping the
  brand (logo and title) on the room list (§17.2).
- **Profile order**, as on the web: picture, display name, Appearance, This device, Password, Session (Log out).

Tests: `RoomSectionsTest` (`:core:data`); `UiPortsTest` "unread rooms are listed first, and a folded section lists
only them"; `UiAccountsTest` switches through the brand's account list. All 69 JVM tests in `:core:data` and 34 in
`:app` pass.

## 21. Notifications without Google (2026-10-24)

The user asked for notifications of DMs and replies by "periodic polling with WorkManager, don't use google". The app
no longer has Firebase (FCM) in it: no Play services dependency, no push token, no `chat.fcm.*` build properties. It
works the same on de-Googled phones and on any server, with no push credentials anywhere.

### 21.1 What notifies

- **DMs**: every message from someone else in a DM.
- **Replies to you**: a message in a room that replies to one of yours.
- **Every message of a room chosen** in its menu (§24).
- Not: other room messages, your own, deleted ones, anything already read (here or on another device), hidden or
  archived rooms (DESIGN.md §13), the room open on screen, or anything from before you signed in.

### 21.2 The check

- `CheckWorker` (`app/…/notify/`): a unique periodic WorkManager job, every 15 minutes (Android's shortest period;
  Doze and app standby can stretch it), only with a network (`NetworkType.CONNECTED`). Scheduled at sign-in (KEEP:
  one job for all accounts), cancelled by itself when no account is signed in. Offline: `Result.retry()`.
- For each signed-in account, `NotifyCheck` (`core/data/…/repo/`) makes:
  1. `GET /api/chat/unread`: which rooms have unread messages, and the server's time.
  2. Only if some do: `ChirkleApi.notifiable` (`GET /api/chat/notifiable` since §31; a records list before), one
     messages list over those rooms (40 per request: each a range scan on `idx_messages_room_created`): `created > since && author != me && deleted = false && (room.kind = "dm" ||
     reply_to.author = me)`, newest first, at most 100.
  3. Only if something is new: `room_reads` for those rooms (what is past your read position is unread),
     `hidden_rooms`, and each room (title, archived).
  A quiet 15 minutes is one request per account.
- Its state, per account in the kv table (`notify_check`, cleared with the session): the last check's server time, the
  ids it saw, and when the session began. `since` is the last check minus a minute (a message's `created` isn't
  when it was committed, QA BUG-106), never before the session began; ids already seen aren't notified again.
- **On screen** (the account active and the app visible) the check notifies nothing and counts everything as seen:
  the room list shows it. The open room is never notified.
- Notifications are the ones of §8.3 and §17.4 (MessagingStyle, Reply and Mark as read, per account and room); one
  alert per room per check. A room read elsewhere loses its notification at the next check (or live, while the app
  runs). The room is prefetched so it opens at once.
- A Firebase build's `push_tokens` row was unregistered by the first check (or at log out), until the server dropped
  the collection (2026-10-28, §8 note).

### 21.3 Server

Unchanged. The push collections, hook and worker (§8.1, §8.2) stayed, unused by the app, until 2026-10-28 (removed,
§8 note).

The web app got the same notifications on 2026-10-24 (DESIGN.md §34: DMs and replies, chosen on the profile page, live
while a tab is open, a pop-up and/or a sound). No server or API change, so nothing for the app to follow; its
settings already match (one channel per kind).

### 21.4 Tests and checks

`NotifyCheckTest` (`:core:data`): a DM and a reply notify once, a plain room message and messages from before the
session don't, read elsewhere, hidden, on screen and the open room stay silent. `UiNotifyTest` (`:app`):
`CheckWorker.checkAll` posts a DM notification and a reply notification with their texts on their channels, and takes
the DM's away once read on another device. All JVM tests pass (`CollectionsTest`'s "followed" wait flaked once in
the full run, passed alone). The release APK is 2.99 MB (was 3.24 MB with Firebase). Not yet tried on the emulator.

Open question 8: is about 15 minutes late acceptable? Faster would need a push again (UnifiedPush keeps it free of
Google; its server side is done, §8.2) or a foreground service with a connection open, which costs battery and shows
a permanent notification.

## 22. QA pass 20: notifications on a device, ports of web fixes (2026-10-24)

Tested on the emulator (Android 9, §18.1) and with the JVM suites, alongside the web's QA pass 20 (QA.md).

### 22.1 Notifications on the emulator

§21's check, first run on a device: a DM and a reply to Zoe notified on their channels (Direct messages, Replies),
a plain room message didn't; inline **Reply** sent through the outbox and showed as "You" in the notification; **Mark
as read** read the room up to the reply (a later message stayed unread) and took its notification away; tapping a
notification opened its DM, at a cold start too. WorkManager refuses to run a periodic job before its period is up,
even forced (`cmd jobscheduler run -f`), and under TCG the guest clock runs slow: to try a check without waiting, set
the guest clock forward as root (`adb root`, `date @<epoch>`), then force the job.

### 22.2 Bugs fixed

| Bug | Fix |
|---|---|
| QA BUG-152: Jump to's "rooms you just had open first" was one list for the whole process: the next person signed in on the phone (or another account on the same server) got their rooms in the order the last one used them. The web's BUG-136 forgets them | `RecentlyOpened` is per account (`ChirkleServices.opened`) and cleared when its session changes (`ServicesTest`) |
| QA BUG-153: a check that failed part way (offline while it fetched the read positions or a room) had already saved what it found as seen: those DMs and replies were never notified | The check's state is saved once it is through; a room that can't be fetched for being offline fails the check (tried again), only a refused one is skipped (`NotifyCheckTest`) |
| QA BUG-154: a notification showed when the check ran, up to 15 minutes (or a Doze window) after the message | Its message's time (`UiNotifyTest`) |
| QA BUG-155: the viewer kept the images of a message deleted while it was open (the web's BUG-120, Medium, privacy) | The room viewer follows the room's messages: a message deleted, or a forward whose original was, takes its images and videos with it; the next shows (or the one before), none left closes it (`UiPortsTest`) |
| QA BUG-156: a message's menu or reaction picker stayed open when the message was deleted meanwhile; Reply, Edit or a reaction were then refused by the server (the web's BUG-121) | They close when their message is deleted or leaves the list (`UiFeaturesTest`) |
| QA BUG-158: a 200 that wasn't the server's answer (a captive portal's page) read as `{}`: lists came back empty, and the session renewal at start threw outside any handler, ending the app (the web's BUG-117) | A success other than 204 without a JSON body fails with status 0; `checkSession` ends the session only on a refusal (`ChirkleApiTest`) |
| QA BUG-159: holding Ctrl+K toggled Jump to on every key repeat (the web's BUG-137) | A repeated press is ignored (`UiPortsTest`) |
| QA BUG-160: a private room you were taken out of stayed kept on the device, shown when opened from a link or a notification until the server refused (the web's BUG-101, privacy) | A room that leaves the loaded list is kept empty (`ChirkleServices`, as the web's `forgetGone`; `ServicesTest`) |
| QA BUG-157: a message that arrived while the app was in the background (realtime stays up for a while, §9.1) stayed unread after coming back to it on screen: in the room list, on the web, everywhere | The room reports what is on screen again when the app comes back (`UiFeaturesTest`) |

### 22.3 Checked by hand on the emulator

Attaching a picture through the system picker (sent with its own name); changing the profile picture through it; a
draft across a rotation; the room filled in after coming back from the background, and a DM started meanwhile listed
with its badge; unread rooms listed first; the viewer dropping a deleted image live.

### 22.4 Tests

`UiHarness.reveal` scrolls whichever list holds a node to it: the shared server's public rooms push Collections further
down with every test, and `UiCollectionsTest` began to fail in full runs once they were off the composed range. The
hide test clicks the row's menu by its action, not a tap (scrolled to the bottom edge, the row was under the New
button), and reveals Hidden before waiting for it. All JVM tests pass: 76 in `:core:data`, 39 in `:app` (twice in a
row); lint is clean; the release APK is 3.14 MB (budget 6 MB).

## 23. Linked instances (2026-10-24)

The web's DESIGN.md §33.10, ported with it. Shared rooms (mirrors) and people on other instances (stand-ins) are
ordinary rooms and users to the app; it only shows what the server says of them:

- **Models:** `User.instance` (a stand-in's host, "" for this server's people) and `Room.shared` (`Shared(home, with,
  down)`), asked for in `MSG_FIELDS`, `ROOM_FIELDS` and the user fields; cached with the rest of the room's JSON.
- **Room top bar:** under the visibility line, "Shared with b.example", and "· a.example can't be reached right now"
  when the room's home is down (`Room.sharedNote()`, as the web's `sharedNote`).
- **Message sheet:** a stand-in's message says "Ann (B) (on b.example): …".
- **Room access:** where else the room's messages are kept (or, on a copy, that its home decides who is in it); people
  on other instances listed with their instance even though they may take no DMs (Telegram's stand-ins still aren't);
  in a shared room, the people search takes an address, `ann@b.example`, looked up on that instance.
- **New message:** the same search takes an address (`ChirkleApi.remoteUser`, `POST /api/chat/remote-users`); a refusal
  ("This instance isn't linked to b.example.") shows as the search's status. Results from other instances say "On
  b.example".
- **Tests:** `LinkedTest` (addresses, the top bar's line), `ChirkleApiTest` (a shared room and a stand-in decode; an address
  on an instance not linked is refused with its reason), `UiLinkedTest` (the top bar and the access screen of a shared
  room; New message with an address). The test server runs with the module on (since 2026-10-24 its Application URL and the
  site's `federation` are set after it starts, as `TestServer.enableFederation`; there is no environment variable), paired with no
  one: the server's own suite pairs real servers (`tests/integration/federation.test.ts`).

## 24. Notify of every message in a room (2026-10-24)

The user asked for notifications of all messages in a specific room, "on web and on mobile. no need to sync it" (the
web's DESIGN.md §34.5).

- The room's ⋮ menu (not a DM's: Direct messages already notify every message): **Notify of every message** (a bell),
  then **Stop notifying of every message** (a struck-out bell). Not offered in an archived room unless already on.
- Kept per account on this device, in the account's kv table (`notify_rooms`, space-separated ids; a session key, so
  gone at log out). `NotifyRooms` (`core/data/…/repo/Caches.kt`) holds it for the menu; `NotifyCheck` reads the
  table itself, since the check runs for accounts not open in the app.
- The check (§21.2) adds `|| room = {:rN}` for each chosen room of the chunk to `ChirkleApi.notifiable`'s condition:
  still one request, still only over rooms with unread messages. Hidden, archived and the open room stay silent.
- A new channel, **Room messages** (`room_all`, default importance), so they can be silenced apart from Replies.
  A room's notification uses Replies when its newest message is a reply to you, else Room messages.
- No server change. Tests: `NotifyCheckTest` (a chosen room's plain message notifies, another room's doesn't, off
  again silent), `UiNotifyTest` (the menu item turns it on, the worker posts on Room messages). Icons checked on a
  Robolectric screenshot; not yet tried on the emulator.

## 25. Reading only what is on screen (2026-10-24)

The user: "when switching to room with unread messages it shouldn't mark all messages as read. only visible. so when
scrolling in the room messages will be marked as read." Done on the web too (DESIGN.md §18.3).

- **The bug:** a room with unread messages opened at the bottom and was read to its newest message. The controller's
  scroll to the first unread message (`Scroll.Target`) could be emitted before the screen collected `scrolls` (a
  `SharedFlow` without replay drops it), e.g. when the kept window shows at once; the new list then stayed at its
  newest rows, which counted as read. `scrolls` is now a buffered channel (`receiveAsFlow`): kept until collected,
  each delivered once.
- **Reading:** `RoomViewModel.onScrolled(atBottom, shown, placed)` replaces `onAtBottom`. `shown` is the newest saved
  message whose row is on screen whole (the list is laid out from the bottom, so the lowest visible index whose
  offset is inside the viewport); at the bottom of the live edge it is everything, `caughtUp`. `placed`: nothing is
  read until the controller's first scroll has been applied when the room opens at a message (the first unread one, or
  a link's), since a new list shows its newest rows until then.
- **Counts:** `RoomReader.seen(created, caughtUp)` clears the room's count only when caught up; `close(false)`
  refetches the counts after the pending read is in, so the badge shows what is left below.
- Tests: `UiPortsTest` (a room opened with 30 unread reads only what is on screen; scrolled to the bottom, all).

## 26. QA pass 21: downloads, reads that fail, going to a message (2026-10-25)

Tested on the emulator (Android 9, §18.1) against the seeded server, and by reading the code against the web's; the
QA write-up is QA.md "QA pass 21". No web fix since the last sweep (BUG-150) was left unported.

### 26.1 Bugs fixed

| Bug | Fix |
|---|---|
| QA BUG-161: downloading a file (the room's file chips, the viewer's Download) did nothing on Android 8 and 9: the shared Downloads folder needs the storage permission there, the download manager refused, and the refusal was swallowed. The room said nothing either way | `chirkle.android.ui.download` (core:ui), used by the room and the viewer: Android 10+ the shared Downloads folder, before that the app's own (`Android/data/…/files/Download`, no permission; the download's notification opens it). A toast says it started or couldn't |
| QA BUG-162: a read that failed on its way (the network back a moment after the message showed) was tried again only with the next `seen()`, which nothing brought when the room on screen didn't change: the room stayed unread on the server, the list, the web, every device | `Unread`'s reader sends it again by itself, after 2 s, then doubling up to a minute, until it is in or refused (a 4xx other than 429) (`ServicesTest`) |
| QA BUG-163: going to a message (a search result, a quote, the first unread one when a room opens) put the row two below it at the bottom of the list: when those rows were tall (images, long messages, the keyboard up) the message itself was off the top. With reading what is on screen (§25), a first unread message off the top was read unseen. After picking a search result the keyboard also stayed up over half the room | The message's bottom edge goes to the bottom, then the list is raised a quarter of its height, as far as the message stays whole; picking a result clears the focus (`UiFeaturesTest`) |
| QA BUG-164: photos sent from Android 8 and 8.1 lost their orientation: `BitmapFactory` ignores EXIF, and re-encoding (§15.3) dropped it, so a portrait photo arrived sideways (also profile pictures) | `ImagePrep.decodeLegacy` turns the bitmap upright from the EXIF orientation (all eight, read with androidx's `ExifInterface`, now a direct dependency of core:ui), as `ImageDecoder` does on 9+ (`ImagePrepTest`) |
| QA BUG-165: an audio attachment that failed to play once ("Couldn't play …": offline, an expired file token) could never play in that room again: Play restarted the same broken `MediaPlayer`, which failed at once ("start called in state 0", error -38) | A failed player is released and forgotten: the next tap starts afresh, with a fresh file token; `start()`/`pause()` failures are caught too |
| QA BUG-166: a sign-in or renewal that got JSON other than a session (another site's, a proxy's) threw a `ClassCastException`/`NullPointerException`; renewing the idle accounts at launch (`Accounts.renewIdle`, catching only `ApiError`) then ended the app | `ChirkleApi.auth` fails with status 0 ("couldn't be read") unless the answer has a token and a user; `renewIdle` ends a session only on a refusal and leaves anything else for next time (`ChirkleApiTest`) |
| QA BUG-167: a profile picture that couldn't be read (gone from the provider, permission revoked) threw out of the screen's coroutine and ended the app | "Couldn't read that image." |
| QA BUG-168: a link or a notification to the room already open opens a new screen of it, and the old one closing afterwards set "no active room": messages arriving in the room on screen counted as unread, the prefetch fetched it, its notification wasn't taken away | `ChirkleServices` keeps the room screens open in order; the active room is the newest still open (`ServicesTest`) |
| QA BUG-169: the "New" line over the first unread message faded out after leaving the list, so for its 0.7 s it was drawn across that message's text while the list closed the gap | It fades out in its own place in its last 0.7 s, then goes |
| QA BUG-170: a collection followed (another device) just after the list was read, before the live subscription was in, never showed until a reconnect | Once subscribed, `CollectionsSync` reads the list once more, as the room catches up (`CollectionsTest` holds the subscription back) |

### 26.2 Checked on the emulator

Before the fixes: BUG-161 (the `SecurityException` in the log), BUG-162 (no read in the server's log), BUG-163, BUG-165
(`start called in state 0`, error -38) and BUG-169. With them: the viewer's Download finished into the app's Downloads
folder; Play on a broken audio file twice prepared a new player each time; a search result showed whole with the
keyboard put away. Also fine: sending, the soft keyboard's Enter (a new line, as designed), the viewer, the network
dropped and back (the message missed shows), a cold start after the process was killed. Under TCG the activity takes
over 10 s to stop, so Android drops its saved state ("Activity stop timeout"): after a kill it starts at the room list,
not the room. That is the emulator's speed (Settings saves its state there), not the app.

### 26.3 Not changed, for a decision

- Images uploaded straight into a collection (§19) keep their EXIF, GPS included, on the web as on Android: neither
  re-encodes them as attachments are (§15.3). Re-encoding would also scale them to 2048 px.
- The web's `unread.ts` and `collections.ts` had BUG-162's and BUG-170's weaknesses too; both fixed there on 2026-10-28.

### 26.4 Tests

New: `ServicesTest` (a failing read sent again; the active room with two screens of it), `ChirkleApiTest` (JSON that
isn't a session), `CollectionsTest` (a follow during the subscription), `ImagePrepTest`, `UiFeaturesTest` (a message gone
to shows whole). `UiHarness.openRoom` opens a room by its row's click action, tried again until it shows: scrolled to
from below, a row stops under the top bar, where a tap lands on the bar. All JVM tests pass, three full runs in a row
(84 in `:core:data`, 46 in `:app`); lint has no errors; the release APK is 2.99 MB (budget 6 MB).

## 27. Name: Chirkle (2026-10-27)

The user: "let's go with chirkle. change app name everywhere. android app also. reinstalls are not problem". The web
app, the server and the docs were renamed too (DESIGN.md §1, §24).

- **A new app:** the application id is `com.chirkle.android` (was `org.chat.android`). Phones see it as another app:
  it installs beside the old one, which can then be uninstalled. Nothing carries over, so each account logs in again.
  The launcher label is "Chirkle"; inside, the app shows the server's own title, as before.
- **Code:** the Kotlin package is `chirkle.android` (namespaces, the convention plugins `chirkle.android.*`, sources
  under `kotlin/chirkle/android/`). The classes named after the app are `ChirkleApp`, `ChirkleNav`, `ChirkleServices`,
  `ChirkleApi`, `ChirkleDatabase` (schemas under `schemas/chirkle.android.data.db.ChirkleDatabase/`), `ChirkleTheme`,
  `ChirkleColors`, `ChirkleIcons`, `ChirkleSheet` and the `Chirkle.colors` accessor; the style is `Theme.Chirkle`.
- **Build:** the Gradle properties are `chirkle.server`, `chirkle.appId` and `chirkle.devServer`; the tests' system
  property is `chirkle.repoRoot`.
- **Server:** `ANDROID_APP_ID` defaults to the new id (`/.well-known/assetlinks.json`, §9.4); set it only for a build
  with another `chirkle.appId`.
- **Kept:** the server's API (`/api/chat/…`, the `chat/badges` topic), so the app still talks to servers that haven't
  been updated yet.
- **Release build:** it didn't compile, before the rename too: `Downloads.kt` (QA BUG-161) used core-ktx's `toUri`,
  which `:core:ui` has only in debug builds, through Compose's tooling. It uses `Uri.parse`, as `Linked.kt` does;
  lint's `UseKtx` warning on both says otherwise. The release APK is 2.99 MB (budget 6 MB).

All JVM tests pass (84 in `:core:data`, 46 in `:app`); lint has no errors.

## 28. F-Droid (2026-10-27)

The user: "how do we add this app to fdroid", then "go". The app qualifies as it is: GPL-3.0, every dependency free
software from Google's Maven and Maven Central, and no Google services since §21. F-Droid builds from source and signs
with its own key.

### 28.1 Build

- `dependenciesInfo` is off for the APK and the AAB: AGP otherwise puts an encrypted list of dependencies (block
  `0x504b4453`) in the APK signing block, which only Google Play can read and F-Droid's scanner rejects.
- The release build takes no server (`chirkle.server` unset): it asks for one at first launch and claims no App Links
  host (§17.2). That suits a store whose users run their own servers.

### 28.2 Signing

| Gradle properties | Release APK signed with |
|---|---|
| `chirkle.keystore` (path), `chirkle.keystorePassword`, `chirkle.keyAlias`, `chirkle.keyPassword` (defaults to the store's password) | the release key: GitHub Releases, IzzyOnDroid |
| `chirkle.unsigned=true` | nothing: `app-release-unsigned.apk`, for F-Droid to sign |
| none | the debug key, so a local build installs |

### 28.3 Store listing

`fastlane/metadata/android/en-US/` at the repository root, where F-Droid and IzzyOnDroid look: title, short and full
description, `changelogs/<versionCode>.txt`, `images/icon.png` (512 px, the launcher icon's layers) and
`images/phoneScreenshots/` (the room list and a room, taken on Robolectric with seeded users). Each release adds a
changelog named after its `versionCode`.

### 28.4 Releasing

Bump `versionCode` and `versionName` in `app/build.gradle.kts` (F-Droid reads them there), add the changelog, and tag
the commit `android-v<versionName>` (up to 0.1.6). From 0.2.0 on, `npm run release` and a `v<version>` Release do it
(§28.7), and F-Droid's update checker follows those tags (`UpdateCheckMode: Tags ^v`), building them on its own.

### 28.5 Submitting

`android/fdroid/com.chirkle.android.yml` is the recipe. To submit: fork
gitlab.com/fdroid/fdroiddata, copy the recipe to `metadata/` (the repository is github.com/border-radius/chirkle),
check it with `fdroid lint` and `fdroid build -v -l com.chirkle.android` (or the merge request's CI), and open the merge
request. The first tag must exist before that. The recipe lists only the latest build (fdroiddata asks new apps for
one); after that, the update checker adds one build per new tag. Risk: AGP 9.4, Gradle 9.8 and compileSdk 37 are recent; if F-Droid's
build server lacks them, the recipe needs extra steps.

Verified: the unsigned and the debug-signed release APKs build; the signed one's signing block holds only the v2
signature and padding (no dependency block). Release APK 3.0 MB.

### 28.6 APKs on GitHub Releases (2026-11-01)

`.github/workflows/android-release.yml` builds the release APK signed with the release key and attaches
`chirkle-<versionName>.apk` and its `.sha256` to the GitHub Release:

- **Pushing a tag `android-v<versionName>`** (§28.4) creates the Release if there is none (its notes are
  `fastlane/…/changelogs/<versionCode>.txt`, or GitHub's generated notes) and attaches the APK. The job fails when the
  tag and `versionName` disagree.
- **A Release published from the web** with another tag gets the APK of that tag too; one with a new `android-v`
  tag is built by the tag push it makes, not twice.
- **By hand**: Actions → Android release → Run workflow, with an existing tag (to rebuild or re-attach).

It needs the secrets of the GitHub environment `release` (the job names it): `CHIRKLE_KEYSTORE_BASE64` (the keystore, `base64 -w0`), `CHIRKLE_KEYSTORE_PASSWORD`,
`CHIRKLE_KEY_ALIAS` and, if it differs from the store's, `CHIRKLE_KEY_PASSWORD`. Without the keystore it fails
rather than sign with the debug key, and it checks the APK's certificate isn't the debug one. Losing the key means
the next APK can't update installed ones: keep a backup outside GitHub. Tests aren't repeated: CI runs on tag pushes.

### 28.7 One release for the app and the npm package (2026-11-08)

The app and the npm package `chirkle` share one version from 0.2.0 on (before, the app was at 0.1.6 and the package
at 0.1.0), released together:

1. `npm run release -- <version>` (`scripts/release.mjs`) sets `package.json`'s version and `versionName`, adds one
   to `versionCode`, updates the draft recipe (§28.5) and creates `changelogs/<versionCode>.txt` with "Fixes." to
   rewrite. It refuses a version not newer than either.
2. Commit and push; CI runs on the push.
3. On GitHub, Releases → Draft a new release, a new tag `v<version>` on master, the notes, Publish.

`.github/workflows/release.yml` then:

- **checks** that the tag, `package.json` and `versionName` agree and the changelog exists, and stops otherwise;
- **attaches the APK** by calling `android-release.yml` with the tag (§28.6; that workflow skips `v` Releases on its
  own);
- **stages the npm package** with `npm stage publish` through npm's trusted publishing (OIDC, no token stored). It
  isn't installable until a maintainer approves it with 2FA, on npmjs.com or with `npm stage approve <id>`
  (`npm stage list chirkle` shows the id). A version already on npm is skipped, so the workflow can run again.

Actions → Release → Run workflow with an existing `v` tag runs it again (say the APK failed).

F-Droid follows the `v` tags (`UpdateCheckMode: Tags ^v`, `commit: v<version>` in the recipe). At first the workflow
also tagged `android-v<version>` for it, but the workflow's token may not create a tag on a commit that changes
`.github/workflows/` (it lacks the `workflows` permission), so that job failed on 0.2.0 and was dropped.

Setup, once: on npmjs.com, the package's Settings → Trusted publishing → GitHub Actions, with owner `border-radius`,
repository `chirkle`, workflow `release.yml`, environment `release`, and the stage-publish action allowed (npm
requires choosing the allowed actions for configurations made after 2026-05-20). The npm job runs in the
`release` environment like the APK job; if that environment has protection rules (reviewers, branches), they apply
to both.

### 28.8 Releases on push (2026-12-01)

Step 3 of §28.7 is automatic now: `release.yml` also runs when CI completes on a push to master. If CI passed and
`package.json`'s version has no `v` tag yet, its `auto` job publishes the Release `v<version>` on that commit, and the
rest of the workflow (checks, APK, console client, npm stage) follows in the same run: a Release made with the
workflow's token starts no other workflow, so `release: published` doesn't fire twice. The notes are the version's
section of `CHANGELOG.md` (`scripts/release-notes.mjs`) and a compare link; since 2026-12-02 not the commit subjects,
which said too little. `npm run release` starts the section ("Fixes."); a version whose section is missing or still
says only that isn't released: the job fails until it is written and pushed. A push that keeps the version releases
nothing. The store changelog `changelogs/<versionCode>.txt` stays the app's short "What's new" (500 characters).

Bump the version in a commit that doesn't change `.github/workflows/`: the workflow's token may not tag such a commit
(§28.7), and the job fails. Publishing the Release from the web still works as before.

## 29. Attachment shapes before they load (2026-10-28)

The server now keeps each image's and video's shape in `messages.file_dims` (DESIGN.md §17.5). `Message.fileDims`
reads it (the message fields ask for `file_dims`). In `Attachments.kt`, a lone image or video's box takes that shape
at once instead of the 240 × 160 placeholder, and an image tile in a row of several takes its width (80–112 dp)
before it loads. Video tiles in a row keep their fixed size. A file whose shape the server doesn't know yet, and a
message still sending, behave as before. `CollectionsTest` checks that an attached collection item gets its shape.

## 30. Shared contract and push removed (2026-10-28)

This section covers the app's side of the architecture review (docs/REFACTOR.md round 4).

- **Contract:** `ContractTest` checks the app's field lists (`MSG_FIELDS`, `ROOM_FIELDS`, `USER_FIELDS`, `ROW_FIELDS`,
  `ITEM_FIELDS`, `ACTIVITY_FIELDS`; all but the first two are now `internal` rather than `private`), its `Limits` and
  its file types against the repository's `shared/contract.json`. The web and the server are checked against the same
  file. docs/API.md lists what the app relies on from the server, and what a server change has to keep working for
  installed apps.
- **Shared vectors:** `VectorsTest` runs `shared/vectors/` (folding, search queries, highlighting, lengths, blank text,
  Jump to's matching and ordering). The web and the server's `lib/text.js` run the same cases. Tests find the files through the build's
  `chirkle.repoRoot`, and the test tasks take `shared/` as an input (a change to it runs them again).
- **Writes split out:** `RoomController`'s sends, edits, deletes and reactions are `RoomWrites.kt` (as the web's
  `room/writes.ts`), reaching the window through a `RoomWrites.Host` the controller passes in. Its public methods are
  unchanged.
- **Window and room vectors:** `WindowVectorsTest` runs `shared/vectors/window.json` against `Window.kt` and
  `Cursors.kt`; `RoomScenariosTest` replays `room.json`, recorded from the web's room controller, against
  `RoomController` and a real server. A change to the web's controller is recorded again (docs/API.md), and the app
  has to pass it.
- **Push removed:** the server no longer has `push_tokens` or `push_queue` (§8 note). Gone from the app:
  `registerPush`, `unregisterPush`, `NotifyCheck.forgetPushToken` (with its calls in `CheckWorker` and at log out),
  `SessionHooks.beforeSignOut` (push was its only use) and `Keys.PUSH_ROW`. A value left under that key by a Firebase
  build is never read.

## 31. Pages and the room list as routes (2026-10-29)

The server now answers the room list and a room's message pages as routes (docs/API.md, DESIGN.md §6): the app
names the page and the server writes the filter.
- `Pages` (`Cursors.kt`) builds `PageQuery(room, kind, args, files)`, as the web's `lib/cursor.ts`;
  `WindowVectorsTest` checks both against `shared/vectors/window.json`.
- `ChirkleApi.listRooms` asks `GET /api/chat/rooms`; `page` and `changes` ask `GET /api/chat/rooms/{room}/messages`.
- **Older servers:** an account may be on a server that isn't updated yet. When a route answers 404 (the server
  has no such route: a room you can't see answers no messages, as before), that `ChirkleApi` (one per account) lists
  through the records API from then on, with `PageQuery.legacy()`: the filters the app sent before
  (`LegacyPagesTest`).
- Later the same day, search and the notification check too: `searchQuery` is a `PageQuery` with `q` (the words),
  asked of `page`; `ChirkleApi.notifiable` asks `GET /api/chat/notifiable`. Both fall back as the pages do; the old
  search filter is `legacy()`'s too (`shared/vectors/text.json` has both forms).
- **Tested against an old server:** `LegacyServerTest` runs one session (the room list, every kind of page, the
  changes, search, the notification check) against the test server and against `TestServer.legacyUrl`: the server
  with `CHIRKLE_LEGACY=1`, which leaves out the list routes and `/api/chat/live` (since 2026-11-11 they are Go,
  `server/lists.go`; before, these hooks without the routes of `lib/lists.js`), or an old release's hooks with
  `-Pchirkle.legacyHooks=<its pb_hooks>`. Both see
  the same; the old one answers one 404 and nothing more is asked of the routes. Run 2026-10-29 with the hooks of the
  commit before the routes ("Tech debt, part 4"): passed.

## 32. QA pass 23 ports (2026-10-30)

Two fixes of docs/QA.md "QA pass 23" are the app's too:
- **Initials** leave out a word in brackets, as the web's (`initials()` in `Avatars.kt`): a stand-in "Ann (B)" is "A",
  not "A(" (QA BUG-176).
- **A DM that takes no messages** (one of the two has `no_dms`, as a linked instance's people do once it is unpaired)
  shows why instead of the composer, has no Reply, and isn't a forward target (`Room.dmClosed()` in
  `Rooms.kt`, QA BUG-178). Tests: `HelpersTest`, `LinkedTest`.

## 33. Baseline Profile and Macrobenchmarks (2026-10-30)

docs/PERF.md has the whole product's performance work; this is the app's part.

- **`:baselineprofile`** (`android/baselineprofile`, a `com.android.test` module, minSdk 28) runs against the app's
  new **`benchmark`** build type: the release build (minified, not debuggable), signed with the debug key, talking to
  the dev server (`chirkle.devServer`), profileable from the shell, with http allowed to 10.0.2.2 only
  (`app/src/benchmark`). Release builds are unchanged.
- The journeys (`Journeys.kt`, UiAutomator): start, sign in when asked (alice of `emu-pb.sh`'s seed by default;
  `-Pchirkle.benchUser`, `chirkle.benchPassword`, `chirkle.benchRoom`), the room list, open the busy room (`random`),
  scroll back and down, back to the list.
- `BaselineProfileGenerator` writes the profile on the device; it is kept as `app/src/main/baseline-prof.txt`, which
  AGP compiles into the APK and `profileinstaller` (already a dependency) installs. No Baseline Profile Gradle plugin:
  regenerate by hand after big changes to those screens.
- `StartupBenchmark` (cold start to the room list, `StartupTimingMetric`) and `RoomBenchmark` (opening the room and
  scrolling, `FrameTimingMetric`), each without anything compiled and with the profile.
- New dependency: `androidx.benchmark:benchmark-macro-junit4` 1.5.0 (already in the catalog), in the test module only:
  nothing in the APK.
- The emulator here has no KVM, so its numbers only compare runs with each other, not with §11's budgets (a Pixel
  6a-class phone).

Run (emulator booted, `emu-pb.sh` serving):

```sh
./gradlew --max-workers=1 :baselineprofile:connectedBenchmarkAndroidTest \
  -Pandroid.testInstrumentationRunnerArguments.class=chirkle.android.baselineprofile.BaselineProfileGenerator
```

On the KVM-less emulator Gradle skips the device ("Unknown API Level": it can't read its properties in time), so
build with `:app:assembleBenchmark :baselineprofile:assembleBenchmark`, `adb install -r` both APKs and run
`adb shell am instrument -w -e class chirkle.android.baselineprofile.BaselineProfileGenerator -e user … -e password …
-e room random -e androidx.benchmark.suppressErrors EMULATOR
chirkle.android.baselineprofile/androidx.test.runner.AndroidJUnitRunner`; the profile is
`/storage/emulated/0/Android/data/chirkle.android.baselineprofile/cache/BaselineProfileGenerator_generate-startup-prof.txt`
(this version writes the startup profile only; it serves as `baseline-prof.txt`). The journeys tap "Wait" on the
emulator's "System UI isn't responding" dialogs. The benchmark build keeps its names (`app/benchmark-rules.pro`,
`-dontobfuscate`): a profile from an obfuscated build names classes like `f8`, which the next build renames.

2026-10-30: `app/src/main/baseline-prof.txt` generated (15.5 min on the emulator; 1,072 of the app's own entries
among Compose's, coroutines', OkHttp's…). It ships in the release APK (2.98 MB). Gradle and the emulator don't fit in
the machine's memory together: stop the emulator while Gradle builds.

| On the emulator here (TCG, no KVM) | Nothing compiled | With the profile |
|---|---|---|
| Cold start, first frame (median of 5) | 11.7 s | 11.8 s |
| Cold start, room list shown (`reportFullyDrawn`) | 47.2 s | 37.8 s (−20%) |
| Opening the busy room and scrolling: CPU per frame p50 / p90 | 402 / 1,253 ms | 264 / 771 ms (−34% / −38%) |
| The same, p95 / p99 | 1,792 / 5,347 ms | 1,069 / 3,047 ms (−40% / −43%) |

The emulator is many times slower than a phone, so only the differences mean anything: the profile takes about a
fifth off showing the room list and over a third off the room's frames. The first frame doesn't move (on this
emulator it is mostly the process starting).

## 34. Live replies without their quote (2026-10-30)

The room's live subscription no longer asks the server for the message a reply answers (`LIVE_OPTS` in
`ChirkleApi.kt`, as the web's `api.ts`): that expand cost the server ~5 ms a client for every reply (docs/PERF.md
§2.3). `RoomController.quoted` fills it in from the original in the window, or from the reply's own copy there (an
edit); a reply to a message beyond the window fetches the original (`getMessage`) and the rows that quote it are
patched. Pages, `getMessage` and sends still come with the quote. Tests: `ServicesTest` (a live reply quoted from the
window and kept through an edit; one beyond the window fetched).

Also 2026-10-30, server only: PocketBase closed a realtime connection after 5 quiet minutes, and the app took the
reconnect for a lost one (rooms, unread counts and the open room loaded again). The server now sends every client a
`chat/keepalive` event every 3 minutes (docs/PERF.md §2.4); `Realtime.dispatch` finds no listener for it and drops it,
in every released version.

## 35. QA pass 24 fixes (2026-10-31)

docs/QA.md "QA pass 24" found three gaps where the app didn't do what the web does:
- **Quotes follow the original** (QA BUG-181): a reply quotes the window's copy of the message it answers when the
  window has it (`RoomViewModel.quoting`, the web's `quotedOf`), so an edit or a delete shows in the quote at once.
- **The reply bar follows the original** (QA BUG-182): edited, it shows the new text; deleted, the room archived, or
  posting no longer allowed, the reply ends (an edit in progress too) and doesn't come back (`RoomViewModel.follow`,
  run on every window and store change; the web's `reply.ts`).
- **A revoked session ends** (QA BUG-183): the session is checked when the app comes back after 5 minutes
  (`ChirkleServices.setVisible`, `CHECK_STALE_MS`, the web's `renewal.visible`) and when a room "doesn't exist" while
  signed in (`ChirkleApi.suspectSession`, which runs the `onRejected` check). Reads with a token the server refuses
  answer as to a guest, so without this a password changed on another device left the app showing rooms that "don't
  exist".

Tests: `UiFeaturesTest` (quotes and the reply bar follow an edit and a delete), `ServicesTest` (revoked session).

## 36. The 2026-10-31 redesign

The "Chirkle Sidebar Redesign" design (DESIGN.md §7.1, §7.8; boards in `docs/design-frames/`) restyled the web and the app together. In the app:

- **Theme** (`core/ui/Theme.kt`): the web's new tokens (dark replaced on 2026-11-07, §55). Dark: background `#1a1724`, the room list on `#15121e`
  (`surfaceVariant`), raised `#221e2f` (`surfaceContainer`), accent text `#b9a6ff` (`primary`), the violet fill
  `#6d4aff` (`primaryContainer`, `ChirkleColors.fill`: unread badges, the send button), pink `#f9a8d4` for the NEW line
  (`ChirkleColors.new`), and a quieter `ChirkleColors.dim` for times, "#" and section headings. Light keeps its palette.
  **Font:** Inter, the web's font (DESIGN.md §7.7), bundled as one variable font (`core/ui/res/font/inter.ttf`, 0.88 MB,
  SIL OFL in `core/ui/OFL-Inter.txt`) in place of Nunito (0.28 MB): about 0.6 MB more in the APK (budget 6 MB). No extra
  letter spacing (Material's default 0.5 sp made it loose), as on the web.
- **Room list** (`RoomsScreen`): a search pill on top (the brand opens Accounts, "Jump to…" opens Jump to, your avatar
  opens the profile, or Log in), then Rooms, Direct messages and Collections, each heading with its own "+" (New room,
  New direct message, New collection) in place of the floating New button, then one folded **Hidden & archived** heading
  with how many (the web merged the two sections too), its Hidden and Archived parts inside. Rows are 56 dp with 16 dp
  corners, a raised "#" tile for rooms, the lock or globe after the name, the open room tinted, unread names bold with a
  badge in the fill.
- **Room** (`RoomScreen`, `Composer`, `MessageRow`): the "#" in the title quieter than the name; day headings as
  chips; the NEW line pink with "NEW" at its end; a reply to one of your messages, by someone else, is a tinted card (the
  web's `.to-me`, not in the app before); the composer a 52 dp pill (emoji, field, attach) and a rounded-square send
  button in the fill, dimmed when there is nothing to send; read-only notices (guest, archived, only some may post, a
  closed DM) a 68 dp strip with an icon.

Not ported from the boards: the collections grid with item counts (ported on 2026-11-01, §38), the
voice-message waveform in the player (voice messages came in 0.17, §109, with a level meter while recording only) and the redesigned sheets, accounts and server screens, which keep
their current look in the new colours.

Tests: `UiFeaturesTest`, `UiLinkedTest`, `UiCollectionsTest` use the headings' "+" buttons and the merged heading.

## 37. QA pass 25 (2026-10-31)

QA pass 25 (docs/QA.md) tested the redesign on the web and in the app. Found in both: **BUG-191**, Inter's contextual
alternates (`calt`) drew people's text as something else, "32x1n" as "32×1n", "->" and "<-" as arrows, in room and
user names, messages and the composer. The app's typography (`core/ui/Theme.kt`) now sets `fontFeatureSettings =
NO_CALT` (`"'calt' 0"`) on every style, as the web's `tokens.css` does (`UiPortsTest`). The other bugs of the pass
were in the web's own CSS and menus; the app's quotes put the author on a line of their own, so a short quote doesn't
clip it (BUG-186).

## 38. Polish pass (2026-11-01)

An overnight pass over the redesign boards (`docs/design-frames/`), the web and the app side by side (docs/QA.md,
"Polish pass 2026-11-01"). In the app's room list (`RoomsScreen`, AndroidRooms board):

- **Collections** are tiles, three to a row: a square in the collection's tint (the web's four hues, picked by its id
  as `.t0`–`.t3` are), the lock at its corner when private, how many new as a badge at the other, and under it the
  name and "N items" (the owner's name for one you follow). The rows they replace had no count.
- **Rows** are 48 dp (were 56) with 14 dp corners; the lock or globe moved to the end of the row, before the count.
- **No ⋮ on rows in Rooms and Direct messages**, as the web removed its ⋯ (QA BUG-196): a long press opens their menu
  (Hide, Archive; Close conversation), labelled for TalkBack ("Actions for …"). Hidden and archived rows keep their
  button.

Tests: `UiFeaturesTest` hides a room through the row's long press; `UiCollectionsTest` taps collections in the grid.


## 39. The web's logo as the app icon (2026-11-01)

The launcher icon and the brand mark are the web's logo (`.brand::before` in `web/styles/app/shell.css`): a speech
bubble, round but for its tighter bottom-left corner (radii 50 % 50 % 50 % 28 %), in the grape-to-pink gradient at
135°. The white bubble with three dots on the accent gradient is gone.

- **Launcher icon**: `ic_launcher_foreground` is the bubble, 56 dp inside the 66 dp safe zone, on
  `ic_launcher_background`, the web sidebar's lavender (#F4F1FE). `ic_launcher_monochrome` (Android 13+ themed icons)
  is the bubble's shape alone, so it has nothing to cut out any more.
- **Brand mark** (`BrandMark`, on Log in, the server choice and the room list when the site has no logo): the same
  bubble as a `RoundedCornerShape` filled with `Chirkle.colors.gradient`; `ChirkleIcons.Brand` was removed.
- **F-Droid**: `fastlane/metadata/android/en-US/images/icon.png` re-rendered from the new layers (512 px).

## 40. Swipe back instead of swipe to reply; the web's send arrow (2026-11-01)

- **Swipe back**: dragging a room to the right no longer replies to the message under the finger; the whole room
  follows the finger, and letting go past 30 % of the width (or flicking faster than 800 dp/s) goes back to the
  rooms, like the top bar's Back; a shorter drag springs back. Off while selecting or searching (Back leaves those
  first). Only sideways drags count, so the list scrolls as before. `Modifier.swipeBack` in `SwipeBack.kt`, on the room's
  `Scaffold`. Reply stays in a message's long-press menu.
- **Send button**: the web's arrow (`.i-send` in `icons.css`: a 2 px stroke with round ends) instead of Material's
  paper plane; `ChirkleIcons.Send` is now a stroke drawing.

Tests: `UiFeaturesTest` swipes a room a little (it stays, nothing is quoted) and then all the way (back to the rooms).

## 41. The open room keeps its unread badge (2026-11-02)

The web fix ported (DESIGN.md §18.3, §18.4): a room opened at its first unread message, or scrolled up, kept no badge
and dropped out of the unread rooms at the top of the list although messages below the screen were still unread.
`Unread` (`Sync.kt`) now only leaves out the room whose reader last said `caughtUp` (`following`): from fetched
counts, from live +1s and from `room_reads` refetches. Otherwise the open room keeps the server's count, refetched
after each read that goes in, so it comes down as you scroll. `unreadBadge()` no longer takes the active room; the
open room's badge counts what is left in it too.

Tests: `ServicesTest` reads an open room partway (the count comes down to what is left, a new message while scrolled
up counts, the bottom clears it); `RoomSectionsTest`: the open room with unread messages stays first.

## 42. The web speed pass (2026-11-03)

The web's speed pass (PERF.md §5) changed one thing the app talks to: a message page
(`GET /api/chat/rooms/{room}/messages`) now has an `ETag` and `Cache-Control: no-store`, and answers `304` to
`If-None-Match` with its tag (API.md). The app sends no `If-None-Match`, so it always gets the page as before; OkHttp
keeps no HTTP cache here. Not ported: the web's other changes are how its page is built (rooms kept mounted, rows
read by an `IntersectionObserver`, an icon sprite, a press or hover asking for a room's page early), which the app
does its own way (Compose keeps the room list and the room's state; kept rooms open from the database).

Ported: a session renewal answered after a logout (or another login) no longer saves the old session back
(`ChirkleApi.auth(renewing)`), the web's fix of the same race. Test: `ChirkleApiTest` "a renewal answered after a
logout doesn't bring the session back".

## 43. Anonymous rooms (2026-11-03)

DESIGN.md §35: a superuser can tick `rooms.anonymous` in the admin UI. The server then answers each message of the
room, to everyone but its author, with `author` = the room's id and `expand.author` = a user named after the room that
takes no DMs. The app needs no change. It already shows such an author by name and initials, offers no "Message" for
`no_dms`, groups the messages under it, and shows the author their own messages as theirs (`author` = me). Quotes and
forwards come the same way, and so does the media grid's author. The new fields (`anonymous`, `forwarded_anonymous`)
are not in `fields.message`, so the app never sees them. The server now refuses filters on `author` unless they
compare it with the caller (§35.3). The app's records-API fallback (`LegacyPagesTest`) uses only `author != {:me}`
and `reply_to.author = {:me}`, which pass (`anonymous.test.ts`).

## 44. Collection previews; swipe left for your accounts; 0.1.2 (2026-11-03)

- **Previews**: a collection's tile in the room list shows what is in it instead of a blank tinted square. The server's
  `GET /api/chat/collections` now gives each collection `preview`, its newest four items (`id`, `file`, `video`,
  `poster`; DESIGN.md §31.2), and `MediaCollection.preview` keeps them (empty from older servers: the tile stays
  tinted). One item fills the tile; two to four share it as quarters, newest at the top left, empty quarters tinted.
  Each is `ItemPicture` (grid thumbnail, or a video's poster with a small ▶). Private ones keep their lock, on a dark
  disc over pictures. The list refetches when a collection's `items` changes, so the tiles follow saves and removals.
- **Swipe left**: dragging the room list to the left opens your accounts, as the brand does. The list follows the
  finger; past 30 % of the width or a fast flick it opens, a short drag springs back (off while Jump to is open). The
  gesture is the room's swipe back (§40) made two-way: `Modifier.swipeAway(enabled, toRight, onSwipe)` in
  `core/ui/Swipe.kt`; `swipeBack` is now that, to the right. The accounts screen, dragged to the right, goes back to the
  rooms the same way.
- **Version** 0.1.2 (`versionCode` 3), changelog `3.txt`, F-Droid recipe updated.

- **QA pass 28** (QA.md): `ItemPicture` now fetches a file token before loading (BUG-208: the first screen to show
  items, the room list, got 404s); a video's poster reaches the tiles live (BUG-207, server); the room list's top bar is
  opaque, so rows no longer scroll into the status bar (BUG-209).

Tests: `UiAccountsTest` "swiping the room list to the left opens your accounts", `UiCollectionsTest` (a saved item is
in its collection's preview), `collections.test.ts` (newest four, followed ones too, removal).

## 45. Moderators (2026-11-03)

The app now has what the web gained with DESIGN.md §36:
- `User.moderator` is read from the signed-in user's record.
- `Room.canManage(me)` (`lib/Rooms.kt`) is true for the creator, or for a moderator outside DMs and other instances'
  rooms. It decides *Room access…* and *Archive room* in the room's menu, *Unarchive* in the room list, and whether
  the access screen can be edited.
- In the access screen, a room made private (or given chosen posters) starts with the creator and the moderator, as on
  the web.
- `RoomController.deletable` lets a moderator delete anyone's message outside DMs (not in archived rooms).
  `RoomWrites.remove` sends someone else's message to `POST /api/chat/delete`, since the records API allows only the
  author. Editing stays the author's.
- The message's long-press sheet has *Ban name* or *Unban name* for a moderator. It asks the server
  (`ChirkleApi.isBanned`) each time it opens, and isn't shown for:
  - yourself;
  - people on linked instances;
  - stand-ins (`no_dms`);
  - an anonymous room's author.
- *Ban* asks first, then calls `ChirkleApi.setBanned` (`POST /api/chat/ban`). A toast says how it went.
- A banned user's app is logged out by the revoked-session handling it already has (QA BUG-183): the ban refreshes
  their token key.

Tests: `UiModeratorsTest` covers:
- archiving someone else's room and seeing its access;
- deleting someone else's message and banning and unbanning its author;
- none of it for anyone else.

QA pass 29 (QA.md, BUG-210..218) added three things to the app:
- the session is checked again whenever the live connection comes back, so a banned user is logged out within seconds;
- a moderator's own message where they can't post goes through the delete route;
- the access screen names someone else's room's creator (looked up), and a mirror's remote authors get no *Delete*.

`UiModeratorsTest` covers the creator's name and the warning, and that a banned user's open app is signed out (it
failed without the fix).

## 46. Videos compressed before upload (2026-11-04)

Phones record about 17 Mbit/s at 1080p (a minute is ~130 MB), and the server kept every video as sent. Videos are now
compressed on the phone before they are uploaded, as photos already were (§15.3). This is `VideoPrep` in `feature/room`
and uses Media3 Transformer (`media3-transformer` and `media3-effect` 1.11.1, +0.15 MB in the release APK: 3.46 →
3.61 MB, budget 6 MB). Transformer uses the phone's hardware encoder, so there are no native libraries.

- **Every video goes through it** into an MP4. The source's metadata entries are dropped by a muxer wrapper
  (`NoMetadata`), which removes the GPS location that phones write; Transformer would otherwise copy it. The rotation
  is part of the track, so it is kept.
- **Re-encoded** (H.264, AAC when the audio isn't already AAC) when the short side is over 720 px, the bitrate is over
  ~1.25× the target plus 192 kbit/s for audio, or the file is over the 20 MB limit. It is scaled to a short side of
  720 px (`Presentation.createForShortSide`) and capped at 30 fps. HDR is tone-mapped to SDR on Android 10+.
- **The target bitrate** is 2 Mbit/s, or less when that's what fits a long video into 20 MB (90% of it, minus the
  audio). Below 1 Mbit/s the short side is 480 px. Below 400 kbit/s the video isn't sent: "too long to send (about 4
  minutes at most)". So 1080p comes out about 8× smaller, 4K about 25×.
- **Only remuxed** (fast, no quality loss) when it is already small.
- **When it fails** (a format Transformer can't read, or no metadata): the original is sent as before, if it is under
  20 MB.
- **Bigger picks are accepted:** a picked video may be up to 4 GB, since only the result has to be under 20 MB. It is
  read straight from its content URI, so the original isn't copied.
- **Composer:** each video shows as a chip in the tray: "Waiting: name", then "Compressing 45%: name". Videos are
  compressed one at a time (hardware encoders are few), and × cancels one. Send is disabled until they are ready, so a
  message can't go without its video. A video counts towards the 10 files while it is compressed.
- **Collection Upload:** "Compressing 1 of 3… 45%", then "Uploading…". The compressed file is kept for a retry after a
  429, and deleted after.

The web still uploads videos as they are; browsers have no comparable encoder without a large WASM build.

Tests: `VideoPrepTest` (the plan: 1080p and portrait at 720p/2 Mbit/s, small ones remuxed, a long one at the bitrate
that fits and 480p, too long refused, MP4 names). Transformer itself doesn't run on Robolectric, so the export hasn't
been tried on the emulator yet.

**Fix (2026-11-25):** on a device the compressed video joined the tray, but its "Compressing 81%" chip stayed, so Send
stayed disabled and × did nothing. `Preparing` is a data class and each progress update replaces it with a copy, so
`preparing - p` (the original, progress -1) matched nothing. The chip is now removed by id, and × removes it too.

**Version** 0.1.3 (`versionCode` 4), changelog `4.txt` (video compression and moderators), F-Droid recipe updated.

## 47. Shared files, no file tokens; 0.1.4 (2026-11-04)

The server keeps each file once and opens attachments and collection items by URL alone (DESIGN.md §37). The URLs
are the same, and a `?token=` is ignored, so 0.1.2 and 0.1.3 keep working unchanged.

- **No token for this server:** `FileTokens` asks the server once (`ChirkleApi.needsFileTokens`: listing the
  `files` collection is 403 here, 404 on a server from before) and then answers "" without a request, so the URL
  builders add no token, nothing is fetched before a room shows, and Coil's cache keys are the URLs themselves. A
  server from before still gets a token, kept fresh as before (§7.3): an account can be on either.
- **Collections:** saving or attaching names the same file on the server; the app sends the same requests. The save
  sheet of an item opened from a collection shows that collection ticked: the server lists it as having the file
  (`UiCollectionsTest`).

Tests: `ChirkleApiTest` (this server wants no token; the token route is still there for older apps).

**Version** 0.1.4 (`versionCode` 5), changelog `5.txt`, F-Droid recipe updated.

## 48. Crash switching accounts; 0.1.5 (2026-11-05)

A request in flight when an account was switched away from came back as an `ApiError` in a cancelled coroutine, which
ended the app (QA BUG-226). `toApiError()` now rethrows a cancellation instead of wrapping it.

Tests: `UiAccountsTest` (switching accounts while requests are in flight).

**Version** 0.1.5 (`versionCode` 6), changelog `6.txt`, F-Droid recipe updated.

## 49. A moderator bans someone who takes no DMs (2026-11-05)

The message sheet left out Ban for anyone with `no_dms`, so a moderator couldn't ban a person who had turned DMs off
(QA BUG-230). Ban is offered to them now. A Telegram stand-in is refused by the server, which says why.

Tests: `UiModeratorsTest` (someone who takes no DMs can be banned).

## 50. UI review: Jump to beginning, the reaction row, the profile's headings (2026-11-06)

From the UI/UX review of 2026-11-06 (docs/QA.md "QA pass 32"):
- **Jump to beginning** (BUG-233): the room menu has it last, as the web's does, and a guest's menu has only it
  (DESIGN.md §23.3). It loads the first page (`RoomController.jump(PageKind.First)`) and shows the top.
- **The message sheet's reactions** (BUG-232): six quick reactions and "+" need 368dp. On a narrower screen (320dp,
  or a larger display size) Compose squeezed "+" to nothing, so a reaction outside the six couldn't be added. The row
  now holds as many quick ones as fit next to "+".
- **Profile** (BUG-241): one "Profile" section holds the picture and the name, as the web's Settings does, instead of a
  "Display name" heading over a field also labelled "Display name".

Tests: `UiPortsTest` (Jump to beginning shows the first message; a 320dp sheet keeps a full-size "Add reaction").

## 51. The new logo (2026-11-06)

The logo is now `logo.svg` (the repo root), traced from the designer's `logo.jpeg`: a round speech bubble (a
slightly tall ellipse) with a soft tail at its bottom left, in a violet-to-pink gradient at 45° (#7E46FD → #D3267A).
It replaces §39's bubble with the tighter corner everywhere.

- **Launcher icon**: `ic_launcher_foreground` is the new logo, its farthest point 32 dp from the centre (inside the
  66 dp safe zone), still on the lavender `ic_launcher_background`; `ic_launcher_monochrome` is its shape alone.
- **Brand mark** (`BrandMark`): the vector `core/ui/src/main/res/drawable/brand_mark.xml` (the logo filling its
  box) instead of a `RoundedCornerShape` filled with a gradient; `ChirkleColors.gradient` is gone with it.
- **F-Droid**: `fastlane/metadata/android/en-US/images/icon.png` re-rendered from the new layers (512 px).

## 52. Swipe right for your accounts; swipe back from a collection; 0.1.6 (2026-11-06)

- **Your accounts**: the room list now opens them when dragged to the **right** (was left, §44), and they come in from
  the start of the screen (entry metadata `FROM_START` in `ChirkleNav` reverses the shared X axis for them, both
  ways). Dragged to the left, the accounts screen goes back to the rooms.
- **Collections**: a collection's page has the room's swipe back (§40): dragged to the right, it goes back.

Tests: `UiAccountsTest` "swiping the room list to the right opens your accounts", `UiCollectionsTest` "swiping a
collection to the right goes back".

**Version** 0.1.6 (`versionCode` 7, with §50 and §51), changelog `7.txt`, F-Droid recipe updated.

## 53. Emoji by name (2026-11-06)

The web's emoji search and ":name" in the composer (DESIGN.md §20.6), ported the same day.

- **Names**: `core/data` `lib/EmojiNames.kt` holds the web's lines (`web/src/lib/emoji-names.ts`: the emoji, its short
  name, more words), with `findEmoji` (the same order: exact names, then names beginning so, shorter first, then the
  rest), `emojiNamed`, `emojiToken` and `wholeEmojiName`. The regexes end in `\z`: Java's `$` also matches before a
  last line break.
- **Composer**: `RoomViewModel` works out `suggestions` (up to 8) from the text before the caret on every change.
  They show as a row of chips over the field ("🔥 :fire:", the chosen one tinted); a tap puts the emoji in place of
  ":name", with a space after when it ends the text. With a hardware keyboard, Enter or Tab puts in the chosen one,
  ↑/↓ choose (round the row), Escape hides them until another ":name" is typed. A whole ":name:" becomes its emoji
  when the text grows to end in it (a keyboard may commit several characters at once). Picked emoji join Recent.
- **Emoji sheet**: a search field over the tabs ("Search emoji"); what it finds replaces the categories ("Found", "No
  emoji found"), a tab empties it, and the keyboard's Done picks the first found. It isn't focused when the sheet
  opens, so the keyboard doesn't cover the emoji.

Tests: `EmojiTest` (the web's lines and its finding and token cases), `UiPortsTest` "typing a colon and a name offers
emoji…" (the row, a tap, a whole ":fire:", sending; the sheet's search and a tab emptying it). Robolectric draws no
emoji (`Glyphs` leaves every grid empty), so what the sheet finds is checked on `EmojiTest` only.

## 54. QA pass 33: the media grid follows deletes, wrapping albums, Jump to collections (2026-11-07)

From docs/QA.md "QA pass 33":
- **Media grid** (BUG-244): the grid subscribes to the room's messages while it is open (as the viewer does, BUG-155):
  a message deleted meanwhile, or a forward whose original was (its files emptied), takes its tiles away. Opened, they
  showed a broken image. A video without a poster is a dark tile there too, as in the room and on collections.
- **Albums** (BUG-247): a message's images and videos are a `FlowRow`, as the web's wrap: in one `Row`, four tiles of
  80–112dp next to the avatar didn't fit a 360–411dp phone, and the last ones, with their "+N", were cut off.
- **Jump to** (BUG-245): it finds your collections and those you follow too, as the web's does (DESIGN.md §32):
  `jumpTargets` takes the store's `Collections`; a collection's note is "Collection" or whose it is, and it is never
  "away" (hidden or archived rooms are).
- **Collection tiles** (BUG-248): a private collection's lock, over pictures, sat on the last quarter's play badge; it
  now follows the name under the tile (an empty tile keeps it in its corner).

Tests: `UiPortsTest` "the media grid drops a message deleted while it is open", `JumpTest` "collections are found
too".

## 55. Dark theme from chirkle.com (2026-11-07)

The dark theme took the colours of chirkle.com's dark hero demo, on the web (DESIGN.md §7.8) and here
(`core/ui/Theme.kt`): graphite in place of grape. Background `#1a1b1e`, the room list on `#111214` (`surfaceVariant`),
raised `#232428` (`surfaceContainer`), text `#ecece8`, `muted` `#b0b4ba`, `dim` `#9ea2a9`, outlines `#3a3d42` /
`#2a2c30`, and one lavender `#a58bff` for both the accent text (`primary`) and the fill (`primaryContainer`,
`ChirkleColors.fill`). The fill is light now, so what is on it is ink `#16181a`: the new `ChirkleColors.onFill`
(white in light) for unread badges, a collection's new count and the send icon. Light is unchanged.

## 56. Live messages on one topic (2026-11-09)

The server sends each message once, on `chat/messages`, to everyone who can see its room (server/live.go,
PERF.md §7). It no longer runs its JS enrich hook once for each listener of `messages/*`, which with 100 people
listening made each message and reaction take seconds. `ChirkleApi.subscribeMessages` and `subscribeAllMessages`
listen to that topic: the room's subscription keeps the events of its room, and the activity reads the same events.
The app asks `GET /api/chat/live` once per server. On a 404 (a server from before) it subscribes to the messages
collection as it did. Events are the same records (the contract's message fields, `author` and `forwarded_from`
expanded), so nothing above `ChirkleApi` changed.

Tests: `LegacyServerTest` "with a server from before live messages…" (the same events from both servers, one
`/api/chat/live` each; `TestServer.legacyUrl` drops that route too), `ChirkleApiTest` realtime, and every screen
test that waits for a live message. Server: `tests/integration/live.test.ts`, `access.matrix.test.ts` (live
messages as one more way in).

## 57. Usage statistics (server, 2026-11-09)

The server counts who is online and how much the apps are used, for a web page moderators and superusers open
(`/stats`, DESIGN.md §40). The app has no screen for it, on the user's choice, and nothing in it changed: its realtime
connection is counted as Android because its subscribe request carries OkHttp's default User-Agent (`okhttp/…`).
Setting a User-Agent of the app's own would need `stats.js appOf` to know it. The new `site.no_stats` field is hidden,
so the app's read of `site` is unchanged. Server tests: `tests/integration/stats.test.ts`.

## 58. A line while the room list or a room is fetched (2026-11-09)

The web's loading line (DESIGN.md §7.9): when the app is slow there is something to see. `LoadingLine` (core/ui) is
a 2 dp indeterminate bar in the accent, laid over the top of the room list (under the top bar) and of a room (under
its header). It shows once a fetch has taken 400 ms (`LOADING_LINE_MS`, the web's `LOADBAR_MS`), so a quick one shows
nothing, and goes as soon as nothing is out. Not over a first load's spinner (no rooms yet; a room still in
`Phase.Loading`), and in a room not over search results.

- Room list: `AppState.listLoads` counts the requests out now: `RoomsSync.load` (rooms and hidden rows) and
  `UnreadSync.load` (the counts). A logout's reset keeps the count, so loads still out count back down to 0.
- Room: `RoomController.busy` is true while any of its reads is out: the first load (and Retry), history at either
  end, a jump (also the writes' jump to latest), going to a message, catching up once live, and the refetch and gap
  fill after a reconnect. Writes have their own signs (pending rows, the upload bar).

Tests: `ServicesTest` "the room list and a room say while they are being fetched" (the list's count goes up and back
to 0; a room is no longer busy once ready). Web: `tests/e2e/loadbar.spec.ts`, `tests/unit/loadbar.test.ts`.

## 59. Searching the forward picker (2026-11-09)

The forward sheet (§21.3) had only a list to scroll. It now has the web's search field (`web/src/views/room/forward.ts`,
"Search rooms and people") over the list. Typing narrows the rooms and DMs to those whose title holds the text, with
case and accents folded as in Jump to (`jumpFold`) and a leading "#" or "@" ignored. After a 200 ms pause (the web's
`SEARCH_DEBOUNCE_MS`) the people search runs too: the people it finds come after the rooms, except those you already
have a DM with (they show as that DM) and those who take no DMs (§16.7). Picking one of them opens the DM
(`RoomActions.openDm`) and forwards there (`ForwardTo.ToUser`). The keyboard's Done forwards to the first match.
The field isn't focused when the sheet opens, so the keyboard doesn't cover the list, the same as the emoji sheet.
The list keeps the height of the full list while you type, so the sheet doesn't shrink under your finger. Test:
`UiFeaturesTest` "the forward picker searches rooms and finds people with no DM yet".

## 60. Handles, mentions and Mentions & replies (2026-11-10)

The web's DESIGN.md §41, ported. `User.handle` and `Message.mentions` are read (`fields.user`, `fields.message`).

- **Messages**: `linked()` (core/ui) marks each "@handle" (`splitMentions`, `lib/Mentions.kt`, on the web's vectors) in
  the accent and bold, yours on the tint; a message mentioning you gets the reply-to-you card.
- **Composer**: "@" before the caret (`mentionToken`) asks `GET /api/chat/mentionable` after 120 ms; the people show
  in a column over the field (`People`, content description "Name @handle"); a tap, or Enter/Tab with a keyboard,
  puts "@handle " in. Emoji suggestions and people never show at once.
- **Room list**: a "Mentions & replies" row first (an "@" tile, "N new"), opening `InboxScreen` (route `Inbox`); a room
  with unread mentions or replies shows an "@" (`MentionBadge`, "Mentions you") before its count. `UnreadSync` keeps
  `AppState.mentions` and `inbox` from `GET /api/chat/unread` and refetches on `chat/inbox` (a server from before
  sends none and its counts lack both: no "@", no count).
- **InboxScreen** (feature/rooms): the web's page; opening it sees all (`POST /api/chat/inbox/seen`); a tap opens the
  message (`Room(id, msgId)`).
- **Profile**: a Handle field with its own Save.
- **Notifications**: the check's `notifiable` includes mentions on the server; they go on the "Mentions and replies"
  channel (was "Replies"; same id).

Tests: `VectorsTest` (mentions, `mentionToken`), `ContractTest`, `UiMentionsTest` (suggest and send, the "@" and count
live, the inbox opening the message and reading clears the "@", the handle saved and a taken one refused). Looked at
in Robolectric screenshots (room list, inbox, room with the suggestions).

## 61. QA pass 34 (2026-11-10)

docs/QA.md "QA pass 34".

- **BUG-253:** the composer's "@" list (`People`) is at most 200dp high and scrolls; eight people over a phone's
  keyboard had pushed the top bar and the messages off and squashed the field.
- **BUG-254:** `InboxScreen` listens to `chat/inbox` while open and drops a row taken away (`ChirkleApi.subscribeInbox`
  now hands over `InboxEvent`). `UiMentionsTest`.

## 62. Forgot password (2026-11-08)

DESIGN.md §39, ported the same day. While the site says `password_reset` (`Site.passwordReset`, from `SITE_FIELDS`;
false from an older server, which doesn't send it), Log in shows "Forgot password?" under the password. It opens
`AuthMode.Forgot` on the same screen, without the tabs: the email (the one typed to log in), "Send link"
(`ChirkleApi.requestPasswordReset`, the address in lower case), then "If an account uses …, a link to set a new
password is on its way. It works for 30 minutes." "Back to log in" returns. The emailed link isn't one of the app's
(`/r/`, `/c/`), so it opens the web app's Set a new password page in the browser; the app's session on that account
ends with every other, and the app asks to log in again as for a password changed elsewhere.

Tests: `UiPasswordResetTest` (the site's flag and the request against the test server, the form on the screen, no
link without mail settings).

## 63. Forgetting an account mid-request (2026-11-10)

CI's `UiAccountsTest` (switching accounts while requests are in flight) failed once with `SQLException: connection is
closed`, the same crash as §48 by another way: a new account left before logging in is forgotten, its database closes,
and a database call still running in its stopped services fails with that, not with a cancellation. The services'
scopes (`appScope` and each `Run`) are `endingScope`s now: an error after the scope was cancelled is dropped, since
that work is thrown away anyway. An error while the scope runs still ends the app, as before.

Tests: `EndingScopeTest` (dropped after the cancel, not before), `UiAccountsTest`.

## 64. Swipe back from Mentions & replies (2026-11-10)

`InboxScreen` has the room's swipe back (§40, `Modifier.swipeAway(toRight = true)`): dragged to the right, it goes
back to the rooms. Only sideways drags count, so the list scrolls as before.

Tests: `UiMentionsTest` "swiping Mentions and replies to the right goes back to the rooms".

## 65. Read in the room, seen in the inbox (2026-11-10)

DESIGN.md §41.4, the same day as the web: a mention or reply you have read in its room no longer counts as new in
Mentions & replies. The server leaves it out of `inbox` in `GET /api/chat/unread` and marks it `read` in
`GET /api/chat/inbox` (`InboxItem.read`, false from an older server); `InboxScreen` doesn't tint it, and a read sent
while the inbox count isn't 0 makes `UnreadSync` fetch the counts again. A reaction is still only seen in the inbox.

Tests: server `tests/integration/mentions.test.ts`; `UiMentionsTest`.

## 66. QA pass 35 ports (2026-11-11)

The app's side of QA pass 35's fixes (QA.md):

- **Reaction limits (BUG-258) and failed reactions (BUG-260).** The server takes at most 20 different emoji on a
  message (no limit per person), and refuses more with the reason on `emoji`. Mentions & replies has one row for all
  of one person's reactions to a message; its `emoji` names them ("👍🎉 +3"), which `InboxScreen` shows as it is. `RoomWrites.react`
  resolves to null when done, "" when it never reached the server, or the server's reason; `RoomViewModel` shows the
  reason as a toast, or "Couldn't add your … reaction" without one. Before, the pending change was dropped before
  asking whether it was still the latest, so a failed reaction always counted as done and the app said nothing.
- **"@you" contrast (BUG-262).** `linked()` takes `mineColor`: your own mention is drawn in `onSurface` on its tint,
  as the web's `.mention.me` is in `--text`; the accent on the tint of a message to you was under 4.5:1.
- **Your mention by the server's list (BUG-265).** A message's "@handle" is highlighted as yours only when its
  `mentions` hold you (`MessageRow`), not because the text has your current handle: a handle someone gave up and you
  took doesn't make their older mentions yours.
- **Password length (BUG-267).** PocketBase takes at most 71 bytes of password and, past 72, refuses without a reason.
  Signup checks `Limits.PASSWORD_MAX_BYTES` (contract `passwordMaxBytes`) first; a password change and a reset get the
  server's reason, which the screens already show on the field.

Tests: `ServicesTest` "a refused reaction says why, and shows as it was"; `ContractTest`; `UiFeaturesTest` "signing up
logs you in" (a too-long password first).

## 67. Back to the reply (2026-11-11)

DESIGN.md §19.5 on the app. Tapping a quote passes the reply (`RowActions.onQuote(id, from)` → `RoomController.goTo(id,
from)`), which is pushed on a stack once the original shows; `RoomState.back` is the last one. While there is one, the
button at the bottom right reads "Back" (content description "Back to reply"), and each tap
(`RoomController.goBack`) goes to that reply and drops it; then it is "Jump to latest" / "New" again. Jumping to the
latest or the first page clears the stack, and so does reaching the bottom of the latest messages
(`RoomController.dismissPill`, not at the bottom of a window back in history; 2026-11-13); search results go to a message without adding to it. At most 50.

Tests: `ServicesTest` "after following quotes, goes back to each reply in turn, then forgets them" (also at the bottom
of the latest messages, not of history).

## 68. QA pass 36 ports (2026-11-12)

- **Jump to's order (BUG-268).** A room whose only time is its creation (never opened in the app, no latest message)
  comes after every room with activity or opened here (`JumpTarget.made`, `Jump.kt`), as on the web: someone's new
  public room no longer comes before the room you left. A collection with nothing in it, never opened, goes with
  them. A typed query still ranks by the match first.
- BUG-269 (a live listener added while connecting, never bound) was web-only: `Realtime.kt` dispatches from its
  listener map at event time. BUG-270 (a realtime client that stops reading blocked the server's hooks) is fixed in
  the server; the app reconnects after the server drops a client that fell 512 events behind, as after any drop.
  BUG-271 (a reply's quote 32px past the column) was web-only: the app's quote is inside the text column.

Tests: `VectorsTest` jump.json "QA BUG-268" (§70).

## 69. QA pass 38 (2026-11-12)

- **Done in the people search (BUG-272).** New message, and Add people on the room access screen, pick the first
  person found when the keyboard's Done is pressed (`UserSearchDialog`), as the forward sheet and Jump to already did,
  and as Enter now does on the web. Only the current query's results count: Done while the search is still on its way
  picks nobody.
- **The room menu's Members (BUG-274).** Someone other than its creator (or a moderator) got "Members" in any room's
  menu, and in a public or Open Air room it opened an empty screen ("Members of #room" and nothing else). It is now
  offered only in a private room, with the count, "Members (3)", as on the web; "Hide room" is no longer offered for an
  archived room (it is under Hidden & archived already), also as on the web.

Tests: `UiFeaturesTest` "Done in the people search opens a DM with the first person found (QA BUG-272)", "a public
room's menu has no Members for anyone but its creator, a private one's counts them (QA BUG-274)".

## 70. Jump to's ordering in the shared vectors (2026-11-15)

- `shared/vectors/jump.json` has an `order` section, which `VectorsTest` runs through `jumpTargets` and `jumpMatches`,
  as `vectors.test.ts` runs it through the web's `targets` and `matches` (REFACTOR §64). The cases copied by hand
  into `JumpTest` are gone; it keeps what a collection target says.
- To run the same cases, `jumpTargets` takes an optional `current` (the room or collection you are in) and
  `jumpMatches` puts it last with nothing typed, and after another as good a match, as the web does (QA BUG-139).
  The room list passes none, so nothing changes for the app's users.

Tests: `VectorsTest` `jumpOrder`; `JumpTest`.

## 71. Answers, unread counts and strings, shared with the web (2026-11-15)

From docs/REFACTOR.md round 5 (items 54–56). Nothing changes for the app's users.

- **The routes' answers:** `shared/schema/answers.json` has a JSON Schema and examples for each `/api/chat/*` answer;
  the integration tests check every answer they get against it. `AnswersTest` (core/data, lib) decodes every example
  with the model `ChirkleApi` decodes that route with and `PbJson`, and fails on a route in the file that is neither
  decoded nor listed as read some other way (`live`, `password`, the ignored answers, the web's statistics). A route
  the app starts reading moves from that list to the decoders. Written down there: a message's JSON fields may be
  `null` (one relayed from a linked server), which `PbJson`'s `coerceInputValues` already reads as empty.
- **Unread counts:** `UnreadScenariosTest` (core/data, repo) replays `shared/vectors/unread.json` against `Unread`
  (Sync.kt) and a real server, as `RoomScenariosTest` does `room.json`: messages, your own, mentions, replies, a
  reaction, a room read in part, caught up, scrolled up, read on another device, a deleted unread message. Recorded from
  the web's `unread.ts`; the app passed it unchanged.
- **Strings:** every screen's text is its module's `res/values/strings.xml` (`app`, `core/ui` and each feature), as
  the web's `web/src/strings/`: `stringResource` in composables, `LocalContext.current.resources` in their lambdas,
  a `Resources` parameter for plain helpers (`accessWarning`, `passwordProblem`, `inboxWhat`, `Formats.day`),
  `AuthViewModel` a resolver and RoomViewModel its Application. Counts are plurals (`room_found`, `room_items`).
  `core/data`'s text (errors, visibility labels, emoji categories) is `lib/Strings.kt`: no Context there.
  `tests/unit/strings.test.ts` fails on inline text in the app's shipped Kotlin. A translation is a `values-xx/`
  beside each strings.xml, and `lib/Strings.kt` would then move to resources too.
- **QA:** docs/QA.md's bug tables have a "Fix in" column (`web`, `app`, `server`, or `app n/a (why)`): a web fix
  says what the app got (`tests/unit/qa.test.ts`).

Tests: `AnswersTest`, `UnreadScenariosTest`; `UiPasswordResetTest`, `UiAccountsTest`, `UiFlowTest` on the moved strings.

## 72. QA pass 39 (2026-11-15)

- **The composer's lists after a send (QA BUG-276):** `RoomViewModel.submit()`, `startEdit()` and `cancelEdit()` work
  out the emoji and people offered again (`suggest()`) after replacing the text, so what was offered for a sent ":name"
  or "@an" goes with it, as on the web. `pickSuggestion` and `pickPerson` put their pick only where the text still has
  the ":" or "@" they were offered for; before, a pick from a list left over an emptied composer cut the text past its
  end and crashed. Test: `UiPortsTest` "sending closes the emoji and people offered…".
- **Text left inline (QA BUG-278):** the collection tiles' "1 item" is the plural `rooms_items`, their lock's
  description `rooms_private`, Room access's "creator" `room_creator`, and the reaction list's "1 person" / "2 others"
  `Strings.people` / `Strings.others`. `tests/unit/strings.test.ts` now takes anything given to `contentDescription`
  or `Text(`, and any "number word" phrase, for text.

Tests: `UiPortsTest`; `HelpersTest` (reactors, unchanged output); `strings.test.ts`.

## 73. Your data and deleting your account (2026-11-15)

The web's (DESIGN.md §43), on the profile screen under Session:

- **Your data**: the screen asks where the newest export is (`ChirkleApi.exportStatus()`, `GET /api/chat/export`) when
  it opens. **Prepare my data** asks for one (`startExport()`); the server's worker makes it (§43.5) and the screen
  says "Preparing your data…", asking again every 3 s while it is open (`LaunchedEffect` keyed on the state). Made, it
  says its size and until when, with **Download** and **Prepare again**. Download hands the link
  (`exportFileUrl()`: `/api/chat/export/file` with a fresh file token) to the system's download manager, as
  attachments are (`chirkle.android.ui.download`, §26): the file goes to Downloads as it comes, never through the app's
  memory.
- **Delete account**: what it deletes, a choice of "Keep my messages, shown as by “Deleted account”" or "Delete my
  messages too" (radio rows; neither chosen says so), the password, and **Delete my account**
  (`ChirkleApi.deleteAccount()`, `POST /api/chat/account/delete`). A wrong password is said under the field. Done, the
  app logs that account out (`ChirkleServices.logOut()`), as the web does; another signed-in account (§17) takes over
  as after any log out. The messages, when they go, go after, by the server's worker.
- Others see the account as "Deleted account" with initials, as any name: nothing in the app tells it apart, and its
  DMs refuse new messages with the server's reason.

Tests: `ChirkleApiTest` "your data downloads, and deleting the account…" (none, queued, done after the worker's tick,
the link fetched without the session, a wrong password's field, no sign-in after), `UiFeaturesTest` "your data is
prepared in the background, then offered to download" and "deleting your account asks your password, then logs you
out". `AnswersTest` decodes both export routes' examples as `ExportStatus`. The download manager's fetch itself is by
hand on the emulator, not yet tried.

## 74. Room invite links (2026-11-16)

The web's (DESIGN.md §44):

- **Making one:** the access screen (`RoomAccessScreen`) has an **Invite link** section under the members
  (`InviteSection`, in `InviteScreen.kt`), for whoever manages the room (`canManage`), while Private is chosen and the
  room is saved as private, and not for a copy of another instance's room. It reads the room's link
  (`ChirkleApi.invite()`) when shown. Without one: **Works for** (1, 7 or 30 days, chips) and **Create link**
  (`makeInvite()`). With one: the address (selectable; the account's server + `/invite/<token>`), "Works until … ·
  nobody has joined by it yet", **Copy link** (the clipboard), **Share** (the system's share sheet: a chat app is
  where most links go on a phone; the web has no Share), **New link** and **Revoke** (`revokeInvite()`). Each acts at
  once, not on Save, and says what it did.
- **Opening one:** `/invite/<token>` is a route (`InviteLink`, `routeOf`), so a link on the account's server opens
  the app (App Links: the manifest's `/invite/` path prefix; on another server's account, `Accounts.forLink` as for
  rooms, §17.3). `InviteScreen` reads where it goes (`invitePreview()`): "Join #club", who made the link, how many
  members, until when. **Join the room** (`joinInvite()`) adds you, reloads the room list (`RoomsSync.reload`, so the
  room doesn't open as gone) and replaces the screen with the room. Someone in it already gets **Open the room**; a dead
  link says "This invite link doesn't work", also when it stops working before Join is pressed.
- **A guest** (a link opened with nobody signed in, §23.3) is asked to log in: **Log in** remembers the link
  (`ChirkleNav`'s `inviteAfterLogin`, saved with the stack) and the screen comes back once they are signed in, as the
  web's `lastPage` does.

Tests: `ChirkleApiTest` "an invite link is made, read, joined, made again and revoked" (a non-member is told the room
doesn't exist; a guest's preview; uses counted; the old token 404 after a new one), `UiInvitesTest` (the access
screen's Create, New link and Revoke against the server; joining from the link lands in the room; a guest logs in from
it and comes back to it; a link revoked while open says so), `RoutesTest` "an invite link", and `AnswersTest` decodes
the four JSON routes' examples. Not tried on the emulator yet: App Links verification of the new path (the server's
`assetlinks.json` is for the whole domain, so nothing changes there), and the share sheet.

## 75. QA pass 41 (2026-11-16)

QA pass 41 (QA.md) on invite links and the account's data:

- **An archived room's link** (QA BUG-282): `InviteSection` takes the room's `archived`. Archived, it says "The room is
  archived: its link doesn't work until the room is unarchived." and offers only **Revoke**: no address, Copy, Share,
  Works for or New link (the server refuses a new link in an archived room). As the web's dialog. Test:
  `UiInvitesTest` "an archived room's link can only be revoked".
- **Prepare again within 10 minutes** (QA BUG-283): the server answers the export it made (§43.2), so the screen looked as
  if nothing happened. The status line now adds "It was prepared less than 10 minutes ago, so this one is still the
  newest." when the answer is the same export. Test: `UiFeaturesTest` "your data is prepared in the background…".
- **A server from before these features** (QA BUG-285, app only: the web is always its own server's): the profile
  screen hides Your data and Delete account when `GET /api/chat/export` is a 404, and the access screen hides the
  invite link section when `GET /api/chat/rooms/{room}/invite` is (for a room you manage, a current server never
  answers 404 there). Before, both showed buttons that could only fail. Not tested against an old release's hooks
  (`LegacyServerTest`'s legacy server keeps this repository's JS routes).
- Nothing to change for BUG-280 and BUG-281 (the server's): someone taken out of a private room opening its link gets
  the dead link's page, as for any 404.


## 76. Opening at the start (2026-11-17)

App-only fixes (the web already did both):

- **A long first unread message** (or any message gone to, §18.5): `Scroll.Target` put the message's bottom edge at the
  bottom of the list, so one taller than the list opened at its end. Now one taller than the list opens with its top
  edge at the top; shorter ones are placed as before (QA BUG-163's rule).
- **Mentions & replies opened at the bottom**: the list starts with only its spinner row, and the first page came in
  above it while the list kept that row in view. A page loaded from the top now scrolls the list to its first row.
- Not covered by a test (Robolectric's layout doesn't size rows as a device does); compiled and checked by reading.


## 77. Animated WebP (2026-11-19)

Ported with the web's fix (DESIGN.md §15.3, §17.5):

- **Sending**: `ImagePrep.prepare` re-encoded every WebP as JPEG, so an animated one arrived as its first frame. It
  now reads the header first and sends an animated WebP (a VP8X chunk with the animation flag, `isAnimatedWebp`) as
  it is, as GIFs are. Test: `ImagePrepTest`.
- **Showing**: `isGif` became `showsItself` (GIF or WebP): a WebP's tile loads the file, not the server's
  first-frame thumbnail. Test: `HelpersTest`.
- **Playing**: before, the app played no animations at all (GIFs included): Coil decodes only the first frame
  without `coil-gif`. `Images.loader` now adds `AnimatedImageDecoder` (Android 9+: GIFs and animated WebPs) or
  `GifDecoder` (Android 8: GIFs only; an animated WebP shows its first frame there). Not covered by a test
  (Robolectric doesn't animate); built and checked by reading.


## 78. A 401 on a read checks the session (2026-11-19)

Ported with the web's change (`api.ts`, from the SDK 0.29 change that clears the session after a 401):

- **Before**: `ChirkleApi.call` ran the `onRejected` check (QA BUG-183) only for a refused write. The server reads a
  token it refuses as none, so a revoked session's reads mostly answered as to a guest, and one refused by a login-only
  route (`GET /api/chat/collections`, `inbox`, `saved`, …) failed without a word until the app came back after 5
  minutes or something was sent.
- **Now**: any 401 to a request sent with the session runs the check too (still not for `/auth-` calls, which say so
  themselves), and a revoked session ends. A read's 403 or 404 doesn't (usually a missing record). Not the SDK's way of
  clearing the session on the spot: the check confirms with `auth-refresh` and logs out through `logOut`, as a session
  that ran out does.
- In practice a password changed on another device now ends a connected app's session within moments: the change
  arrives live and the collections reload gets the 401.
- Tests: `ChirkleApiTest` (a 401 on a read is told, a missing record isn't), `ServicesTest` (a login-only read's 401
  ends a revoked session). QA BUG-183's `ServicesTest` no longer checks that a quick return skips the check
  (`checkStaleMs`): against a real server the live reload ends the session first. Web: `tests/unit/api.test.ts`.

## 79. Notification taps can't be forged (2026-11-20)

From a security audit of the app. `MainActivity` is exported (the launcher, App Links, shares), and `take()` trusted any
intent with the action `Notifications.OPEN`: another app on the phone could make the app switch to an account and open
a room id of its choosing, unchecked. An id such as `../../collections/…` then reached two request paths built without
encoding (`ChirkleApi.media`, `removeItem`): a GET to another route of the user's own server, with their session.

- **Now**: a notification's tap goes to `.NotificationOpen`, an `activity-alias` of `MainActivity` with
  `exported="false"`. Other apps can't target it, and an intent sent to `MainActivity` itself names `MainActivity` as
  its component, so `notificationRoute()` (`nav/Routes.kt`) opens a room only for the alias's intents, and only with
  ids that are ids (the `[a-z0-9]{15}` of `routeOf`); a bad message id is dropped, the room still opens.
- `ChirkleApi.media` and `removeItem` encode their id in the path, as every other route does.
- App Links are unchanged: any app could already open `/r/<id>`, but a link can't choose the account.
- Tests: `RoutesTest` (only the alias counts, bad ids open nothing), `UiNotifyTest` (a posted notification's tap names
  the alias and opens its message). Web: nothing to port (the web has no such entry point).


## 80. QA pass 42 (2026-11-20)

- **Changes made while a room's subscription is set up** (QA BUG-290, with the web): `RoomController`'s catch-up
  after a page that came before the subscription also runs `refreshWindow()`, so an edit, a delete or a reaction
  made in between shows (before, only newer messages were fetched). Test: `ServicesTest` "QA BUG-290 …" (an
  interceptor holds the realtime subscribe).
- **Mentions & replies scrolls after composing** (QA BUG-289): §76's `list.scrollToItem(0)` ran in the load's
  coroutine as `items` changed, measuring the list again with the old rows inside a frame; under Robolectric the
  screen never laid out. A counter bumped by the load and a `LaunchedEffect` on it scroll once the rows are composed.
  Test: `UiMentionsTest`'s swipe test, which failed on every run since §76.
- **A transparent WebP stays transparent** (QA BUG-287, with the web): `ImagePrep` re-encodes a still WebP with an
  alpha flag (VP8X) or bit (VP8L) as PNG, not JPEG (`webpHasAlpha`, `asPng`). Test: `ImagePrepTest`.

## 81. Compressed answers from the server (2026-11-21)

The server gzips JSON answers of 1 KB or more (PERF.md §15, `server/compress.go`). Nothing changed in the app: OkHttp
asks for gzip and unpacks it itself, since the app sets no `Accept-Encoding` of its own. A room page of 50 messages
comes as ~5 KB instead of ~48 KB. The realtime stream and files are sent as before.

## 82. Radix violet (2026-11-22)

The violet is Radix violet, on the web (`tokens.css`) and here (`core/ui/Theme.kt`), in both themes. The fill
(`primaryContainer`, `ChirkleColors.fill`: unread badges, send, switches, primary buttons) is step 9 `#6e56cf` with
white on it (5.4:1); dark's `onFill` is white again, not ink. Accent text (`primary`, links, the tint) is step 11:
`#baa7ff` in dark (was the fill's lavender `#a58bff`), `#6550b9` in light (was `#5b3df5`). The notification colour
and `colors.xml`'s `accent` are `#6E56CF`.

## 83. Too many searches (2026-11-22)

The server now limits message searches (QA SEC-4, DESIGN.md §29.1): 20 at once per person, then one every 2 s, else
429. The app's room search (`RoomViewModel.runSearch`) shows `errorMessage`'s "Too many attempts. Wait a few seconds and
try again." for a 429, as the web does, instead of "Couldn't search. Check your connection." The app's legacy search
filter (a server from before the routes) is counted the same. Test: `UiFeaturesTest` "too many searches…". The
server's other changes of the day, staff words reserved as handles (SEC-2) and `….invalid` addresses refused (SEC-3),
need nothing here: the profile screen shows the server's reason on `handle` as it already did.

## 84. Who can see a room, at the start of its row (2026-11-22)

The web's sidebar moved a room's visibility mark from after its name into the leading slot where "#" was
(`visibilityLead`, `room-list.css`), and its rows got denser (28px rooms, 32px DMs and collections; 40px on a narrow
screen). The app's room list follows: the tile at the start of a room's row is `Visibility.listIcon()` ("#" for private,
people for public, a globe for Open Air), named for TalkBack by the visibility's label, and the lock or globe after the
name is gone. Tiles and DM faces are 32 dp (were 40) with 12 dp between them and the name; rows keep their 48 dp touch
height. Elsewhere (the access screen's choices, headers) `Visibility.icon()` is unchanged: lock, globe, "#".

## 85. "#" for public, a lock for private, in the room list (2026-11-22)

The web's sidebar swapped its leading marks: `visibilityLead` now shows "#" for a public room and a lock for a private
one (the globe stays for Open Air), the same marks as everywhere else. The app's room list follows by using
`Visibility.icon()` on the row's tile; `Visibility.listIcon()` (§84) is gone.

## 86. Reactions seen in their room (2026-11-22)

The server counts a reaction to your message as seen in Mentions & replies once you have read its message in the room
and marked the room read after it came (`room_reads.reactions_seen_at`, DESIGN.md §41.4). `UnreadSync` (`Sync.kt`)
does as the web's `unread.ts`: `ChirkleApi.subscribeInbox` now hands over the event's `kind`, and a `create` of a
`reaction` in a room whose reader is open (and has read something, the app not away) marks it again at the same
position (`again()`, batched like `seen()`) instead of refetching the counts at once; the counts are fetched once that
mark is in. Test: the shared scenario "a reaction to you that comes in while you read its room is seen there"
(`UnreadScenariosTest`, with the vectors' new `wait` step).

## 87. Reactions without chips (2026-11-23)

As on the web (DESIGN.md §20.3, `reactions.css`): `MessageRow` draws each reaction as its emoji (17 sp) and count
(14 sp) with no border or fill, the count in the accent and bold when it is yours, muted otherwise; the row is pulled
6 dp left so the first emoji lines up with the text, and the add-reaction button is a bare smiley-plus in `dim`. `ChirkleIcons.AddReaction` is now the web's `.i-react`
stroke drawing (1.8 wide, the circle open where the plus sits, dot eyes) instead of the Material glyph. Each
keeps a 32 dp tap target.

## 88. QA pass 43 (2026-11-23)

Nothing to change in the app. The pass's two bugs were the web's at a larger text size (QA BUG-292, BUG-293: a menu
and the composer's "@" list wider than a phone): the app's menus are Compose `DropdownMenu`s, which keep to the screen,
and its "@" and ":" lists are rows across the composer's width, so a larger font scale wraps or cuts their text instead.

## 89. Room view redesign (2026-11-23): ported in §99

The web's room view redesign (DESIGN.md §7.7, the look; the "Room view redesign" canvas) is not in the app yet: the
frosted header and composer over the list, the reply's header and square attachment tiles inside the composer's box,
the buttons' own row under several lines on a phone, the reply-to-you chip with your face (no message to you is a tinted
card on the web any more: a mention is highlighted in the text), link previews as a ghost line with the domain, and the authors' faces on
the scroll button. To port: `RoomScreen`'s top bar and composer drawn over the list with a translucent fill (Compose
has no backdrop blur before Android 12: the tint alone below it), `MessageRow`'s quote and previews, and the pill.

## 90. Light theme from the room view redesign (2026-11-23)

The web's light theme took the "after · light" board's colours (DESIGN.md §7.8, `tokens.css`): white for the pane and the
sidebar, ink `#0b0b10`, neutral greys `#3f3f48` (muted) and `#62626e` (dim), `#e7e7ec` lines, `#f1f1f4` hover, and
`#5536d0` as both the accent text and the fill (white on it). The app's `Light` scheme and `LightChirkle` in
`core/ui/Theme.kt` follow: `LightFill` is the accent, the surface containers are neutral greys, a picked row
(`secondaryContainer`, `own`) is `#efebff`; the window background (`MainActivity`, `values/colors.xml` `bg`) is white.
Dark is unchanged and keeps `Fill` `#6e56cf`. The launcher icon's lavender background is left as it is.

## 91. Reply redesign (2026-11-24)

As on the web (DESIGN.md §19.3, the "reply redesign" canvas): `MessageRow`'s quote is a one-line pill under the name
and over the text, 4 dp from each (8 dp from the message above when the reply goes on a group: 10 dp from its
text, as on the web): the quoted author's face (20 dp), name
and text, `ChirkleIcons.Image` before "Attachment" for files alone, italic for "Message deleted". Your own words quoted
sit on `Chirkle.colors.tint` with your name in the accent; others' on `surfaceContainerHigh`, name and text muted. The
accent bar and two lines are gone. `MSG_FIELDS` asks for the quoted author's `avatar` too (`shared/contract.json`).
This ports §89's reply-to-you chip.

## 92. Author's name opens the DM; Ban in the DM's menu (2026-11-24)

As on the web (DESIGN.md §16.5, §36.4): tapping another author's name in `MessageRow` opens the DM with them
(`RowActions.onAuthor` → `RoomActions.openDm` → `RoomNav.openRoom`; a snackbar says why if it fails). Not your own
name, not while selecting, not for a guest, and not for anyone who takes no DMs or when you don't (§16.7). On the web the
name was a menu with *Message*; the app had no author menu, only the long-press sheet.

In a DM, a moderator's room menu (`RoomMenu`) has *Ban name* or *Unban name* for the other member (this instance's
people only), asked of the server (`ChirkleApi.isBanned`) each time the menu opens; *Ban* asks first with the same
dialog as the sheet's. The sheet keeps its *Ban* (it is how someone who takes no DMs is banned, QA BUG-230).

Tests: `UiModeratorsTest` "an author's name opens the DM, whose menu bans and unbans them" and "others' name opens the
DM too, with no Ban in its menu".

## 93. No Ban on a stand-in (2026-11-25)

`users.kind` is public now (migration 58, DESIGN.md §5.1) and `MSG_FIELDS` asks for `expand.author.kind`
(`shared/contract.json`); `User.kind` carries it ("" from a server before). The message sheet offers no *Ban* on a
stand-in (`kind` other than `person`: a Telegram sender's, a deleted account), which the server refuses. On the web the
name of such an author is plain text instead of a menu with *Ban…* alone (§36.4).

**Version** 0.5.0 (`versionCode` 12, with §77–§93 and §46's fix), changelog `12.txt`, F-Droid recipe updated.

## 94. The composer's emoji sheet stays open (2026-11-27)

As on the web (DESIGN.md §20.4), picking in the composer's emoji sheet puts the emoji in and leaves the sheet open, so
several can be added at once; swiping it down or tapping outside closes it. The reaction sheet still closes on the
pick. No test: Robolectric draws no emoji, so the grid is empty in `UiPortsTest`.

## 95. The screen stays on while a video plays (2026-11-27)

In the viewer, a video playing past the phone's screen timeout dimmed and turned off the screen. `Video` (`ViewerScreen`)
now follows the player's `onIsPlayingChanged` and sets `keepScreenOn` on the view while it plays. Paused, ended or
swiped away, the screen times out as usual again. The browser handles this for the web's `<video>`. No test:
Robolectric doesn't play video. Check by hand on a device.

## 96. A far reply's original on screen (2026-11-27)

Tapping the quote of a reply whose original wasn't loaded opened the history around it with the original at the top
edge or off screen (QA BUG-294). The list's scrolls (`Scroll.Target`, `Top`, `Bottom` in `RoomScreen`) now wait,
up to 5 s, for the rows the list has been composed with (`composed`), not `vm.rows`, which is a frame ahead: an index
into rows the list didn't have yet was measured on the old window. The quarter raise above the bottom (§18.5's rule for
the target) is now up to that line, from where the target is: near the start of the history it no longer pushes the
target to the top. The same scroll opens a room at its first unread message, which gains the same fix. Checked on the
Android 9 emulator; `UiFeaturesTest` covers the end result.

## 97. QA pass 44 (2026-11-28)

Two fixes in the room (docs/QA.md, QA pass 44). **The keyboard after Reply and Edit** (QA BUG-296): the message sheet's
Reply and Edit asked the composer for focus while the sheet's window still had the focus, so the cursor went in but the
keyboard stayed closed. They now count a request (`focusAsked` in `RoomScreen`), and an effect waits for the room's window
to have the focus again, then focuses the box and calls `LocalSoftwareKeyboardController.show()`. **The edit bar's hint**
(QA BUG-297): "Enter to save · Esc to cancel" only with a hardware keyboard (`Configuration.keyboard == KEYBOARD_QWERTY`
and not hidden); on a touch screen, where Enter makes a new line, the bar shows the message being edited, as the reply
bar shows its quote (`Composer`). The web's side of it is BUG-299 (Save and Cancel under its edit box on a phone).
Checked on the Android 9 emulator; `UiFeaturesTest` "edits show as edited" checks the focus and the hint.

## 98. QA pass 45 (2026-11-28)

**A picture that doesn't load** (QA BUG-302): `Avatar` drew its coloured circle and the picture over it, so a picture
that failed (gone from the server, the server out of reach) left an empty circle. It now shows the initials then, as
the web's avatar does on its `error` event (DESIGN.md §15): `AsyncImage`'s `onError` sets a flag kept per URL.
`UiFeaturesTest` "a picture that doesn't load shows the initials" (a file the server doesn't have: 404). The pass's two
web fixes had nothing to port: the app's forward sheet already shows each room's lock or globe (BUG-300), and its room
list has no open-row highlight for a collection's count (BUG-301).

## 99. Parity pass: the sidebar, the creation cards, the room view redesign, the specs' gaps (2026-11-28)

**The room list** (the web's sidebar improvements, 2026-11-23): a row shows a number only for what is addressed to you,
a room's unread mentions of and replies to you or a DM's unread messages; otherwise unread is a dot, its count read out
("3 unread"; a number reads "2 mentions of you or replies, 5 unread"). The rule is `unreadMark` (`lib/Rooms.kt`); the
"@" badge is gone. Mentions & replies shows the faces of who the newest are from (`UnreadCounts.inboxFrom`, the server's
`inbox_from`, kept in `AppState.inboxFrom` and cleared with the count) in place of its count, read as "4 new, from Maya
and Sam". A followed collection's tile shows its owner's face before their name (`CollectionOwner.avatar`). Both fields
are optional: from an older server the rows look as before. Not ported: the pinned blurred header, hover effects, small
caps and the borderless you-row (PARITY.md says why).

**Creating** (the web's creation cards, 2026-11-24): New room and New collection say a name already taken as you type
and disable Create until it changes (`takenRoom`, `takenCollection`; `listedNameKey` compares as the server does: spaces
tidied, invisible characters dropped, NFKC, case folded, a room's leading "#"s ignored). The name field's icon follows
the chosen type. A new collection is Public or Private, each with what it means, public by default (it was a checkbox,
private by default). The people search (New message, adding people) shows each person's @handle under their name, the
matched letters in bold (`matchRange`), and "No one found for “…”" with "Check the spelling or try their @handle." They
stay dialogs: a phone has no sidebar to open a card in.

**The room** (§89, the web's room view redesign): the list runs under the header and the composer, which are the pane at
72 % (`GLASS`; no backdrop blur before Android 12), and is padded by them. The scroll math (`RoomScreen`'s `Scroll.Target`
and `shown`) measures the clear part: offsets start over the composer, and `afterContentPadding` (the header) is taken
off the end. The header shows a private or Open Air room's lock or globe after its name (its word as the description),
without the "Public" / members line. The composer is one filled box 8 dp in: the reply's or edit's header as its first
row, the text, emoji · attach · send at its end (a bare arrow in the accent, faint while there is nothing to send), and
the attachments as 72 dp square tiles with a corner × (files: an icon and the name; videos being compressed: a spinner
and the progress). Once the text wraps, the buttons move to a row under it until the text is shorter than when it
wrapped. A message to you is no longer a tinted card: your handle is highlighted in the text and a reply's pill has your
name in the accent (§91). Link previews are a ghost line: the favicon (or the site's first letter on a tile), the site
without "www." (`siteOf`), a dot, the title, which gives way first. The scroll button is glass and shows faces: whose
reply "Back to reply" returns to, or the newest three authors (not you) of what came in out of sight (`pillFaces`).
Checked on Robolectric screenshots (native graphics) of the room list, a room, and a reply with wrapped text.

**Touch targets:** an attachment tile's × is touched anywhere in the 48 dp around it (it was 22 dp).

**Tests:** `SidebarTest` and `RoomViewTest` (the helpers), `UiSidebarTest` (dots and numbers, taken names, a public
collection by default, the handle and "No one found"), `UiMentionsTest` updated for the new descriptions. The web specs'
cases PARITY.md had as not yet run: `UiGapsTest` (password change, the unread line, forwarding and deleting several,
closing and reopening a DM, unhiding, who can post) and `EdgesTest` (reconnect's gap fill and the history's edges at the
room controller). `UiA11yTest` checks that everything tappable on the login, rooms, room, archived room and profile
screens has a label and a 48 dp touch target; contrast and a TalkBack pass are still by hand. Tests that counted the
Hidden & archived fold ("(1)") now match its heading only: the suite's server is shared, and other tests' archived
public rooms are listed there too. Still not run on the app: opening a room from its cache before the server answers,
a room closing to guests while one reads it, and what the pickers and the download manager do (by hand on a device).

## 100. Pinned messages: the field only (2026-11-28): ported in §102

The web shows a room's pinned messages (DESIGN.md §45): `rooms.pins`, written only by `POST /api/chat/pins`. The
shared room fields (`shared/contract.json`) now list `pins`, so `ROOM_FIELDS` asks for it too (`ContractTest`), and
`Room` doesn't decode it yet (`ignoreUnknownKeys`). Nothing else changed: the app keeps working against servers with
and without pins. To port: a `pins: List<Pin>?` on `Room`, the bar in `RoomScreen` under the header, and Pin / Unpin
in the long-press menu for whoever may pin (`canPin`: either member of a DM, else `canManage`, never archived).

## 101. Discover and room groups: not on the app yet (2026-12-07): room groups ported in §103, Discover in §105

The web has Discover collections (DESIGN.md §46) and room groups (§47), with new routes: `GET /api/chat/discover`,
`GET`/`PUT /api/chat/groups`, `/api/chat/groups/{group}/invite` and `/members`, and `/api/chat/joins/{token}`
(served as `/join/<token>`). Nothing the app reads changed, and it keeps working as before: it ignores the routes
(`AnswersTest` lists all eight in `notDecoded`), shows every room in Rooms, and opens a `/join/` link in the browser
(not in the App Links). To port: the groups as sections of `RoomsScreen` (from `room_groups`, live), a screen to sort
rooms into them, the group invite panel, `/join/` in the App Links with a join screen as the room invite's, and a
Discover screen off the Collections heading.

## 102. Pinned messages (2026-12-19, 0.11.0)

The web's pins (DESIGN.md §45) on the app. `Room.pins` (`Pin`: message, by, at, text) is decoded now, and comes with
the room everywhere it already did: the room list, `GET` of a room, realtime room updates and the saved list.

- **The pin bar** (`Pins.kt`, under the room's header, of the same glass, while the room has pins): the pin icon,
  "Pinned message" (or "Pinned message 2 of 3") over the pin's text, or "Attachment" for one without text. Tapping it
  goes to the message (`RoomController.goTo`, however far back, as a quote does) and moves on to the next older pin, so
  tapping again walks through them all. With more than one, a chevron lists them all; whoever may pin gets × (Unpin).
  The pin shown stays the same while others are pinned or unpinned (the web's `current`), and the one you just pinned
  is the one it shows. On the web the label is for screen readers only; on a phone it is shown small over the text, as
  the bar has a line of its own.
- **Pin / Unpin** in the message sheet, between Forward and Select, for whoever may pin (`Room.canPin`: either member
  of a DM, else `canManage`, never archived); not on a deleted or service message, nor one still sending.
  `POST /api/chat/pins` (`ChirkleApi.setPin`, `RoomActions.setPin`) answers the room, which goes into the store. A pin
  or unpin that works says nothing (the bar and the sheet's Unpin already do); one that fails says why.
- **The pinned mark**: a small pin after a pinned message (`RowActions.pinned`), "Pinned" to TalkBack.
- **The message sheet** is a row longer with Pin, which ran it off a short screen (Robolectric's 470 dp, and small
  phones): its rows are 48 dp now (was ListItem's 56), and it scrolls when they still don't fit.

Tests: `UiPinsTest` (Pin from the sheet and Unpin from the bar; the bar walking through two pins, listing them, keeping
its pin when another is pinned elsewhere, and following an unpin made elsewhere; no Pin or × for someone who may not
pin; either member of a DM pins).

## 103. Room groups (2026-12-19, 0.11.0)

The web's room groups (DESIGN.md §47) on the app, but for Discover (§46), which stays on the web for now.

- **Your groups** (`repo/Groups.kt`, `GroupsSync`, a port of the web's groups.ts): `AppState.groups`, loaded when
  someone signs in, then live from your `room_groups` row (so a change on the web or another device shows at once) and
  read again on every reconnect and once the subscription is in. A change shows at once and is saved
  (`PUT /api/chat/groups`), one at a time in order; refused, the groups are read back and the change throws, to say
  why. A live event or a read from before a save that is out doesn't put the old groups back. On a server from before
  room groups (`GET /api/chat/groups` a 404) `groups` stays null and nothing of them shows.
- **The room list**: each group of yours with rooms in it is a section above Rooms, its rooms in their usual order
  (`groupRooms`: a room only in the first group that names it). Its heading folds it, saved with the groups (so on
  every device), and folded it keeps only its unread rows, as Rooms does. Rooms' heading has a button with two bars,
  "Group rooms", for the page; with every room in a group, Rooms says "No rooms here right now." and "Create one" opens
  New room.
- **Room groups' page** (`GroupsScreen`): New group (its name field ready), a card per group, Rooms last ("Default").
  The pencil renames (Done, ✓ or leaving the field keeps it; Back doesn't), the bin deletes after asking (its rooms go
  back to Rooms and its link stops working: the web deletes at once, a phone asks as a tap is easy to miss). Each room
  has a menu, "Move … to", listing your groups and Rooms (`moveRoom`), which is how the web's touch screens move rooms
  too: the web's drag and drop is for a mouse.
- **A group's invite panel**: the person-plus button on a group with rooms. **Invite link**: "Create a link" (7 days),
  then the link (`/join/<token>`) to copy or share, and the expiry as chips (7, 1, 30 days; the nearest to what is
  left is lit, another makes a new link); "Joins #a and #b." and, when fewer than the group's rooms, "You can invite to
  1 of 3 rooms: the private ones you manage." **Add people**: before typing, the people you share rooms with; a search
  finds others; tap to pick (✓), someone in every room already is greyed ("In every room"); "Add Leo to 2 rooms" adds
  them all in one call (`POST /api/chat/groups/{group}/members`) and a line says who went where, and which rooms were
  full. The web has no Revoke for a group's link, nor does the app: deleting the group or making a new link ends it.
- **A group's link** (`JoinScreen`, the route `JoinLink`): `/join/` is in the App Links, so a link to the server opens
  in the app. It says which group, its rooms and who made it; signed in, "Join all 2 rooms" adds you to each and opens
  the first (all full: "Those rooms are full."); a guest logs in and comes back to it, as for a room's link (§74); in
  all of them already, each room opens from there. A link that doesn't work says so.

Tests: `RoomGroupsTest` (sections, a room in its first group only, moves, new ids), `AnswersTest` (the seven routes
decoded), `RoutesTest` (`/join/`), `UiGroupsTest` (a group above Rooms, folded for good and renamed elsewhere, live; the
page's New group, rename, move and delete; the panel's link and Add people; joining by a link, and one that doesn't
work).

## 104. Sidebar changes 21, 22, 27 and 29 (2026-12-19, 0.11.0)

The web's sidebar changes of 2026-12-04 (changes 19–29 of the redesign replica's sidebar page), as far as they fit a
phone. Unread mentions' senders (`GET /api/chat/unread` `mentions_from`) are decoded now (`UnreadCounts.mentionsFrom`,
kept in `AppState.mentionsFrom`, dropped for the room you are in, as `mentions` is).

- **29. Rooms: faces or a dot.** A room's row shows who wants you, not how many: the faces of who mentioned you or
  replied (newest first, three at most, overlapping and ringed as Mentions & replies' row), or a dot when there's only
  something new or the server doesn't say whose. "2 mentions of you or replies from Ada and Bea, 5 unread" is read out.
  A DM still shows its unread messages as a number (`unreadMark`: `Faces`, `Dot`, `Count`).
- **22. Plain counts.** The numbers that are left (a DM's, Jump to's, Mentions & replies' without faces) are plain bold
  numbers without a pill; the dot takes the text colour, not the accent.
- **21. Section headings with a rule.** A hairline runs from each heading (Rooms, Direct messages, Collections, a
  group's) to its buttons.
- **27. Someone else's collection.** Nothing sits on a collection's pictures: its new items are "+3" right of its
  name, the owner's face and name on the second line as before.
- **Not on the app:** 19 (the dark rail), 20 (the frosted brand bar), 23 (spacing) and 26's accent ring on the open
  collection are desktop only, as the cards say; 24 and 25 are about the profile button at the sidebar's foot, which
  the app has as the avatar on top; 26 (cards) and 28 (faces on Mentions & replies) the app had already.

Tests: `SidebarTest` (`unreadMark`), `AnswersTest` (`mentions_from` decoded), `UiMentionsTest` (the faces' label, live).

## 105. Discover collections (2026-12-19, 0.11.0)

The web's Discover (DESIGN.md §46) on the app: `DiscoverScreen` in `feature/rooms`, the route `Discover`, opened by the
compass in Collections' heading ("Discover collections"); a guest has no Collections, so no compass.

- **The page**: Back, "Discover", a search pill (the name or the owner's, after a pause in typing), the lead line,
  Popular / New / Following as chips (Following counts those you follow), and the collections two to a row as on the
  web's phone layout: a 2×2 mosaic of the newest items in the collection's tint (`Preview`, as Collections' tiles), its
  name, and the owner's face, name (or "You") and how many items. "Show more" fetches the next page of 48 (`more`).
  Empty: "No public collections yet.", "You don't follow any collections yet. …" or "No public collection matches …".
- **Follow** is a frosted pill on the mosaic's corner; Following is filled with a ✓. It changes at once and calls the
  existing `POST /api/chat/subs`, then reloads Collections so the room list has it; refused, it goes back and a
  snackbar says why. Your own has no Follow. Tapping a collection opens its page (`CollectionPage`).
- `ChirkleApi.discover(sort, q, page)` → `DiscoverPage` (`DiscoverItem`s); `AnswersTest` decodes the route now.

Tests: `UiDiscoverTest` (the compass, a search, Follow and Following, the collection in Collections, an empty one not
listed, your own without Follow, no match).

## 106. The message changes (2026-12-19, 0.11.0)

The web's message redesign of 2026-12-03 (0.7.0; the redesign replica's messages page, changes 07–18) on the app,
which had kept its own look for messages until now.

- **07. Times in the gutter.** A message that continues someone's group shows its time under where the avatar would be,
  small and dim, without AM/PM (`Formats.gutter`: the locale's clock with its day period taken out, as the web drops
  `dayPeriod`); level with a big emoji's line.
- **08. Mention chips.** "@handles" sit in rounded chips on the tint, yours filled with the accent. A span's background
  can't have round corners, so `linked` marks each mention (`MENTION`) and `ChipText` draws the chips from the text's
  layout, one per line when a mention wraps.
- **09. Big emoji.** A message that is only emoji, one or several, is 36 sp (the web's phone size): `onlyEmoji`, the
  web's rule with Extended_Pictographic as code point ranges (the JVM's and Android's regex engines disagree on it).
- **11. A deleted message** is one slim line with no avatar or name: "MESSAGE DELETED · Yuki Tanaka, 2:11 PM", read out
  as "Message deleted · Yuki Tanaka, 2:11 PM".
- **12. Spacing.** 12 dp before each person's group (was 10), the name a touch larger (15 sp) and the time smaller.
- **13. Names in colour.** Each author's name in their avatar's colour (`AvatarPalette[avatarColor(id)]`), mixed 82%
  toward the text colour as the web's `color-mix`, so it reads in both themes.
- **14. Days and room events** are small uppercase labels: the day on a hairline with no chip, a room event in small
  dim capitals. Both are read out as written (their description), not letter by letter.
- **15. The room's welcome.** The start of the history is a tilted gradient tile with the room's mark ("#", or the other
  person's initial in a DM) and a sparkle, "Welcome to #name" with the name in the gradient, and "This is the very
  beginning of the room. Say hi 👋" under it, over a soft glow. TalkBack hears "Beginning of #name", as before.
- **16. A lighter reply quote.** No pill: a small ↳ arrow, the face, the name (yours in the accent) and the start of the
  text in muted type.
- **17. The audio player** gains a seek bar (a `Slider`: tap, drag or TalkBack's adjust), a speed button (1× → 1.5× →
  2×, set on the player only while it plays: setting a speed on a paused `MediaPlayer` starts it), and Download. The time
  reads "0:42", then "0:12 / 0:42" once played; the length is known after the first play, as the file is fetched then.
- **18. No italics.** Forwarded labels (and the bridge's) are small dim capitals; "The original message was deleted" and
  a quote of a deleted message plain dim text.
- **Not on the app:** 10 (quick reactions first in the hover toolbar): a phone has no hover, and the long-press sheet
  already starts with quick reactions (§53).

The test harness's `waitFor(text)` now also matches what a screen reader hears, since the welcome, days, room events
and a deleted message show text other than what they say.

Tests: `OnlyEmojiTest` (the web's cases), `UiMessageLookTest` (the welcome and its reading, the day in capitals, a time
in the gutter, big emoji, the slim deleted line, the audio player's speed and Download).

## 107. Late and failed answers (2026-12-23, 0.14.2)

QA pass 47 (docs/QA.md), what changed on the app:

- **Mentions & replies** keeps the rows shown when something new comes, follows what comes or goes while a page loads,
  and sees nothing while the app is away (BUG-307, 308, 320).
- **After a reconnect**, `RoomController.gapFill` goes on page by page from the last message before the gap; a page that
  fails leaves the window in history at the gap, filled by scrolling or the next reconnect (BUG-326). A failed jump to
  the latest messages says so (BUG-325).
- **A group's invite panel** asks again when the group's rooms change, after `GroupsSync.settled()` (BUG-311).
- **`attempt`** (`core/data`, `lib/Attempt.kt`) is `runCatching` that lets a cancellation through: use it for work a
  `LaunchedEffect` or a job may cancel, where a failure is shown (BUG-321).
- **Message search** can be tried again after a failure, and Search pressed while it is out searches (BUG-323). A
  collection's page survives the network failing as it follows changes (BUG-322).
- Tests: `UiSlowAnswersTest` (answers held back or failed by an OkHttp interceptor: `UiHarness(compose, http)`),
  `EdgesTest`.

## 108. Saved messages (2026-12-24, 0.15.0)

The server now lets a user open a DM with themselves: their saved messages (DESIGN.md §16.8), a DM whose only member
is them. The app has them as the web does:

- `Room.isSaved(me)` in `Rooms.kt`; `title` calls them **Saved messages**, `otherMember` is you, and `dmClosed` is
  always "" (they take your messages with DMs turned off). Jump to uses the title. `RoomActions.openDm` matches a DM's
  exact members, so your own id finds your saved messages and not any DM you are in.
- **Your avatar** in the room list's search pill (content description "Saved messages", was "Profile") opens them,
  making them the first time. Their **⋯** menu starts with **Profile settings** (`RoomNav.profile`); Close
  conversation is not offered (nor Hide room, nor the list row's long-press menu): they can't be closed. `RoomsScreen`
  lost its `onProfile`: the profile is reached only that way.
- `SavedPicture` (`core/ui/RoomIcon.kt`): a bookmark (`ChirkleIcons.Bookmark`) on the primary colour, where a DM shows
  the other person, in the list, the top bar, Jump to and the forward and share pickers (`RoomPicture`).
- The composer says "Write a note to yourself"; the beginning "Beginning of your saved messages", with a 🔖 and a line
  saying only you see them.
- **Forward** lists Saved messages first, also before they exist (a `ForwardTo.ToUser` of yourself, which opens them).
  Forwarding there says "Saved to your saved messages." (the app already stays in the room after any forward).
- Tests: `LinkedTest`; `UiFeaturesTest` (the avatar and the menu, forwarding into saved messages not yet made). Every UI
  test that opened the profile goes through `UiHarness.openProfile()`; the baseline profile's journeys look for
  "Saved messages".

## 109. Voice messages (2026-12-24, 0.17.0)

The web records voice messages since 0.16.0 (DESIGN.md §48); the app records them too, as the web does on a phone:

- **Attach**'s menu has **Record audio** (`ChirkleIcons.Mic`) after Files, on a device with a microphone
  (`FEATURE_MICROPHONE`). It opens `VoiceRecorderSheet` (`feature/room/VoiceRecorder.kt`) in a `ChirkleSheet`: the state
  with a dot, the time against "/ 10:00", the level as 48 bars (`MediaRecorder.getMaxAmplitude`, square-rooted, every
  0.1 s), and Cancel, the big red Start / Pause / Resume (`0xFFE0393E`, as the web's) and Send, each with a caption.
- **The microphone permission** (`RECORD_AUDIO`, new in the manifest with `android.hardware.microphone` not required)
  is asked for on Start, not when the sheet opens. Refused: "Chirkle can't use your microphone. Allow it in the app's
  settings, then try again." with **Open settings** (the app's details page).
- **Recording**: `MediaVoiceRecording`, `MediaRecorder` mono at 32 kbit/s, **Ogg/Opus** from Android 10 ("Voice
  message.ogg", `audio/ogg`), **AAC in MP4** before ("Voice message.m4a", `audio/mp4`); `pause()` / `resume()`. Into a
  folder of the outbox (`RoomViewModel.voiceFile`), so a message sent offline goes when the outbox does. The clock runs
  on a 0.1 s delay loop (`VoiceRecorders.clock`, the test clock in tests), stops while paused, and at 10:00 pauses
  itself ("10-minute limit reached"). Leaving the app (ON_STOP) pauses it: Android stops giving a background app the
  microphone.
- **Send** (from 1 second) stops the recorder and sends at once as a message of its own (`RoomViewModel.sendVoice`): a
  reply to the message being replied to, if any; the text typed and the tray stay. Refused, the file stays in the
  sheet to send again. **Cancel**, × , back, a tap outside or leaving the room release the recorder and delete the file.
- **The player** calls a voice message (`isVoiceMessage`, `core/data/lib/Files.kt`, as the web's) "Voice message",
  with a small microphone in the primary colour, not by its file name; Download keeps the name.
- Tests: `UiVoiceTest` (a stand-in `VoiceRecording` through `VoiceRecorders.factory`: Start, Pause, Resume, Send with the
  draft kept; Cancel sends nothing and deletes the file; a refused permission, answered through Robolectric's
  `lastRequestedPermission`; the player's name), `HelpersTest` (`isVoiceMessage`).

## 110. Reported messages (2026-12-28, 0.18.0)

Anyone reports someone else's message to the moderators, who see it in Mentions & replies (DESIGN.md §49), on the web
and in the app alike:

- **Report…** (`ChirkleIcons.Flag`, the web's `.i-flag`) is last in the message sheet (after a moderator's Ban), for someone else's
  message that is sent and not deleted nor a service message. A dialog, "Report message", asks "Report this message to
  the moderators? Why:" with Spam, Abuse and Other (`TextButton`s) and Cancel. Picking one calls
  `ChirkleApi.report` (`POST /api/chat/reports`) and the snackbar says "Reported. The moderators will take a look." or
  why not (`RoomViewModel.report`).
- **A moderator's Mentions & replies** has a row per reported message (`InboxItem.report`, `InboxReport`): "Cleo and 13
  others reported a message by Bob in #general" (`inboxWhat`, plurals; "in a direct message" for a DM), then
  "14 people reported this message · Spam 12 · Abuse 1 · Other 1" in the error colour (`inboxReported`) and the
  message as the report kept it. It opens the message when its room is one you can open (`report.open`); a DM's opens
  nothing. **Dismiss** on the row (`ChirkleApi.dismissReports`) takes it away; one that fails says so under the list.
- Tests: `UiModeratorsTest` (Report from the sheet with a reason; a moderator's row with the count and reasons, and
  Dismiss), `AnswersTest` (the report row in the inbox example).

## 111. Message rows drawn only when they change (2026-12-30, 0.20.1)

`RoomScreen` made new `RowActions` on every composition, so a message in any other room drew every row on screen again.
`RowActions` holds callbacks only and is kept (`remember`); a row's reactions, names, badges, upload progress and pin are
parameters of `MessageRow`, so Compose skips the rows whose own haven't changed. Something new that a row shows goes in
as a parameter, never through `RowActions`: read there, the row wouldn't follow it. Test: `UiRowRedrawsTest`
(`onRowComposed` counts them). Numbers: PERF.md §21.
