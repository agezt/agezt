// SPDX-License-Identifier: MIT

package main

// agt memory ADD subcommand: cmdMemoryAdd + validMemoryEvidence.
// Carved out of memory.go during the Day 199 god-file split so the
// main file can stay focused on the dispatcher and the list file
// can stay focused on the read-side subcommands.
// Public API unchanged.

import (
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

// cmdMemoryAdd implements `agt memory add <subject> <content> [flags]`.
func cmdMemoryAdd(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	typ, replace := "", ""
	conf := 0.0
	evidence := ""
	halfLifeMS := int64(0)
	tags := map[string]any{}
	var positional []string

	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "--json":
			asJSON = true
		case a == "-h" || a == "--help":
			fmt.Fprint(stdout, strings.ReplaceAll(`agt memory add "I like short answers"
agt memory add "<about>" "<what to remember>"
agt memory add "<about>" "<what is true now>" --replace <which>

  --replace <which>    in place of an older memory: its id, or a word of it
  --type PREFERENCE    or FACT (used when left out), RELATION, SUMMARY, OBSERVATION
  --half-life 720h     forget it by itself when it was not confirmed for so long
  --evidence E, --conf F, --tag k=v, --json
`, "agt ", brand.CLI+" "))
			return 0
		case a == "--replace":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s memory add: --replace needs the memory to replace\n", brand.CLI)
				return 2
			}
			i++
			replace = args[i]
		case a == "--type":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s memory add: --type needs a value\n", brand.CLI)
				return 2
			}
			i++
			typ = strings.ToUpper(args[i])
		case a == "--evidence":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s memory add: --evidence needs a value\n", brand.CLI)
				return 2
			}
			i++
			evidence = strings.ToLower(args[i])
			if !validMemoryEvidence(evidence) {
				fmt.Fprintf(stderr, "%s memory add: bad --evidence %q\n", brand.CLI, args[i])
				return 2
			}
		case a == "--half-life":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s memory add: --half-life needs a duration\n", brand.CLI)
				return 2
			}
			i++
			d, err := time.ParseDuration(args[i])
			if err != nil || d <= 0 {
				fmt.Fprintf(stderr, "%s memory add: bad --half-life %q\n", brand.CLI, args[i])
				return 2
			}
			halfLifeMS = d.Milliseconds()
		case a == "--conf":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s memory add: --conf needs a value\n", brand.CLI)
				return 2
			}
			i++
			f, err := strconv.ParseFloat(args[i], 64)
			if err != nil {
				fmt.Fprintf(stderr, "%s memory add: --conf must be a number: %v\n", brand.CLI, err)
				return 2
			}
			conf = f
		case a == "--tag":
			if i+1 >= len(args) {
				fmt.Fprintf(stderr, "%s memory add: --tag needs k=v\n", brand.CLI)
				return 2
			}
			i++
			k, v, ok := strings.Cut(args[i], "=")
			if !ok || k == "" {
				fmt.Fprintf(stderr, "%s memory add: --tag must be k=v, got %q\n", brand.CLI, args[i])
				return 2
			}
			tags[k] = v
		case strings.HasPrefix(a, "--"):
			fmt.Fprintf(stderr, "%s memory add: there is no %s. `%s memory add --help` shows what there is\n", brand.CLI, a, brand.CLI)
			return 2
		default:
			positional = append(positional, a)
		}
	}

	// Grammar: <subject> <content>. A single positional is treated as
	// content with an empty subject (subjects are optional in the store).
	var subject, content string
	switch len(positional) {
	case 1:
		content = positional[0]
	case 2:
		subject, content = positional[0], positional[1]
	default:
		fmt.Fprintf(stderr, "%s memory add: what should be remembered? For example: %s memory add \"I like short answers\"\n", brand.CLI, brand.CLI)
		return 2
	}

	callArgs := map[string]any{"subject": subject, "content": content}
	if typ != "" {
		callArgs["type"] = typ
	}
	if conf > 0 {
		callArgs["confidence"] = conf
	}
	if evidence != "" {
		callArgs["evidence"] = evidence
	}
	if halfLifeMS > 0 {
		callArgs["half_life_ms"] = halfLifeMS
	}
	if len(tags) > 0 {
		callArgs["tags"] = tags
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	op := opapi.MemoryAdd
	var others []string // what is remembered about the same thing already
	if replace != "" {
		old, known := memoryID(ctx, c, replace, stderr)
		if !known {
			return 3
		}
		op, callArgs["old_id"] = opapi.MemorySupersede, old
	} else if subject != "" && !asJSON {
		if now, err := c.Call(ctx, opapi.MemoryList, nil); err == nil {
			records, _ := now["records"].([]any)
			for _, raw := range records {
				if r, _ := raw.(map[string]any); strings.EqualFold(str(r["subject"]), subject) && str(r["content"]) != content {
					others = append(others, renderRecordLine(r))
				}
			}
		}
	}
	res, err := c.Call(ctx, op, callArgs)
	if err != nil {
		fmt.Fprintf(stderr, "%s memory add: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	created, told := res["created"].(bool)
	switch {
	case replace != "":
		fmt.Fprintln(stdout, "Remembered, in place of the older one.")
	case told && !created:
		fmt.Fprintln(stdout, "It was remembered already.")
	default:
		fmt.Fprintln(stdout, "Remembered.")
	}
	if len(others) > 0 {
		fmt.Fprintf(stdout, "There is more about %q:\n%s\nIf one is not true any more: %s memory forget <its number>\n", subject, strings.Join(others, "\n"), brand.CLI)
	}
	return 0
}

func validMemoryEvidence(v string) bool {
	switch v {
	case "observed", "inferred", "curated", "constraint":
		return true
	default:
		return false
	}
}
