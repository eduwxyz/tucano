package main

import (
	"testing"
	"unsafe"
)

func TestNormalizeURL(t *testing.T) {
	for in, want := range map[string]string{
		"":                          "",
		"github.com/eduwxyz":        "https://github.com/eduwxyz",
		"https://example.com/a?b=1": "https://example.com/a?b=1",
		"localhost:3000/x":          "http://localhost:3000/x",
		"about:blank":               "about:blank",
		"como fazer bolo":           "",
		"tucano":                    "",
	} {
		if got := normalizeURL(in); got != want {
			t.Errorf("normalizeURL(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestRoles(t *testing.T) {
	for ct, want := range map[int]string{ctEdit: "field", ctListItem: "item", ctDataItem: "cell", ctPane: "group", 49999: "group"} {
		if got := roleFor(ct); got != want {
			t.Errorf("roleFor(%d) = %q, want %q", ct, got, want)
		}
	}
}

func TestLayouts(t *testing.T) {
	if unsafe.Sizeof(uintptr(0)) != 8 {
		t.Skip("64-bit layouts")
	}
	if got := unsafe.Sizeof(variant{}); got != 24 {
		t.Errorf("sizeof VARIANT = %d, want 24", got)
	}
}
