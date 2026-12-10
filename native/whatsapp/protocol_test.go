package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"

	"go.mau.fi/whatsmeow"
)

func testServer(out io.Writer) *Server {
	log, _ := newLogger(io.Discard, "none")
	srv := NewServer(NewWriter(out), log)
	srv.Handle("echo", func(_ context.Context, raw json.RawMessage) (any, error) {
		p, err := decode[struct {
			Text string `json:"text"`
		}](raw)
		if err != nil {
			return nil, err
		}
		return map[string]string{"text": p.Text}, nil
	})
	srv.Handle("nothing", func(context.Context, json.RawMessage) (any, error) { return nil, nil })
	srv.Handle("boom", func(context.Context, json.RawMessage) (any, error) { panic("kaboom") })
	srv.Handle("refuse", func(context.Context, json.RawMessage) (any, error) {
		return nil, perr(codeNotConnected, "the number is not connected")
	})
	srv.Handle("plain", func(context.Context, json.RawMessage) (any, error) { return nil, errors.New("network down") })
	return srv
}

func dispatch(t *testing.T, line string) map[string]any {
	t.Helper()
	resp := testServer(io.Discard).Dispatch(context.Background(), []byte(line))
	b, err := json.Marshal(resp)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	_ = json.Unmarshal(b, &out)
	return out
}

func TestDispatch(t *testing.T) {
	r := dispatch(t, `{"id":"7","cmd":"echo","text":"hi"}`)
	if r["id"] != "7" || r["ok"] != true || r["result"].(map[string]any)["text"] != "hi" {
		t.Fatalf("echo: %v", r)
	}
	if r := dispatch(t, `{"id":8,"cmd":"nothing"}`); r["id"] != float64(8) || r["ok"] != true || r["result"] == nil {
		t.Fatalf("numeric id and empty result: %v", r)
	}
	errs := map[string]string{
		`not json`:                         codeBadRequest,
		`{"cmd":"echo"}`:                   codeBadRequest,
		`{"id":null,"cmd":"echo"}`:         codeBadRequest,
		`{"id":{"a":1},"cmd":"echo"}`:      codeBadRequest,
		`{"id":"1","cmd":"nope"}`:          codeUnknownCommand,
		`{"id":"1","cmd":"echo","text":5}`: codeBadRequest,
		`{"id":"1","cmd":"boom"}`:          codeInternal,
		`{"id":"1","cmd":"refuse"}`:        codeNotConnected,
		`{"id":"1","cmd":"plain"}`:         codeFailed,
	}
	for line, code := range errs {
		r := dispatch(t, line)
		e, _ := r["error"].(map[string]any)
		if r["ok"] != false || e == nil || e["code"] != code {
			t.Errorf("%s: expected %s, got %v", line, code, r)
		}
		if _, has := r["result"]; has {
			t.Errorf("%s: an error has no result", line)
		}
	}
}

// Serve answers every line exactly once, survives a panic, and returns when the input ends.
func TestServe(t *testing.T) {
	var out bytes.Buffer
	srv := testServer(&out)
	in := strings.Join([]string{`{"id":"a","cmd":"echo","text":"one"}`, ``, `{"id":"b","cmd":"boom"}`, `garbage`, `{"id":"c","cmd":"echo","text":"two"}`}, "\n")
	done := make(chan error, 1)
	go func() { done <- srv.Serve(context.Background(), strings.NewReader(in)) }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Serve did not return at EOF")
	}
	srv.Wait(context.Background())
	seen := map[string]bool{}
	sc := bufio.NewScanner(&out)
	lines := 0
	for sc.Scan() {
		lines++
		var r Response
		if err := json.Unmarshal(sc.Bytes(), &r); err != nil {
			t.Fatalf("not a JSON line: %q", sc.Text())
		}
		seen[string(r.ID)] = r.OK
	}
	if lines != 4 {
		t.Fatalf("expected 4 responses (the empty line is skipped), got %d:\n%s", lines, out.String())
	}
	if !seen[`"a"`] || seen[`"b"`] || !seen[`"c"`] {
		t.Fatalf("responses: %v", seen)
	}
	if _, ok := seen["null"]; !ok {
		t.Fatal("garbage gets an error with id null")
	}
}

