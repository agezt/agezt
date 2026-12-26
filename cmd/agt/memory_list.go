// SPDX-License-Identifier: MIT

package main

// agt memory READ-side subcommands: cmdMemoryList + cmdMemorySearch
// + cmdMemoryGet + cmdMemoryForget. Carved out of memory.go
// during the Day 199 god-file split so the main file can stay
// focused on the dispatcher and the add file can stay focused on
// the write-side ADD subcommand.
// Public API unchanged.

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"strconv"
	"strings"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// cmdMemoryList implements `agt memory list [--json]`.
func cmdMemoryList(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s memory list [--json]\n", brand.CLI)
			return 0
		default:
			fmt.Fprintf(stderr, "%s memory list: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.MemoryList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s memory list: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	recs, _ := res["records"].([]any)
	if len(recs) == 0 {
		fmt.Fprintf(stdout, "Nothing is remembered yet. For example: %s memory add \"I like short answers\"\n", brand.CLI)
		return 0
	}
	for _, raw := range recs {
		if r, ok := raw.(map[string]any); ok {
			fmt.Fprintln(stdout, renderRecordLine(r))
		}
	}
	return 0
}

// cmdMemorySearch implements `agt memory search <query> [N] [--json]`.
func cmdMemorySearch(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	var query string
	limit := 0
	for _, a := range args {
		switch {
		case a == "--json":
			asJSON = true
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s memory search <query> [N] [--json]\n", brand.CLI)
			return 0
		case query == "":
			query = a
		default:
			if n, err := strconv.Atoi(a); err == nil {
				limit = n
				continue
			}
			// Allow multi-word queries: fold extra words into the query.
			query += " " + a
		}
	}
	if query == "" {
		fmt.Fprintf(stderr, "%s memory search: query required\n", brand.CLI)
		return 2
	}
	callArgs := map[string]any{"query": query}
	if limit > 0 {
		callArgs["limit"] = limit
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.MemorySearch, callArgs)
	if err != nil {
		fmt.Fprintf(stderr, "%s memory search: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	results, _ := res["results"].([]any)
	if len(results) == 0 {
		fmt.Fprintf(stdout, "Nothing remembered fits %q.\n", query)
		return 0
	}
	for _, raw := range results {
		m, _ := raw.(map[string]any)
		rec, _ := m["record"].(map[string]any)
		fmt.Fprintln(stdout, renderRecordLine(rec))
	}
	return 0
}

// cmdMemoryGet implements `agt memory get <id> [--json]`. Exit 3 = absent.
func cmdMemoryGet(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	var id string
	for _, a := range args {
		switch {
		case a == "--json":
			asJSON = true
		case a == "-h" || a == "--help":
			fmt.Fprintf(stdout, "usage: %s memory get <id> [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "exit 0 = found, 3 = absent, 1 = error\n")
			return 0
		case id == "":
			id = a
		default:
			fmt.Fprintf(stderr, "%s memory get: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}
	if id == "" {
		fmt.Fprintf(stderr, "%s memory get: id required\n", brand.CLI)
		return 2
	}
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	id, known := memoryID(ctx, c, id, stderr)
	if !known {
		return 3
	}
	res, err := c.Call(ctx, opapi.MemoryGet, map[string]any{"id": id})
	if err != nil {
		fmt.Fprintf(stderr, "%s memory get: %v\n", brand.CLI, err)
		return 1
	}
	found, _ := res["found"].(bool)
	if asJSON {
		_ = jsonout.Write(stdout, res)
		if !found {
			return 3
		}
		return 0
	}
	if !found {
		fmt.Fprintf(stderr, "%s memory get: %s not found\n", brand.CLI, id)
		return 3
	}
	rec, _ := res["record"].(map[string]any)
	fmt.Fprintln(stdout, plainText(memoryText(rec)))
	fmt.Fprintf(stdout, "  %s, written by %s on %s\n", strings.ToLower(str(rec["type"])), cmp.Or(oneLine(str(rec["added_by"]), 60), "nobody known"),
		time.UnixMilli(intOfStatus(rec["created_ms"])).Format("2006-01-02"))
	if tags, _ := rec["tags"].(map[string]any); str(tags["scope"]) != "" {
		fmt.Fprintf(stdout, "  only %s knows it; `%s memory promote %s` shares it with all\n", oneLine(str(tags["scope"]), 60), brand.CLI, shortID(id))
	}
	fmt.Fprintf(stdout, "  %s\n", id)
	return 0
}

// cmdMemoryForget implements `agt memory forget <id> [--json]`.
