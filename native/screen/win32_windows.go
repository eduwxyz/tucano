package main

import (
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Win32 functions x/sys/windows doesn't wrap, and the structs they take. Layouts follow the
// Windows headers; the comments give the sizes on x64.

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")
	ole32    = windows.NewLazySystemDLL("ole32.dll")
	oleaut32 = windows.NewLazySystemDLL("oleaut32.dll")

	procSetProcessDpiAwarenessContext = user32.NewProc("SetProcessDpiAwarenessContext")
	procSetProcessDPIAware            = user32.NewProc("SetProcessDPIAware")
	procWindowFromPoint               = user32.NewProc("WindowFromPoint")
	procGetAncestor                   = user32.NewProc("GetAncestor")
	procGetTopWindow                  = user32.NewProc("GetTopWindow")
	procGetWindow                     = user32.NewProc("GetWindow")
	procGetWindowRect                 = user32.NewProc("GetWindowRect")
	procInternalGetWindowText         = user32.NewProc("InternalGetWindowText")
	procIsIconic                      = user32.NewProc("IsIconic")
	procGetWindowLongW                = user32.NewProc("GetWindowLongW")
	procCoCreateInstance              = ole32.NewProc("CoCreateInstance")
	procSysAllocStringLen             = oleaut32.NewProc("SysAllocStringLen")
	procSysFreeString                 = oleaut32.NewProc("SysFreeString")
	procSysStringLen                  = oleaut32.NewProc("SysStringLen")
	procVariantClear                  = oleaut32.NewProc("VariantClear")
)

const (
	gaRoot               = 2
	gwHwndNext           = 2
	gwlExStyle           = ^uintptr(20 - 1) // -20
	wsExTransparent      = 0x00000020
	wsExLayered          = 0x00080000
	clsctxInprocServer   = 0x1
	clsctxLocalServer    = 0x4
	dpiAwarenessPerMonV2 = ^uintptr(4 - 1) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (HANDLE)-4
)

type rect32 struct{ Left, Top, Right, Bottom int32 }

func (r rect32) toRect() Rect {
	return Rect{X: int(r.Left), Y: int(r.Top), W: int(r.Right - r.Left), H: int(r.Bottom - r.Top)}
}

func (r rect32) contains(p Point) bool {
	return int(r.Left) <= p.X && p.X < int(r.Right) && int(r.Top) <= p.Y && p.Y < int(r.Bottom)
}

func (r rect32) empty() bool { return r.Right <= r.Left || r.Bottom <= r.Top }

// pointArg passes a POINT by value: one register holding both halves on 64-bit, two words on 32-bit.
func pointArg(p Point) []uintptr {
	if unsafe.Sizeof(uintptr(0)) == 8 {
		return []uintptr{uintptr(uint32(int32(p.X))) | uintptr(uint32(int32(p.Y)))<<32}
	}
	return []uintptr{uintptr(int32(p.X)), uintptr(int32(p.Y))}
}

func setDPIAware() {
	if procSetProcessDpiAwarenessContext.Find() == nil {
		if r, _, _ := procSetProcessDpiAwarenessContext.Call(dpiAwarenessPerMonV2); r != 0 {
			return
		}
	}
	if procSetProcessDPIAware.Find() == nil {
		procSetProcessDPIAware.Call()
	}
}

func windowFromPoint(p Point) windows.HWND {
	r, _, _ := procWindowFromPoint.Call(pointArg(p)...)
	return windows.HWND(r)
}

func rootWindow(h windows.HWND) windows.HWND {
	if h == 0 {
		return 0
	}
	r, _, _ := procGetAncestor.Call(uintptr(h), gaRoot)
	return windows.HWND(r)
}

func windowPid(h windows.HWND) int {
	var pid uint32
	if _, err := windows.GetWindowThreadProcessId(h, &pid); err != nil {
		return 0
	}
	return int(pid)
}

