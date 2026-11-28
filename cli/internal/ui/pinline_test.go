package ui

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/render"
)

// The pin line fits any width, says "Attachment" for a pin without text, and keeps showing the pin it showed when
// others are pinned or unpinned.
func TestPinLine(t *testing.T) {
	a := &App{st: render.NewStyles(true)}
	r := &api.Room{ID: "r1", Pins: []api.Pin{{Message: "m2", Text: strings.Repeat("long ", 40)}, {Message: "m1", Text: ""}}}
	for _, w := range []int{1, 5, 12, 20, 40, 200} {
		if got := ansi.StringWidth(a.pinLine(r, w)); got > w {
			t.Errorf("width %d: line is %d wide", w, got)
		}
	}
	if line := ansi.Strip(a.pinLine(r, 80)); !strings.Contains(line, "1/2 long") || !strings.Contains(line, "then next") {
		t.Errorf("first pin: %q", line)
	}
	a.pinAt["r1"] = "m1"
	if line := ansi.Strip(a.pinLine(r, 80)); !strings.Contains(line, "2/2 Attachment") {
		t.Errorf("attachment pin: %q", line)
	}
	// A newer pin from elsewhere: still m1, now 3/3.
	r.Pins = append([]api.Pin{{Message: "m3", Text: "new"}}, r.Pins...)
	if line := ansi.Strip(a.pinLine(r, 80)); !strings.Contains(line, "3/3 Attachment") {
		t.Errorf("after a pin elsewhere: %q", line)
	}
	// m1 unpinned elsewhere: back to the newest. One pin: no count, no "next".
	r.Pins = r.Pins[:1]
	if line := ansi.Strip(a.pinLine(r, 80)); !strings.HasPrefix(line, "📌 new") || strings.Contains(line, "next") {
		t.Errorf("after an unpin elsewhere: %q", line)
	}
	r.Pins = nil
	if a.pinLine(r, 80) != "" || a.pinLine(nil, 80) != "" {
		t.Error("a line without pins")
	}
}
