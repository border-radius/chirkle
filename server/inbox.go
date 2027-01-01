package main

// The "Mentions & replies" inbox (DESIGN.md §41), two parts of it: the rows that tell a message's author who reacted to
// it, and telling each new or removed row of any kind live to its person's apps. pb_hooks/lib/inbox.js, which had both
// until 2027-01-02, keeps the mentions' and replies' rows, a deleted message's, and the list; the counts are unread.go's.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"slices"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
)

// inboxTopic: what a person's apps listen to for their inbox's rows.
const inboxTopic = "chat/inbox"

func bindInbox(app core.App) {
	// Every save of a message, whoever's reactions it brings: the route's, Telegram's or a linked instance's. Around the
	// JS hooks (they bind at priority 0), so their runtime is given back before the rows are written; in the save's
	// transaction still.
	app.OnRecordUpdate("messages").Bind(&hook.Handler[*core.RecordEvent]{
		Priority: -10,
		Func: func(e *core.RecordEvent) error {
			before := e.Record.Original().GetString("reactions")
			if err := e.Next(); err != nil {
				return err
			}
			// A deleted message's rows all go with it (lib/inbox.js messageChanged). A service message has no author to tell.
			author := e.Record.GetString("author")
			if author == "" || e.Record.GetBool("deleted") || e.Record.GetString("reactions") == before {
				return nil
			}
			came, left := reactorsChanged(parseReactions(before), reactionsOf(e.Record))
			for _, actor := range came {
				if err := addReactionRow(e.App, e.Record, author, actor); err != nil {
					return err
				}
			}
			for _, actor := range left {
				if err := removeReactionRow(e.App, e.Record, actor); err != nil {
					return err
				}
			}
			return nil
		},
	})

	// Once committed.
	app.OnRecordAfterCreateSuccess("inbox").BindFunc(func(e *core.RecordEvent) error {
		err := e.Next()
		tellInbox(e.App, e.Record, "create")
		return err
	})
	app.OnRecordAfterDeleteSuccess("inbox").BindFunc(func(e *core.RecordEvent) error {
		err := e.Next()
		tellInbox(e.App, e.Record, "delete")
		return err
	})
}

// reactorsChanged: who has a reaction in now and had none in was, and the other way round. Another emoji from someone
// who has one already changes neither: all of a person's reactions to a message are one row.
func reactorsChanged(was, now []reaction) (came, left []string) {
	people := func(list []reaction) []string {
		var out []string
		for _, r := range list {
			for _, u := range r.Users {
				if !slices.Contains(out, u) {
					out = append(out, u)
				}
			}
		}
		return out
	}
	before, after := people(was), people(now)
	without := func(list, other []string) []string {
		return slices.DeleteFunc(slices.Clone(list), func(u string) bool { return slices.Contains(other, u) })
	}
	return without(after, before), without(before, after)
}

// hasInbox: not a stand-in (a Telegram sender's, another instance's person's, a deleted account's: lib/users.js kindOf),
// who never signs in here.
func hasInbox(app core.App, userID string) bool {
	user, err := app.FindRecordById("users", userID)
	return err == nil && !slices.Contains([]string{"telegram", "peer", "deleted"}, user.GetString("kind"))
}

// addReactionRow tells author that actor reacted to message, unless they are the same or the row is there already (the
// message may have been loaded before a reaction that was saved since).
func addReactionRow(app core.App, message *core.Record, author, actor string) error {
	if actor == "" || actor == author || !hasInbox(app, author) {
		return nil
	}
	_, err := app.FindFirstRecordByFilter("inbox", "user = {:u} && message = {:m} && kind = 'reaction' && actor = {:a} && emoji = ''",
		dbx.Params{"u": author, "m": message.Id, "a": actor})
	if err == nil {
		return nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	col, err := app.FindCachedCollectionByNameOrId("inbox")
	if err != nil {
		return err
	}
	row := core.NewRecord(col)
	row.Set("user", author)
	row.Set("kind", "reaction")
	row.Set("message", message.Id)
	row.Set("room", message.GetString("room"))
	row.Set("actor", actor)
	if err := app.Save(row); err != nil {
		// The reaction counts all the same (e.g. its actor's account is being deleted).
		app.Logger().Warn("inbox: a reaction's row wasn't saved", "message", message.Id, "error", err)
	}
	return nil
}

func removeReactionRow(app core.App, message *core.Record, actor string) error {
	rows, err := app.FindRecordsByFilter("inbox", "message = {:m} && kind = 'reaction' && actor = {:a}", "", 0, 0,
		dbx.Params{"m": message.Id, "a": actor})
	if err != nil {
		return err
	}
	for _, row := range rows {
		if err := app.Delete(row); err != nil {
			return err
		}
	}
	return nil
}

// inboxEvent: what inboxTopic carries. created is the message's, "" once that is deleted for good.
type inboxEvent struct {
	Action  string `json:"action"`
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Room    string `json:"room"`
	Message string `json:"message"`
	Created string `json:"created"`
}

// tellInbox: an inbox row was added or removed: its person's apps hear of it. They count again when they reconnect, so
// one that misses it catches up.
func tellInbox(app core.App, row *core.Record, action string) {
	user := row.GetString("user")
	if user == "" {
		return
	}
	var data []byte
	for _, c := range app.SubscriptionsBroker().Clients() {
		if c.IsDiscarded() || !c.HasSubscription(inboxTopic) {
			continue
		}
		auth, _ := c.Get(apis.RealtimeClientAuthKey).(*core.Record)
		if viewerOf(auth).id != user {
			continue
		}
		if data == nil {
			ev := inboxEvent{Action: action, ID: row.Id, Kind: row.GetString("kind"), Room: row.GetString("room"), Message: row.GetString("message")}
			if msg, err := app.FindRecordById("messages", ev.Message); err == nil {
				ev.Created = msg.GetString("created")
			}
			var err error
			if data, err = json.Marshal(ev); err != nil {
				app.Logger().Error("inbox: a row wasn't told", "row", row.Id, "error", err)
				return
			}
		}
		c.Send(subscriptions.Message{Name: inboxTopic, Data: data}) // never waits (realtime.go)
	}
}
