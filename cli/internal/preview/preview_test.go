package preview

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/ansi/kitty"
	"github.com/charmbracelet/x/ansi/sixel"

	"github.com/border-radius/chirkle/cli/internal/api"
)

func pngOf(t *testing.T, w, h int, at func(x, y int) color.Color) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, at(x, y))
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

var (
	red  = color.NRGBA{255, 0, 0, 255}
	blue = color.NRGBA{0, 0, 255, 255}
)

// topRed is red above blue: a cell's top and bottom halves.
func topRed(x, y int) color.Color {
	if y%2 == 0 {
		return red
	}
	return blue
}

func TestFit(t *testing.T) {
	for _, c := range []struct{ w, h, mc, mr, cols, rows int }{
		{640, 480, 36, 8, 21, 8},   // 4:3 on 1:2 cells: 21 wide
		{1920, 1080, 36, 8, 28, 8}, // 16:9
		{4000, 500, 36, 8, 36, 2},  // a panorama: as wide as allowed, fewer rows
		{500, 4000, 36, 8, 2, 8},   // a tall strip
		{640, 480, 10, 8, 10, 4},   // a narrow pane
		{0, 480, 36, 8, 0, 0},
	} {
		if cols, rows := Fit(c.w, c.h, c.mc, c.mr); cols != c.cols || rows != c.rows {
			t.Errorf("Fit(%d, %d, %d, %d) = %d, %d, want %d, %d", c.w, c.h, c.mc, c.mr, cols, rows, c.cols, c.rows)
		}
	}
}

func TestSourceOf(t *testing.T) {
	fileURL := func(m, f string) string { return "https://h/api/files/messages/" + m + "/" + f }
	m := api.Message{ID: "m1", Files: []string{"cat_x.png", "v_y.mp4", "a.avif", "d.pdf"},
		FileDims: map[string][2]int{"cat_x.png": {640, 480}}, FileSources: map[string]string{"v_y.mp4": "m0"}}
	if s, ok := SourceOf("https://h", m, "cat_x.png", fileURL); !ok || s.URL != "https://h/api/files/messages/m1/cat_x.png?thumb=480x240f" || s.W != 640 || s.H != 480 {
		t.Errorf("image: %+v", s)
	}
	// A forward's poster is its source message's.
	if s, ok := SourceOf("https://h", m, "v_y.mp4", fileURL); !ok || s.URL != "https://h/api/chat/posters/m0/v_y.mp4" || s.W != 16 || s.H != 9 {
		t.Errorf("video: %+v", s)
	}
	for _, f := range []string{"a.avif", "d.pdf"} { // no thumbnail made
		if _, ok := SourceOf("https://h", m, f, fileURL); ok {
			t.Errorf("%s has a preview", f)
		}
	}
}

func env(kv ...string) func(string) string {
	m := map[string]string{}
	for i := 0; i+1 < len(kv); i += 2 {
		m[kv[i]] = kv[i+1]
	}
	return func(k string) string { return m[k] }
}

