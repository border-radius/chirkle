# The console client (`cli/`)

`chirk` connects to a Chirkle server from a terminal: read rooms and take part, everything from the keyboard, and
make an account there too, with no browser. One static Go binary per platform on the Release page: no Node, no
package. Images, videos and other files are shown by name, previewed in the terminal, and open in a program on
this computer (§5).

It is the third client of the API (docs/API.md), after the web and the Android app: a server change must keep it
working too.

## 1. Shape

A Go module of its own, `cli/` (`github.com/border-radius/chirkle/cli`), in this repo, so its tests read `shared/`.
No PocketBase dependency: its own small REST and realtime client keeps the binary at about 10.5 MB, built with
`CGO_ENABLED=0`. The UI is Bubble Tea v2, Bubbles and Lip Gloss (`charm.land/*/v2`).

```
cli/
  main.go               subcommands: (default) the TUI, login, signup, logout, version
  internal/api/         REST client, sessions, SSE realtime, models          server_test.go: against a real server
  internal/contract/    copy of shared/contract.json's fields and limits     contract_test.go: compared with it
  internal/render/      messages → terminal lines; Clean (§5); links
  internal/media/       opening links and files here: stream, or download to a temp folder   media_test.go
  internal/preview/     previews in the terminal: half blocks, kitty, Sixel, iTerm2          preview_test.go
  internal/config/      saved accounts, drafts
  internal/text/        "@handle" rules                                      mentions_test.go: shared/vectors/mentions.json
  internal/emoji/       emoji by name (names.txt: the web's list)           emoji_test.go: the same as web/src/lib/emoji-names.ts
  internal/jump/        Jump to's ranking and order                       jump_test.go: shared/vectors/jump.json
  internal/ui/          the screens                                          app_test.go: signup → read → send → reply, edit, react, delete, keys only
```

## 2. The API it uses

Nothing the other clients don't use (docs/API.md):

