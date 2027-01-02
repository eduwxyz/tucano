package main

import (
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"golang.org/x/sys/windows"
)

// Windows: what is under the pointer, through UI Automation (uia_windows.go). Coordinates are physical
// pixels: the process is per-monitor DPI aware, and UIA and the window functions all speak pixels then.

type winPlatform struct {
	u      uia
	appPid atomic.Int64

	// The field last read for a question, with what it held: Write puts a text there, and only there.
	mu      sync.Mutex
	picked  *com
	was     string
	written *string // what Write put there
}

func newPlatform() Platform {
	setDPIAware()
	return &winPlatform{}
}

func (w *winPlatform) Start(cfg StartConfig, emit Emit) (StartResult, error) {
	w.appPid.Store(int64(cfg.AppPid))
	return StartResult{Platform: "windows", Units: "pixels", CanPick: true}, nil
}

func (w *winPlatform) Stop()  {}
func (w *winPlatform) Close() {}

func (w *winPlatform) Permissions() map[string]bool { return map[string]bool{"accessibility": true} }

func (w *winPlatform) Screenshot() (string, error) {
	return "", errCode("unsupported", "screenshots are taken by the app on Windows")
}

// skip: the app's own windows (the highlight, the bar) and this program's.
func (w *winPlatform) skip(pid int) bool {
	if pid == 0 {
		return false
	}
	ap := int(w.appPid.Load())
	return (ap != 0 && pid == ap) || pid == os.Getpid()
}

func (w *winPlatform) At(p Point) (hit *Hit, err error) {
	withCOM(func() {
		a, e := w.u.get()
		if e != nil {
			err = errCode("unsupported", e.Error())
			return
		}
		hwnd, el := w.resolve(a, p, time.Now().Add(40*time.Millisecond))
		defer el.release()
		hit = &Hit{}
		if hwnd == 0 {
			return
		}
		hit.Window = winInfo(hwnd, elemPid(el))
		field := fieldAround(a, el)
		defer field.release()
		hit.Element = elemInfo(el, field, hwnd, hit.Window)
	})
	return hit, err
}

func (w *winPlatform) Read(p *Point, area *Rect, quick bool) (rd *Reading, err error) {
	deadline := time.Now().Add(800 * time.Millisecond)
	withCOM(func() {
		a, e := w.u.get()
		if e != nil {
			err = errCode("unsupported", e.Error())
			return
		}
		var hwnd windows.HWND
		var el *com
		if p != nil {
			hwnd, el = w.resolve(a, *p, time.Now().Add(150*time.Millisecond))
		} else {
			hwnd, el = w.focused(a)
		}
		defer el.release()
		rd = &Reading{}
		if hwnd == 0 {
			return
		}
		rd.Window = winInfo(hwnd, elemPid(el))
		field := fieldAround(a, el)
		if area == nil {
			rd.Element = elemInfo(el, field, hwnd, rd.Window)
		}
		if quick {
			field.release()
			return
		}
		if area != nil || rd.Element == nil {
			field.release()
			field = nil
		}
		w.pick(field)
		if e := rd.Element; e != nil && e.Name == "" && e.Value == "" && !e.Editable {
			// Between two lines of a paragraph a browser gives the block around it, with no words of its own.
			words, _ := readText(a, el, time.Now().Add(60*time.Millisecond), "", nil)
			if words = oneLine(words); utf8.RuneCountInString(words) <= 300 {
				e.Name = words
				if e.Role == "group" && words != "" {
					e.Role = "text"
				}
			}
		}

		root := elementFromHandle(a, hwnd)
		if root == nil {
			return
		}
		defer root.release()
		textRoot := root
		if isBrowser(processInfo(windowPid(hwnd)).exe) {
			rd.URL = browserURL(a, root)
			if cond := controlTypeCondition(a, ctDocument); cond != nil {
				doc := elFindFirst(root, cond)
				cond.release()
				if doc != nil {
					defer doc.release()
					textRoot = doc
					if rd.URL == "" {
						rd.URL = normalizeURL(elValue(doc))
					}
				}
			}
		}
		rd.Text, rd.Inside = readText(a, textRoot, deadline, rd.URL, area)
	})
	return rd, err
}