func TestDetect(t *testing.T) {
	answer := func(d *Detector, msgs ...any) Mode {
		for _, m := range msgs {
			d.Msg(m, 100, 40)
		}
		return d.Mode
	}
	kittyOK := uv.KittyGraphicsEvent{Options: kitty.Options{ID: 31}, Payload: []byte("OK")}
	da1 := func(p ...int) uv.PrimaryDeviceAttributesEvent { return uv.PrimaryDeviceAttributesEvent(p) }

	// kitty, Ghostty: their answer.
	d := NewDetector(env())
	if q := d.Queries(); !strings.HasPrefix(q, kittyQuery) || !strings.HasSuffix(q, ansi.RequestPrimaryDeviceAttributes) {
		t.Errorf("queries %q", q)
	}
	if d.Mode != Blocks {
		t.Error("not half blocks while asking")
	}
	if m := answer(d, kittyOK, da1(62, 22)); m != Kitty {
		t.Errorf("kitty: %v", m)
	}
	// foot: Sixel in its attributes, and the cell size.
	if m := answer(NewDetector(env()), uv.CellSizeEvent{Width: 9, Height: 18}, da1(62, 4, 22)); m != Sixel {
		t.Errorf("foot: %v", m)
	}
	// The window's pixels when the cell's aren't told.
	d = NewDetector(env())
	if m := answer(d, uv.PixelSizeEvent{Width: 1000, Height: 800}, da1(62, 4)); m != Sixel {
		t.Errorf("by window: %v", m)
	}
	if w, h := d.Cell(100, 40); w != 10 || h != 20 {
		t.Errorf("cell %d×%d", w, h)
	}
	// Sixel without a size to draw it at: half blocks.
	if m := answer(NewDetector(env()), da1(62, 4)); m != Blocks {
		t.Errorf("no size: %v", m)
	}
	// Nothing: half blocks.
	if m := answer(NewDetector(env()), da1(1, 2)); m != Blocks {
		t.Errorf("plain: %v", m)
	}
	// iTerm2 and WezTerm by name, no questions; iTerm2 over SSH by LC_TERMINAL; not inside tmux.
	for _, e := range []func(string) string{env("TERM_PROGRAM", "iTerm.app"), env("LC_TERMINAL", "iTerm2"), env("TERM_PROGRAM", "WezTerm")} {
		if d := NewDetector(e); d.Mode != ITerm2 || d.Queries() != "" {
			t.Errorf("iTerm2: %v %q", d.Mode, d.Queries())
		}
	}
	d = NewDetector(env("TERM_PROGRAM", "iTerm.app", "TMUX", "/tmp/tmux"))
	if d.Mode == ITerm2 || !strings.HasPrefix(d.Queries(), "\x1bPtmux;") {
		t.Errorf("tmux: %v %q", d.Mode, d.Queries())
	}
	// Konsole says OK to kitty's query without placeholders: Sixel.
	if m := answer(NewDetector(env("KONSOLE_VERSION", "240802")), kittyOK, uv.CellSizeEvent{Width: 9, Height: 18}, da1(62, 4)); m != Sixel {
		t.Errorf("Konsole: %v", m)
	}
	// CHIRKLE_IMAGES wins; sixel by name still asks the cell size.
	if d := NewDetector(env("CHIRKLE_IMAGES", "off", "TERM_PROGRAM", "iTerm.app")); d.Mode != Off || d.Queries() != "" {
		t.Errorf("off: %v", d.Mode)
	}
	d = NewDetector(env("CHIRKLE_IMAGES", "sixel"))
	if q := d.Queries(); strings.Contains(q, kittyQuery) || !strings.Contains(q, cellSizeQuery) {
		t.Errorf("sixel queries %q", q)
	}
	if m := answer(d, kittyOK, uv.CellSizeEvent{Width: 9, Height: 18}, da1(62)); m != Sixel {
		t.Errorf("forced sixel: %v", m)
	}
	// A later DA1 (Bubble Tea's own) changes nothing.
	if answer(d, da1(1)) != Sixel {
		t.Error("changed by a second DA1")
	}
}

// pngHeader is a PNG claiming to be w×h (the decoder refuses it before decoding).
func pngHeader(t *testing.T, w, h uint32) []byte {
	b := pngOf(t, 1, 1, func(int, int) color.Color { return red })
	binary.BigEndian.PutUint32(b[16:], w)
	binary.BigEndian.PutUint32(b[20:], h)
	binary.BigEndian.PutUint32(b[29:], crc32.ChecksumIEEE(b[12:29]))
	return b
}

func TestDecode(t *testing.T) {
	img, err := decode(pngOf(t, 1600, 400, topRed))
	if err != nil {
		t.Fatal(err)
	}
	if b := img.Bounds(); b.Dx() != 480 || b.Dy() != 120 {
		t.Errorf("kept at %v", b)
	}
	if _, err := decode(pngHeader(t, 100000, 100000)); err == nil {
		t.Error("a 10-gigapixel picture decoded")
	}
	if _, err := decode([]byte("<html>not a picture")); err == nil {
		t.Error("not a picture decoded")
	}
}

func waitReady(t *testing.T, l *Loader, url string) (State, *Entry) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if st, e := l.Peek(url); st != Loading {
			return st, e
		}
		select {
		case <-l.Done:
		case <-time.After(20 * time.Millisecond):
		}
	}
	t.Fatalf("%s never came", url)
	return 0, nil
}

