# §50. Admins and site settings (2026-12-29)

Part of the design document: [index](../DESIGN.md).

The user: "like a moderator there should be a admin role. admin user can everything moderator can, also read stats page
(moderators shouldn't), change site settings. make additional page where admin can change site settings (like a profile
settings). it also should be in saved messages menu as a link (add stats link there too)". Built straight into the
product. Web and server; the Android app and the console client have no screen for it (both work as a moderator's).

## 50.1 The role

`users.admin` (bool, migration `1760000065_admins.js`): ticked by a superuser in the admin UI (*Collections → users*).
The users create and update rules refuse it from anyone else, admins included: an admin can't make another.

An admin **is a moderator too**: saving a user with `admin` ticks `moderator` (`lib/users.js beforeUserSave`), so every
rule, query and client that goes by `moderator` (§36) holds for them, apps from before this version included. It can't
be unticked while `admin` is; unticking `admin` leaves a moderator, whose `moderator` is unticked next if wanted. As a
moderator, an admin can't be banned by one. Deleting the account (§43) takes both away.

`isAdmin` (`lib/moderation.js`): a users record with `admin` that isn't banned. A superuser is not one: they are no user,
and have the admin UI (and `/stats`, §40).

The clients read `admin` from the signed-in user's own record, as `moderator`: an open app knows at its next session
renewal (a reload). The server goes by the record at once.

## 50.2 `GET` and `PATCH /api/chat/site`

For admins (401 for guests, 403 for anyone else); `pb_hooks/lib/site.js`. Both answer the settings, `{ title, logo,
invite_only, invite_code, no_stats, federation, min_android_version }` (§24.1, §33.2, §40.2), `logo` as the file's path
or "", with `Cache-Control: no-store`. PATCH takes any of them and leaves the rest: `logo` as an upload (multipart, sent
alone) or `null` to remove it. Errors are by field, and nothing is saved then. `federation` is turned on only with an
Application URL that can be linked with, as in the admin UI.

A route, not the record's update rule: PocketBase shows and takes hidden fields (`invite_code`, `no_stats`, `federation`)
only from superusers. The `site` collection's rules are unchanged.

## 50.3 The page (`/site`)

`web/src/views/site.ts`, a lazy chunk with Settings' stylesheet and layout, a card each:

- **Name and logo**: the logo is saved as it is picked, or removed; the name has Save.
- **Signing up**: "Only with an invite code", then the code. A line says what the choice means: open to anyone, the code
  needed, or, without a code, closed.
- **Usage statistics**: "Record statistics" (`no_stats` the other way round) and a link to `/stats`.
- **Linked servers**: "Allow linking" (`federation`), then the servers this one is paired with (§50.4).
- **Android app**: the oldest version code allowed.

A switch saves at once and goes back if refused, with the reason under it. After a save the site is loaded again
(`startSite`), so the sidebar and the tab's title follow; other people see it when they next load the app. Anyone who
isn't an admin is told so.

An admin gets there from their saved messages' **⋯** menu (§16.8): Profile settings, **Site settings**, **Usage
statistics**; and from Settings, an Administration card with both links. On a phone, where the app bar's avatar goes to
Settings, that card is the short way.

`/stats` (§40) is for admins and superusers now; a moderator gets "Page not found", and Settings' Moderation card is gone.

## 50.4 Pairing with other servers

The user, the same day: "let's add a section to pair/unpair instances to the site settings page". What a superuser does
on `fed_peers` (§33.3, §33.7), an admin does in the Linked servers card (`web/src/views/site-peers.ts`):

- **Pair with a server**: its address (https unless typed otherwise, a path dropped), a label and whether DMs go across.
  Shown while linking is on.
- **A row per server**: its site name, host, label and state (paired, paused, waiting for its admin, not reachable yet,
  declined, or what went wrong last), a switch for DMs, and what can be done. A request from another server has a label
  field with Accept, and Decline; one sent has Withdraw (Remove once declined or expired); a paired one has Unpair…,
  which asks first. Rows stay while linking is off, so a server can still be removed.
- The list is asked for again every 10 s while the tab is visible, since the other side answers when its admin does. It
  isn't drawn again under a label being typed or a question.

Routes, admins only: `GET /api/chat/peers` → `{ peers }`, `POST /api/chat/peers { origin, label, dms? }`, `PATCH
/api/chat/peers/{id} { label?, dms?, status? }` (`status: "active"` accepts) and `DELETE /api/chat/peers/{id}` (204).
`pb_hooks/federation/admin.js` calls the functions the admin UI's hooks call (`peers.js`), so the rules are one. The
answers leave out the secret and the invite code. A label already in use is refused before the other server is asked,
in the admin UI too.

Sharing rooms (`fed_shares`), pausing a peer and the Application URL stay in the admin UI.

## 50.5 Tests

`tests/integration/admins.test.ts` (who sets the flag, a moderator too, the route), `stats.test.ts` (not moderators),
`schema.test.ts` (the page's limits); `tests/component/views/site.test.ts`, `profile.test.ts`, `room/people.test.ts` (the
links); `tests/e2e/admins.spec.ts`. Pairing: `tests/integration/federation.test.ts`,
`tests/component/views/site-peers.test.ts`, `tests/e2e/linked.spec.ts` (two servers, by the page alone).
