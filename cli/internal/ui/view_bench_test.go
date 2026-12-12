package ui

// BenchmarkView: one frame of a room with n loaded messages (docs/PERF.md §20). View runs on every key and event.

import (
	"fmt"
	"testing"
	"time"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/media"
	"github.com/border-radius/chirkle/cli/internal/render"
)

// benchApp: an App with room r1 open, n text messages in it (no files: their previews are drawn per frame).
func benchApp(n int) *App {
	c, _ := api.New("https://h.example")
	a := &App{c: c, st: render.NewStyles(true), opener: media.New(c.Base), w: 160, h: 50, state: map[string]*roomState{}, pv: newPreviews(), focused: true, started: true, online: true}
	a.rooms = []api.Room{{ID: "r1", Name: "busy", Kind: "public", Visibility: "public"}}
	a.open = "r1"
	s := &roomState{loaded: true, sel: -1}
	t0 := time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)
	for i := 0; i < n; i++ {
		u := &api.User{ID: fmt.Sprintf("u%d", i%7), Name: fmt.Sprintf("Person %d", i%7)}
		m := api.Message{ID: fmt.Sprintf("m%05d", i), Room: "r1", Author: u.ID, Created: t0.Add(time.Duration(i) * 3 * time.Minute).Format("2006-01-02 15:04:05.000Z"),
			Text: fmt.Sprintf("message %d with **some** text, a link https://example.com/%d and an emoji :smile: that goes on long enough to wrap over the line width of the terminal for sure", i, i)}
		m.Expand.Author = u
		s.items = append(s.items, m)
	}
	a.state["r1"] = s
	return a
}

func BenchmarkView(b *testing.B) {
	for _, n := range []int{50, 500, 2000} {
		b.Run(fmt.Sprint(n), func(b *testing.B) {
			a := benchApp(n)
			a.View()
			b.ReportAllocs()
			for b.Loop() {
				a.View()
			}
		})
	}
}
