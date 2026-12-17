package main

import (
	"log"
	"runtime"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// The hotkey and the click, through low-level keyboard and mouse hooks on one thread with its own
// message loop. Windows drops a hook whose callback is slow, so callbacks only flip state that lives
// on that thread, queue events for another goroutine and post anything slower (typing keys back) to
// the loop.

// Messages the loop handles (posted to the hook thread).
const (
	wmHoldTimer   = wmApp + 1 // wParam: the gesture's generation
	wmGiveBack    = wmApp + 2 // type the swallowed Ctrl+Space back
	wmGiveBackKey = wmApp + 3 // type the swallowed Space down, then the key in wParam/lParam
)

// Scan codes (set 1) for the keys this program types.
const (
	scanSpace    = 0x39
	scanLControl = 0x1D
	scanLAlt     = 0x38
	scanLShift   = 0x2A
)

const (
	stIdle = iota
	stPending
	stHeld
)

type hookEvent struct {
	name   string
	fields map[string]any
}

type hooks struct {
	mu      sync.Mutex
	running bool
	tid     uint32
	done    chan struct{}

	cfg  atomic.Pointer[StartConfig]
	emit atomic.Pointer[Emit]

	events chan hookEvent
}

var theHooks = &hooks{events: make(chan hookEvent, 64)}

// State only the hook thread touches.
var hs struct {
	state        int
	gen          uintptr
	mods         []string // the gesture's modifiers, fixed when it started
	swallowSpace bool     // swallow Space (repeats and its up) until it goes up
	passSpace    bool     // Space was given back: let it through until it goes up
	swallowEsc   bool
	cancelled    bool
	pickDown     bool
}

var (
	kbdCallback   uintptr
	mouseCallback uintptr
	callbackOnce  sync.Once
	emitterOnce   sync.Once
)

func (h *hooks) start(cfg StartConfig, emit Emit) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := cfg
	h.cfg.Store(&c)
	h.emit.Store(&emit)
	emitterOnce.Do(func() {
		go func() {
			for ev := range h.events {
				if e := h.emit.Load(); e != nil {
					(*e)(ev.name, ev.fields)
				}
			}
		}()
	})
	if h.running {
		return nil
	}
	callbackOnce.Do(func() {
		kbdCallback = windows.NewCallback(keyboardProc)
		mouseCallback = windows.NewCallback(mouseProc)
	})
	ready := make(chan error, 1)
	done := make(chan struct{})
	go h.loop(ready, done)
	if err := <-ready; err != nil {
		return err
	}
	h.running = true
	h.done = done
	return nil
}

func (h *hooks) stop() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !h.running {
		return
	}
	h.post(wmQuit, 0, 0)
	select {
	case <-h.done:
	case <-time.After(2 * time.Second):
		log.Printf("the hook thread didn't stop")
	}
	h.running = false
}

func (h *hooks) post(m uint32, w, l uintptr) {
	procPostThreadMessageW.Call(uintptr(atomic.LoadUint32(&h.tid)), uintptr(m), w, l)
}

func (h *hooks) send(name string, fields map[string]any) {
	select {
	case h.events <- hookEvent{name, fields}:
	default: // never block the hook
	}
}

func (h *hooks) loop(ready chan<- error, done chan<- struct{}) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer close(done)

	var m msg
	// Make the thread's message queue exist before anyone posts to it.
	procPeekMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, wmUser, wmUser, pmNoRemove)
	atomic.StoreUint32(&h.tid, windows.GetCurrentThreadId())

	mod, _, _ := procGetModuleHandleW.Call(0)
	kbd, _, err1 := procSetWindowsHookExW.Call(whKeyboardLL, kbdCallback, mod, 0)
	if kbd == 0 {
		ready <- errCode("failed", "could not watch the keyboard: "+err1.Error())
		return
	}
	mouse, _, err2 := procSetWindowsHookExW.Call(whMouseLL, mouseCallback, mod, 0)
	if mouse == 0 {
		procUnhookWindowsHookEx.Call(kbd)
		ready <- errCode("failed", "could not watch the mouse: "+err2.Error())
		return
	}
	hs.state, hs.swallowSpace, hs.passSpace, hs.swallowEsc, hs.pickDown = stIdle, false, false, false, false
	ready <- nil

	for {
		r, _, _ := procGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 { // WM_QUIT or an error
			break
		}
		safely(func() { h.handleMessage(&m) })
	}
	procUnhookWindowsHookEx.Call(kbd)
	procUnhookWindowsHookEx.Call(mouse)
	if hs.state == stHeld {
		h.send("hold", map[string]any{"state": "up"})
	}
	hs.state = stIdle
}

