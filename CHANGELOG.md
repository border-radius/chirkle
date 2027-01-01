# Changelog

What changed in each version, for the people who run and use Chirkle. The Release workflow publishes a version's
section as its GitHub Release notes (docs/ANDROID.md §28.8). `npm run release -- <version>` starts the section; write
it before pushing: what people notice, what admins and the apps need to know, newest version first.

## 0.20.5 (2027-01-02)

**Edits and reactions are faster, and pictures in the console client no longer come out blank.**

- **Editing a message, deleting one and reacting** now go through their checks in the server's Go code instead of a script.
  In a local test with 16 people at once the server handled about 20% more reactions and 15% more edits each second than
  0.20.4. What can be edited or deleted, and the messages when it can't, are unchanged.
- **Console client, in terminals that show pictures with Sixel:** a picture whose top was scrolled off the screen, or under
  a popup, showed blank or with the wrong part of it. It now shows the part that is there.

For the server's owner: nothing to do. The notes of 0.20.3 and 0.20.4 claimed more speed than those versions gave; they are
corrected below.

For the apps: no API changes. Details: PERF.md §24.

## 0.20.4 (2027-01-02)

**Reactions are faster again.**

- **Telling someone that you reacted to their message** (the row in their Mentions & replies, and its live update) is now
  done by the server's Go code instead of a script. In a local test, reacting to someone else's message took 4.2 ms instead
  of 4.7, and with 16 people reacting at once the server handled about 10% more each second (corrected in 0.20.5). This also covers
  reactions that come from Telegram or a linked server. Who is told, and of what, is unchanged.

For the server's owner: nothing to do.

For the apps: no API changes. Details: PERF.md §23.

## 0.20.3 (2027-01-02)

**Reactions are a little faster.**

- **Adding or taking back a reaction** is now handled by the server's Go code instead of a script. In a local test one
  reaction took about 4.7 ms instead of 5.3, and with 16 people reacting at once the server handled about 5% more
  each second (corrected in 0.20.5). What reactions do, their limits and who may react are unchanged.

For the server's owner: nothing to do.

For the apps: no API changes. Details: PERF.md §22.

## 0.20.2 (2026-12-30)

Work under the hood; nothing changes in how Chirkle behaves for people.

- **The Telegram bridge and linked servers are now separate from the core.** What each does when a message, a room or a
  person is saved is in a file of its own (`pb_hooks/telegram/hooks.js`, `pb_hooks/federation/hooks.js`), and the core no
  longer refers to either. This makes the message code safer to change, and is the first step to moving parts of it to Go.

For the server's owner: nothing to do. With a wrong invite code and a name reserved for Telegram people, signing up now
complains about the name first, as it already did for names reserved for a linked server.

For the apps: no API changes.

## 0.20.1 (2026-12-30)

**Faster under load, and a lighter Android app.**

- **The server keeps up better when many people are active at once.** It now handles fewer requests that run its scripts
  at the same time and lets the rest wait their turn, which is quicker for everyone: in load tests on one, two and four
  CPU cores it did 4 to 10% more each second, sent messages arrived sooner, and it needed a little less memory.
- **The Android app redraws only the messages that changed.** A message in any other room used to redraw every message on
  screen, and so did scrolling. That work is gone, which should help slow phones most.

For the server's owner: nothing to set. The number of these requests now follows the CPU cores (two a core, at least 4,
and still at most 80% of `--hooksPool`); `GET /api/chat/metrics` shows it as `admission.slots`. Pairing with another
server, looking up people there, signing in with a provider and downloading an export no longer count towards it, so a
slow server elsewhere can't hold up everyone here.

For the apps: no API changes. Details: PERF.md §21.

## 0.20.0 (2026-12-29)

**Pairing with other servers, in the app.** Admins can pair and unpair Chirkle servers on the Site settings page, under
Linked servers, without the PocketBase admin UI.

- **Pair with a server:** enter its address and a short label for its people, and choose whether direct messages go
  across. Its admin finds the request in the same place on their server, and accepts or declines it.
- **The list** shows every paired server and every request sent or received, with what is wrong if one can't be reached
  or declined. A request you sent can be withdrawn, and direct messages turned on or off for each server.
- **Unpair…** asks first: the copies of shared rooms are archived, and direct messages between the two servers become
  read-only. It also works while linking is turned off.

For the server's owner: the Application URL (*Settings → Application*), sharing rooms (`fed_shares`) and pausing a server
stay in the admin UI, where pairing works as before. A label another paired server already has is now refused before the
other server is asked.

