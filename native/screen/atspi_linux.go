//go:build linux

package main

// AT-SPI over D-Bus: the accessibility tree of GTK, Qt, Chromium/Electron and Firefox apps.
// The tree lives on its own bus (org.a11y.Bus tells where); every object is a (bus name, path) pair.

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/godbus/dbus/v5"
)

const (
	atspiAccessible = "org.a11y.atspi.Accessible"
	atspiComponent  = "org.a11y.atspi.Component"
	atspiText       = "org.a11y.atspi.Text"
	atspiEditable   = "org.a11y.atspi.EditableText"
	atspiValue      = "org.a11y.atspi.Value"
	atspiDocument   = "org.a11y.atspi.Document"
	atspiNullPath   = "/org/a11y/atspi/null"
	coordScreen     = uint32(0)

	stateActive   = 1
	stateDefunct  = 6
	stateFocused  = 12
	stateEditable = 7
	stateEnabled  = 8
	stateShowing  = 25
	stateVisible  = 30
)

// ref is an accessible object: the (so) pair AT-SPI passes around.
type ref struct {
	Name string
	Path dbus.ObjectPath
}

func (r ref) null() bool { return r.Name == "" || r.Path == "" || r.Path == atspiNullPath }

type extents struct{ X, Y, W, H int32 }

func (e extents) rect() Rect { return Rect{int(e.X), int(e.Y), int(e.W), int(e.H)} }

func (e extents) contains(x, y int) bool {
	return e.W > 0 && e.H > 0 && x >= int(e.X) && y >= int(e.Y) && x < int(e.X+e.W) && y < int(e.Y+e.H)
}

type atspi struct {
	mu       sync.Mutex
	conn     *dbus.Conn
	lastFail time.Time
	lastErr  error

	pidMu sync.Mutex
	pids  map[string]int // bus name → process id
}

func newATSPI() *atspi { return &atspi{pids: map[string]int{}} }

// bus connects to the accessibility bus (lazily; a failure is remembered for 2 s so `at` stays fast).
func (a *atspi) bus() (*dbus.Conn, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.conn != nil && a.conn.Connected() {
		return a.conn, nil
	}
	if a.conn != nil {
		a.conn.Close()
		a.conn = nil
		a.pidMu.Lock()
		a.pids = map[string]int{}
		a.pidMu.Unlock()
	}
	if !a.lastFail.IsZero() && time.Since(a.lastFail) < 2*time.Second {
		return nil, a.lastErr
	}
	c, err := connectA11yBus()
	if err != nil {
		a.lastFail, a.lastErr = time.Now(), err
		log.Printf("accessibility bus: %v", err)
		return nil, err
	}
	a.lastFail, a.lastErr = time.Time{}, nil
	a.conn = c
	return c, nil
}

func connectA11yBus() (*dbus.Conn, error) {
	addr := os.Getenv("AT_SPI_BUS_ADDRESS")
	if addr == "" {
		sess, err := dbus.SessionBusPrivateNoAutoStartup()
		if err != nil {
			return nil, fmt.Errorf("session bus: %w", err)
		}
		defer sess.Close()
		if err := sess.Auth(nil); err != nil {
			return nil, fmt.Errorf("session bus auth: %w", err)
		}
		if err := sess.Hello(); err != nil {
			return nil, fmt.Errorf("session bus hello: %w", err)
		}
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		defer cancel()
		if err := sess.Object("org.a11y.Bus", "/org/a11y/bus").CallWithContext(ctx, "org.a11y.Bus.GetAddress", 0).Store(&addr); err != nil {
			return nil, fmt.Errorf("org.a11y.Bus.GetAddress: %w", err)
		}
	}
	c, err := dbus.Dial(addr)
	if err != nil {
		return nil, fmt.Errorf("dial %s: %w", addr, err)
	}
	if err := c.Auth(nil); err != nil {
		c.Close()
		return nil, fmt.Errorf("auth: %w", err)
	}
	if err := c.Hello(); err != nil {
		c.Close()
		return nil, fmt.Errorf("hello: %w", err)
	}
	return c, nil
}

func (a *atspi) reachable() bool {
	_, err := a.bus()
	return err == nil
}

func (a *atspi) close() {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.conn != nil {
		a.conn.Close()
		a.conn = nil
	}
}

