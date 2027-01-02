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

// The hotkey and the clicks, through low-level keyboard and mouse hooks on one thread with its own
// message loop. Windows drops a hook whose callback is slow, so callbacks only flip state that lives
// on that thread, queue events for another goroutine and post anything slower (typing a key) to the
// loop.

// Messages the loop handles (posted to the hook thread).
const (
	wmMaskAlt = wmApp + 1 // tap a key nobody listens to, so letting Alt go doesn't open the menu bar
)

// What became of the Space that is down.
const (
	spaceUp     = iota
	spacePassed // the app got its down: its repeats and its up go to the app too
	spaceTaken  // it was the hotkey: its repeats and its up are taken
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

	cfg      atomic.Pointer[StartConfig]
	emit     atomic.Pointer[Emit]
	pointing atomic.Bool // read by the mouse hook; set from any goroutine

	events chan hookEvent
}

var theHooks = &hooks{events: make(chan hookEvent, 64)}

// State only the hook thread touches.
var hs struct {
	space      int
	clickTaken bool // a left press was taken: its release is taken too, even if pointing went off since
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
	h.pointing.Store(false)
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

// setPointing turns taking the clicks on or off: a flag the mouse hook reads, so it costs nothing to
// flip it often.
func (h *hooks) setPointing(on bool) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if on && !h.running {
		return errCode("not_started", "start first")
	}
	h.pointing.Store(on)
	return nil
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
	hs.space, hs.clickTaken = spaceUp, false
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
}

func (h *hooks) handleMessage(m *msg) {
	switch m.Message {
	case wmMaskAlt:
		// Alt went down and will come up with nothing the system saw in between (the Space was
		// taken), which opens the window's menu bar. A key nobody listens to in between prevents it.
		sendKeys([]keybdInput{{WVk: vkUnassigned}, {WVk: vkUnassigned, DwFlags: keyeventfKeyUp}})
	}
}

func hasMod(mods []string, m string) bool {
	for _, x := range mods {
		if x == m {
			return true
		}
	}
	return false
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
	if kb.VkCode != vkSpace {
		return false
	}
	down := wm == wmKeyDown || wm == wmSysKeyDown
	up := wm == wmKeyUp || wm == wmSysKeyUp
	if down && hs.space != spaceUp && !keyDown(vkSpace) {
		// A repeat finds Space already down (the async state isn't updated for this event yet).
		// Not down: its up was missed (released on the lock screen, say), so this is a new press.
		hs.space = spaceUp
	}
	switch hs.space {
	case spaceTaken:
		// Its repeats (more downs) and its up, whatever the modifiers are by now.
		if up {
			hs.space = spaceUp
		}
		return true
	case spacePassed:
		// Pressing Ctrl while a plain Space repeats isn't the hotkey.
		if up {
			hs.space = spaceUp
		}
		return false
	}
	if !down {
		return false
	}
	cfg := h.cfg.Load()
	if cfg == nil || !modsExact(hotkeyMods[cfg.Hotkey]) {
		hs.space = spacePassed
		return false
	}
	hs.space = spaceTaken
	h.send("trigger", nil)
	if hasMod(hotkeyMods[cfg.Hotkey], "alt") {
		h.post(wmMaskAlt, 0, 0)
	}
	return true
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
	// Only the button is taken: the pointer still moves (swallowing moves would freeze it), and
	// with no down the app under it only sees a hover.
	switch uint32(wParam) {
	case wmLButtonDown:
		if theHooks.pointing.Load() {
			hs.clickTaken = true
			theHooks.send("press", map[string]any{"x": int(ms.Pt.X), "y": int(ms.Pt.Y)})
			return 1
		}
	case wmLButtonUp:
		if hs.clickTaken {
			hs.clickTaken = false
			theHooks.send("release", map[string]any{"x": int(ms.Pt.X), "y": int(ms.Pt.Y)})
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
