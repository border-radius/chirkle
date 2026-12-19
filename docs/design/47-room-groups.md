# §47. Room groups (2026-12-07)

Part of the design document: [index](../DESIGN.md).

Someone in many rooms had one long Rooms section. Room groups let each person sort their rooms into groups of their
own, each a section of the sidebar above Rooms. Improvement 33 of the redesign replica. Server:
`pb_hooks/lib/groups.js` (migration 62); web: `groups.ts` (the groups in the store), the sections in `views/rooms.ts`,
the page `views/groups.ts` (a lazy chunk, with Discover's stylesheet, §46) and the join page in `views/invite.ts`.
Tests: `tests/integration/groups.test.ts`, `tests/component/views/groups.test.ts`. The app has them since 0.11.0
(`GroupsSync`, `GroupsScreen`, `JoinScreen`; docs/ANDROID.md §103, `UiGroupsTest`). The console client doesn't yet: it shows
Rooms as before.

## 47.1 Your groups

- **Yours alone.** One `room_groups` row per person, `groups` = `[{ id, name, rooms, folded }]` in their order. Its
  owner reads it (the records API, and live, so another tab or device follows); only `PUT /api/chat/groups` writes it.
- **A room is in one group at a time**; a room in none of yours is in **Rooms**, the default, which can't be renamed
  or deleted. The server keeps a room only in the first group that names it. Room ids aren't checked against what you
  can see: one you can't shows nowhere.
- **Limits**: 50 groups, names up to 60 characters (tidied as other names; empty is "Untitled"), 2,000 rooms in all.
- **Deleting a group** sends its rooms back to Rooms, and takes its invite link with it.
- `GET /api/chat/groups` → `{ groups }` (none at first); `PUT /api/chat/groups { groups }` → them, as kept. The web
  shows a change at once and saves it; refused, it reads the groups back and says why.

## 47.2 The sidebar and the page

- **Sidebar**: each group of yours with rooms in it is a section like Rooms, above it, with the same heading (its
  name folds it; no "+"). Folding is saved with the groups. A group whose rooms are all hidden or archived doesn't
  show. Rooms always shows: with every room in a group of yours it says "No rooms here right now. Create one", where
  "Create one" opens the new-room form as the heading's "+" does.
- **The page** (`/groups`): a button with two bars in the Rooms heading opens it in place of the room (shown on hover
  like the "+", lit while open; on a phone always there). Discover's heading with "Room groups" and a **New group**
  pill (a new group opens with its name field ready). A card per group, yours first, Rooms last (dashed, marked
  Default). The pencil renames in place (Enter or leaving keeps it, Escape doesn't), the bin deletes. Rows have a
  grip to drag them to another card (the card under the pointer gets an accent ring) and a menu to choose the group,
  which is how touch screens move rooms (they don't do the browser's drag and drop).

## 47.3 Inviting to a whole group

Each group of yours with rooms has a person-plus button that opens a panel under its heading. It works on the group's
**private rooms you may invite to** (§44's rules for each: its creator or a moderator, not archived, not another
instance's), worked out each time from the group and your rights as they are then. Public rooms need no invite:
everyone here sees them. The panel says when that is fewer than the group's rooms ("You can invite to 2 of 3 rooms").

- **Invite link**: one link, `/join/<token>`, per group at a time (`group_invites`, no API rules), made with **Create a
  link** and an expiry of 7, 1 or 30 days, as a room's link (§44; another choice makes a new link). Whoever opens it
  sees the group's name, the rooms and who made it; signed in, **Join all N rooms** adds them to each and opens the
  first (a full room is skipped and said); a guest logs in or signs up first. Someone a room's managers took out of
  it while the link worked can't get back into that room by it (`barred`, as §44.2), but can into its others; added
  back by hand, they can again. `GET`, `POST { days }`, `DELETE /api/chat/groups/{group}/invite`;
  `GET` (guests too) and `POST /api/chat/joins/{token}`.
- **Add people**: a search (before typing, the people you share rooms with), tap to pick (tinted, ✓); someone in
  every room already is greyed ("In every room"). **Add Leo Fischer to 2 rooms** adds them to all of them in one call,
  `POST /api/chat/groups/{group}/members { users }` → `{ rooms, added, full }`, and a line says who went where.
  Banned and deleted accounts are refused. Each room is saved through its hooks, so its people hear of it live.
- Rate limits: `PUT /api/chat/groups` 120 a minute; `POST /api/chat/groups/…` and `POST /api/chat/joins/…` 20.