func windowTitle(h windows.HWND) string {
	buf := make([]uint16, 512)
	// InternalGetWindowText never sends a message, so a hung window can't block us.
	n, _, _ := procInternalGetWindowText.Call(uintptr(h), uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 {
		return ""
	}
	return windows.UTF16ToString(buf[:n])
}

// windowRect: the visible frame (without the invisible resize borders), or GetWindowRect.
func windowRect(h windows.HWND) rect32 {
	var r rect32
	if err := windows.DwmGetWindowAttribute(h, windows.DWMWA_EXTENDED_FRAME_BOUNDS, unsafe.Pointer(&r), uint32(unsafe.Sizeof(r))); err == nil && !r.empty() {
		return r
	}
	r = rect32{}
	procGetWindowRect.Call(uintptr(h), uintptr(unsafe.Pointer(&r)))
	return r
}

func isCloaked(h windows.HWND) bool {
	var c uint32
	if err := windows.DwmGetWindowAttribute(h, windows.DWMWA_CLOAKED, unsafe.Pointer(&c), 4); err != nil {
		return false
	}
	return c != 0
}

func isIconic(h windows.HWND) bool {
	r, _, _ := procIsIconic.Call(uintptr(h))
	return r != 0
}

func exStyle(h windows.HWND) uint32 {
	r, _, _ := procGetWindowLongW.Call(uintptr(h), gwlExStyle)
	return uint32(r)
}

// topWindowAt walks the top-level windows front to back and returns the first one under p that
// isn't hidden, cloaked, minimized, click-through or one of skip's.
func topWindowAt(p Point, skip func(pid int) bool) windows.HWND {
	r, _, _ := procGetTopWindow.Call(0)
	h := windows.HWND(r)
	for i := 0; h != 0 && i < 5000; i++ {
		if windows.IsWindowVisible(h) && !isIconic(h) && !isCloaked(h) {
			st := exStyle(h)
			if st&wsExTransparent == 0 || st&wsExLayered == 0 {
				if !skip(windowPid(h)) && windowRect(h).contains(p) {
					return h
				}
			}
		}
		r, _, _ = procGetWindow.Call(uintptr(h), gwHwndNext)
		h = windows.HWND(r)
	}
	return 0
}

// topWindowNotOf: the frontmost visible top-level window that isn't skip's (for `read` without a
// point when the app itself is in front).
func topWindowNotOf(skip func(pid int) bool) windows.HWND {
	r, _, _ := procGetTopWindow.Call(0)
	h := windows.HWND(r)
	for i := 0; h != 0 && i < 5000; i++ {
		if windows.IsWindowVisible(h) && !isIconic(h) && !isCloaked(h) && windowTitle(h) != "" {
			st := exStyle(h)
			if (st&wsExTransparent == 0 || st&wsExLayered == 0) && !skip(windowPid(h)) && !windowRect(h).empty() {
				return h
			}
		}
		r, _, _ = procGetWindow.Call(uintptr(h), gwHwndNext)
		h = windows.HWND(r)
	}
	return 0
}

// ---- process names ----

type procInfo struct {
	exe  string // base name, lower case, without .exe
	name string // what people call it
}

var procCache sync.Map // pid → procInfo

func processInfo(pid int) procInfo {
	if pid <= 0 {
		return procInfo{}
	}
	if v, ok := procCache.Load(pid); ok {
		return v.(procInfo)
	}
	info := procInfo{}
	path := processPath(pid)
	if path != "" {
		base := filepath.Base(path)
		info.exe = strings.ToLower(strings.TrimSuffix(strings.TrimSuffix(base, ".exe"), ".EXE"))
		info.name = fileDescription(path)
		if info.name == "" {
			info.name = strings.TrimSuffix(strings.TrimSuffix(base, ".exe"), ".EXE")
		}
		// Pids are reused: only remember what we could read.
		procCache.Store(pid, info)
	}
	return info
}

func processPath(pid int) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, windows.MAX_LONG_PATH)
	n := uint32(len(buf))
	if err := windows.QueryFullProcessImageName(h, 0, &buf[0], &n); err != nil {
		return ""
	}
	return windows.UTF16ToString(buf[:n])
}

// fileDescription reads FileDescription from the executable's version resource ("Google Chrome",
// "Microsoft Excel").
func fileDescription(path string) string {
	var zero windows.Handle
	size, err := windows.GetFileVersionInfoSize(path, &zero)
	if err != nil || size == 0 {
		return ""
	}
	data := make([]byte, size)
	if err := windows.GetFileVersionInfo(path, 0, size, unsafe.Pointer(&data[0])); err != nil {
		return ""
	}
	var langs []string
	var tp unsafe.Pointer
	var tlen uint32
	if windows.VerQueryValue(unsafe.Pointer(&data[0]), `\VarFileInfo\Translation`, unsafe.Pointer(&tp), &tlen) == nil && tlen >= 4 {
		pairs := unsafe.Slice((*uint16)(tp), tlen/2)
		for i := 0; i+1 < len(pairs); i += 2 {
			langs = append(langs, fmt.Sprintf("%04x%04x", pairs[i], pairs[i+1]))
		}
	}
	langs = append(langs, "040904b0", "040904e4", "04090000")
	for _, l := range langs {
		var sp unsafe.Pointer
		var slen uint32
		if windows.VerQueryValue(unsafe.Pointer(&data[0]), `\StringFileInfo\`+l+`\FileDescription`, unsafe.Pointer(&sp), &slen) != nil || slen == 0 {
			continue
		}
		s := strings.TrimSpace(windows.UTF16ToString(unsafe.Slice((*uint16)(sp), slen)))
		if s != "" {
			return s
		}
	}
	return ""
}
