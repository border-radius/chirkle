package ui

// The whole program in a terminal, for previews (docs/CLI.md §6): Bubble Tea's real renderer writes, through
// preview.Gfx, into a terminal emulator (charmbracelet/x/vt), with a model of how a terminal keeps pictures on top:
// a Sixel or iTerm2 picture covers cells, and any write to one of those cells (even of the same character) takes
// that part of it away, while scrolling moves it with the text. The picture's cells are marked in the emulator with
// sentinels before each write, so whether a write reached them, or moved them, is read off the emulator after.
// Kitty's commands are interpreted (send, place, delete). After every step, once the output is quiet, the screen is
// checked: its text is the frame's, cell for cell; each preview is drawn, where it is reserved, in the colour of the
// picture named on the line above it; no picture is left anywhere else, whole or in part.

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/colorprofile"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/ansi/kitty"
	"github.com/charmbracelet/x/ansi/sixel"
	"github.com/charmbracelet/x/vt"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/config"
	"github.com/border-radius/chirkle/cli/internal/preview"
)

// ── the terminal ──────────────────────────────────────────────────────────────────────────────────────────────

type picture struct {
	seq        string // what was written: its identity
	x, y       int    // where it was painted (moves with scrolling)
	cols, rows int    // the cells it covers
}

type owned struct {
	pic    *picture
	dx, dy int
	under  uv.Cell // the cell beneath
}

type fakeTerm struct {
	mu           sync.Mutex
	emu          *vt.Emulator
	w, h         int
	cellW, cellH int
	cells        map[rune]*owned // sentinel → a picture's cell
	at           map[[2]int]rune // where each sentinel is
	next         rune
	last         time.Time
	writes       int
	paints       int // Sixel and iTerm2 pictures painted
	logging      bool
	log          []string // while logging: what was written, without the pictures' data

	// kitty
	kData   map[int]string // id → base64 sent (a=t, all chunks)
	kOpen   map[int]bool   // a chunked send under way
	kOpenID int
	kPlaced map[int][2]int // id → cols, rows (a=p,U=1)
	kErrs   []string
}

func newFakeTerm(w, h int) *fakeTerm {
	ft := &fakeTerm{emu: vt.NewEmulator(w, h), w: w, h: h, cells: map[rune]*owned{}, at: map[[2]int]rune{},
		next: 0x100000, kData: map[int]string{}, kOpen: map[int]bool{}, kPlaced: map[int][2]int{}}
	go io.Copy(io.Discard, ft.emu) // the emulator's answers to queries
	return ft
}

var (
	paintRe   = regexp.MustCompile(`\x1b7\x1b\[(\d+);(\d+)H(\x1bP[^\x1b]*\x1b\\|\x1b\]1337;[^\x07]*\x07)\x1b8`)
	apcRe     = regexp.MustCompile(`\x1b_G([^;\x1b]*)(?:;([^\x1b]*))?\x1b\\`)
	rasterRe  = regexp.MustCompile(`^"1;1;(\d+);(\d+)`)
	itermWHRe = regexp.MustCompile(`width=(\d+);height=(\d+)`)
	irmRe     = regexp.MustCompile(`\x1b\[4h((?:[^\x1b]|\x1b\[[0-9;:]*m)*)\x1b\[4l`)
)

