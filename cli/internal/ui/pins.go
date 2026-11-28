package ui

// Pinned messages (DESIGN.md §45, docs/CLI.md §4): p pins or unpins the selected message, a line under the room's
// title shows one pin at a time, and P goes to it and moves on to the next older one, as the web's pin bar does. The
// pins come with the room, so a pin made elsewhere shows here live (rooms/*).

import (
	"context"
	"fmt"
	"slices"

	tea "charm.land/bubbletea/v2"
	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/render"
)

// pinChanged is the server's answer to a pin or unpin: the room as it is now.
type pinChanged struct {
	room api.Room
	pin  bool
	err  error
}

// mayPin: either member of a DM; in other rooms its creator or a moderator. Never in an archived room.
func (a *App) mayPin(r *api.Room) bool {
	me := a.me()
	if r == nil || me == "" || r.Archived {
		return false
	}
	if r.IsDM() {
		return slices.Contains(r.Members, me)
	}
	u := a.c.Me()
	return r.CreatedBy == me || u != nil && u.Moderator
}

// togglePin pins the selected message, or unpins it if it is pinned.
func (a *App) togglePin(m *api.Message) tea.Cmd {
	r := a.room(a.open)
	switch {
	case r == nil:
		return nil
	case r.Archived:
		return a.say("This room is archived")
	case !a.mayPin(r):
		return a.say("Only the room's creator or a moderator can pin messages here")
	case m.Deleted || m.Pending || m.Failed != nil || m.Author == "":
		return a.say("This message can't be pinned")
	}
	c, id, on := a.c, m.ID, !r.Pinned(m.ID)
	return func() tea.Msg {
		room, err := c.SetPin(context.Background(), id, on)
		return pinChanged{room, on, err}
	}
}

func (a *App) gotPin(m pinChanged) tea.Cmd {
	if m.err != nil {
		return a.say("Couldn't: " + apiMessage(m.err))
	}
	if r := a.room(m.room.ID); r != nil {
		*r = m.room
	}
	if m.pin && len(m.room.Pins) > 0 {
		// The pin just made is the one on the line (the newest is first).
		if a.pinAt == nil {
			a.pinAt = map[string]string{}
		}
		a.pinAt[m.room.ID] = m.room.Pins[0].Message
	}
	if m.pin {
		return a.say("Pinned · P goes to the room's pins")
	}
	return a.say("Unpinned")
}

// shownPin is the open room's pin on its pin line (by index), or -1 with none.
func (a *App) shownPin(r *api.Room) int {
	if r == nil || len(r.Pins) == 0 {
		return -1
	}
	if a.pinAt == nil {
		a.pinAt = map[string]string{}
	}
	for i, p := range r.Pins {
		if p.Message == a.pinAt[r.ID] {
			return i
		}
	}
	a.pinAt[r.ID] = r.Pins[0].Message
	return 0
}

// nextPin goes to the pin shown and shows the next older one (the newest again after the last).
func (a *App) nextPin() tea.Cmd {
	r := a.room(a.open)
	i := a.shownPin(r)
	if i < 0 {
		return a.say("No pinned messages here")
	}
	p := r.Pins[i]
	a.pinAt[r.ID] = r.Pins[(i+1)%len(r.Pins)].Message
	created := ""
	for _, m := range a.rs(r.ID).items {
		if m.ID == p.Message {
			created = m.Created
		}
	}
	return a.goTo(r.ID, p.Message, created)
}

// pinLine is the line under the room's title: "📌 2/3 the text · P next", or "" with no pins.
func (a *App) pinLine(r *api.Room, w int) string {
	i := a.shownPin(r)
	if i < 0 {
		return ""
	}
	text := render.OneLine(r.Pins[i].Text)
	if text == "" {
		text = "Attachment"
	}
	count := ""
	if len(r.Pins) > 1 {
		count = fmt.Sprintf("%d/%d ", i+1, len(r.Pins))
	}
	hint := " · P go"
	if len(r.Pins) > 1 {
		hint = " · P go, then next"
	}
	line := a.st.Accent.Render("📌 "+count) + ansi.Truncate(text, max(1, w-ansi.StringWidth("📌 "+count+hint)), "…")
	return lipgloss.NewStyle().MaxWidth(w).Render(line + a.st.Muted.Render(hint))
}
