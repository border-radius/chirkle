package preview

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"image"
	"image/png"
	"io"
	"os"
	"strings"
	"sync"

	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/ansi/iterm2"
	"github.com/charmbracelet/x/ansi/sixel"
)

// Sixel and iTerm2 pictures are painted over cells after the renderer has drawn them. The cells are reserved in the
// frame with two markers per row, private-use characters render.Clean keeps out of anything from the server: one
// at the row's first cell, one at its last, both naming the slot (the picture) and the row. Extract finds them, so
// the pictures go wherever the layout put the rows (beside the room list, under a popup or not), and turns them
// and the cells between into U+2800, a blank that is not a space: the renderer never clears it with an erase to
// the end of the line, and rewrites it when anything else takes its place, which removes a picture that moved.
const (
	startBase = 0xF0000
	endBase   = 0xF8000
	maxSlots  = 256
	maxRows   = 32
	blank     = '⠀'
)

// Slot is a picture reserved in this frame.
type Slot struct {
	Key        string // its URL
	Img        image.Image
	Cols, Rows int
}

// Placement is where a run of a slot's rows is on screen: rows R0 to R1 (not included), from cell X, Y.
type Placement struct {
	Slot, X, Y, R0, R1 int
}

// MarkerLines are a slot's rows in the frame (cols at least 2).
func MarkerLines(slot, cols, rows int) []string {
	out := make([]string, rows)
	mid := strings.Repeat(string(blank), cols-2)
	for r := range rows {
		out[r] = string(rune(startBase+slot*maxRows+r)) + mid + string(rune(endBase+slot*maxRows+r))
	}
	return out
}

func isMarker(r rune) bool { return r >= startBase && r < endBase+maxSlots*maxRows }

// Extract finds the slots' rows in a frame and blanks the markers. A row counts where both of its markers are
// there, as far apart as the slot is wide (a popup over part of it hides it); runs of such rows, one under the
// other, are where a picture's part is painted. Columns are counted as the renderer counts them (method: grapheme
// clusters once the terminal said it does, mode 2027; else wcwidth), as its cursor moves are what put the cells there.
func Extract(content string, slots []Slot, method ansi.Method) (string, []Placement) {
	if len(slots) == 0 || !strings.ContainsFunc(content, isMarker) {
		return content, nil
	}
	type at struct{ x, y int }
	starts, ends := map[[2]int]at{}, map[[2]int]at{}
	for y, line := range strings.Split(content, "\n") {
		if !strings.ContainsFunc(line, isMarker) {
			continue
		}
		plain := ansi.Strip(line)
		for i, r := range plain {
			if !isMarker(r) {
				continue
			}
			x := method.StringWidth(plain[:i])
			if r < endBase {
				n := int(r - startBase)
				starts[[2]int{n / maxRows, n % maxRows}] = at{x, y}
			} else {
				n := int(r - endBase)
				ends[[2]int{n / maxRows, n % maxRows}] = at{x, y}
			}
		}
	}
	var place []Placement
	for s, sl := range slots {
		var cur *Placement
		for r := range sl.Rows {
			st, ok1 := starts[[2]int{s, r}]
			en, ok2 := ends[[2]int{s, r}]
			whole := ok1 && ok2 && st.y == en.y && en.x-st.x == sl.Cols-1
			if whole && cur != nil && cur.X == st.x && cur.Y+(cur.R1-cur.R0) == st.y {
				cur.R1++
				continue
			}
			if cur != nil {
				place = append(place, *cur)
				cur = nil
			}
			if whole {
				cur = &Placement{Slot: s, X: st.x, Y: st.y, R0: r, R1: r + 1}
			}
		}
		if cur != nil {
			place = append(place, *cur)
		}
	}
	content = strings.Map(func(r rune) rune {
		if isMarker(r) {
			return blank
		}
		return r
	}, content)
	return content, place
}

