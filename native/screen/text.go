package main

import (
	"strings"
	"unicode/utf8"
)

// textCollector: a window's text, a line per element, up to maxText characters.
type textCollector struct {
	b     strings.Builder
	runes int
	last  string
	full  bool
}

func (t *textCollector) add(line string) {
	line = strings.TrimSpace(line)
	if line == "" || t.full || line == t.last {
		return
	}
	t.last = line
	n := utf8.RuneCountInString(line) + 1
	if t.runes+n > maxText {
		room := maxText - t.runes - 1
		if room > 0 {
			t.b.WriteString(capRunes(line, room))
			t.b.WriteByte('\n')
		}
		t.full = true
		return
	}
	t.runes += n
	t.b.WriteString(line)
	t.b.WriteByte('\n')
}

func (t *textCollector) String() string { return strings.TrimRight(t.b.String(), "\n") }

func oneLine(s string) string { return strings.Join(strings.Fields(s), " ") }

func capRunes(s string, max int) string {
	if max <= 0 {
		return ""
	}
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	r := []rune(s)
	return string(r[:max])
}

// sameText: a field holds this text, whatever its line ends.
func sameText(a, b string) bool {
	clean := func(s string) string {
		return strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(s, "\r\n", "\n"), "\r", "\n"))
	}
	return clean(a) == clean(b)
}
