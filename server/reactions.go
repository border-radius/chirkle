package main

// Reactions (DESIGN.md §20): POST /api/chat/reactions adds or removes one of the caller's reactions on a message. They
// live on the message itself (`messages.reactions`), so they reach clients with it: pages, realtime updates and the
// reconnect refetch (§7.5) need nothing new. (pb_hooks/lib/reactions.js until 2027-01-02; what the JS hooks still need
// of it, for Telegram's, linked instances' and the inbox's sake, is there: reactionsOf, setReaction and overLimit say
// the same in both.)
//
// The save runs the messages update hooks, which are JS, so unlike the other Go routes this one keeps its admission
// slot (main.go register).

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"

	validation "github.com/pocketbase/ozzo-validation/v4"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
)

// reaction: one emoji on a message and who reacted with it, in the order they did.
type reaction struct {
	Emoji string   `json:"emoji"`
	Users []string `json:"users"`
}

// maxEmoji: most different emoji on one message (QA BUG-258). One person may add as many of them as they like: their
// reactions to a message are one row in its author's Mentions & replies (lib/inbox.js), however many there are.
const maxEmoji = 20

// reactionsOf is a message's reactions, in the order they were first added. Anything malformed is dropped. Never nil:
// none are [] in an answer.
func reactionsOf(rec *core.Record) []reaction { return parseReactions(rec.GetString("reactions")) }

func parseReactions(raw string) []reaction {
	out := []reaction{}
	var list []any
	if json.Unmarshal([]byte(raw), &list) != nil {
		return out
	}
	for _, item := range list {
		r, _ := item.(map[string]any)
		emoji, ok := r["emoji"].(string)
		if !ok {
			continue
		}
		ids, _ := r["users"].([]any)
		users := []string{}
		for _, id := range ids {
			if s, ok := id.(string); ok {
				users = append(users, s)
			}
		}
		if len(users) > 0 {
			out = append(out, reaction{emoji, users})
		}
	}
	return out
}

// setReaction is list with user's emoji reaction added (on) or removed, and whether that changes anything. A new emoji
// goes last, and an emoji nobody uses any more goes away. list itself stays as it was.
func setReaction(list []reaction, emoji, user string, on bool) ([]reaction, bool) {
	at := slices.IndexFunc(list, func(r reaction) bool { return r.Emoji == emoji })
	if has := at >= 0 && slices.Contains(list[at].Users, user); has == on {
		return list, false
	}
	next := slices.Clone(list)
	if at < 0 {
		return append(next, reaction{emoji, []string{user}}), true
	}
	users := slices.Clone(list[at].Users)
	if on {
		users = append(users, user)
	} else {
		users = slices.DeleteFunc(users, func(u string) bool { return u == user })
	}
	if len(users) == 0 {
		return slices.Delete(next, at, at+1), true
	}
	next[at] = reaction{emoji, users}
	return next, true
}

// overLimit: would a new emoji reaction be one different emoji too many for list? One more person's of an emoji
// already there is fine.
func overLimit(list []reaction, emoji string) bool {
	return len(list) >= maxEmoji && !slices.ContainsFunc(list, func(r reaction) bool { return r.Emoji == emoji })
}

// reactRoute: POST /api/chat/reactions { message, emoji, on } → the message, as GET
// /api/collections/messages/records/:id answers it (the same ?expand and ?fields apply): the caller's `emoji` reaction
// on `message` is there (`on: true`) or not (`on: false`). Idempotent, so a retry or a double click can't flip it back.
// Only on messages the caller can see, that aren't deleted, in rooms that aren't archived.
func reactRoute(e *core.RequestEvent) error {
	// Its ?expand can't group messages by author: refused before this runs (bindProbes, §35).
	info, err := e.RequestInfo()
	if err != nil {
		return err
	}
	bad := func(field, message string) error {
		return e.BadRequestError("Failed to update the reaction.",
			validation.Errors{field: validation.NewError("validation_invalid_value", message)})
	}
	id, _ := info.Body["message"].(string)
	emoji, _ := info.Body["emoji"].(string)
	if !isReactionEmoji(emoji) {
		return bad("emoji", "Choose one of the offered emoji.")
	}
	on, ok := info.Body["on"].(bool)
	if !ok {
		return bad("on", "Must be true or false.")
	}

	// Someone else's DM gets the same answer as a message that doesn't exist.
	msg, err := e.App.FindRecordById("messages", id)
	if err != nil {
		return e.NotFoundError("The message doesn't exist.", nil)
	}
	// The list rule: seen in its room. The view rule would also let the readers of a forward react to its original (§21.3).
	rule := msg.Collection().ListRule
	if rule == nil {
		return e.NotFoundError("The message doesn't exist.", nil)
	}
	if can, err := e.App.CanAccessRecord(msg, info, rule); err != nil || !can {
		return e.NotFoundError("The message doesn't exist.", nil)
	}
	if msg.GetString("author") == "" {
		return bad("message", "Service messages take no reactions.")
	}

	// Read and write in one transaction: two people reacting at once both count.
	err = e.App.RunInTransaction(func(tx core.App) error {
		rec, err := tx.FindRecordById("messages", id)
		if err != nil {
			return err
		}
		if rec.GetBool("deleted") {
			return bad("message", "That message was deleted.")
		}
		room, err := tx.FindRecordById("rooms", rec.GetString("room"))
		if err != nil {
			return err
		}
		if room.GetBool("archived") {
			return bad("message", "This room is archived and read-only.")
		}
		msg = rec
		list := reactionsOf(rec)
		next, changed := setReaction(list, emoji, e.Auth.Id, on)
		if !changed {
			return nil
		}
		if on && overLimit(list, emoji) {
			return bad("emoji", fmt.Sprintf("A message can have at most %d different reactions.", maxEmoji))
		}
		rec.Set("reactions", next)
		return tx.Save(rec)
	})
	if err != nil {
		return err
	}
	// The whole message, not just its reactions: a copy the client patched with a newer `updated` would hide changes it
	// hasn't heard of yet (an edit while its realtime connection was down).
	msg.Set("reactions", reactionsOf(msg))
	if err := apis.EnrichRecord(e, msg); err != nil {
		return err
	}
	return e.JSON(http.StatusOK, msg)
}