For the apps: new routes for admins, `GET` and `POST /api/chat/peers`, `PATCH` and `DELETE /api/chat/peers/{id}`. Nothing
changes in the Android app or the console client. Design: DESIGN.md §50.4.

## 0.19.0 (2026-12-29)

**Admins.** A new role above moderator, with a page in the web app to change the site's settings.

- **An admin can do everything a moderator can,** and also sees the usage statistics and changes the site settings.
- **Site settings** is a new page in the web app: the site's name and logo, whether signing up needs an invite code and
  which, whether statistics are recorded, whether linking with other servers is on, and the oldest Android app allowed.
  A new name or logo shows in the admin's own sidebar at once, and for others when they next load the app.
- Admins open **Site settings** and **Usage statistics** from the ⋯ menu of their saved messages, or from Settings, under
  Administration.
- **Moderators no longer see the usage statistics.** `/stats` is for admins and superusers now. A moderator who should
  keep seeing them needs to be made an admin.

For the server's owner: tick **`admin`** on a person's record under *Collections → users* to make them an admin; it ticks
`moderator` too. Only a superuser can: an admin can't make other admins or moderators, and doesn't get into the admin UI.
Nobody is an admin after the update until you tick it. The admin UI's site record works as before.

For the apps: `users` has `admin` (migration `1760000065_admins.js`), and there are two new routes for admins, `GET` and
`PATCH /api/chat/site`. `GET /api/chat/stats` answers a moderator with 403. The Android app and the console client
don't change: they treat an admin as a moderator. Design: DESIGN.md §50.

## 0.18.0 (2026-12-27)

**Reporting messages.** Anyone can now report a message to the moderators, and every moderator hears of it in
Mentions & replies.

- **Report** is on every message that isn't yours: the flag in the message's toolbar on the web, **Report…** at the
  end of the message menu in the Android app, and `!` on the selected message in the console client. It asks why:
  **Spam**, **Abuse** or **Other**. Reporting the same message again only changes your reason.
- Messages in direct messages can be reported too. Moderators can't open someone else's DM, so they see a copy of
  what the message said when it was reported.
- **Moderators** get one entry per reported message in Mentions & replies, however many people report it: "Cleo and
  13 others reported a message by Bob in #general", with "14 people reported this message · Spam 12 · Abuse 1 ·
  Other 1" and the message under it. Each new report brings it back to the top as new, counted in the sidebar and
  told live. Opening it shows the message in its room, where it can be deleted or its author banned as before.
- **Dismiss** on the entry clears it for every moderator. If the message is reported again later, it comes back,
  counted from the new report. Deleting the message clears it too.

For admins: a new `reports` table (migration `1760000064_reports.js`), with no API rules, and two routes:
`POST /api/chat/reports { message, reason }` and, for moderators, `POST /api/chat/reports/dismiss { message }`.
`GET /api/chat/inbox` has a new kind of row, `report`, for moderators, with `report: { count, reasons, author, open,
dm }`. The daily prune deletes the reports of deleted messages and reports dismissed more than 180 days ago, and
deleting an account deletes the reports it made. Android apps before 0.18.0 show a moderator's report entries as
mentions; the console client before it leaves them out. Design: DESIGN.md §49.

## 0.17.4 (2026-12-26)

A web app fix: no more silent waits when a feature loads for the first time.

- **You can see when a feature is loading.** Parts of the web app load the first time you use them: the emoji
  picker, message search, the media grid and image viewer, the voice recorder, Forward, Jump to, collections,
  Discover, Room groups, the profile page and others. On a slow connection, clicking their button seemed to do
  nothing until they had loaded. Now, if you've been waiting for more than about 0.3 seconds, a thin moving line runs
  across the top of the window and the mouse pointer shows that something is in progress, until the feature opens.
  Features that already loaded in the background (when you pointed at their button) show nothing.

For admins and the apps: nothing changes on the server, in the API, in the Android app (it has no such loading) or in
the console client. The web app's critical path grows from 75.0 KB to 75.3 KB; its budget is raised to 76 KB.

## 0.17.3 (2026-12-26)

Fixes in the web app, found by a round of heavy testing of saved messages, voice messages and kept attachments.

- **Features that failed to load while offline work again once you're back online.** Parts of the web app load the
  first time you use them: the voice recorder, message search, the emoji picker, Forward, the image viewer and media
  grid, collections, Discover, Room groups and the profile page. If that first try happened without a connection, the
  browser remembered the failure, and the feature kept saying it couldn't open until you reloaded the page. Now the
  next try after the connection is back works. The recorder's "couldn't be opened" note also goes away once it opens.
