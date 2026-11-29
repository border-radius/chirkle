package ui

// README screenshots of the console client (docs/cli-dark.svg, docs/cli-light.svg), as scripts/screenshots.ts makes
// the web's: a throwaway server filled with the same made-up people and the same "design" room, then the real
// program (Bubble Tea's renderer, previews as iTerm2 pictures) run in the terminal emulator of e2e_test.go, and its
// screen drawn as SVG: text by cell (the viewer's own monospace and emoji fonts), lines and blocks as paths, and the
// preview as the picture itself.
//
//   npm run setup && npm run screenshots:cli
//   (or: cd cli && CHIRKLE_SCREENSHOTS=docs go test -count=1 -run TestScreenshots ./internal/ui, the folder from the repo's root)
//
// Skipped without CHIRKLE_SCREENSHOTS. It needs bin/chirkle-server (npm run setup) and starts its own server.

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/colorprofile"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/config"
	"github.com/border-radius/chirkle/cli/internal/preview"
)

const (
	shotCols, shotRows = 118, 40
	shotPassword       = "password-123"
)

type shotLine struct {
	by, text, tag, reply string
	ago                  int // minutes
	image                bool
	reactions            [][2]any // emoji, []string who
}

func react(emoji string, who ...string) [2]any { return [2]any{emoji, who} }

// The same room as scripts/screenshots.ts's DESIGN.
var shotDesign = []shotLine{
	{by: "maya", ago: 190, text: "Morning! The new onboarding mocks are up in Figma, would love eyes on them before Thursday"},
	{by: "leo", ago: 186, text: "On it after standup ☕"},
	{by: "priya", ago: 151, text: "Looked through them. The empty states are lovely, the illustrations really carry it", reactions: [][2]any{react("💜", "maya", "sam")}},
	{by: "sam", ago: 95, tag: "steps", text: "One thing: step 3 asks for notifications before people have seen a single message. Can we move it to after the first room?"},
	{by: "maya", ago: 88, reply: "steps", text: "Good call, that's the screen where everyone drops off anyway. Moving it."},
	{by: "alex", ago: 44, tag: "ship", text: "Nice work everyone. If the copy review is done by Wednesday we can ship this with 2.4"},
	{by: "yuki", ago: 39, reply: "ship", text: "Copy is done, just waiting on the German strings. Tracking here: https://example.com/i18n/onboarding"},
	{by: "maya", ago: 33, text: "Updated mocks with @sam_rivera's change are in. Last call for comments, @alex_morgan 🙌", reactions: [][2]any{react("👍", "leo", "sam", "yuki", "alex"), react("🎉", "priya")}},
	{by: "leo", ago: 21, text: "Took the dark theme for a spin on my phone last night. Contrast on the composer is much better now"},
	{by: "leo", ago: 20, image: true},
	{by: "amara", ago: 9, text: "That gradient 😍", reactions: [][2]any{react("🔥", "maya", "priya", "alex"), react("👀", "sam")}},
	{by: "priya", ago: 3, text: "Looks great to me. Ship it!"},
}

var shotRooms = []struct {
	name, visibility string
	unread           int
	lines            []shotLine
}{
	{"general", "public", 3, []shotLine{
		{by: "jonas", ago: 300, text: "Reminder: all-hands moved to 3pm today"},
		{by: "amara", ago: 95, text: "Lunch order is going in at 12:15, reply here if you want in"},
		{by: "sam", ago: 30, text: "@alex_morgan is your VPN acting up too?"},
		{by: "jonas", ago: 26, text: "Restarting it fixed it for me"},
		{by: "yuki", ago: 8, text: "Welcome aboard, Priya! 👋"},
	}},
	{"design", "public", 0, shotDesign},
	{"release-2.4", "public", 7, func() []shotLine {
		var out []shotLine
		for i, t := range []string{"Release branch is cut", "CI is green on all three browsers", "Changelog draft is up", "Staging deploy done",
			"Smoke tests pass on staging", "Tagging rc1", "Release notes are ready for review"} {
			out = append(out, shotLine{by: []string{"jonas", "leo", "sam"}[i%3], ago: 70 - i*9, text: t})
		}
		return out
	}()},
	{"announcements", "open", 0, []shotLine{{by: "alex", ago: 60 * 26, text: "We're hiring! Two frontend roles are open, details on the careers page."}}},
	{"random", "public", 0, []shotLine{
		{by: "amara", ago: 60 * 5, text: "Who took the last oat milk"},
		{by: "leo", ago: 60 * 4, text: "It was like that when I got here"},
	}},
	{"support", "public", 1, []shotLine{{by: "yuki", ago: 52, text: "@alex_morgan ticket queue is down to zero 🎉"}}},
}

