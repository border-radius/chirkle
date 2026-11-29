package preview

import (
	"encoding/base64"
	"fmt"
	"image"
	"image/color"
	"strings"

	"github.com/charmbracelet/x/ansi"
	"github.com/charmbracelet/x/ansi/kitty"
)

// Blocks draws the picture in cols × rows cells of "▀", the top pixel in the foreground and the bottom one in the
// background: twice as many pixels down as across, which is a cell's shape. Each line is cols cells wide.
func (e *Entry) Blocks(cols, rows int) []string {
	if e.blocks == nil {
		e.blocks = map[[2]int][]string{}
	}
	key := [2]int{cols, rows}
	if l, ok := e.blocks[key]; ok {
		return l
	}
	l := blocks(e.Img, cols, rows)
	if len(e.blocks) > 4 {
		clear(e.blocks)
	}
	e.blocks[key] = l
	return l
}

func blocks(img image.Image, cols, rows int) []string {
	out := make([]string, rows)
	if img == nil || cols <= 0 || rows <= 0 {
		for i := range out {
			out[i] = strings.Repeat(" ", max(cols, 0))
		}
		return out
	}
	b := img.Bounds()
	w, h := fitInto(b.Dx(), b.Dy(), cols, rows*2)
	px := scale(img, w, h)
	at := func(x, y int) (color.NRGBA, bool) {
		if x >= w || y >= h {
			return color.NRGBA{}, false
		}
		c := px.NRGBAAt(x, y)
		return c, c.A >= 128
	}
	for r := range rows {
		var s strings.Builder
		last := ""
		set := func(sgr string) {
			if sgr != last {
				s.WriteString(sgr)
				last = sgr
			}
		}
		for c := range cols {
			top, t := at(c, 2*r)
			bot, bt := at(c, 2*r+1)
			switch {
			case t && bt:
				set(fmt.Sprintf("\x1b[38;2;%d;%d;%d;48;2;%d;%d;%dm", top.R, top.G, top.B, bot.R, bot.G, bot.B))
				s.WriteString("▀")
			case t:
				set(fmt.Sprintf("\x1b[38;2;%d;%d;%d;49m", top.R, top.G, top.B))
				s.WriteString("▀")
			case bt:
				set(fmt.Sprintf("\x1b[38;2;%d;%d;%d;49m", bot.R, bot.G, bot.B))
				s.WriteString("▄")
			default:
				set("\x1b[m")
				s.WriteString(" ")
			}
		}
		s.WriteString("\x1b[m")
		out[r] = s.String()
	}
	return out
}

// Blank is a preview's rows while its picture comes: as tall, so nothing moves when it does.
func Blank(cols, rows int) []string {
	out := make([]string, rows)
	for i := range out {
		out[i] = strings.Repeat(" ", cols)
	}
	return out
}

// ── kitty ─────────────────────────────────────────────────────────────────────────────────────────────────────

func kittyWrap(seq string, tmux bool) string {
	if tmux {
		return ansi.TmuxPassthrough(seq)
	}
	return seq
}

// KittyTransmit sends a picture (PNG) to the terminal under an id, without showing it (a=t), quietly (q=2), in
// 4 KiB chunks.
func KittyTransmit(id int, png []byte, tmux bool) string {
	data := base64.StdEncoding.EncodeToString(png)
	var b strings.Builder
	for first := true; first || data != ""; first = false {
		n := min(len(data), kitty.MaxChunkSize)
		chunk := data[:n]
		data = data[n:]
		more := 0
		if data != "" {
			more = 1
		}
		opts := fmt.Sprintf("m=%d", more)
		if first {
			opts = fmt.Sprintf("a=t,f=100,i=%d,q=2,m=%d", id, more)
		}
		b.WriteString(kittyWrap("\x1b_G"+opts+";"+chunk+"\x1b\\", tmux))
	}
	return b.String()
}

// KittyPlace makes (or remakes, at a new size) the picture's virtual placement: where its placeholder cells are,
// the terminal draws it cols × rows cells big, fitted.
func KittyPlace(id, cols, rows int, tmux bool) string {
	return kittyWrap(fmt.Sprintf("\x1b_Ga=p,U=1,i=%d,p=1,c=%d,r=%d,q=2\x1b\\", id, cols, rows), tmux)
}

// KittyDelete deletes the picture and its data from the terminal.
func KittyDelete(id int, tmux bool) string {
	return kittyWrap(fmt.Sprintf("\x1b_Ga=d,d=I,i=%d,q=2\x1b\\", id), tmux)
}

// KittyLines are the placeholder cells: U+10EEEE with its row's and column's diacritics, in the colour that is the
// picture's id. Every cell has both, so a line redrawn in part still says where it is.
func KittyLines(id, cols, rows int) []string {
	out := make([]string, rows)
	for r := range rows {
		var b strings.Builder
		fmt.Fprintf(&b, "\x1b[38;5;%dm", id)
		for c := range cols {
			b.WriteRune(kitty.Placeholder)
			b.WriteRune(kitty.Diacritic(r))
			b.WriteRune(kitty.Diacritic(c))
		}
		b.WriteString("\x1b[39m")
		out[r] = b.String()
	}
	return out
}
