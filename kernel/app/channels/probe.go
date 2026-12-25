package channels

// Provenance: SPDX-License-Identifier: MIT kernel/controlplane channel probe helpers
//             (channelAccountProbe, channelProbe, channelProbeMode). Extracted from
//             channels.go during Day 211 god-file refactor (#82). Public API
//             unchanged.

import (
	"github.com/agezt/agezt/kernel/channel"
)

const (
	statusNotConnected = "not_connected" // it goes on trying
	statusStopped      = "stopped"
	statusUndelivered  = "not_delivered" // messages arrive, but the last answer was lost
)

// troubled is the probe of an account that does not work, and says why.
func troubled(p AccountProbe, tr channel.Trouble) AccountProbe {
	p.RoundtripStatus, p.RoundtripReady = statusNotConnected, false
	p.Note = "cannot reach its service; it goes on trying"
	if tr.Stopped {
		p.RoundtripStatus = statusStopped
		p.Note = "stopped; restart the daemon once the cause is gone"
	}
	p.Problem, p.ProblemMS = tr.Reason, tr.Since.UnixMilli()
	if tr.Unsent {
		p.RoundtripStatus = statusUndelivered
		p.Note = "the next answer that is delivered clears this"
		p.Problem = "the last message was not delivered: " + tr.Reason
	}
	return p
}

func channelAccountProbe(m channel.Manifest, configured, live bool) AccountProbe {
	status := "needs_setup"
	note := "required channel settings are missing"
	switch {
	case live:
		status = "ready"
		if m.Duplex {
			note = "live two-way account can receive and send a test reply"
		} else {
			note = "live outbound account can send a test message"
		}
	case configured:
		status = "restart_required"
		note = "configured but not live in this daemon process"
	}
	return AccountProbe{Configured: configured, Live: live, RoundtripStatus: status, RoundtripReady: live, Mode: channelProbeMode(m), Note: note}
}
func channelProbe(m channel.Manifest, accounts []ChannelAccount) ChannelProbe {
	configuredAccounts := 0
	liveAccounts := 0
	ready, trouble := false, ""
	for _, account := range accounts {
		if account.Configured {
			configuredAccounts++
		}
		if account.Live {
			liveAccounts++
		}
		ready = ready || account.Live && account.Probe.Problem == ""
		if account.Probe.Problem != "" && trouble != statusNotConnected {
			trouble = account.Probe.RoundtripStatus
		}
	}
	status := "needs_setup"
	switch {
	case ready:
		status = "ready"
	case trouble != "":
		status = trouble
	case configuredAccounts > 0:
		status = "restart_required"
	}
	return ChannelProbe{Accounts: len(accounts), ConfiguredAccounts: configuredAccounts, LiveAccounts: liveAccounts, RoundtripStatus: status, RoundtripReady: ready, Mode: channelProbeMode(m)}
}
func channelProbeMode(m channel.Manifest) string {
	if m.Duplex {
		return "two_way"
	}
	return "outbound"
}