var shotPeople = [][2]string{
	{"alex", "Alex Morgan"}, {"maya", "Maya Chen"}, {"leo", "Leo Fischer"}, {"amara", "Amara Okafor"},
	{"sam", "Sam Rivera"}, {"yuki", "Yuki Tanaka"}, {"priya", "Priya Nair"}, {"jonas", "Jonas Berg"},
}

func TestScreenshots(t *testing.T) {
	out := os.Getenv("CHIRKLE_SCREENSHOTS")
	if out == "" {
		t.Skip("CHIRKLE_SCREENSHOTS not set (the folder to write the README's screenshots to)")
	}
	if !filepath.IsAbs(out) {
		root, _ := filepath.Abs("../../..")
		out = filepath.Join(root, out) // from the repo's root (go test runs in the package's folder)
	}
	t.Setenv("CHIRKLE_CONFIG", filepath.Join(t.TempDir(), "accounts.json"))
	base, sql := shotServer(t)
	ctx := context.Background()
	now := time.Now()

	people := map[string]*api.Client{}
	ids := map[string]string{}
	for _, p := range shotPeople {
		c, _ := api.New(base)
		u, err := c.SignUp(ctx, api.SignUpInput{Name: p[1], Email: p[0] + "@example.com", Password: shotPassword})
		if err != nil {
			t.Fatal(err)
		}
		people[p[0]], ids[p[0]] = c, u.ID
	}
	photo := filepath.Join(t.TempDir(), "dusk.png")
	if err := os.WriteFile(photo, duskPNG(1200, 800), 0o644); err != nil {
		t.Fatal(err)
	}
	pb := func(at time.Time) string { return at.UTC().Format("2006-01-02 15:04:05.000Z") }
	var stmts []map[string]any
	stmt := func(q string, p map[string]any) { stmts = append(stmts, map[string]any{"sql": q, "params": p}) }
	ago := func(m int) time.Time { return now.Add(-time.Duration(m) * time.Minute) }

	post := func(room string, lines []shotLine) {
		tags := map[string]string{}
		for _, l := range lines {
			id := api.NewID()
			var err error
			if l.image {
				_, err = people[l.by].SendFiles(ctx, id, room, l.text, tags[l.reply], []string{photo})
			} else {
				_, err = people[l.by].Send(ctx, id, room, l.text, tags[l.reply])
			}
			if err != nil {
				t.Fatal(err)
			}
			for _, r := range l.reactions {
				for _, who := range r[1].([]string) {
					if _, err := people[who].React(ctx, id, r[0].(string), true); err != nil {
						t.Fatal(err)
					}
				}
			}
			if l.tag != "" {
				tags[l.tag] = id
			}
			stmt("UPDATE messages SET created = {:at}, updated = {:at} WHERE id = {:id}", map[string]any{"id": id, "at": pb(ago(l.ago))})
		}
	}
	type read struct {
		room string
		at   time.Time
	}
	var reads []read

	for _, r := range shotRooms {
		room, err := people["alex"].CreateRoom(ctx, r.name, r.visibility)
		if err != nil {
			t.Fatal(err)
		}
		stmt("UPDATE rooms SET created = {:at}, updated = {:at} WHERE id = {:id}", map[string]any{"id": room.ID, "at": pb(ago(3 * 24 * 60))})
		post(room.ID, r.lines)
		at := ago(4 * 24 * 60)
		if last := len(r.lines) - r.unread - 1; last >= 0 {
			at = ago(r.lines[last].ago)
		}
		reads = append(reads, read{room.ID, at})
	}
	for _, dm := range []struct {
		with  string
		lines []shotLine
	}{
		{"sam", []shotLine{{by: "sam", ago: 140, text: "Got a minute later for the roadmap?"}, {by: "alex", ago: 135, text: "Sure, after 2"}}},
		{"maya", []shotLine{{by: "maya", ago: 20, text: "Sent you the deck"}}},
	} {
		room, err := people["alex"].OpenDM(ctx, ids[dm.with])
		if err != nil {
			t.Fatal(err)
		}
		post(room.ID, dm.lines)
		reads = append(reads, read{room.ID, now})
	}
	stmt("UPDATE users SET created = {:at}, updated = {:at}", map[string]any{"at": pb(ago(7 * 24 * 60))})
	stmt("UPDATE rooms SET last_message_at = COALESCE((SELECT MAX(created) FROM messages m WHERE m.room = rooms.id), created)", nil)
	stmt("DELETE FROM room_reads WHERE user = {:me}", map[string]any{"me": ids["alex"]})
	for _, r := range reads {
		stmt("INSERT INTO room_reads (id, user, room, last_read_at) VALUES ({:id}, {:me}, {:room}, {:at})",
			map[string]any{"id": api.NewID(), "me": ids["alex"], "room": r.room, "at": pb(r.at)})
	}
	sql(stmts)

	for _, th := range []shotTheme{shotDark, shotLight} {
		t.Run(th.name, func(t *testing.T) {
			svg := shoot(t, people["alex"], th)
			path := filepath.Join(out, "cli-"+th.name+".svg")
			if err := os.WriteFile(path, []byte(svg), 0o644); err != nil {
				t.Fatal(err)
			}
			t.Logf("%s: %d KB", path, len(svg)>>10)
		})
	}
}