- **Leaving a room while recording a voice message throws the recording away.** Pressing the browser's Back button
  (or using Jump to) while recording used to leave the recorder open over the next room, still recording, and
  pressing Send there posted the recording to the room you had left. The recorder now closes and lets go of the
  microphone, as Cancel does. The "From collection" picker and the save menu close too when you leave the room.
- **Audio players fit narrow screens.** On a phone, or on a tablet next to the sidebar, the player had so little room
  left for its name that "Voice message" showed as "V…" or not at all. When the player is narrow, the name and length
  now take the first line, and the seek bar, speed and download button the second.

For admins and the apps: nothing changes on the server, in the API, in the Android app or in the console client. The
web app's critical path grows from 74.3 KB to 74.9 KB (of its 75 KB budget).

## 0.17.2 (2026-12-25)

Small fixes found by a new set of 100 edge-case tests for the Android app's message, file and text helpers.

- **Sizes just under 1 MB read "1 MB", not "1024 KB"** (web and Android): a file from 1023.5 KB up is shown in MB
  in the attachment list and in the "larger than" note.
- **Forwards from the Telegram bridge with Windows line endings** (web and Android): the "↪ Forwarded from …" line no
  longer keeps a stray carriage return, so it shows as the forward's small header like the others.
- **Bold letters in people search** (web and Android): a search for a letter that grows when lower-cased, like
  Turkish "İ", now bolds the whole match instead of half of it.
- **Android: "@" suggestions** no longer point at the wrong place in the text when the cursor position is stale
  (past the end of the text).
- **Android: message grouping** treats a message with a date it can't read as part of the group above it, as the web
  does, instead of splitting or merging groups depending on which message's date is bad.

## 0.17.1 (2026-12-24)

**Attachments stay in the composer when you switch rooms.** Files and collection items added to a message but not
yet sent used to disappear when you opened another room and came back; only the text of the draft was kept. Now they
stay with that room's draft, like the text, on the web and in the Android app.

- They are kept in memory only: on the web they don't survive reloading the page (the text still does), and in the app
  they don't survive the app being closed.
- Sending the message, or removing them with their ×, empties the draft as before. Logging out forgets them.
- A video still being compressed in the Android app when you leave the room isn't kept: add it again.

## 0.17.0 (2026-12-24)

**Voice messages in the Android app.** The app can now record voice messages, as the web app has since 0.16.0.

- **Attach** (the paperclip) has a new item, **Record audio**, which opens a recorder at the bottom of the screen.
- **Start** records. The app asks for the microphone permission at this point, the first time. The same big button
  then **pauses** and **resumes**. The time counts up to a 10-minute limit, and the sound level moves as bars while you
  speak. Switching to another app pauses the recording.
- **Send** sends it at once as its own message. If you were replying to someone, it goes as that reply. What you had
  typed, and any files waiting to go, stay where they were. Sent without a connection, it goes when the app is back
  online, like any attachment.
- **Cancel**, ×, the back button or a tap outside the recorder throws the recording away.
- If the microphone permission is refused, the recorder says so and offers **Open settings** to allow it.
- Voice messages show in the audio player as "Voice message" with a small microphone, from the app or the web.

For admins: the app now asks for the microphone permission (`RECORD_AUDIO`), only when someone records. Devices
without a microphone can still install it; there Record audio isn't offered. The app records Ogg/Opus ("Voice
message.ogg") from Android 10, and AAC ("Voice message.m4a") on older versions, mono at 32 kbit/s. The server, the
API, the web app and the console client are unchanged.

## 0.16.0 (2026-12-24)

**Voice messages.** The paperclip in the message box has a new item, **Record audio**, which opens a recorder.

- **Start** records. The browser asks for the microphone at this point, not when the recorder opens. The same big
  button then **pauses** and **resumes**. The time counts up to a 10-minute limit, and the sound level scrolls by as
  bars while you speak.
- **Send** sends the recording at once as its own message. If you were replying to someone, it goes as that reply.
  Anything you had typed, and any files waiting in the message box, stay where they were.
- **Cancel**, ×, Escape or a click outside the recorder throws the recording away and lets go of the microphone.
- If the browser blocks the microphone, the recorder explains how to allow it. On a phone, the recorder slides up from
  the bottom of the screen.
- In the room a voice message plays in the usual audio player, called "Voice message" with a small microphone
  instead of a file name. Its length shows before anyone plays it.

The paperclip is a menu wherever the browser can record. Before, without collections, it opened the file chooser
straight away; that still happens in browsers that can't record.