// --- calls ---

func (a *atspi) call(ctx context.Context, r ref, method string, args ...any) *dbus.Call {
	c, err := a.bus()
	if err != nil {
		return &dbus.Call{Err: err}
	}
	return c.Object(r.Name, r.Path).CallWithContext(ctx, method, 0, args...)
}

func (a *atspi) prop(ctx context.Context, r ref, iface, name string) (dbus.Variant, error) {
	var v dbus.Variant
	err := a.call(ctx, r, "org.freedesktop.DBus.Properties.Get", iface, name).Store(&v)
	return v, err
}

func (a *atspi) children(ctx context.Context, r ref) ([]ref, error) {
	var out []ref
	err := a.call(ctx, r, atspiAccessible+".GetChildren").Store(&out)
	if err == nil {
		return out, nil
	}
	if ctx.Err() != nil {
		return nil, err
	}
	// Older bridges: ChildCount + GetChildAtIndex.
	v, err2 := a.prop(ctx, r, atspiAccessible, "ChildCount")
	if err2 != nil {
		return nil, err
	}
	n, _ := v.Value().(int32)
	if n > 500 {
		n = 500
	}
	for i := int32(0); i < n && ctx.Err() == nil; i++ {
		var c ref
		if a.call(ctx, r, atspiAccessible+".GetChildAtIndex", i).Store(&c) == nil && !c.null() {
			out = append(out, c)
		}
	}
	return out, nil
}

func (a *atspi) state(ctx context.Context, r ref) (uint64, error) {
	var s []uint32
	if err := a.call(ctx, r, atspiAccessible+".GetState").Store(&s); err != nil {
		return 0, err
	}
	var v uint64
	if len(s) > 0 {
		v = uint64(s[0])
	}
	if len(s) > 1 {
		v |= uint64(s[1]) << 32
	}
	return v, nil
}

func has(state uint64, bit int) bool { return state&(1<<uint(bit)) != 0 }

func (a *atspi) roleName(ctx context.Context, r ref) string {
	var s string
	_ = a.call(ctx, r, atspiAccessible+".GetRoleName").Store(&s)
	return s
}

func (a *atspi) name(ctx context.Context, r ref) string {
	v, err := a.prop(ctx, r, atspiAccessible, "Name")
	if err != nil {
		return ""
	}
	s, _ := v.Value().(string)
	return strings.TrimSpace(s)
}

func (a *atspi) parent(ctx context.Context, r ref) ref {
	v, err := a.prop(ctx, r, atspiAccessible, "Parent")
	if err != nil {
		return ref{}
	}
	var p ref
	if v.Store(&p) != nil {
		return ref{}
	}
	return p
}

func (a *atspi) interfaces(ctx context.Context, r ref) []string {
	var s []string
	_ = a.call(ctx, r, atspiAccessible+".GetInterfaces").Store(&s)
	return s
}

func (a *atspi) extents(ctx context.Context, r ref) (extents, error) {
	var e extents
	err := a.call(ctx, r, atspiComponent+".GetExtents", coordScreen).Store(&e)
	return e, err
}

func (a *atspi) atPoint(ctx context.Context, r ref, x, y int) ref {
	var c ref
	if a.call(ctx, r, atspiComponent+".GetAccessibleAtPoint", int32(x), int32(y), coordScreen).Store(&c) != nil {
		return ref{}
	}
	return c
}

func (a *atspi) text(ctx context.Context, r ref) string {
	var s string
	_ = a.call(ctx, r, atspiText+".GetText", int32(0), int32(-1)).Store(&s)
	return s
}

func (a *atspi) value(ctx context.Context, r ref) string {
	v, err := a.prop(ctx, r, atspiValue, "CurrentValue")
	if err != nil {
		return ""
	}
	if f, ok := v.Value().(float64); ok {
		return strings.TrimSuffix(strings.TrimRight(fmt.Sprintf("%.4f", f), "0"), ".")
	}
	return ""
}

// docURL reads a document's address (Firefox: DocURL; Chromium: URI/URL).
func (a *atspi) docURL(ctx context.Context, r ref) string {
	var attrs map[string]string
	if a.call(ctx, r, atspiDocument+".GetAttributes").Store(&attrs) == nil {
		for _, k := range []string{"DocURL", "URI", "URL", "DocumentURL"} {
			if u := strings.TrimSpace(attrs[k]); looksLikeURL(u) {
				return u
			}
		}
	}
	var u string
	if a.call(ctx, r, atspiDocument+".GetAttributeValue", "DocURL").Store(&u) == nil && looksLikeURL(u) {
		return u
	}
	return ""
}

