// Package media opens a message's files with the programs on this computer (docs/CLI.md §5): a video or audio
// streamed by its URL where the player can (mpv), anything else downloaded to a temporary folder first and opened
// from there. The folder is removed when the viewer exits (for a program chirk waits on) or when chirk quits, and
// folders left by a chirk that didn't quit cleanly are removed on the next start.
//
// Nothing from the server reaches a command line but the file's URL (on the account's own server) and a path chirk
// made: the temporary file is named by chirk, with an extension from the contract's lists, never by the sender.
package media

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"

	"github.com/border-radius/chirkle/cli/internal/config"
	"github.com/border-radius/chirkle/cli/internal/contract"
)

// Item is a thing in a message the picker can open: a link from the text, or one of its files.
type Item struct {
	Label string // what the picker shows (cleaned): the URL, or the file's name
	URL   string
	Kind  string // link | image | video | audio | file
	File  string // the stored file name (files only): where the extension comes from
}

var safeExt = regexp.MustCompile(`^[a-z0-9]{1,10}$`)

// ext is the extension the temporary file gets: the stored name's, if it is plain letters and digits.
func ext(file string) string {
	e := strings.TrimPrefix(strings.ToLower(path.Ext(file)), ".")
	if safeExt.MatchString(e) {
		return "." + e
	}
	return ""
}

// mpvArgs is how mpv plays a URL: no terminal (it would draw over chirk and read its keys), no yt-dlp (the URL is
// a file on the server, nothing to resolve), a window even for audio, and "--" so the URL is never an option.
const mpvArgs = "--no-terminal --no-ytdl --force-window=immediate --"

// Opener opens items. Its zero value isn't usable: make one with New.
type Opener struct {
	Base     string            // the server: only its /api/files/ URLs are streamed or downloaded
	Commands map[string]string // kind → command ({url} streams, {file} downloads first); open.json
	HTTP     *http.Client
	Env      func(string) string
	LookPath func(string) (string, error)
	Start    func(*exec.Cmd) error // starts a program (tests swap it)
	GOOS     string

	mu  sync.Mutex
	dir string // this run's temporary folder, made on the first download
}

// New makes an opener for a server, with the commands from open.json.
func New(base string) *Opener {
	return &Opener{
		Base: base, Commands: LoadCommands(), HTTP: &http.Client{}, Env: os.Getenv, LookPath: exec.LookPath,
		Start: func(c *exec.Cmd) error { return c.Start() }, GOOS: runtime.GOOS,
	}
}

// CommandsPath is open.json, next to the accounts file.
func CommandsPath() string {
	p, err := config.Path()
	if err != nil {
		return ""
	}
	return filepath.Join(filepath.Dir(p), "open.json")
}

// LoadCommands reads open.json: {"image": "imv {file}", "video": "mpv {url}", "audio": …, "file": …}. A missing
// or unreadable file is no commands (the defaults).
func LoadCommands() map[string]string {
	raw, err := os.ReadFile(CommandsPath())
	if err != nil {
		return nil
	}
	var m map[string]string
	if json.Unmarshal(raw, &m) != nil {
		return nil
	}
	return m
}

// CanShow says whether a program started here can be seen: not over SSH without a forwarded display, and not on a
// Linux console without X or Wayland. Where it can't, the picker copies the link instead (OSC 52).
func (o *Opener) CanShow() bool {
	switch o.GOOS {
	case "darwin", "windows":
		return o.Env("SSH_CONNECTION") == "" && o.Env("SSH_TTY") == ""
	}
	return o.Env("DISPLAY") != "" || o.Env("WAYLAND_DISPLAY") != ""
}

// own says whether u is a file on the account's server.
func (o *Opener) own(u string) bool {
	return strings.HasPrefix(u, o.Base+"/api/files/") && (strings.HasPrefix(u, "https://") || strings.HasPrefix(u, "http://"))
}

// command is the program for a kind: the configured one, else mpv for video and audio when it is installed, else
// none (the system's opener on a downloaded file).
func (o *Opener) command(kind string) []string {
	if c := strings.TrimSpace(o.Commands[kind]); c != "" {
		return strings.Fields(c)
	}
	if kind == "video" || kind == "audio" {
		if _, err := o.LookPath("mpv"); err == nil {
			return append([]string{"mpv"}, append(strings.Fields(mpvArgs), "{url}")...)
		}
	}
	return nil
}

func fill(argv []string, token, value string) []string {
	out := make([]string, len(argv))
	for i, a := range argv {
		out[i] = strings.ReplaceAll(a, token, value)
	}
	return out
}

func has(argv []string, token string) bool {
	return slices.ContainsFunc(argv, func(a string) bool { return strings.Contains(a, token) })
}

// Streams says whether the item opens by its URL, without a download.
func (o *Opener) Streams(it Item) bool {
	argv := o.command(it.Kind)
	return it.Kind != "link" && o.own(it.URL) && argv != nil && has(argv, "{url}") && !has(argv, "{file}")
}

// Stream starts the item's player on its URL.
func (o *Opener) Stream(it Item) error {
	if !o.Streams(it) {
		return errors.New("not streamed")
	}
	argv := fill(o.command(it.Kind), "{url}", it.URL)
	c := exec.Command(argv[0], argv[1:]...)
	detach(c)
	if err := o.Start(c); err != nil {
		return err
	}
	go c.Wait()
	return nil
}

