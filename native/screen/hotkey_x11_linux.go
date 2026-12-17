//go:build linux

package main

// The X11 hotkey: a passive grab of Space with the modifiers, on its own connection. Held for holdMs
// it becomes the gesture (hold down, the pointer is grabbed so a left click becomes a pick); let go
// sooner, the keystroke is typed back into the app through XTEST.

import (
	"fmt"
	"log"
	"runtime/debug"
	"time"

	"github.com/jezek/xgb"
	"github.com/jezek/xgb/xproto"
	"github.com/jezek/xgb/xtest"
)

const (
	ksSpace  = 0x0020
	ksEscape = 0xff1b

	xKeyPress   = 2
	xKeyRelease = 3

	modsRelevant = xproto.ModMaskShift | xproto.ModMaskControl | xproto.ModMask1 | xproto.ModMask4
)

var modBits = map[string]uint16{"ctrl": xproto.ModMaskControl, "alt": xproto.ModMask1, "shift": xproto.ModMaskShift}

// modIndex is the modifier's row in GetModifierMapping.
var modIndex = map[uint16]int{xproto.ModMaskShift: 0, xproto.ModMaskLock: 1, xproto.ModMaskControl: 2, xproto.ModMask1: 3}

const (
	hkIdle = iota
	hkPending
	hkHeld
)

type x11Hotkey struct {
	c     *xgb.Conn
	root  xproto.Window
	emit  Emit
	xtest bool
	xkb   bool // detectable autorepeat is on

	events chan any
	ctl    chan func()
	quit   chan struct{}
	done   chan struct{}

	// Owned by the loop goroutine.
	cfg        StartConfig
	mods       uint16
	space      xproto.Keycode
	esc        xproto.Keycode
	modKeys    map[xproto.Keycode]uint16 // keycode → modifier bit, for the hotkey's modifiers
	modFirst   map[uint16]xproto.Keycode
	grabbed    bool
	state      int
	gen        int
	ptrGrabbed bool
	btnDown    bool
	upPending  bool // the key went up while the button is still down: ungrab on its release
	cursor     xproto.Cursor
}

type holdFired int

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
	if err := xtest.Init(c); err != nil {
		log.Printf("XTEST unavailable (a short press can't be given back): %v", err)
	} else {
		h.xtest = true
	}
	h.xkb = enableDetectableAutoRepeat(c)
	if !h.xkb {
		log.Printf("XKB detectable autorepeat unavailable; telling repeats apart by timestamp")
	}
	h.cursor = crosshair(c)
	if err := h.loadKeymap(); err != nil {
		c.Close()
		return nil, err
	}
	go h.read()
	go h.loop()
	return h, nil
}

func crosshair(c *xgb.Conn) xproto.Cursor {
	font, err := xproto.NewFontId(c)
	if err != nil {
		return 0
	}
	if xproto.OpenFontChecked(c, font, 6, "cursor").Check() != nil {
		return 0
	}
	cur, err := xproto.NewCursorId(c)
	if err != nil {
		return 0
	}
	const xcCrosshair = 34
	if xproto.CreateGlyphCursorChecked(c, cur, font, font, xcCrosshair, xcCrosshair+1, 0, 0, 0, 0xffff, 0xffff, 0xffff).Check() != nil {
		return 0
	}
	xproto.CloseFont(c, font)
	return cur
}