func looksLikeURL(u string) bool {
	return u != "" && (strings.Contains(u, "://") || strings.HasPrefix(u, "about:") || strings.HasPrefix(u, "data:"))
}

// pid is the process behind a bus name on the accessibility bus (cached).
func (a *atspi) pid(ctx context.Context, busName string) int {
	a.pidMu.Lock()
	p, ok := a.pids[busName]
	a.pidMu.Unlock()
	if ok {
		return p
	}
	c, err := a.bus()
	if err != nil {
		return 0
	}
	var u uint32
	if err := c.BusObject().CallWithContext(ctx, "org.freedesktop.DBus.GetConnectionUnixProcessID", 0, busName).Store(&u); err != nil {
		return 0
	}
	a.pidMu.Lock()
	a.pids[busName] = int(u)
	a.pidMu.Unlock()
	return int(u)
}

var registryRoot = ref{Name: "org.a11y.atspi.Registry", Path: "/org/a11y/atspi/accessible/root"}

func (a *atspi) apps(ctx context.Context) ([]ref, error) {
	return a.children(ctx, registryRoot)
}

// appsByPid returns the applications whose process is pid.
func (a *atspi) appsByPid(ctx context.Context, pid int) []ref {
	apps, err := a.apps(ctx)
	if err != nil {
		return nil
	}
	pids := make([]int, len(apps))
	var wg sync.WaitGroup
	for i, app := range apps {
		wg.Add(1)
		go func(i int, app ref) {
			defer wg.Done()
			pids[i] = a.pid(ctx, app.Name)
		}(i, app)
	}
	wg.Wait()
	var out []ref
	for i, app := range apps {
		if pids[i] == pid {
			out = append(out, app)
		}
	}
	return out
}

type frameInfo struct {
	r     ref
	state uint64
	ext   extents
	extOK bool
	name  string
}

// frames lists an app's top-level windows with their state and extents.
func (a *atspi) frames(ctx context.Context, app ref) []frameInfo {
	kids, err := a.children(ctx, app)
	if err != nil {
		return nil
	}
	if len(kids) > 64 {
		kids = kids[:64]
	}
	out := make([]frameInfo, len(kids))
	var wg sync.WaitGroup
	for i, k := range kids {
		out[i].r = k
		wg.Add(3)
		go func(f *frameInfo) {
			defer wg.Done()
			f.state, _ = a.state(ctx, f.r)
		}(&out[i])
		go func(f *frameInfo) {
			defer wg.Done()
			e, err := a.extents(ctx, f.r)
			f.ext, f.extOK = e, err == nil
		}(&out[i])
		go func(f *frameInfo) {
			defer wg.Done()
			f.name = a.name(ctx, f.r)
		}(&out[i])
	}
	wg.Wait()
	return out
}

// frameAt finds the top-level accessible of the window (pid, title) that holds the point.
func (a *atspi) frameAt(ctx context.Context, pid int, title string, x, y int) (ref, bool) {
	var best *frameInfo
	score := -1
	consider := func(fs []frameInfo) {
		for i := range fs {
			f := &fs[i]
			if has(f.state, stateDefunct) || !f.extOK || !f.ext.contains(x, y) {
				continue
			}
			s := 0
			if has(f.state, stateShowing) {
				s += 4
			}
			if has(f.state, stateActive) {
				s += 2
			}
			if title != "" && f.name == title {
				s += 3
			}
			if s > score {
				best, score = f, s
			}
		}
	}
	if pid > 0 {
		for _, app := range a.appsByPid(ctx, pid) {
			consider(a.frames(ctx, app))
		}
	}
	if best == nil && title != "" && ctx.Err() == nil {
		// No pid (or the app's accessibility runs in another process): match by title.
		for _, f := range a.framesNamed(ctx, title) {
			if best == nil {
				f := f
				best = &f
			}
		}
	}
	if best == nil {
		return ref{}, false
	}
	return best.r, true
}

