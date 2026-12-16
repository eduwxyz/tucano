package main

// Logs go to stderr only: stdout is the protocol. The core keeps or drops these lines; whatsmeow's
// debug level can carry message contents, so the default is "warn".

import (
	"fmt"
	"io"
	"strings"
	"sync"
	"time"

	waLog "go.mau.fi/whatsmeow/util/log"
)

var logLevels = map[string]int{"debug": 0, "info": 1, "warn": 2, "error": 3, "none": 4}

type stderrLogger struct {
	mu  *sync.Mutex
	w   io.Writer
	mod string
	min int
}

func newLogger(w io.Writer, level string) (waLog.Logger, error) {
	min, ok := logLevels[strings.ToLower(level)]
	if !ok {
		return nil, fmt.Errorf("unknown log level %q (debug, info, warn, error, none)", level)
	}
	return &stderrLogger{mu: &sync.Mutex{}, w: w, mod: "whatsapp", min: min}, nil
}

func (l *stderrLogger) out(level int, name, msg string, args ...any) {
	if level < l.min {
		return
	}
	line := fmt.Sprintf("%s [%s %s] %s\n", time.Now().Format("15:04:05.000"), l.mod, name, fmt.Sprintf(msg, args...))
	l.mu.Lock()
	defer l.mu.Unlock()
	_, _ = io.WriteString(l.w, line)
}

func (l *stderrLogger) Debugf(msg string, args ...any) { l.out(0, "DEBUG", msg, args...) }
func (l *stderrLogger) Infof(msg string, args ...any)  { l.out(1, "INFO", msg, args...) }
func (l *stderrLogger) Warnf(msg string, args ...any)  { l.out(2, "WARN", msg, args...) }
func (l *stderrLogger) Errorf(msg string, args ...any) { l.out(3, "ERROR", msg, args...) }
func (l *stderrLogger) Sub(module string) waLog.Logger {
	return &stderrLogger{mu: l.mu, w: l.w, mod: l.mod + "/" + module, min: l.min}
}
