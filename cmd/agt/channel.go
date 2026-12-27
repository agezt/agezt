// SPDX-License-Identifier: MIT

package main

// `agt channel` — see communication-channel connectivity from the terminal
// (the CLI twin of the Channels wizard's status). Read-only; outbound sends
// stay on `agt send`.

import (
	"context"
	"fmt"
	"io"
	"slices"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/cmd/agt/jsonout"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

func cmdChannel(args []string, stdout, stderr io.Writer) int {
	sub := ""
	rest := args
	if len(args) > 0 {
		sub = args[0]
		rest = args[1:]
	}
	switch sub {
	case "", "list", "ls":
		return cmdChannelList(rest, stdout, stderr)
	case "-h", "--help":
		fmt.Fprintf(stdout, "usage: %s channel list [--json]\n\n", brand.CLI)
		fmt.Fprintf(stdout, "  list   every registered channel with live / configured / roundtrip readiness\n\n")
		fmt.Fprintf(stdout, "send a message with `%s send <channel> <to> <text>`.\n", brand.CLI)
		return 0
	default:
		fmt.Fprintf(stderr, "%s channel: unknown subcommand %q (list)\n", brand.CLI, sub)
		return 2
	}
}

func cmdChannelList(args []string, stdout, stderr io.Writer) int {
	asJSON, all := slices.Contains(args, "--json"), slices.Contains(args, "--all")
	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.ChannelList, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s channel list: %v\n", brand.CLI, err)
		return 1
	}
	if asJSON {
		return jsonout.Write(stdout, res)
	}
	channels, _ := res["channels"].([]any)
	if len(channels) == 0 {
		fmt.Fprintf(stdout, "no channels registered\n")
		return 0
	}
	live, configured, broken, open := 0, 0, 0, 0
	var problems []string
	for _, raw := range channels {
		ch, _ := raw.(map[string]any)
		if ch == nil {
			continue
		}
		isLive, _ := ch["live"].(bool)
		isCfg, _ := ch["configured"].(bool)
		accounts, _ := ch["accounts"].([]any)
		for _, raw := range accounts {
			account, _ := raw.(map[string]any)
			probe, _ := account["probe"].(map[string]any)
			problem := str(probe["problem"])
			if problem == "" {
				continue
			}
			who := str(ch["kind"])
			if label := str(account["label"]); label != "" {
				who += "#" + label
			}
			what := "not connected"
			switch str(probe["roundtrip_status"]) {
			case "stopped":
				what = "stopped"
			case "not_delivered": // the problem says so itself
				problems = append(problems, fmt.Sprintf("⚠ %s: %s", who, problem))
				continue
			}
			problems = append(problems, fmt.Sprintf("⚠ %s %s: %s", who, what, problem))
		}
		status := "not set up"
		switch roundtrip := str(probeOf(ch)["roundtrip_status"]); {
		case roundtrip == "not_connected":
			status = "⚠ not connected"
			broken++
		case roundtrip == "not_delivered":
			status = "⚠ last message lost"
			broken++
		case roundtrip == "stopped":
			status = "⚠ stopped"
			broken++
		case isLive:
			status = "● works"
			live++
		case isCfg:
			status = "set up; restart AGEZT to start it"
			configured++
		}
		if status == "not set up" {
			open++
			if !all {
				continue
			}
		}
		dir := "sends only"
		if b, _ := ch["duplex"].(bool); b {
			dir = "talks both ways"
		}
		if b, _ := ch["experimental"].(bool); b {
			dir += ", experimental"
		}
		fmt.Fprintf(stdout, "%-22s %-30s %s\n", str(ch["display"]), status, dir)
	}
	if live+configured+broken == 0 {
		fmt.Fprintln(stdout, "No channel is set up.")
	}
	if open > 0 && !all {
		fmt.Fprintf(stdout, "%d more can be set up (%s channel list --all): `%s quickstart` for Telegram, the console under Channels for all.\n", open, brand.CLI, brand.CLI)
	}
	if broken > 0 {
		fmt.Fprintf(stdout, "\n%d not working:\n", broken)
	}
	for _, p := range problems {
		fmt.Fprintln(stdout, p)
	}
	return 0
}

func probeOf(ch map[string]any) map[string]any {
	probe, _ := ch["probe"].(map[string]any)
	return probe
}