// resolve finds the top-level window and the element under p, looking past the app's own windows.
// The element (nil when none) is the caller's to release.
func (w *winPlatform) resolve(a *com, p Point, deadline time.Time) (windows.HWND, *com) {
	el := elementFromPoint(a, p)
	if el != nil && !w.skip(elPid(el)) {
		if h := windowOf(a, el, p, w.skip); h != 0 {
			return h, el
		}
	}
	el.release()
	// The pointer is over the app's own window (or UIA found nothing): the window under it, then
	// its deepest element at the point.
	h := topWindowAt(p, w.skip)
	if h == 0 {
		return 0, nil
	}
	root := elementFromHandle(a, h)
	if root == nil {
		return h, nil
	}
	return h, hitTest(a, root, p, deadline)
}

// focused: the window in front and its focused element (or, when the app itself is in front, the
// window behind it, without an element).
func (w *winPlatform) focused(a *com) (windows.HWND, *com) {
	fg := rootWindow(windows.GetForegroundWindow())
	if fg == 0 || w.skip(windowPid(fg)) {
		return topWindowNotOf(w.skip), nil
	}
	el := focusedElement(a)
	if el == nil {
		return fg, nil
	}
	pid := elPid(el)
	if w.skip(pid) || (pid != windowPid(fg) && !isFrameHost(windowPid(fg))) {
		el.release()
		return fg, nil
	}
	return fg, el
}

// windowOf: the top-level window an element is in.
func windowOf(a *com, el *com, p Point, skip func(int) bool) windows.HWND {
	pid := elPid(el)
	if h := rootWindow(elHandle(el)); h != 0 {
		return h
	}
	// Most elements (web content, XAML, WPF) have no window of their own: the one under the
	// point is theirs when the process matches (UWP apps live inside ApplicationFrameHost's frame).
	under := rootWindow(windowFromPoint(p))
	if under != 0 {
		up := windowPid(under)
		if up == pid || isFrameHost(up) {
			return under
		}
	}
	if wk := controlViewWalker(a); wk != nil {
		defer wk.release()
		cur := walkParent(wk, el)
		for i := 0; cur != nil && i < 30; i++ {
			if h := rootWindow(elHandle(cur)); h != 0 {
				cur.release()
				return h
			}
			next := walkParent(wk, cur)
			cur.release()
			cur = next
		}
		cur.release()
	}
	if under != 0 && !skip(windowPid(under)) {
		return under
	}
	return 0
}

// hitTest walks down from root (which it takes over) to the deepest element whose rectangle holds p.
// The children of each come in one call, with their places: one call each took too long in a page.
func hitTest(a *com, root *com, p Point, deadline time.Time) *com {
	all := trueCondition(a)
	cr := createCacheRequest(a, uiaBoundingRectanglePropertyId, uiaIsOffscreenPropertyId)
	defer all.release()
	defer cr.release()
	cur := root
	for depth := 0; depth < 60 && time.Now().Before(deadline); depth++ {
		var found *com
		kids := elChildren(cur, all, cr)
		// The last one is drawn over the others; a box with no size may still hold something.
		for i := len(kids) - 1; i >= 0; i-- {
			if found == nil && elCachedRect(kids[i]).contains(p) && !elCachedBool(kids[i], elGetCachedIsOffscreen) {
				found = kids[i]
			} else {
				kids[i].release()
			}
		}
		if found == nil {
			return cur
		}
		cur.release()
		cur = found
	}
	return cur
}

