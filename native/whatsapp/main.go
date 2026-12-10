// tucano-whatsapp links one WhatsApp number to Tucano as a linked device (by QR code or pairing
// code) and speaks newline-delimited JSON over stdin/stdout: requests in, one response each, and
// events out. See PROTOCOL.md. stdout carries the protocol and nothing else; logs go to stderr.
//
//	tucano-whatsapp -db /path/to/number.db [-log-level warn] [-device-name Tucano]
//
// It exits cleanly when stdin ends, on SIGINT/SIGTERM, or on a `shutdown` request.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"strings"
	"sync"
	"syscall"
	"time"

	"go.mau.fi/whatsmeow/store"
	"go.mau.fi/whatsmeow/store/sqlstore"
	_ "modernc.org/sqlite" // pure Go: the program builds with CGO_ENABLED=0 for every platform
)

const version = "0.1.0"

func whatsmeowVersion() string {
	if bi, ok := debug.ReadBuildInfo(); ok {
		for _, d := range bi.Deps {
			if d.Path == "go.mau.fi/whatsmeow" {
				return d.Version
			}
		}
	}
	return "unknown"
}

func main() {
	dbPath := flag.String("db", "", "the session database of this number (created 0600 if missing)")
	level := flag.String("log-level", "warn", "debug, info, warn, error or none (logs go to stderr)")
	deviceName := flag.String("device-name", "Tucano", "the name the phone shows under linked devices")
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Printf("tucano-whatsapp %s (whatsmeow %s)\n", version, whatsmeowVersion())
		return
	}
	// The protocol keeps the real stdout; anything else that prints lands on stderr.
	protocol := os.Stdout
	os.Stdout = os.Stderr
	os.Exit(run(protocol, *dbPath, *level, *deviceName))
}

// openDB opens (or creates, 0600) the session database in its folder (0700).
func openDB(ctx context.Context, path string, log interface {
	Warnf(string, ...any)
}) (*sqlstore.Container, error) {
	if path == "" || strings.ContainsAny(path, "?#") {
		return nil, errors.New("-db must be a file path (without ? or #)")
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o700); err != nil {
		return nil, fmt.Errorf("could not make the database folder: %w", err)
	}
	f, err := os.OpenFile(abs, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("could not open the database: %w", err)
	}
	_ = f.Close()
	if err := os.Chmod(abs, 0o600); err != nil {
		log.Warnf("could not restrict the database's permissions: %v", err)
	}
	dsn := abs + "?_pragma=foreign_keys(1)&_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)"
	return sqlstore.New(ctx, "sqlite", dsn, nil)
}

func run(protocol *os.File, dbPath, level, deviceName string) int {
	restrictFiles()
	logger, err := newLogger(os.Stderr, level)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 2
	}
	root, cancel := context.WithCancel(context.Background())
	defer cancel()

	store.DeviceProps.Os = &deviceName
	db, err := openDB(root, dbPath, logger)
	if err != nil {
		logger.Errorf("%v", err)
		return 1
	}

	out := NewWriter(protocol)
	session := NewSession(root, out, logger, db)
	srv := NewServer(out, logger)

	var once sync.Once
	stopped := make(chan struct{})
	stop := func() { once.Do(func() { close(stopped) }) }
	register(srv, session, stop)

	if err := out.Send(session.Ready(root)); err != nil {
		logger.Errorf("could not write to stdout: %v", err)
		return 1
	}

	inputDone := make(chan error, 1)
	go func() { inputDone <- srv.Serve(root, os.Stdin) }()

	signals := make(chan os.Signal, 1)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM)

	select {
	case err := <-inputDone:
		if err != nil {
			logger.Warnf("stdin: %v", err)
		}
	case sig := <-signals:
		logger.Infof("got %v, stopping", sig)
	case <-stopped:
	}

	// Requests still running get a few seconds to answer; then the connection and the database close.
	wait, cancelWait := context.WithTimeout(context.Background(), 5*time.Second)
	srv.Wait(wait)
	cancelWait()
	session.Close()
	cancel()
	if err := db.Close(); err != nil {
		logger.Warnf("closing the database: %v", err)
	}
	return 0
}
