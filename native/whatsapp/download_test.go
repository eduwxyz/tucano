package main

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"go.mau.fi/whatsmeow"
)

// A server that sends more than the message declared: the bytes come through the same calls whatsmeow makes
// (io.Copy into the file, then a truncate to drop the MAC).
func overflowing(n int64) func(f whatsmeow.File) error {
	return func(f whatsmeow.File) error {
		if _, err := io.Copy(f, io.LimitReader(zeros{}, n)); err != nil {
			return err
		}
		return f.Truncate(n - 10)
	}
}

type zeros struct{}

func (zeros) Read(b []byte) (int, error) {
	clear(b)
	return len(b), nil
}

func TestFetchCappedStopsPastTheLimitWhateverWasDeclared(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "media", "file.bin")
	stopped := false
	// The message said 10 bytes (so the declared-length check let it through); the server sends 10 MB.
	_, err := fetchCapped(path, 1024, func() { stopped = true }, overflowing(10*1024*1024))
	var pe *ProtoError
	if !errors.As(err, &pe) || pe.Code != codeTooLarge {
		t.Fatalf("want too_large, got %v", err)
	}
	if !stopped {
		t.Fatal("the download was not stopped at the limit")
	}
	for _, p := range []string{path, path + ".part"} {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Fatalf("%s should not exist: %v", p, err)
		}
	}
}

func TestFetchCappedNeverGrowsTheFilePastTheLimit(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "file.bin")
	var seen int64
	_, _ = fetchCapped(path, 100, nil, func(f whatsmeow.File) error {
		_, err := io.Copy(f, io.LimitReader(zeros{}, 1<<20))
		st, _ := f.Stat()
		seen = st.Size()
		if _, werr := f.WriteAt([]byte{1}, 1<<20); werr == nil {
			t.Error("WriteAt past the limit was allowed")
		}
		if terr := f.Truncate(1 << 20); terr == nil {
			t.Error("Truncate past the limit was allowed")
		}
		return err
	})
	if seen > 100+encryptedSlack {
		t.Fatalf("wrote %d bytes, over the limit", seen)
	}
}

func TestFetchCappedKeepsAFileWithinTheLimit(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "file.bin")
	want := bytes.Repeat([]byte("a"), 100)
	size, err := fetchCapped(path, 100, nil, func(f whatsmeow.File) error {
		// What an encrypted download writes before the MAC is cut off: the limit leaves room for it.
		if _, err := io.Copy(f, bytes.NewReader(append(append([]byte{}, want...), bytes.Repeat([]byte{0}, encryptedSlack)...))); err != nil {
			return err
		}
		return f.Truncate(100)
	})
	if err != nil || size != 100 {
		t.Fatalf("size %d, err %v", size, err)
	}
	got, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(got, want) {
		t.Fatalf("file not kept as written: %v", err)
	}
	// Windows has no Unix modes: Go reports 0666 for any writable file there.
	if st, _ := os.Stat(path); runtime.GOOS != "windows" && st.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", st.Mode().Perm())
	}
	if _, err := os.Stat(path + ".part"); !os.IsNotExist(err) {
		t.Fatal("the part file was left behind")
	}
}

func TestFetchCappedRefusesAFileThatEndsOverTheLimit(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "file.bin")
	_, err := fetchCapped(path, 100, nil, func(f whatsmeow.File) error {
		_, err := f.Write(bytes.Repeat([]byte("a"), 110)) // within the slack, but the file itself is over
		return err
	})
	var pe *ProtoError
	if !errors.As(err, &pe) || pe.Code != codeTooLarge {
		t.Fatalf("want too_large, got %v", err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("a file over the limit was kept")
	}
}

func TestFetchCappedPassesTheDownloadsOwnError(t *testing.T) {
	_, err := fetchCapped(filepath.Join(t.TempDir(), "f"), 100, nil, func(whatsmeow.File) error {
		return perr(codeMediaExpired, "WhatsApp no longer has that file")
	})
	var pe *ProtoError
	if !errors.As(err, &pe) || pe.Code != codeMediaExpired {
		t.Fatalf("want media_expired, got %v", err)
	}
}
