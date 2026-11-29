package ui

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/ansi/kitty"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/config"
	"github.com/border-radius/chirkle/cli/internal/preview"
)

// Against a real server: a picture sent to a room is previewed under its file's line, in each mode, from the
// server's thumbnail; M turns previews off.
func TestPreviews(t *testing.T) {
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
	room, err := ada.CreateRoom(ctx, "pics-"+tag, "public")
	if err != nil {
		t.Fatal(err)
	}
	// Red above, blue below: 64×48.
	img := image.NewNRGBA(image.Rect(0, 0, 64, 48))
	for y := range 48 {
		for x := range 64 {
			c := color.NRGBA{255, 0, 0, 255}
			if y >= 24 {
				c = color.NRGBA{0, 0, 255, 255}
			}
			img.Set(x, y, c)
		}
	}
	var raw bytes.Buffer
	png.Encode(&raw, img)
	file := filepath.Join(t.TempDir(), "flag-"+tag+".png")
	os.WriteFile(file, raw.Bytes(), 0o644)
	if _, err := ada.SendFiles(ctx, api.NewID(), room.ID, "a flag", "", []string{file}); err != nil {
		t.Fatal(err)
	}

	open := func(t *testing.T, mode string) (*driver, *preview.Gfx, *os.File) {
		t.Setenv("CHIRKLE_IMAGES", mode)
		cfg, _ := config.Load()
		site, _ := bob.Site(ctx)
		app := New(bob, cfg, site)
		out, err := os.CreateTemp(t.TempDir(), "tty")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { out.Close() })
		g := preview.NewGfx(out)
		app.SetGfx(g)
		d := newDriver(t, app)
		d.listed(room.ID)
		d.key('k', tea.ModCtrl)
		d.keys("pics-" + tag)
		d.key(tea.KeyEnter, 0)
		d.until("[image] flag-" + tag + ".png")
		return d, g, out
	}
	// The frame as written: Gfx's queue before it, its pictures after it.
	frame := func(d *driver, g *preview.Gfx, out *os.File) string {
		g.Write([]byte(d.app.View().Content))
		b, _ := os.ReadFile(out.Name())
		out.Truncate(0)
		out.Seek(0, 0)
		return string(b)
	}

	t.Run("blocks", func(t *testing.T) {
		d, _, _ := open(t, "blocks")
		d.poll("the picture", func() bool { return strings.Contains(d.app.View().Content, "▀") })
		v := d.app.View().Content
		// The server's thumbnail of it, red over blue, in half blocks right under the file's line.
		if !strings.Contains(v, "\x1b[38;2;255;0;0;48;2;255;0;0m▀") || !strings.Contains(v, "48;2;0;0;255m▀") {
			t.Errorf("no red over blue:\n%s", ansi.Strip(v))
		}
		lines := strings.Split(ansi.Strip(v), "\n")
		for i, l := range lines {
			if strings.Contains(l, "[image] flag-") {
				if i+1 >= len(lines) || !strings.Contains(lines[i+1], "▀") {
					t.Errorf("not under the file's line:\n%s", strings.Join(lines, "\n"))
				}
			}
		}
		if strings.Contains(v, "\x00") {
			t.Error("a sentinel reached the frame")
		}
		// M: off, and the rows go.
		d.key(tea.KeyEscape, 0)
		d.keys("M")
		if v := d.app.View().Content; strings.Contains(v, "▀") {
			t.Error("still drawn after M")
		}
		d.until("Previews off")
	})

	t.Run("kitty", func(t *testing.T) {
		d, g, out := open(t, "kitty")
		d.poll("the placeholders", func() bool { return strings.ContainsRune(d.app.View().Content, kitty.Placeholder) })
		got := frame(d, g, out)
		// Sent once, placed, then the cells naming it.
		tx := strings.Index(got, "\x1b_Ga=t,f=100,i=")
		pl := strings.Index(got, "\x1b_Ga=p,U=1,i=")
		cells := strings.IndexRune(got, kitty.Placeholder)
		if tx < 0 || pl < tx || cells < pl {
			t.Errorf("send %d, place %d, cells %d", tx, pl, cells)
		}
		if again := frame(d, g, out); strings.Contains(again, "a=t,") || strings.Contains(again, "a=p,") {
			t.Error("sent again")
		}
	})

	t.Run("sixel", func(t *testing.T) {
		d, g, out := open(t, "sixel")
		d.send(uv.CellSizeEvent{Width: 8, Height: 16})
		d.send(uv.PrimaryDeviceAttributesEvent{62, 4})
		if d.app.pv.det.Mode != preview.Sixel {
			t.Fatalf("mode %v", d.app.pv.det.Mode)
		}
		var got string
		d.poll("the picture", func() bool {
			got = frame(d, g, out)
			return strings.Contains(got, "\x1bP0;1q")
		})
		if strings.ContainsFunc(got, func(r rune) bool { return r >= 0xF0000 }) {
			t.Error("a marker reached the terminal")
		}
		if !strings.Contains(got, "\x1b7\x1b[") || !strings.Contains(got, "⠀⠀") {
			t.Errorf("not painted over blank cells: %.300q", got)
		}
	})

	t.Run("iterm2", func(t *testing.T) {
		d, g, out := open(t, "iterm2")
		var got string
		d.poll("the picture", func() bool {
			got = frame(d, g, out)
			return strings.Contains(got, "\x1b]1337;File=")
		})
		if !strings.Contains(got, ";inline=1;doNotMoveCursor=1:") {
			t.Errorf("iterm2: %.200q", got)
		}
	})
}
