//go:build linux

package main

// The X11 hotkey and pointing, on their own connection. The hotkey is a passive grab of Space with
// the modifiers: while Space is down the keyboard is ours, so its repeats and its release never reach
// the app. Pointing is a passive grab of the left button on the root window: a left press anywhere
// makes the pointer ours until the button goes up, so the down, the drag and the up never reach the
// app, while moves, scrolling and the other buttons still do (the app's bar sees the pointer).

import (
	"fmt"
	"log"
	"runtime/debug"
	"time"

	"github.com/jezek/xgb"
	"github.com/jezek/xgb/xproto"
)

const (
	ksSpace = 0x0020

	modsRelevant = xproto.ModMaskShift | xproto.ModMaskControl | xproto.ModMask1 | xproto.ModMask4
)

var modBits = map[string]uint16{"ctrl": xproto.ModMaskControl, "alt": xproto.ModMask1, "shift": xproto.ModMaskShift}

type x11Hotkey struct {
	c    *xgb.Conn
	root xproto.Window
	emit Emit
	xkb  bool // detectable autorepeat is on

	events chan any
	ctl    chan func()
	quit   chan struct{}
	done   chan struct{}

	// Owned by the loop goroutine.
	hotkey     string
	mods       uint16
	space      xproto.Keycode
	grabbed    bool // the key grab
	spaceDown  bool // the hotkey's Space is down (its repeats send nothing)
	btnGrabbed bool // the left button grab: pointing is on
	clickTaken bool // a left press was taken; the grab it started lasts until the release
}

func newX11Hotkey(emit Emit) (*x11Hotkey, error) {
	c, err := xgb.NewConn()
	if err != nil {
		return nil, errCode("unsupported", "can't reach the X display: "+err.Error())
	}
	h := &x11Hotkey{
		c:      c,
		root:   xproto.Setup(c).DefaultScreen(c).Root,
		emit:   emit,
		events: make(chan any, 64),
		ctl:    make(chan func()),
		quit:   make(chan struct{}),
		done:   make(chan struct{}),
	}
	h.xkb = enableDetectableAutoRepeat(c)
	if !h.xkb {
		log.Printf("XKB detectable autorepeat unavailable; telling repeats apart by timestamp")
	}
	if err := h.loadKeymap(); err != nil {
		c.Close()
		return nil, err
	}
	go h.read()
	go h.loop()
	return h, nil
}

// loadKeymap finds Space's keycode.
func (h *x11Hotkey) loadKeymap() error {
	setup := xproto.Setup(h.c)
	minK, maxK := setup.MinKeycode, setup.MaxKeycode
	km, err := xproto.GetKeyboardMapping(h.c, minK, byte(maxK-minK+1)).Reply()
	if err != nil {
		return fmt.Errorf("GetKeyboardMapping: %w", err)
	}
	per := int(km.KeysymsPerKeycode)
	h.space = 0
	for col := 0; col < per && h.space == 0; col++ {
		for i := 0; i*per+col < len(km.Keysyms); i++ {
			if km.Keysyms[i*per+col] == ksSpace {
				h.space = xproto.Keycode(int(minK) + i)
				break
			}
		}
	}
	if h.space == 0 {
		return errCode("failed", "the keyboard has no Space key")
	}
	return nil
}

// do runs f on the loop goroutine and waits.
func (h *x11Hotkey) do(f func()) {
	done := make(chan struct{})
	select {
	case h.ctl <- func() { defer close(done); f() }:
		<-done
	case <-h.done:
	}
}

func (h *x11Hotkey) read() {
	for {
		ev, xerr := h.c.WaitForEvent()
		if ev == nil && xerr == nil {
			close(h.events)
			return
		}
		if xerr != nil {
			log.Printf("X error: %v", xerr)
			continue
		}
		h.events <- ev
	}
}

func (h *x11Hotkey) loop() {
	defer close(h.done)
	defer func() {
		if r := recover(); r != nil {
			log.Printf("panic in the X11 hotkey loop: %v\n%s", r, debug.Stack())
			h.emit("error", map[string]any{"message": "the key stopped working"})
		}
	}()
	for {
		select {
		case <-h.quit:
			h.release()
			return
		case f := <-h.ctl:
			f()
		case ev, ok := <-h.events:
			if !ok {
				h.emit("error", map[string]any{"message": "the connection to the X display closed"})
				return
			}
			h.handle(ev)
		}
	}
}