// Gfx is the program's output: the terminal, with pictures written around the renderer's frames. Kitty's sequences
// (sending, placing and deleting pictures) go before a frame, so its placeholders find them there; Sixel and
// iTerm2 pictures after it, over the cells it left blank for them. It embeds the terminal's *os.File, so Bubble Tea
// still sees a terminal (its size, raw mode).
type Gfx struct {
	*os.File

	mu           sync.Mutex
	mode         Mode
	tmux         bool
	cellW, cellH int
	slots        []Slot
	place        []Placement
	sig, drawn   string
	again        bool
	pre          []string
	enc          map[string]string
	out          io.Writer // the File, or a test's terminal
	dmg          *damage
}

// NewGfx wraps the terminal's output.
func NewGfx(f *os.File) *Gfx { return &Gfx{File: f, out: f, enc: map[string]string{}} }

// NewGfxTo is a Gfx writing to w (a test's terminal emulator) instead of f, which stays its Fd.
func NewGfxTo(f *os.File, w io.Writer) *Gfx { return &Gfx{File: f, out: w, enc: map[string]string{}} }

// Placements are the pictures Set last (tests).
func (g *Gfx) Placements() ([]Slot, []Placement) {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.slots, g.place
}

// Queue adds sequences to write before the next frame (kitty's). A nil Gfx (no terminal: tests) drops them.
func (g *Gfx) Queue(seq ...string) {
	if g == nil {
		return
	}
	g.mu.Lock()
	g.pre = append(g.pre, seq...)
	g.mu.Unlock()
}

// Set is the frame's pictures to paint (Sixel, iTerm2), from View.
func (g *Gfx) Set(mode Mode, tmux bool, cellW, cellH int, slots []Slot, place []Placement) {
	if g == nil {
		return
	}
	var sig strings.Builder
	for _, p := range place {
		s := slots[p.Slot]
		fmt.Fprintf(&sig, "%s %d %d %d %d %d %d|", s.Key, s.Cols, s.Rows, p.X, p.Y, p.R0, p.R1)
	}
	fmt.Fprintf(&sig, "%d %d %d", mode, cellW, cellH)
	g.mu.Lock()
	defer g.mu.Unlock()
	g.mode, g.tmux, g.cellW, g.cellH = mode, tmux, cellW, cellH
	g.slots, g.place = append([]Slot(nil), slots...), place
	g.sig = sig.String()
}

// Write writes what Bubble Tea writes, with kitty's queued sequences before it and the pictures after it when
// they may not be on screen as they should: the layout changed (and once more after, as the frame being written
// can be the one before the layout was set), the frame cleared the screen, or it wrote over a picture's cells
// (damage.go): then that picture.
func (g *Gfx) Write(b []byte) (int, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.pre) > 0 {
		if _, err := io.WriteString(g.out, strings.Join(g.pre, "")); err != nil {
			return 0, err
		}
		g.pre = nil
	}
	n, err := g.out.Write(b)
	if g.dmg == nil {
		g.dmg = newDamage()
	}
	spans, all := g.dmg.written(b)
	if err != nil || !g.mode.Painted() {
		return n, err
	}
	changed := g.sig != g.drawn
	place := g.place
	if !changed && !g.again && !all && !clears(b) {
		place = nil
		for _, p := range g.place {
			if overlaps(spans, p.X, p.Y, g.slots[p.Slot].Cols, p.R1-p.R0) {
				place = append(place, p)
			}
		}
		if len(place) == 0 {
			return n, nil
		}
	} else {
		g.again = changed
		g.drawn = g.sig
	}
	if seq := g.paint(place); seq != "" {
		if _, err := io.WriteString(g.out, seq); err != nil {
			return n, err
		}
	}
	return n, nil
}

func clears(b []byte) bool {
	for _, s := range []string{"\x1b[2J", "\x1b[J", "\x1b[0J", "\x1b[1J", "\x1b[?1049h"} {
		if bytes.Contains(b, []byte(s)) {
			return true
		}
	}
	return false
}