| Need | Call |
|---|---|
| Site, signup policy | `GET /api/collections/site/records` (`title`, `invite_only`, `password_reset`) |
| Sign up | `POST /api/collections/users/records` `{ name, email, password, passwordConfirm, invite_code? }`, then log in |
| Log in, renew | `users/auth-with-password`, `users/auth-refresh` (a 401: the session is over) |
| Forgot password | `users/request-password-reset` (the address in lower case) |
| Rooms, unread | `GET /api/chat/rooms` (`fields.room`), `GET /api/chat/unread` |
| Messages | `GET /api/chat/rooms/{id}/messages?kind=latest\|older\|newer\|changed` (`fields.message`) |
| Send | `POST /api/collections/messages/records` with a client-made `id`, so a retry can't post twice |
| Read marks | `POST /api/chat/reads { room, at }`, only once the newest message is on screen |
| Edit | `PATCH /api/collections/messages/records/{id}` `{ text }` (the author only) |
| Delete | `POST /api/chat/delete { messages }` (yours; anyone's for a moderator, `moderator` read at login) |
| React | `POST /api/chat/reactions { message, emoji, on }` |
| Pin | `POST /api/chat/pins { message, pin }` (answers the room; rooms carry `pins`, newest first, DESIGN.md §45) |
| "@" | `GET /api/chat/mentionable?room=&q=` |
| Live | `GET /api/chat/live`, then `/api/realtime`: `chat/messages`, `rooms/*`, `room_reads/*`; `chat/keepalive` ignored |
| Invite links | `GET /api/chat/invites/{token}` (where it goes; 404 for any link that doesn't work), `POST` to it joins |
| New password | `users/confirm-password-reset { token, password, passwordConfirm }` (the emailed `/reset-password/<token>`) |
| DMs | `GET /api/chat/users?q=`, `POST /api/chat/remote-users { address }` (`user@host`), `POST /api/chat/dms { user }` |
| Search | `rooms/{id}/messages?kind=latest&q=` (a 429 says to wait) |
| Mentions & replies | `GET /api/chat/inbox?before=<cursor>`, `POST /api/chat/inbox/seen` |
| Hide, archive | `hidden_rooms` list / create / delete; `PATCH rooms/{id} { archived }` (its creator; a moderator for a public room) |
| Go to a message | `messages/{id}`, then `older` and `newer` pages from it: a window that doesn't reach the latest |
| Files | the send as multipart, `files` parts named by the file's name (the server keeps them in `file_names`) |
| Ban | `POST /api/chat/ban { user, banned }` (moderators) |
| Report a message | `POST /api/chat/reports { message, reason }` (DESIGN.md §49); a moderator's inbox lists the reports, `report` on the row |
| Export | `POST` / `GET /api/chat/export`, then `GET /api/chat/export/file` |
| Delete the account | `POST /api/chat/account/delete { password, messages: keep \| delete }` |

The User-Agent is `chirkle-cli/<version> (<os>/<arch>)`. `/stats` counts these connections as neither web nor
Android until the server learns the name (optional).

Realtime: on `PB_CONNECT` the client posts its subscriptions with its token. A dropped stream (or 5 minutes without
a keepalive) reconnects with jittered backoff, 1 s up to 30 s. After a reconnect it reads the rooms and the counts
again, and for each room loaded the messages after its last (`newer`) and the edits and deletes since the drop
(`changed`).

## 3. Accounts without a browser

- `chirk` with no saved account asks for the server, then shows Log in / Sign up / Forgot password (Ctrl+→ switches).
  Sign up asks for name, email, password twice and, while the site is invite-only, the invite code. The limits
  (name ≤ 32, password 8 characters to 71 bytes) are checked before sending; the server's refusals show under their
  fields. An account made whose login then fails says to log in (not to sign up again).
- Esc on the form reads as a guest: the Open Air rooms; L and S open the form later.
- Scriptable: `chirk signup --server S --name N --email E [--invite CODE] [--password-stdin]`, `chirk login …`.
- `chirk join <link>` joins a private room by its invite link (`https://host/invite/<token>`, or the token alone for the
  saved server), with the account saved for that server. `chirk reset-password [--password-stdin] <link>` sets a new
  password from the emailed link (asked twice); then `chirk login`.
- `chirk export [-o FILE]` asks for your data, waits while the server makes it and saves it (0600).
  `chirk delete-account --messages keep|delete [--password-stdin] [--yes]` asks you to type the server's name, then
  the password; the account, its drafts and the saved session go.
- U in the TUI lists the saved accounts (Enter switches; drafts are kept per account), and logs in or signs up on this
  server or another.
- Sessions: `$XDG_CONFIG_HOME/chirkle/accounts.json` (`CHIRKLE_CONFIG` overrides), mode 0600, written atomically.
  Several servers and accounts can be kept; the TUI uses the current one, or the one for `chirk <server>`. The token
  is renewed at start; a refused one removes the account and brings the form up.

## 4. Keys

Rooms on the left at 90 columns and more; below, one pane at a time. `?` lists the keys.

| Key | Where | Does |
|---|---|---|
| Ctrl+K | anywhere | Jump to a room or DM |
| Tab, Shift+Tab | anywhere | Rooms → messages → composer |
| Ctrl+/, i | | Write (as the web's Ctrl+/) |
| ↑↓ j k, g G | rooms | Move; Enter opens (into the composer when you can post) |
| n | | Next unread room |
| D | | Direct message: a name or @handle (as you type), or `user@server` then Enter |
| I | | Mentions & replies (and reactions to yours), new ones marked ●; Enter goes to the message, ↓ at the end loads more |
| / | messages | Search in the room (Enter searches; the newest 50 hits); Enter on one goes there |
| H, A | rooms (the highlighted) or messages (the open) | Hide / show for you; archive / restore for everyone (asks y/n) |
| ↑↓ j k | messages | Select a message; at the top, older messages load |
| PgUp PgDn, g G | messages | Scroll; first / latest |
| o | messages | The selected message's links and files: ↑↓ and Enter, or 1–9, opens one (§5); y or Alt+1–9 copies its link (OSC 52, works over SSH) |
| r | messages | Reply (a failed message: send it again) |
| e, d, + | messages | Edit yours; delete (asks y/n); react: a name or 1–8 of the quick ones, again takes it back |
| p, P | messages; anywhere | Pin / unpin the selected message (a room's creator or a moderator, either member of a DM); go to the pin shown under the room's title, then the next |
| Enter, Backspace | messages | On a reply, go to the original (loaded around it if further back); back to the reply. On any other message, open its file when it has just one, else as o |
| Esc | messages, downloading | Cancel the download of a file being opened |
| ↓, G | messages, gone further back | At the end, the next messages; the latest (also on sending) |
| ↑ | empty composer | Edit your last message (Esc cancels; saving it empty asks to delete) |
| @, : | composer | People who can see the room / emoji by name, at the end of the text; Tab or Enter picks. A whole `:fire:` becomes 🔥 |
| Enter / Alt+Enter, Ctrl+J | composer | Send / new line |
| Ctrl+O | | Files to send: a path (Tab completes), Enter adds, Enter on a listed one takes it off; a dropped file too |
| b, B | messages | Ban / unban the selected message's author (moderators; asks y/n) |
| ! | messages | Report the selected message to the moderators: s spam, a abuse, o other (DESIGN.md §49) |
| U | | Accounts: switch, log in or sign up here or on another server |
| N | | Notifications on / off |
| M | | Previews of images and videos on / off (§5) |
| Esc | | Back |
| q, Ctrl+C | | Quit |

## 5. Drawing messages

```
Ada · 14:02 (edited)
↳ Bob: the quoted text…
The text, wrapped, links underlined (OSC 8, clickable where the terminal can)
[image] cat.png 640×480
▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀   its preview: up to 36 × 8 cells (below)
  ◦ example.org · Link preview title
👍 3  🎉 1
```

A room with pinned messages has a line under its title: `📌 2/3 the text · P go, then next` (DESIGN.md §45), and a
pinned message says "· pinned" after its first line.

A file is drawn by its name, not its URL (the name is still an OSC 8 link, clickable where the terminal can); its
URL is the file's alone (DESIGN.md §37.3), a forward's from its source message (`file_sources`). Also: day
lines, the "New" line over the first unread message, "Message deleted", "↪ Forwarded from", "sending…" and
"⚠ not sent".

**Nothing from the server reaches the terminal raw.** `render.Clean` drops C0/C1 controls (ESC, CSI, OSC, BEL, CR,
backspace), DEL and the bidi controls, from texts, names, room names, previews and file names, before anything is
styled: otherwise anyone who can post could retitle the window, rewrite the screen or set the clipboard. This is the
console's `xss` spec, `render/sanitize_test.go`. (The server already strips ESC from message text; names and other
fields are cleaned here all the same.) It also drops private use in planes 15–16, which previews are drawn with:
someone's kitty placeholder would show the picture with that id, a marker would have a Sixel picture painted where
they put it.

### Previews of images and videos (`internal/preview`)

Under an image's or a video's line, its picture: the server's `480x240f` thumbnail of an image (jpg, jpeg, png, gif,
webp: the ones it makes thumbnails of; not avif), a video's poster frame (`/api/chat/posters/{message}/{file}`, a
forward's from its source). At most 36 × 8 cells, its shape from `file_dims` (else 4:3, a video 16:9) on cells twice
as tall as wide, so it is as tall before its picture has come, and in every mode. Only what is on screen is fetched
(the rows are sentinels until roomView draws them), four at a time; 48 pictures are kept, at most 480 × 480, the
least recently drawn going first. A failure (a new video's poster isn't made yet) is asked for again after 15 s,
then twice as long each time up to 10 minutes, with no rows kept for it meanwhile. M turns previews off and on.

How they are drawn, found at start (until the answers come, half blocks):

| Mode | Where | How |
|---|---|---|
| `kitty` | kitty, Ghostty (the kitty graphics query answers OK; not Konsole, which has no placeholders) | The picture is sent once (`a=t`, PNG), placed virtually (`U=1`) at its cells, and the cells are U+10EEEE with the row's and column's diacritics in the 8-bit colour that is its id (16–255): text, so the renderer scrolls and redraws it. In tmux, sent through passthrough (`allow-passthrough on`). Deleted when let go and at the end |
| `sixel` | foot, xterm, Windows Terminal, Konsole (Sixel in the device attributes, DA1, and a cell size from XTWINOPS 16t or 14t) | Painted over the cells after each frame (below) |
| `iterm2` | iTerm2 and WezTerm, by `TERM_PROGRAM` (or `LC_TERMINAL=iTerm2`, over SSH); not in tmux | Painted as Sixel is, as OSC 1337 inline PNGs filling the cells |
| `blocks` | anything else, and whenever unsure | `▀` in 24-bit colour, two pixels a cell: plain styled text |

`CHIRKLE_IMAGES=off|blocks|kitty|sixel|iterm2` sets it instead.

Sixel and iTerm2 pictures are not text, so Bubble Tea's renderer knows nothing of them; they are painted around it.
A preview's rows are reserved with a marker at each end (private-use characters naming the picture and the row), and
View finds them in the finished frame (`preview.Extract`, counting columns as the renderer does: by grapheme once the
terminal answers mode 2027, else by wcwidth): wherever the layout put them, beside the room list or not,
and a row counts only with both markers the picture's width apart, so a popup over it or a row scrolled off leaves
that part out. The markers and the cells between become U+2800, a blank that isn't a space: the renderer never
clears it with an erase to the end of the line, and rewrites it when anything else takes its place, which removes a
picture that moved. The program's output is `preview.Gfx`, the terminal's file with a Write around Bubble Tea's:
kitty's sequences go before a frame, and after one the Sixel and iTerm2 pictures, cursor kept (DECSC/DECRC) and
synchronised (mode 2026), when the placements changed (and once more after, as the frame written can be the one
before), the frame cleared the screen, or it wrote over a picture's cells: the renderer rewrites a changed row from
where it changed and may erase to its end, which takes away the part of a picture beside it, so Gfx follows the
cursor through each frame (`damage.go`) and paints again the pictures it wrote over; not otherwise, so typing
doesn't send them again. A picture cut by a popup is painted again in its rows still whole; the rest of it beside
the popup stays as it was until the popup closes. A Sixel picture's height
is cut to whole six-pixel bands, so none reaches into the row below. Its encodings are kept for the next frames.

### Opening links and files (`internal/media`)

Enter on a message with one file opens it; `o` (or Enter on a message with more) lists its links and files. A link
goes to the system's opener (`xdg-open`, `open`, `rundll32 url.dll,FileProtocolHandler`): the browser. A file goes to
a program by its kind, from the stored file's extension (the contract's image, video and audio lists), never the name
the sender gave it:

- **By URL, no download**, where the kind's command takes `{url}`. Video and audio default to
  `mpv --no-terminal --no-ytdl --force-window=immediate -- {url}` when `mpv` is on the PATH. Only `http(s)` URLs
  under the account's server's `/api/files/` are passed on.
- **Downloaded first** otherwise: to `$TMPDIR/chirk-<pid>-*/` (0700) as `file-<random>.<ext>` (a name chirk makes,
  the extension only if plain letters and digits), at most twice the attachment limit, with "Downloading … 40%" in
  the status line; Esc cancels. Then the kind's `{file}` command, which chirk waits on and removes the file after; or,
  with none, the system's opener, which hands off at once, so the file stays until chirk quits. On quitting chirk
  removes its folder, and on starting, folders left by runs that are no longer running.

Commands per kind (`image`, `video`, `audio`, `file`) are set in `open.json` beside the accounts file:

```json
{ "image": "imv {file}", "video": "mpv --no-terminal -- {url}", "file": "zathura {file}" }
```

A command is split on spaces and started without a shell; `{url}` and `{file}` are replaced inside its words. It
runs with stdin, stdout and stderr on the null device (and in its own process group on Unix), so nothing it prints
lands on chirk's screen. Where nothing started here could be seen (over SSH without a forwarded display, a Linux
console without X or Wayland) the link is copied instead (OSC 52), and so it is when the program can't be started.

