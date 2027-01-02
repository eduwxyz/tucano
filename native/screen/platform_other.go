//go:build !windows && !linux

package main

// Elsewhere (macOS has its own program, in mac/) the protocol runs but nothing is supported, so the
// framing can be tested on any machine.
type unsupported struct{}

func newPlatform() Platform { return unsupported{} }

func (unsupported) Start(StartConfig, Emit) (StartResult, error) {
	return StartResult{}, errCode("unsupported", "this system has no tucano-screen")
}
func (unsupported) Stop()                        {}
func (unsupported) Permissions() map[string]bool { return map[string]bool{"accessibility": false} }
func (unsupported) At(Point) (*Hit, error)       { return nil, errCode("unsupported", "unsupported") }
func (unsupported) Read(*Point, *Rect, bool) (*Reading, error) {
	return nil, errCode("unsupported", "unsupported")
}
func (unsupported) Write(*string) (bool, error) { return false, errCode("unsupported", "unsupported") }
func (unsupported) Screenshot() (string, error) { return "", errCode("unsupported", "unsupported") }
func (unsupported) Close()                      {}