For admins and the apps: nothing changes on the server or in the API. A voice message is an ordinary audio
attachment: "Voice message.weba" (WebM/Opus), "Voice message.ogg" (Ogg/Opus) or "Voice message.m4a" (Safari),
whichever the browser records first, at 32 kbit/s, so 10 minutes is about 2.4 MB. The web app writes
the length into a WebM file before uploading it. The recorder loads only when first opened (a lazy chunk of 4.9 KB);
the web app's critical-path budget goes from 74 KB to 75 KB for the menu item and the player's label.

**In the Android app** voice messages from the web play in the audio player like any audio file, under their file
name. Recording in the app will come later. The console client lists them as attachments, as before.

## 0.15.0 (2026-12-24)

**Saved messages.** Everyone now has a conversation with themselves for notes and for keeping messages: a DM whose
only member is you, listed with your direct messages as "Saved messages" with a bookmark icon.

- **Your name at the bottom of the sidebar** now opens your saved messages (creating them the first time) instead of
  your profile. Their **⋯** menu has **Profile settings**, which takes you to the profile page. They can't be closed,
  so they are always one click away. On a narrow screen the avatar in the top bar still goes straight to your profile.
- **Forward** always offers **Saved messages** first, even before you have opened them. Forwarding there keeps you
  where you were and says "Saved to your saved messages."
- Saved messages take your notes even if you have turned off direct messages, and nobody else can see them.

For admins and the apps: `POST /api/chat/dms` with your own user id no longer returns 400. It returns your saved
messages, a `kind: "dm"` room whose `members` is just you. The account export names it "Saved messages". The console
client shows such a room as "Saved messages".

**In the Android app** too: your avatar in the search bar opens your saved messages (it opened your profile), and
their ⋯ menu has **Profile settings**. They show a bookmark where a conversation shows a face, the forward sheet lists
them first (also before you have opened them), and forwarding there says "Saved to your saved messages."

## 0.14.3 (2026-12-24)

On a server with no Open Air rooms, people without an account no longer land on an empty chat. The web app sends
a guest on the home page or a room link to the login page once it knows there is nothing to read, and logging in takes
them back to the page they asked for. The login page then leaves out "Just looking? Read the Open Air rooms", which
would only lead back to it. Public collections and invite links still open for guests, and a server with Open Air
rooms works as before. The Android app and the console client are unchanged.

## 0.14.2 (2026-12-23)

Fixes for slow and unreliable connections, on the web and in the Android app.

In rooms: after a reconnect, messages you had missed could be skipped without a sign, when fetching them failed or
when a new one came while more than 50 were being fetched. They all show now, or the room offers "Jump to latest". A
message sent while reading old history, with the latest messages failing to load, no longer hides everything in
between on the web, and a failed "Jump to latest" says so. A message search that failed can be tried again.

Mentions & replies keeps its older rows when something new comes in, doesn't miss what changes while it loads, and no
longer counts as seen what comes while the tab or the app is in the background. A room group's open invite panel now
follows the group: moving a room in or out updates the rooms its link is said to join, so you can see what you share.

On the web: moderators keep their tools after changing their name, picture or handle; items you step to in a
collection's viewer show in its grid; the log-in form keeps your place while the page loads and no longer shows one
form's answer on another; Home's New message and New room cards go to a form that is already open; and several error
messages are said properly, or go once things work again.

In the app: losing the network while an open collection gets many new items no longer closes the app, and typing on in
a search no longer flashes an error.

Nothing to do for admins: the server and its API are unchanged.

## 0.14.1 (2026-12-23)

On the web app's Mentions & replies page, a row taken away just as the page opened (its message deleted, the
mention edited out, the reaction taken back) could stay listed, leading to a message that isn't there. The page now
starts listening for such changes before it loads the list. Also steadier tests: two component tests no longer fail
when the whole suite runs at once (one now allows for Open Air rooms other tests make on the shared test server, the
other waits longer for the server).

## 0.14.0 (2026-12-23)

The web app's collection page has one main button. On your own collection, Upload is the only button in the
header; Rename, Make public or Make private, and Delete are in a "···" menu next to it, with Delete set apart at the
bottom and asking "Delete … ? This can't be undone." inside the menu before it does anything. The tinted icon tile
before the collection's name is gone, so the name starts at the same edge as the items under it. On a phone the "···"
sits at the top right, by the back arrow, as in a room. Other people's collections still show Subscribe or
Unsubscribe. The Android app's collection screen is unchanged.

## 0.13.0 (2026-12-23)

