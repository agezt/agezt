// SPDX-License-Identifier: MIT

package standingapi

import (
	"maps"
	"slices"
	"testing"
)

func TestParseCronFields(t *testing.T) {
	for spec, want := range map[string][]int{
		"5 * * * *":     {5},
		"*/15 * * * *":  {0, 15, 30, 45},
		"1,3,5 * * * *": {1, 3, 5},
		"10-14 * * * *": {10, 11, 12, 13, 14},
	} {
		c, err := ParseCron(spec)
		if err != nil {
			t.Fatal(err)
		}
		if got := slices.Sorted(maps.Keys(c[0])); !slices.Equal(got, want) {
			t.Errorf("%s: %v", spec, got)
		}
	}
	c, err := ParseCron("0 9 * JAN-mar Mon-FRI")
	if err != nil || !c[3][1] || !c[3][3] || c[3][4] || !c[4][1] || !c[4][5] || c[4][6] {
		t.Errorf("names: %v %v", c, err)
	}
}

func TestValidateRefusesARuleThatNeverFires(t *testing.T) {
	for _, spec := range []string{"99 9 * *", "99 9 * * *", "0 9 * * 8", "@daily", "0 9 * * ,", "*/0 * * * *", "5-1 * * * *"} {
		if Validate(Order{Name: "x", Triggers: []Trigger{{Type: TriggerCron, Schedule: spec}}}) == nil {
			t.Errorf("%q was taken", spec)
		}
	}
}
