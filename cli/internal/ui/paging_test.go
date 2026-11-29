package ui

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/config"
)

// Scrolling up loads the older pages: the key that brings the window's top on screen asks for the next page (not the
// key after it), a page that fails doesn't stop the ones after, and pgup reaches the room's first message.
func TestScrollingLoadsOlder(t *testing.T) {
	base := os.Getenv("CHIRKLE_TEST_SERVER")
	if base == "" {
		t.Skip("CHIRKLE_TEST_SERVER not set")
	}
	t.Setenv("CHIRKLE_CONFIG", filepath.Join(t.TempDir(), "accounts.json"))
	ctx := context.Background()
	tag := fmt.Sprint(time.Now().UnixNano() % 1e9)
	ada, _ := api.New(base)
	if _, err := ada.SignUp(ctx, api.SignUpInput{Name: "Ada" + tag, Email: "ada" + tag + "@example.com", Password: "correct horse"}); err != nil {
		t.Fatal(err)
	}
	room, err := ada.CreateRoom(ctx, "paging-"+tag, "public")
	if err != nil {
		t.Fatal(err)
	}
	const n = 2*pageSize + 20 // three pages
	for i := range n {
		if _, err := ada.Send(ctx, api.NewID(), room.ID, fmt.Sprintf("msg %03d", i), ""); err != nil {
			t.Fatal(err)
		}
	}

	bob, _ := api.New(base)
	if _, err := bob.SignUp(ctx, api.SignUpInput{Name: "Bob" + tag, Email: "bob" + tag + "@example.com", Password: "correct horse"}); err != nil {
		t.Fatal(err)
	}
	site, _ := bob.Site(ctx)
	cfg, _ := config.Load()
	d := newDriver(t, New(bob, cfg, site))
	d.listed(room.ID)
	d.key('k', tea.ModCtrl)
	d.keys("paging-" + tag)
	d.key(tea.KeyEnter, 0)
	d.until(fmt.Sprintf("msg %03d", n-1))
	d.key(tea.KeyEscape, 0) // from the composer to the messages
	s := d.app.rs(room.ID)
	if len(s.items) != pageSize || s.first {
		t.Fatalf("opened with %d messages (first %v), want the latest %d", len(s.items), s.first, pageSize)
	}

	// A page that fails: the room isn't left loading, and the next scroll asks again.
	s.loading = true
	d.send(pageLoaded{room.ID, api.Older, nil, errors.New("connection reset")})
	if s.loading {
		t.Fatal("still loading after a failed page")
	}
	d.until("Couldn't load messages: connection reset")

	// pgup to the start. Whenever the window's top is drawn, a page must already be on its way.
	for presses := 0; !s.first; presses++ {
		if presses > 100 {
			t.Fatalf("never reached the start; %d messages loaded", len(s.items))
		}
		d.key(tea.KeyPgUp, 0)
		screen := ansi.Strip(d.app.View().Content)
		if s.atTop && !s.first && !s.loading {
			t.Fatalf("the window's top is on screen and nothing is loading (%d messages):\n%s", len(s.items), screen)
		}
		if s.loading {
			if !strings.Contains(screen, "loading…") {
				t.Fatalf("a page is loading and the screen doesn't say so:\n%s", screen)
			}
			before := len(s.items)
			deadline := time.After(10 * time.Second)
			for s.loading {
				select {
				case m := <-d.msgs:
					d.send(m)
				case <-deadline:
					t.Fatal("the older page never came")
				}
			}
			if len(s.items) <= before && !s.first {
				t.Fatalf("a page came with nothing older: %d messages", len(s.items))
			}
		}
	}
	d.keys("g") // the last page went in above what is on screen
	screen := d.until("the start of the room")
	if !strings.Contains(screen, "msg 000") {
		t.Errorf("the start without the first message:\n%s", screen)
	}
	if len(s.items) != n {
		t.Errorf("%d messages loaded, want %d", len(s.items), n)
	}
}

// A room with unread messages opens at the first of them, the "New" line near the top, and stays unread until its
// bottom is seen: fewer than the server counts (the page has them) and more ("100+": the server says where).
func TestOpensAtNew(t *testing.T) {
	base := os.Getenv("CHIRKLE_TEST_SERVER")
	if base == "" {
		t.Skip("CHIRKLE_TEST_SERVER not set")
	}
	for _, n := range []int{80, 150} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			t.Setenv("CHIRKLE_CONFIG", filepath.Join(t.TempDir(), "accounts.json"))
			ctx := context.Background()
			tag := fmt.Sprint(time.Now().UnixNano() % 1e9)
			bob, _ := api.New(base) // signed up first: all that follows is unread for him
			if _, err := bob.SignUp(ctx, api.SignUpInput{Name: "Bob" + tag, Email: "bob" + tag + "@example.com", Password: "correct horse"}); err != nil {
				t.Fatal(err)
			}
			ada, _ := api.New(base)
			if _, err := ada.SignUp(ctx, api.SignUpInput{Name: "Ada" + tag, Email: "ada" + tag + "@example.com", Password: "correct horse"}); err != nil {
				t.Fatal(err)
			}
			room, err := ada.CreateRoom(ctx, "new-"+tag, "public")
			if err != nil {
				t.Fatal(err)
			}
			for i := range n {
				if _, err := ada.Send(ctx, api.NewID(), room.ID, fmt.Sprintf("unread %03d", i), ""); err != nil {
					t.Fatal(err)
				}
			}

			site, _ := bob.Site(ctx)
			cfg, _ := config.Load()
			d := newDriver(t, New(bob, cfg, site))
			d.listed(room.ID)
			d.poll("the unread count", func() bool { return d.app.unread.Rooms[room.ID] > 0 })
			d.key('k', tea.ModCtrl)
			d.keys("new-" + tag)
			d.key(tea.KeyEnter, 0)
			screen := d.until("── New ──")
			s := d.app.rs(room.ID)
			d.while("loading…")
			screen = ansi.Strip(d.app.View().Content)
			if !strings.Contains(screen, "unread 000") {
				t.Errorf("the first unread message isn't on screen:\n%s", screen)
			}
			if strings.Contains(screen, fmt.Sprintf("unread %03d", n-1)) || s.offset == 0 && !s.newer {
				t.Errorf("opened at the bottom (offset %d):\n%s", s.offset, screen)
			}
			if i := strings.Index(screen, "── New ──"); i < 0 || strings.Count(screen[:i], "\n") > d.app.msgHeight()/2 {
				t.Errorf("the New line isn't near the top:\n%s", screen)
			}
			u, err := bob.Unread(ctx)
			if err != nil || u.Rooms[room.ID] == 0 {
				t.Errorf("marked read without the bottom seen: %+v %v", u.Rooms, err)
			}
		})
	}
}