The web app's login and sign-up pages are simpler. The top bar is gone from them, and there is no card or Log in /
Sign up tabs around the form: the logo sits over a heading with the site's name ("Log in to Chirkle", "Sign up for
Chirkle"), then the fields and the button. Under the button, "New here? Create an account" or "Already have an account?
Log in" switches between the two, keeping what you typed. When the server can send email, "Forgot password?" now sits
on the Password label's line instead of taking a row of its own. On a site with its own name and logo, the heading
and logo are the site's. The Android app's login screen is unchanged.

## 0.12.0 (2026-12-23)

The web app's home page, shown when no room is open, now gives you somewhere to start: under the greeting are three
cards, **New message**, **New room** and **Jump to** (with its Ctrl K shortcut). The first two open the same forms as
the sidebar's "+" buttons, so you no longer have to hover a heading to find them. The waving hand above them is
smaller. Guests, who can only read, don't get the cards, and on a phone the room list is still the home page.

## 0.11.2 (2026-12-23)

In the web app's sidebar, collections are compact rows like rooms instead of picture cards two to a row: a small
mosaic of the newest items, the name, and under it how many items there are (or whose it is). New items still show as
"+3" on the right, and the collection you have open gets a ring round its mosaic. The whole sidebar, Hidden & archived
included, now fits on a laptop screen. The Android app is unchanged.

## 0.11.1 (2026-12-21)

In the web app, selecting the text of a message no longer takes the time shown to its left (the time beside each
follow-up message in a group) along with it, so copying a few lines gives just their words.

## 0.11.0 (2026-12-19)

The Android app catches up with the web: pinned messages, room groups, Discover, and the new look of the room list and
of messages.

- **Pinned messages in the app:** a room's pinned messages show in a bar under its header. Tap it to go to the
  message, however far back, and tap again for the next one; with several, the arrow lists them all. Whoever may pin
  (either person in a DM, a room's creator or a moderator) gets **Pin** and **Unpin** when they long-press a message,
  and × on the bar. A pinned message has a small pin after it. Pins made on the web or another phone show at once.
- **Room groups in the app:** your groups show as sections above Rooms, with the same rooms as on the web, and folding
  one is remembered on every device. The new button with two bars in Rooms' heading opens **Room groups**: make,
  rename and delete groups, and move a room to another group from its menu. A group's person-plus button makes an
  invite link that joins all its private rooms, or adds people to all of them at once.
- **Group links open in the app:** a `/join/…` link opens in the app, shows the group's rooms and joins them all with
  one tap. Without an account you log in first and come back to it.
- **Discover in the app:** the compass in Collections' heading opens every public collection, two to a row, sorted
  Popular, New or Following, with a search by name or owner. Follow on a collection's corner puts it in your list at
  once.
- **The room list's new look, as on the web:** a room shows the faces of whoever mentioned you or replied to you, or a
  dot when there's only something new; direct messages keep their number, now plain and bold. Section headings have a
  line running to their buttons, and a followed collection's new items show as "+3" by its name instead of over its
  pictures.
- **Messages' new look, as on the web:** every line has a time (a continued message shows it, small, where the avatar
  would be); names are in their author's colour; mentions are rounded chips, a mention of you filled with the accent; a
  message of emoji alone is shown large; a reply's quote is a light line with a ↳ arrow instead of a grey pill; days and
  room events are small capitals; forwarded labels lose their italics; and a deleted message takes one slim line,
  "MESSAGE DELETED · Yuki Tanaka, 2:11 PM". A room now begins with a welcome: "Welcome to #room" under a tilted
  gradient tile.
- **A better audio player:** voice notes and other audio get a seek bar (tap or drag), a speed button (1×, 1.5×, 2×)
  and a download button, next to play and the time.
- **For admins and the apps:** no migration and no change to the API or the web app. The app uses the routes the web
  already does (`POST /api/chat/pins`, `/api/chat/groups`, `/api/chat/joins`, `GET /api/chat/discover`, and
  `mentions_from` of `GET /api/chat/unread`); against a server from before room groups it shows Rooms as before, and
  one from before `mentions_from` gets dots. The console client is unchanged.

## 0.10.5 (2026-12-15)

A web fix: selecting a message's text no longer picks up the reaction emoji.

- **Selecting a message selects only the message:** a double or triple click on a message, or dragging across it,
  also selected the three one-tap reactions (your most recent emoji) in its hidden toolbar, so they ended up in what
  you copied. The toolbar is no longer selectable. The Android app and the console client are unchanged.

## 0.10.4 (2026-12-14)