func (h *x11Hotkey) handle(ev any) {
	switch e := ev.(type) {
	case xproto.KeyPressEvent:
		if e.Detail != h.space || h.spaceDown || e.State&modsRelevant != h.mods {
			return // a repeat, or another key typed while Space is held (the keyboard is ours then)
		}
		h.spaceDown = true
		h.emit("trigger", nil)
	case xproto.KeyReleaseEvent:
		if e.Detail != h.space {
			return
		}
		if !h.xkb && h.spaceDown {
			// Without detectable autorepeat a repeat is a release and a press with the same time.
			select {
			case next, ok := <-h.events:
				if !ok {
					return
				}
				if p, isPress := next.(xproto.KeyPressEvent); isPress && p.Detail == e.Detail && absDiff(uint32(p.Time), uint32(e.Time)) <= 1 {
					return
				}
				h.spaceDown = false
				h.handle(next)
				return
			case <-time.After(4 * time.Millisecond):
			}
		}
		h.spaceDown = false
	case xproto.ButtonPressEvent:
		// Only the left button is grabbed, but a press of another one during its grab comes here too.
		if e.Detail == 1 && !h.clickTaken {
			h.clickTaken = true
			h.emit("press", map[string]any{"x": int(e.RootX), "y": int(e.RootY)})
		}
	case xproto.ButtonReleaseEvent:
		if e.Detail == 1 && h.clickTaken {
			h.clickTaken = false
			h.emit("release", map[string]any{"x": int(e.RootX), "y": int(e.RootY)})
		}
	case xproto.MappingNotifyEvent:
		if e.Request == xproto.MappingKeyboard || e.Request == xproto.MappingModifier {
			wasGrabbed := h.grabbed
			h.ungrabKeys()
			if err := h.loadKeymap(); err != nil {
				log.Printf("keymap: %v", err)
			}
			if wasGrabbed {
				if err := h.grabKeys(); err != nil {
					log.Printf("regrab after a keymap change: %v", err)
					h.emit("error", map[string]any{"message": err.Error()})
				}
			}
		}
	}
}

func absDiff(a, b uint32) uint32 {
	if a > b {
		return a - b
	}
	return b - a
}

var ignoredMods = []uint16{0, xproto.ModMaskLock, xproto.ModMask2, xproto.ModMaskLock | xproto.ModMask2}

func (h *x11Hotkey) grabKeys() error {
	if h.grabbed {
		return nil
	}
	var firstErr error
	for _, extra := range ignoredMods {
		err := xproto.GrabKeyChecked(h.c, false, h.root, h.mods|extra, h.space, xproto.GrabModeAsync, xproto.GrabModeAsync).Check()
		if err != nil && firstErr == nil {
			firstErr = err
		}
	}
	if firstErr != nil {
		for _, extra := range ignoredMods {
			xproto.UngrabKey(h.c, h.space, h.root, h.mods|extra)
		}
		return errCode("failed", fmt.Sprintf("another program holds %s (%v)", h.hotkey, firstErr))
	}
	h.grabbed = true
	return nil
}

func (h *x11Hotkey) ungrabKeys() {
	if !h.grabbed {
		return
	}
	for _, extra := range ignoredMods {
		xproto.UngrabKey(h.c, h.space, h.root, h.mods|extra)
	}
	h.grabbed = false
}