func (a *atspi) framesNamed(ctx context.Context, title string) []frameInfo {
	apps, err := a.apps(ctx)
	if err != nil {
		return nil
	}
	var mu sync.Mutex
	var out []frameInfo
	var wg sync.WaitGroup
	for _, app := range apps {
		wg.Add(1)
		go func(app ref) {
			defer wg.Done()
			kids, err := a.children(ctx, app)
			if err != nil {
				return
			}
			for _, k := range kids {
				if a.name(ctx, k) == title {
					mu.Lock()
					out = append(out, frameInfo{r: k, name: title})
					mu.Unlock()
				}
			}
		}(app)
	}
	wg.Wait()
	return out
}

// elementAt descends from frame with GetAccessibleAtPoint to the deepest object under the point.
func (a *atspi) deepestAt(ctx context.Context, frame ref, x, y int) ref {
	cur := frame
	for i := 0; i < 40 && ctx.Err() == nil; i++ {
		c := a.atPoint(ctx, cur, x, y)
		if c.null() || c == cur {
			break
		}
		cur = c
	}
	return cur
}

// describe builds the protocol's Elem for an accessible.
func (a *atspi) describe(ctx context.Context, r ref) (*Elem, extents, bool) {
	var (
		role, name string
		ifaces     []string
		ext        extents
		extErr     error
		wg         sync.WaitGroup
	)
	wg.Add(4)
	go func() { defer wg.Done(); role = a.roleName(ctx, r) }()
	go func() { defer wg.Done(); name = a.name(ctx, r) }()
	go func() { defer wg.Done(); ifaces = a.interfaces(ctx, r) }()
	go func() { defer wg.Done(); ext, extErr = a.extents(ctx, r) }()
	wg.Wait()
	if role == "" && name == "" && extErr != nil {
		return nil, ext, false
	}
	el := &Elem{Rect: ext.rect(), Role: shortRole(role), Name: capRunes(oneLine(name), maxValue)}
	var value string
	if hasIface(ifaces, atspiText) {
		raw := a.text(ctx, r)
		if strings.ContainsRune(raw, objChar) {
			// Hypertext (a paragraph with links): put the children's text back in place.
			n := node{r: r, text: raw}
			n.kids, _ = a.children(ctx, r)
			if inl, ok := a.inline(ctx, n, 0); ok {
				raw = inl
			}
		}
		value = strings.TrimSpace(stripObj(raw))
	} else if hasIface(ifaces, atspiValue) {
		value = a.value(ctx, r)
	}
	if value != "" && value != el.Name {
		el.Value = capRunes(value, maxValue)
	}
	if el.Name == "" && el.Value != "" && isStaticText(role) {
		el.Name, el.Value = capRunes(oneLine(el.Value), maxValue), ""
	}
	return el, ext, true
}

func hasIface(list []string, name string) bool {
	for _, s := range list {
		if s == name {
			return true
		}
	}
	return false
}

// elementAtPoint: the element under (x, y) in the window (pid, title) whose rect is win.
// It returns the element (nil when only the window was found) and the deepest accessible.
func (a *atspi) elementAtPoint(ctx context.Context, pid int, title string, win Rect, x, y int) (*Elem, ref, ref) {
	frame, ok := a.frameAt(ctx, pid, title, x, y)
	if !ok {
		return nil, ref{}, ref{}
	}
	deep := a.deepestAt(ctx, frame, x, y)
	if deep == frame {
		return nil, deep, frame
	}
	field, editable := a.fieldAround(ctx, deep)
	if editable {
		deep = field
	}
	el, ext, ok := a.describe(ctx, deep)
	if !ok {
		return nil, deep, frame
	}
	if editable {
		el.Role, el.Editable = "field", true
		if held := strings.TrimSpace(stripObj(a.text(ctx, deep))); held != "" {
			el.Value = held
		}
	}
	if sameRect(ext.rect(), win) {
		return nil, deep, frame
	}
	if fe, err := a.extents(ctx, frame); err == nil && sameRect(ext.rect(), fe.rect()) {
		return nil, deep, frame
	}
	return el, deep, frame
}

func sameRect(a, b Rect) bool {
	near := func(p, q int) bool { return p-q <= 2 && q-p <= 2 }
	return near(a.X, b.X) && near(a.Y, b.Y) && near(a.W, b.W) && near(a.H, b.H)
}

