// tucano-screen watches for the key that brings Tucano to whatever is on screen, takes the clicks
// made while the app is pointing, and reads what is under the pointer through the system's
// accessibility API.
// It speaks newline-delimited JSON over stdin/stdout (PROTOCOL.md); logs go to stderr. This is the
// Windows and Linux program; macOS has its own, in Swift (mac/).
package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"runtime/debug"
	"sync"
)

const version = "0.1.0"

func main() {
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Printf("tucano-screen %s\n", version)
		return
	}
	out := os.Stdout
	os.Stdout = os.Stderr
	log.SetOutput(os.Stderr)
	log.SetFlags(0)
	log.SetPrefix("[tucano-screen] ")
	os.Exit(run(os.Stdin, out, newPlatform()))
}

type request struct {
	ID  json.RawMessage `json:"id"`
	Cmd string          `json:"cmd"`
	// start (an older app's holdMs is ignored)
	Hotkey string `json:"hotkey"`
	AppPid int    `json:"appPid"`
	// write
	Text *string `json:"text"`
	Undo bool    `json:"undo"`
	// at, read
	X     *int `json:"x"`
	Y     *int `json:"y"`
	W     *int `json:"w"`
	H     *int `json:"h"`
	Quick bool `json:"quick"`
}

type writer struct {
	mu  sync.Mutex
	enc *json.Encoder
}

func (w *writer) send(v any) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := w.enc.Encode(v); err != nil {
		log.Printf("write: %v", err)
	}
}

func run(in io.Reader, out io.Writer, p Platform) int {
	w := &writer{enc: json.NewEncoder(out)}
	w.enc.SetEscapeHTML(false)
	emit := func(event string, fields map[string]any) {
		m := map[string]any{"event": event}
		for k, v := range fields {
			m[k] = v
		}
		w.send(m)
	}
	emit("ready", map[string]any{"version": version})

	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	var wg sync.WaitGroup
	done := false
	for !done && sc.Scan() {
		line := sc.Bytes()
		if len(line) == 0 {
			continue
		}
		var req request
		if err := json.Unmarshal(line, &req); err != nil || len(req.ID) == 0 || string(req.ID) == "null" {
			w.send(map[string]any{"id": nil, "ok": false, "error": map[string]string{"code": "bad_request", "message": "not a request"}})
			continue
		}
		if req.Cmd == "shutdown" {
			wg.Wait()
			w.send(map[string]any{"id": req.ID, "ok": true, "result": map[string]any{}})
			done = true
			break
		}
		wg.Add(1)
		go func(req request) {
			defer wg.Done()
			result, err := handle(p, req, emit)
			if err != nil {
				code := "failed"
				var ce *CodedError
				if errors.As(err, &ce) {
					code = ce.Code
				}
				w.send(map[string]any{"id": req.ID, "ok": false, "error": map[string]string{"code": code, "message": err.Error()}})
				return
			}
			if result == nil {
				result = map[string]any{}
			}
			w.send(map[string]any{"id": req.ID, "ok": true, "result": result})
		}(req)
	}
	wg.Wait()
	p.Close()
	return 0
}

func handle(p Platform, req request, emit Emit) (result any, err error) {
	defer func() {
		if r := recover(); r != nil {
			log.Printf("panic in %s: %v\n%s", req.Cmd, r, debug.Stack())
			err = errCode("internal", fmt.Sprint(r))
		}
	}()
	switch req.Cmd {
	case "start":
		hk := req.Hotkey
		if hk == "" {
			hk = "ctrl+space"
		}
		if _, ok := hotkeyMods[hk]; !ok {
			return nil, errCode("bad_request", "unknown hotkey "+hk)
		}
		return p.Start(StartConfig{Hotkey: hk, AppPid: req.AppPid}, emit)
	case "stop":
		p.Stop()
		return nil, nil
	case "permissions", "askAccessibility":
		return p.Permissions(), nil
	case "at":
		if req.X == nil || req.Y == nil {
			return nil, errCode("bad_request", "x and y are needed")
		}
		return p.At(Point{*req.X, *req.Y})
	case "read":
		if (req.X == nil) != (req.Y == nil) {
			return nil, errCode("bad_request", "x and y go together")
		}
		var pt *Point
		if req.X != nil {
			pt = &Point{*req.X, *req.Y}
		}
		if pt != nil && req.W != nil && req.H != nil {
			area := Rect{X: pt.X, Y: pt.Y, W: *req.W, H: *req.H}
			return p.Read(&Point{area.X + area.W/2, area.Y + area.H/2}, &area, false)
		}
		return p.Read(pt, nil, req.Quick)
	case "write":
		if req.Text == nil && !req.Undo {
			return nil, errCode("bad_request", "text or undo is needed")
		}
		if req.Undo {
			req.Text = nil
		}
		done, err := p.Write(req.Text)
		if err != nil {
			return nil, err
		}
		return map[string]bool{"done": done}, nil
	case "screenshot":
		path, err := p.Screenshot()
		if err != nil {
			return nil, err
		}
		return map[string]string{"path": path}, nil
	}
	return nil, errCode("unknown_command", "no command "+req.Cmd)
}
