// SPDX-License-Identifier: MIT

package strutil

import "testing"

func TestSwitchWords(t *testing.T) {
	for _, v := range []string{"1", "on", "ON", " true ", "yes"} {
		if !IsOn(v) || IsOff(v) {
			t.Errorf("%q is on", v)
		}
	}
	for _, v := range []string{"0", "off", "Off", "false", " no "} {
		if IsOn(v) || !IsOff(v) {
			t.Errorf("%q is off", v)
		}
	}
	for _, v := range []string{"", "2", "maybe"} {
		if IsOn(v) || IsOff(v) {
			t.Errorf("%q says neither", v)
		}
	}
}
