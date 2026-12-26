// SPDX-License-Identifier: MIT

package standingapi

import (
	"fmt"
	"strconv"
	"strings"
)

var cronFields = [5]struct {
	name   string
	lo, hi int
	words  string // names a person may write in place of numbers, in order from lo
}{
	{"minute", 0, 59, ""},
	{"hour", 0, 23, ""},
	{"day of the month", 1, 31, ""},
	{"month", 1, 12, "jan feb mar apr may jun jul aug sep oct nov dec"},
	{"day of the week", 0, 7, "sun mon tue wed thu fri sat"},
}

// ParseCron reads a time rule of five fields: minute, hour, day of the month, month and
// day of the week. It gives the values each field allows, or says what is wrong.
func ParseCron(spec string) ([5]map[int]bool, error) {
	var out [5]map[int]bool
	fields := strings.Fields(strings.ToLower(spec))
	if len(fields) != 5 {
		return out, fmt.Errorf("the time rule %q needs five parts (minute, hour, day, month, weekday), such as \"0 9 * * 1-5\" for weekdays at nine", spec)
	}
	for i, f := range cronFields {
		set, ok := cronField(fields[i], f.lo, f.hi, f.words)
		if !ok {
			return out, fmt.Errorf("the time rule %q: %q is not a %s (%d to %d)", spec, fields[i], f.name, f.lo, f.hi)
		}
		out[i] = set
	}
	return out, nil
}

func cronNumber(s, words string, lo int) (int, bool) {
	for i, w := range strings.Fields(words) {
		if s == w {
			return lo + i, true
		}
	}
	n, err := strconv.Atoi(s)
	return n, err == nil
}

// cronField parses one field into the values it allows within [lo,hi].
func cronField(field string, lo, hi int, words string) (map[int]bool, bool) {
	out := make(map[int]bool)
	for _, part := range strings.Split(field, ",") {
		span, every, stepped := strings.Cut(part, "/")
		step := 1
		if stepped {
			n, err := strconv.Atoi(every)
			if err != nil || n <= 0 {
				return nil, false
			}
			step = n
		}
		start, end := lo, hi
		if span != "*" {
			from, to, ranged := strings.Cut(span, "-")
			var ok bool
			if start, ok = cronNumber(from, words, lo); !ok {
				return nil, false
			}
			end = start
			if ranged {
				if end, ok = cronNumber(to, words, lo); !ok {
					return nil, false
				}
			}
		}
		if start < lo || end > hi || start > end {
			return nil, false
		}
		for v := start; v <= end; v += step {
			out[v] = true
		}
	}
	return out, true
}
