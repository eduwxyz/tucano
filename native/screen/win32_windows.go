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
	procSetWindowsHookExW             = user32.NewProc("SetWindowsHookExW")
	procUnhookWindowsHookEx           = user32.NewProc("UnhookWindowsHookEx")
	procCallNextHookEx                = user32.NewProc("CallNextHookEx")
	procGetMessageW                   = user32.NewProc("GetMessageW")
	procPeekMessageW                  = user32.NewProc("PeekMessageW")
	procPostThreadMessageW            = user32.NewProc("PostThreadMessageW")
	procSendInput                     = user32.NewProc("SendInput")
	procGetAsyncKeyState              = user32.NewProc("GetAsyncKeyState")
	procWindowFromPoint               = user32.NewProc("WindowFromPoint")
	procGetAncestor                   = user32.NewProc("GetAncestor")
	procGetTopWindow                  = user32.NewProc("GetTopWindow")
	procGetWindow                     = user32.NewProc("GetWindow")
	procGetWindowRect                 = user32.NewProc("GetWindowRect")
	procInternalGetWindowText         = user32.NewProc("InternalGetWindowText")
	procIsIconic                      = user32.NewProc("IsIconic")
	procGetWindowLongW                = user32.NewProc("GetWindowLongW")
	procGetModuleHandleW              = kernel32.NewProc("GetModuleHandleW")
	procCoCreateInstance              = ole32.NewProc("CoCreateInstance")
	procSysFreeString                 = oleaut32.NewProc("SysFreeString")
	procSysStringLen                  = oleaut32.NewProc("SysStringLen")
	procVariantClear                  = oleaut32.NewProc("VariantClear")
)

const (
	whKeyboardLL = 13
	whMouseLL    = 14

	wmQuit        = 0x0012
	wmUser        = 0x0400
	wmApp         = 0x8000
	wmKeyDown     = 0x0100
	wmKeyUp       = 0x0101
	wmSysKeyDown  = 0x0104
	wmSysKeyUp    = 0x0105
	wmLButtonDown = 0x0201
	wmLButtonUp   = 0x0202

	pmNoRemove = 0x0000

	inputKeyboard        = 1
	keyeventfExtended    = 0x0001
	keyeventfKeyUp       = 0x0002
	llkhfExtended        = 0x01
	vkSpace              = 0x20
	vkEscape             = 0x1B
	vkShift              = 0x10
	vkControl            = 0x11
	vkMenu               = 0x12
	vkLShift             = 0xA0
	vkRShift             = 0xA1
	vkLControl           = 0xA2
	vkRControl           = 0xA3
	vkLMenu              = 0xA4
	vkRMenu              = 0xA5
	vkLWin               = 0x5B
	vkRWin               = 0x5C
	vkUnassigned         = 0xE8 // a key nothing listens to: tapped while Alt is held so letting Alt go doesn't open the menu bar
	gaRoot               = 2
	gwHwndNext           = 2
	gwlExStyle           = ^uintptr(20 - 1) // -20
	wsExTransparent      = 0x00000020
	wsExLayered          = 0x00080000
	clsctxInprocServer   = 0x1
	clsctxLocalServer    = 0x4
	dpiAwarenessPerMonV2 = ^uintptr(4 - 1) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (HANDLE)-4
)

// Marks the keys this program types (Ctrl+Space given back) so its own hook lets them through.
const injectedMagic = 0x7475636E // "tucn"

type point32 struct{ X, Y int32 }

type rect32 struct{ Left, Top, Right, Bottom int32 }

func (r rect32) toRect() Rect {
	return Rect{X: int(r.Left), Y: int(r.Top), W: int(r.Right - r.Left), H: int(r.Bottom - r.Top)}
}

func (r rect32) contains(p Point) bool {
	return int(r.Left) <= p.X && p.X < int(r.Right) && int(r.Top) <= p.Y && p.Y < int(r.Bottom)
}

func (r rect32) empty() bool { return r.Right <= r.Left || r.Bottom <= r.Top }

// MSG: 48 bytes on x64.
type msg struct {
	Hwnd     uintptr
	Message  uint32
	WParam   uintptr
	LParam   uintptr
	Time     uint32
	Pt       point32
	LPrivate uint32
}

// KBDLLHOOKSTRUCT: 24 bytes on x64.
type kbdllHookStruct struct {
	VkCode      uint32
	ScanCode    uint32
	Flags       uint32
	Time        uint32
	DwExtraInfo uintptr
}

// MSLLHOOKSTRUCT: 32 bytes on x64 (4 bytes of padding before DwExtraInfo).
type msllHookStruct struct {
	Pt          point32
	MouseData   uint32
	Flags       uint32
	Time        uint32
	DwExtraInfo uintptr
}

// KEYBDINPUT: 24 bytes on x64 (16 on 386).
type keybdInput struct {
	WVk         uint16
	WScan       uint16
	DwFlags     uint32
	Time        uint32
	DwExtraInfo uintptr
}

// INPUT with its keyboard member: the union is as big as MOUSEINPUT (32 bytes on x64, 24 on 386),
// 8 bytes more than KEYBDINPUT on both, and starts at offset 8 on x64 (4 on 386). 40 bytes on x64.
type keyboardInput struct {
	Type uint32
	Ki   keybdInput
	_    [8]byte
}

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

// ---- keyboard input ----

func keyDown(vk int) bool {
	r, _, _ := procGetAsyncKeyState.Call(uintptr(vk))
	return r&0x8000 != 0
}

func sendKeys(keys []keybdInput) {
	if len(keys) == 0 {
		return
	}
	in := make([]keyboardInput, len(keys))
	for i, k := range keys {
		k.DwExtraInfo = injectedMagic
		in[i] = keyboardInput{Type: inputKeyboard, Ki: k}
	}
	procSendInput.Call(uintptr(len(in)), uintptr(unsafe.Pointer(&in[0])), unsafe.Sizeof(in[0]))
}
