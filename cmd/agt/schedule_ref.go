// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/controlplane"
)

// scheduleID turns what a person wrote into the id of a schedule: the id, its start, or
// a part of what the schedule does. When it fits none or several, it says so.
func scheduleID(ctx context.Context, c *controlplane.Client, ref string, stderr io.Writer) (string, bool) {
	res, err := c.Call(ctx, opapi.ScheduleList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s schedule: %v\n", brand.CLI, err)
		return "", false
	}
	return pickByWords(res["schedules"], ref, "schedule", scheduleLabel, stderr)
}

// standingID does the same for a standing order, by its name.
func standingID(ctx context.Context, c *controlplane.Client, ref string, stderr io.Writer) (string, bool) {
	res, err := c.Call(ctx, opapi.StandingList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s standing: %v\n", brand.CLI, err)
		return "", false
	}
	return pickByWords(res["orders"], ref, "standing", func(m map[string]any) string { return str(m["name"]) }, stderr)
}

// memoryID does the same for a memory, by its subject or a part of what it says.
//
// A whole id is taken as it is: a forgotten memory has one and is in no list.
func memoryID(ctx context.Context, c *controlplane.Client, ref string, stderr io.Writer) (string, bool) {
	return memoryIDOf(ctx, c, "", ref, stderr)
}

func memoryIDOf(ctx context.Context, c *controlplane.Client, tenant, ref string, stderr io.Writer) (string, bool) {
	if wholeID.MatchString(ref) {
		return ref, true
	}
	res, err := c.Call(ctx, opapi.MemoryList, withTenant(tenant, map[string]any{"limit": 1000}))
	if err != nil {
		fmt.Fprintf(stderr, "%s memory: %v\n", brand.CLI, err)
		return "", false
	}
	return pickByWords(res["records"], ref, "memory", memoryText, stderr)
}

var wholeID = regexp.MustCompile(`^[0-9a-f]{64}$`)

// memoryText is a memory in one line. A record that was given no subject carries its first
// words as one; they are not said twice.
func memoryText(r map[string]any) string {
	subject, content := str(r["subject"]), str(r["content"])
	if subject == "" || strings.HasPrefix(strings.ToLower(content), strings.ToLower(strings.TrimRight(subject, "….:"))) {
		return content
	}
	return subject + ": " + content
}

// skillID does the same for a skill, by its name. Of several versions the one in use is
// meant.
func skillID(ctx context.Context, c *controlplane.Client, ref string, stderr io.Writer) (string, bool) {
	if wholeID.MatchString(ref) {
		return ref, true
	}
	res, err := c.Call(ctx, opapi.SkillList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s skill: %v\n", brand.CLI, err)
		return "", false
	}
	list, _ := res["skills"].([]any)
	for _, raw := range list {
		if m, _ := raw.(map[string]any); strings.EqualFold(str(m["name"]), ref) && str(m["status"]) == "active" {
			return str(m["id"]), true
		}
	}
	return pickByWords(res["skills"], ref, "skill", func(m map[string]any) string { return str(m["name"]) }, stderr)
}

// pickByWords finds the one row that ref means. An exact id or label wins over a part of
// one. command is the command that lists the rows.
func pickByWords(rows any, ref, command string, label func(map[string]any) string, stderr io.Writer) (string, bool) {
	ref = strings.TrimSpace(ref)
	list, _ := rows.([]any)
	type row struct{ id, label string }
	var exact, hits []row
	for _, raw := range list {
		m, _ := raw.(map[string]any)
		r := row{str(m["id"]), label(m)}
		switch {
		case r.id == ref:
			return ref, true
		case ref == "":
		case strings.EqualFold(r.label, ref):
			exact = append(exact, r)
		case strings.HasPrefix(strings.ToLower(r.id), strings.ToLower(ref)),
			strings.Contains(strings.ToLower(r.label), strings.ToLower(ref)),
			strings.Contains(str(m["agent"]), ref):
			hits = append(hits, r)
		}
	}
	if len(exact) > 0 {
		hits = exact
	}
	switch len(hits) {
	case 1:
		fmt.Fprintf(stderr, "%s:\n", oneLine(hits[0].label, 80)) // a word was enough; say what it hit
		return hits[0].id, true
	case 0:
		fmt.Fprintf(stderr, "Nothing fits %q. `%s %s list` shows what there is.\n", ref, brand.CLI, command)
	default:
		fmt.Fprintf(stderr, "%q fits %d of them:\n", ref, len(hits))
		for _, h := range hits {
			fmt.Fprintf(stderr, "  %s  %s\n", listedID(h.id), oneLine(h.label, 80))
		}
	}
	return "", false
}

// scheduleLabel is what a schedule does, in the words of its owner where there are any.
func scheduleLabel(m map[string]any) string {
	switch {
	case str(m["intent"]) != "":
		return str(m["intent"])
	case str(m["workflow"]) != "":
		return "workflow " + str(m["workflow"])
	case str(m["system_task"]) != "":
		return "system task " + str(m["system_task"])
	case str(m["tool"]) != "":
		return "tool " + str(m["tool"])
	}
	return "agent " + str(m["agent"])
}

func wantsHelp(args []string) bool {
	return slices.ContainsFunc(args, func(a string) bool { return a == "-h" || a == "--help" })
}

// listedID is an id as lists show it: the long ones of memories and skills are cut.
func listedID(id string) string {
	if wholeID.MatchString(id) {
		return shortID(id)
	}
	return id
}

// plainText keeps line breaks and tabs and drops other control characters: a stored text
// must not steer the terminal.
func plainText(s string) string {
	return strings.Map(func(r rune) rune {
		if r != '\n' && r != '\t' && !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, s)
}
