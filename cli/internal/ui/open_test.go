package ui

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/config"
	"github.com/border-radius/chirkle/cli/internal/media"
	"github.com/border-radius/chirkle/cli/internal/render"
)

// fakeOpener makes the app's opener record what it would start (running "true" in its place) and see a display
// when display is set.
func fakeOpener(a *App, display bool, installed ...string) *[][]string {
	var started [][]string
	o := a.opener
	o.GOOS = "linux"
	o.Env = func(k string) string {
		if k == "DISPLAY" && display {
			return ":0"
		}
		return ""
	}
	o.LookPath = func(p string) (string, error) {
		if slices.Contains(installed, p) {
			return "/usr/bin/" + p, nil
		}
		return "", exec.ErrNotFound
	}
	o.Start = func(c *exec.Cmd) error {
		started = append(started, slices.Clone(c.Args))
		c.Path, c.Args, c.Err = "/bin/true", []string{"true"}, nil
		return c.Start()
	}
	return &started
}

// The picker by keys: ↑↓ and Enter, a video to mpv by its URL, a link to the browser, and the link copied where
// nothing could be seen.
func TestPicker(t *testing.T) {
	c, _ := api.New("https://h.example")
	a := &App{c: c, st: render.NewStyles(true), opener: media.New(c.Base), w: 100}
	defer a.Close()
	started := fakeOpener(a, true, "mpv")
	m := api.Message{ID: "m1", Text: "see https://example.org", Files: []string{"clip_x.mp4"},
		FileNames: map[string]string{"clip_x.mp4": "clip.mp4"}}
	items := render.Links(m, c.FileURL)

	a.showPicker(items)
	if v := ansi.Strip(a.pickerView()); !strings.Contains(v, "1  https://example.org") || !strings.Contains(v, "[video] clip.mp4") {
		t.Errorf("picker:\n%s", v)
	}
	a.pickerKey("down")
	a.pickerKey("enter")
	if a.picker != nil || len(*started) != 1 {
		t.Fatalf("started %v", *started)
	}
	url := "https://h.example/api/files/messages/m1/clip_x.mp4"
	if got := (*started)[0]; got[0] != "mpv" || got[len(got)-1] != url || got[len(got)-2] != "--" {
		t.Errorf("mpv: %q", got)
	}
	if !strings.Contains(a.status, "Playing clip.mp4") {
		t.Errorf("status %q", a.status)
	}

	a.showPicker(items)
	a.pickerKey("1")
	if got := (*started)[1]; !slices.Equal(got, []string{"xdg-open", "https://example.org"}) {
		t.Errorf("link: %q", got)
	}

	// Over SSH, no display: copied, nothing started.
	fakeOpener(a, false, "mpv")
	a.showPicker(items)
	a.pickerKey("down")
	a.pickerKey("enter")
	if !strings.Contains(a.status, "copied the link: "+url) {
		t.Errorf("status %q", a.status)
	}
}

// Against a real server: Enter on a message with one file downloads it to a temporary folder and opens it there,
// and the folder goes when the app is closed.
func TestOpeningAFile(t *testing.T) {
	base := os.Getenv("CHIRKLE_TEST_SERVER")
	if base == "" {
		t.Skip("CHIRKLE_TEST_SERVER not set (see internal/api/server_test.go)")
	}
	t.Setenv("CHIRKLE_CONFIG", filepath.Join(t.TempDir(), "accounts.json"))
	ctx := context.Background()
	tag := fmt.Sprint(time.Now().UnixNano() % 1e9)
	signUp := func(name string) *api.Client {
		c, _ := api.New(base)
		if _, err := c.SignUp(ctx, api.SignUpInput{Name: name + tag, Email: strings.ToLower(name) + tag + "@example.com", Password: "correct horse"}); err != nil {
			t.Fatal(err)
		}
		return c
	}
	ada, bob := signUp("Ada"), signUp("Bob")
	room, err := ada.CreateRoom(ctx, "open-"+tag, "public")
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "notes-"+tag+".txt")
	os.WriteFile(file, []byte("the numbers"), 0o644)
	if _, err := ada.SendFiles(ctx, api.NewID(), room.ID, "", "", []string{file}); err != nil {
		t.Fatal(err)
	}

	cfg, _ := config.Load()
	site, _ := bob.Site(ctx)
	app := New(bob, cfg, site)
	started := fakeOpener(app, true)
	d := newDriver(t, app)
	d.listed(room.ID)
	d.key('k', tea.ModCtrl)
	d.keys("open-" + tag)
	d.key(tea.KeyEnter, 0)
	screen := d.until("[file] notes-" + tag + ".txt")
	if strings.Contains(screen, "/api/files/") {
		t.Errorf("a file's URL is drawn:\n%s", screen)
	}

	d.key(tea.KeyEscape, 0)
	d.key(tea.KeyUp, 0)
	d.key(tea.KeyEnter, 0)
	d.poll("the file opened", func() bool { return len(*started) == 1 })
	got := (*started)[0]
	if len(got) != 2 || got[0] != "xdg-open" {
		t.Fatalf("started %q", got)
	}
	if b, err := os.ReadFile(got[1]); err != nil || string(b) != "the numbers" {
		t.Errorf("downloaded %q, %v", b, err)
	}
	if strings.Contains(filepath.Base(got[1]), "notes") {
		t.Errorf("named by the sender: %s", got[1])
	}
	d.until("Opened notes-" + tag + ".txt")
	app.Close()
	if _, err := os.Stat(filepath.Dir(got[1])); !os.IsNotExist(err) {
		t.Errorf("the folder stayed: %v", err)
	}
}

// A download's progress ticks stop with it: one replaced (opened again, or cancelled) doesn't keep a second
// chain of redraws going beside the new one's.
func TestDownloadTicks(t *testing.T) {
	var a App
	old, cur := &download{cancel: func() {}}, &download{cancel: func() {}}
	a.dl = cur
	if a.downloadMsg(downloadTick{old}) != nil {
		t.Error("the replaced download's ticks go on")
	}
	if a.downloadMsg(downloadTick{cur}) == nil {
		t.Error("the current download's ticks stopped")
	}
	a.dl = nil
	if a.downloadMsg(downloadTick{cur}) != nil {
		t.Error("ticks go on after it finished")
	}
}
