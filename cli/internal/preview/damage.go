package preview

// damage follows the cursor through what the renderer writes, to know which cells a frame wrote over: a Sixel or
// iTerm2 picture loses the cells written over (even with the same character), and Bubble Tea's renderer rewrites
// a changed row from where it changed, erasing to its end (EL) on the way, so a picture beside a changed row is cut.
// The picture under any cell written is painted again.

import (
	"github.com/charmbracelet/x/ansi"
)

// span is the columns x0 to x1 (excluded) of a row written; all is the whole screen.
type span struct{ y, x0, x1 int }

type damage struct {
	p      *ansi.Parser
	x, y   int
	sx, sy int // DECSC
	top    int // the scroll region's first row (DECSTBM): a reverse index there scrolls, elsewhere it moves up
	last   rune
	insert bool // IRM (CSI 4 h): a character printed pushes the rest of the row right
	spans  []span
	all    bool
	w      int // as wide as the screen can be, for "to the end of the row"
}

func newDamage() *damage {
	d := &damage{w: 1 << 14}
	d.p = ansi.NewParser()
	d.p.SetHandler(ansi.Handler{Print: d.print, Execute: d.execute, HandleCsi: d.csi, HandleEsc: d.esc})
	return d
}

// written is what b writes over, the cursor carried from the last write.
func (d *damage) written(b []byte) (spans []span, all bool) {
	d.spans, d.all = d.spans[:0], false
	d.p.Parse(b)
	return d.spans, d.all
}

func (d *damage) touch(y, x0, x1 int) {
	if x1 <= x0 {
		return
	}
	if n := len(d.spans); n > 0 && d.spans[n-1].y == y && d.spans[n-1].x1 >= x0 && d.spans[n-1].x0 <= x1 {
		d.spans[n-1].x0, d.spans[n-1].x1 = min(d.spans[n-1].x0, x0), max(d.spans[n-1].x1, x1)
		return
	}
	d.spans = append(d.spans, span{y, x0, x1})
}

func (d *damage) print(r rune) {
	w := ansi.StringWidth(string(r))
	if w == 0 {
		return // a combining mark or a joiner: part of the cell before
	}
	if d.insert {
		d.touch(d.y, d.x, d.w)
	} else {
		d.touch(d.y, d.x, d.x+w)
	}
	d.x += w
	d.last = r
}

func (d *damage) execute(b byte) {
	switch b {
	case '\r':
		d.x = 0
	case '\n', '\v', '\f':
		d.y++
		d.x = 0 // with or without the tty's ONLCR, the renderer means the row's start
	case '\b':
		d.x = max(0, d.x-1)
	case '\t':
		d.x = (d.x/8 + 1) * 8
	}
}

func (d *damage) csi(cmd ansi.Cmd, params ansi.Params) {
	if cmd.Prefix() != 0 || cmd.Intermediate() != 0 {
		return // private modes (?2026h, ?7l, …)
	}
	n := func(i, def int) int {
		v, _, _ := params.Param(i, def)
		if v == 0 {
			v = def
		}
		return v
	}
	switch cmd.Final() {
	case 'H', 'f':
		d.y, d.x = n(0, 1)-1, n(1, 1)-1
	case 'A':
		d.y = max(0, d.y-n(0, 1))
	case 'B', 'e':
		d.y += n(0, 1)
	case 'C', 'a':
		d.x += n(0, 1)
	case 'D':
		d.x = max(0, d.x-n(0, 1))
	case 'E':
		d.y, d.x = d.y+n(0, 1), 0
	case 'F':
		d.y, d.x = max(0, d.y-n(0, 1)), 0
	case 'G', '`':
		d.x = n(0, 1) - 1
	case 'd':
		d.y = n(0, 1) - 1
	case 'K':
		switch v, _, _ := params.Param(0, 0); v {
		case 0:
			d.touch(d.y, d.x, d.w)
		case 1:
			d.touch(d.y, 0, d.x+1)
		default:
			d.touch(d.y, 0, d.w)
		}
	case 'X':
		d.touch(d.y, d.x, d.x+n(0, 1))
	case 'b': // REP: the last character again
		w := max(1, ansi.StringWidth(string(d.last)))
		k := n(0, 1) * w
		d.touch(d.y, d.x, d.x+k)
		d.x += k
	case '@', 'P': // characters inserted or deleted: the rest of the row moves
		d.touch(d.y, d.x, d.w)
	case 'h', 'l': // insert mode (IRM, 4), which Bubble Tea's renderer sets to insert a few characters
		for i := range len(params) {
			if v, _, _ := params.Param(i, 0); v == 4 {
				d.insert = cmd.Final() == 'h'
			}
		}
	case 'r': // DECSTBM: the scroll region, and the cursor home
		d.top, d.x, d.y = n(0, 1)-1, 0, 0
		d.all = true
	case 'J', 'L', 'M', 'S', 'T':
		d.all = true // erased, rows moved: everything again
	}
}

func (d *damage) esc(cmd ansi.Cmd) {
	if cmd.Intermediate() != 0 {
		return
	}
	switch cmd.Final() {
	case '7':
		d.sx, d.sy = d.x, d.y
	case '8':
		d.x, d.y = d.sx, d.sy
	case 'D', 'E', 'M', 'c': // index, next line, reverse index (scrolling at the edges), reset
		if cmd.Final() == 'E' {
			d.x = 0
		}
		if cmd.Final() == 'D' || cmd.Final() == 'E' {
			d.y++
		}
		switch {
		case cmd.Final() == 'M' && d.y > d.top:
			d.y-- // the renderer's cursor up one row: nothing moves
		case cmd.Final() == 'M' || cmd.Final() == 'c':
			d.all = true
		}
	}
}

// overlaps is whether a span covers part of the cells x, y to x+w, y+h.
func overlaps(spans []span, x, y, w, h int) bool {
	for _, s := range spans {
		if s.y >= y && s.y < y+h && s.x0 < x+w && s.x1 > x {
			return true
		}
	}
	return false
}