func TestLoader(t *testing.T) {
	pic := pngOf(t, 8, 4, topRed)
	hits := map[string]int{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits[r.URL.Path]++
		if strings.HasPrefix(r.URL.Path, "/missing") {
			http.NotFound(w, r)
			return
		}
		w.Write(pic)
	}))
	defer srv.Close()
	l := NewLoader()
	if st, _ := l.Get(srv.URL + "/a"); st != Loading {
		t.Fatal("ready at once")
	}
	if st, e := waitReady(t, l, srv.URL+"/a"); st != Ready || e.Img.Bounds().Dx() != 8 || e.ID < 16 || e.ID > 255 {
		t.Errorf("a: %v %+v", st, e)
	}
	l.Get(srv.URL + "/a")
	if hits["/a"] != 1 {
		t.Errorf("fetched %d times", hits["/a"])
	}
	l.Get(srv.URL + "/missing")
	if st, _ := waitReady(t, l, srv.URL+"/missing"); st != Failed {
		t.Errorf("missing: %v", st)
	}

	// A failure is asked for again only after its wait; a success then makes it Ready.
	l.Retry(srv.URL + "/missing")
	if hits["/missing"] != 1 {
		t.Error("retried at once")
	}
	l.mu.Lock()
	l.entries[srv.URL+"/missing"].failedAt = time.Now().Add(-time.Minute)
	l.mu.Unlock()
	pic2 := srv.URL + "/missing"
	l.Retry(pic2)
	deadline := time.Now().Add(5 * time.Second)
	for {
		l.mu.Lock()
		e := l.entries[pic2]
		done := !e.retrying && e.tries == 2
		l.mu.Unlock()
		if done {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the retry never ended")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if hits["/missing"] != 2 {
		t.Errorf("asked %d times", hits["/missing"])
	}
	if retryAfter(1) != 15*time.Second || retryAfter(3) != time.Minute || retryAfter(20) != 10*time.Minute {
		t.Error("backoff")
	}

	// Full: the least recently drawn goes, and its kitty id is to be deleted and used again.
	_, first := l.Peek(srv.URL + "/a")
	for i := range maxEntries {
		u := srv.URL + "/p" + strconv.Itoa(i)
		l.Get(u)
		waitReady(t, l, u)
	}
	if st, _ := l.Peek(srv.URL + "/a"); st != Loading { // gone: never asked for
		t.Error("the oldest stayed")
	}
	if ev := l.Evicted(); len(ev) == 0 || ev[0] != first.ID {
		t.Errorf("evicted %v, want %d", ev, first.ID)
	}
}

func TestBlocks(t *testing.T) {
	img, _ := decode(pngOf(t, 4, 4, topRed))
	e := &Entry{Img: img, State: Ready}
	lines := e.Blocks(4, 2)
	if len(lines) != 2 {
		t.Fatalf("%d lines", len(lines))
	}
	for _, l := range lines {
		if !strings.Contains(l, "\x1b[38;2;255;0;0;48;2;0;0;255m▀") || ansi.StringWidth(l) != 4 {
			t.Errorf("line %q (width %d)", l, ansi.StringWidth(l))
		}
	}
	// A wide picture in a tall box: the cells below it blank, every line as wide.
	e = &Entry{Img: img}
	for _, l := range e.Blocks(2, 4) {
		if ansi.StringWidth(l) != 2 {
			t.Errorf("width %d: %q", ansi.StringWidth(l), l)
		}
	}
	if got := ansi.Strip(e.Blocks(2, 4)[3]); got != "  " {
		t.Errorf("below the picture: %q", got)
	}
}

