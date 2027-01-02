# tucano-screen protocol

`tucano-screen` is what lets Tucano come to whatever is on screen: the person presses a shortcut
(Ctrl+Space on a Mac, Ctrl+Shift+Space elsewhere), the bar opens about the window in front, and a click on
anything in any app points the question at that thing. The program reads what is under the pointer through the
system's accessibility API and writes in a field. On a Mac it also watches for the shortcut and takes the clicks
while the app is pointing (they never reach the app under them). The app draws everything (the highlight, the
bar) and takes the picture of the screen; the program never draws and never captures pixels, except on Wayland (`screenshot`).

There are two programs that speak this protocol:

- `native/screen/mac` (Swift): macOS, through the Accessibility API (AX) and a Quartz event tap.
- `native/screen` (Go): Windows (UI Automation) and Linux (X11's window tree or the Wayland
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
  appPath?: string // the app's file (the .app bundle on a Mac, the .exe on Windows), for its icon
  icon?: string    // macOS, in `read` only: the app's icon as a 64 px PNG data URL
}
type Elem = Rect & {
  role: string     // a short role in English: "button", "text", "link", "cell", "row", "image", "group"…
  name?: string    // its label or visible text
  value?: string   // what it holds (a field's text, a cell's value), up to 2,000 characters
  editable?: true  // a field the person can write in, whole in `value`: `write` may put a text there
}
```

## Requests

### `start`

```json
{"id": 1, "cmd": "start", "hotkey": "ctrl+space", "appPid": 4242}
```

Starts watching for the shortcut (or changes it when already started). `hotkey` is one of
`ctrl+space` (the default), `ctrl+alt+space`, `ctrl+shift+space` and `alt+space`: Space pressed with
exactly those modifiers (Caps Lock and Fn don't count). On a Mac, `ctrl` is Control and `alt` is
Option. The press of Space, its key repeats and its release are taken (the app in front never gets
them), and the press sends `trigger`. On Wayland the portal owns the shortcut.

`appPid` is the app's own process id: its windows (the highlight drawn over the screen, the bar) are
never what `at` or `read` find. A `holdMs` field from an older app is ignored.

Result:

```json
{"platform": "mac" | "windows" | "x11" | "wayland", "units": "points" | "pixels", "canPick": true}
```

`canPick`: `at` and `read` know what is at a point (false on Wayland, where no program sees the pointer
outside its own windows).

Only the Mac's program and, on Wayland, the portal watch for the shortcut. On Windows and X11 the app
registers it with the system and takes the clicks in windows of its own, so this program installs no hook and
grabs nothing: `hotkey` is ignored and there is no `trigger`.

Errors: `no_permission` (macOS: Accessibility is not allowed for Tucano), `unsupported`, `failed`
(the portal refused the shortcut, another program holds the key).

### `stop`

Stops watching for the shortcut and stops pointing. Result `{}`.

### `pointing` (macOS)

```json
{"id": 5, "cmd": "pointing", "on": true}
```

While on, the left button anywhere becomes `press` and `release`: its down, its drags and its up are
taken and never reach the app under it. The app tells a click from an area drawn between the two. The app
turns it on while the bar is open and the pointer is outside the bar, and off while the pointer is over the bar (so the bar's own clicks work) or when the bar closes; the
program doesn't look at which window is under the click. When it is turned off in the middle of a
click, the up of a taken down is still taken (and sent). Result `{}`. Turning it on before `start`: `not_started`.
Elsewhere: `unknown_command`.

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
the point whose rectangle is not the whole window. The app's own windows (`appPid`) are skipped; on macOS,
where one of them is an ordinary window in front at that point, the result is `{"own": true}`.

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

Without `x`/`y` it reads the focused window (the one in front) and its focused element: what the
bar is about when it opens.

```json
{"id": 9, "cmd": "read", "x": 512, "y": 300, "w": 420, "h": 180}
```

With `w` and `h` too, it is an area the person drew, `x`/`y` its corner: the window is the one at its
middle, there is no `element`, and `inside` is the part of `text` that is in it (what it barely touches
isn't).

With `"quick": true` it leaves out `url` and `text` and answers in a few milliseconds: the app reads
the window in front that way to open the bar at once, then reads the rest at the window's middle.

### `write`

```json
{"id": 9, "cmd": "write", "text": "Café de sábado, pronto na sua porta."}
{"id": 10, "cmd": "write", "undo": true}
```

Puts a text in the field the last `read` found `editable`, in the place of what it held, or (`undo`) puts
back what was there. Only when the field still holds what was read (or written): a person's own typing is
never lost. Result `{"done": true}` once the field holds the text, `{"done": false}` when it couldn't (the
app then copies the text). Through AXValue, UI Automation's Value pattern, or AT-SPI's EditableText.

### `screenshot`

Wayland only (`unsupported` elsewhere): a picture of the screen through the portal
(org.freedesktop.portal.Screenshot, not interactive). Result `{"path": "/tmp/…png"}`; the app reads
and deletes the file.

### `shutdown`

Result `{}`, then the program exits.

## Events

- `{"event": "ready", "version": "…"}`: once, when the program starts.
- `{"event": "trigger"}`: the shortcut was pressed. The app opens the bar about the window in front
  (or closes it, when it is open).
- `{"event": "press", "x": …, "y": …}` and `{"event": "release", "x": …, "y": …}`: the left button went
  down while pointing was on, and came up (macOS).
- `{"event": "error", "message": "…"}`: the shortcut stopped working (the event tap was turned off
  and could not be turned back on, the portal session closed).
