package main

import (
	"fmt"
	"reflect"
	"testing"
)

func TestParseReactions(t *testing.T) {
	for raw, want := range map[string][]reaction{
		"":     {},
		"null": {},
		"{}":   {},
		"[":    {},
		`[{"emoji":"👍","users":["a","b"]},{"emoji":"🎉","users":["a"]}]`:                                 {{"👍", []string{"a", "b"}}, {"🎉", []string{"a"}}},
		`[null,1,{"users":["a"]},{"emoji":"👍"},{"emoji":"🎉","users":[]},{"emoji":"🔥","users":[1,"a"]}]`: {{"🔥", []string{"a"}}},
	} {
		if got := parseReactions(raw); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: %v, want %v", raw, got, want)
		}
	}
}

func TestSetReaction(t *testing.T) {
	fresh := func() []reaction { return []reaction{{"👍", []string{"a", "b"}}, {"🎉", []string{"b"}}} }
	list := fresh()
	for _, c := range []struct {
		emoji, user string
		on, changed bool
		want        []reaction
	}{
		{"👍", "c", true, true, []reaction{{"👍", []string{"a", "b", "c"}}, {"🎉", []string{"b"}}}},
		{"❤️", "a", true, true, []reaction{{"👍", []string{"a", "b"}}, {"🎉", []string{"b"}}, {"❤️", []string{"a"}}}},
		{"👍", "a", false, true, []reaction{{"👍", []string{"b"}}, {"🎉", []string{"b"}}}},
		{"🎉", "b", false, true, []reaction{{"👍", []string{"a", "b"}}}},
		{"👍", "a", true, false, fresh()},
		{"🎉", "a", false, false, fresh()},
		{"❤️", "a", false, false, fresh()},
	} {
		got, changed := setReaction(list, c.emoji, c.user, c.on)
		if changed != c.changed || !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s by %s, on %v: %v %v, want %v %v", c.emoji, c.user, c.on, got, changed, c.want, c.changed)
		}
		if !reflect.DeepEqual(list, fresh()) {
			t.Fatalf("%s by %s, on %v changed the list it was given: %v", c.emoji, c.user, c.on, list)
		}
	}
}

func TestOverLimit(t *testing.T) {
	list := []reaction{}
	for i := range maxEmoji {
		if overLimit(list, "new") {
			t.Fatalf("refused with %d emoji", i)
		}
		list = append(list, reaction{fmt.Sprint(i), []string{"a"}})
	}
	if !overLimit(list, "new") {
		t.Error("one emoji too many was allowed")
	}
	if overLimit(list, "0") {
		t.Error("an emoji already there was refused")
	}
}