func TestKitty(t *testing.T) {
	big := bytes.Repeat([]byte{7}, 10000)
	seq := KittyTransmit(42, big, false)
	parts := strings.Split(strings.TrimSuffix(seq, "\x1b\\"), "\x1b\\")
	if len(parts) < 3 || !strings.HasPrefix(parts[0], "\x1b_Ga=t,f=100,i=42,q=2,m=1;") || !strings.HasPrefix(parts[len(parts)-1], "\x1b_Gm=0;") {
		t.Fatalf("chunks: %d, %.40q … %.20q", len(parts), parts[0], parts[len(parts)-1])
	}
	var data strings.Builder
	for _, p := range parts {
		_, payload, _ := strings.Cut(p, ";")
		if len(payload) > kitty.MaxChunkSize {
			t.Errorf("chunk of %d", len(payload))
		}
		data.WriteString(payload)
	}
	if got, _ := base64.StdEncoding.DecodeString(data.String()); !bytes.Equal(got, big) {
		t.Error("the chunks don't make the picture")
	}
	if s := KittyTransmit(42, []byte{1}, true); !strings.HasPrefix(s, "\x1bPtmux;\x1b\x1b_G") {
		t.Errorf("tmux: %q", s)
	}
	if s := KittyPlace(42, 20, 8, false); s != "\x1b_Ga=p,U=1,i=42,p=1,c=20,r=8,q=2\x1b\\" {
		t.Errorf("place %q", s)
	}

	// The placeholder cells, through Bubble Tea's cell buffer as the renderer sees them: one cell each, its row
	// and column in diacritics, the id in an 8-bit colour.
	lines := KittyLines(42, 3, 2)
	for _, m := range []ansi.Method{ansi.WcWidth, ansi.GraphemeWidth} {
		scr := uv.NewScreenBuffer(10, 2)
		scr.Method = m
		uv.NewStyledString("ab"+lines[0]+"z\n"+lines[1]).Draw(scr, scr.Bounds())
		for c := range 3 {
			cell := scr.CellAt(2+c, 0)
			want := string(kitty.Placeholder) + string(kitty.Diacritic(0)) + string(kitty.Diacritic(c))
			if cell.Content != want || cell.Width != 1 || cell.Style.Fg != ansi.IndexedColor(42) {
				t.Errorf("%v cell %d: %q w=%d fg=%v", m, c, cell.Content, cell.Width, cell.Style.Fg)
			}
		}
		if scr.CellAt(5, 0).Content != "z" {
			t.Errorf("%v: the text after moved", m)
		}
		if cell := scr.CellAt(1, 1); !strings.HasPrefix(cell.Content, string(kitty.Placeholder)+string(kitty.Diacritic(1))) {
			t.Errorf("%v row 1: %q", m, cell.Content)
		}
	}
}

// The columns are the renderer's: ❤️ (a heart and VS16) is two cells counted by graphemes (mode 2027), one by wcwidth.
func TestExtractWidthMethod(t *testing.T) {
	slots := []Slot{{Key: "a", Cols: 3, Rows: 1}}
	line := "❤️ " + MarkerLines(0, 3, 1)[0]
	for _, c := range []struct {
		m ansi.Method
		x int
	}{{ansi.GraphemeWidth, 3}, {ansi.WcWidth, 2}} {
		_, place := Extract(line, slots, c.m)
		if len(place) != 1 || place[0].X != c.x {
			t.Errorf("method %v: %+v, want x %d", c.m, place, c.x)
		}
	}
}

func TestExtract(t *testing.T) {
	slots := []Slot{{Key: "a", Cols: 4, Rows: 3}, {Key: "b", Cols: 3, Rows: 2}}
	a, b := MarkerLines(0, 4, 3), MarkerLines(1, 3, 2)
	side := "\x1b[1m🙂 room\x1b[m │ " // 10 cells: the emoji is two
	lines := []string{
		side + "header",
		side + "▌ " + a[0],
		side + "▌ " + a[1] + " text after",
		side + "▌ " + a[2],
		side + "  " + b[0][:len(b[0])-3] + "…", // b's row 0 cut by a popup: its end marker gone
		side + "  " + b[1],
	}
	got, place := Extract(strings.Join(lines, "\n"), slots, ansi.GraphemeWidth)
	want := []Placement{{Slot: 0, X: 12, Y: 1, R0: 0, R1: 3}, {Slot: 1, X: 12, Y: 5, R0: 1, R1: 2}}
	if len(place) != len(want) {
		t.Fatalf("placements %+v", place)
	}
	for i := range want {
		if place[i] != want[i] {
			t.Errorf("placement %d: %+v, want %+v", i, place[i], want[i])
		}
	}
	if strings.ContainsFunc(got, isMarker) {
		t.Error("a marker left in the frame")
	}
	for i, l := range strings.Split(got, "\n") {
		if ansi.StringWidth(l) != ansi.StringWidth(lines[i]) {
			t.Errorf("line %d's width changed", i)
		}
	}
	if !strings.Contains(got, strings.Repeat("⠀", 4)+" text after") {
		t.Errorf("not blanked: %q", got)
	}
	// Rows apart (a line between them, or shifted) are separate runs.
	l2 := []string{a[0], "x", a[1], " " + a[2]}
	if _, p := Extract(strings.Join(l2, "\n"), slots[:1], ansi.WcWidth); len(p) != 3 {
		t.Errorf("runs %+v", p)
	}
}