func (h *hooks) handleMessage(m *msg) {
	switch m.Message {
	case wmHoldTimer:
		if hs.state != stPending || m.WParam != hs.gen {
			return
		}
		hs.state = stHeld
		hs.cancelled = false
		h.send("hold", map[string]any{"state": "down"})
		if hasMod(hs.mods, "alt") {
			// Alt went down and will come up with nothing the system saw in between, which
			// opens the window's menu bar. A key nobody listens to in between prevents it.
			sendKeys([]keybdInput{{WVk: vkUnassigned}, {WVk: vkUnassigned, DwFlags: keyeventfKeyUp}})
		}
	case wmGiveBack:
		sendKeys(giveBackKeys(hs.mods))
	case wmGiveBackKey:
		vk, scan := uint16(m.WParam&0xffff), uint16(m.WParam>>16)
		var fl uint32
		if m.LParam&llkhfExtended != 0 {
			fl = keyeventfExtended
		}
		sendKeys([]keybdInput{
			{WVk: vkSpace, WScan: scanSpace},
			{WVk: vk, WScan: scan, DwFlags: fl},
		})
	}
}

// giveBackKeys: Space down and up, wrapped in the modifiers if they were let go meanwhile.
func giveBackKeys(mods []string) []keybdInput {
	space := []keybdInput{{WVk: vkSpace, WScan: scanSpace}, {WVk: vkSpace, WScan: scanSpace, DwFlags: keyeventfKeyUp}}
	if modsDown(mods) {
		return space
	}
	var down, up []keybdInput
	for _, m := range mods {
		vk, scan := modKey(m)
		down = append(down, keybdInput{WVk: vk, WScan: scan})
		up = append([]keybdInput{{WVk: vk, WScan: scan, DwFlags: keyeventfKeyUp}}, up...)
	}
	return append(append(down, space...), up...)
}

func modKey(m string) (uint16, uint16) {
	switch m {
	case "alt":
		return vkLMenu, scanLAlt
	case "shift":
		return vkLShift, scanLShift
	}
	return vkLControl, scanLControl
}

func hasMod(mods []string, m string) bool {
	for _, x := range mods {
		if x == m {
			return true
		}
	}
	return false
}

// modFamily: which modifier a key is ("" when it isn't one).
func modFamily(vk uint32) string {
	switch vk {
	case vkLControl, vkRControl, vkControl:
		return "ctrl"
	case vkLMenu, vkRMenu, vkMenu:
		return "alt"
	case vkLShift, vkRShift, vkShift:
		return "shift"
	case vkLWin, vkRWin:
		return "win"
	}
	return ""
}

func familyDown(f string) bool {
	switch f {
	case "ctrl":
		return keyDown(vkLControl) || keyDown(vkRControl)
	case "alt":
		return keyDown(vkLMenu) || keyDown(vkRMenu)
	case "shift":
		return keyDown(vkLShift) || keyDown(vkRShift)
	case "win":
		return keyDown(vkLWin) || keyDown(vkRWin)
	}
	return false
}

// modsExact: exactly these modifiers are held (none of the others, nor Windows).
func modsExact(mods []string) bool {
	for _, f := range []string{"ctrl", "alt", "shift", "win"} {
		if familyDown(f) != hasMod(mods, f) {
			return false
		}
	}
	return true
}

func modsDown(mods []string) bool {
	for _, m := range mods {
		if !familyDown(m) {
			return false
		}
	}
	return true
}

func keyboardProc(nCode uintptr, wParam uintptr, kb *kbdllHookStruct) (ret uintptr) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("panic in the keyboard hook: %v", r)
			ret = callNext(nCode, wParam, kb)
		}
	}()
	if int32(nCode) < 0 || kb == nil || kb.DwExtraInfo == injectedMagic {
		return callNext(nCode, wParam, kb)
	}
	if theHooks.onKey(uint32(wParam), kb) {
		return 1
	}
	return callNext(nCode, wParam, kb)
}

func callNext(nCode, wParam uintptr, kb *kbdllHookStruct) uintptr {
	r, _, _ := procCallNextHookEx.Call(0, nCode, wParam, uintptr(unsafe.Pointer(kb)))
	return r
}

