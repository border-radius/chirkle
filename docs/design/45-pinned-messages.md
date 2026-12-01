# §45. Pinned messages (2026-11-28)

Part of the design document: [index](../DESIGN.md).

Any room or DM can keep messages pinned under its header: the rules, the welcome, the decision someone will look for
later. Server: `pb_hooks/lib/pins.js` (migration 60); web: the pin bar (`views/room/pins.ts`) and Pin / Unpin in each
message's toolbar (`views/room/messages.ts`). Console client: `p` and `P` and a pin line under the room title
(`cli/internal/ui/pins.go`, docs/CLI.md §4). Tests: `tests/integration/pins.test.ts`, `tests/e2e/pins.spec.ts`, the
console client's `TestPins`, `TestPinKeys` and `TestPinLine`. The app
reads the field (it is in the room fields of `shared/contract.json`) but doesn't show pins yet (`android/PARITY.md`).

## 45.1 Where they live

- **On the room**: `rooms.pins`, a JSON list, newest first, each `{ message, by, at, text }`: the message's id, who
  pinned it, when (ISO), and the start of its text (200 characters, on one line; "" for a message with only
  attachments; never cut inside an emoji). Pins then reach clients with the room itself: the room list, `GET` of a room, realtime room updates
  and the room cache. No new subscription, and access is the room's own (§23).
- **The text is kept with the pin** so the bar shows it without loading the message, which may be thousands of messages
  back. The messages hooks keep it up to date: an edit refreshes it, a delete (one, several, a moderator's, for good)
  unpins (`pins.js` `messageChanged`, `messageDeleted`).
- **At most 20** per room: the room list carries them for every room, so they stay small. The 21st is refused with a
  reason; unpin one first.
- **Only `POST /api/chat/pins`** writes them: the rooms create and update rules refuse `pins`, backed up by the rooms
  request hooks (`lib/rooms.js`), as the DM fields are.

## 45.2 Who pins

- **A DM: either member.** It is their conversation.
- **Any other room: its creator or a moderator** (§36), as for its access and archiving. Letting everyone who can post
  pin in a public room would let anyone take over its top line.
- **Never in an archived room** (read-only, §5.6): its pins stay, frozen. Not service messages (§5.3), not deleted ones.
- Someone else's DM, or a room you can't see, answers 404, as if the message didn't exist (moderators too).

## 45.3 `POST /api/chat/pins { message, pin }`

Answers the room, as `GET /api/collections/rooms/records/:id` would (the same `?expand` and `?fields`), with
`pin: true` the message pinned first, `false` unpinned. Idempotent: pinning twice, or unpinning what isn't pinned,
changes nothing, so a retry or a double click can't flip it back. The read and the write are one transaction. 400 for
a bad body, a deleted or service message, an archived room or a full list; 403 for someone who may not pin there.

## 45.4 The web

- **The pin bar**, a segment of the room header pill after the name (a second row of it on a phone; §7, floating
  header), while the room has pins: the pin icon, the message's text on one line, and "Pinned message" (or "Pinned
  message 2 of 3") for screen readers. Clicking it goes to that message, however far back (as a
  quote does, §19), and moves on to the next older pin, so clicking again walks through them all. With more than one,
  a chevron lists them all, in a frosted card under the pill (`aria-controls`); whoever may pin gets × (Unpin). Being
  in the header, it pads the list with it (`--head-h`). The pin you just made is the one it shows; pins others make or remove leave it on the one it
  was showing. It is a lazy chunk with its own stylesheet (the `pins` feature, `web/styles/pins.css`), loaded the first
  time a room has pins: a room without them pays only for Pin in the toolbar (§7.7).
- **Pin / Unpin** in each message's toolbar, between Forward and Select, for whoever may pin; pressed (accent) while
  the message is pinned. A pinned message shows a small pin after its text. A pin or unpin that works shows no notice
  (the bar and the pressed Pin already say it); the room's notice says only why one failed,
  for 4 seconds (`NOTICE_MS`).
- No message in the room says who pinned what, and nobody is notified: a pin is a change to the room, like its access.

## 45.5 Not yet

- **Telegram** has pins of its own (`pinChatMessage`, pin service messages): bridging them both ways is the natural next
  step (§26).
- **Linked instances** (§33): pins are each instance's own; a shared room's aren't sent to its mirrors.
- **The app** shows no pins yet.
