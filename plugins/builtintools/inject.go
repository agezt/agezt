// SPDX-License-Identifier: MIT

package builtintools

// Set*-injection specs (Phase 2.2 PR 3): the always-on tools whose
// post-Open dependency injection (SetKernel / SetIndex / SetStore /
// SetRunner) used to be hand-wired through string-keyed downcasts in
// cmd/agezt/main.go, plus code_exec whose ScriptRunner pre-Open hook and
// bus/Conductor wiring lived there too. Each spec's hooks close over the
// concrete instance its OWN Build produced, so no type assertion is ever
// needed and a wrong-name lookup is a compile error, not a
// silently-skipped `if _, ok :=` block.

import (
	"fmt"
	"path/filepath"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/strutil"
	"github.com/agezt/agezt/kernel/contract/toolapi"
	"github.com/agezt/agezt/kernel/contract/toolregapi"
	artifactstool "github.com/agezt/agezt/plugins/tools/artifacts"
	"github.com/agezt/agezt/plugins/tools/codeexec"
	conductortool "github.com/agezt/agezt/plugins/tools/conductor"
	configtool "github.com/agezt/agezt/plugins/tools/config"
	counciltool "github.com/agezt/agezt/plugins/tools/council"
	dbtool "github.com/agezt/agezt/plugins/tools/db"
	research "github.com/agezt/agezt/plugins/tools/research"
)

// specConfig — the agent's window into the Config Center: read/write/register
// settings (same registry + vault as the `agt config` CLI and HTTP routes).
// The live daemon's port is injected after runtime.Open so live-apply fields
// (provider/model) can rebuild the provider in place via Reload() — and so
// agent-scoped writes reach the roster. The tool is a plugin, so it takes the
// contract's port, never the kernel itself.
func specConfig() toolregapi.Spec {
	var ct *configtool.Tool
	return toolregapi.Spec{
		Name: "config",
		Build: func(d toolregapi.BuildDeps) (toolregapi.Built, error) {
			ct = configtool.New(d.BaseDir)
			return toolregapi.Built{Tool: ct, Desc: "config()"}, nil
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Config != nil {
				ct.SetKernel(d.Config)
			}
			return nil
		},
	}
}

// specArtifacts — list/read/delete the files the agent has saved (fetch
// downloads, offloaded tool outputs, inbound images), so a file from one run is
// usable in a later one (M832). A read/list/delete view over the artifact index
// injected after the kernel opens. Always registered.
func specArtifacts() toolregapi.Spec {
	var af *artifactstool.Tool
	return toolregapi.Spec{
		Name: "artifacts",
		Build: func(toolregapi.BuildDeps) (toolregapi.Built, error) {
			af = artifactstool.New()
			return toolregapi.Built{Tool: af, Desc: "artifacts(list/read/delete)"}, nil
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Artifacts != nil {
				af.SetIndex(d.Artifacts)
			}
			return nil
		},
	}
}

// specDB — the Personal Data Lake (M834): agent-built, multi-agent-shared
// structured collections (expenses, tasks, notes, contacts, …) the human can
// also browse in the Data view. The lake is injected after the kernel opens.
// Always registered.
func specDB() toolregapi.Spec {
	var dbt *dbtool.Tool
	return toolregapi.Spec{
		Name: "db",
		Build: func(toolregapi.BuildDeps) (toolregapi.Built, error) {
			dbt = dbtool.New()
			return toolregapi.Built{Tool: dbt, Desc: "db(data-lake)"}, nil
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Lake != nil {
				dbt.SetStore(d.Lake)
			}
			return nil
		},
	}
}

// specCouncil — the Council of Elders (M837): convene a multi-model panel for a
// hard decision and get a reconciled consensus. The kernel is injected after
// Open as the deliberation runner. Always registered.
func specCouncil() toolregapi.Spec {
	var ct *counciltool.Tool
	return toolregapi.Spec{
		Name: "council",
		Build: func(toolregapi.BuildDeps) (toolregapi.Built, error) {
			ct = counciltool.New()
			return toolregapi.Built{Tool: ct, Desc: "council(consensus panel)"}, nil
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Reasoning != nil {
				ct.SetRunner(d.Reasoning)
			}
			return nil
		},
	}
}

