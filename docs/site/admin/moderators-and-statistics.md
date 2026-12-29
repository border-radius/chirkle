---
title: Moderators, admins and statistics
description: Make people moderators or admins of your Chirkle server, ban and unban accounts, and see anonymous usage statistics on the /stats page.
section: Administration
order: 3
---

## Moderators

Moderators help keep the server tidy, from inside the app. To make someone a moderator, open *Collections → users* in
the admin UI, edit their record and tick **`moderator`**.

A moderator can:

- **delete anyone's messages,** one at a time or [several together](../guide/messages.md#select-forward-and-delete-several);
- **change any room's access:** who can see it, a private room's members, who can post;
- **archive and unarchive rooms;**
- **create and revoke a private room's [invite link](../guide/rooms.md#invite-links),** in rooms they're in;
- **ban and unban people.**

Moderators can't edit other people's messages, rename rooms or read anything they couldn't read otherwise: DMs and
private rooms they aren't in stay out of their reach, and anonymous rooms still hide their authors from them. In an
archived room, they unarchive it first.

## Admins

An admin can do everything a moderator can, and also:

- **see the [usage statistics](#usage-statistics);**
- **change the site settings:** the name and logo, [who can sign up](branding-and-signups.md#invite-only-signups) and the
  invite code, whether statistics are recorded, whether [linking with other servers](../linking.md) is on, and the
  oldest Android app allowed;
- **[pair with other servers](../linking.md#pair-two-servers),** and unpair.

To make someone an admin, tick **`admin`** on their record under *Collections → users*. That ticks `moderator` too. Only
superusers can do this: an admin can't make other admins or moderators, and can't open the admin UI. If they have the app
open, they reload it to see the new links.

Admins find **Site settings** and **Usage statistics** in the **⋯** menu of their saved messages (click your name at the
foot of the sidebar), and in Settings under **Administration**. The page is in the web app; the Android app and the console
client don't have it.

To take the role away, untick `admin`. They stay a moderator until you untick `moderator` as well.

## Bans

To ban someone, a moderator clicks their name on one of their messages and chooses **Ban…**. A banned account is signed
out everywhere at once and can't sign in again. **Unban**, in the same place, lifts it.

Superusers can also tick or untick **`banned`** on the person's record under *Collections → users*.

## Usage statistics

The `/stats` page shows how the server is used, as counts, never names:

- **Now:** people online, on the web and on Android, guests reading Open Air rooms, and the peak today and this week.
- **Usage:** active people over the last day, week and month, and time spent online.
- **Messages:** per day for 30 days, with the people who posted, the share of DMs, files and reactions.
- **Accounts:** total, new this week, moderators and banned.
- **Server** (superusers only): uptime, versions, connections, database size, memory, and the background workers'
  state. See [Data retention and server metrics](retention-and-metrics.md).

[Admins](#admins) open it from their saved messages' menu or Settings. Superusers sign in to the admin UI, then open
`/stats` on the same server. Anyone else, moderators
included, gets "Page not found".

Counts are of your server's own accounts: not people from [linked servers](../linking.md), and not
[Telegram](../telegram.md) users.

### Turn statistics off

Turn **Record statistics** off in the app's Site settings, or tick **`no_stats`** on the site record (*Collections →
site*). The server then stops recording them, so they take no
space over time.
