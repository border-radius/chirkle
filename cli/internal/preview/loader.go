package preview

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/gif" // the thumbnail formats (thumbExt); the poster is a JPEG
	_ "image/jpeg"
	"image/png"
	"io"
	"net/http"
	"sync"
	"time"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"github.com/border-radius/chirkle/cli/internal/contract"
)

// State is where a preview's picture is.
type State int

const (
	Loading State = iota
	Ready
	Failed
)

// Pictures are kept at most this size (a 36-column preview is about 360 pixels wide), and at most maxEntries of
// them, the least recently drawn going first.
const (
	keepW, keepH = 480, 480
	maxEntries   = 48
	maxPixels    = 40_000_000 // decoded, before scaling: a thumbnail is far less; refuses a decompression bomb
)

// maxBytes is the most fetched: a thumbnail is far less, but where the server has none it sends the file itself,
// which may be as big as an attachment can be.
var maxBytes = int64(contract.Limits.AttachmentBytes)

// Entry is one picture. Img is set once, before State becomes Ready, and never changed after.
type Entry struct {
	State State
	Img   image.Image
	ID    int // its kitty image id (16–255: an 8-bit colour, which no colour profile rewrites)

	used     uint64
	blocks   map[[2]int][]string // drawn half blocks by cols, rows (the event loop's only)
	png      []byte
	tries    int       // failures so far
	failedAt time.Time // the last one
	retrying bool
}

// retryAfter is how long after its tries-th failure a picture is asked for again: a video's poster is made by the
// server's worker after the upload, so a new video's first try can come too soon.
func retryAfter(tries int) time.Duration {
	return min(15*time.Second<<min(tries-1, 6), 10*time.Minute)
}

// Loader fetches pictures, a few at a time, and tells Done each URL that has come (or failed).
type Loader struct {
	HTTP *http.Client
	Done chan string

	mu      sync.Mutex
	entries map[string]*Entry
	tick    uint64
	sem     chan struct{}
	ids     []int // free kitty ids
	evicted []int // kitty ids of pictures let go, to delete from the terminal
}

// NewLoader makes a loader.
func NewLoader() *Loader {
	l := &Loader{
		HTTP: &http.Client{Timeout: 30 * time.Second}, Done: make(chan string, 256),
		entries: map[string]*Entry{}, sem: make(chan struct{}, 4),
	}
	for id := 255; id >= 16; id-- {
		l.ids = append(l.ids, id)
	}
	return l
}

// Get is a URL's picture, fetched the first time it is asked for. Only what is on screen is asked for.
func (l *Loader) Get(url string) (State, *Entry) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.tick++
	if e := l.entries[url]; e != nil {
		e.used = l.tick
		return e.State, e
	}
	l.evict()
	e := &Entry{used: l.tick}
	if n := len(l.ids); n > 0 {
		e.ID, l.ids = l.ids[n-1], l.ids[:n-1]
	}
	l.entries[url] = e
	go l.fetch(url, e)
	return Loading, e
}

// evict lets the least recently drawn picture go when the cache is full.
func (l *Loader) evict() {
	for len(l.entries) >= maxEntries || (len(l.ids) == 0 && len(l.entries) > 0) {
		var oldest string
		for u, e := range l.entries {
			if e.State != Loading && (oldest == "" || e.used < l.entries[oldest].used) {
				oldest = u
			}
		}
		if oldest == "" {
			return
		}
		if id := l.entries[oldest].ID; id != 0 {
			l.ids = append(l.ids, id)
			l.evicted = append(l.evicted, id)
		}
		delete(l.entries, oldest)
	}
}

// Evicted takes the kitty ids let go since it was last asked.
func (l *Loader) Evicted() []int {
	l.mu.Lock()
	defer l.mu.Unlock()
	ids := l.evicted
	l.evicted = nil
	return ids
}

func (l *Loader) fetch(url string, e *Entry) {
	l.sem <- struct{}{}
	img, err := fetchImage(context.Background(), l.HTTP, url)
	<-l.sem
	l.mu.Lock()
	e.retrying = false
	if err != nil {
		e.State, e.failedAt = Failed, time.Now()
		e.tries++
	} else {
		e.Img, e.State = img, Ready
	}
	l.mu.Unlock()
	select {
	case l.Done <- url:
	default: // a redraw is coming for the others anyway
	}
}

func fetchImage(ctx context.Context, c *http.Client, url string) (image.Image, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := c.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s", res.Status)
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(raw)) > maxBytes {
		return nil, errors.New("too big")
	}
	return decode(raw)
}

// decode reads a picture, refusing one too large to decode before decoding it, and keeps it at most keepW×keepH.
func decode(raw []byte) (image.Image, error) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, errors.New("bad size")
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	w, h := fitPx(cfg.Width, cfg.Height, keepW, keepH)
	if w < cfg.Width || h < cfg.Height {
		return scale(img, w, h), nil
	}
	return img, nil
}

// fitPx is the largest size of w×h's shape within bw×bh (never larger than it is).
func fitPx(w, h, bw, bh int) (int, int) {
	if w <= 0 || h <= 0 || bw <= 0 || bh <= 0 {
		return 0, 0
	}
	if w <= bw && h <= bh {
		return w, h
	}
	if w*bh > h*bw { // wider than the box
		return bw, max(1, h*bw/w)
	}
	return max(1, w*bh/h), bh
}

// fitInto is fitPx allowed to grow the picture, for drawing it into cells.
func fitInto(w, h, bw, bh int) (int, int) {
	if w <= 0 || h <= 0 || bw <= 0 || bh <= 0 {
		return 0, 0
	}
	if w*bh > h*bw {
		return bw, max(1, h*bw/w)
	}
	return max(1, w*bh/h), bh
}

func scale(img image.Image, w, h int) *image.NRGBA {
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	draw.ApproxBiLinear.Scale(dst, dst.Bounds(), img, img.Bounds(), draw.Src, nil)
	return dst
}

// PNG is the picture as a PNG, for kitty (made once; the event loop's only).
func (e *Entry) PNG() []byte {
	if e.png == nil && e.Img != nil {
		var b bytes.Buffer
		if png.Encode(&b, e.Img) == nil {
			e.png = b.Bytes()
		}
	}
	return e.png
}

// Peek is a URL's state without fetching it (Loading for one never asked for).
func (l *Loader) Peek(url string) (State, *Entry) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if e := l.entries[url]; e != nil {
		return e.State, e
	}
	return Loading, nil
}

// Retry asks again in the background for a picture that failed, once its wait is over. It stays Failed (drawn as
// nothing, no rows kept for it) until one comes, so a picture that is never made doesn't blink.
func (l *Loader) Retry(url string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	e := l.entries[url]
	if e == nil || e.State != Failed || e.retrying || time.Since(e.failedAt) < retryAfter(e.tries) {
		return
	}
	e.retrying = true
	go l.fetch(url, e)
}
