package main

// Unread counts (DESIGN.md §18, §41): GET /api/chat/unread and GET /api/chat/unread/{room}. POST /api/chat/reads stays
// in pb_hooks/lib/reads.js. (pb_hooks/lib/reads.js and lib/inbox.js counts() until 2026-11-11.)

import (
	"net/http"
	"strconv"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/types"
)

// unreadCap: counts stop here (the badge shows "99+" past 99, so more is never needed).
const unreadCap = 100

// unreadSQL: unread messages per room the caller can see (§23.1): other people's, not deleted, newer than the caller's
// read position (or their signup, for a room they never opened). Hidden and archived rooms are counted too; the client
// doesn't show those (§18.4).
//
// The rooms with their read positions first (p), then one count per room (c), each a range scan from that position on
// idx_messages_unread, stopped at unreadCap. That index is partial (not deleted) and holds the author, so the count
// reads only the index, never a message (REFACTOR item 26). Both are MATERIALIZED: with a subquery instead, SQLite
// evaluated each room's count twice, once for `n > 0` and once for the value. Measured on 1,000 rooms with ≥ 100
// unread each (tests/perf/scale.ts): 283 ms before, 52 ms (DESIGN.md §25).
var unreadSQL = `
WITH p AS MATERIALIZED (
  SELECT r.id AS room,
    MAX(COALESCE((SELECT rr.last_read_at FROM room_reads rr WHERE rr.user = {:me} AND rr.room = r.id), ''), {:since}) AS pos
  FROM rooms r
  WHERE ` + seesSQL + `
), c AS MATERIALIZED (
  SELECT p.room AS room, (
    SELECT COUNT(*) FROM (
      SELECT 1 FROM messages m
      WHERE m.room = p.room AND m.created > p.pos AND m.author != {:me} AND m.deleted = FALSE
      LIMIT ` + strconv.Itoa(unreadCap) + `
    )
  ) AS n
  FROM p
)
SELECT room, n FROM c WHERE n > 0`

// accountedFor: how far back GET /api/chat/unread lists the messages its counts already account for (QA BUG-106).
const accountedFor = 30 * time.Second

// countsSQL: unreadSQL's rows (`id` "") and, in the same statement so from the same snapshot, the ids of other people's
// messages in the rooms the caller sees created since {:from} (`room` ""): whatever its read position, the counts
// account for each of them. Their live events arrive late (or during the request), so the client skips those instead of
// guessing from `created` (QA BUG-106). CROSS JOIN keeps rooms the outer loop (SQLite doesn't reorder it), so each room
// is a range scan on idx_messages_room_created, not a scan of every message (tests/integration/reads.test.ts pins the
// plan).
var countsSQL = `
SELECT room, n, '' AS id FROM (` + unreadSQL + `)
UNION ALL
SELECT * FROM (
  SELECT '' AS room, 0 AS n, m.id AS id FROM rooms r CROSS JOIN messages m ON m.room = r.id
  WHERE ` + seesSQL + `
    AND m.created > {:from}
    AND m.author != {:me}
  LIMIT 1000
)`

// firstUnreadSQL: the oldest unread message in one room, by the same rule as unreadSQL (§18.2).
const firstUnreadSQL = `
SELECT m.id, m.created FROM messages m
WHERE m.room = {:room}
  AND m.created > MAX(COALESCE((SELECT rr.last_read_at FROM room_reads rr WHERE rr.user = {:me} AND rr.room = {:room}), ''), {:since})
  AND m.author != {:me}
  AND m.deleted = FALSE
ORDER BY m.created, m.id
LIMIT 1`

// The inbox (§41), as pb_hooks/lib/inbox.js lists it: a person's rows whose message is there and in a room they see;
// a report's (§49) whatever the room, while they are a moderator.
const inboxVisibleSQL = `FROM inbox i JOIN messages m ON m.id = i.message JOIN rooms r ON r.id = i.room
WHERE i.user = {:me} AND m.deleted = FALSE AND ((i.kind != 'report' AND ` + seesSQL + `)
  OR (i.kind = 'report' AND EXISTS (SELECT 1 FROM users u WHERE u.id = {:me} AND u.moderator = TRUE AND u.banned = FALSE)))`