func (ft *fakeTerm) Write(b []byte) (int, error) {
	ft.mu.Lock()
	defer ft.mu.Unlock()
	ft.last = time.Now()
	ft.writes++
	if d := os.Getenv("CHIRKLE_E2E_DUMP"); d != "" {
		if f, err := os.OpenFile(d, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			f.Write(b)
			f.Close()
		}
	}
	s := string(b)
	if ft.logging {
		ft.log = append(ft.log, paintRe.ReplaceAllString(s, "<picture at $1;$2>"))
	}
	for _, m := range apcRe.FindAllStringSubmatch(s, -1) {
		ft.kittyCmd(m[1], m[2])
	}
	// The text (everything but the pictures) goes to the emulator, the picture cells marked; then the pictures.
	ft.mark()
	// The output isn't a raw tty here (its Fd is /dev/null), so the renderer counts on the tty turning \n into
	// \r\n (ONLCR), as a cooked one does.
	// The emulator ignores insert mode (IRM), which the renderer sets to insert a few characters: as many blanks
	// inserted (ICH) before them do the same.
	b = irmRe.ReplaceAllFunc(b, func(m []byte) []byte {
		in := irmRe.FindSubmatch(m)[1]
		return append([]byte(fmt.Sprintf("\x1b[%d@", ansi.GraphemeWidth.StringWidth(string(in)))), in...)
	})
	ft.emu.Write(bytes.ReplaceAll(b, []byte("\n"), []byte("\r\n")))
	ft.unmark()
	for _, m := range paintRe.FindAllStringSubmatch(s, -1) {
		y, _ := strconv.Atoi(m[1])
		x, _ := strconv.Atoi(m[2])
		ft.paint(x-1, y-1, m[3])
	}
	return len(b), nil
}

func (ft *fakeTerm) WriteString(s string) (int, error) { return ft.Write([]byte(s)) }

// mark puts each picture cell's sentinel in the emulator.
func (ft *fakeTerm) mark() {
	for pos, r := range ft.at {
		c := ft.emu.CellAt(pos[0], pos[1])
		if c == nil {
			continue
		}
		ft.emu.SetCell(pos[0], pos[1], &uv.Cell{Content: string(r), Width: 1, Style: c.Style})
	}
}

// unmark finds the sentinels after a write: where one is gone the cell was written, so that part of the picture
// is gone; where one moved, so did the picture (scrolling). The cells beneath are put back.
func (ft *fakeTerm) unmark() {
	found := map[rune][2]int{}
	for y := range ft.h {
		for x := range ft.w {
			c := ft.emu.CellAt(x, y)
			if c == nil {
				continue
			}
			for _, r := range c.Content {
				if _, ok := ft.cells[r]; ok {
					found[r] = [2]int{x, y}
				}
			}
		}
	}
	ft.at = map[[2]int]rune{}
	for r, o := range ft.cells {
		pos, ok := found[r]
		if !ok {
			delete(ft.cells, r)
			continue
		}
		ft.at[pos] = r
		u := o.under
		ft.emu.SetCell(pos[0], pos[1], &u)
	}
}

func (ft *fakeTerm) paint(x, y int, seq string) {
	var cols, rows int
	if p, ok := strings.CutPrefix(seq, "\x1bP0;1q"); ok {
		m := rasterRe.FindStringSubmatch(p)
		if m == nil || ft.cellW == 0 {
			return
		}
		w, _ := strconv.Atoi(m[1])
		h, _ := strconv.Atoi(m[2])
		cols, rows = (w+ft.cellW-1)/ft.cellW, (h+ft.cellH-1)/ft.cellH
	} else if m := itermWHRe.FindStringSubmatch(seq); m != nil {
		cols, _ = strconv.Atoi(m[1])
		rows, _ = strconv.Atoi(m[2])
	}
	ft.paints++
	pic := &picture{seq: seq, x: x, y: y, cols: cols, rows: rows}
	for dy := range rows {
		for dx := range cols {
			px, py := x+dx, y+dy
			if px >= ft.w || py >= ft.h {
				continue
			}
			if old, ok := ft.at[[2]int{px, py}]; ok {
				delete(ft.cells, old)
			}
			r := ft.next
			ft.next++
			c := ft.emu.CellAt(px, py)
			ft.cells[r] = &owned{pic: pic, dx: dx, dy: dy, under: *c}
			ft.at[[2]int{px, py}] = r
		}
	}
}

