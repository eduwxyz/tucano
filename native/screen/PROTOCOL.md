# tucano-screen protocol

`tucano-screen` is what lets Tucano come to whatever is on screen: the person holds a key, clicks
anything in any app, and asks about it. The program watches for that key, takes the click (it never
reaches the app under it), and reads what is under the pointer through the system's accessibility
API. The app draws everything (the highlight, the bar) and takes the picture of the screen; the
program never draws and never captures pixels, except on Wayland (`screenshot`).

There are two programs that speak this protocol:

- `native/screen/mac` (Swift): macOS, through the Accessibility API (AX) and a Quartz event tap.
- `native/screen` (Go): Windows (low-level hooks and UI Automation) and Linux (X11 or the Wayland
  portals, and AT-SPI over D-Bus).

The TypeScript client is `src/main/screen-helper.ts`.

```
tucano-screen            # speaks the protocol on stdin/stdout
tucano-screen -version   # prints "tucano-screen <version>" and exits
```

## Framing

The same as `native/whatsapp/PROTOCOL.md`:

- Every line is one JSON object (UTF-8, `\n`-terminated), in both directions. stdout carries nothing
  else; logs go to stderr.
- **Request** (app → program): `{"id": <number>, "cmd": "<name>", ...fields}`.
- **Response**: exactly one per request, with the same `id`: `{"id": …, "ok": true, "result": {…}}`
  or `{"id": …, "ok": false, "error": {"code": "…", "message": "…"}}`.
- **Event** (program → app, unsolicited): `{"event": "<name>", ...fields}`.
- Requests may run concurrently and answer out of order.
- The process exits with code 0 when stdin ends or after it answers `shutdown`.

Error codes: `bad_request`, `unknown_command`, `not_started`, `no_permission`, `unsupported`,
`not_found`, `failed`, `internal`.

## Coordinates

Every point and rectangle is in the **system's own screen coordinates**, top-left origin, and the
app converts them:

- macOS: points (Quartz global coordinates, the same as Electron's).
- Windows: physical pixels (the process is per-monitor DPI aware).
- Linux X11: X root window pixels.
- Wayland: there are none; `canPick` is false and `x`/`y` are left out.

`start`'s result says which (`"units": "points" | "pixels"`).

## Types

```ts
type Rect = { x: number; y: number; w: number; h: number }
type Win = Rect & {
  app: string      // the app's name as people know it: "Slack", "Google Chrome", "Excel"
  title?: string   // the window's title
  pid?: number
  id?: string      // the system's window id (CGWindowID, HWND, X window), as a decimal string
}
type Elem = Rect & {
  role: string     // a short role in English: "button", "text", "link", "cell", "row", "image", "group"…
  name?: string    // its label or visible text
  value?: string   // what it holds (a field's text, a cell's value), up to 2,000 characters
}
```

## Requests

### `start`

```json
{"id": 1, "cmd": "start", "hotkey": "right-option", "holdMs": 300, "appPid": 4242}
```

Starts watching for the key (or changes it when already started). `hotkey` is one of:

- `right-option`: macOS. Holding the right Option key alone. Typing anything while it is held (an
  Option+letter character) is not the gesture: nothing happens.
- `ctrl+space`: Windows and Linux. The Space is taken while Ctrl is held: held for `holdMs` it is the
  gesture; let go sooner, the program types Ctrl+Space into the app as if it had never been taken
  (on Wayland the portal owns the shortcut and nothing is given back).
- `ctrl+alt+space`, `ctrl+shift+space`, `alt+space`: the same, with other modifiers.

`appPid` is the app's own process id: its windows (the highlight drawn over the screen) are never
what `at` or `read` find.

Result:

```json
{"platform": "mac" | "windows" | "x11" | "wayland", "units": "points" | "pixels", "canPick": true}
```

`canPick`: a click while the key is held becomes `pick` (false on Wayland, where no program sees
the pointer outside its own windows).

Errors: `no_permission` (macOS: Accessibility is not allowed for Tucano), `unsupported`, `failed`
(the portal refused the shortcut, another program holds the key).

### `stop`

Stops watching for the key. Result `{}`.

### `permissions`

```json
{"accessibility": true}
```

macOS: whether the app is trusted for Accessibility. Windows and Linux: always `true` (on Linux,
`false` when AT-SPI's bus can't be reached).

### `askAccessibility`

macOS: shows the system prompt that sends the person to System Settings › Privacy & Security ›
Accessibility (only the first time; later it just answers). Result `{"accessibility": bool}`.
Elsewhere: `{"accessibility": true}`.

### `at`

```json
{"id": 7, "cmd": "at", "x": 512, "y": 300}
```

What is under that point, fast (this runs while the pointer moves, a few times a second, and should
answer in under 50 ms). Result: `{"window"?: Win, "element"?: Elem}`. `element` is the deepest one at
the point whose rectangle is not the whole window. The app's own windows (`appPid`) are skipped.

### `read`

```json
{"id": 8, "cmd": "read", "x": 512, "y": 300}
```

Everything Tucano sends with the question, for what was picked: `{"window"?: Win, "element"?: Elem,
"url"?: string, "text"?: string}`.

- `url`: the page's address when the window is a browser (from the accessibility tree: the web
  area's URL, or the address bar's value).
- `text`: the window's visible text from the accessibility tree, in reading order, one line per
  element, at most 8,000 characters, and done in under ~800 ms (whatever was read by then).

Without `x`/`y` it reads the focused window and its focused element (Wayland, or a key released
without a click).

### `screenshot`

Wayland only (`unsupported` elsewhere): a picture of the screen through the portal
(org.freedesktop.portal.Screenshot, not interactive). Result `{"path": "/tmp/…png"}`; the app reads
and deletes the file.

### `shutdown`

Result `{}`, then the program exits.

## Events

- `{"event": "ready", "version": "…"}`: once, when the program starts.
- `{"event": "hold", "state": "down"}`: the key has been held long enough. The app shows the
  highlight.
- `{"event": "pick", "x": …, "y": …}`: a left click while the key is held. The click (its down and
  its up) never reaches the app under it.
- `{"event": "hold", "state": "up"}`: the key was let go (after a `pick` or without one).
- `{"event": "cancel"}`: Esc while the key is held.
- `{"event": "error", "message": "…"}`: the key stopped working (the event tap was turned off and
  could not be turned back on, the portal session closed).
