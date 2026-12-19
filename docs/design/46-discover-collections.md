# §46. Discover collections (2026-12-07)

Part of the design document: [index](../DESIGN.md).

Public collections (§31) could be followed only by someone who already had a link to one. Discover is a page of all of
them: a compass button in the sidebar's Collections heading opens it in place of the room (`/discover`). Improvement 32
of the redesign replica. Server: `discover` in `pb_hooks/lib/collections.js`; web: `views/discover.ts` (a lazy chunk)
with `styles/discover.css`, and the compass in `views/rooms.ts`. Tests: `tests/integration/collections.test.ts`
"Discover", `tests/component/views/groups.test.ts` "Discover". The app has it since 0.11.0 (`DiscoverScreen`, the compass in
Collections' heading; docs/ANDROID.md §105, `UiDiscoverTest`); the console client doesn't yet.

## 46.1 What it lists

`GET /api/chat/discover?sort=popular|new|following&q=&page=1` → `{ items, more }`, signed in. Every public collection
**with at least one item** (an empty one has nothing to discover), yours too (`mine: true`, no Follow), each with its
name, owner (name and avatar), item count, how many follow it, whether you do, and its four newest items (`preview`,
as the room list's tiles).

- **Popular**: most followed first, then most items. **New**: the most recently added to first (a collection made
  long ago that just got a picture is new again). **Following**: those you follow.
- **Search** (`q`): the name (folded as names are, `name_key`) or the owner's name, anywhere in it. `%` and `_` are
  letters, not wildcards.
- **Pages of 48**, `more` saying there is another. The page asks for the next with "Show more".
- **Follow** is the existing `POST /api/chat/subs` (§31): followed, the collection shows in your sidebar at once (the
  collections service is refreshed).

## 46.2 The page

A frosted heading that stays on top as the grid scrolls: a gradient tile with the compass, "Discover", and a search
field (a pill, 20rem). Under it a line saying what this is, the Popular / New / Following tabs (Following counts those
you follow), and a grid of cards like the sidebar's: a 2×2 mosaic of the newest pictures (empty squares in the
collection's tint), the name, the owner's face and name (or "You") and "48 items". Follow is a frosted pill on the
mosaic's corner, so it never crowds the name; Following is filled, with a ✓.

The compass shows on hover like the heading's "+", stays lit while the page is open, and pressed again goes back to
where you were. On a phone it is always there; the page takes the screen with a back arrow to the room list, the
search under the title and two cards to a row.