func (ft *fakeTerm) kittyCmd(opts, payload string) {
	kv := map[string]string{}
	for _, p := range strings.Split(opts, ",") {
		k, v, _ := strings.Cut(p, "=")
		kv[k] = v
	}
	id, _ := strconv.Atoi(kv["i"])
	switch {
	case kv["a"] == "t":
		ft.kData[id] = payload
		ft.kOpenID = id
		ft.kOpen[id] = kv["m"] == "1"
		delete(ft.kPlaced, id)
	case kv["a"] == "" && kv["m"] != "": // a following chunk
		ft.kData[ft.kOpenID] += payload
		ft.kOpen[ft.kOpenID] = kv["m"] == "1"
	case kv["a"] == "p":
		if _, ok := ft.kData[id]; !ok {
			ft.kErrs = append(ft.kErrs, fmt.Sprintf("placed %d before it was sent", id))
		}
		c, _ := strconv.Atoi(kv["c"])
		r, _ := strconv.Atoi(kv["r"])
		ft.kPlaced[id] = [2]int{c, r}
	case kv["a"] == "d":
		delete(ft.kData, id)
		delete(ft.kPlaced, id)
	}
}

func (ft *fakeTerm) quietFor() time.Duration {
	ft.mu.Lock()
	defer ft.mu.Unlock()
	return time.Since(ft.last)
}

// ── the program ───────────────────────────────────────────────────────────────────────────────────────────────

// recorder keeps the last frame View made: what the renderer is drawing.
type recorder struct {
	app  *App
	mu   sync.Mutex
	last string
}

func (r *recorder) Init() tea.Cmd { return r.app.Init() }
func (r *recorder) Update(m tea.Msg) (tea.Model, tea.Cmd) {
	_, c := r.app.Update(m)
	return r, c
}
func (r *recorder) View() tea.View {
	v := r.app.View()
	r.mu.Lock()
	r.last = v.Content
	r.mu.Unlock()
	return v
}
func (r *recorder) frame() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.last
}

type e2e struct {
	t     *testing.T
	mode  preview.Mode
	ft    *fakeTerm
	rec   *recorder
	gfx   *preview.Gfx
	p     *tea.Program
	color map[string]color.NRGBA // file name → its colour
	w, h  int
}

func (e *e2e) key(code rune, mod tea.KeyMod) { e.p.Send(tea.KeyPressMsg{Code: code, Mod: mod}) }
func (e *e2e) keys(s string) {
	for _, r := range s {
		e.p.Send(tea.KeyPressMsg{Code: r, Text: string(r)})
	}
}

// settle waits for the output to be quiet.
func (e *e2e) settle() {
	time.Sleep(60 * time.Millisecond)
	deadline := time.Now().Add(5 * time.Second)
	for e.ft.quietFor() < 250*time.Millisecond && time.Now().Before(deadline) {
		time.Sleep(30 * time.Millisecond)
	}
}

func (e *e2e) resize(w, h int) {
	e.ft.mu.Lock()
	e.ft.emu.Resize(w, h)
	e.ft.w, e.ft.h = w, h
	e.ft.mu.Unlock()
	e.w, e.h = w, h
	e.p.Send(tea.WindowSizeMsg{Width: w, Height: h})
}

// check settles, then checks the screen, again for a while if it fails (a picture may still be coming).
func (e *e2e) check(step string) {
	e.t.Helper()
	var errs []string
	for range 25 {
		e.settle()
		if errs = e.problems(); len(errs) == 0 {
			return
		}
		time.Sleep(150 * time.Millisecond)
	}
	if len(errs) > 8 {
		errs = append(errs[:8], fmt.Sprintf("… %d more", len(errs)-8))
	}
	if os.Getenv("CHIRKLE_E2E_DUMP") != "" {
		e.t.Fatalf("%s (%v): %s\nthe screen:\n%s", step, e.mode, strings.Join(errs, "\n  "), e.screenText())
	}
	e.t.Errorf("%s (%v): %s\nthe screen:\n%s", step, e.mode, strings.Join(errs, "\n  "), e.screenText())
}

func (e *e2e) screenText() string {
	e.ft.mu.Lock()
	defer e.ft.mu.Unlock()
	var b strings.Builder
	for y := range e.ft.h {
		for x := range e.ft.w {
			c := e.ft.emu.CellAt(x, y)
			if r, ok := e.ft.at[[2]int{x, y}]; ok {
				_ = r
				b.WriteString("▒")
				continue
			}
			if c == nil || c.Content == "" {
				continue
			}
			b.WriteString(c.Content)
		}
		b.WriteString("\n")
	}
	return b.String()
}

