package ui

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/config"
)

// Pins by keys: P goes to a pin far back, p pins the selected message, the pin line counts them, and someone who may
// not pin is told why.
func TestPinKeys(t *testing.T) {
	base := os.Getenv("CHIRKLE_TEST_SERVER")
	if base == "" {
		t.Skip("CHIRKLE_TEST_SERVER not set")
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
	room, err := ada.CreateRoom(ctx, "pins-"+tag, "public")
	if err != nil {
		t.Fatal(err)
	}
	var needle string
	for i := range 230 {
		text := fmt.Sprintf("hay %d", i)
		if i == 0 {
			text = "needle in the haystack"
		}
		m, err := ada.Send(ctx, api.NewID(), room.ID, text, "")
		if err != nil {
			t.Fatal(err)
		}
		if i == 0 {
			needle = m.ID
		}
	}
	if _, err := ada.SetPin(ctx, needle, true); err != nil {
		t.Fatal(err)
	}

	site, _ := ada.Site(ctx)
	cfg, _ := config.Load()
	d := newDriver(t, New(ada, cfg, site))
	d.listed(room.ID)
	d.key('k', tea.ModCtrl)
	d.keys("pins-" + tag)
	d.key(tea.KeyEnter, 0)
	d.until("📌 needle in the haystack")
	d.key(tea.KeyEscape, 0)
	d.keys("P")
	d.until("· pinned")
	d.until("▌ needle in the haystack")

	// The latest, pinned with p: two pins now, the newest shown first.
	d.keys("G")
	d.until("hay 229")
	d.keys("kp")
	d.until("📌 1/2 hay 229")
	d.poll("pinned on the server", func() bool { r := d.app.room(room.ID); return r != nil && len(r.Pins) == 2 })
	d.keys("P")
	d.until("📌 2/2 needle")
	// p again unpins it.
	d.keys("p")
	d.until("Unpinned")

	// Bob may not pin in Ada's room.
	site, _ = bob.Site(ctx)
	b := newDriver(t, New(bob, cfg, site))
	b.listed(room.ID)
	b.key('k', tea.ModCtrl)
	b.keys("pins-" + tag)
	b.key(tea.KeyEnter, 0)
	b.until("hay 229")
	b.key(tea.KeyEscape, 0)
	b.keys("kp")
	b.until("Only the room's creator or a moderator")
}