// inboxReadInRoomSQL: a mention or reply whose message you have read in its room, or a reaction to one that came
// before you last read the room (reactions_seen_at): not new in the inbox either. A report (§49) never is.
const inboxReadInRoomSQL = `(i.kind != 'report' AND EXISTS (SELECT 1 FROM room_reads rr WHERE rr.user = {:me} AND rr.room = i.room
  AND m.created <= rr.last_read_at AND (i.kind != 'reaction' OR i.created <= rr.reactions_seen_at)))`

// inboxCap: the inbox's "unseen" count stops here (shown as "99+"), and so does each room's count of mentions.
const inboxCap = 100

// inboxMentionsSQL: per room, the mentions of the caller and replies to them that are unread there (newer than their
// read position, or signup), at most inboxCap each; rooms with none come back as 0. Driven by the rooms the caller has
// inbox rows in (materialized with their read positions), each one a range scan of idx_inbox_user_room_created from
// the read position on (REFACTOR item 49): a row is made with or after its message, so `i.created > pos` drops no row
// `m.created > pos` keeps, and read rows are never visited. Until 2026-11-12 one GROUP BY went through every row of
// the caller's, read or not: 13 ms against 1.5 ms for 5,000 rows in 5 rooms. COUNT(DISTINCT) over the capped rows, not
// SELECT DISTINCT: that made SQLite walk idx_inbox_one in message order instead.
var inboxMentionsSQL = `
WITH p AS MATERIALIZED (
  SELECT r.id AS room,
    MAX(COALESCE((SELECT rr.last_read_at FROM room_reads rr WHERE rr.user = {:me} AND rr.room = r.id), ''), {:since}) AS pos
  FROM rooms r
  WHERE r.id IN (SELECT DISTINCT room FROM inbox WHERE user = {:me}) AND ` + seesSQL + `
)
SELECT p.room AS room, (
  SELECT COUNT(DISTINCT message) FROM (
    SELECT i.message FROM inbox i JOIN messages m ON m.id = i.message
    WHERE i.user = {:me} AND i.room = p.room AND i.created > p.pos AND i.kind IN ('mention', 'reply')
      AND m.created > p.pos AND m.deleted = FALSE
    LIMIT ` + strconv.Itoa(inboxCap) + `
  )
) AS n
FROM p`

// inboxFromSQL: who the newest unseen inbox rows are from (inboxCounts' rows), newest first, at most inboxFaces people
// among the newest inboxCap rows. Not a mention or reply in an anonymous room (§35): its writer isn't told. A report's
// (§49) is its reporter.
var inboxFromSQL = `
SELECT actor FROM (
  SELECT i.actor AS actor, i.created AS created ` + inboxVisibleSQL + ` AND i.created > {:seen} AND NOT ` + inboxReadInRoomSQL + `
    AND (i.kind NOT IN ('mention', 'reply') OR m.anonymous = FALSE)
  ORDER BY i.created DESC LIMIT ` + strconv.Itoa(inboxCap) + `
) GROUP BY actor ORDER BY MAX(created) DESC LIMIT ` + strconv.Itoa(inboxFaces)

// inboxFaces: how many people the sidebar's "Mentions & replies" row shows the faces of (inbox_from), and a room's row
// (mentions_from).
const inboxFaces = 3