var imageLineRe = regexp.MustCompile(`\[image\] (\S+\.png)`)

func near(a, b color.NRGBA) bool {
	d := func(x, y uint8) float64 { return math.Abs(float64(x) - float64(y)) }
	return d(a.R, b.R) < 24 && d(a.G, b.G) < 24 && d(a.B, b.B) < 24
}

func rgbaOf(c color.Color) color.NRGBA {
	if c == nil {
		return color.NRGBA{}
	}
	return color.NRGBAModel.Convert(c).(color.NRGBA)
}

// problems is what is wrong with the screen now.
func (e *e2e) problems() []string {
	frame := e.rec.frame()
	e.ft.mu.Lock()
	defer e.ft.mu.Unlock()
	w, h := e.ft.w, e.ft.h
	want := uv.NewScreenBuffer(w, h)
	want.Method = ansi.GraphemeWidth
	uv.NewStyledString(frame).Draw(want, want.Bounds())
	var errs []string
	bad := func(f string, a ...any) { errs = append(errs, fmt.Sprintf(f, a...)) }

	isPic := func(c *uv.Cell) bool {
		if c == nil {
			return false
		}
		switch e.mode {
		case preview.Sixel, preview.ITerm2:
			return c.Content == "⠀"
		case preview.Kitty:
			return strings.HasPrefix(c.Content, string(kitty.Placeholder))
		}
		return c.Content == "▀" || c.Content == "▄"
	}
	// The name on the file's line above a preview's cell, from the frame.
	nameAbove := func(x, y int) string {
		for y0 := y; y0 >= 0; y0-- {
			if isPic(want.CellAt(x, y0)) {
				continue
			}
			var row strings.Builder
			for xx := range w {
				if c := want.CellAt(xx, y0); c != nil {
					row.WriteString(c.Content)
				}
			}
			ms := imageLineRe.FindAllStringSubmatch(row.String(), -1)
			if len(ms) == 0 {
				return ""
			}
			return ms[len(ms)-1][1]
		}
		return ""
	}

	// The text, cell for cell (the cells under pictures as they are beneath).
	for y := range h {
		for x := range w {
			wc, gc := want.CellAt(x, y), e.ft.emu.CellAt(x, y)
			if r, ok := e.ft.at[[2]int{x, y}]; ok {
				u := e.ft.cells[r].under
				gc = &u
			}
			if wc == nil || gc == nil {
				continue
			}
			if strings.ContainsFunc(gc.Content, func(r rune) bool { return r >= 0xF0000 && r < 0x100000 }) || strings.Contains(gc.Content, "\x00") {
				bad("a marker or sentinel on screen at %d,%d", x, y)
			}
			if wc.Content != gc.Content {
				bad("cell %d,%d is %q, the frame has %q", x, y, gc.Content, wc.Content)
				continue
			}
			if e.mode == preview.Blocks && isPic(wc) {
				name := nameAbove(x, y)
				if c, ok := e.color[name]; ok && !near(rgbaOf(gc.Style.Fg), c) {
					bad("half block %d,%d is %v, %s is %v", x, y, rgbaOf(gc.Style.Fg), name, c)
				}
			}
			if e.mode == preview.Kitty && isPic(wc) {
				if gc.Style.Fg != wc.Style.Fg {
					bad("placeholder %d,%d's colour (its id) is %v, the frame's %v", x, y, gc.Style.Fg, wc.Style.Fg)
				}
			}
		}
	}
	if len(errs) > 0 {
		return errs
	}

	switch e.mode {
	case preview.Kitty:
		errs = append(errs, e.ft.kErrs...)
		checked := map[int]bool{}
		for y := range h {
			for x := range w {
				c := e.ft.emu.CellAt(x, y)
				if !isPic(c) {
					continue
				}
				id := 0
				if ic, ok := c.Style.Fg.(ansi.IndexedColor); ok {
					id = int(ic)
				}
				rs := []rune(c.Content)
				if len(rs) < 3 {
					bad("placeholder %d,%d without its row and column", x, y)
					continue
				}
				row, col := diacriticIndex(rs[1]), diacriticIndex(rs[2])
				pl, ok := e.ft.kPlaced[id]
				if !ok || e.ft.kOpen[id] {
					bad("placeholder %d,%d names %d, not placed (or still being sent)", x, y, id)
					continue
				}
				if row >= pl[1] || col >= pl[0] {
					bad("placeholder %d,%d at %d,%d is outside %d's %v", x, y, col, row, id, pl)
				}
				if name := nameAbove(x, y); name != "" && !checked[id] {
					checked[id] = true
					got, err := centreOf(base64PNG(e.ft.kData[id]))
					if want, ok := e.color[name]; ok && (err != nil || !near(got, want)) {
						bad("kitty %d under %s is %v (%v), want %v", id, name, got, err, want)
					}
				}
			}
		}
	case preview.Sixel, preview.ITerm2:
		_, place := e.gfx.Placements()
		// Every picture cell on screen belongs to a picture painted at a placement's corner, as far from it as
		// the placement says; every placement's picture is whole.
		corners := map[[2]int]preview.Placement{}
		for _, p := range place {
			corners[[2]int{p.X, p.Y}] = p
		}
		pics := map[*picture]int{}
		for pos, r := range e.ft.at {
			o := e.ft.cells[r]
			p, ok := corners[[2]int{pos[0] - o.dx, pos[1] - o.dy}]
			pics[o.pic]++
			// A picture cut by a popup is painted again only in its rows still whole: the rest of it, beside the
			// popup, is left as it was, over cells still blank for it and in no picture now (docs/CLI.md §5).
			left := want.CellAt(pos[0], pos[1]).Content == "⠀" && !inPlacement(place, e.gfx, pos[0], pos[1])
			if !ok || o.dy >= p.R1-p.R0 {
				if left {
					continue
				}
			}
			if !ok {
				bad("a picture's cell at %d,%d, painted at %d,%d where no picture is now", pos[0], pos[1], pos[0]-o.dx, pos[1]-o.dy)
				continue
			}
			if o.dy >= p.R1-p.R0 {
				bad("a picture's cell at %d,%d below its placement's rows", pos[0], pos[1])
			}
		}
		for _, p := range place {
			r, ok := e.ft.at[[2]int{p.X, p.Y}]
			if !ok {
				bad("no picture at placement %+v", p)
				continue
			}
			pic := e.ft.cells[r].pic
			if n := pics[pic]; n != coverage(pic, w, h) {
				bad("the picture at %d,%d has %d of its %d cells", p.X, p.Y, n, coverage(pic, w, h))
			}
			if name := nameAbove(p.X, p.Y); name != "" {
				got, err := centreOf(decodePicture(pic.seq))
				if want, ok := e.color[name]; ok && (err != nil || !near(got, want)) {
					bad("the picture under %s is %v (%v), want %v", name, got, err, want)
				}
			}
		}
	}
	return errs
}

