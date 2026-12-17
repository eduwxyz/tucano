//go:build linux

package main

// Wayland: the hotkey through org.freedesktop.portal.GlobalShortcuts and the screen picture through
// org.freedesktop.portal.Screenshot. No program sees the pointer outside its own windows there, so
// there are no picks.

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	portalDest      = "org.freedesktop.portal.Desktop"
	portalPath      = dbus.ObjectPath("/org/freedesktop/portal/desktop")
	portalRequest   = "org.freedesktop.portal.Request"
	portalSession   = "org.freedesktop.portal.Session"
	portalShortcuts = "org.freedesktop.portal.GlobalShortcuts"
	portalShot      = "org.freedesktop.portal.Screenshot"
	shortcutID      = "screen"
)

type portalResponse struct {
	code    uint32
	results map[string]dbus.Variant
}

type portal struct {
	mu   sync.Mutex
	conn *dbus.Conn

	waitMu  sync.Mutex
	waiters map[dbus.ObjectPath]chan portalResponse

	// The shortcut session and the hold, under mu.
	session dbus.ObjectPath
	hotkey  string
	cfg     StartConfig
	emit    Emit
	active  bool
	held    bool
	gen     int
}

func newPortal() *portal { return &portal{waiters: map[dbus.ObjectPath]chan portalResponse{}} }

func (p *portal) bus() (*dbus.Conn, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.busLocked()
}

func (p *portal) busLocked() (*dbus.Conn, error) {
	if p.conn != nil && p.conn.Connected() {
		return p.conn, nil
	}
	c, err := dbus.SessionBusPrivateNoAutoStartup()
	if err != nil {
		return nil, fmt.Errorf("session bus: %w", err)
	}
	if err := c.Auth(nil); err != nil {
		c.Close()
		return nil, fmt.Errorf("session bus auth: %w", err)
	}
	if err := c.Hello(); err != nil {
		c.Close()
		return nil, fmt.Errorf("session bus hello: %w", err)
	}
	ch := make(chan *dbus.Signal, 64)
	c.Signal(ch)
	if err := c.AddMatchSignal(dbus.WithMatchInterface(portalRequest), dbus.WithMatchMember("Response")); err != nil {
		log.Printf("portal match: %v", err)
	}
	if err := c.AddMatchSignal(dbus.WithMatchInterface(portalShortcuts), dbus.WithMatchObjectPath(portalPath)); err != nil {
		log.Printf("portal match: %v", err)
	}
	if err := c.AddMatchSignal(dbus.WithMatchInterface(portalSession), dbus.WithMatchMember("Closed")); err != nil {
		log.Printf("portal match: %v", err)
	}
	p.conn = c
	go p.signals(ch)
	return c, nil
}

func (p *portal) signals(ch chan *dbus.Signal) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("panic in the portal signals: %v", r)
		}
	}()
	for s := range ch {
		switch s.Name {
		case portalRequest + ".Response":
			if len(s.Body) < 2 {
				continue
			}
			code, _ := s.Body[0].(uint32)
			res, _ := s.Body[1].(map[string]dbus.Variant)
			p.waitMu.Lock()
			w := p.waiters[s.Path]
			delete(p.waiters, s.Path)
			p.waitMu.Unlock()
			if w != nil {
				w <- portalResponse{code, res}
			}
		case portalShortcuts + ".Activated", portalShortcuts + ".Deactivated":
			if len(s.Body) < 2 {
				continue
			}
			sess, _ := s.Body[0].(dbus.ObjectPath)
			id, _ := s.Body[1].(string)
			p.shortcut(sess, id, s.Name == portalShortcuts+".Activated")
		case portalSession + ".Closed":
			p.mu.Lock()
			mine := s.Path == p.session && p.session != ""
			var emit Emit
			if mine {
				p.session = ""
				emit = p.emit
				if p.held {
					p.held = false
					emit("hold", map[string]any{"state": "up"})
				}
				p.active = false
				p.gen++
			}
			p.mu.Unlock()
			if mine && emit != nil {
				emit("error", map[string]any{"message": "the system closed the shortcut session"})
			}
		}
	}
}