// fieldAround: the field el is in, when a person may write there and it isn't too long to be read whole
// (a new text would lose the rest). The caller's to release.
func fieldAround(a *com, el *com) *com {
	if el == nil {
		return nil
	}
	wk := controlViewWalker(a)
	if wk == nil {
		return nil
	}
	defer wk.release()
	cur := el
	for i := 0; cur != nil && i < 7; i++ {
		ct := elControlType(cur)
		if ct == ctEdit || ct == ctComboBox || ct == ctDocument {
			v := valuePattern(cur)
			ok := v != nil && utf8.RuneCountInString(elValue(cur)) <= maxValue
			v.release()
			if ok && cur == el {
				cur.addRef()
			} else if !ok && cur != el {
				cur.release()
			}
			if ok {
				return cur
			}
			return nil
		}
		next := walkParent(wk, cur)
		if cur != el {
			cur.release()
		}
		cur = next
	}
	if cur != el {
		cur.release()
	}
	return nil
}

// pick keeps the field a text may be written in (nil: none), which it takes over.
func (w *winPlatform) pick(field *com) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.picked.release()
	w.picked, w.was, w.written = field, "", nil
	if field != nil {
		w.was = elValue(field)
	}
}

func (w *winPlatform) Write(text *string) (done bool, err error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	withCOM(func() {
		if w.picked == nil || (text == nil && w.written == nil) {
			return
		}
		// What the person typed there meanwhile is never lost.
		held := w.was
		if w.written != nil {
			held = *w.written
		}
		if !sameText(elValue(w.picked), held) {
			return
		}
		next := w.was
		if text != nil {
			next = *text
		}
		v := valuePattern(w.picked)
		if v == nil {
			return
		}
		defer v.release()
		if setValue(v, next) != nil {
			return
		}
		// Some programs say yes and change nothing: it counts once the field holds it.
		for i := 0; i < 20; i++ {
			if sameText(elValue(w.picked), next) {
				done = true
				w.written = text
				return
			}
			time.Sleep(25 * time.Millisecond)
		}
	})
	return done, nil
}

func elemPid(el *com) int {
	if el == nil {
		return 0
	}
	return elPid(el)
}

func isFrameHost(pid int) bool { return processInfo(pid).exe == "applicationframehost" }

func winInfo(h windows.HWND, elPid int) *Win {
	pid := windowPid(h)
	win := &Win{
		Rect:  windowRect(h).toRect(),
		Title: windowTitle(h),
		Pid:   pid,
		ID:    strconv.FormatUint(uint64(h), 10),
	}
	info := processInfo(pid)
	appPid := pid
	if info.exe == "applicationframehost" && elPid != 0 {
		// A UWP app: the frame is ApplicationFrameHost's, the app is the element's process.
		info = processInfo(elPid)
		appPid = elPid
	}
	if info.exe != "" && info.exe != "applicationframehost" {
		win.AppPath = processPath(appPid)
	}
	switch {
	case info.exe == "" || info.exe == "applicationframehost":
		win.App = win.Title
	default:
		win.App = info.name
	}
	if win.App == "" {
		win.App = "Windows"
	}
	return win
}

// elemInfo describes el (or the field it is in) unless it is the window itself.
func elemInfo(el, field *com, hwnd windows.HWND, win *Win) *Elem {
	if field != nil {
		el = field
	}
	if el == nil {
		return nil
	}
	if h := elHandle(el); h != 0 && rootWindow(h) == h && h == hwnd {
		return nil
	}
	r := elRect(el)
	if r.empty() || sameRect(r.toRect(), win.Rect) {
		return nil
	}
	e := &Elem{Rect: r.toRect(), Role: roleFor(elControlType(el)), Editable: field != nil, Name: capRunes(oneLine(elName(el)), maxValue)}
	if !elIsPassword(el) {
		e.Value = capRunes(elValue(el), maxValue)
	}
	if e.Editable {
		e.Role = "field"
	} else if e.Value == e.Name {
		e.Value = ""
	}
	return e
}