func coverage(p *picture, w, h int) int {
	return max(0, min(p.cols, w-p.x)) * max(0, min(p.rows, h-p.y))
}

func diacriticIndex(r rune) int {
	for i := range 300 {
		if kitty.Diacritic(i) == r {
			return i
		}
	}
	return -1
}

func base64PNG(s string) (image.Image, error) {
	raw, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return nil, err
	}
	return png.Decode(bytes.NewReader(raw))
}

func decodePicture(seq string) (image.Image, error) {
	if p, ok := strings.CutPrefix(seq, "\x1bP0;1q"); ok {
		return (&sixel.Decoder{}).Decode(strings.NewReader(strings.TrimSuffix(p, "\x1b\\")))
	}
	_, data, _ := strings.Cut(seq, ":")
	return base64PNG(strings.TrimSuffix(data, "\x07"))
}

func centreOf(img image.Image, err error) (color.NRGBA, error) {
	if err != nil {
		return color.NRGBA{}, err
	}
	b := img.Bounds()
	return rgbaOf(img.At(b.Min.X+b.Dx()/2, b.Min.Y+b.Dy()/2)), nil
}

// ── the test ──────────────────────────────────────────────────────────────────────────────────────────────────

func solidPNG(t *testing.T, w, h int, c color.NRGBA) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, c)
		}
	}
	var b bytes.Buffer
	png.Encode(&b, img)
	return b.Bytes()
}