func (p *portal) shortcut(sess dbus.ObjectPath, id string, down bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if sess != p.session || id != shortcutID || p.emit == nil {
		return
	}
	if down {
		if p.active {
			return
		}
		p.active = true
		p.gen++
		g := p.gen
		time.AfterFunc(time.Duration(p.cfg.HoldMs)*time.Millisecond, func() {
			p.mu.Lock()
			defer p.mu.Unlock()
			if p.gen == g && p.active && !p.held && p.emit != nil {
				p.held = true
				p.emit("hold", map[string]any{"state": "down"})
			}
		})
		return
	}
	p.active = false
	p.gen++
	if p.held {
		p.held = false
		p.emit("hold", map[string]any{"state": "up"})
	}
}

func token() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return "tucano" + hex.EncodeToString(b)
}

// request calls a portal method that answers through a Request object and waits for its Response.
func (p *portal) request(ctx context.Context, iface, method, tok string, args ...any) (portalResponse, error) {
	c, err := p.bus()
	if err != nil {
		return portalResponse{}, err
	}
	names := c.Names()
	if len(names) == 0 {
		return portalResponse{}, fmt.Errorf("no unique name on the session bus")
	}
	sender := strings.ReplaceAll(strings.TrimPrefix(names[0], ":"), ".", "_")
	predicted := dbus.ObjectPath("/org/freedesktop/portal/desktop/request/" + sender + "/" + tok)
	ch := make(chan portalResponse, 1)
	p.waitMu.Lock()
	p.waiters[predicted] = ch
	p.waitMu.Unlock()
	cleanup := func(paths ...dbus.ObjectPath) {
		p.waitMu.Lock()
		for _, path := range paths {
			delete(p.waiters, path)
		}
		p.waitMu.Unlock()
	}
	var handle dbus.ObjectPath
	callCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	err = c.Object(portalDest, portalPath).CallWithContext(callCtx, iface+"."+method, 0, args...).Store(&handle)
	cancel()
	if err != nil {
		cleanup(predicted)
		return portalResponse{}, err
	}
	if handle != predicted && handle != "" {
		// An old portal: the handle isn't the predicted one.
		p.waitMu.Lock()
		p.waiters[handle] = ch
		p.waitMu.Unlock()
	}
	select {
	case r := <-ch:
		cleanup(predicted, handle)
		return r, nil
	case <-ctx.Done():
		cleanup(predicted, handle)
		_ = c.Object(portalDest, handle).Call(portalRequest+".Close", 0).Err
		return portalResponse{}, ctx.Err()
	}
}