// specConductor — the Conductor (M997): an asymmetric, verify-driven panel
// (Thinker/Worker/Verifier) that runs the worker's code and loops until it
// passes. The kernel is injected after Open as the orchestration runner (the
// code-exec backend is wired by specCodeExec's Configure). Always registered.
func specConductor() toolregapi.Spec {
	var cond *conductortool.Tool
	return toolregapi.Spec{
		Name: "conductor",
		Build: func(toolregapi.BuildDeps) (toolregapi.Built, error) {
			cond = conductortool.New()
			return toolregapi.Built{Tool: cond, Desc: "conductor(verify-driven panel)"}, nil
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Reasoning != nil {
				cond.SetRunner(d.Reasoning)
			}
			return nil
		},
	}
}

// specResearch — the deep-research harness (M1001): decompose a question,
// gather independent web sources via web_search + browser.read, and synthesize
// a citation-grounded report. The kernel is injected after Open as the harness
// runner. Always registered; the underlying searches/fetches are each gated by
// their own capability inside RunTool.
func specResearch() toolregapi.Spec {
	var rt *research.Tool
	return toolregapi.Spec{
		Name: "research",
		Build: func(toolregapi.BuildDeps) (toolregapi.Built, error) {
			rt = research.New()
			return toolregapi.Built{Tool: rt, Desc: "research(deep-research harness)"}, nil
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Reasoning != nil {
				rt.SetRunner(d.Reasoning)
			}
			return nil
		},
	}
}

// specCodeExec — the agent writes & runs Python/JS/TS in a sandboxed workspace
// under <baseDir>/sandbox (M683). Routed through the same warden as shell, with
// a scrubbed env (no secrets), per-call ephemeral dirs (or named persistent
// projects), and resource caps. Registered when at least one runtime is
// present, UNLESS AGEZT_SANDBOX=off. Network is on by default;
// AGEZT_SANDBOX_NO_NET=1 forces it off.
//
// Lifecycle hooks (all close over the concrete instance, and only run when
// Build actually registered the tool):
//   - PreOpen: the script-tool forge (M794) executes forged tools through the
//     same sandbox — cfg.ScriptRunner is set before runtime.Open so the forge
//     is live from the first run. Without the sandbox the forge reports itself
//     unavailable.
//   - Configure: the artifact index (scripts export durable files under
//     .agezt-artifacts/), the bus (each run journals a code.executed event,
//     M683), and the Conductor's Verifier backend (M997) — nil-safe on the
//     kernel side: when code_exec is absent the Verifier falls back to LLM
//     critique.
func specCodeExec() toolregapi.Spec {
	var ce *codeexec.Tool
	return toolregapi.Spec{
		Name: "code_exec",
		Build: func(d toolregapi.BuildDeps) (toolregapi.Built, error) {
			if strings.EqualFold(strings.TrimSpace(d.Get(brand.EnvPrefix+"SANDBOX")), "off") {
				return toolregapi.Built{}, nil
			}
			rt := codeexec.DetectRuntimes()
			if len(rt) == 0 {
				return toolregapi.Built{}, nil
			}
			netOn := !strutil.IsOn(d.Get(brand.EnvPrefix + "SANDBOX_NO_NET"))
			ce = codeexec.NewWithWarden(d.Warden, filepath.Join(d.BaseDir, "sandbox"), rt, netOn)
			ce.Workspace = d.WorkspaceRoot
			netTag := "net=on"
			if !netOn {
				netTag = "net=off"
			}
			desc := fmt.Sprintf("code_exec(langs=%s, %s)", strings.Join(ce.Languages(), "/"), netTag)
			return toolregapi.Built{Tool: ce, Desc: desc}, nil
		},
		PreOpen: func(_ toolapi.Tool, cfg toolregapi.Config) {
			cfg.SetScriptRunner(ce)
		},
		Configure: func(_ toolapi.Tool, d toolregapi.KernelDeps) error {
			if d.Artifacts != nil {
				ce.SetIndex(d.Artifacts)
			}
			if d.Bus != nil {
				ce.Bind(d.Bus)
			}
			installExecutor(ce, d)
			return nil
		},
	}
}

// installExecutor hands the code_exec tool to the registry's row so the
// Verifier can run a worker's code (W3.39g).
//
// The row is a plain closure — a function value names no type — so the
// registry can carry it without naming the kernel.
//
// A nil tool is refused on purpose: a nil *codeexec.Tool handed to an
// interface parameter is a NON-NIL interface, so the Verifier would believe
// it can execute code and then call into a tool that is not there.
func installExecutor(ce *codeexec.Tool, d toolregapi.KernelDeps) {
	if ce == nil || d.ConductorExec == nil {
		return
	}
	d.ConductorExec(ce)
}
