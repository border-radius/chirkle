# §49. Reported messages (2026-12-28)

Part of the design document: [index](../DESIGN.md).

The user: "every user should have ability to report a message. all moderators should receive notification (in replies
& mentions) about it. "14 users reported this message" or something like this". Asked, they chose a reason for each
report (spam, abuse, other), and that a DM's message can be reported too, the moderators seeing a copy of it (they
can't open DMs, §36). Built straight into the product, no mock first. Web, server, the Android app (ANDROID.md §110)
and the console client (docs/CLI.md §4: `!`).

## 49.1 Reporting

Anyone signed in reports a message they can see that isn't theirs, sent and not deleted, nor a service message:

- **Web**: a flag, Report, in the message's toolbar, between Edit and Delete. It asks under the message, as Delete
  does: "Report this message to the moderators? Why:" Spam, Abuse, Other, Cancel (Escape cancels too). Picking one
  sends it and says "Reported. The moderators will take a look." (or why it couldn't).
- **App**: Report…, last in the message sheet; a dialog asks the same, with the three reasons and Cancel.
- **Console**: `!` on the selected message; `s`, `a` or `o` in the status line picks the reason.

`POST /api/chat/reports { message, reason }` → `{ message, reason }` (`pb_hooks/lib/reports.js`). Refused: a reason
that isn't one of the three, your own message, a service or deleted one (400); a message you can't see, or none (404).
Reporting it again changes your reason and tells no one again; nobody learns how many others reported it.

## 49.2 The `reports` table

One row per person and message (`idx_reports_one`): `message`, `room`, `reporter`, `reason`, `dismissed`, and a copy
of what the message said when reported (`text`, at most 400 characters, a forward's original's; `files`, how many),
kept for a DM's moderators and for an edit made after. No API rules: only the routes read and write it. The daily prune
(§42) deletes the reports of a deleted message, and those dismissed over 180 days ago; deleting an account (§43)
deletes the reports it made. Migration `1760000064_reports.js`, which also adds "report" to `inbox.kind`.

## 49.3 What the moderators see

Every moderator (ticked, not banned, §36) gets one `inbox` row of kind `report` for a reported message, however many
report it, its actor the latest to report it. Each new report (not a change of reason) replaces the rows: the old ones
go and new ones come, so it is new again, counted in the sidebar's Mentions & replies and told live on `chat/inbox`.
The reporter is not told of their own report (a moderator who reports gets no row). A report row:

- shows whatever the room, while you are a moderator (`inbox.js` `VISIBLE_SQL`, `server/unread.go`
  `inboxVisibleSQL`); a moderator no longer one sees none;
- is never "read in its room": only seeing the inbox sees it; it isn't counted in the room's mentions;
- in `GET /api/chat/inbox`, has `report`: `{ count, reasons: { spam, abuse, other }, author, open, dm }`, and its
  `message` is the newest report's copy. `author` is who wrote it (the room in an anonymous room, §35), `open` whether
  you can open its room, `dm` whether it is a DM.

The page says "Cleo and 13 others reported a message by Bob in #general" ("in a direct message" for a DM), under it
"14 people reported this message · Spam 12 · Abuse 1 · Other 1" in the danger colour, then the message. It opens the
message in its room when `open`; a DM's (or a private room's you aren't in) opens nothing: the copy is all there is.
From there a moderator deletes it or bans its author as before (§36).

**Dismiss**, on the row: `POST /api/chat/reports/dismiss { message }` → `{ message, dismissed }` (moderators only,
403 otherwise) marks the message's reports dismissed and deletes every moderator's row for it. Reported again later,
it counts afresh from that report. Deleting the message takes the rows too, as for any inbox row (§41.4).