// mentionsFromSQL: per room, who the caller's unread mentions of them and replies to them there (inboxMentionsSQL's
// rows) are from, each person once with their newest, newest first; the caller keeps each room's first inboxFaces. Not
// a mention or reply in an anonymous room (§35): its writer isn't told. The same range scan from each read position on.
var mentionsFromSQL = `
WITH p AS MATERIALIZED (
  SELECT r.id AS room,
    MAX(COALESCE((SELECT rr.last_read_at FROM room_reads rr WHERE rr.user = {:me} AND rr.room = r.id), ''), {:since}) AS pos
  FROM rooms r
  WHERE r.id IN (SELECT DISTINCT room FROM inbox WHERE user = {:me}) AND ` + seesSQL + `
)
SELECT i.room AS room, i.actor AS actor, MAX(i.created) AS last
FROM p CROSS JOIN inbox i ON i.user = {:me} AND i.room = p.room AND i.created > p.pos
JOIN messages m ON m.id = i.message
WHERE i.kind IN ('mention', 'reply') AND m.created > p.pos AND m.deleted = FALSE AND m.anonymous = FALSE
GROUP BY i.room, i.actor
ORDER BY i.room, last DESC`

// inboxPerson is someone in inbox_from: what an avatar needs.
type inboxPerson struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Avatar   string `json:"avatar"`
	Instance string `json:"instance,omitempty"`
}

// unreadRoute: GET /api/chat/unread → { at, rooms: { "<roomId>": count }, ids, inbox, inbox_from, mentions, mentions_from } for every room
// with unread messages (at most unreadCap each). `at` is when the counts were taken. `ids` are the recent messages the counts
// account for: the client adds the live ones it gets that aren't among them (§18.3, QA BUG-106). `inbox`: the inbox's
// unseen rows, `inbox_from` who the newest of them are from (inboxFromSQL); `mentions`: per room, the unread mentions of and replies to the caller (§41);
// `mentions_from`: per room, who those are from (mentionsFromSQL: the sidebar shows their faces on the room's row).
func unreadRoute(e *core.RequestEvent) error {
	counts, err := unreadCounts(e.App, e.Auth)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, counts)
}

// unreadCounts: GET /api/chat/unread's answer for user, taken now. POST /api/chat/reads gives it too, when asked
// (reads.go): the apps refetched the counts after many of their marks.
func unreadCounts(app core.App, user *core.Record) (map[string]any, error) {
	at := types.NowDateTime().String()
	var rows []struct {
		Room string `db:"room"`
		N    int    `db:"n"`
		ID   string `db:"id"`
	}
	err := app.DB().NewQuery(countsSQL).Bind(dbx.Params{
		"me":    user.Id,
		"since": user.GetString("created"),
		"from":  time.Now().UTC().Add(-accountedFor).Format("2006-01-02 15:04:05.000Z"),
	}).All(&rows)
	if err != nil {
		return nil, err
	}
	rooms := map[string]int{}
	ids := []string{}
	for _, r := range rows {
		if r.ID != "" {
			ids = append(ids, r.ID)
		} else {
			rooms[r.Room] = r.N
		}
	}
	inbox, from, mentions, err := inboxCounts(app, user)
	if err != nil {
		return nil, err
	}
	mentionsFrom, err := mentionSenders(app, user)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"at": at, "rooms": rooms, "ids": ids, "inbox": inbox, "inbox_from": from, "mentions": mentions, "mentions_from": mentionsFrom,
	}, nil
}

