package main

// The checks on every save of a message that is there already (DESIGN.md §5.6, §17, §19–§21, §28): soft delete, edit
// stamp, archived guard, and what an edit may not change. (pb_hooks/lib/messages.js until 2027-01-02, which keeps the
// ones on a new message and on an update request.)

import (
	"slices"

	validation "github.com/pocketbase/ozzo-validation/v4"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/hook"
	"github.com/pocketbase/pocketbase/tools/types"
)

// Custom keys the JS hooks set on a message they are about to save (neither stored nor sent).
const (
	// erasingKey: deleted because its author deleted their account and its messages (§43), which archived rooms don't
	// refuse (lib/messages.js ERASING).
	erasingKey = "@erasing"
	// replacingKey: the server replaces the message's attachments, which nothing else may change (§17.1; lib/files.js
	// REPLACING). Never taken from a request.
	replacingKey = "@replace_files"
)

// bindMessages: first of the messages update hooks, so the JS ones (priority 0) get the message as it will be saved.
// That holds for the features' step before the save too, which only asks what the message was and whether it changes.
func bindMessages(app core.App) {
	app.OnRecordUpdate("messages").Bind(&hook.Handler[*core.RecordEvent]{
		Priority: -20,
		Func: func(e *core.RecordEvent) error {
			if err := beforeMessageUpdate(e.App, e.Record); err != nil {
				return err
			}
			// What search matches (§29), after every other change to the text, whatever the client sent.
			e.Record.Set("text_key", searchKey(e.Record.GetString("text")))
			return e.Next()
		},
	})
}

// fieldError refuses a save for a field's value (lib/records.js fieldError).
func fieldError(field, message string) error {
	return apis.NewBadRequestError("Failed to save record.",
		validation.Errors{field: validation.NewError("validation_invalid_value", message)})
}

// relationCleared: is this update PocketBase clearing rec's field because the record it pointed at is gone for good
// (deleted by a superuser, or with its room)? The update rule refuses any such field in a request body.
func relationCleared(app core.App, rec, orig *core.Record, field, collection string) bool {
	id := orig.GetString(field)
	if id == "" || rec.GetString(field) != "" {
		return false
	}
	_, err := app.FindRecordById(collection, id)
	return err != nil
}

func beforeMessageUpdate(app core.App, rec *core.Record) error {
	orig := rec.Original()
	// A message deleted for good is already gone when PocketBase unsets the reply_to of its replies (§19.1) and the
	// forward_of of its forwards (§21.3), as a deleted user is for forwarded_from. Let that save through: the checks
	// below would refuse it, and with it the delete.
	if relationCleared(app, rec, orig, "reply_to", "messages") || relationCleared(app, rec, orig, "forwarded_from", "users") ||
		relationCleared(app, rec, orig, "forward_of", "messages") {
		return nil
	}
	is := func(key string) bool { v, _ := rec.Get(key).(bool); return v }
	deleted := rec.GetBool("deleted")
	if room := orig.GetString("room"); room != "" && !(deleted && is(erasingKey)) {
		r, err := app.FindRecordById("rooms", room)
		if err != nil {
			return err
		}
		if r.GetBool("archived") {
			return fieldError("room", "This room is archived and read-only.")
		}
	}
	if orig.GetBool("deleted") {
		// Deletion is final; API rules already refuse this, so this only guards superuser edits.
		return fieldError("deleted", "Deleted messages cannot be changed.")
	}
	// Backs up the update rule (§19), superusers included. PocketBase 0.40.4 counts field modifiers (`author+`) as set
	// for `:isset`, so the rule refuses them (QA BUG-150), but nothing else would if a version stopped doing so.
	for _, f := range []string{"reply_to", "author", "room", "forwarded_from", "forward_of"} {
		if rec.GetString(f) != orig.GetString(f) {
			return fieldError(f, "This field can't be changed.")
		}
	}

	if deleted {
		rec.Set("text", "")
		rec.Set("files", []string{}) // unlinked once saved: a file nothing else names is deleted (§17.1, §37)
		for _, f := range []string{"file_names", "file_sources", "file_dims"} {
			rec.Set(f, map[string]any{})
		}
		rec.Set("reactions", []any{})
		rec.Set("previews", []any{})
		rec.Set("deleted_at", types.NowDateTime())
		rec.Set("edited_at", orig.Get("edited_at"))
		return nil
	}

	// What is stored now, which may be newer than what was loaded with the record: PocketBase writes every field on a
	// save, so a reaction added meanwhile, or what a worker saved, would be lost. (Edits save in a transaction.)
	stored, err := app.FindRecordById("messages", rec.Id)
	if err != nil {
		return err
	}
	replacing := is(replacingKey) // a replaceMessageFiles (a Telegram media edit, §26.4, or a linked instance's, §33.6) set them all
	if !replacing {
		rec.Set("file_names", orig.Get("file_names"))     // never changed by an edit
		rec.Set("file_sources", orig.Get("file_sources")) // nor this (§31)
		rec.Set("file_dims", stored.Get("file_dims"))     // only the create hook and the media worker set these
	}
	// Reactions only change through POST /api/chat/reactions and the bridges (§20.2); any other save keeps them.
	if rec.GetString("reactions") == orig.GetString("reactions") {
		rec.Set("reactions", stored.Get("reactions"))
	}
	// Attachments are immutable after sending (backs up the update rule, as above), but for the server's own replacing.
	files := rec.GetStringSlice("files")
	forward := orig.GetString("forwarded_from") != ""
	if !slices.Equal(files, orig.GetStringSlice("files")) {
		if !replacing {
			return fieldError("files", "Attachments can't be changed.")
		}
		if forward {
			return fieldError("files", "Forwarded messages can't be edited.")
		}
		rec.Set("edited_at", types.NowDateTime())
	}

	text := trimText(cleanText(rec.GetString("text")))
	if isBlank(text) {
		// A message with attachments may have no text (§17.1), and a forward shows its original's.
		if len(files) == 0 && !forward {
			return fieldError("text", "Cannot be blank.")
		}
		text = "" // e.g. only zero-width characters next to an attachment
	}
	rec.Set("text", text)
	if text != orig.GetString("text") {
		// A forward's words are someone else's: "Forwarded from Bob" must stay true (§21.3). It can still be deleted.
		if forward {
			return fieldError("text", "Forwarded messages can't be edited.")
		}
		rec.Set("previews", []any{}) // the worker looks at the new text's links (§28)
		rec.Set("edited_at", types.NowDateTime())
	} else if rec.GetString("previews") == orig.GetString("previews") {
		rec.Set("previews", stored.Get("previews"))
	}
	return nil
}
