package render

import (
	"slices"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/media"
)

func opts() Options {
	return Options{
		Me: "u1", Width: 40, Header: true, Styles: NewStyles(true),
		FileURL: func(m, f string) string { return "https://h/api/files/messages/" + m + "/" + f },
	}
}

func plain(lines []string) string { return ansi.Strip(strings.Join(lines, "\n")) }

func TestFilesAreLinks(t *testing.T) {
	m := api.Message{ID: "m1", Author: "u2", Created: "2026-11-15 10:43:04.516Z",
		Files: []string{"cat_x.png", "v_y.mp4"}, FileNames: map[string]string{"cat_x.png": "cat.png"},
		FileDims: map[string][2]int{"cat_x.png": {640, 480}}, FileSources: map[string]string{"v_y.mp4": "m0"}}
	got := plain(Lines(opts(), m))
	for _, want := range []string{"[image] cat.png 640×480", "[video] v_y.mp4"} {
		if !strings.Contains(strings.ReplaceAll(got, "\n", ""), want) {
			t.Errorf("missing %q in\n%s", want, got)
		}
	}
	// The name is shown, not the URL (docs/CLI.md §5): the picker has it.
	if strings.Contains(got, "https://") {
		t.Errorf("a file's URL is drawn:\n%s", got)
	}
	links := Links(m, opts().FileURL)
	want := []media.Item{
		{Label: "cat.png", URL: "https://h/api/files/messages/m1/cat_x.png", Kind: "image", File: "cat_x.png"},
		{Label: "v_y.mp4", URL: "https://h/api/files/messages/m0/v_y.mp4", Kind: "video", File: "v_y.mp4"},
	}
	if !slices.Equal(links, want) {
		t.Errorf("Links = %+v", links)
	}
	// The kind is the stored file's, not the name the sender gave it.
	m.FileNames["cat_x.png"] = "cat.mp4"
	if k := Links(m, opts().FileURL)[0].Kind; k != "image" {
		t.Errorf("kind by the sender's name: %q", k)
	}
}

func TestEscapesNeverReachTheTerminal(t *testing.T) {
	m := api.Message{ID: "m1", Author: "u2", Text: "hi\x1b]0;owned\x07\x1b[2J",
		Previews: []api.Preview{{URL: "https://x.org", Title: "\x1b[31mred"}}}
	m.Expand.Author = &api.User{Name: "Eve\x1b[5m"}
	for _, l := range Lines(opts(), m) {
		if strings.Contains(ansi.Strip(l), "\x1b") {
			t.Errorf("escape left in %q", l)
		}
	}
}

func TestDeletedReplyAndWrap(t *testing.T) {
	m := api.Message{Deleted: true, Text: "secret"}
	if got := plain(Lines(opts(), m)); strings.Contains(got, "secret") || !strings.Contains(got, "Message deleted") {
		t.Errorf("deleted: %q", got)
	}
	r := api.Message{Text: strings.Repeat("word ", 30), ReplyToID: "m0"}
	r.Expand.ReplyTo = &api.ReplyTo{Text: "the original"}
	lines := Lines(opts(), r)
	for _, l := range lines {
		if w := ansi.StringWidth(l); w > 40 {
			t.Errorf("line %d cells wide: %q", w, l)
		}
	}
	if !strings.Contains(plain(lines), "↳ someone: the original") {
		t.Errorf("quote missing: %s", plain(lines))
	}
}

func TestLinksInText(t *testing.T) {
	m := api.Message{Text: "see https://example.org/a. and www.go.dev, ok"}
	got := Links(m, opts().FileURL)
	if len(got) != 2 || got[0].URL != "https://example.org/a" || got[1].URL != "https://www.go.dev" || got[0].Kind != "link" {
		t.Errorf("Links = %v", got)
	}
}
