// SPDX-License-Identifier: MIT

package health

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/journal"
	"github.com/agezt/agezt/kernel/meshctx"
)

// sources lists the reads in the order their checks are shown.
func (s *Service) sources(call Caller) []source {
	recent := map[string]any{"since_ms": float64(window.Milliseconds())}
	one := func(op string, args map[string]any, check func(map[string]any) Check, name string) source {
		return source{[]string{name}, func(ctx context.Context) ([]Check, error) {
			res, err := call(ctx, op, args)
			if err != nil {
				return nil, err
			}
			return []Check{check(res)}, nil
		}}
	}
	return []source{
		{[]string{"model provider", "model readiness"}, func(ctx context.Context) ([]Check, error) {
			status, err := call(ctx, opapi.Status, nil)
			if err != nil {
				return nil, err
			}
			return []Check{checkProvider(s.ports.HasProvider()), checkModelReadiness(status, s.ports.ModelWarnings)}, nil
		}},
		{[]string{"halt state", "tools", "network exposure", "aws creds"}, func(ctx context.Context) ([]Check, error) {
			status, err := call(ctx, opapi.Status, nil)
			if err != nil {
				return nil, err
			}
			return []Check{checkHalt(status), checkTools(status), checkExposure(status), checkCredentials(status)}, nil
		}},
		{[]string{"browser"}, func(ctx context.Context) ([]Check, error) {
			if !strutil.IsOn(os.Getenv(brand.EnvPrefix + "BROWSER_ACTIONS")) {
				return nil, nil
			}
			res, err := call(ctx, opapi.ToolList, nil)
			if err != nil {
				return nil, err
			}
			return []Check{checkBrowser(res)}, nil
		}},
		{[]string{"channels"}, func(ctx context.Context) ([]Check, error) {
			status, err := call(ctx, opapi.Status, nil)
			if err != nil {
				return nil, err
			}
			list, err := call(ctx, opapi.ChannelList, nil)
			if err != nil {
				return nil, err
			}
			return []Check{checkChannels(status, list)}, nil
		}},
		{[]string{"plugins that did not start"}, func(ctx context.Context) ([]Check, error) {
			res, err := call(ctx, opapi.PluginList, nil)
			if err != nil {
				return nil, err
			}
			return pluginChecks(res), nil
		}},
		{[]string{"damaged files"}, func(context.Context) ([]Check, error) { return damagedFilesCheck(s.ports.Home), nil }},
		one(opapi.WardenStats, recent, sandboxCheck, "sandbox (warden)"),
		{[]string{"runs", "netguard"}, s.events},
		one(opapi.ProviderStats, recent, providerCheckFromStats, "provider routing"),
		one(opapi.ApprovalsStats, recent, approvalsCheckFromStats, "approvals (HITL)"),
		one(opapi.Budget, nil, budgetCheckFromBudget, "budget"),
		one(opapi.CatalogList, nil, func(res map[string]any) Check {
			return catalogCheckFromSync(text(res["api_synced_at"]), time.Now())
		}, "catalog freshness"),
		one(opapi.WebhookStats, recent, webhookCheckFromStats, "webhooks"),
		{[]string{"schedules"}, func(ctx context.Context) ([]Check, error) {
			res, err := call(ctx, opapi.ScheduleList, nil)
			if err != nil {
				return nil, err
			}
			status, err := call(ctx, opapi.Status, nil)
			if err != nil {
				return nil, err
			}
			return []Check{schedulesCheckFromList(res, status)}, nil
		}},
		one(opapi.StandingList, nil, standingCheckFromList, "standing"),
		one(opapi.ReaperScan, nil, agentHealthCheckFromScan, "agents"),
		{[]string{"guardian noise"}, func(context.Context) ([]Check, error) {
			rows, err := asRow(s.ports.Profiles())
			if err != nil {
				return nil, err
			}
			return []Check{guardianNoiseCheckFromList(map[string]any{"profiles": rows})}, nil
		}},
		one(opapi.DiskStats, nil, diskCheckFromStats, "disk"),
		one(opapi.RateLimitStats, recent, rateLimitCheckFromStats, "ratelimit"),
		{[]string{"mesh"}, func(ctx context.Context) ([]Check, error) {
			res, err := call(ctx, opapi.NodeRegistry, nil)
			if err != nil {
				return nil, err
			}
			checks := meshChecks(res)
			if _, raw, _ := meshctx.MaxHopsConfig(); raw != "" {
				checks = append(checks, checkMeshHopLimit())
			}
			return checks, nil
		}},
	}
}

// events reads how the latest runs ended, and the refusals of the egress guard and of
// the delegation loop guard.
func (s *Service) events(context.Context) ([]Check, error) {
	type refusal struct {
		seq   int64
		block map[string]any
	}
	var refusals []refusal
	var ends []runEnd
	loops := 0
	since := time.Now().Add(-window).UnixMilli()
	if s.ports.Journal == nil {
		return nil, errors.New("journal unavailable")
	}
	reader := s.ports.Journal()
	if reader == nil {
		return nil, errors.New("journal unavailable")
	}
	err := journal.RangeSince(reader, since, func(e *event.Event) error {
		var p map[string]any
		_ = json.Unmarshal(e.Payload, &p)
		switch e.Kind {
		case event.KindMeshLoopRefused:
			loops++
		case event.KindNetguardBlocked:
			refusals = append(refusals, refusal{e.Seq, p})
		case event.KindTaskCompleted:
			ends = append(ends, runEnd{seq: e.Seq})
		case event.KindTaskFailed:
			// A run that someone stopped says nothing about the daemon.
			if text(p["reason"]) != "canceled" {
				ends = append(ends, runEnd{e.Seq, true, text(p["error"])})
			}
		}
		return nil
	}, event.KindNetguardBlocked, event.KindMeshLoopRefused, event.KindTaskCompleted, event.KindTaskFailed)
	if err != nil {
		return nil, err
	}
	slices.SortFunc(refusals, func(a, b refusal) int { return cmp.Compare(b.seq, a.seq) })
	blocks := make([]any, len(refusals))
	for i, r := range refusals {
		blocks[i] = r.block
	}
	checks := []Check{runsCheck(ends), netguardCheck(blocks)}
	if loops > 0 {
		checks = append(checks, meshLoopCheck(loops))
	}
	return checks, nil
}

// count writes a number with what it counts: "1 run", "3 runs".
func count(n int64, noun string) string {
	if n != 1 {
		noun += "s"
	}
	return strconv.FormatInt(n, 10) + " " + noun
}

// num reads a JSON number, 0 for anything else.
func num(v any) int64 {
	switch n := v.(type) {
	case float64:
		return int64(n)
	case int64:
		return n
	case int:
		return int64(n)
	}
	return 0
}

func text(v any) string {
	s, _ := v.(string)
	return strings.TrimSpace(s)
}

func list(v any) []any {
	l, _ := v.([]any)
	return l
}
