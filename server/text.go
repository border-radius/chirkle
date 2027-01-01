package main

// What message search matches (§29, messages.text_key), as pb_hooks/lib/text.js searchKey: the text without invisible
// characters, NFKC, full case folding by upper then lower (so "ß" matches "SS"), and "İ" as "i". Checked against
// shared/vectors/text.json (foldKey, searchWords) by text_test.go.

import (
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/cases"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
)

// invisible: zero-width spaces and joiners, bidi marks/overrides/isolates, word joiners, BOM, soft hyphen
// (lib/text.js INVISIBLE).
var invisible = regexp.MustCompile(`[\x{00ad}\x{180e}\x{200b}-\x{200f}\x{202a}-\x{202e}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{feff}]`)

// textControl: control characters a message has no use for, all but tab and line feed (lib/text.js TEXT_CONTROL).
var textControl = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x{9f}]`)

var lineBreaks = strings.NewReplacer("\r\n", "\n", "\r", "\n", "\u2028", "\n", "\u2029", "\n")

// cleanText is message text as it should be kept (QA BUG-105): line breaks as "\n", and no other control characters
// (lib/text.js cleanText).
func cleanText(s string) string { return textControl.ReplaceAllString(lineBreaks.Replace(s), "") }

// trimText is JavaScript's trim(), as the clients and the hooks have it: the BOM is a space there, and U+0085 isn't.
func trimText(s string) string {
	return strings.TrimFunc(s, func(r rune) bool { return r == '\ufeff' || (unicode.IsSpace(r) && r != '\u0085') })
}

// isBlank: nothing to see, invisible characters apart (lib/text.js isBlank).
func isBlank(s string) bool { return trimText(invisible.ReplaceAllString(s, "")) == "" }

func searchKey(text string) string {
	s := norm.NFKC.String(invisible.ReplaceAllString(text, ""))
	s = cases.Lower(language.Und).String(cases.Upper(language.Und).String(s))
	return strings.ReplaceAll(s, "i\u0307", "i")
}