func TestGfx(t *testing.T) {
	f, err := os.CreateTemp(t.TempDir(), "tty")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	g := NewGfx(f)
	read := func() string {
		b, _ := os.ReadFile(f.Name())
		f.Truncate(0)
		f.Seek(0, 0)
		return string(b)
	}
	img, _ := decode(pngOf(t, 40, 40, topRed))
	slots := []Slot{{Key: "a", Img: img, Cols: 4, Rows: 2}}
	place := []Placement{{Slot: 0, X: 5, Y: 3, R0: 0, R1: 2}}

	// Kitty's go before the frame.
	g.Queue("<kitty>")
	g.Write([]byte("frame0"))
	if got := read(); got != "<kitty>frame0" {
		t.Errorf("kitty: %q", got)
	}

	// Sixel after the frame, at the cells; once more on the next frame; then not until something changes.
	g.Set(Sixel, false, 10, 20, slots, place)
	g.Write([]byte("frame1"))
	got := read()
	if !strings.HasPrefix(got, "frame1\x1b[?2026h\x1b7\x1b[4;6H\x1bP0;1q") || !strings.HasSuffix(got, "\x1b\\\x1b8\x1b[?2026l") {
		t.Errorf("sixel: %.60q … %q", got, got[max(0, len(got)-20):])
	}
	g.Write([]byte("frame2"))
	if got := read(); !strings.Contains(got, "\x1bP") {
		t.Error("not painted again after the layout changed")
	}
	g.Write([]byte("frame3"))
	if got := read(); got != "frame3" {
		t.Errorf("painted with nothing changed: %.40q", got)
	}
	g.Write([]byte("\x1b[2J frame4"))
	if got := read(); !strings.Contains(got, "\x1bP") {
		t.Error("not painted after a clear")
	}
	read()

	// A frame writing over a picture's cells takes that part away: it is painted again. One writing beside it isn't.
	g.Write([]byte("\x1b[4;1Hroom")) // columns 1–4 of its first row: beside it (it starts at x 5, column 6)
	read()
	g.Write([]byte("\x1b[10;1Hbelow"))
	if got := read(); strings.Contains(got, "\x1bP") {
		t.Error("painted for a write below it")
	}
	g.Write([]byte("\x1b[5;1Hab\x1b[K"))
	if got := read(); !strings.Contains(got, "\x1bP") {
		t.Error("not painted after its row was erased to the end")
	}
	g.Write([]byte("\x1b[4;8Hx"))
	if got := read(); !strings.Contains(got, "\x1bP") {
		t.Error("not painted after a cell of it was written")
	}
	g.Write([]byte("\x1b[4;1H1234"))
	if got := read(); strings.Contains(got, "\x1bP") {
		t.Error("painted for a write left of it")
	}
	read()

	// iTerm2.
	g.Set(ITerm2, false, 0, 0, slots, place)
	g.Write([]byte("f"))
	got = read()
	if !strings.Contains(got, "\x1b[4;6H\x1b]1337;File=size=") || !strings.Contains(got, "width=4;height=2;preserveAspectRatio=0;inline=1;doNotMoveCursor=1:") {
		t.Errorf("iterm2: %.200q", got)
	}

	// Blocks and kitty paint nothing.
	g.Set(Blocks, false, 10, 20, nil, nil)
	g.Write([]byte("f"))
	if got := read(); got != "f" {
		t.Errorf("blocks: %q", got)
	}
}

