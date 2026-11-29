package media

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

type fake struct {
	o       *Opener
	started []*exec.Cmd
}

func newFake(t *testing.T, base string, cmds map[string]string, installed ...string) *fake {
	t.Helper()
	f := &fake{}
	env := map[string]string{"DISPLAY": ":0"}
	f.o = &Opener{
		Base: base, Commands: cmds, HTTP: http.DefaultClient, GOOS: "linux",
		Env: func(k string) string { return env[k] },
		LookPath: func(p string) (string, error) {
			if slices.Contains(installed, p) {
				return "/usr/bin/" + p, nil
			}
			return "", exec.ErrNotFound
		},
		// Start runs "true" in the command's place, so Wait (and what follows it) happens.
		Start: func(c *exec.Cmd) error {
			f.started = append(f.started, c)
			c.Path, c.Args = "/bin/true", []string{"true"}
			c.Err = nil
			return c.Start()
		},
	}
	t.Cleanup(f.o.Close)
	return f
}

func (f *fake) args(i int) []string { return f.started[i].Args }

func TestStreamsWithMpv(t *testing.T) {
	video := Item{Label: "v.mp4", URL: "https://h/api/files/messages/m1/v_x.mp4", Kind: "video", File: "v_x.mp4"}
	f := newFake(t, "https://h", nil, "mpv")
	if !f.o.Streams(video) {
		t.Fatal("a video doesn't stream with mpv installed")
	}
	argv := f.o.command("video")
	if err := f.o.Stream(video); err != nil {
		t.Fatal(err)
	}
	got := fill(argv, "{url}", video.URL)
	want := []string{"mpv", "--no-terminal", "--no-ytdl", "--force-window=immediate", "--", video.URL}
	if !slices.Equal(got, want) {
		t.Errorf("mpv args %q", got)
	}
	// No mpv: downloaded and opened by the system.
	if newFake(t, "https://h", nil).o.Streams(video) {
		t.Error("streams without mpv")
	}
	// A URL off the server never goes to a player.
	evil := video
	evil.URL = "https://elsewhere/api/files/v.mp4"
	if f.o.Streams(evil) {
		t.Error("streams a URL off the server")
	}
	// Images download by default, even with mpv.
	if f.o.Streams(Item{URL: video.URL, Kind: "image"}) {
		t.Error("an image streams")
	}
}

func TestConfiguredCommands(t *testing.T) {
	f := newFake(t, "https://h", map[string]string{"image": "imv {file}", "video": "vlc {url}"})
	if f.o.Streams(Item{URL: "https://h/api/files/a", Kind: "image"}) {
		t.Error("a {file} command streams")
	}
	if !f.o.Streams(Item{URL: "https://h/api/files/a", Kind: "video"}) {
		t.Error("a {url} command doesn't stream")
	}
}

func TestCanShow(t *testing.T) {
	for _, c := range []struct {
		goos string
		env  map[string]string
		want bool
	}{
		{"linux", map[string]string{"DISPLAY": ":0"}, true},
		{"linux", map[string]string{"WAYLAND_DISPLAY": "wayland-0", "SSH_CONNECTION": "x"}, true},
		{"linux", map[string]string{"SSH_CONNECTION": "x"}, false},
		{"linux", nil, false},
		{"darwin", nil, true},
		{"darwin", map[string]string{"SSH_TTY": "/dev/ttys001"}, false},
	} {
		o := &Opener{GOOS: c.goos, Env: func(k string) string { return c.env[k] }}
		if got := o.CanShow(); got != c.want {
			t.Errorf("%s %v: CanShow = %v", c.goos, c.env, got)
		}
	}
}

func TestDownloadThenOpen(t *testing.T) {
	body := strings.Repeat("x", 5000)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/files/messages/m1/cat_x.png" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Length", strconv.Itoa(len(body)))
		w.Write([]byte(body))
	}))
	defer srv.Close()
	it := Item{Label: "../../evil -o.png", URL: srv.URL + "/api/files/messages/m1/cat_x.png", Kind: "image", File: "cat_x.png"}

	// With the system opener: the file stays until Close.
	f := newFake(t, srv.URL, nil)
	var p Progress
	path, err := f.o.Download(context.Background(), it, &p)
	if err != nil {
		t.Fatal(err)
	}
	if p.Done.Load() != 5000 || p.Percent() != 100 {
		t.Errorf("progress %d %d%%", p.Done.Load(), p.Percent())
	}
	dir := filepath.Dir(path)
	if !strings.HasPrefix(filepath.Base(dir), "chirk-"+strconv.Itoa(os.Getpid())+"-") {
		t.Errorf("folder %s", dir)
	}
	if fi, _ := os.Stat(dir); fi.Mode().Perm() != 0o700 {
		t.Errorf("folder mode %v", fi.Mode())
	}
	// Named by chirk, with the stored file's extension; nothing of the sender's name.
	if b := filepath.Base(path); !strings.HasPrefix(b, "file-") || !strings.HasSuffix(b, ".png") || strings.Contains(b, "evil") {
		t.Errorf("file name %s", b)
	}
	if err := f.o.OpenFile(it, path); err != nil {
		t.Fatal(err)
	}
	if got := f.args(0); got[0] != "true" { // the fake ran in its place
		t.Errorf("ran %q", got)
	}
	time.Sleep(100 * time.Millisecond)
	if _, err := os.Stat(path); err != nil {
		t.Error("the file went before chirk quit (the system opener hands off)")
	}
	f.o.Close()
	if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
		t.Error("Close left the folder")
	}

	// With a {file} command: removed when it exits.
	g := newFake(t, srv.URL, map[string]string{"image": "imv {file}"})
	path, err = g.o.Download(context.Background(), it, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := g.o.OpenFile(it, path); err != nil {
		t.Fatal(err)
	}
	gone := false
	for range 50 {
		if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
			gone = true
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if !gone {
		t.Error("the file stayed after the viewer exited")
	}

	// Refused: off the server, or an error from it.
	if _, err := g.o.Download(context.Background(), Item{URL: "https://elsewhere/api/files/x"}, nil); err == nil {
		t.Error("downloaded off the server")
	}
	if _, err := g.o.Download(context.Background(), Item{URL: srv.URL + "/api/files/nope"}, nil); err == nil {
		t.Error("a 404 downloaded")
	}
}

func TestExt(t *testing.T) {
	for in, want := range map[string]string{"cat_x.PNG": ".png", "a.tar.gz": ".gz", "noext": "", "x.p/ng": "", "x.$(rm)": ""} {
		if got := ext(in); got != want {
			t.Errorf("ext(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestSweep(t *testing.T) {
	t.Setenv("TMPDIR", t.TempDir())
	dead, _ := os.MkdirTemp("", "chirk-999999999-")
	mine, _ := os.MkdirTemp("", "chirk-"+strconv.Itoa(os.Getpid())+"-")
	Sweep()
	if _, err := os.Stat(dead); !errors.Is(err, os.ErrNotExist) {
		t.Error("a dead run's folder stayed")
	}
	if _, err := os.Stat(mine); err != nil {
		t.Error("this run's folder went")
	}
}
