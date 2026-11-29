package preview

import (
	"slices"

	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
)

// kittyQuery asks whether the terminal speaks the kitty graphics protocol: a 1×1 image it is to check, not keep.
// One that does answers "i=31;OK".
const kittyQuery = "\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\"

// cellSizeQuery and windowSizeQuery ask for a cell's and the window's size in pixels (XTWINOPS 16 and 14): Sixel
// needs them to size its pictures to the cells.
const (
	cellSizeQuery   = "\x1b[16t"
	windowSizeQuery = "\x1b[14t"
)

// Detector finds the mode from the environment and the terminal's answers to Queries, which end with a Primary
// Device Attributes request (DA1): terminals answer in order, so by its answer every other one has come.
type Detector struct {
	Mode   Mode
	Tmux   bool
	Done   bool // the mode is settled
	forced bool

	kitty, noKitty bool
	cellW, cellH   int
	winW, winH     int // the window in pixels
}

// NewDetector decides what it can from the environment: CHIRKLE_IMAGES (off, blocks, kitty, sixel, iterm2) wins;
// iTerm2 and WezTerm say who they are (iTerm2 over SSH too, by LC_TERMINAL); Konsole answers the kitty query but
// has no placeholders. Until the answers come, previews are half blocks.
func NewDetector(env func(string) string) *Detector {
	d := &Detector{Mode: Blocks, Tmux: env("TMUX") != ""}
	if m, ok := ParseMode(env("CHIRKLE_IMAGES")); ok {
		d.Mode, d.forced = m, true
		d.Done = m != Sixel // still needs the cell size
		return d
	}
	term, lc := env("TERM_PROGRAM"), env("LC_TERMINAL")
	if !d.Tmux && (term == "iTerm.app" || lc == "iTerm2" || term == "WezTerm") {
		d.Mode, d.Done = ITerm2, true
		return d
	}
	d.noKitty = env("KONSOLE_VERSION") != ""
	return d
}

// Queries is what to ask the terminal at start ("" when nothing is left to ask).
func (d *Detector) Queries() string {
	switch {
	case d.Done:
		return ""
	case d.forced: // Sixel, by name: the cell size only
		return cellSizeQuery + windowSizeQuery + ansi.RequestPrimaryDeviceAttributes
	}
	q := kittyQuery
	if d.Tmux {
		q = ansi.TmuxPassthrough(q) // tmux answers for itself otherwise; needs allow-passthrough
	}
	return q + cellSizeQuery + windowSizeQuery + ansi.RequestPrimaryDeviceAttributes
}

// Resized is what to ask again when the window changes: the cell size, which a font change moves.
func (d *Detector) Resized() string {
	if d.Mode == Sixel {
		return cellSizeQuery + windowSizeQuery
	}
	return ""
}

// Msg takes a terminal's answer; cols and rows are the window's size in cells. It says whether the mode or the
// cell size changed.
func (d *Detector) Msg(msg any, cols, rows int) bool {
	switch m := msg.(type) {
	case uv.KittyGraphicsEvent:
		if m.Options.ID == 31 && string(m.Payload) == "OK" && !d.noKitty {
			d.kitty = true
		}
	case uv.CellSizeEvent:
		if m.Width > 0 && m.Height > 0 {
			d.cellW, d.cellH = m.Width, m.Height
			return d.Done && d.Mode == Sixel
		}
	case uv.PixelSizeEvent:
		if m.Width > 0 && m.Height > 0 {
			d.winW, d.winH = m.Width, m.Height
			return d.Done && d.Mode == Sixel
		}
	case uv.PrimaryDeviceAttributesEvent:
		if d.Done {
			return false
		}
		d.Done = true
		was := d.Mode
		switch {
		case d.forced:
		case d.kitty:
			d.Mode = Kitty
		case slices.Contains(m, 4):
			d.Mode = Sixel
		default:
			d.Mode = Blocks
		}
		if d.Mode == Sixel {
			if w, _ := d.Cell(cols, rows); w == 0 {
				d.Mode = Blocks // a picture of the wrong size would paint over the text around it
			}
		}
		return d.Mode != was || d.Mode == Sixel
	}
	return false
}

// Cell is a cell's size in pixels: as the terminal said, else the window's divided by its cells; 0, 0 unknown.
func (d *Detector) Cell(cols, rows int) (w, h int) {
	if d.cellW > 0 {
		return d.cellW, d.cellH
	}
	if d.winW > 0 && cols > 0 && rows > 0 {
		return d.winW / cols, d.winH / rows
	}
	return 0, 0
}
