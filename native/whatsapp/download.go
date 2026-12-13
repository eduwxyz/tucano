package main

// A received file, written to disk under a ceiling that holds whatever the sender declared: the bytes
// are counted as they are written, and past the ceiling the writing stops and the partial file goes.

import (
	"errors"
	"io"
	"os"
	"path/filepath"

	"go.mau.fi/whatsmeow"
)

// What WhatsApp sends for a file is its encrypted form: the file padded to 16 bytes, then a 10-byte MAC.
// The ceiling on what is written leaves room for that; the file itself is held to maxBytes after.
const encryptedSlack = 16 + 10

var errOverLimit = errors.New("the file is over the limit")

// cappedFile is a whatsmeow.File that refuses to grow past max. It has no ReadFrom, so io.Copy goes
// through Write, and it is not an *os.File, so nothing is preallocated from the size the server claims.
type cappedFile struct {
	f    *os.File
	max  int64
	over bool
	stop func() // called once the ceiling is reached: the download gives up instead of trying another host
}

var _ whatsmeow.File = (*cappedFile)(nil)

func (c *cappedFile) refuse() error {
	if !c.over {
		c.over = true
		if c.stop != nil {
			c.stop()
		}
	}
	return errOverLimit
}

func (c *cappedFile) Write(b []byte) (int, error) {
	pos, err := c.f.Seek(0, io.SeekCurrent)
	if err != nil {
		return 0, err
	}
	if pos+int64(len(b)) > c.max {
		return 0, c.refuse()
	}
	return c.f.Write(b)
}

func (c *cappedFile) WriteAt(b []byte, off int64) (int, error) {
	if off < 0 || off+int64(len(b)) > c.max {
		return 0, c.refuse()
	}
	return c.f.WriteAt(b, off)
}

func (c *cappedFile) Truncate(size int64) error {
	if size > c.max {
		return c.refuse()
	}
	return c.f.Truncate(size)
}

func (c *cappedFile) Read(b []byte) (int, error)                { return c.f.Read(b) }
func (c *cappedFile) ReadAt(b []byte, off int64) (int, error)   { return c.f.ReadAt(b, off) }
func (c *cappedFile) Seek(off int64, whence int) (int64, error) { return c.f.Seek(off, whence) }
func (c *cappedFile) Stat() (os.FileInfo, error)                { return c.f.Stat() }

// fetchCapped writes what fetch downloads into path (0600), through `path.part` so a half file is never
// seen there. maxBytes > 0 is a ceiling that holds while the bytes come, whatever size was declared:
// past it the part file is deleted and codeTooLarge is returned. stop ends the download early (cancel).
// fetch's own errors come back as they are, for the caller to put in words.
func fetchCapped(path string, maxBytes int64, stop func(), fetch func(f whatsmeow.File) error) (int64, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return 0, perr(codeFailed, "could not make the folder")
	}
	part := path + ".part"
	f, err := os.OpenFile(part, os.O_CREATE|os.O_RDWR|os.O_TRUNC, 0o600)
	if err != nil {
		return 0, perr(codeFailed, "could not write the file")
	}
	ok := false
	defer func() {
		if !ok {
			_ = f.Close()
			_ = os.Remove(part)
		}
	}()
	limit := int64(1<<63 - 1)
	if maxBytes > 0 {
		limit = maxBytes + encryptedSlack
	}
	cf := &cappedFile{f: f, max: limit, stop: stop}
	if err := fetch(cf); err != nil {
		if cf.over || errors.Is(err, errOverLimit) {
			return 0, perr(codeTooLarge, "the file is over the limit")
		}
		return 0, err
	}
	if cf.over {
		return 0, perr(codeTooLarge, "the file is over the limit")
	}
	st, err := f.Stat()
	if err != nil {
		return 0, perr(codeFailed, "could not write the file")
	}
	if maxBytes > 0 && st.Size() > maxBytes {
		return 0, perr(codeTooLarge, "the file is over the limit")
	}
	if err := f.Close(); err != nil {
		return 0, perr(codeFailed, "could not write the file")
	}
	if err := os.Rename(part, path); err != nil {
		_ = os.Remove(part)
		return 0, perr(codeFailed, "could not write the file")
	}
	ok = true
	return st.Size(), nil
}
