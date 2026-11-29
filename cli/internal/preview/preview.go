// Package preview draws a message's images and video posters in the terminal (docs/CLI.md §5), four ways:
//
//   - Blocks: "▀" half blocks in two colours each, so a cell is two pixels. Plain styled text: any terminal with
//     colour, through tmux and SSH, redrawn and scrolled like any other line.
//   - Kitty: the kitty graphics protocol's Unicode placeholders (kitty, Ghostty). The image is sent once; the cells
//     are text naming it (its id in the foreground colour, the row and column in diacritics), so they scroll and
//     redraw like text too.
//   - Sixel (foot, xterm, Windows Terminal, Konsole) and ITerm2 (iTerm2, WezTerm): pictures the terminal paints over
//     cells, which Bubble Tea's renderer knows nothing of. The cells are reserved with markers that Extract finds in
//     the frame and Gfx paints over after the renderer has written it (gfx.go).
//
// Nothing a sender wrote reaches these sequences: the pictures are the server's thumbnails and posters, decoded here
// and encoded again by this package.
package preview

import (
	"net/url"
	"path"
	"slices"
	"strings"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/contract"
)

// Mode is how previews are drawn.
type Mode int

const (
	Off Mode = iota
	Blocks
	Kitty
	Sixel
	ITerm2
)

var modeNames = []string{"off", "blocks", "kitty", "sixel", "iterm2"}

func (m Mode) String() string {
	if int(m) < len(modeNames) {
		return modeNames[m]
	}
	return "off"
}

// ParseMode reads a mode's name (CHIRKLE_IMAGES).
func ParseMode(s string) (Mode, bool) {
	i := slices.Index(modeNames, strings.ToLower(strings.TrimSpace(s)))
	return Mode(max(i, 0)), i >= 0
}

// Painted says whether the mode's pictures are painted over the frame by Gfx (Sixel, ITerm2).
func (m Mode) Painted() bool { return m == Sixel || m == ITerm2 }

// The images the server makes thumbnails of (server/files.go thumbExt), and the size asked for: fitted within
// 480×240, the one the web's message list uses.
var thumbExt = []string{"jpg", "jpeg", "png", "gif", "webp"}

const thumb = "480x240f"

// Source is where a file's preview comes from, and its size where the server said (else a likely shape).
type Source struct {
	URL  string
	W, H int
}

// SourceOf is a file's preview: an image's thumbnail, or a video's poster frame; none for anything else. The kind
// is the stored file's, as render.Kind and the server decide it.
func SourceOf(base string, m api.Message, file string, fileURL func(message, file string) string) (Source, bool) {
	ext := strings.TrimPrefix(strings.ToLower(path.Ext(file)), ".")
	src := m.FileSource(file)
	w, h := 4, 3
	if d, ok := m.FileDims[file]; ok && d[0] > 0 && d[1] > 0 {
		w, h = d[0], d[1]
	}
	switch {
	case slices.Contains(thumbExt, ext):
		return Source{URL: fileURL(src, file) + "?thumb=" + thumb, W: w, H: h}, true
	case slices.Contains(contract.Files.Video, ext):
		if _, ok := m.FileDims[file]; !ok {
			w, h = 16, 9
		}
		return Source{URL: base + "/api/chat/posters/" + url.PathEscape(src) + "/" + url.PathEscape(file), W: w, H: h}, true
	}
	return Source{}, false
}

// Fit is the cells a w×h picture takes, at most maxCols × maxRows, keeping its shape on cells twice as tall as
// wide. It depends on the size alone, not on how it is drawn, so a preview is as tall before its picture has come
// and in every mode.
func Fit(w, h, maxCols, maxRows int) (cols, rows int) {
	if w <= 0 || h <= 0 || maxCols <= 0 || maxRows <= 0 {
		return 0, 0
	}
	rows = maxRows
	cols = (2*w*rows + h/2) / h
	if cols > maxCols {
		cols = maxCols
		rows = max(1, (h*cols+w)/(2*w))
	}
	return max(cols, 1), min(rows, maxRows)
}