// inboxCounts: how many inbox rows user hasn't seen (at most inboxCap): newer than when they last looked at the inbox,
// and (a mention or reply) not read in its room already; and per room the mentions of them and replies to them that
// are still unread there (newer than their read position, or signup).
func inboxCounts(app core.App, user *core.Record) (int, []inboxPerson, map[string]int, error) {
	seen := ""
	if row, err := app.FindFirstRecordByFilter("inbox_reads", "user = {:u}", dbx.Params{"u": user.Id}); err == nil {
		seen = row.GetString("seen_at")
	}
	var unseen int
	err := app.DB().NewQuery(
		"SELECT COUNT(*) FROM (SELECT 1 " + inboxVisibleSQL + " AND i.created > {:seen} AND NOT " + inboxReadInRoomSQL +
			" LIMIT " + strconv.Itoa(inboxCap) + ")",
	).Bind(dbx.Params{"me": user.Id, "seen": seen}).Row(&unseen)
	if err != nil {
		return 0, nil, nil, err
	}
	from := []inboxPerson{}
	if unseen > 0 {
		var ids []string
		if err := app.DB().NewQuery(inboxFromSQL).Bind(dbx.Params{"me": user.Id, "seen": seen}).Column(&ids); err != nil {
			return 0, nil, nil, err
		}
		if from, err = peopleByID(app, ids); err != nil {
			return 0, nil, nil, err
		}
	}
	var rows []struct {
		Room string `db:"room"`
		N    int    `db:"n"`
	}
	err = app.DB().NewQuery(inboxMentionsSQL).Bind(dbx.Params{"me": user.Id, "since": user.GetString("created")}).All(&rows)
	if err != nil {
		return 0, nil, nil, err
	}
	mentions := map[string]int{}
	for _, r := range rows {
		if r.N > 0 {
			mentions[r.Room] = r.N
		}
	}
	return unseen, from, mentions, nil
}

// mentionSenders: per room with unread mentions of user or replies to them, who those are from (at most inboxFaces,
// newest first). A room where they are all anonymous is left out.
func mentionSenders(app core.App, user *core.Record) (map[string][]inboxPerson, error) {
	var rows []struct {
		Room  string `db:"room"`
		Actor string `db:"actor"`
	}
	err := app.DB().NewQuery(mentionsFromSQL).Bind(dbx.Params{"me": user.Id, "since": user.GetString("created")}).All(&rows)
	if err != nil {
		return nil, err
	}
	byRoom := map[string][]string{}
	ids := []string{}
	for _, r := range rows {
		if r.Actor == "" || len(byRoom[r.Room]) >= inboxFaces {
			continue
		}
		byRoom[r.Room] = append(byRoom[r.Room], r.Actor)
		ids = append(ids, r.Actor)
	}
	out := map[string][]inboxPerson{}
	if len(ids) == 0 {
		return out, nil
	}
	people, err := peopleByID(app, ids)
	if err != nil {
		return nil, err
	}
	byID := map[string]inboxPerson{}
	for _, p := range people {
		byID[p.ID] = p
	}
	for room, actors := range byRoom {
		for _, id := range actors {
			if p, ok := byID[id]; ok {
				out[room] = append(out[room], p)
			}
		}
	}
	return out, nil
}

// peopleByID: the users with these ids, as avatars need them, in the order given; gone ones are left out.
func peopleByID(app core.App, ids []string) ([]inboxPerson, error) {
	records, err := app.FindRecordsByIds("users", ids)
	if err != nil {
		return nil, err
	}
	byID := map[string]*core.Record{}
	for _, p := range records {
		byID[p.Id] = p
	}
	out := []inboxPerson{}
	for _, id := range ids {
		if p := byID[id]; p != nil {
			out = append(out, inboxPerson{ID: p.Id, Name: p.GetString("name"), Avatar: p.GetString("avatar"), Instance: p.GetString("instance")})
		}
	}
	return out, nil
}

// firstUnreadRoute: GET /api/chat/unread/{room} → { id, created } of the oldest message in room that is unread for the
// caller, or { id: "", created: "" } when there is none. The room view opens there (§18.5).
func firstUnreadRoute(e *core.RequestEvent) error {
	user := e.Auth
	roomID := e.Request.PathValue("room")
	if visibleRoom(e.App, roomID, viewer{id: user.Id}) == nil {
		return e.NotFoundError("The room doesn't exist.", nil)
	}
	row := struct {
		ID      string `db:"id"`
		Created string `db:"created"`
	}{}
	// No rows: nothing unread.
	_ = e.App.DB().NewQuery(firstUnreadSQL).Bind(dbx.Params{"me": user.Id, "room": roomID, "since": user.GetString("created")}).One(&row)
	return e.JSON(http.StatusOK, map[string]string{"id": row.ID, "created": row.Created})
}