## 6. Tests

- `internal/contract`: the copy equals `shared/contract.json`.
- `internal/render`: Clean, files by name (no URL drawn) and their kind by the stored name, wrapping within the
  width, links found in text; a link wrapped over lines a hyperlink on each, it and its style closed at each line's
  end (else it ran into what is drawn beside it: the room list, underlined and clickable).
- `internal/media`: mpv's arguments and only the server's URLs streamed, `open.json` commands, when there is a
  display, a download's folder (0700), name and progress, its file kept for the system's opener and removed after a
  `{file}` command, Close and the sweep of a dead run's folder.
- `internal/preview`: the cells a picture's shape takes; thumbnail and poster URLs (a forward's from its source, none
  for avif or a PDF); the mode from each terminal's answers and names (kitty, foot, iTerm2 over SSH, tmux,
  Konsole, `CHIRKLE_IMAGES`); a decompression bomb refused before decoding; the loader's one fetch per picture, a
  failure's retry and backoff, and the least recently drawn let go with its kitty id; half blocks' colours and
  widths; kitty's chunks (they make the picture again) and placeholder cells through Bubble Tea's cell buffer, in
  both width methods; markers found beside an emoji and a popup, in runs; Gfx's kitty queue before a frame,
  pictures after it (again once, not on an unchanged frame, again after a clear, again when a frame writes over it
  and not when beside it); the cells a frame writes (cursor moves, erases, repeats, saved cursor, insert mode); the
  columns by either width method (❤️ is two cells by graphemes, one by wcwidth); Sixel parts decoded again, whole
  bands only. The picker by ↑↓, Enter and 1–9, a video to mpv by URL, a link to the browser, the link
  copied without a display; a replaced download's progress ticks ending.
