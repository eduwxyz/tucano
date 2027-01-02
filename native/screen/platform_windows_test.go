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
	for name, got := range map[string]uintptr{
		"MSG": unsafe.Sizeof(msg{}), "KBDLLHOOKSTRUCT": unsafe.Sizeof(kbdllHookStruct{}),
		"MSLLHOOKSTRUCT": unsafe.Sizeof(msllHookStruct{}), "INPUT": unsafe.Sizeof(keyboardInput{}),
		"VARIANT": unsafe.Sizeof(variant{}),
	} {
		want := map[string]uintptr{"MSG": 48, "KBDLLHOOKSTRUCT": 24, "MSLLHOOKSTRUCT": 32, "INPUT": 40, "VARIANT": 24}[name]
		if got != want {
			t.Errorf("sizeof %s = %d, want %d", name, got, want)
		}
	}
	if off := unsafe.Offsetof(keyboardInput{}.Ki); off != 8 {
		t.Errorf("INPUT.ki at %d, want 8", off)
	}
	if off := unsafe.Offsetof(msllHookStruct{}.DwExtraInfo); off != 24 {
		t.Errorf("MSLLHOOKSTRUCT.dwExtraInfo at %d, want 24", off)
	}
}
