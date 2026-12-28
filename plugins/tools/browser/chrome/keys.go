// SPDX-License-Identifier: MIT

package chrome

import (
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"
)

// key is one key of the keyboard as the browser wants it.
type key struct {
	name string // KeyboardEvent.key
	code string // KeyboardEvent.code
	num  int    // the Windows virtual key code
	text string // what it types
}

var namedKeys = map[string]key{
	"enter": {"Enter", "Enter", 13, "\r"}, "tab": {"Tab", "Tab", 9, ""}, "space": {" ", "Space", 32, " "},
	"escape": {"Escape", "Escape", 27, ""}, "esc": {"Escape", "Escape", 27, ""},
	"backspace": {"Backspace", "Backspace", 8, ""}, "delete": {"Delete", "Delete", 46, ""}, "insert": {"Insert", "Insert", 45, ""},
	"arrowleft": {"ArrowLeft", "ArrowLeft", 37, ""}, "arrowup": {"ArrowUp", "ArrowUp", 38, ""},
	"arrowright": {"ArrowRight", "ArrowRight", 39, ""}, "arrowdown": {"ArrowDown", "ArrowDown", 40, ""},
	"home": {"Home", "Home", 36, ""}, "end": {"End", "End", 35, ""}, "pageup": {"PageUp", "PageUp", 33, ""}, "pagedown": {"PageDown", "PageDown", 34, ""},
	"control": {"Control", "ControlLeft", 17, ""}, "shift": {"Shift", "ShiftLeft", 16, ""}, "alt": {"Alt", "AltLeft", 18, ""}, "meta": {"Meta", "MetaLeft", 91, ""},
}

var modifierBits = map[string]int{"alt": 1, "control": 2, "ctrl": 2, "meta": 4, "cmd": 4, "shift": 8}

func charKey(r rune) key {
	k := key{name: string(r), text: string(r)}
	switch u := unicode.ToUpper(r); {
	case r == '\n' || r == '\r':
		return namedKeys["enter"]
	case r == '\t':
		return namedKeys["tab"]
	case u >= 'A' && u <= 'Z':
		k.code, k.num = "Key"+string(u), int(u)
	case r >= '0' && r <= '9':
		k.code, k.num = "Digit"+string(r), int(r)
	case r == ' ':
		return namedKeys["space"]
	}
	return k
}

// parseKeys reads "Enter", "a" or "Control+Shift+A".
func parseKeys(s string) (key, int, error) {
	parts := strings.Split(s, "+")
	if strings.HasSuffix(s, "+") && len(parts) >= 2 { // the plus key itself
		parts = append(parts[:len(parts)-2], "+")
	}
	mods := 0
	for _, m := range parts[:len(parts)-1] {
		bit, ok := modifierBits[strings.ToLower(strings.TrimSpace(m))]
		if !ok {
			return key{}, 0, fmt.Errorf("unknown key %q", m)
		}
		mods |= bit
	}
	last := parts[len(parts)-1]
	if k, ok := namedKeys[strings.ToLower(strings.TrimSpace(last))]; ok {
		return k, mods, nil
	}
	var n int
	if _, err := fmt.Sscanf(strings.ToUpper(last), "F%d", &n); err == nil && n >= 1 && n <= 12 {
		name := fmt.Sprintf("F%d", n)
		return key{name: name, code: name, num: 111 + n}, mods, nil
	}
	if utf8.RuneCountInString(last) != 1 {
		return key{}, 0, fmt.Errorf("unknown key %q", last)
	}
	r, _ := utf8.DecodeRuneInString(last)
	return charKey(r), mods, nil
}
