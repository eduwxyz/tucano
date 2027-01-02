package main

// The protocol's shapes (PROTOCOL.md). Every platform fills these.

type Rect struct {
	X int `json:"x"`
	Y int `json:"y"`
	W int `json:"w"`
	H int `json:"h"`
}

type Win struct {
	Rect
	App   string `json:"app"`
	Title string `json:"title,omitempty"`
	Pid   int    `json:"pid,omitempty"`
	ID    string `json:"id,omitempty"`
	// AppPath is the app's file (an .exe on Windows), for its icon.
	AppPath string `json:"appPath,omitempty"`
}

type Elem struct {
	Rect
	Role  string `json:"role"`
	Name  string `json:"name,omitempty"`
	Value string `json:"value,omitempty"`
	// Editable: a field the person can write in, whole in Value: Write may put a text there.
	Editable bool `json:"editable,omitempty"`
}

type Hit struct {
	Window  *Win  `json:"window,omitempty"`
	Element *Elem `json:"element,omitempty"`
}

type Reading struct {
	Window  *Win   `json:"window,omitempty"`
	Element *Elem  `json:"element,omitempty"`
	URL     string `json:"url,omitempty"`
	Text    string `json:"text,omitempty"`
	// Inside is the part of Text in the area the person drew.
	Inside string `json:"inside,omitempty"`
}

type StartConfig struct {
	Hotkey string `json:"hotkey"`
	AppPid int    `json:"appPid"`
}

type StartResult struct {
	Platform string `json:"platform"`
	Units    string `json:"units"`
	CanPick  bool   `json:"canPick"`
}

// Point is a request's optional x/y.
type Point struct {
	X int
	Y int
}

// inside: most of r is in the area the person drew, or the area is a piece of it.
func inside(r, area Rect) bool {
	w := min(r.X+r.W, area.X+area.W) - max(r.X, area.X)
	h := min(r.Y+r.H, area.Y+area.H) - max(r.Y, area.Y)
	return w > 0 && h > 0 && 10*h >= 4*min(r.H, area.H) && 4*w >= min(r.W, area.W)
}

// Emit sends an event; safe from any goroutine.
type Emit func(event string, fields map[string]any)

// CodedError carries a protocol error code.
type CodedError struct {
	Code    string
	Message string
}

func (e *CodedError) Error() string { return e.Message }

func errCode(code, msg string) error { return &CodedError{Code: code, Message: msg} }

// Platform is what each system implements (platform_windows.go, platform_linux.go).
type Platform interface {
	// Start says which system this is and remembers the app's pid. Only on Wayland does it watch for the
	// hotkey (the portal owns it): elsewhere the app does, and takes the clicks in windows of its own.
	Start(cfg StartConfig, emit Emit) (StartResult, error)
	// Stop stops watching for the hotkey.
	Stop()
	Permissions() map[string]bool
	At(p Point) (*Hit, error)
	// Read reads what was picked; p nil: the focused window and element. quick: only the window and
	// the element, without the url and the text (what the bar shows the moment it opens). area: drawn
	// by the person, with p its middle: there is no element, and Inside is the text in it.
	Read(p *Point, area *Rect, quick bool) (*Reading, error)
	// Write puts a text in the field the last Read found editable, or (nil) what was there before.
	Write(text *string) (bool, error)
	// Screenshot is Wayland only: the path of a PNG of the screen.
	Screenshot() (string, error)
	Close()
}

// Hotkeys the protocol knows, by name: the modifiers held with Space.
var hotkeyMods = map[string][]string{
	"ctrl+space":       {"ctrl"},
	"ctrl+alt+space":   {"ctrl", "alt"},
	"ctrl+shift+space": {"ctrl", "shift"},
	"alt+space":        {"alt"},
}

const maxText = 8000
const maxValue = 2000
