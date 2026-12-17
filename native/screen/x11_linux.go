//go:build linux

package main

// X11 queries: the window under a point, the active window, and their names. This connection is
// only for queries; the hotkey has its own (hotkey_x11_linux.go).

import (
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"

	"github.com/jezek/xgb"
	"github.com/jezek/xgb/xproto"
)

type x11 struct {
	mu    sync.Mutex
	c     *xgb.Conn
	root  xproto.Window
	atoms map[string]xproto.Atom
}

func newX11() *x11 { return &x11{} }

// conn returns the query connection, connecting (again) when needed.
func (x *x11) conn() (*xgb.Conn, xproto.Window, error) {
	x.mu.Lock()
	defer x.mu.Unlock()
	if x.c != nil {
		return x.c, x.root, nil
	}
	c, err := xgb.NewConn()
	if err != nil {
		return nil, 0, fmt.Errorf("can't reach the X display: %w", err)
	}
	x.c = c
	x.root = xproto.Setup(c).DefaultScreen(c).Root
	x.atoms = map[string]xproto.Atom{}
	// Errors of unchecked requests land in the event queue; drain it so the reader never blocks.
	go func() {
		for {
			ev, xerr := c.WaitForEvent()
			if ev == nil && xerr == nil {
				return
			}
		}
	}()
	return c, x.root, nil
}

// broken drops the connection after a read error, so the next call reconnects.
func (x *x11) broken(err error) {
	if !errors.Is(err, io.EOF) {
		return
	}
	x.mu.Lock()
	defer x.mu.Unlock()
	if x.c != nil {
		x.c.Close()
		x.c = nil
	}
}

func (x *x11) close() {
	x.mu.Lock()
	defer x.mu.Unlock()
	if x.c != nil {
		x.c.Close()
		x.c = nil
	}
}

func (x *x11) atom(c *xgb.Conn, name string) xproto.Atom {
	x.mu.Lock()
	a, ok := x.atoms[name]
	x.mu.Unlock()
	if ok {
		return a
	}
	r, err := xproto.InternAtom(c, false, uint16(len(name)), name).Reply()
	if err != nil || r == nil {
		return 0
	}
	x.mu.Lock()
	x.atoms[name] = r.Atom
	x.mu.Unlock()
	return r.Atom
}

type winProps struct {
	title string
	class string
	pid   int
}

func (x *x11) props(c *xgb.Conn, w xproto.Window) winProps {
	netName := xproto.GetProperty(c, false, w, x.atom(c, "_NET_WM_NAME"), x.atom(c, "UTF8_STRING"), 0, 1024)
	wmName := xproto.GetProperty(c, false, w, xproto.AtomWmName, xproto.AtomAny, 0, 1024)
	pidC := xproto.GetProperty(c, false, w, x.atom(c, "_NET_WM_PID"), xproto.AtomCardinal, 0, 1)
	class := xproto.GetProperty(c, false, w, xproto.AtomWmClass, xproto.AtomAny, 0, 256)
	var p winProps
	if r, err := netName.Reply(); err == nil && r != nil && r.ValueLen > 0 {
		p.title = string(r.Value)
	}
	if r, err := wmName.Reply(); err == nil && r != nil && r.ValueLen > 0 && p.title == "" {
		p.title = string(r.Value)
	}
	if r, err := pidC.Reply(); err == nil && r != nil && r.Format == 32 && len(r.Value) >= 4 {
		p.pid = int(xgb.Get32(r.Value))
	}
	if r, err := class.Reply(); err == nil && r != nil && r.ValueLen > 0 {
		parts := strings.Split(strings.TrimRight(string(r.Value), "\x00"), "\x00")
		p.class = parts[len(parts)-1]
		if p.class == "" {
			p.class = parts[0]
		}
	}
	p.title = strings.TrimSpace(strings.TrimRight(p.title, "\x00"))
	return p
}

func (x *x11) hasWMState(c *xgb.Conn, w xproto.Window) bool {
	r, err := xproto.GetProperty(c, false, w, x.atom(c, "WM_STATE"), xproto.AtomAny, 0, 0).Reply()
	return err == nil && r != nil && r.Type != 0
}

// client finds the managed window (the one with WM_STATE) at or under w; w itself when there's none.
func (x *x11) client(c *xgb.Conn, w xproto.Window, depth int) (xproto.Window, bool) {
	if x.hasWMState(c, w) {
		return w, true
	}
	if depth >= 4 {
		return w, false
	}
	t, err := xproto.QueryTree(c, w).Reply()
	if err != nil || t == nil {
		return w, false
	}
	for i := len(t.Children) - 1; i >= 0; i-- {
		if cw, ok := x.client(c, t.Children[i], depth+1); ok {
			return cw, true
		}
	}
	return w, false
}

