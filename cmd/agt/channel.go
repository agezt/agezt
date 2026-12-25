// SPDX-License-Identifier: MIT

package main

// `agt channel` — see communication-channel connectivity from the terminal
// (the CLI twin of the Channels wizard's status). Read-only; outbound sends
// stay on `agt send`.

import (
	"context"
	"fmt"
	"io"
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
	asJSON := false
	for _, a := range args {
		if a == "--json" {
			asJSON = true
		}
	}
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
	live, configured, broken := 0, 0, 0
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
		status := "needs setup"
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
			status = "● live"
			live++
		case isCfg:
			status = "configured (restart to start)"
			configured++
		}
		dir := "→ outbound"
		if b, _ := ch["duplex"].(bool); b {
			dir = "⇄ two-way"
		}
		fmt.Fprintf(stdout, "%-14s %-22s %-30s %-18s %s\n", str(ch["kind"]), str(ch["display"]), status, channelProbeText(ch), dir)
	}
	fmt.Fprintf(stdout, "%d channel(s) · %d live · %d configured (need a restart)\n", len(channels), live, configured)
	if broken > 0 {
		fmt.Fprintf(stdout, "%d not working:\n", broken)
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

func channelProbeText(ch map[string]any) string {
	switch str(probeOf(ch)["roundtrip_status"]) {
	case "ready":
		return "roundtrip ready"
	case "restart_required":
		return "restart first"
	case "not_connected", "not_delivered", "stopped":
		return "see below"
	default:
		return "setup first"
	}
}