A security fix: moderators could get into private rooms they weren't in.

- **Private rooms stay private from moderators:** a moderator could change any private room through the records API,
  even one they weren't in and couldn't see. Knowing its id (from a forwarded message, say), they could add
  themselves as a member, or make it Open Air, and read everything in it. Now a moderator changes a private room only
  if they are one of its members, as the design always said (DESIGN.md §36.3). Public and Open Air rooms, and private
  rooms they are in, work as before.
- **For admins and the apps:** one migration (`1760000063_moderator_private_rooms.js`) tightens the rooms update rule;
  it runs by itself when the server starts. Upgrade soon if you have moderators. No change to the API the apps use; the
  Android app and the console client are unchanged.

## 0.10.3 (2026-12-12)

Speed: going back to a room you just left is about three times faster on the web, a burst of incoming messages costs
the web half the work, the console client no longer lags while typing in a long room, and the server does more on the
same CPU (docs/PERF.md §20).

- **Back to a recent room, at once:** the last three rooms you left were kept live, but going back made the browser
  restyle and lay out every message again. They now keep their layout while hidden, so going back to one takes about
  a third of the time it did (66 against 200 ms on a slow phone, measured). Browsers without `content-visibility`
  (Safari before 18) work as before.
- **Less work for incoming messages:** 60 messages arriving in a burst kept the page busy about half as long, and the
  tab's unread icon is drawn once per count instead of on every change.
- **A faster reload:** after a reload the room list no longer rebuilds every row once your session is renewed.
- **The console client types smoothly in long rooms:** every key redrew and re-wrapped every loaded message, about a
  tenth of a second per key with 2,000 messages scrolled back. Messages are now drawn once and kept until they change
  (ten times faster).
- **The server:** room pages no longer look up the room again for each reply with reactions they show. Under heavy
  load on one CPU this did about 8% more requests a second, with sends, reactions and live messages about a fifth
  faster.
- **For admins and the apps:** no migration and no change to the API. The Android app is unchanged.

## 0.10.2 (2026-12-12)

Fixes to Discover and Room groups on the web, found in a round of heavy testing (docs/QA.md, QA pass 46).

- **Discover finds owners by any name:** searching for the person who made a collection found nobody whose name has
  a letter beyond ASCII, such as Cyrillic or "É", even typed exactly as written. It now matches names in any script
  and any case, as the collection names already did.
- **Adding people to a group keeps your search:** in a group's **Add people**, anything changing live (a new message,
  a room renamed) used to empty the search, bring back the default list and hide whoever you had just picked, while
  the button still named them. The search, its results and your picks now stay, and those picked are listed first.
- **Room groups shows who can see each room:** private rooms have their lock and Open Air rooms their globe on the Room
  groups page, as in the sidebar, instead of "#" for every room.
- **Groups stay live after logging out and in quickly:** logging out while a change to your groups was still being
  saved could stop your groups from following your other tabs until a reload.
- **For admins and the apps:** no migration and no change to the API; the Android app and the console client are
  unchanged.

## 0.10.1 (2026-12-11)

The server uses much less memory, so instances on small machines stop swapping and slowing down.

- **Fewer warm script runtimes:** the server now keeps 15 JS hook runtimes ready instead of 100 (`--hooksPool=15`
  in the Docker image, `chirkle start`, the systemd service and the deploy docs). Pages, live messages, unread counts
  and the room list run in Go now, so the extra runtimes mostly held memory: under heavy load the server
  peaks about 180 MB lower, at nearly the same speed (docs/PERF.md §19). On a host with 1 GB of RAM running several
  instances this was enough to push it into swap, and every request, even an empty one, took seconds.
- **For admins:** nothing to do with the Docker image or `chirkle start`. If you start the server yourself with
  `--hooksPool=100`, you can drop it or set 15; a busy instance with RAM to spare can still pass more.
- **Room groups keep quick changes (web):** naming a new group right after making it could save it with no name,
  since the two saves could reach the server in either order; they are now sent one after the other. A reload of the
  groups that ran during a save no longer puts back the groups from before it.

## 0.10.0 (2026-12-07)

Discover public collections, sort your rooms into groups of your own and invite people to a whole group at once, on
the web. The app keeps working as before and doesn't show these yet.

- **Discover collections:** a compass in the sidebar's Collections heading opens a page of everyone's public
  collections: search by name or owner, Popular, New and Following tabs, cards with a mosaic of each one's newest
  pictures, and a Follow button on each that puts it in your sidebar at once.