// shoot runs the program as Alex in the emulator and draws its screen.
func shoot(t *testing.T, alex *api.Client, th shotTheme) string {
	t.Setenv("CHIRKLE_IMAGES", "iterm2")
	ctx := context.Background()
	c := alex
	cfg, _ := config.Load()
	site, _ := c.Site(ctx)
	app := New(c, cfg, site)
	null, _ := os.Open(os.DevNull)
	defer null.Close()
	e := &e2e{t: t, mode: preview.ITerm2, ft: newFakeTerm(shotCols, shotRows), rec: &recorder{app: app}, w: shotCols, h: shotRows}
	e.gfx = preview.NewGfxTo(null, e.ft)
	app.SetGfx(e.gfx)
	e.p = tea.NewProgram(e.rec, tea.WithInput(nil), tea.WithOutput(e.gfx), tea.WithWindowSize(shotCols, shotRows),
		tea.WithColorProfile(colorprofile.TrueColor), tea.WithoutSignals())
	done := make(chan struct{})
	go func() { e.p.Run(); close(done) }()
	defer func() { e.p.Quit(); <-done }()
	e.p.Send(tea.ModeReportMsg{Mode: ansi.ModeUnicodeCore, Value: ansi.ModeSet})
	e.p.Send(tea.BackgroundColorMsg{Color: th.bg})
	e.settle()
	e.key('k', tea.ModCtrl)
	e.keys("design")
	e.key(tea.KeyEnter, 0)
	e.settle()
	e.key(tea.KeyEscape, 0) // the messages focused, the last one selected
	for range 40 {
		e.settle()
		if _, place := e.gfx.Placements(); len(place) > 0 {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	e.check("the screenshot")
	return e.svg(th)
}

// ── the server ────────────────────────────────────────────────────────────────────────────────────────────────

const shotSuperuser, shotSuperPassword = "admin@test.local", "test-password-123"

// shotServer starts bin/chirkle-server on a free port with a copy of pb_hooks plus tests/support/pocketbase.ts's
// test-only SQL route (never deployed), rate limits off; sql runs statements through it in one transaction.
func shotServer(t *testing.T) (string, func([]map[string]any)) {
	root, _ := filepath.Abs("../../..")
	bin := filepath.Join(root, "bin", "chirkle-server")
	if _, err := os.Stat(bin); err != nil {
		t.Fatalf("%s: run npm run setup first", bin)
	}
	tmp := t.TempDir()
	hooks := filepath.Join(tmp, "pb_hooks")
	if err := os.CopyFS(hooks, os.DirFS(filepath.Join(root, "pb_hooks"))); err != nil {
		t.Fatal(err)
	}
	route := `routerAdd("POST", "/api/test/sql", (e) => {
  const { statements } = e.requestInfo().body;
  e.app.runInTransaction((tx) => { for (const s of statements) tx.db().newQuery(s.sql).bind(s.params || {}).execute(); });
  return e.noContent(204);
}, $apis.requireSuperuserAuth());
`
	if err := os.WriteFile(filepath.Join(hooks, "test_fixtures.pb.js"), []byte(route), 0o644); err != nil {
		t.Fatal(err)
	}
	dirs := []string{"--dir=" + filepath.Join(tmp, "data"), "--migrationsDir=" + filepath.Join(root, "pb_migrations"), "--hooksDir=" + hooks, "--automigrate=false"}
	if b, err := exec.Command(bin, append([]string{"superuser", "upsert", shotSuperuser, shotSuperPassword}, dirs...)...).CombinedOutput(); err != nil {
		t.Fatalf("superuser: %v %s", err, b)
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := l.Addr().(*net.TCPAddr).Port
	l.Close()
	base := fmt.Sprintf("http://127.0.0.1:%d", port)
	cmd := exec.Command(bin, append([]string{"serve", "--http=127.0.0.1:" + fmt.Sprint(port), "--publicDir=" + filepath.Join(tmp, "public"), "--hooksWatch=false"}, dirs...)...)
	cmd.Env = append(os.Environ(), "LINK_PREVIEWS=off", "MEDIA_CRON=off", "STATS_CRON=off", "ACCOUNT_CRON=off")
	var log bytes.Buffer
	cmd.Stdout, cmd.Stderr = &log, &log
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cmd.Process.Kill(); cmd.Wait() })
	for i := 0; ; i++ {
		if res, err := http.Get(base + "/api/health"); err == nil && res.StatusCode == 200 {
			res.Body.Close()
			break
		}
		if i > 300 {
			t.Fatalf("the server didn't start:\n%s", log.String())
		}
		time.Sleep(50 * time.Millisecond)
	}
	call := func(method, path, token string, body any) {
		b, _ := json.Marshal(body)
		req, _ := http.NewRequest(method, base+path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if res.StatusCode >= 300 {
			var msg bytes.Buffer
			msg.ReadFrom(res.Body)
			t.Fatalf("%s %s: %s %s", method, path, res.Status, msg.String())
		}
	}
	b, _ := json.Marshal(map[string]string{"identity": shotSuperuser, "password": shotSuperPassword})
	res, err := http.Post(base+"/api/collections/_superusers/auth-with-password", "application/json", bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	var auth struct{ Token string }
	json.NewDecoder(res.Body).Decode(&auth)
	res.Body.Close()
	call("PATCH", "/api/settings", auth.Token, map[string]any{"rateLimits": map[string]any{"enabled": false}})
	return base, func(stmts []map[string]any) {
		call("POST", "/api/test/sql", auth.Token, map[string]any{"statements": stmts})
	}
}

// duskPNG is scripts/screenshots.ts's photo: a dusk sky, a sun and three ridges.
func duskPNG(w, h int) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	sky := []color.NRGBA{{0x2b, 0x10, 0x55, 255}, {0xd4, 0x41, 0x8e, 255}, {0xff, 0xb3, 0x6b, 255}}
	lerp := func(a, b color.NRGBA, f float64) color.NRGBA {
		m := func(x, y uint8) uint8 { return uint8(float64(x) + (float64(y)-float64(x))*f) }
		return color.NRGBA{m(a.R, b.R), m(a.G, b.G), m(a.B, b.B), 255}
	}
	ridge := func(pts [][2]float64, x float64) float64 { // the ridge's height at x
		for i := 1; i < len(pts); i++ {
			if x <= pts[i][0] {
				f := (x - pts[i-1][0]) / (pts[i][0] - pts[i-1][0])
				return pts[i-1][1] + (pts[i][1]-pts[i-1][1])*f
			}
		}
		return pts[len(pts)-1][1]
	}
	ridges := []struct {
		pts [][2]float64
		c   color.NRGBA
	}{
		{[][2]float64{{0, 560}, {180, 400}, {320, 500}, {470, 330}, {640, 520}, {780, 420}, {940, 540}, {1080, 380}, {1200, 470}}, color.NRGBA{0x5b, 0x2a, 0x6e, 255}},
		{[][2]float64{{0, 640}, {150, 540}, {300, 610}, {460, 500}, {620, 630}, {800, 540}, {980, 650}, {1200, 560}}, color.NRGBA{0x3a, 0x1a, 0x52, 255}},
		{[][2]float64{{0, 720}, {200, 650}, {420, 710}, {640, 640}, {860, 720}, {1060, 660}, {1200, 700}}, color.NRGBA{0x1f, 0x0f, 0x33, 255}},
	}
	sx, sy := float64(w)/1200, float64(h)/800
	for y := range h {
		fy := float64(y) / float64(h-1)
		var c color.NRGBA
		if fy < .55 {
			c = lerp(sky[0], sky[1], fy/.55)
		} else {
			c = lerp(sky[1], sky[2], (fy-.55)/.45)
		}
		for x := range w {
			px, py := float64(x)/sx, float64(y)/sy
			p := c
			if d := math.Hypot(px-760, py-470) / 170; d < 1 { // the sun, fading out at its edge
				sun := lerp(color.NRGBA{0xff, 0xf6, 0xd5, 255}, color.NRGBA{0xff, 0xd3, 0x8a, 255}, min(1, d/.6))
				a := 1.0
				if d > .6 {
					a = 1 - (d-.6)/.4
				}
				p = lerp(p, sun, a)
			}
			for _, r := range ridges {
				if py >= ridge(r.pts, px) {
					p = r.c
				}
			}
			img.SetNRGBA(x, y, p)
		}
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

// ── the SVG ───────────────────────────────────────────────────────────────────────────────────────────────────

type shotTheme struct {
	name           string
	bg, fg, chrome color.NRGBA
}

var (
	shotDark  = shotTheme{"dark", color.NRGBA{0x16, 0x17, 0x1d, 255}, color.NRGBA{0xd6, 0xd8, 0xe0, 255}, color.NRGBA{0x24, 0x25, 0x2d, 255}}
	shotLight = shotTheme{"light", color.NRGBA{0xfb, 0xfb, 0xfd, 255}, color.NRGBA{0x24, 0x29, 0x2f, 255}, color.NRGBA{0xe9, 0xea, 0xee, 255}}
)

const (
	cellW, cellH = 8.4, 18.0
	fontSize     = 14.0
	padX, padTop = 14.0, 40.0 // the window's margin; the title bar above
	padBottom    = 14.0
)

func hexOf(c color.NRGBA) string { return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B) }

func mix(a, b color.NRGBA, f float64) color.NRGBA {
	m := func(x, y uint8) uint8 { return uint8(math.Round(float64(x)*(1-f) + float64(y)*f)) }
	return color.NRGBA{m(a.R, b.R), m(a.G, b.G), m(a.B, b.B), 255}
}

func xmlEscape(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;").Replace(s)
}

// cellColors is a cell's foreground and background in this theme (the terminal's own where it has none).
func cellColors(c *uv.Cell, th shotTheme) (fg, bg color.NRGBA) {
	fg, bg = th.fg, th.bg
	if c.Style.Fg != nil {
		fg = rgbaOf(c.Style.Fg)
	}
	if c.Style.Bg != nil {
		bg = rgbaOf(c.Style.Bg)
	}
	if c.Style.Attrs&uv.AttrReverse != 0 {
		fg, bg = bg, fg
	}
	if c.Style.Attrs&uv.AttrFaint != 0 {
		fg = mix(fg, bg, .45)
	}
	return fg, bg
}

// boxPath is a line-drawing or block character as a path in its cell (x, y its top left), "" for anything else.
func boxPath(r string, x, y float64) (d string, fill bool) {
	w, h := cellW, cellH
	cx, cy := x+w/2, y+h/2
	switch r {
	case "│", "┃":
		return fmt.Sprintf("M%.1f %.1fV%.1f", cx, y, y+h), false
	case "─", "━":
		return fmt.Sprintf("M%.1f %.1fH%.1f", x, cy, x+w), false
	case "╭":
		return fmt.Sprintf("M%.1f %.1fV%.1fQ%.1f %.1f %.1f %.1fH%.1f", cx, y+h, cy+4, cx, cy, cx+4, cy, x+w), false
	case "╮":
		return fmt.Sprintf("M%.1f %.1fH%.1fQ%.1f %.1f %.1f %.1fV%.1f", x, cy, cx-4, cx, cy, cx, cy+4, y+h), false
	case "╰":
		return fmt.Sprintf("M%.1f %.1fV%.1fQ%.1f %.1f %.1f %.1fH%.1f", cx, y, cy-4, cx, cy, cx+4, cy, x+w), false
	case "╯":
		return fmt.Sprintf("M%.1f %.1fH%.1fQ%.1f %.1f %.1f %.1fV%.1f", x, cy, cx-4, cx, cy, cx, cy-4, y), false
	case "┌":
		return fmt.Sprintf("M%.1f %.1fV%.1fH%.1f", cx, y+h, cy, x+w), false
	case "┐":
		return fmt.Sprintf("M%.1f %.1fH%.1fV%.1f", x, cy, cx, y+h), false
	case "└":
		return fmt.Sprintf("M%.1f %.1fV%.1fH%.1f", cx, y, cy, x+w), false
	case "┘":
		return fmt.Sprintf("M%.1f %.1fH%.1fV%.1f", x, cy, cx, y), false
	case "├":
		return fmt.Sprintf("M%.1f %.1fV%.1fM%.1f %.1fH%.1f", cx, y, y+h, cx, cy, x+w), false
	case "┤":
		return fmt.Sprintf("M%.1f %.1fV%.1fM%.1f %.1fH%.1f", cx, y, y+h, x, cy, cx), false
	case "▏":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", x, y, w/8, h, -w/8), true
	case "▎":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", x, y, w/4, h, -w/4), true
	case "▌":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", x, y, w/2, h, -w/2), true
	case "▐":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", cx, y, w/2, h, -w/2), true
	case "█":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", x, y, w, h, -w), true
	case "▀":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", x, y, w, h/2, -w), true
	case "▄":
		return fmt.Sprintf("M%.1f %.1fh%.1fv%.1fh%.1fz", x, cy, w, h/2, -w), true
	}
	return "", false
}

// svg draws the screen and the pictures on it.
func (e *e2e) svg(th shotTheme) string {
	// What the app drew (the frame, as the renderer has it), which e.check found on the emulator's screen.
	scr := uv.NewScreenBuffer(e.w, e.h)
	scr.Method = ansi.GraphemeWidth
	uv.NewStyledString(e.rec.frame()).Draw(scr, scr.Bounds())
	cellAt := func(x, y int) *uv.Cell { return scr.CellAt(x, y) }
	W := padX*2 + cellW*float64(e.w)
	H := padTop + cellH*float64(e.h) + padBottom
	var b strings.Builder
	fmt.Fprintf(&b, `<svg xmlns="http://www.w3.org/2000/svg" width="%.0f" height="%.0f" viewBox="0 0 %.0f %.0f">`+"\n", W, H, W, H)
	fmt.Fprintf(&b, `<style>text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"DejaVu Sans Mono","Liberation Mono",monospace;font-size:%.0fpx;white-space:pre}.b{font-weight:bold}.i{font-style:italic}.u{text-decoration:underline}</style>`+"\n", fontSize)
	fmt.Fprintf(&b, `<rect width="%.0f" height="%.0f" rx="10" fill="%s"/>`+"\n", W, H, hexOf(th.bg))
	fmt.Fprintf(&b, `<path d="M0 10a10 10 0 0 1 10-10H%.0fa10 10 0 0 1 10 10V28H0z" fill="%s"/>`+"\n", W-10, hexOf(th.chrome))
	for i, c := range []string{"#ff5f57", "#febc2e", "#28c840"} {
		fmt.Fprintf(&b, `<circle cx="%d" cy="14" r="6" fill="%s"/>`, 20+i*20, c)
	}
	fmt.Fprintf(&b, "\n"+`<text x="%.0f" y="19" text-anchor="middle" fill="%s" style="font-size:12px">chirk</text>`+"\n", W/2, hexOf(mix(th.fg, th.chrome, .4)))

	X := func(x int) float64 { return padX + float64(x)*cellW }
	Y := func(y int) float64 { return padTop + float64(y)*cellH }
	// Backgrounds, in runs.
	for y := range e.h {
		for x := 0; x < e.w; {
			c := cellAt(x, y)
			if c == nil {
				x++
				continue
			}
			_, bg := cellColors(c, th)
			n := 1
			for x+n < e.w {
				c2 := cellAt(x+n, y)
				if c2 == nil {
					break
				}
				if _, bg2 := cellColors(c2, th); bg2 != bg {
					break
				}
				n++
			}
			if bg != th.bg {
				fmt.Fprintf(&b, `<rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="%s"/>`+"\n", X(x), Y(y), float64(n)*cellW+.3, cellH+.3, hexOf(bg))
			}
			x += n
		}
	}
	// Lines and blocks, then text in runs of one style, each character at its cell.
	for y := range e.h {
		type run struct {
			fg    color.NRGBA
			class string
			xs    []string
			text  strings.Builder
		}
		var cur *run
		flush := func() {
			if cur != nil && cur.text.Len() > 0 {
				cls := ""
				if cur.class != "" {
					cls = ` class="` + strings.TrimSpace(cur.class) + `"`
				}
				fmt.Fprintf(&b, `<text x="%s" y="%.1f" fill="%s"%s>%s</text>`+"\n", strings.Join(cur.xs, " "), Y(y)+cellH*.73, hexOf(cur.fg), cls, xmlEscape(cur.text.String()))
			}
			cur = nil
		}
		for x := range e.w {
			c := cellAt(x, y)
			if c == nil || c.Content == "" || c.Content == " " || c.Content == "⠀" {
				continue
			}
			fg, _ := cellColors(c, th)
			if d, fill := boxPath(c.Content, X(x), Y(y)); d != "" {
				if fill {
					fmt.Fprintf(&b, `<path d="%s" fill="%s"/>`+"\n", d, hexOf(fg))
				} else {
					fmt.Fprintf(&b, `<path d="%s" stroke="%s" stroke-width="1.2" fill="none"/>`+"\n", d, hexOf(fg))
				}
				continue
			}
			class := ""
			if c.Style.Attrs&uv.AttrBold != 0 {
				class += " b"
			}
			if c.Style.Attrs&uv.AttrItalic != 0 {
				class += " i"
			}
			if c.Style.Underline != 0 {
				class += " u"
			}
			if cur == nil || cur.fg != fg || cur.class != class {
				flush()
				cur = &run{fg: fg, class: class}
			}
			// One x per character: a cluster (an emoji with its selector) is drawn from its cell; the rest of it
			// follows at no width of its own.
			for i, r := range c.Content {
				cur.text.WriteRune(r)
				if i == 0 {
					cur.xs = append(cur.xs, fmt.Sprintf("%.1f", X(x)))
				} else {
					cur.xs = append(cur.xs, fmt.Sprintf("%.1f", X(x)+cellW*float64(max(1, c.Width))))
				}
			}
		}
		flush()
	}
	// The pictures where they are placed (the rows shown of each).
	slots, place := e.gfx.Placements()
	for _, p := range place {
		s := slots[p.Slot]
		var pb bytes.Buffer
		png.Encode(&pb, s.Img)
		x, y := X(p.X), Y(p.Y)
		w, h := cellW*float64(s.Cols), cellH*float64(s.Rows)
		fmt.Fprintf(&b, `<svg x="%.1f" y="%.1f" width="%.1f" height="%.1f" viewBox="0 %.1f %.1f %.1f"><image width="%.1f" height="%.1f" preserveAspectRatio="none" href="data:image/png;base64,%s"/></svg>`+"\n",
			x, y, w, cellH*float64(p.R1-p.R0), cellH*float64(p.R0), w, cellH*float64(p.R1-p.R0), w, h, base64.StdEncoding.EncodeToString(pb.Bytes()))
	}
	b.WriteString("</svg>\n")
	return b.String()
}
