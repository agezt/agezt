// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"fmt"
	"io"
	"slices"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdBrowser(args []string, stdout, stderr io.Writer) int {
	usage := func() int {
		fmt.Fprintf(stderr, "usage: %s browser [list] [--json]\n       %s browser end <session> --yes\n", brand.CLI, brand.CLI)
		return 2
	}
	switch {
	case len(args) == 0 || args[0] == "--json":
		return cmdBrowserList(args, stdout, stderr, usage)
	case args[0] == "list":
		return cmdBrowserList(args[1:], stdout, stderr, usage)
	case args[0] == "end":
		return cmdBrowserEnd(args[1:], stdout, stderr, usage)
	}
	return usage()
}

func cmdBrowserList(args []string, stdout, stderr io.Writer, usage func() int) int {
	asJSON := slices.Equal(args, []string{"--json"})
	if len(args) > 0 && !asJSON {
		return usage()
	}
	res, code := browserCall(opapi.BrowserSessions, nil, stderr)
	if code != 0 {
		return code
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	printBrowserSessions(res, time.Now(), stdout)
	return 0
}

func printBrowserSessions(res map[string]any, now time.Time, stdout io.Writer) {
	rows, _ := res["sessions"].([]any)
	if len(rows) == 0 {
		fmt.Fprintln(stdout, "Agents keep no browser session. One appears here when you sign in to a site for an agent.")
		return
	}
	day := func(v any) string {
		at := time.UnixMilli(int64(intOfStatus(v)))
		if now.Sub(at) < 24*time.Hour && at.Day() == now.Day() {
			return "today at " + at.Format("15:04")
		}
		return "on " + at.Format("2006-01-02")
	}
	for i, raw := range rows {
		m, _ := raw.(map[string]any)
		if i > 0 {
			fmt.Fprintln(stdout)
		}
		used := "not known when it was used"
		if m["in_use"] == true {
			used = "open now"
		} else if intOfStatus(m["used_ms"]) > 0 {
			used = "last used " + day(m["used_ms"])
		}
		fmt.Fprintf(stdout, "%s: %s\n", m["id"], used)
		signIns, _ := m["sign_ins"].([]any)
		for _, s := range signIns {
			in, _ := s.(map[string]any)
			site, _ := in["site"].(string)
			fmt.Fprintf(stdout, "  you opened %s to sign in, %s\n", oneLine(site, 100), day(in["unix_ms"]))
		}
		if pages := toStringSlice(m["pages"]); len(pages) > 0 {
			fmt.Fprintf(stdout, "  pages at %s\n", oneLine(strings.Join(pages, ", "), 300))
		}
		if len(signIns) == 0 {
			fmt.Fprintln(stdout, "  you signed in nowhere in a window; an agent may have")
		}
	}
	if total := int(intOfStatus(res["count"])); total > len(rows) {
		fmt.Fprintf(stdout, "\n%d more are not shown.\n", total-len(rows))
	}
	fmt.Fprintf(stdout, "\nAgents can use these sites as you. To end that: %s browser end <session> --yes\n", brand.CLI)
}

func cmdBrowserEnd(args []string, stdout, stderr io.Writer, usage func() int) int {
	yes := slices.Contains(args, "--yes")
	args = slices.DeleteFunc(slices.Clone(args), func(a string) bool { return a == "--yes" })
	if len(args) != 1 || strings.HasPrefix(args[0], "-") {
		return usage()
	}
	if !yes {
		fmt.Fprintf(stderr, "Nothing was ended. The agents would be signed out of every site in the session %s, and somebody has to sign in again.\nTo end it: %s browser end %s --yes\n", args[0], brand.CLI, args[0])
		return 2
	}
	if _, code := browserCall(opapi.BrowserSessionEnd, map[string]any{"id": args[0]}, stderr); code != 0 {
		return code
	}
	fmt.Fprintf(stdout, "Ended. Agents are signed out of every site in %s.\n", args[0])
	return 0
}

func browserCall(op string, args map[string]any, stderr io.Writer) (map[string]any, int) {
	c := dialpkg.New(stderr)
	if c == nil {
		return nil, 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	res, err := c.Call(ctx, op, args)
	if err != nil {
		fmt.Fprintf(stderr, "%s browser: %v\n", brand.CLI, err)
		return nil, 1
	}
	return res, 0
}
