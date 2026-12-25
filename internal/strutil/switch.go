// SPDX-License-Identifier: MIT

package strutil

import "strings"

// IsOn reads a switch as people and the console write it: 1, on, true or yes.
func IsOn(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "1", "on", "true", "yes":
		return true
	}
	return false
}

// IsOff is the word against a switch that is on by default: 0, off, false or no. An
// empty value is neither on nor off.
func IsOff(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "0", "off", "false", "no":
		return true
	}
	return false
}
