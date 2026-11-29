package ui

// Previews of images and video posters under their file's line (docs/CLI.md §5; internal/preview draws them).
// messageLines lays out every message, so a file's preview rows are first sentinels ("\x00pv<ref>.<row>", which
// nothing from the server can contain: Clean drops NUL); roomView fills in only the rows on screen, so only the
// pictures on screen are fetched.

import (
	"fmt"
	"os"
	"strings"

	tea "charm.land/bubbletea/v2"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/api"
	"github.com/border-radius/chirkle/cli/internal/preview"
)

// At most this big: a glance, not a viewer (Enter opens it).
const (
	previewCols = 36
	previewRows = 8
)

type previews struct {
	det    *preview.Detector
	off    bool // M
	loader *preview.Loader
	gfx    *preview.Gfx // nil without a terminal (tests)
	width  ansi.Method  // how the renderer counts columns: as Bubble Tea decides, by the answer to mode 2027

	refs     []previewRef // this frame's
	resolved map[int][]string
	slots    []preview.Slot // this frame's Sixel / iTerm2 pictures

	sent   map[int]bool   // kitty ids sent to the terminal
	placed map[int][2]int // kitty id → the cols, rows of its placement
}

type previewRef struct {
	src        preview.Source
	cols, rows int
}

type previewLoaded struct{}

func newPreviews() previews {
	return previews{
		det: preview.NewDetector(os.Getenv), loader: preview.NewLoader(),
		resolved: map[int][]string{}, sent: map[int]bool{}, placed: map[int][2]int{},
	}
}

// SetGfx is where the pictures are written: the program's output (main).
func (a *App) SetGfx(g *preview.Gfx) { a.pv.gfx = g }

func (a *App) previewMode() preview.Mode {
	if a.pv.off {
		return preview.Off
	}
	return a.pv.det.Mode
}

// previewInit asks the terminal what it can draw, and waits for pictures.
func (a *App) previewInit() tea.Cmd {
	cmds := []tea.Cmd{a.waitPreview()}
	if q := a.pv.det.Queries(); q != "" {
		cmds = append(cmds, tea.Raw(q))
	}
	return tea.Batch(cmds...)
}

func (a *App) waitPreview() tea.Cmd {
	ch := a.pv.loader.Done
	return func() tea.Msg {
		<-ch
		return previewLoaded{}
	}
}

// previewMsg handles what concerns previews: a picture come (drawn by the redraw after any message), the
// terminal's answers, a resize. ok is false for anything else.
func (a *App) previewMsg(msg tea.Msg) (cmd tea.Cmd, ok bool) {
	switch m := msg.(type) {
	case previewLoaded:
		return a.waitPreview(), true
	case tea.ModeReportMsg:
		if m.Mode == ansi.ModeUnicodeCore && (m.Value == ansi.ModeReset || m.Value == ansi.ModeSet || m.Value == ansi.ModePermanentlySet) {
			a.pv.width = ansi.GraphemeWidth // the renderer turns 2027 on and counts so (tea.go)
		}
		return nil, false
	case uv.KittyGraphicsEvent, uv.CellSizeEvent, uv.PixelSizeEvent, uv.PrimaryDeviceAttributesEvent:
		a.pv.det.Msg(m, a.w, a.h)
		return nil, true
	}
	return nil, false
}

// previewResized asks the cell size again (Sixel sizes its pictures by it).
func (a *App) previewResized() tea.Cmd {
	if q := a.pv.det.Resized(); q != "" {
		return tea.Raw(q)
	}
	return nil
}

func (a *App) togglePreviews() tea.Cmd {
	a.pv.off = !a.pv.off
	if a.pv.off {
		return a.say("Previews off (M turns them on)")
	}
	return a.say("Previews on: " + a.pv.det.Mode.String())
}