// activeFrame finds the active top-level accessible: in the apps of pid (pid > 0) or in every app.
func (a *atspi) activeFrame(ctx context.Context, pid, skipPid int, title string) (app ref, frame frameInfo, ok bool) {
	var apps []ref
	if pid > 0 {
		apps = a.appsByPid(ctx, pid)
	} else {
		all, err := a.apps(ctx)
		if err != nil {
			return ref{}, frameInfo{}, false
		}
		apps = all
	}
	type found struct {
		app   ref
		f     frameInfo
		score int
	}
	var mu sync.Mutex
	var best *found
	var wg sync.WaitGroup
	for _, ap := range apps {
		wg.Add(1)
		go func(ap ref) {
			defer wg.Done()
			if skipPid > 0 && a.pid(ctx, ap.Name) == skipPid {
				return
			}
			for _, f := range a.frames(ctx, ap) {
				if has(f.state, stateDefunct) {
					continue
				}
				s := 0
				if has(f.state, stateActive) {
					s += 8
				}
				if title != "" && f.name == title {
					s += 4
				}
				if has(f.state, stateShowing) {
					s++
				}
				if pid <= 0 && !has(f.state, stateActive) {
					continue
				}
				mu.Lock()
				if best == nil || s > best.score {
					best = &found{ap, f, s}
				}
				mu.Unlock()
			}
		}(ap)
	}
	wg.Wait()
	if best == nil {
		return ref{}, frameInfo{}, false
	}
	return best.app, best.f, true
}

// focusedIn looks for the FOCUSED descendant of frame, depth first through showing objects, within
// a node and time budget.
func (a *atspi) focusedIn(ctx context.Context, frame ref) (ref, bool) {
	ctx, cancel := context.WithTimeout(ctx, 250*time.Millisecond)
	defer cancel()
	visited := 0
	var walk func(r ref, depth int) (ref, bool)
	walk = func(r ref, depth int) (ref, bool) {
		if depth > 30 || visited > 600 || ctx.Err() != nil {
			return ref{}, false
		}
		kids, err := a.children(ctx, r)
		if err != nil || len(kids) == 0 {
			return ref{}, false
		}
		if len(kids) > 200 {
			kids = kids[:200]
		}
		states := make([]uint64, len(kids))
		var wg sync.WaitGroup
		for i, k := range kids {
			wg.Add(1)
			go func(i int, k ref) { defer wg.Done(); states[i], _ = a.state(ctx, k) }(i, k)
		}
		wg.Wait()
		visited += len(kids)
		for i, k := range kids {
			if has(states[i], stateFocused) {
				return k, true
			}
		}
		for i, k := range kids {
			if has(states[i], stateShowing) {
				if f, ok := walk(k, depth+1); ok {
					return f, true
				}
			}
		}
		return ref{}, false
	}
	return walk(frame, 0)
}

// urlFrom walks up from r to a web document and reads its address.
func (a *atspi) urlFrom(ctx context.Context, r ref) string {
	for i := 0; i < 60 && !r.null() && ctx.Err() == nil; i++ {
		role := a.roleName(ctx, r)
		if role == "document web" || role == "document frame" {
			if u := a.docURL(ctx, r); u != "" {
				return u
			}
		}
		if role == "frame" || role == "application" || role == "window" {
			return ""
		}
		p := a.parent(ctx, r)
		if p == r {
			break
		}
		r = p
	}
	return ""
}

// --- the window's text ---

type node struct {
	r      ref
	role   string
	name   string
	state  uint64
	ifaces []string
	kids   []ref
	text   string
	ok     bool
}

func (a *atspi) node(ctx context.Context, r ref) node {
	n := node{r: r}
	var wg sync.WaitGroup
	var stErr error
	wg.Add(5)
	go func() { defer wg.Done(); n.state, stErr = a.state(ctx, r) }()
	go func() { defer wg.Done(); n.role = a.roleName(ctx, r) }()
	go func() { defer wg.Done(); n.name = a.name(ctx, r) }()
	go func() { defer wg.Done(); n.ifaces = a.interfaces(ctx, r) }()
	go func() { defer wg.Done(); n.kids, _ = a.children(ctx, r) }()
	wg.Wait()
	n.ok = stErr == nil
	if n.ok && has(n.state, stateShowing) && hasIface(n.ifaces, atspiText) {
		n.text = a.text(ctx, r)
	}
	return n
}

