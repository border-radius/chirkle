# Changelog

What changed in each version, for the people who run and use Chirkle. The Release workflow publishes a version's
section as its GitHub Release notes (docs/ANDROID.md §28.8). `npm run release -- <version>` starts the section; write
it before pushing: what people notice, what admins and the apps need to know, newest version first.

## 0.7.2 (2026-12-03)

- **Opening a sidebar form no longer stretches the page.** In the web app, opening the New room or New collection form
  (or New message's people search) lower down a long sidebar added empty space under the app. Picking a type
  (Public, Private, …) could then scroll the whole page down into that space and push the app off the top. The forms
  now stay inside the sidebar's scrolling list.

## 0.7.1 (2026-12-03)

- **Quick reactions are your own.** In the web app, the three one-tap reactions on a message's hover toolbar are now
  the emoji you used most recently: from the picker, from `:name:` in the composer, from a quick reaction or from
  tapping someone's reaction chip. Until you have used three, 👍 ❤️ 😂 fill the rest. The list is kept per browser,
  the same as the picker's "Recent" row, and messages already on screen catch up when you point at them. The Android
  app already worked this way in its message sheet.

## 0.7.0 (2026-12-03)

A calmer, easier-to-read message list in the web app (the message redesign).

- **Every line has a time.** A message that continues someone's group shows its time, small and dim, in the gutter
  where the avatar would be.
- **Names in colour.** Each author's name takes their colour from the same eight as the initials avatars.
- **Mentions are chips.** `@handles` sit in small rounded chips, and a mention of you is filled with the accent colour.
- **Big emoji.** A message that is only emoji, one or several, is shown large.
- **Quick reactions.** The hover toolbar starts with 👍 ❤️ 😂: one tap reacts, a second tap takes it back.
- **A lighter reply quote.** No grey pill any more: a small ↳ arrow, the face, the name and the start of the text.
- **Our own audio player.** Voice notes and other audio get a card with a round play button, the name and time, a
  seek bar (click, drag, or ←/→ for 5 seconds), a speed button (1×, 1.5×, 2×) and a download button, in place of the
  browser's controls.
- **Deleted messages take one slim line**, with no avatar: "MESSAGE DELETED · Yuki Tanaka, 2:11 PM".
- **No more italics.** Forwarded labels and deleted messages are small dim capitals, like day dividers and room events,
  which are now small uppercase labels without a border.
- **A room's beginning is a welcome:** a tilted gradient tile with the room's mark, "Welcome to #room" and a line under it.
- **Tidier spacing.** Rows are inset with rounded corners, there is more space between people and less inside one
  person's messages, the avatar sits level with the name, and reactions line up with the text.

For admins: the web client's critical-path size budget goes from 68 to 72 KB gzipped (docs/design/07-frontend-design.md).

## 0.6.2 (2026-12-02)

The web app stays smooth while messages pour in (docs/PERF.md §17).

- **Much less work per incoming message.** A few style rules on the app's root made the browser restyle the whole page
  on every change in it. Without them, 60 messages arriving in a burst cost a sixteenth of the styling work they did,
  and scrolling back through history and switching rooms restyle less too. Nothing looks different.
- **Fewer downloads on each load.** The tab's unread badge is drawn without fetching the app's icon a second time,
  and the collections list, read again once its live updates are on, now comes back without a body when unchanged.
- **A room opened during a reload shows the server's copy as soon as the room list is in**, instead of keeping the copy
  from your last visit (and removes it if you no longer have access).

For admins and app developers:

- `GET /api/chat/collections` now has an `ETag`: asked again with `If-None-Match`, an unchanged list is a `304`.

## 0.6.1 (2026-12-02)

A faster web app, measured on a slowed-down browser (docs/PERF.md §16).

- **Reloads show your rooms at once.** The room list is kept in the browser and shown while the server answers; the
  sidebar appears about a quarter sooner after a reload.
- **Switching rooms takes half the requests.** A room you open from the list is no longer fetched again, the unread
  counts come back with the read mark instead of a second request, and a tab no longer mistakes its own read mark for
  one from another device (which refetched the counts on every switch).
- **Less work while messages pour in.** A burst of messages in other rooms redraws the room list at most once a frame
  and the tab's icon at most twice a second, instead of once per message.
- **Smoother room switches.** The page is laid out fewer times while a room opens: the header, the message box's
  placeholder and the room list no longer measure themselves in the middle of it.
- **With Data Saver on**, 10 rooms are loaded ahead instead of 30.

For admins and app developers:

- `GET /api/chat/rooms` now has an `ETag`: asked again with `If-None-Match`, an unchanged list is a `304` with no body.
- `POST /api/chat/reads` takes `counts: true`; its answer then also has `counts`, what `GET /api/chat/unread` answers.
  Without it the answer is as before. The Android app and the console client are unchanged.
