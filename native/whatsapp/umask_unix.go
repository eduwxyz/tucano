//go:build !windows

package main

import "syscall"

// restrictFiles: everything this program creates (the session database and its journal, downloads)
// is readable by its user only.
func restrictFiles() { syscall.Umask(0o077) }