// previewLines is render.Options.Preview: the sentinel rows of a file's preview, as tall as it will be.
func (a *App) previewLines(m api.Message, file string, w int) []string {
	mode := a.previewMode()
	if mode == preview.Off || m.Deleted {
		return nil
	}
	src, ok := preview.SourceOf(a.c.Base, m, file, a.c.FileURL)
	if !ok {
		return nil
	}
	cols, rows := preview.Fit(src.W, src.H, min(previewCols, w), previewRows)
	if cols < 2 || rows < 1 {
		return nil
	}
	if st, _ := a.pv.loader.Peek(src.URL); st == preview.Failed {
		a.pv.loader.Retry(src.URL) // a new video's poster may not be made yet
		return nil                 // just the file's line meanwhile
	}
	ref := len(a.pv.refs)
	a.pv.refs = append(a.pv.refs, previewRef{src, cols, rows})
	out := make([]string, rows)
	for r := range out {
		out[r] = fmt.Sprintf("\x00pv%d.%d", ref, r)
	}
	return out
}

// previewRow is the row a sentinel stands for, fetching its picture the first time one of its rows is on screen.
func (a *App) previewRow(sentinel string) string {
	var ref, row int
	if _, err := fmt.Sscanf(sentinel, "\x00pv%d.%d", &ref, &row); err != nil || ref >= len(a.pv.refs) {
		return ""
	}
	lines, ok := a.pv.resolved[ref]
	if !ok {
		lines = a.resolvePreview(a.pv.refs[ref])
		a.pv.resolved[ref] = lines
	}
	if row < len(lines) {
		return lines[row]
	}
	return ""
}

func (a *App) resolvePreview(p previewRef) []string {
	st, e := a.pv.loader.Get(p.src.URL)
	if st != preview.Ready {
		return preview.Blank(p.cols, p.rows)
	}
	tmux := a.pv.det.Tmux
	switch a.previewMode() {
	case preview.Kitty:
		if e.ID == 0 {
			return e.Blocks(p.cols, p.rows)
		}
		if !a.pv.sent[e.ID] {
			a.pv.gfx.Queue(preview.KittyTransmit(e.ID, e.PNG(), tmux))
			a.pv.sent[e.ID] = true
			delete(a.pv.placed, e.ID)
		}
		if a.pv.placed[e.ID] != [2]int{p.cols, p.rows} {
			a.pv.gfx.Queue(preview.KittyPlace(e.ID, p.cols, p.rows, tmux))
			a.pv.placed[e.ID] = [2]int{p.cols, p.rows}
		}
		return preview.KittyLines(e.ID, p.cols, p.rows)
	case preview.Sixel, preview.ITerm2:
		slot := len(a.pv.slots)
		if slot >= 256 {
			return preview.Blank(p.cols, p.rows)
		}
		a.pv.slots = append(a.pv.slots, preview.Slot{Key: p.src.URL, Img: e.Img, Cols: p.cols, Rows: p.rows})
		return preview.MarkerLines(slot, p.cols, p.rows)
	}
	return e.Blocks(p.cols, p.rows)
}

// previewFrameStart forgets the last frame's previews, and deletes from the terminal the kitty pictures the cache
// let go (before anything is sent under their ids again).
func (a *App) previewFrameStart() {
	a.pv.refs = a.pv.refs[:0]
	clear(a.pv.resolved)
	a.pv.slots = a.pv.slots[:0]
	for _, id := range a.pv.loader.Evicted() {
		if a.pv.sent[id] {
			a.pv.gfx.Queue(preview.KittyDelete(id, a.pv.det.Tmux))
		}
		delete(a.pv.sent, id)
		delete(a.pv.placed, id)
	}
}

// previewFrameEnd finds the Sixel and iTerm2 pictures' cells in the frame and gives them to Gfx to paint.
func (a *App) previewFrameEnd(content string) string {
	mode := a.previewMode()
	cw, ch := a.pv.det.Cell(a.w, a.h)
	if !mode.Painted() {
		a.pv.gfx.Set(mode, a.pv.det.Tmux, cw, ch, nil, nil)
		return content
	}
	content, place := preview.Extract(content, a.pv.slots, a.pv.width)
	a.pv.gfx.Set(mode, a.pv.det.Tmux, cw, ch, a.pv.slots, place)
	return content
}

// ClosePreviews deletes the kitty pictures sent (main, after the program ends).
func (a *App) ClosePreviews() string {
	var b strings.Builder
	for id := range a.pv.sent {
		b.WriteString(preview.KittyDelete(id, a.pv.det.Tmux))
	}
	return b.String()
}
