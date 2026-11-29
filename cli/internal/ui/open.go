package ui

// The picker (o, or Enter on a message): a message's links and files, opened here (docs/CLI.md §5). A link goes to
// the browser; a file to a program by its kind, by URL where the player streams (mpv), else downloaded first.

import (
	"context"
	"fmt"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/border-radius/chirkle/cli/internal/media"
	"github.com/border-radius/chirkle/cli/internal/render"
)

// download is a file on its way to the temporary folder.
type download struct {
	item     media.Item
	progress *media.Progress
	cancel   context.CancelFunc
}

type (
	downloaded struct {
		dl   *download
		path string
		err  error
	}
	downloadTick struct{ dl *download } // one chain per download: a replaced one's ends
)

// Close removes the files downloaded for opening (main calls it after the program ends).
func (a *App) Close() { a.opener.Close() }

func (a *App) showPicker(items []media.Item) {
	a.picker, a.pickSel = items, 0
}

func (a *App) pickerKey(key string) tea.Cmd {
	items := a.picker
	pick := func(i int, copyIt bool) tea.Cmd {
		a.picker = nil
		if copyIt {
			return a.copyLink(items[i].URL, "Copied ")
		}
		return a.openItem(items[i])
	}
	switch key {
	case "esc", "q":
		a.picker = nil
		return nil
	case "up", "k", "ctrl+p":
		a.pickSel = (a.pickSel + len(items) - 1) % len(items)
		return nil
	case "down", "j", "ctrl+n":
		a.pickSel = (a.pickSel + 1) % len(items)
		return nil
	case "enter":
		return pick(a.pickSel, false)
	case "y":
		return pick(a.pickSel, true)
	}
	copyIt := false
	if strings.HasPrefix(key, "alt+") { // alt+digit: copy instead of open
		copyIt, key = true, strings.TrimPrefix(key, "alt+")
	}
	if len(key) == 1 && key[0] >= '1' && key[0] <= '9' {
		if i := int(key[0] - '1'); i < len(items) {
			return pick(i, copyIt)
		}
	}
	return nil
}

func (a *App) copyLink(u, why string) tea.Cmd {
	return tea.Batch(tea.SetClipboard(u), a.say(why+u))
}

// openItem opens a link or a file, or copies its link where nothing started here could be seen (over SSH).
func (a *App) openItem(it media.Item) tea.Cmd {
	o := a.opener
	if o.Base != a.c.Base { // switched accounts (U)
		o.Base = a.c.Base
	}
	if !o.CanShow() {
		return a.copyLink(it.URL, "No display to open it on; copied the link: ")
	}
	if it.Kind == "link" {
		if err := o.OpenLink(it.URL); err != nil {
			return a.copyLink(it.URL, "Couldn't open a browser; copied the link: ")
		}
		return a.say("Opened " + it.URL)
	}
	if o.Streams(it) {
		if err := o.Stream(it); err != nil {
			return a.copyLink(it.URL, "Couldn't start the player ("+render.OneLine(err.Error())+"); copied the link: ")
		}
		return a.say("Playing " + it.Label)
	}
	if a.dl != nil {
		a.dl.cancel()
	}
	ctx, cancel := context.WithCancel(context.Background())
	dl := &download{item: it, progress: &media.Progress{}, cancel: cancel}
	a.dl = dl
	return tea.Batch(func() tea.Msg {
		p, err := o.Download(ctx, it, dl.progress)
		return downloaded{dl: dl, path: p, err: err}
	}, tickDownload(dl))
}

func tickDownload(dl *download) tea.Cmd {
	return tea.Tick(250*time.Millisecond, func(time.Time) tea.Msg { return downloadTick{dl} })
}

// cancelDownload stops the download under way (Esc while one runs).
func (a *App) cancelDownload() tea.Cmd {
	a.dl.cancel()
	a.dl = nil
	return a.say("Download cancelled")
}

// downloadMsg handles a finished download and the ticks that redraw its progress.
func (a *App) downloadMsg(msg tea.Msg) tea.Cmd {
	switch m := msg.(type) {
	case downloadTick:
		if m.dl == a.dl {
			return tickDownload(m.dl)
		}
	case downloaded:
		if m.dl != a.dl { // cancelled, or replaced by another
			return nil
		}
		a.dl = nil
		it := m.dl.item
		if m.err != nil {
			return a.say("Couldn't download " + it.Label + ": " + render.OneLine(m.err.Error()))
		}
		if err := a.opener.OpenFile(it, m.path); err != nil {
			return a.copyLink(it.URL, "Couldn't open "+it.Label+"; copied the link: ")
		}
		return a.say("Opened " + it.Label)
	}
	return nil
}

func (a *App) downloadStatus() string {
	s := "Downloading " + a.dl.item.Label + "…"
	if p := a.dl.progress.Percent(); p >= 0 {
		s += fmt.Sprintf(" %d%%", p)
	}
	return s + " · esc cancel"
}

func (a *App) pickerView() string {
	var b strings.Builder
	b.WriteString(a.st.Bold.Render("Open") + a.st.Muted.Render("  ↑↓ enter or 1–9 open · y alt+1–9 copy the link · esc close") + "\n")
	for i, it := range a.picker {
		if i >= 9 {
			b.WriteString(a.st.Muted.Render(fmt.Sprintf("   … %d more (↓)", len(a.picker)-9)) + "\n")
			break
		}
		label := it.Label
		if it.Kind != "link" {
			label = a.st.Accent.Render("["+it.Kind+"]") + " " + label
		}
		row := fmt.Sprintf("%d  %s", i+1, label)
		if i == a.pickSel {
			row = a.st.Selected.Render("› ") + row
		} else {
			row = "  " + row
		}
		b.WriteString(ansi.Truncate(row, max(20, a.w-8), "…") + "\n")
	}
	if a.pickSel >= 9 { // the highlighted one is past the numbered rows
		it := a.picker[a.pickSel]
		b.WriteString(a.st.Selected.Render(ansi.Truncate("› "+it.Label, max(20, a.w-8), "…")) + "\n")
	}
	return strings.TrimRight(b.String(), "\n")
}