// sameRect: within a few pixels on every side (UIA's window rectangle may include the resize
// borders DWM's frame leaves out).
func sameRect(a, b Rect) bool {
	near := func(x, y int) bool { return x-y <= 12 && y-x <= 12 }
	return near(a.X, b.X) && near(a.Y, b.Y) && near(a.X+a.W, b.X+b.W) && near(a.Y+a.H, b.Y+b.H)
}

// ---- browsers ----

var browserExes = map[string]bool{
	"chrome": true, "msedge": true, "brave": true, "firefox": true, "opera": true, "vivaldi": true,
	"chromium": true, "arc": true, "librewolf": true, "waterfox": true, "zen": true, "floorp": true,
	"thorium": true, "yandex": true,
}

func isBrowser(exe string) bool { return browserExes[exe] }

// browserURL: the address bar's value. In Chrome, Edge, Brave and Firefox it is the window's first
// edit field, before the page's own.
func browserURL(a *com, root *com) string {
	cond := controlTypeCondition(a, ctEdit)
	if cond == nil {
		return ""
	}
	defer cond.release()
	edit := elFindFirst(root, cond)
	if edit == nil {
		return ""
	}
	defer edit.release()
	return normalizeURL(elValue(edit))
}

// normalizeURL turns what an address bar shows into a URL: browsers hide "https://". Anything that
// doesn't look like an address (a search being typed) is "".
func normalizeURL(s string) string {
	s = strings.TrimSpace(s)
	if s == "" || strings.ContainsAny(s, " \t\r\n") {
		return ""
	}
	low := strings.ToLower(s)
	if strings.Contains(low, "://") {
		return s
	}
	for _, scheme := range []string{"about:", "chrome:", "edge:", "brave:", "file:", "data:", "mailto:", "view-source:"} {
		if strings.HasPrefix(low, scheme) {
			return s
		}
	}
	host := low
	if i := strings.IndexAny(host, "/?#"); i >= 0 {
		host = host[:i]
	}
	if host == "" {
		return ""
	}
	if hp := strings.Split(host, ":")[0]; hp == "localhost" || hp == "127.0.0.1" || hp == "[::1]" {
		return "http://" + s
	}
	if !strings.Contains(host, ".") || strings.HasPrefix(host, ".") || strings.HasSuffix(host, ".") {
		return ""
	}
	return "https://" + s
}

// ---- text ----

// readText collects the visible text under root in reading order, one line per element, until
// maxText characters or the deadline; and the part of it that is inside area.
func readText(a *com, root *com, deadline time.Time, skipLine string, area *Rect) (string, string) {
	cr := createCacheRequest(a, uiaNamePropertyId, uiaControlTypePropertyId, uiaIsOffscreenPropertyId,
		uiaIsPasswordPropertyId, uiaValueValuePropertyId, uiaBoundingRectanglePropertyId)
	if cr == nil {
		return "", ""
	}
	defer cr.release()
	wk := controlViewWalker(a)
	if wk == nil {
		return "", ""
	}
	defer wk.release()

	var text, in textCollector
	add := func(child *com, s string) {
		s = strings.TrimSpace(strings.ReplaceAll(s, "\r\n", "\n"))
		if s == skipLine {
			return
		}
		// A long text, mostly out of the area, is left to the picture.
		if area != nil && utf8.RuneCountInString(s) <= maxValue && inside(elCachedRect(child).toRect(), *area) {
			in.add(s)
		}
		text.add(s)
	}

	var walk func(el *com, depth int) bool
	walk = func(el *com, depth int) bool {
		child := walkFirstChildCached(wk, el, cr)
		for child != nil {
			if (text.full && (area == nil || in.full)) || time.Now().After(deadline) {
				child.release()
				return false
			}
			ok := true
			if !elCachedBool(child, elGetCachedIsOffscreen) {
				ct := elCachedControlType(child)
				if textRoles[ct] {
					add(child, elCachedName(child))
				}
				if valueRoles[ct] && !elCachedBool(child, elGetCachedIsPassword) {
					v := elCachedValue(child)
					if ct != ctDocument || normalizeURL(v) == "" {
						add(child, v)
					}
				}
				if depth < 64 {
					ok = walk(child, depth+1)
				}
			}
			if !ok {
				child.release()
				return false
			}
			next := walkNextSiblingCached(wk, child, cr)
			child.release()
			child = next
		}
		return true
	}
	walk(root, 0)
	return text.String(), in.String()
}

