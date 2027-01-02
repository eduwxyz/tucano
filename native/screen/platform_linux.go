//go:build linux

package main

// Linux: X11 (the window tree for what's under the pointer) or Wayland (the GlobalShortcuts and Screenshot portals), and AT-SPI over D-Bus for the
// accessibility tree.

import (
	"context"
	"os"
	"sync"
	"time"
	"unicode/utf8"
)

type linuxPlatform struct {
	wayland bool
	a11y    *atspi
	x       *x11
	portal  *portal

	mu     sync.Mutex
	appPid int

	// The field last read for a question, with what it held: Write puts a text there, and only there.
	picked  ref
	was     string
	written *string // what Write put there
}

func newPlatform() Platform {
	return &linuxPlatform{wayland: isWayland(), a11y: newATSPI(), x: newX11(), portal: newPortal()}
}

// isWayland: a Wayland session even when DISPLAY is set for XWayland (XGrabKey would only see the
// XWayland apps there).
func isWayland() bool {
	return os.Getenv("WAYLAND_DISPLAY") != "" || os.Getenv("XDG_SESSION_TYPE") == "wayland"
}

func (p *linuxPlatform) skipPid() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.appPid
}

func (p *linuxPlatform) Start(cfg StartConfig, emit Emit) (StartResult, error) {
	p.mu.Lock()
	p.appPid = cfg.AppPid
	p.mu.Unlock()
	if p.wayland {
		if err := p.portal.start(cfg, emit); err != nil {
			return StartResult{}, err
		}
		return StartResult{Platform: "wayland", Units: "pixels", CanPick: false}, nil
	}
	return StartResult{Platform: "x11", Units: "pixels", CanPick: true}, nil
}

func (p *linuxPlatform) Stop() {
	if p.wayland {
		p.portal.stop()
		return
	}
}

func (p *linuxPlatform) Permissions() map[string]bool {
	return map[string]bool{"accessibility": p.a11y.reachable()}
}

func (p *linuxPlatform) At(pt Point) (*Hit, error) {
	if p.wayland {
		return nil, errCode("unsupported", "Wayland has no picking: no program sees what is under the pointer")
	}
	win, err := p.x.windowAt(pt.X, pt.Y, p.skipPid())
	if err != nil {
		return nil, errCode("unsupported", err.Error())
	}
	hit := &Hit{Window: win}
	if win == nil {
		return hit, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	hit.Element, _, _ = p.a11y.elementAtPoint(ctx, win.Pid, win.Title, win.Rect, pt.X, pt.Y)
	return hit, nil
}

func (p *linuxPlatform) Read(pt *Point, area *Rect, quick bool) (*Reading, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 800*time.Millisecond)
	defer cancel()
	if p.wayland {
		if pt != nil {
			return nil, errCode("unsupported", "Wayland has no picking: read without x/y reads the focused window")
		}
		return p.readFocusedA11y(ctx, 0, nil, quick), nil
	}
	if pt == nil {
		win, err := p.x.activeWindow(p.skipPid())
		if err != nil {
			return nil, errCode("unsupported", err.Error())
		}
		if win == nil {
			return &Reading{}, nil
		}
		return p.readFocusedA11y(ctx, win.Pid, win, quick), nil
	}
	win, err := p.x.windowAt(pt.X, pt.Y, p.skipPid())
	if err != nil {
		return nil, errCode("unsupported", err.Error())
	}
	out := &Reading{Window: win}
	if win == nil {
		return out, nil
	}
	atCtx, atCancel := context.WithTimeout(ctx, 250*time.Millisecond)
	el, deep, frame := p.a11y.elementAtPoint(atCtx, win.Pid, win.Title, win.Rect, pt.X, pt.Y)
	atCancel()
	if area == nil {
		out.Element = el
	}
	p.pick(ctx, out.Element, deep)
	if e := out.Element; !quick && e != nil && e.Name == "" && e.Value == "" && !e.Editable {
		// Between two lines of a paragraph a browser gives the block around it, with no words of its own.
		wctx, wcancel := context.WithTimeout(ctx, 100*time.Millisecond)
		words, _, _ := p.a11y.windowText(wctx, deep, nil)
		wcancel()
		if words = oneLine(words); utf8.RuneCountInString(words) <= 300 && words != "" {
			e.Name = words
			if e.Role == "group" {
				e.Role = "text"
			}
		}
	}
	if !quick {
		p.fill(ctx, out, deep, frame, area)
	}
	return out, nil
}

// readFocusedA11y: the active top-level accessible (of pid when known) and its focused element.
// win is the X11 window when there is one; on Wayland it's built from AT-SPI.
func (p *linuxPlatform) readFocusedA11y(ctx context.Context, pid int, win *Win, quick bool) *Reading {
	out := &Reading{Window: win}
	title := ""
	if win != nil {
		title = win.Title
	}
	app, frame, ok := p.a11y.activeFrame(ctx, pid, p.skipPid(), title)
	if !ok {
		return out
	}
	if out.Window == nil {
		w := &Win{Rect: frame.ext.rect(), Title: frame.name, Pid: p.a11y.pid(ctx, app.Name)}
		w.App = prettyApp(p.a11y.name(ctx, app))
		if w.App == "" {
			w.App = w.Title
		}
		out.Window = w
	}
	var deep ref
	if f, ok := p.a11y.focusedIn(ctx, frame.r); ok {
		deep = f
		if el, ext, ok := p.a11y.describe(ctx, f); ok && !sameRect(ext.rect(), frame.ext.rect()) {
			out.Element = el
		}
	}
	if !quick {
		p.fill(ctx, out, deep, frame.r, nil)
	}
	return out
}

// fill adds the url (from the element's document, or the first one in the window) and the text.
func (p *linuxPlatform) fill(ctx context.Context, out *Reading, deep, frame ref, area *Rect) {
	if !deep.null() {
		uctx, cancel := context.WithTimeout(ctx, 150*time.Millisecond)
		out.URL = p.a11y.urlFrom(uctx, deep)
		cancel()
	}
	if frame.null() {
		return
	}
	text, in, url := p.a11y.windowText(ctx, frame, area)
	out.Text, out.Inside = text, in
	if out.URL == "" {
		out.URL = url
	}
}

// pick keeps the field a text may be written in.
func (p *linuxPlatform) pick(ctx context.Context, el *Elem, r ref) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.picked, p.was, p.written = ref{}, "", nil
	if el != nil && el.Editable {
		p.picked, p.was = r, stripObj(p.a11y.text(ctx, r))
	}
}

func (p *linuxPlatform) Write(text *string) (bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.picked.null() || (text == nil && p.written == nil) {
		return false, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	// What the person typed there meanwhile is never lost.
	held := p.was
	if p.written != nil {
		held = *p.written
	}
	if !sameText(stripObj(p.a11y.text(ctx, p.picked)), held) {
		return false, nil
	}
	next := p.was
	if text != nil {
		next = *text
	}
	if !p.a11y.setText(ctx, p.picked, next) {
		return false, nil
	}
	p.written = text
	return true, nil
}

func (p *linuxPlatform) Screenshot() (string, error) {
	if !p.wayland {
		return "", errCode("unsupported", "screenshot is for Wayland; on X11 the app takes the picture")
	}
	return p.portal.screenshot()
}

func (p *linuxPlatform) Close() {
	p.portal.close()
	p.x.close()
	p.a11y.close()
}