// loadKeymap finds Space's and Escape's keycodes and the modifier keys.
func (h *x11Hotkey) loadKeymap() error {
	setup := xproto.Setup(h.c)
	minK, maxK := setup.MinKeycode, setup.MaxKeycode
	km, err := xproto.GetKeyboardMapping(h.c, minK, byte(maxK-minK+1)).Reply()
	if err != nil {
		return fmt.Errorf("GetKeyboardMapping: %w", err)
	}
	per := int(km.KeysymsPerKeycode)
	find := func(sym xproto.Keysym) xproto.Keycode {
		for col := 0; col < per; col++ {
			for i := 0; i*per+col < len(km.Keysyms); i++ {
				if km.Keysyms[i*per+col] == sym {
					return xproto.Keycode(int(minK) + i)
				}
			}
		}
		return 0
	}
	h.space, h.esc = find(ksSpace), find(ksEscape)
	if h.space == 0 {
		return errCode("failed", "the keyboard has no Space key")
	}
	mm, err := xproto.GetModifierMapping(h.c).Reply()
	if err != nil {
		return fmt.Errorf("GetModifierMapping: %w", err)
	}
	h.modKeys = map[xproto.Keycode]uint16{}
	h.modFirst = map[uint16]xproto.Keycode{}
	per = int(mm.KeycodesPerModifier)
	for bit, idx := range modIndex {
		for j := 0; j < per; j++ {
			kc := mm.Keycodes[idx*per+j]
			if kc == 0 {
				continue
			}
			h.modKeys[kc] = bit
			if _, ok := h.modFirst[bit]; !ok {
				h.modFirst[bit] = kc
			}
		}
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
	fired := make(chan holdFired, 4)
	for {
		select {
		case <-h.quit:
			h.release()
			return
		case f := <-h.ctl:
			f()
		case g := <-fired:
			if int(g) == h.gen && h.state == hkPending {
				h.state = hkHeld
				h.emit("hold", map[string]any{"state": "down"})
				h.grabPointer()
			}
		case ev, ok := <-h.events:
			if !ok {
				h.emit("error", map[string]any{"message": "the connection to the X display closed"})
				return
			}
			h.handle(ev, fired)
		}
	}
}

func (h *x11Hotkey) handle(ev any, fired chan holdFired) {
	switch e := ev.(type) {
	case xproto.KeyPressEvent:
		h.keyPress(e, fired)
	case xproto.KeyReleaseEvent:
		if !h.xkb && (e.Detail == h.space) && h.state != hkIdle {
			// Without detectable autorepeat a repeat is a release and a press with the same time.
			select {
			case next, ok := <-h.events:
				if !ok {
					return
				}
				if p, isPress := next.(xproto.KeyPressEvent); isPress && p.Detail == e.Detail && absDiff(uint32(p.Time), uint32(e.Time)) <= 1 {
					return
				}
				h.keyRelease(e)
				h.handle(next, fired)
				return
			case <-time.After(4 * time.Millisecond):
			}
		}
		h.keyRelease(e)
	case xproto.ButtonPressEvent:
		if h.state == hkHeld && e.Detail == 1 {
			h.btnDown = true
			h.emit("pick", map[string]any{"x": int(e.RootX), "y": int(e.RootY)})
		}
	case xproto.ButtonReleaseEvent:
		if e.Detail == 1 {
			h.btnDown = false
			if h.upPending {
				h.upPending = false
				h.ungrabPointer()
			}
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

func (h *x11Hotkey) keyPress(e xproto.KeyPressEvent, fired chan holdFired) {
	switch {
	case e.Detail == h.space && h.state == hkIdle:
		if e.State&modsRelevant != h.mods {
			return
		}
		h.state = hkPending
		h.gen++
		g := h.gen
		time.AfterFunc(time.Duration(h.cfg.HoldMs)*time.Millisecond, func() {
			select {
			case fired <- holdFired(g):
			default:
			}
		})
	case e.Detail == h.space:
		// Autorepeat while held.
	case h.state == hkHeld && e.Detail == h.esc && h.esc != 0:
		h.emit("cancel", nil)
	case h.state == hkPending:
		// Typing on with the modifier held (Ctrl+Space, then another key): not the gesture. Give the
		// Space back and replay this key.
		h.gen++
		h.state = hkIdle
		h.giveBack(e.Detail)
	}
}

func (h *x11Hotkey) keyRelease(e xproto.KeyReleaseEvent) {
	isMod := h.modKeys[e.Detail]&h.mods != 0
	if e.Detail != h.space && !isMod {
		return
	}
	switch h.state {
	case hkPending:
		h.gen++
		h.state = hkIdle
		h.giveBack(0)
	case hkHeld:
		h.state = hkIdle
		h.gen++
		h.emit("hold", map[string]any{"state": "up"})
		if h.btnDown {
			h.upPending = true
		} else {
			h.ungrabPointer()
		}
	}
}

// giveBack types the hotkey into the focused app as if it had never been taken (and then extra,
// when another key was pressed while the modifier was held).
func (h *x11Hotkey) giveBack(extra xproto.Keycode) {
	if !h.xtest {
		return
	}
	xproto.UngrabKeyboard(h.c, xproto.TimeCurrentTime)
	h.ungrabKeys()
	held := uint16(0)
	if qp, err := xproto.QueryPointer(h.c, h.root).Reply(); err == nil && qp != nil {
		held = qp.Mask
	}
	var faked []xproto.Keycode
	for bit, kc := range h.modFirst {
		if h.mods&bit != 0 && held&bit == 0 {
			h.fake(xKeyPress, kc)
			faked = append(faked, kc)
		}
	}
	// Space still physically down (another key came first): the server ignores a press of a key it
	// thinks is down, so let it go first.
	if km, err := xproto.QueryKeymap(h.c).Reply(); err == nil && km != nil && int(h.space)/8 < len(km.Keys) &&
		km.Keys[h.space/8]&(1<<(h.space%8)) != 0 {
		h.fake(xKeyRelease, h.space)
	}
	h.fake(xKeyPress, h.space)
	h.fake(xKeyRelease, h.space)
	for _, kc := range faked {
		h.fake(xKeyRelease, kc)
	}
	if extra != 0 {
		h.fake(xKeyPress, extra)
	}
	_, _ = xproto.GetInputFocus(h.c).Reply() // sync: the server has taken the fake events
	if err := h.grabKeys(); err != nil {
		log.Printf("regrab: %v", err)
		h.emit("error", map[string]any{"message": err.Error()})
	}
}

func (h *x11Hotkey) fake(typ byte, kc xproto.Keycode) {
	xtest.FakeInput(h.c, typ, byte(kc), 0, h.root, 0, 0, 0)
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
		return errCode("failed", fmt.Sprintf("another program holds %s (%v)", h.cfg.Hotkey, firstErr))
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

func (h *x11Hotkey) grabPointer() {
	mask := uint16(xproto.EventMaskButtonPress | xproto.EventMaskButtonRelease)
	r, err := xproto.GrabPointer(h.c, false, h.root, mask, xproto.GrabModeAsync, xproto.GrabModeAsync,
		xproto.WindowNone, h.cursor, xproto.TimeCurrentTime).Reply()
	if err != nil || r == nil || r.Status != xproto.GrabStatusSuccess {
		status := -1
		if r != nil {
			status = int(r.Status)
		}
		log.Printf("GrabPointer failed (status %d, %v): clicks won't be picked", status, err)
		return
	}
	h.ptrGrabbed = true
	h.btnDown = false
}

func (h *x11Hotkey) ungrabPointer() {
	if h.ptrGrabbed {
		xproto.UngrabPointer(h.c, xproto.TimeCurrentTime)
		_, _ = xproto.GetInputFocus(h.c).Reply()
		h.ptrGrabbed = false
	}
}

// release drops every grab (and closes a hold that is in progress).
func (h *x11Hotkey) release() {
	if h.state == hkHeld {
		h.emit("hold", map[string]any{"state": "up"})
	}
	h.state = hkIdle
	h.gen++
	h.upPending = false
	h.ungrabPointer()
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
			h.cfg = cfg
			return
		}
		h.release()
		h.cfg, h.mods = cfg, mods
		err = h.grabKeys()
		_, _ = xproto.GetInputFocus(h.c).Reply()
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