- **Room groups:** a new button in the Rooms heading opens Room groups. Make groups, rename and delete them, and drag
  rooms between them (or move them with a menu, on a touch screen). Each group with rooms is a section of your
  sidebar above Rooms, folded and unfolded like the others. Groups are yours alone; nobody else sees them. With every
  room in a group, Rooms says "No rooms here right now. Create one".
- **Invite to a whole group:** a group's invite panel makes one link (lasting 1, 7 or 30 days) that joins every
  private room in it you may invite to, or adds the people you pick to all of those rooms at once. Someone taken out
  of a room can't get back into it by the link.
- **A new version:** the notice is now a pill at the top with **Reload** and ×; × puts it off until the next deploy
  (or a few hours).
- **Hidden & archived** is lighter: a small heading with a rule, no grey box, and each room marked with an eye or an
  archive box instead of "#" or the lock.
- **For admins:** migration 62 adds `room_groups` and `group_invites`, and rate limits for `PUT /api/chat/groups`
  (120 a minute) and `POST /api/chat/groups/…` and `/api/chat/joins/…` (20). New routes: `GET /api/chat/discover`,
  `GET`/`PUT /api/chat/groups`, `/api/chat/groups/{group}/invite` and `/members`, `/api/chat/joins/{token}`; group
  links are served at `/join/<token>`. Deleting an account deletes its groups and links.
- **The apps:** the Android app and the console client ignore the new routes and show every room in Rooms; a
  `/join/` link opens in the browser.

## 0.9.3 (2026-12-06)

The web app starts with less to download; nothing changes for admins or the apps.

- **Faster first load:** what every visit downloads before the app starts is about 3.6 KB smaller gzipped (69.9 KB,
  was 73.5 KB). Parts most visits don't use now load the first time they are needed:
  - the full emoji list, with the emoji picker (a message's one-tap reactions only need the emoji you used recently);
  - selecting messages (to forward or delete several), when you first point at or press **Select**. On a slow
    connection selecting can take a moment to start, and if it can't be loaded the room says "Couldn't start
    selecting. Check your connection.";
  - Settings' styles, with the Settings page (it shows once they are in, so never unstyled);
  - resizing images you attach, with the first image;
  - what connects the image viewer and the media grid to the room, with them (a thumbnail or **Media** pointed at
    starts loading it). If it can't be loaded, a thumbnail opens its file in a new tab, as when the viewer can't load.

## 0.9.2 (2026-12-06)

A hardening fix for `chirkle install-service`; nothing changes for people using Chirkle or for the apps.

- **For admins:** `sudo npx chirkle install-service` writes a systemd unit from its arguments. Before this version, a
  value containing a newline could add a line of its own to that unit, a directive that systemd would run as root, and
  `%` or `$` in a path or flag could be expanded by systemd (as `%h` or `$HOME`) instead of kept as written. Arguments
  with a newline or any other control character are now refused, and `%` and `$` are escaped wherever the unit uses a
  value (`WorkingDirectory`, `ExecStart`, `ReadWritePaths`). Installs made with ordinary arguments are unaffected.
  Reported by Socket's scan of the npm package.

## 0.9.1 (2026-12-06)

Two switches for tests and development only; nothing changes for people using Chirkle.

- **For admins and developers:** `FEDERATION_CRON=off` stops the background worker for linked instances (§33.8), and
  `TELEGRAM_CRON=off` the Telegram bridge's (§26.7), as `MEDIA_CRON`, `STATS_CRON` and `ACCOUNT_CRON` do for theirs.
  Their work then goes only when a superuser calls `POST /api/fed/tick` or `POST /api/telegram/tick`, which is what
  the tests do. Don't set them on a server that is linked to other instances or to Telegram. No change to the API or
  the apps.

## 0.9.0 (2026-12-06)

Mentioning a Telegram person in a room linked to their group now notifies them in Telegram.

- **Telegram people use their Telegram usernames as handles.** A Telegram sender's stand-in already took their
  username as its handle on their first message, if it was free. Now it also takes it when the username was set or
  changed in Telegram later (on their next message), and stand-ins made before handles existed, which got a handle
  from their name (such as `ann_lee_tg`), get their username now. A username that is a chat user's handle already,
  is reserved, or is longer than a handle can be (24 characters) leaves the stand-in's handle as it is.
- **"@" mentions of Telegram people notify them in Telegram.** When a message mentions a stand-in, the copy sent to the
  group names them by their Telegram username, even where their handle differs, so Telegram highlights the message for
  them. Someone with no username is mentioned by a link to their Telegram account, which notifies them too. Mentions of
  the chat's own people are sent as typed.
- **For admins:** migration `1760000061_telegram_handles.js` updates the existing stand-ins' handles; it can't be
  undone. No change to the API or the apps.

## 0.8.4 (2026-12-05)

The web app's optional parts open faster the first time.

- **Pickers and dialogs load while you point at their button.** The emoji picker, room search, the media grid and the
  image viewer, the room access and forward dialogs, and the sidebar's new room, new collection and new message forms
  are each downloaded only when first needed. They used to start downloading on the click, so the first opening could
  wait a moment on a slow connection. They now start as soon as the pointer rests on their button, or the button is
  focused with the keyboard or touched, so they are usually ready by the time you click. Each is fetched once, and
  a failed download (offline) is tried again the next time. Web only: the Android app is unchanged.

## 0.8.3 (2026-12-04)

A long audio file name no longer breaks the web audio player.

- **Long audio names end in "…".** The name on an audio player used to run past its card when it was too long to
  fit, under the speed and download buttons, and the time and the seek bar were pushed off the edge with it. The
  name is now cut short with "…" (hover it for the whole name), and the time, the seek bar and the buttons stay in
  the card, on a phone as on a computer. Web only: the Android app is unchanged.

## 0.8.2 (2026-12-04)

Collection cards in the web sidebar line up again.

- **Collection cards line up in the sidebar.** An empty collection has no "N items" line under its name, so its card
  is a line shorter than its neighbour's. It used to sit half a line low, out of step with the card beside it. Cards
  are now top-aligned in each row, so the pictures and names line up and an empty card just ends a line sooner. Web
  only: the Android app is unchanged.
- The README's collection screenshots are retaken with the fix.

## 0.8.1 (2026-12-04)

Text is larger by default in the web app.

- **Medium is the new default text size on the web.** The whole interface (text, spacing, avatars, icons) is 25%
  larger than before. If you never picked a text size, you'll see Medium from now on. Small (the old default) and
  Large are still in Profile → Text size, and the choice is still saved on each device. The Android app is
  unchanged: its default stays Small.
- On the web, everyone who had Small moves to Medium, including people who picked Small on purpose (it used to be
  saved as "no choice"). They can pick Small again to get it back.
- On a phone at Medium, a long room name in the composer's placeholder shows fewer letters before its "…". When you
  select messages, the count sits on its own line above Forward, Delete and Cancel.
- **Times in the gutter line up.** The time beside a message that continues a group now sits on the line it
  dates when the message starts with big emoji, a reply's quote or a "Forwarded" label (it floated above or below
  them before), at every text size and on phones.

