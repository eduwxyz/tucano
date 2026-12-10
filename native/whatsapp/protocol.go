package main

// Newline-delimited JSON over stdin/stdout (PROTOCOL.md). Every request gets exactly one response;
// events go out on their own. stdout carries nothing else: the writer here is its only user.

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"runtime/debug"
	"sync"

	waLog "go.mau.fi/whatsmeow/util/log"
)

// Error codes the core can act on. `message` is for logs, in English.
const (
	codeBadRequest      = "bad_request"      // the request itself is wrong (missing or invalid fields)
	codeUnknownCommand  = "unknown_command"  // no such cmd
	codeNotConnected    = "not_connected"    // needs a live, linked connection
	codeNotLinked       = "not_linked"       // no number is linked in this session database
	codeUnsupportedChat = "unsupported_chat" // a group, broadcast or channel
	codeTooLarge        = "too_large"        // a file over the limit
	codeNotFound        = "not_found"        // a file to send that isn't there
	codeTimeout         = "timeout"          // WhatsApp took too long
	codeUnconfirmed     = "unconfirmed"      // a send left but WhatsApp didn't confirm it in time: it may have arrived
	codeMediaExpired    = "media_expired"    // WhatsApp no longer has that file
	codeFailed          = "failed"           // WhatsApp refused or the network failed
	codeInternal        = "internal"         // a bug in this program (a panic in a handler)
)

type ProtoError struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	MessageID string `json:"messageId,omitempty"` // unconfirmed: the id the message went out with
}

func (e *ProtoError) Error() string { return e.Code + ": " + e.Message }

func perr(code, format string, args ...any) *ProtoError {
	return &ProtoError{Code: code, Message: fmt.Sprintf(format, args...)}
}

type Response struct {
	ID     json.RawMessage `json:"id"`
	OK     bool            `json:"ok"`
	Result any             `json:"result,omitempty"`
	Error  *ProtoError     `json:"error,omitempty"`
}

// ---------- writing ----------

// Writer puts one JSON value per line on the protocol stream, whole lines only, from any goroutine.
type Writer struct {
	mu sync.Mutex
	w  *bufio.Writer
}

func NewWriter(w io.Writer) *Writer { return &Writer{w: bufio.NewWriter(w)} }

func (w *Writer) Send(v any) error {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil { // Encode ends the line
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, err := w.w.Write(buf.Bytes()); err != nil {
		return err
	}
	return w.w.Flush()
}

// ---------- reading and dispatching ----------

type Handler func(ctx context.Context, params json.RawMessage) (any, error)

type Server struct {
	out      *Writer
	log      waLog.Logger
	handlers map[string]Handler
	wg       sync.WaitGroup
}

func NewServer(out *Writer, log waLog.Logger) *Server {
	return &Server{out: out, log: log, handlers: map[string]Handler{}}
}

func (s *Server) Handle(cmd string, h Handler) { s.handlers[cmd] = h }

type envelope struct {
	ID  json.RawMessage `json:"id"`
	Cmd string          `json:"cmd"`
}

// validID: a request id is a string or a number; it comes back unchanged.
func validID(id json.RawMessage) bool {
	t := bytes.TrimSpace(id)
	if len(t) == 0 || bytes.Equal(t, []byte("null")) {
		return false
	}
	var v any
	if json.Unmarshal(t, &v) != nil {
		return false
	}
	switch v.(type) {
	case string, float64:
		return true
	}
	return false
}

// Dispatch runs one request line and returns its response. A panic in the handler becomes an
// `internal` error response: one bad message never takes the process down.
func (s *Server) Dispatch(ctx context.Context, line []byte) (resp Response) {
	var env envelope
	if err := json.Unmarshal(line, &env); err != nil {
		return Response{ID: json.RawMessage("null"), Error: perr(codeBadRequest, "not a JSON object")}
	}
	if !validID(env.ID) {
		return Response{ID: json.RawMessage("null"), Error: perr(codeBadRequest, "id must be a string or a number")}
	}
	resp.ID = bytes.TrimSpace(env.ID)
	h, ok := s.handlers[env.Cmd]
	if !ok {
		resp.Error = perr(codeUnknownCommand, "unknown command %q", env.Cmd)
		return resp
	}
	defer func() {
		if r := recover(); r != nil {
			s.log.Errorf("panic in %s: %v\n%s", env.Cmd, r, debug.Stack())
			resp.OK, resp.Result, resp.Error = false, nil, perr(codeInternal, "%s failed inside the WhatsApp program", env.Cmd)
		}
	}()
	result, err := h(ctx, json.RawMessage(line))
	if err != nil {
		var pe *ProtoError
		if errors.As(err, &pe) {
			resp.Error = pe
		} else {
			resp.Error = perr(codeFailed, "%s", err.Error())
		}
		return resp
	}
	if result == nil {
		result = struct{}{}
	}
	resp.OK, resp.Result = true, result
	return resp
}

// Serve reads requests until the stream ends (the core went away) and runs each in its own
// goroutine, so a slow download never holds a send. It returns when the input is over.
func (s *Server) Serve(ctx context.Context, in io.Reader) error {
	sc := bufio.NewScanner(in)
	sc.Buffer(make([]byte, 64*1024), 8*1024*1024)
	for sc.Scan() {
		line := bytes.TrimSpace(sc.Bytes())
		if len(line) == 0 {
			continue
		}
		cp := append([]byte(nil), line...)
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			if err := s.out.Send(s.Dispatch(ctx, cp)); err != nil {
				s.log.Warnf("could not write a response: %v", err)
			}
		}()
	}
	return sc.Err()
}

// Wait waits for the requests still running, or until ctx ends.
func (s *Server) Wait(ctx context.Context) {
	done := make(chan struct{})
	go func() {
		s.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
	}
}

// decode reads a request's own fields (they sit next to id and cmd).
func decode[T any](raw json.RawMessage) (T, error) {
	var v T
	if err := json.Unmarshal(raw, &v); err != nil {
		return v, perr(codeBadRequest, "invalid fields: %v", err)
	}
	return v, nil
}