- `internal/text`, `internal/emoji`: the shared mention vectors; the web's emoji list, and finding by name as it does.
- Against a real server, with `CHIRKLE_TEST_SERVER` (and `CHIRKLE_TEST_ADMIN=email:password` to turn PocketBase's
  rate limits off, as `tests/support/pocketbase.ts` does); skipped without it:
  - `internal/api`: signup (and its refusals), login, refresh, a bad token's 401, a room, a send and the same id
    refused, the live event, unread, a read mark, paging order, a guest seeing only Open Air rooms.
  - `internal/ui`: the whole program driven by keys only: sign up on the form, the account saved, Jump to, read,
    send, a live message, the link picker, help; then "@" and ":" completion, a mention, a reply, ↑ to edit, a
    reaction by name, a delete after its question, and a draft still there after a restart; then search and going to
    a message further back, a reply in Mentions & replies, a DM by name, hide and show, archive; then a file from
    disk (Tab-completed, and dropped), a DM's notification while unfocused (none for a plain message), a ban, and
    switching accounts.
  - `internal/api` also: files from disk and their limits, banning (a moderator only; the session ends), an export
    made and downloaded, deleting the account (a wrong password refused), pins (only whoever may pin; an edit shows in the pin, a delete unpins).
  - `internal/ui` also: pins by keys (P to a pin far back, p to pin and unpin, the line's count, a refusal for someone
    who may not pin); Enter on a message with a file downloads it, opens it from the temporary folder under a name
    chirk made, and the folder goes on Close; a picture sent to a room previewed from the server's thumbnail in
    each mode (red over blue in half blocks under its line, kitty's send, place and cells in that order and not
    sent again, Sixel and iTerm2 painted with no marker reaching the terminal), and M turning previews off.
  - `internal/ui` also (`e2e_test.go`): the whole program in a terminal emulator (charmbracelet/x/vt), for each
    mode, through Bubble Tea's own renderer and Gfx, with a model of a terminal's pictures (a cell written over
    loses its part of one; scrolling moves them) and kitty's commands followed. After each step (scrolling by line
    and page, help, the picker, Jump to, resizes, M, a live picture, typing, a font change for Sixel, and a room
    with more pictures than are kept) the screen is checked: its text is the frame's cell for cell, each preview is
    in its file's colour where it is reserved, and no picture is left anywhere else. `CHIRKLE_E2E_DUMP=file`
    appends what was written there and stops at the first failure.
  - `internal/ui` also (`screenshots_test.go`, with `CHIRKLE_SCREENSHOTS=<folder>`; `npm run screenshots:cli`): the
    README's screenshots, `docs/cli-{light,dark}.svg`: its own throwaway server with the people and room of
    `scripts/screenshots.ts`, the program in the emulator, and its frame drawn as SVG (text by cell, lines and
    blocks as paths, the preview as the picture).