## 0.8.0 (2026-12-03)

A new look for the web app's sidebar (the sidebar redesign).

- **A dark rail.** On a computer the sidebar is deep purple-black with white text in both themes, so it stands apart
  from the room. The room you're in stays filled with the accent purple, with a faint highlight on its top edge. The
  cards that open in it (New message, a new room or collection) are dark too.
- **Glass at both ends.** The bar with the logo and your profile button at the bottom are frosted glass in the
  sidebar's own colour, with no line under or over them: the list scrolls on under both, blurred. Your profile shows
  just your face and name (no chevron), and clicks around the button reach the rows under it.
- **Sections read like chapters.** A hairline runs from each section's title to its + and chevron, with more space
  above each section. Every row is now the same height and a touch rounder, and the search icon, labels and faces all
  start on one left edge.
- **Who wants you, not how many.** A room where someone mentioned you or replied to you shows their faces (up to
  three, newest first) instead of a number; a room with only new messages shows a dot. Mentions & replies shows a dot
  when there are no faces to show. Direct messages keep their unread count, now a plain bold number with no pill.
  Screen readers still hear the counts and names.
- **Collections as cards.** Collections show two to a row, each a 2×2 mosaic of its newest pictures (a video's
  poster frame once it's made; empty squares take the collection's colour), its name in bold and how many items it
  has. Someone else's collection says whose it is under its name, and its new items as "+3" beside the name. The one
  you're in gets an accent ring.

On a phone the home list keeps its own sizes and colours; the faces, dots, plain counts, section lines and collection
cards apply there too.

For admins and the apps: `GET /api/chat/unread` adds `mentions_from`: per room, who your unread mentions and replies
there are from (at most 3, newest first; none for an anonymous room). Older clients ignore it. The collection cards use
the `preview` that `GET /api/chat/collections` already sends. The Android app doesn't use `mentions_from` yet. The web client's critical-path size budget goes from 72 to 74 KB
gzipped (docs/design/07-frontend-design.md).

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