// windowText walks frame's subtree in reading order and returns its visible text (and the first web
// document's address on the way); and the part of the text that is inside area.
func (a *atspi) windowText(ctx context.Context, frame ref, area *Rect) (text, in, url string) {
	t, part := &textCollector{}, &textCollector{}
	visited := 0
	var walk func(n node, depth int)
	walk = func(n node, depth int) {
		if (t.full && (area == nil || part.full)) || ctx.Err() != nil || depth > 60 || visited > 5000 {
			return
		}
		if depth > 0 && (!n.ok || !has(n.state, stateShowing)) {
			return
		}
		if url == "" && (n.role == "document web" || n.role == "document frame") {
			url = a.docURL(ctx, n.r)
		}
		descend := true
		txt := n.text
		// A long text, mostly out of the area, is left to the picture.
		within := false
		if area != nil && (txt != "" || n.name != "") && utf8.RuneCountInString(txt) <= maxValue {
			e, err := a.extents(ctx, n.r)
			within = err == nil && inside(e.rect(), *area)
		}
		add := func(line string) {
			t.add(line)
			if within {
				part.add(line)
			}
		}
		switch {
		case txt != "" && !strings.ContainsRune(txt, objChar):
			// Plain text: the children (if any) are covered by it.
			for _, l := range strings.Split(txt, "\n") {
				add(l)
			}
			descend = false
		case txt != "" && strings.Trim(txt, string(objChar)+" \n\t") != "":
			// Hypertext: inline text with embedded children (links, spans) in place of U+FFFC.
			if inl, ok := a.inline(ctx, n, 0); ok {
				for _, l := range strings.Split(inl, "\n") {
					add(l)
				}
				descend = false
			} else {
				add(stripObj(txt))
			}
		default:
			if n.name != "" && !containerRoles[n.role] && depth > 0 {
				add(n.name)
			}
		}
		if !descend || len(n.kids) == 0 {
			return
		}
		kids := n.kids
		if len(kids) > 300 {
			kids = kids[:300]
		}
		nodes := a.nodes(ctx, kids)
		visited += len(nodes)
		for _, c := range nodes {
			walk(c, depth+1)
			if ctx.Err() != nil {
				return
			}
		}
	}
	walk(a.node(ctx, frame), 0)
	return t.String(), part.String(), url
}

const objChar = '￼'

// inline replaces each U+FFFC of n's text with the inline text of the matching child, in order.
func (a *atspi) inline(ctx context.Context, n node, depth int) (string, bool) {
	cnt := strings.Count(n.text, string(objChar))
	if cnt == 0 {
		return n.text, true
	}
	if cnt != len(n.kids) || depth > 6 || cnt > 100 || ctx.Err() != nil {
		return "", false
	}
	kids := a.nodes(ctx, n.kids)
	var b strings.Builder
	i := 0
	for _, r := range n.text {
		if r != objChar {
			b.WriteRune(r)
			continue
		}
		c := kids[i]
		i++
		var s string
		switch {
		case c.text != "":
			var ok bool
			if s, ok = a.inline(ctx, c, depth+1); !ok {
				s = stripObj(c.text)
			}
		case c.name != "":
			s = c.name
		}
		if s == "" {
			continue
		}
		if !inlineRoles[c.role] {
			// A control inside text (a tab's close button): keep it apart from the words around it.
			if b.Len() > 0 && !strings.HasSuffix(b.String(), " ") {
				b.WriteByte(' ')
			}
			s += " "
		}
		b.WriteString(s)
	}
	return b.String(), true
}

func (a *atspi) nodes(ctx context.Context, refs []ref) []node {
	out := make([]node, len(refs))
	sem := make(chan struct{}, 16)
	var wg sync.WaitGroup
	for i, r := range refs {
		wg.Add(1)
		sem <- struct{}{}
		go func(i int, r ref) {
			defer wg.Done()
			defer func() { <-sem }()
			out[i] = a.node(ctx, r)
		}(i, r)
	}
	wg.Wait()
	return out
}

// inlineRoles are the children that run inside a line of text.
var inlineRoles = map[string]bool{
	"link": true, "static": true, "text": true, "label": true, "emphasis": true, "strong": true,
	"mark": true, "subscript": true, "superscript": true, "content insertion": true,
	"content deletion": true, "footnote": true, "math": true, "": true,
}