// hasInterface tells whether the portal implements iface (by reading its version).
func (p *portal) hasInterface(iface string) bool {
	c, err := p.bus()
	if err != nil {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	var v dbus.Variant
	return c.Object(portalDest, portalPath).CallWithContext(ctx, "org.freedesktop.DBus.Properties.Get", 0, iface, "version").Store(&v) == nil
}

func preferredTrigger(hotkey string) string {
	var parts []string
	for _, m := range hotkeyMods[hotkey] {
		parts = append(parts, strings.ToUpper(m))
	}
	return strings.Join(append(parts, "space"), "+")
}

// start opens a GlobalShortcuts session and binds the shortcut (again when the key changes).
func (p *portal) start(cfg StartConfig, emit Emit) error {
	p.mu.Lock()
	if p.session != "" && p.hotkey == cfg.Hotkey {
		p.cfg, p.emit = cfg, emit
		p.mu.Unlock()
		return nil
	}
	p.mu.Unlock()
	p.stop()

	if _, err := p.bus(); err != nil {
		return errCode("unsupported", "the session bus can't be reached: "+err.Error())
	}
	if !p.hasInterface(portalShortcuts) {
		return errCode("unsupported", "this desktop has no global shortcuts portal (org.freedesktop.portal.GlobalShortcuts), so the key can't be watched on Wayland")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	tok := token()
	r, err := p.request(ctx, portalShortcuts, "CreateSession", tok, map[string]dbus.Variant{
		"handle_token":         dbus.MakeVariant(tok),
		"session_handle_token": dbus.MakeVariant(token()),
	})
	if err != nil {
		return errCode("failed", "the shortcuts portal didn't open a session: "+err.Error())
	}
	if r.code != 0 {
		return errCode("failed", fmt.Sprintf("the shortcuts portal refused the session (%d)", r.code))
	}
	var session dbus.ObjectPath
	switch v := r.results["session_handle"].Value().(type) {
	case string:
		session = dbus.ObjectPath(v)
	case dbus.ObjectPath:
		session = v
	}
	if session == "" {
		return errCode("failed", "the shortcuts portal gave no session")
	}
	p.mu.Lock()
	p.session, p.hotkey, p.cfg, p.emit = session, cfg.Hotkey, cfg, emit
	p.mu.Unlock()

	type shortcut struct {
		ID   string
		Opts map[string]dbus.Variant
	}
	shortcuts := []shortcut{{shortcutID, map[string]dbus.Variant{
		"description":       dbus.MakeVariant("Ask Tucano about the screen"),
		"preferred_trigger": dbus.MakeVariant(preferredTrigger(cfg.Hotkey)),
	}}}
	tok = token()
	r, err = p.request(ctx, portalShortcuts, "BindShortcuts", tok, session, shortcuts, "", map[string]dbus.Variant{
		"handle_token": dbus.MakeVariant(tok),
	})
	if err != nil || r.code != 0 {
		p.stop()
		if err != nil {
			return errCode("failed", "the shortcuts portal didn't bind the key: "+err.Error())
		}
		return errCode("failed", fmt.Sprintf("the shortcut was refused (%d)", r.code))
	}
	return nil
}

func (p *portal) stop() {
	p.mu.Lock()
	sess := p.session
	p.session, p.hotkey = "", ""
	if p.held && p.emit != nil {
		p.emit("hold", map[string]any{"state": "up"})
	}
	p.held, p.active = false, false
	p.gen++
	c := p.conn
	p.mu.Unlock()
	if sess != "" && c != nil {
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		_ = c.Object(portalDest, sess).CallWithContext(ctx, portalSession+".Close", 0).Err
		cancel()
	}
}

func (p *portal) close() {
	p.stop()
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.conn != nil {
		p.conn.Close()
		p.conn = nil
	}
}

// screenshot asks the portal for a picture of the screen (not interactive) and returns its path.
func (p *portal) screenshot() (string, error) {
	if _, err := p.bus(); err != nil {
		return "", errCode("unsupported", "the session bus can't be reached: "+err.Error())
	}
	if !p.hasInterface(portalShot) {
		return "", errCode("unsupported", "this desktop has no screenshot portal")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	tok := token()
	r, err := p.request(ctx, portalShot, "Screenshot", tok, "", map[string]dbus.Variant{
		"handle_token": dbus.MakeVariant(tok),
		"interactive":  dbus.MakeVariant(false),
	})
	if err != nil {
		return "", errCode("failed", "the screenshot portal: "+err.Error())
	}
	switch r.code {
	case 0:
	case 1:
		return "", errCode("no_permission", "the screenshot was refused")
	default:
		return "", errCode("failed", fmt.Sprintf("the screenshot failed (%d)", r.code))
	}
	uri, _ := r.results["uri"].Value().(string)
	u, err := url.Parse(uri)
	if err != nil || u.Scheme != "file" || u.Path == "" {
		return "", errCode("failed", "the screenshot portal gave no file: "+uri)
	}
	return u.Path, nil
}
