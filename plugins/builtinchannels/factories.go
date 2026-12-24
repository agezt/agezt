package builtinchannels

// Provenance: SPDX-License-Identifier: MIT builtinchannels: formatBrief +
//             splitNonEmpty helpers + Telegram + Slack channel factories. Extracted
//             from factories.go during Day 211 god-file refactor (#44, #68). Public
//             API unchanged.

import (
	"fmt"
	"slices"
	"strconv"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/pulseapi"
	"github.com/agezt/agezt/kernel/platform/channelwire"
	"github.com/agezt/agezt/plugins/channels/slack"
	"github.com/agezt/agezt/plugins/channels/telegram"
)

func formatBrief(b pulseapi.Brief) string {
	if b.Body != "" {
		return "📣 " + b.Title + "\n" + b.Body
	}
	return "📣 " + b.Title
}
func splitNonEmpty(s string) []string {
	var out []string
	for part := range strings.SplitSeq(s, ",") {
		if p := strings.TrimSpace(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}
func buildTelegram(d channelwire.Deps) channelwire.Built {
	token := strings.TrimSpace(d.Get(brand.EnvPrefix + "TELEGRAM_TOKEN"))
	if token == "" {
		return channelwire.NotConfigured
	}
	chatIDs := splitNonEmpty(d.Get(brand.EnvPrefix + "TELEGRAM_CHAT_ID"))
	allow := channel.NewAllowlist(chatIDs)
	approvers := telegramApprovers(chatIDs, splitNonEmpty(d.Get(brand.EnvPrefix+"TELEGRAM_APPROVERS")))

	ch := telegram.New(telegram.Config{
		Approvers: approvers,
		Token:     token,
		BaseURL:   strings.TrimSpace(d.Get(brand.EnvPrefix + "TELEGRAM_API_BASE")), // empty → public Bot API
		Allowlist: allow,
		Bus:       d.Bus,
		Handler:   d.Handler,
	})

	// Pulse briefs → the allowlisted chats. Nil sink when no chat configured
	// (the bot can still receive commands once a chat is allowlisted).
	var sink pulseapi.BriefSink
	if len(chatIDs) > 0 {
		sink = pulseapi.SinkFunc(func(b pulseapi.Brief) error {
			var firstErr error
			for _, id := range chatIDs {
				if err := ch.Send(d.Ctx, channel.Outbound{ChannelID: id, Text: formatBrief(b), Priority: channel.PriorityNotify}); err != nil && firstErr == nil {
					firstErr = err
				}
			}
			return firstErr
		})
	}

	desc := fmt.Sprintf("listening, allowlist=%d chat(s)", len(chatIDs))
	if len(chatIDs) == 0 {
		desc = "listening, NO allowlist (outbound-only; set AGEZT_TELEGRAM_CHAT_ID to allow commands)"
	}
	if len(approvers) == 0 {
		desc += ", approvals off (set AGEZT_TELEGRAM_APPROVERS to your user id)"
	} else {
		desc += fmt.Sprintf(", %d approver(s)", len(approvers))
	}
	return channelwire.Built{Channels: []channel.Channel{ch}, Sink: sink, Desc: desc}
}

// telegramApprovers is who may answer approval requests: the ids the operator
// named, or the single private chat in the allowlist. With several people
// allowed and nobody named there is no telling who owns the daemon, and someone
// who may only chat must not approve their own request. Group ids are negative
// and never qualify.
func telegramApprovers(chatIDs, named []string) []string {
	private := func(ids []string) (out []string) {
		for _, id := range ids {
			if n, err := strconv.ParseInt(id, 10, 64); err == nil && n > 0 {
				out = append(out, strconv.FormatInt(n, 10))
			}
		}
		slices.Sort(out)
		return slices.Compact(out)
	}
	if len(named) > 0 {
		return private(named)
	}
	if ids := private(chatIDs); len(ids) == 1 {
		return ids
	}
	return nil
}
func buildSlack(d channelwire.Deps) channelwire.Built {
	token := strings.TrimSpace(d.Get(brand.EnvPrefix + "SLACK_TOKEN"))
	if token == "" {
		return channelwire.NotConfigured
	}
	secret := strings.TrimSpace(d.Get(brand.EnvPrefix + "SLACK_SIGNING_SECRET"))
	addr := strings.TrimSpace(d.Get(brand.EnvPrefix + "SLACK_ADDR"))
	channelIDs := splitNonEmpty(d.Get(brand.EnvPrefix + "SLACK_CHANNELS"))

	ch := slack.New(slack.Config{
		Token:         token,
		SigningSecret: secret,
		Addr:          addr,
		BaseURL:       strings.TrimSpace(d.Get(brand.EnvPrefix + "SLACK_API_BASE")), // empty → public Web API
		Allowlist:     channel.NewAllowlist(channelIDs),
		Bus:           d.Bus,
		Handler:       d.Handler,
		Approvers:     splitNonEmpty(d.Get(brand.EnvPrefix + "SLACK_APPROVERS")),
	})

	var sink pulseapi.BriefSink
	if len(channelIDs) > 0 {
		sink = pulseapi.SinkFunc(func(b pulseapi.Brief) error {
			var firstErr error
			for _, id := range channelIDs {
				if err := ch.Send(d.Ctx, channel.Outbound{ChannelID: id, Text: formatBrief(b), Priority: channel.PriorityNotify}); err != nil && firstErr == nil {
					firstErr = err
				}
			}
			return firstErr
		})
	}

	var desc string
	switch {
	case addr == "" && len(channelIDs) == 0:
		desc = "outbound-only, NO allowlist (set AGEZT_SLACK_ADDR + AGEZT_SLACK_CHANNELS to receive commands)"
	case addr == "":
		desc = fmt.Sprintf("outbound-only, allowlist=%d channel(s) (set AGEZT_SLACK_ADDR to receive commands)", len(channelIDs))
	case secret == "":
		desc = "inbound DISABLED (set AGEZT_SLACK_SIGNING_SECRET); outbound only"
	default:
		desc = fmt.Sprintf("events at %s%s, allowlist=%d channel(s)", addr, slack.EventsPath, len(channelIDs))
	}
	return channelwire.Built{Channels: []channel.Channel{ch}, Sink: sink, Desc: desc}
}
