# Changelog

What changed in each version, for the people who run and use Chirkle. The Release workflow publishes a version's
section as its GitHub Release notes (docs/ANDROID.md §28.8). `npm run release -- <version>` starts the section; write
it before pushing: what people notice, what admins and the apps need to know, newest version first.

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