// ---- roles ----

// UIA control type ids (UIA_*ControlTypeId).
const (
	ctButton       = 50000
	ctCalendar     = 50001
	ctCheckBox     = 50002
	ctComboBox     = 50003
	ctEdit         = 50004
	ctHyperlink    = 50005
	ctImage        = 50006
	ctListItem     = 50007
	ctList         = 50008
	ctMenu         = 50009
	ctMenuBar      = 50010
	ctMenuItem     = 50011
	ctProgressBar  = 50012
	ctRadioButton  = 50013
	ctScrollBar    = 50014
	ctSlider       = 50015
	ctSpinner      = 50016
	ctStatusBar    = 50017
	ctTab          = 50018
	ctTabItem      = 50019
	ctText         = 50020
	ctToolBar      = 50021
	ctToolTip      = 50022
	ctTree         = 50023
	ctTreeItem     = 50024
	ctCustom       = 50025
	ctGroup        = 50026
	ctThumb        = 50027
	ctDataGrid     = 50028
	ctDataItem     = 50029
	ctDocument     = 50030
	ctSplitButton  = 50031
	ctWindow       = 50032
	ctPane         = 50033
	ctHeader       = 50034
	ctHeaderItem   = 50035
	ctTable        = 50036
	ctTitleBar     = 50037
	ctSeparator    = 50038
	ctSemanticZoom = 50039
	ctAppBar       = 50040
)

var roles = map[int]string{
	ctButton:       "button",
	ctCalendar:     "calendar",
	ctCheckBox:     "checkbox",
	ctComboBox:     "combobox",
	ctEdit:         "field",
	ctHyperlink:    "link",
	ctImage:        "image",
	ctListItem:     "item",
	ctList:         "list",
	ctMenu:         "menu",
	ctMenuBar:      "menubar",
	ctMenuItem:     "menuitem",
	ctProgressBar:  "progress",
	ctRadioButton:  "radio",
	ctScrollBar:    "scrollbar",
	ctSlider:       "slider",
	ctSpinner:      "spinner",
	ctStatusBar:    "status",
	ctTab:          "tabs",
	ctTabItem:      "tab",
	ctText:         "text",
	ctToolBar:      "toolbar",
	ctToolTip:      "tooltip",
	ctTree:         "tree",
	ctTreeItem:     "treeitem",
	ctCustom:       "group",
	ctGroup:        "group",
	ctThumb:        "scrollbar",
	ctDataGrid:     "table",
	ctDataItem:     "cell",
	ctDocument:     "document",
	ctSplitButton:  "button",
	ctWindow:       "window",
	ctPane:         "group",
	ctHeader:       "header",
	ctHeaderItem:   "header",
	ctTable:        "table",
	ctTitleBar:     "titlebar",
	ctSeparator:    "separator",
	ctSemanticZoom: "list",
	ctAppBar:       "toolbar",
}

func roleFor(ct int) string {
	if r, ok := roles[ct]; ok {
		return r
	}
	return "group"
}

// Elements whose name is text someone sees, and whose value is.
var textRoles = map[int]bool{
	ctText: true, ctHyperlink: true, ctButton: true, ctSplitButton: true, ctListItem: true,
	ctTreeItem: true, ctTabItem: true, ctMenuItem: true, ctDataItem: true, ctHeaderItem: true,
	ctCheckBox: true, ctRadioButton: true, ctImage: true, ctEdit: true, ctComboBox: true,
}

var valueRoles = map[int]bool{ctEdit: true, ctComboBox: true, ctDocument: true, ctDataItem: true}