// setPointing grabs or lets go of the left button. Both are one small request, so the app can flip
// it as often as the pointer crosses its bar. Letting go mid-click doesn't end the grab the press
// started: the release still comes here and is taken.
func (h *x11Hotkey) setPointing(on bool) {
	if on == h.btnGrabbed {
		return
	}
	if !on {
		xproto.UngrabButton(h.c, 1, h.root, xproto.ModMaskAny)
		h.btnGrabbed = false
		return
	}
	mask := uint16(xproto.EventMaskButtonPress | xproto.EventMaskButtonRelease)
	err := xproto.GrabButtonChecked(h.c, false, h.root, mask, xproto.GrabModeAsync, xproto.GrabModeAsync,
		xproto.WindowNone, xproto.CursorNone, 1, xproto.ModMaskAny).Check()
	if err != nil {
		// Another program grabs the left button on the root window; the clicks go to the apps.
		log.Printf("GrabButton failed (%v): clicks won't be picked", err)
		return
	}
	h.btnGrabbed = true
}

// release drops every grab.
func (h *x11Hotkey) release() {
	h.spaceDown = false
	h.setPointing(false)
	h.ungrabKeys()
	_, _ = xproto.GetInputFocus(h.c).Reply()
}

// start (re)configures the key; it runs on the loop goroutine.
func (h *x11Hotkey) start(cfg StartConfig) error {
	err := errCode("failed", "the X11 key watcher stopped")
	h.do(func() {
		err = nil
		mods := uint16(0)
		for _, m := range hotkeyMods[cfg.Hotkey] {
			mods |= modBits[m]
		}
		if h.grabbed && mods == h.mods {
			h.hotkey = cfg.Hotkey
			return
		}
		h.ungrabKeys()
		h.spaceDown = false
		h.hotkey, h.mods = cfg.Hotkey, mods
		err = h.grabKeys()
		_, _ = xproto.GetInputFocus(h.c).Reply()
	})
	return err
}

// pointing turns taking the left clicks on or off (only while the key is watched).
func (h *x11Hotkey) pointing(on bool) error {
	var err error
	if on {
		err = errCode("failed", "the X11 key watcher stopped")
	}
	h.do(func() {
		if on && !h.grabbed {
			err = errCode("not_started", "start first")
			return
		}
		h.setPointing(on)
		err = nil
	})
	return err
}

func (h *x11Hotkey) stop() { h.do(h.release) }

func (h *x11Hotkey) close() {
	select {
	case <-h.quit:
	default:
		close(h.quit)
	}
	select {
	case <-h.done:
	case <-time.After(time.Second):
	}
	h.c.Close()
}

// enableDetectableAutoRepeat turns on XKB's DetectableAutoRepeat for this client, so holding a key
// sends presses only (no fake releases). xgb has no XKB package; the two requests are built by hand.
func enableDetectableAutoRepeat(c *xgb.Conn) bool {
	ext, err := xproto.QueryExtension(c, 9, "XKEYBOARD").Reply()
	if err != nil || ext == nil || !ext.Present {
		return false
	}
	op := ext.MajorOpcode
	reply := func(buf []byte) []byte {
		ck := c.NewCookie(true, true)
		c.NewRequest(buf, ck)
		ch := make(chan []byte, 1)
		go func() {
			b, err := ck.Reply()
			if err != nil {
				b = nil
			}
			ch <- b
		}()
		select {
		case b := <-ch:
			return b
		case <-time.After(time.Second):
			return nil
		}
	}
	// XkbUseExtension(wantedMajor 1, wantedMinor 0)
	use := make([]byte, 8)
	use[0], use[1] = op, 0
	xgb.Put16(use[2:], 2)
	xgb.Put16(use[4:], 1)
	xgb.Put16(use[6:], 0)
	if b := reply(use); len(b) < 2 || b[1] == 0 {
		return false
	}
	// XkbPerClientFlags(deviceSpec UseCoreKbd, change DetectableAutoRepeat, value DetectableAutoRepeat)
	const useCoreKbd, detectable = 0x0100, 1
	pcf := make([]byte, 28)
	pcf[0], pcf[1] = op, 21
	xgb.Put16(pcf[2:], 7)
	xgb.Put16(pcf[4:], useCoreKbd)
	xgb.Put32(pcf[8:], detectable)
	xgb.Put32(pcf[12:], detectable)
	b := reply(pcf)
	if len(b) < 16 {
		return false
	}
	// reply: type, deviceID, sequence, length, supported(8), value(12)
	return xgb.Get32(b[8:])&detectable != 0 && xgb.Get32(b[12:])&detectable != 0
}