func TestSixelPart(t *testing.T) {
	img, _ := decode(pngOf(t, 200, 100, topRed))
	// 10 cells × 4 rows of 8×17 pixels: the picture fits 80 wide, 40 tall.
	for _, c := range []struct{ r0, r1, h int }{{0, 4, 36}, {0, 1, 12}, {1, 3, 18}, {2, 4, 6}} {
		seq := SixelPart(img, 10, 4, c.r0, c.r1, 8, 17)
		payload := strings.TrimSuffix(strings.TrimPrefix(seq, "\x1bP0;1q"), "\x1b\\")
		got, err := (&sixel.Decoder{}).Decode(strings.NewReader(payload))
		if err != nil {
			t.Fatalf("rows %d–%d: %v", c.r0, c.r1, err)
		}
		if b := got.Bounds(); b.Dx() != 80 || b.Dy() != c.h || b.Dy()%6 != 0 {
			t.Errorf("rows %d–%d: %v, want 80×%d", c.r0, c.r1, b, c.h)
		}
		// Those rows of the picture, not its first ones, nor nothing: each pixel as the whole picture has it.
		whole := scale(img, 80, 40)
		for _, y := range []int{0, c.h - 1} {
			g := color.NRGBAModel.Convert(got.At(40, y)).(color.NRGBA)
			w := whole.NRGBAAt(40, c.r0*17+y)
			near := func(a, b uint8) bool { return max(a, b)-min(a, b) < 8 } // a Sixel colour is in hundredths
			if !near(g.R, w.R) || !near(g.G, w.G) || !near(g.B, w.B) || g.A != 255 {
				t.Errorf("rows %d–%d: line %d is %v, want %v", c.r0, c.r1, y, g, w)
			}
		}
	}
	if SixelPart(img, 10, 4, 0, 4, 0, 0) != "" {
		t.Error("drawn without a cell size")
	}
}

func TestDamage(t *testing.T) {
	d := newDamage()
	for _, c := range []struct {
		in    string
		spans []span
		all   bool
	}{
		{"\x1b[3;5Hab", []span{{2, 4, 6}}, false},
		{"cd\r\nx", []span{{2, 6, 8}, {3, 0, 1}}, false}, // carried on from the last write
		{"\x1b[1;1H🙂x", []span{{0, 0, 3}}, false},
		{"\x1b[2;3H\x1b[K", []span{{1, 2, 1 << 14}}, false},
		{"\x1b[2;3H\x1b[1K", []span{{1, 0, 3}}, false},
		{"\x1b[2;3H\x1b[5X", []span{{1, 2, 7}}, false},
		{"\x1b[2;3H-\x1b[4b", []span{{1, 2, 7}}, false},
		{"\x1b[2;3Hab\x1b[4hc\x1b[4ld", []span{{1, 2, 1 << 14}}, false}, // inserted: the rest of the row moved
		{"\x1b[3;1Hx", []span{{2, 0, 1}}, false},                        // insert mode reset
		{"\x1b[2;3H\x1b7\x1b[9;9H\x1b8y", []span{{1, 2, 3}}, false},
		{"\x1b[?2026h\x1b[5;2H\x1b[3Cz\x1b[?2026l", []span{{4, 4, 5}}, false},
		{"\x1b[2J", nil, true},
		{"\x1b[3L", nil, true},
		{"\x1b[1;1H\x1bM", nil, true},                 // a reverse index at the top scrolls
		{"\x1b[5;1H\x1bMx", []span{{3, 0, 1}}, false}, // below it, the cursor goes up a row
		{"\x1b[3;9r", nil, true},
		{"\x1b[3;1H\x1bM", nil, true}, // the top of the scroll region
		{"\x1b[4;1H\x1bMx", []span{{2, 0, 1}}, false},
		{"\x1b[r", nil, true},
	} {
		spans, all := d.written([]byte(c.in))
		if all != c.all || fmt.Sprint(spans) != fmt.Sprint(c.spans) {
			t.Errorf("%q: %v %v, want %v %v", c.in, spans, all, c.spans, c.all)
		}
	}
}