// OpenLink opens a link from a message's text with the system's opener (the browser, mostly).
func (o *Opener) OpenLink(u string) error {
	c := o.system(u)
	if err := o.Start(c); err != nil {
		return err
	}
	go c.Wait()
	return nil
}

func (o *Opener) system(target string) *exec.Cmd {
	var c *exec.Cmd
	switch o.GOOS {
	case "darwin":
		c = exec.Command("open", target)
	case "windows":
		c = exec.Command("rundll32", "url.dll,FileProtocolHandler", target)
	default:
		c = exec.Command("xdg-open", target)
	}
	detach(c)
	return c
}

// detach leaves the program's stdin, stdout and stderr on the null device (exec's default for nil), so nothing it
// prints lands on chirk's screen; on Unix it also gets its own process group, so the terminal's signals stay chirk's.
func detach(c *exec.Cmd) {
	c.Stdin, c.Stdout, c.Stderr = nil, nil, nil
	setpgid(c)
}

// Progress is a download's state, read by the status line while it runs.
type Progress struct {
	Done, Total atomic.Int64 // bytes; Total 0 while unknown
}

// Percent is how far along the download is, or -1 while the size is unknown.
func (p *Progress) Percent() int {
	t := p.Total.Load()
	if t <= 0 {
		return -1
	}
	return int(min(100, p.Done.Load()*100/t))
}

// maxBytes is the most a download may be: the server's attachment limit, with room to spare.
var maxBytes = int64(contract.Limits.AttachmentBytes) * 2

// Download saves the item's file to this run's temporary folder and returns its path.
func (o *Opener) Download(ctx context.Context, it Item, p *Progress) (string, error) {
	if !o.own(it.URL) {
		return "", errors.New("not a file on this server")
	}
	dir, err := o.tempDir()
	if err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, it.URL, nil)
	if err != nil {
		return "", err
	}
	res, err := o.HTTP.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("the server said %s", res.Status)
	}
	if res.ContentLength > maxBytes {
		return "", errors.New("the file is too big")
	}
	if p != nil && res.ContentLength > 0 {
		p.Total.Store(res.ContentLength)
	}
	f, err := os.CreateTemp(dir, "file-*"+ext(it.File))
	if err != nil {
		return "", err
	}
	_, err = io.Copy(f, io.LimitReader(&counter{r: res.Body, p: p}, maxBytes+1))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if fi, serr := os.Stat(f.Name()); err == nil && serr == nil && fi.Size() > maxBytes {
		err = errors.New("the file is too big")
	}
	if err != nil {
		os.Remove(f.Name())
		return "", err
	}
	return f.Name(), nil
}

type counter struct {
	r io.Reader
	p *Progress
}

func (c *counter) Read(b []byte) (int, error) {
	n, err := c.r.Read(b)
	if c.p != nil {
		c.p.Done.Add(int64(n))
	}
	return n, err
}

// OpenFile opens a downloaded file: with the kind's {file} command, waiting on it and removing the file when it
// exits; or with the system's opener, which hands off at once, so the file stays until chirk quits.
func (o *Opener) OpenFile(it Item, file string) error {
	argv := o.command(it.Kind)
	if argv == nil || !has(argv, "{file}") {
		c := o.system(file)
		if err := o.Start(c); err != nil {
			os.Remove(file)
			return err
		}
		go c.Wait()
		return nil
	}
	argv = fill(argv, "{file}", file)
	c := exec.Command(argv[0], argv[1:]...)
	detach(c)
	if err := o.Start(c); err != nil {
		os.Remove(file)
		return err
	}
	go func() {
		c.Wait()
		os.Remove(file)
	}()
	return nil
}

const dirPrefix = "chirk-"

func (o *Opener) tempDir() (string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.dir == "" {
		d, err := os.MkdirTemp("", dirPrefix+strconv.Itoa(os.Getpid())+"-") // mode 0700
		if err != nil {
			return "", err
		}
		o.dir = d
	}
	return o.dir, nil
}

// Close removes this run's temporary folder.
func (o *Opener) Close() {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.dir != "" {
		os.RemoveAll(o.dir)
		o.dir = ""
	}
}

// Sweep removes temporary folders left by runs of chirk that have ended without quitting cleanly.
func Sweep() {
	entries, err := os.ReadDir(os.TempDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		rest, ok := strings.CutPrefix(e.Name(), dirPrefix)
		if !ok || !e.IsDir() {
			continue
		}
		pid, err := strconv.Atoi(strings.SplitN(rest, "-", 2)[0])
		if err != nil || pid == os.Getpid() || alive(pid) {
			continue
		}
		os.RemoveAll(filepath.Join(os.TempDir(), e.Name()))
	}
}

func alive(pid int) bool {
	p, err := os.FindProcess(pid)
	if err != nil {
		return false // Windows: no such process
	}
	defer p.Release()
	if runtime.GOOS == "windows" {
		return true
	}
	err = p.Signal(syscall.Signal(0))
	return err == nil || errors.Is(err, syscall.EPERM)
}