// win builds the protocol's Win for a client window.
func (x *x11) win(c *xgb.Conn, root, w xproto.Window, p winProps) *Win {
	out := &Win{App: prettyApp(p.class), Title: p.title, Pid: p.pid, ID: strconv.FormatUint(uint64(w), 10)}
	geo := xproto.GetGeometry(c, xproto.Drawable(w))
	tr := xproto.TranslateCoordinates(c, w, root, 0, 0)
	if g, err := geo.Reply(); err == nil && g != nil {
		out.W, out.H = int(g.Width), int(g.Height)
	}
	if t, err := tr.Reply(); err == nil && t != nil {
		out.X, out.Y = int(t.DstX), int(t.DstY)
	}
	if out.App == "" {
		out.App = out.Title
	}
	return out
}

// windowAt returns the topmost window at (px, py) in root coordinates that is not skipPid's.
func (x *x11) windowAt(px, py, skipPid int) (*Win, error) {
	c, root, err := x.conn()
	if err != nil {
		return nil, err
	}
	tree, err := xproto.QueryTree(c, root).Reply()
	if err != nil {
		x.broken(err)
		return nil, fmt.Errorf("QueryTree: %w", err)
	}
	kids := tree.Children // bottom to top
	attrs := make([]xproto.GetWindowAttributesCookie, len(kids))
	geos := make([]xproto.GetGeometryCookie, len(kids))
	for i, k := range kids {
		attrs[i] = xproto.GetWindowAttributes(c, k)
		geos[i] = xproto.GetGeometry(c, xproto.Drawable(k))
	}
	var cands []xproto.Window
	for i := range kids {
		a, aerr := attrs[i].Reply()
		g, gerr := geos[i].Reply()
		if aerr != nil || gerr != nil || a == nil || g == nil {
			continue
		}
		if a.MapState != xproto.MapStateViewable || a.Class == xproto.WindowClassInputOnly {
			continue
		}
		bw := int(g.BorderWidth) * 2
		gx, gy := int(g.X), int(g.Y)
		if px < gx || py < gy || px >= gx+int(g.Width)+bw || py >= gy+int(g.Height)+bw {
			continue
		}
		cands = append(cands, kids[i])
	}
	for i := len(cands) - 1; i >= 0; i-- {
		cl, _ := x.client(c, cands[i], 0)
		p := x.props(c, cl)
		if skipPid > 0 && p.pid == skipPid {
			continue
		}
		if p.pid == 0 && p.class == "" && p.title == "" {
			// A bare frame or an input shield: look below unless nothing else holds the point.
			if i > 0 {
				continue
			}
		}
		return x.win(c, root, cl, p), nil
	}
	return nil, nil
}

// activeWindow returns _NET_ACTIVE_WINDOW, or (when that is skipPid's or missing) the topmost
// client in _NET_CLIENT_LIST_STACKING that is not.
func (x *x11) activeWindow(skipPid int) (*Win, error) {
	c, root, err := x.conn()
	if err != nil {
		return nil, err
	}
	r, err := xproto.GetProperty(c, false, root, x.atom(c, "_NET_ACTIVE_WINDOW"), xproto.AtomWindow, 0, 1).Reply()
	if err != nil {
		x.broken(err)
		return nil, err
	}
	if r != nil && r.Format == 32 && len(r.Value) >= 4 {
		if w := xproto.Window(xgb.Get32(r.Value)); w != 0 {
			cl, _ := x.client(c, w, 0)
			p := x.props(c, cl)
			if skipPid <= 0 || p.pid != skipPid {
				return x.win(c, root, cl, p), nil
			}
		}
	}
	s, err := xproto.GetProperty(c, false, root, x.atom(c, "_NET_CLIENT_LIST_STACKING"), xproto.AtomWindow, 0, 4096).Reply()
	if err != nil || s == nil || s.Format != 32 {
		return nil, nil
	}
	for i := len(s.Value)/4 - 1; i >= 0; i-- {
		w := xproto.Window(xgb.Get32(s.Value[i*4:]))
		a, err := xproto.GetWindowAttributes(c, w).Reply()
		if err != nil || a == nil || a.MapState != xproto.MapStateViewable {
			continue
		}
		p := x.props(c, w)
		if skipPid > 0 && p.pid == skipPid {
			continue
		}
		return x.win(c, root, w, p), nil
	}
	return nil, nil
}

