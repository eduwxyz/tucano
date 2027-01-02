package main

import "testing"

func TestInside(t *testing.T) {
	area := Rect{100, 100, 200, 100}
	for name, c := range map[string]struct {
		r    Rect
		want bool
	}{
		"in it":                    {Rect{120, 120, 50, 20}, true},
		"barely touched":           {Rect{120, 80, 50, 24}, false},
		"mostly in it":             {Rect{120, 90, 50, 24}, true},
		"bigger, around it":        {Rect{0, 0, 900, 900}, true},
		"beside it":                {Rect{400, 120, 50, 20}, false},
		"scrolled away, no height": {Rect{100, 100, 200, 0}, false},
	} {
		if got := inside(c.r, area); got != c.want {
			t.Errorf("%s: %v, want %v", name, got, c.want)
		}
	}
}
