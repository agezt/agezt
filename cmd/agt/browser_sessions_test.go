// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"strings"
	"testing"
	"time"
)

func TestPrintBrowserSessions(t *testing.T) {
	now := time.Date(2026, 12, 28, 15, 0, 0, 0, time.Local)
	ms := func(d time.Duration) float64 { return float64(now.Add(-d).UnixMilli()) }
	var out bytes.Buffer
	printBrowserSessions(map[string]any{"count": 5.0, "sessions": []any{
		map[string]any{"id": "shop", "in_use": true, "used_ms": ms(0), "pages": []any{"shop.example"}, "sign_ins": []any{map[string]any{"site": "id.example\x1b[2J", "unix_ms": ms(time.Hour)}}},
		map[string]any{"id": "old", "used_ms": ms(72 * time.Hour), "sign_ins": []any{}},
	}}, now, &out)
	for _, want := range []string{"shop: open now", "you opened id.example", "today at 14:00", "pages at shop.example", "old: last used on 2026-12-25", "an agent may have", "3 more are not shown", "agt browser end"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("no %q in:\n%s", want, out.String())
		}
	}
	if strings.Contains(out.String(), "\x1b") {
		t.Error("a site reaches the terminal as control codes")
	}
	out.Reset()
	printBrowserSessions(map[string]any{}, now, &out)
	if !strings.Contains(out.String(), "keep no browser session") {
		t.Error(out.String())
	}
}

func TestBrowserEndAsksFirst(t *testing.T) {
	var out, errs bytes.Buffer
	if code := cmdBrowser([]string{"end", "shop"}, &out, &errs); code != 2 || !strings.Contains(errs.String(), "Nothing was ended") || !strings.Contains(errs.String(), "browser end shop --yes") {
		t.Errorf("%d %s", code, errs.String())
	}
	for _, args := range [][]string{{"end"}, {"end", "--yes"}, {"end", "a", "b", "--yes"}, {"x"}, {"list", "x"}} {
		errs.Reset()
		if code := cmdBrowser(args, &out, &errs); code != 2 || !strings.Contains(errs.String(), "usage:") {
			t.Errorf("%v: %d %s", args, code, errs.String())
		}
	}
}