var knownApps = map[string]string{
	"google-chrome":               "Google Chrome",
	"google-chrome-beta":          "Google Chrome Beta",
	"google-chrome-unstable":      "Google Chrome Dev",
	"chromium":                    "Chromium",
	"chromium-browser":            "Chromium",
	"firefox":                     "Firefox",
	"firefox-esr":                 "Firefox",
	"navigator":                   "Firefox",
	"brave-browser":               "Brave",
	"microsoft-edge":              "Microsoft Edge",
	"code":                        "VS Code",
	"code-oss":                    "VS Code",
	"vscodium":                    "VSCodium",
	"cursor":                      "Cursor",
	"slack":                       "Slack",
	"discord":                     "Discord",
	"spotify":                     "Spotify",
	"thunderbird":                 "Thunderbird",
	"obsidian":                    "Obsidian",
	"signal":                      "Signal",
	"telegramdesktop":             "Telegram",
	"org.telegram.desktop":        "Telegram",
	"zoom":                        "Zoom",
	"libreoffice-writer":          "LibreOffice Writer",
	"libreoffice-calc":            "LibreOffice Calc",
	"libreoffice-impress":         "LibreOffice Impress",
	"libreoffice-startcenter":     "LibreOffice",
	"soffice":                     "LibreOffice",
	"org.gnome.nautilus":          "Files",
	"nautilus":                    "Files",
	"org.gnome.terminal":          "Terminal",
	"gnome-terminal-server":       "Terminal",
	"gnome-terminal":              "Terminal",
	"org.gnome.ptyxis":            "Terminal",
	"org.gnome.console":           "Console",
	"kgx":                         "Console",
	"org.gnome.texteditor":        "Text Editor",
	"gnome-text-editor":           "Text Editor",
	"gedit":                       "Text Editor",
	"org.gnome.gedit":             "Text Editor",
	"org.gnome.settings":          "Settings",
	"gnome-control-center":        "Settings",
	"org.gnome.calculator":        "Calculator",
	"gnome-calculator":            "Calculator",
	"evince":                      "Document Viewer",
	"org.gnome.evince":            "Document Viewer",
	"org.gnome.papers":            "Papers",
	"eog":                         "Image Viewer",
	"org.gnome.eog":               "Image Viewer",
	"org.gnome.loupe":             "Image Viewer",
	"dolphin":                     "Dolphin",
	"org.kde.dolphin":             "Dolphin",
	"konsole":                     "Konsole",
	"org.kde.konsole":             "Konsole",
	"kate":                        "Kate",
	"okular":                      "Okular",
	"xterm":                       "XTerm",
	"alacritty":                   "Alacritty",
	"kitty":                       "kitty",
	"org.wezfurlong.wezterm":      "WezTerm",
	"jetbrains-idea":              "IntelliJ IDEA",
	"jetbrains-idea-ce":           "IntelliJ IDEA",
	"jetbrains-pycharm":           "PyCharm",
	"jetbrains-pycharm-ce":        "PyCharm",
	"jetbrains-goland":            "GoLand",
	"jetbrains-webstorm":          "WebStorm",
	"gimp":                        "GIMP",
	"gimp-2.10":                   "GIMP",
	"inkscape":                    "Inkscape",
	"vlc":                         "VLC",
	"zenity":                      "Zenity",
	"gtk3-demo":                   "GTK Demo",
	"tucano":                      "Tucano",
	"whatsapp-for-linux":          "WhatsApp",
	"teams-for-linux":             "Microsoft Teams",
	"notion-app":                  "Notion",
	"figma-linux":                 "Figma",
	"postman":                     "Postman",
	"dbeaver":                     "DBeaver",
	"sublime_text":                "Sublime Text",
	"org.gnome.calendar":          "Calendar",
	"org.gnome.evolution":         "Evolution",
	"evolution":                   "Evolution",
	"org.mozilla.firefox":         "Firefox",
	"org.mozilla.thunderbird":     "Thunderbird",
	"com.google.chrome":           "Google Chrome",
	"com.slack.slack":             "Slack",
	"com.discordapp.discord":      "Discord",
	"com.spotify.client":          "Spotify",
	"com.visualstudio.code":       "VS Code",
	"md.obsidian.obsidian":        "Obsidian",
	"org.chromium.chromium":       "Chromium",
	"com.brave.browser":           "Brave",
	"com.microsoft.edge":          "Microsoft Edge",
	"org.libreoffice.libreoffice": "LibreOffice",
}

// prettyApp turns a WM_CLASS class (or an AT-SPI application name) into the app's name.
func prettyApp(class string) string {
	class = strings.TrimSpace(class)
	if class == "" {
		return ""
	}
	if n, ok := knownApps[strings.ToLower(class)]; ok {
		return n
	}
	return class
}