- `chirk update` against a fake Release: --check, a dev build refused, the binary replaced, a bad checksum refused.

CI's `cli` job builds the server, starts it on an empty data directory, runs all of them, checks gofmt and
cross-builds. By hand:

```sh
bin/chirkle-server superuser upsert admin@example.com adminpassword1 --dir=/tmp/cli-test --migrationsDir=pb_migrations
bin/chirkle-server serve --http=127.0.0.1:8099 --dir=/tmp/cli-test --migrationsDir=pb_migrations --hooksDir=pb_hooks --publicDir=pb_public &
cd cli && CHIRKLE_TEST_SERVER=http://127.0.0.1:8099 CHIRKLE_TEST_ADMIN=admin@example.com:adminpassword1 go test ./...
go run . 127.0.0.1:8099
```

## 7. Release

`release.yml`'s `cli` job, on the same `v<version>` Release as the APK and the npm package: linux, darwin, windows
and freebsd, amd64 and arm64, `-trimpath -ldflags "-s -w -X main.version=<version>"`, as
`chirk_<version>_<os>_<arch>.tar.gz` (`.zip` on Windows) with `chirk_<version>_checksums.txt` and build provenance
(`gh attestation verify <file> --repo border-radius/chirkle`). The version comes from the tag: `npm run release`
has nothing more to set.