func TestWriterKeepsLinesWhole(t *testing.T) {
	var out bytes.Buffer
	w := NewWriter(&out)
	done := make(chan struct{})
	for i := 0; i < 50; i++ {
		go func() {
			_ = w.Send(map[string]string{"event": "x", "text": strings.Repeat("y", 5000) + "<&>"})
			done <- struct{}{}
		}()
	}
	for i := 0; i < 50; i++ {
		<-done
	}
	sc := bufio.NewScanner(&out)
	sc.Buffer(nil, 1<<20)
	n := 0
	for sc.Scan() {
		n++
		var v map[string]string
		if err := json.Unmarshal(sc.Bytes(), &v); err != nil {
			t.Fatalf("broken line: %v", err)
		}
		if !strings.HasSuffix(v["text"], "<&>") {
			t.Fatal("HTML characters must not be escaped")
		}
	}
	if n != 50 {
		t.Fatalf("expected 50 lines, got %d", n)
	}
}

func TestCheckPoll(t *testing.T) {
	name, opts, n, pe := checkPoll(" Lunch? ", []string{"Pizza", " ", "Sushi"}, 9)
	if pe != nil || name != "Lunch?" || len(opts) != 2 || n != 2 {
		t.Fatalf("%q %v %d %v", name, opts, n, pe)
	}
	if _, _, n, _ := checkPoll("Q", []string{"a", "b"}, 0); n != 1 {
		t.Fatal("at least one may be picked")
	}
	for _, bad := range [][]string{{"a"}, {"a", "a"}, make([]string, 0), {"1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"}} {
		if _, _, _, pe := checkPoll("Q", bad, 1); pe == nil {
			t.Errorf("%v should be refused", bad)
		}
	}
	if _, _, _, pe := checkPoll(" ", []string{"a", "b"}, 1); pe == nil {
		t.Error("a poll needs a question")
	}
}

func TestFileMessage(t *testing.T) {
	up := whatsmeow.UploadResponse{URL: "https://mmg/x", DirectPath: "/v/x", MediaKey: []byte{1}, FileEncSHA256: []byte{2}, FileSHA256: []byte{3}, FileLength: 10}
	m := fileMessage(fileParams{Kind: "audio", Mime: "audio/ogg"}, up, nil)
	if !m.GetAudioMessage().GetPTT() || m.GetAudioMessage().GetMimetype() != "audio/ogg; codecs=opus" {
		t.Fatalf("an ogg audio goes as a voice note: %+v", m.GetAudioMessage())
	}
	no := false
	if m := fileMessage(fileParams{Kind: "audio", Mime: "audio/ogg", Voice: &no}, up, nil); m.GetAudioMessage().GetPTT() || m.GetAudioMessage().GetMimetype() != "audio/ogg" {
		t.Fatal("voice false keeps it a plain audio")
	}
	if m := fileMessage(fileParams{Kind: "audio", Mime: "audio/mpeg"}, up, nil); m.GetAudioMessage().GetPTT() {
		t.Fatal("an mp3 is not a voice note")
	}
	d := fileMessage(fileParams{Kind: "document", Mime: "application/pdf", Path: "/tmp/a/../report.pdf", Caption: "here"}, up, nil).GetDocumentMessage()
	if d.GetFileName() != "report.pdf" || d.GetCaption() != "here" || d.GetFileLength() != 10 || d.GetDirectPath() != "/v/x" {
		t.Fatalf("document %+v", d)
	}
	if img := fileMessage(fileParams{Kind: "image", Mime: "image/png", Caption: "  "}, up, nil).GetImageMessage(); img.Caption != nil {
		t.Fatal("a blank caption is no caption")
	}
}