var containerRoles = map[string]bool{
	"frame": true, "window": true, "dialog": true, "alert": false, "panel": true, "filler": true,
	"section": true, "scroll pane": true, "viewport": true, "split pane": true, "layered pane": true,
	"root pane": true, "internal frame": true, "document web": true, "document frame": true,
	"application": true, "grouping": true, "form": true, "landmark": true, "article": true,
	"tool bar": true, "menu bar": true, "page tab list": true, "list": true, "list box": true, "tree": true,
	"table": true, "tree table": true, "redundant object": true, "unknown": true, "invalid": true,
	"embedded": true, "html container": true, "scroll bar": true, "separator": true, "status bar": false,
	"desktop frame": true, "glass pane": true, "option pane": true, "block quote": true, "page": true,
}

func stripObj(s string) string { return strings.ReplaceAll(s, string(objChar), "") }

func isStaticText(role string) bool {
	switch role {
	case "label", "static", "paragraph", "heading", "caption", "link":
		return true
	}
	return false
}

// shortRole maps AT-SPI role names to the protocol's short English roles.
func shortRole(r string) string {
	switch r {
	case "push button", "toggle button", "button":
		return "button"
	case "label", "static", "paragraph", "caption", "description term", "description value":
		return "text"
	case "link":
		return "link"
	case "entry", "text", "password text", "spin button", "editbar":
		return "field"
	case "table cell", "row header", "column header":
		return "cell"
	case "table row":
		return "row"
	case "list item", "tree item":
		return "item"
	case "image", "icon", "canvas", "animation":
		return "image"
	case "menu item", "check menu item", "radio menu item", "tearoff menu item":
		return "menu item"
	case "menu":
		return "menu"
	case "page tab":
		return "tab"
	case "heading":
		return "heading"
	case "document web", "document frame", "document text", "document spreadsheet", "document presentation":
		return "document"
	case "frame", "window", "dialog", "file chooser", "alert":
		return "window"
	case "check box":
		return "checkbox"
	case "radio button":
		return "radio"
	case "combo box":
		return "combobox"
	case "panel", "filler", "section", "grouping", "form", "scroll pane", "viewport", "article", "landmark":
		return "group"
	case "tool bar":
		return "toolbar"
	case "list", "list box":
		return "list"
	case "table", "tree table":
		return "table"
	case "tree":
		return "tree"
	case "slider":
		return "slider"
	case "scroll bar":
		return "scrollbar"
	case "", "unknown", "invalid":
		return "unknown"
	}
	return r
}

// fieldAround: the field r is in, when a person may write there and it isn't too long to be read whole.
func (a *atspi) fieldAround(ctx context.Context, r ref) (ref, bool) {
	for i := 0; i < 7 && !r.null(); i++ {
		role := a.roleName(ctx, r)
		if role == "password text" || role == "frame" || role == "document web" {
			return ref{}, false
		}
		if st, err := a.state(ctx, r); err == nil && has(st, stateEditable) && has(st, stateEnabled) && hasIface(a.interfaces(ctx, r), atspiEditable) {
			// A piece of a field is editable too: the field is the outermost of them.
			for up := a.parent(ctx, r); !up.null(); up = a.parent(ctx, r) {
				st, err := a.state(ctx, up)
				if err != nil || !has(st, stateEditable) || !hasIface(a.interfaces(ctx, up), atspiEditable) || a.roleName(ctx, up) == "document web" {
					break
				}
				r = up
			}
			return r, utf8.RuneCountInString(a.text(ctx, r)) <= maxValue
		}
		r = a.parent(ctx, r)
	}
	return ref{}, false
}

func (a *atspi) setText(ctx context.Context, r ref, text string) bool {
	var ok bool
	if a.call(ctx, r, atspiEditable+".SetTextContents", text).Store(&ok) != nil || !ok {
		return false
	}
	// Some programs say yes and change nothing: it counts once the field holds it.
	for i := 0; i < 20 && ctx.Err() == nil; i++ {
		if sameText(stripObj(a.text(ctx, r)), text) {
			return true
		}
		time.Sleep(25 * time.Millisecond)
	}
	return false
}