// onKey runs on the hook thread; true swallows the key.
func (h *hooks) onKey(wm uint32, kb *kbdllHookStruct) bool {
	down := wm == wmKeyDown || wm == wmSysKeyDown
	up := wm == wmKeyUp || wm == wmSysKeyUp
	vk := kb.VkCode

	switch {
	case vk == vkSpace:
		if hs.passSpace {
			if up {
				hs.passSpace = false
			}
			return false
		}
		if hs.swallowSpace {
			if up {
				hs.swallowSpace = false
			}
			return true
		}
		switch hs.state {
		case stIdle:
			if !down {
				return false
			}
			cfg := h.cfg.Load()
			if cfg == nil {
				return false
			}
			mods := hotkeyMods[cfg.Hotkey]
			if !modsExact(mods) {
				return false
			}
			hs.state = stPending
			hs.mods = mods
			hs.gen++
			gen := hs.gen
			time.AfterFunc(time.Duration(cfg.HoldMs)*time.Millisecond, func() { h.post(wmHoldTimer, gen, 0) })
			return true
		case stPending:
			if up {
				// Let go before the hold: it was a plain Ctrl+Space, give it back.
				hs.state = stIdle
				hs.gen++
				h.post(wmGiveBack, 0, 0)
			}
			return true // the down repeats too
		case stHeld:
			if up {
				hs.state = stIdle
				h.send("hold", map[string]any{"state": "up"})
			}
			return true
		}

	case vk == vkEscape:
		if hs.swallowEsc {
			if up {
				hs.swallowEsc = false
			}
			return true
		}
		if down && hs.state == stHeld && !hs.cancelled {
			hs.cancelled = true
			hs.swallowEsc = true
			h.send("cancel", nil)
			return true
		}

	case modFamily(vk) != "":
		if !up || !hasMod(hs.mods, modFamily(vk)) {
			break
		}
		// The other side's key (both Ctrls held) still counts as held.
		other := map[uint32]uint32{vkLControl: vkRControl, vkRControl: vkLControl, vkLMenu: vkRMenu, vkRMenu: vkLMenu, vkLShift: vkRShift, vkRShift: vkLShift}[vk]
		if other != 0 && keyDown(int(other)) {
			break
		}
		switch hs.state {
		case stPending:
			// The modifier went first: still a quick Ctrl+Space. It goes back whole (the
			// modifier is up by then), and the Space still held is swallowed until it's up.
			hs.state = stIdle
			hs.gen++
			hs.swallowSpace = true
			h.post(wmGiveBack, 0, 0)
		case stHeld:
			hs.state = stIdle
			hs.swallowSpace = true
			h.send("hold", map[string]any{"state": "up"})
		}

	default:
		if down && hs.state == stPending {
			// Another key while Space waits: it's typing, not the gesture. The Space goes back
			// first, then this key, in the order they were pressed; the Space's up passes.
			hs.state = stIdle
			hs.gen++
			hs.passSpace = true
			h.post(wmGiveBackKey, uintptr(vk&0xffff)|uintptr(kb.ScanCode&0xffff)<<16, uintptr(kb.Flags))
			return true
		}
	}
	return false
}

func mouseProc(nCode uintptr, wParam uintptr, ms *msllHookStruct) (ret uintptr) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("panic in the mouse hook: %v", r)
			ret = callNextMouse(nCode, wParam, ms)
		}
	}()
	if int32(nCode) < 0 || ms == nil {
		return callNextMouse(nCode, wParam, ms)
	}
	switch uint32(wParam) {
	case wmLButtonDown:
		if hs.state == stHeld && !hs.cancelled {
			hs.pickDown = true
			theHooks.send("pick", map[string]any{"x": int(ms.Pt.X), "y": int(ms.Pt.Y)})
			return 1
		}
	case wmLButtonUp:
		if hs.pickDown {
			hs.pickDown = false
			return 1
		}
	}
	return callNextMouse(nCode, wParam, ms)
}

func callNextMouse(nCode, wParam uintptr, ms *msllHookStruct) uintptr {
	r, _, _ := procCallNextHookEx.Call(0, nCode, wParam, uintptr(unsafe.Pointer(ms)))
	return r
}

// safely runs f, logging a panic instead of dying with it.
func safely(f func()) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("panic: %v", r)
		}
	}()
	f()
}
