//go:build windows

package main

// restrictFiles: on Windows a file inherits its folder's permissions, and the app's data folder is
// already the user's own.
func restrictFiles() {}
