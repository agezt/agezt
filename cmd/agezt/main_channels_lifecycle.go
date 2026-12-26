package main

// Provenance: SPDX-License-Identifier: MIT cmd/agezt channel instance lifecycle
//             (collectChannels, combineSinks, chanInstance, wireInstances,
//             startInstances, instanceSinks, registerInstances, instanceMatch,
//             liveChannelKeys, briefSink). Extracted from main_channels.go during
//             Day 211 god-file refactor (#66). Public API unchanged.

import (
	"context"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/bus"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/controlplane"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/platform/channelwire"
	"github.com/agezt/agezt/kernel/pulse"
)

func collectChannels() []controlplane.ChannelInfo {
	env := func(name string) string { return strings.TrimSpace(os.Getenv(name)) }
	var out []controlplane.ChannelInfo
	for _, m := range channel.Manifests() {
		configured := len(m.RequiredEnv) > 0
		for _, e := range m.RequiredEnv {
			if env(e) == "" {
				configured = false
				break
			}
		}
		// The generic webhook is usable outbound-only with just an outbound
		// URL — the one kind whose "configured" predicate is an OR the
		// manifest's all-required semantics can't express.
		if !configured && m.Kind == "webhook" && env("AGEZT_WEBHOOK_OUTBOUND_URL") != "" {
			configured = true
		}
		if !configured {
			continue
		}
		inbound := m.Duplex
		for _, e := range m.InboundEnv {
			if env(e) == "" {
				inbound = false
				break
			}
		}
		info := controlplane.ChannelInfo{Kind: m.Kind, Inbound: inbound}
		if m.AddrEnv != "" {
			info.Addr = env(m.AddrEnv)
		}
		if m.AllowlistEnv != "" {
			info.Allowlist = len(splitNonEmpty(env(m.AllowlistEnv)))
		}
		out = append(out, info)
	}
	return out
}
func combineSinks(sinks ...pulse.BriefSink) pulse.BriefSink {
	var live pulse.MultiSink
	for _, s := range sinks {
		if s != nil {
			live = append(live, s)
		}
	}
	switch len(live) {
	case 0:
		return nil
	case 1:
		return live[0]
	default:
		return live
	}
}

type chanInstance struct {
	key  string // channel.InstanceKey(kind, label): bare kind for the default, "kind#label" otherwise
	desc string
	ch   channel.Channel
	sink pulse.BriefSink
}

func wireInstances(insts []channelwire.Instance) []chanInstance {
	var out []chanInstance
	for _, in := range insts {
		out = append(out, chanInstance{key: in.Key, desc: in.Desc, ch: in.Channel, sink: in.Sink})
	}
	return out
}
func startInstances(ctx context.Context, b *bus.Bus, stdout, details, stderr io.Writer, kind, label, disabledHint string, insts []chanInstance) {
	if len(insts) == 0 {
		if disabledHint != "" {
			fmt.Fprintf(details, "  %-16s : %s\n", label, disabledHint)
		}
		return
	}
	for _, in := range insts {
		go runChannel(ctx, b, stderr, in.key, in.ch)
		who := in.key
		if who == kind {
			who = "default"
		}
		fmt.Fprintf(stdout, "  %-16s : %s [%s]\n", label, in.desc, who)
	}
}

// runChannel runs one channel instance and reports when it stops serving.
//
// It used to be a bare `go ch.Start(ctx)` whose error went nowhere: a webhook
// listener whose port was taken, or a channel whose credentials were refused,
// died at boot while the console, `agt status` and the notify tool kept calling
// it live — and a panic in a loop without its own guard took the whole daemon
// down. Now a panic is contained (channel.Guard journals it), and an error or
// panic while the daemon is still running marks the instance dead, journals a
// channel error and logs it. A nil return is not treated as death: a channel
// may legitimately hand its work to its own goroutines.
func runChannel(ctx context.Context, b *bus.Bus, stderr io.Writer, key string, ch channel.Channel) {
	var err error
	panicked := true
	journal := func(reason, corr string, stopped bool) {
		if b != nil {
			_, _ = b.Publish(event.Spec{
				Subject:       "channel." + key + ".error",
				Kind:          event.KindChannelError,
				Actor:         "channel-" + key,
				CorrelationID: corr,
				Payload:       map[string]any{"channel": key, "error": reason, "stopped": stopped},
			})
		}
	}
	// One that cannot reach its service goes on trying, and says so.
	watched := channel.Watch(ctx, key, func(problem, corr string) {
		journal(problem, corr, false)
		fmt.Fprintf(stderr, "WARNING: channel %s: %s\n", key, problem)
	})
	channel.Guard(b, key, func() {
		err = ch.Start(watched)
		panicked = false
	})
	if ctx.Err() != nil || (err == nil && !panicked) {
		return // shutdown, or a clean return
	}
	reason := "panicked"
	if err != nil {
		reason = err.Error()
	}
	channel.MarkInstanceDead(key, reason)
	if !panicked { // Guard already journaled the panic
		journal(reason, "", true)
	}
	fmt.Fprintf(stderr, "WARNING: channel %s stopped: %s\n", key, reason)
}

func instanceSinks(ctx context.Context, groups ...[]chanInstance) []pulse.BriefSink {
	var out []pulse.BriefSink
	for _, g := range groups {
		for _, in := range g {
			if in.sink != nil {
				out = append(out, pulse.SinkFunc(func(b pulse.Brief) error {
					made := time.Now()
					return channel.DeliverNotice(ctx, in.key, func() error { return in.sink.Deliver(datedIfLate(b, made, time.Now())) })
				}))
			}
		}
	}
	return out
}

// datedIfLate says in a brief that is sent long after it was made when that was: it
// may be over by now.
func datedIfLate(b pulse.Brief, made, now time.Time) pulse.Brief {
	if now.Sub(made) >= 20*time.Second {
		b.Body = strings.TrimSpace(b.Body + "\n(sent late, this is from " + made.Format("15:04 MST") + ")")
	}
	return b
}
func registerInstances(live map[string]channel.Channel, groups ...[]chanInstance) {
	for _, g := range groups {
		for _, in := range g {
			live[in.key] = in.ch
		}
	}
}
func instanceMatch(keys []string, target string) []string {
	if strings.Contains(target, "#") {
		for _, k := range keys {
			if k == target {
				return []string{target}
			}
		}
		return nil
	}
	var out []string
	for _, k := range keys {
		if base, _, _ := strings.Cut(k, "#"); base == target {
			out = append(out, k)
		}
	}
	return out
}
func liveChannelKeys(live map[string]channel.Channel) []string {
	out := make([]string, 0, len(live))
	for k := range live {
		out = append(out, k)
	}
	return out
}
func briefSink(stdout io.Writer, extra pulse.BriefSink) pulse.BriefSink {
	log := pulse.LogSink{W: stdout}
	if extra == nil {
		return log
	}
	return pulse.MultiSink{log, extra}
}