func TestPreviewsInATerminal(t *testing.T) {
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
	colors := map[string]color.NRGBA{}
	dir := t.TempDir()
	send := func(room, text string, pics ...[3]int) {
		t.Helper()
		var paths []string
		for _, p := range pics {
			name := fmt.Sprintf("p%d-%s.png", len(colors), tag)
			c := color.NRGBA{uint8(p[2] >> 16), uint8(p[2] >> 8), uint8(p[2]), 255}
			colors[name] = c
			path := filepath.Join(dir, name)
			os.WriteFile(path, solidPNG(t, p[0], p[1], c), 0o644)
			paths = append(paths, path)
		}
		var err error
		if len(paths) > 0 {
			_, err = ada.SendFiles(ctx, api.NewID(), room, text, "", paths)
		} else {
			_, err = ada.Send(ctx, api.NewID(), room, text, "")
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	// A room whose name and messages have wide characters (the columns pictures go to depend on them).
	room, err := ada.CreateRoom(ctx, "e2e🙂"+tag, "public")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ada.CreateRoom(ctx, "日本語の部屋"+tag, "public"); err != nil {
		t.Fatal(err)
	}
	for i := range 12 {
		send(room.ID, fmt.Sprintf("line %d before 🙂 the pictures", i))
	}
	send(room.ID, "red 4:3", [3]int{64, 48, 0xd02020})
	send(room.ID, "green, tall", [3]int{48, 96, 0x20c040})
	send(room.ID, "blue wide and yellow square", [3]int{200, 50, 0x2040e0}, [3]int{50, 50, 0xe0d020})
	for i := range 8 {
		send(room.ID, fmt.Sprintf("line %d between", i))
	}
	send(room.ID, "magenta, the latest", [3]int{80, 60, 0xc020c0})
	// A room with more pictures than the cache keeps (48), each its own colour.
	many, err := ada.CreateRoom(ctx, "many"+tag, "public")
	if err != nil {
		t.Fatal(err)
	}
	for i := range 54 {
		send(many.ID, fmt.Sprintf("#%d", i), [3]int{16, 12, (i*53%256)<<16 | (i*101%256)<<8 | (i*29+80)%256})
	}

	run := func(t *testing.T, mode preview.Mode) {
		t.Setenv("CHIRKLE_IMAGES", mode.String())
		cfg, _ := config.Load()
		site, _ := bob.Site(ctx)
		app := New(bob, cfg, site)
		null, _ := os.Open(os.DevNull)
		defer null.Close()
		e := &e2e{t: t, mode: mode, ft: newFakeTerm(110, 30), rec: &recorder{app: app}, color: colors, w: 110, h: 30}
		e.ft.cellW, e.ft.cellH = 8, 16
		e.gfx = preview.NewGfxTo(null, e.ft)
		app.SetGfx(e.gfx)
		e.p = tea.NewProgram(e.rec, tea.WithInput(nil), tea.WithOutput(e.gfx), tea.WithWindowSize(110, 30),
			tea.WithColorProfile(colorprofile.TrueColor), tea.WithoutSignals())
		done := make(chan struct{})
		go func() { e.p.Run(); close(done) }()
		defer func() { e.p.Quit(); <-done }()
		// The emulator counts columns by graphemes: so does the renderer, told the terminal does (mode 2027).
		e.p.Send(tea.ModeReportMsg{Mode: ansi.ModeUnicodeCore, Value: ansi.ModeSet})
		if mode == preview.Sixel {
			e.p.Send(uv.CellSizeEvent{Width: 8, Height: 16})
			e.p.Send(uv.PrimaryDeviceAttributesEvent{62, 4})
		}
		e.settle()

		e.key('k', tea.ModCtrl)
		e.keys("e2e🙂" + tag)
		e.key(tea.KeyEnter, 0)
		e.check("the room opened")
		e.key(tea.KeyEscape, 0) // to the messages
		e.check("messages")
		for i := range 4 {
			e.key(tea.KeyUp, 0)
			e.check(fmt.Sprintf("selected %d up", i+1))
		}
		e.key(tea.KeyPgUp, 0)
		e.check("a page up")
		e.key(tea.KeyPgUp, 0)
		e.check("two pages up")
		e.key(tea.KeyPgDown, 0)
		e.check("a page down")
		for i := range 6 {
			e.key(tea.KeyDown, 0)
			if i%2 == 1 {
				e.check(fmt.Sprintf("selected %d down", i+1))
			}
		}
		e.keys("?")
		e.check("help over it")
		e.keys("x")
		e.check("help closed")
		e.keys("o")
		e.check("the picker over it")
		e.key(tea.KeyEscape, 0)
		e.check("the picker closed")
		e.key('k', tea.ModCtrl)
		e.check("jump to over it")
		e.key(tea.KeyEscape, 0)
		e.check("jump to closed")
		e.resize(80, 24)
		e.check("narrow")
		e.resize(110, 30)
		e.check("wide again")
		e.resize(130, 40)
		e.check("bigger")
		e.keys("M")
		e.check("previews off")
		e.keys("M")
		e.check("previews on")
		send(room.ID, "cyan, live", [3]int{60, 60, 0x20d0d0})
		e.check("a live picture")
		e.keys("G")
		e.check("the latest")
		e.keys("i")
		e.check("the composer")
		// Typing changes only the composer: no picture is painted again (each paint is a blink). The first character
		// may change more (the placeholder goes), so the count starts after it.
		e.keys("t")
		e.settle()
		e.ft.mu.Lock()
		before := e.ft.paints
		e.ft.logging, e.ft.log = true, nil
		e.ft.mu.Unlock()
		for _, r := range "yping over" {
			e.keys(string(r))
			e.settle()
		}
		e.ft.mu.Lock()
		if n := e.ft.paints - before; n > 0 && mode.Painted() {
			t.Errorf("typing 10 characters painted pictures %d times; written: %q", n, e.ft.log)
		}
		e.ft.logging = false
		e.ft.mu.Unlock()
		e.check("typing")
		e.key(tea.KeyEscape, 0)
		if mode == preview.Sixel {
			e.ft.mu.Lock()
			e.ft.cellW, e.ft.cellH = 10, 20
			e.ft.mu.Unlock()
			e.p.Send(uv.CellSizeEvent{Width: 10, Height: 20})
			e.check("a bigger font")
		}

		// The room with more pictures than are kept: up from the latest to the first, then down again.
		e.key('k', tea.ModCtrl)
		e.keys("many" + tag)
		e.key(tea.KeyEnter, 0)
		e.key(tea.KeyEscape, 0)
		e.check("many: the latest")
		for i := range 14 {
			e.key(tea.KeyPgUp, 0)
			e.check(fmt.Sprintf("many: %d pages up", i+1))
		}
		for i := range 14 {
			e.key(tea.KeyPgDown, 0)
			e.check(fmt.Sprintf("many: %d pages down", i+1))
		}
	}
	for _, mode := range []preview.Mode{preview.Blocks, preview.Kitty, preview.Sixel, preview.ITerm2} {
		t.Run(mode.String(), func(t *testing.T) { run(t, mode) })
	}
}

func inPlacement(place []preview.Placement, g *preview.Gfx, x, y int) bool {
	slots, _ := g.Placements()
	for _, p := range place {
		if x >= p.X && x < p.X+slots[p.Slot].Cols && y >= p.Y && y < p.Y+p.R1-p.R0 {
			return true
		}
	}
	return false
}
