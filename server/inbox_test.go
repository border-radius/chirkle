package main

import (
	"slices"
	"testing"
)

func TestReactorsChanged(t *testing.T) {
	r := func(emoji string, users ...string) reaction { return reaction{emoji, users} }
	for _, c := range []struct {
		name       string
		was, now   []reaction
		came, left []string
	}{
		{"a first reaction", nil, []reaction{r("👍", "a")}, []string{"a"}, nil},
		{"another emoji of theirs", []reaction{r("👍", "a")}, []reaction{r("👍", "a"), r("🎉", "a")}, nil, nil},
		{"one of two taken back", []reaction{r("👍", "a"), r("🎉", "a")}, []reaction{r("🎉", "a")}, nil, nil},
		{"the last taken back", []reaction{r("👍", "a", "b")}, []reaction{r("👍", "b")}, nil, []string{"a"}},
		{"changed for another", []reaction{r("👍", "a")}, []reaction{r("🎉", "a")}, nil, nil},
		{"several at once", []reaction{r("👍", "a", "b")}, []reaction{r("👍", "b", "c"), r("🎉", "d", "c")}, []string{"c", "d"}, []string{"a"}},
	} {
		came, left := reactorsChanged(c.was, c.now)
		if !slices.Equal(came, c.came) || !slices.Equal(left, c.left) {
			t.Errorf("%s: came %v, left %v; want %v, %v", c.name, came, left, c.came, c.left)
		}
	}
}