// paint writes each placement: the cursor kept (DECSC / DECRC) and the frame synchronised (mode 2026).
func (g *Gfx) paint(place []Placement) string {
	if len(place) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("\x1b[?2026h")
	for _, p := range place {
		seq := g.encode(p)
		if seq == "" {
			continue
		}
		fmt.Fprintf(&b, "\x1b7\x1b[%d;%dH%s\x1b8", p.Y+1, p.X+1, seq)
	}
	b.WriteString("\x1b[?2026l")
	return b.String()
}

// encode is a placement's picture as a sequence, kept for the next frames.
func (g *Gfx) encode(p Placement) string {
	s := g.slots[p.Slot]
	key := fmt.Sprintf("%s %d %d %d %d %d %d %d", s.Key, s.Cols, s.Rows, p.R0, p.R1, g.cellW, g.cellH, g.mode)
	if seq, ok := g.enc[key]; ok {
		return seq
	}
	var seq string
	switch g.mode {
	case Sixel:
		seq = SixelPart(s.Img, s.Cols, s.Rows, p.R0, p.R1, g.cellW, g.cellH)
	case ITerm2:
		seq = ITermPart(s.Img, s.Cols, s.Rows, p.R0, p.R1)
	}
	if len(g.enc) > 64 {
		clear(g.enc)
	}
	g.enc[key] = seq
	return seq
}

// SixelPart is rows r0 to r1 of the picture fitted into cols × rows cells of cellW × cellH pixels, as Sixel. Its
// height is cut to a multiple of six, a sixel band, so no band reaches into the row below.
func SixelPart(img image.Image, cols, rows, r0, r1, cellW, cellH int) string {
	if img == nil || cellW <= 0 || cellH <= 0 {
		return ""
	}
	b := img.Bounds()
	w, h := fitInto(b.Dx(), b.Dy(), cols*cellW, rows*cellH)
	y0, y1 := r0*cellH, min(r1*cellH, h)
	y1 = y0 + (y1-y0)/6*6
	if y1 <= y0 || w <= 0 {
		return ""
	}
	// The rows as an image of their own, from 0, 0: the encoder reads from there whatever an image's bounds say, so a
	// SubImage's rows came out blank.
	whole := scale(img, w, h)
	part := &image.NRGBA{Pix: whole.Pix[y0*whole.Stride : y1*whole.Stride], Stride: whole.Stride, Rect: image.Rect(0, 0, w, y1-y0)}
	var payload bytes.Buffer
	if err := (&sixel.Encoder{}).Encode(&payload, part); err != nil {
		return ""
	}
	return ansi.SixelGraphics(0, 1, 0, payload.Bytes())
}

// ITermPart is rows r0 to r1 of the picture as an iTerm2 inline image filling cols × (r1-r0) cells, the cursor
// left where it was.
func ITermPart(img image.Image, cols, rows, r0, r1 int) string {
	if img == nil || rows <= 0 || r1 <= r0 {
		return ""
	}
	b := img.Bounds()
	y0, y1 := b.Min.Y+r0*b.Dy()/rows, b.Min.Y+r1*b.Dy()/rows
	if y1 <= y0 {
		return ""
	}
	part := scale(img, b.Dx(), b.Dy()).SubImage(image.Rect(0, y0-b.Min.Y, b.Dx(), y1-b.Min.Y))
	var raw bytes.Buffer
	if err := png.Encode(&raw, part); err != nil {
		return ""
	}
	data := []byte(base64.StdEncoding.EncodeToString(raw.Bytes()))
	return ansi.ITerm2(iterm2.File{
		Inline: true, Width: iterm2.Cells(cols), Height: iterm2.Cells(r1 - r0), IgnoreAspectRatio: true,
		DoNotMoveCursor: true, Size: int64(raw.Len()), Content: data,
	})
}