`chirk update [--check] [--force]` reads the latest Release (GitHub's API; `CHIRK_RELEASE_URL` overrides it), takes
the archive for its OS and architecture, checks its SHA-256 against the Release's checksums file, and renames the new
binary over the running one (on Windows the old one is moved aside to `chirk.exe.old`). A dev build is replaced only
with `--force`.

## 8. Milestones

1. **Done (2026-11-28):** the client, sessions, sign up / log in / forgot password in the TUI and as commands, guest
   reading, the room list with unread counts and mentions, reading with paging, live messages and reconnect with
   gap-fill, sending with retry, read marks, Jump to (by substring), links and files as links, the release and CI
   jobs.
2. **Done (2026-11-28):** reply, edit, delete and react on the selected message (r, e, d, +), going to a reply's original
   and back; `@` and `:` completion (`mentionable`, the web's emoji names), `:name:` turned into its emoji; ↑ in an
   empty composer edits your last message; drafts kept across runs (`drafts.json` beside the accounts, 0600); "(edited)"
   also on a message under another's header. Left for later: the lists follow the end of the text only, and a quote of a
   message further back than the window says so instead of going there (milestone 3's room controller).
3. **Done (2026-11-28):** `chirk join <link>`, `chirk reset-password <link>`; DMs by name, handle or `user@host` (D);
   search in a room (`/`, not `q`, which quits; its 429 says to wait); Mentions & replies (I); hide and archive (H, A),
   with a Hidden section in the list; going to any message (a search hit, an inbox row, a quote further back) loads a
   window around it, which ↓ extends and G (or sending) leaves for the latest; Jump to ranked and ordered as the web
   (`internal/jump`, `shared/vectors/jump.json`; "opened" kept for the run only). Left for later: replaying
   `window.json`, `room.json` and `unread.json` (the window has no 300-message cap and no "New" line after going to a
   message; the counts are the server's plus live increments), the live `hidden_rooms` topic (read again on reconnect),
   and a successful reset in the tests (it needs the email's token; the refusal is checked by hand).
4. **Done (2026-11-28):** files from disk (Ctrl+O: a path, Tab completes it; or a file dropped on the terminal, its
   pasted path), checked against the contract's limits before sending; notifications of DMs, mentions and replies to
   you not on screen (terminal focus reports; OSC 777 on VTE, foot and rxvt, OSC 9 on iTerm2, WezTerm, Ghostty, kitty
   and Warp, else the bell; passed through tmux; `CHIRKLE_NOTIFY=off|bell|osc9|osc777`, N toggles), and read marks wait
   for the focus too; moderators ban and unban a message's author (b, B; deleting anyone's and archiving public rooms
   came before); `chirk export`, `chirk delete-account`; switching accounts and servers in the TUI (U); `chirk update`.
   Left for later: what a load started just before switching accounts answers is not told apart from the new
   account's (the realtime is, by generation); `update` doesn't check the build provenance (it needs `gh`), only the
   checksums from the same Release.
5. **Done (2026-11-29):** files drawn by name and opened here (§5): video and audio streamed to mpv by URL, the rest
   downloaded to a temporary folder and opened with the kind's command or the system's opener, removed afterwards;
   commands per kind in `open.json`; the link copied where there is no display. Left for later: Windows can't
   remove a file a viewer still holds (the next start's sweep does).
6. **Done (2026-11-29):** previews of images and video posters under their file (§5), as half blocks, kitty
   placeholders, Sixel or iTerm2 inline images, found from the terminal's answers; M off and on. Checked by tests
   (the sequences, the renderer's cells, Sixel decoded again) and in a pty; not yet by eye in each terminal, which
   is what's left: foot, iTerm2, kitty, Ghostty, WezTerm, Windows Terminal, and each inside tmux. Left for later:
   a picture cut by a popup shows only its whole rows (the rest as it was beside the popup); a failed picture is
   tried again after its backoff even off screen;
   animated GIFs (the first frame only); Sixel pictures are sent again whenever the layout moves (scrolling).

Left out on purpose: collections, the media grid, avatars (names only), `/stats`.
