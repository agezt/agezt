// SPDX-License-Identifier: MIT

package main

// Provenance: Command agezt is the Agezt kernel/daemon binary. Subcommands: agezt
//             run the daemon (default; foreground) agezt daemon same as bare
//             invocation, explicit agezt version print version agezt help usage The
//             daemon hosts the kernel runtime (journal + state + bus + agent loop +
//             in-process plugins) and the control plane (TCP localhost + token).
//             `agt` is a thin client over the control plane. Provider selection is
//             configured through the Web UI / Config Center and encrypted credential
//             vault. A fresh daemon starts unconfigured, serves the Setup screen,
//             and only needs a provider key/model before LLM runs can execute. This
//             file holds the entry points (main + run + printHelp) + runDaemon +
//             drainWait + defaultChannelHistory + channelHistoryLimit. The 60+
//             helper functions runDaemon calls live in main_channels.go,
//             main_overlay.go, main_standing.go, main_cadence.go, and main_pulse.go.
//             Split from main.go during Day 211 god-file refactor (#43). Public API
//             unchanged.

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/agezt/agezt/cmd/agezt/internal/daemonconfig"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/paths"
	"github.com/agezt/agezt/kernel/agentgw"
	"github.com/agezt/agezt/kernel/app/binding"
	"github.com/agezt/agezt/kernel/app/overseer"
	"github.com/agezt/agezt/kernel/cadence"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/contract/boardapi"
	"github.com/agezt/agezt/kernel/contract/memoryapi"
	"github.com/agezt/agezt/kernel/contract/toolregapi"
	"github.com/agezt/agezt/kernel/controlplane"
	"github.com/agezt/agezt/kernel/creds"
	"github.com/agezt/agezt/kernel/edict"
	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/market"
	"github.com/agezt/agezt/kernel/modules/agents/selfrepair"
	"github.com/agezt/agezt/kernel/modules/extensions/toolbox"
	"github.com/agezt/agezt/kernel/modules/providers/boot"
	"github.com/agezt/agezt/kernel/modules/providers/catalog"
	"github.com/agezt/agezt/kernel/modules/runs/agent"
	"github.com/agezt/agezt/kernel/modules/skills/skill"
	"github.com/agezt/agezt/kernel/modules/workflows/workflow"
	"github.com/agezt/agezt/kernel/platform/channelwire"
	"github.com/agezt/agezt/kernel/pulse"
	"github.com/agezt/agezt/kernel/redact"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/standing"
	"github.com/agezt/agezt/kernel/tenant"
	"github.com/agezt/agezt/kernel/update"
	"github.com/agezt/agezt/kernel/warden"
	"github.com/agezt/agezt/plugins/builtinchannels"
	"github.com/agezt/agezt/plugins/builtintools"
	"github.com/agezt/agezt/plugins/providers/embed"
	"github.com/agezt/agezt/plugins/providers/image"
	"github.com/agezt/agezt/plugins/providers/rerank"
	"github.com/agezt/agezt/plugins/providers/voice"
	"github.com/agezt/agezt/plugins/tools/codeexec"
)

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

func run(args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		return runDaemon(stdout, stderr, false)
	}
	switch args[0] {
	case "-v", "--version", "version":
		fmt.Fprintf(stdout, "%s %s (protocol v%d)\n", brand.Binary, brand.Version, brand.ProtocolVersion)
		return 0
	case "-h", "--help", "help":
		printHelp(stdout)
		return 0
	case "daemon":
		return runDaemon(stdout, stderr, len(args) > 1 && args[1] == "--verbose")
	case "--verbose":
		return runDaemon(stdout, stderr, true)
	case "watchdog":
		return runWatchdog(stdout, stderr)
	case "update":
		return runUpdate(stdout, stderr)
	default:
		fmt.Fprintf(stderr, "%s: unknown command %q\n", brand.Binary, args[0])
		printHelp(stderr)
		return 2
	}
}

func printHelp(w io.Writer) {
	fmt.Fprintf(w, "usage: %s [command]\n", brand.Binary)
	fmt.Fprintf(w, "\n")
	fmt.Fprintf(w, "Commands:\n")
	fmt.Fprintf(w, "  (none)    run the daemon (default)\n")
	fmt.Fprintf(w, "  daemon    run the daemon, explicit\n")
	fmt.Fprintf(w, "  --verbose run the daemon and print the state of every setting\n")
	fmt.Fprintf(w, "  watchdog  supervise the daemon, restarting it if it exits (self-healing)\n")
	fmt.Fprintf(w, "  update    update from the daemon's own source (AGEZT_UPDATE_*); most people want: %s update\n", brand.CLI)
	fmt.Fprintf(w, "  version   show version and exit\n")
	fmt.Fprintf(w, "  help      show this help\n")
	fmt.Fprintf(w, "\n")
	fmt.Fprintf(w, "Environment:\n")
	fmt.Fprintf(w, "  %sHOME             base directory (default: ~/%s)\n", brand.EnvPrefix, brand.ConfigDir)
	fmt.Fprintf(w, "  ANTHROPIC_API_KEY    required to enable the Anthropic provider\n")
	fmt.Fprintf(w, "  %sPROVIDER         catalog provider id to use; unset = unconfigured (set one in Setup)\n", brand.EnvPrefix)
	fmt.Fprintf(w, "  %sMODEL            model id for runs; unset = resolved from routing/fallback chain (no built-in default)\n", brand.EnvPrefix)
	fmt.Fprintf(w, "  %sSYSTEM_PROMPT    system prompt for every run (optional)\n", brand.EnvPrefix)
}

// runUpdate checks for updates and optionally applies them. When called with no
// arguments it performs a check; `agezt update --apply` triggers a drain-and-swap.
// runUpdate → boot_ops.go

// homeWait is how long a start waits for the last daemon to end.
const homeWait = time.Minute

func runDaemon(stdout, stderr io.Writer, verbose bool) int {
	// Honor a cgroup CPU quota (container `--cpus`, constrained host) by lowering
	// GOMAXPROCS to match — the Go runtime is not cgroup-aware and would otherwise
	// over-schedule against a fraction of a core (SPEC-11 §4). No-op off Linux,
	// when no quota is set, or when GOMAXPROCS is explicit.
	if note := applyAutoMaxProcs(); note != "" {
		fmt.Fprintf(stdout, "%s: %s\n", brand.Binary, note)
	}

	baseDir, err := paths.BaseDir()
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", brand.Binary, err)
		return 1
	}

	// Single-instance guard: a second daemon on the same base dir would
	// overwrite the control-plane addr/token files and split clients across
	// two kernels writing the same journal — `agt` would silently reach
	// whichever started last. Refuse if a live daemon already answers.
	// AGEZT_FORCE_START=1 overrides (e.g. to reclaim after a confirmed crash).
	// (Deliberately NOT in daemonconfig.Load: this read happens before
	// injectConfig bridges the config store/vault into the env.)
	if addr, alive := controlplane.ProbeExisting(baseDir); alive {
		if strings.TrimSpace(os.Getenv(brand.EnvPrefix+"FORCE_START")) != "1" {
			fmt.Fprintf(stderr, "%s: a daemon is already running at %s (base dir %s)\n", brand.Binary, addr, baseDir)
			fmt.Fprintf(stderr, "Hint: stop it with `%s shutdown`, or set %sFORCE_START=1 to override.\n", brand.CLI, brand.EnvPrefix)
			return 1
		}
		fmt.Fprintf(stderr, "%s: warning: %sFORCE_START=1 — starting despite a live daemon at %s\n", brand.Binary, brand.EnvPrefix, addr)
	}
	// One that was told to stop no longer answers, but still writes its last events. Two
	// that write one journal would damage it.
	unlockHome, err := controlplane.LockHome(baseDir, 0)
	if errors.Is(err, controlplane.ErrHomeInUse) && strings.TrimSpace(os.Getenv(brand.EnvPrefix+"FORCE_START")) != "1" {
		fmt.Fprintf(stdout, "%s: waiting for the one that is stopping...\n", brand.Binary)
		unlockHome, err = controlplane.LockHome(baseDir, homeWait)
	}
	switch {
	case err == nil:
		defer unlockHome()
	case errors.Is(err, controlplane.ErrHomeInUse) && strings.TrimSpace(os.Getenv(brand.EnvPrefix+"FORCE_START")) != "1":
		fmt.Fprintf(stderr, "%s: another %s still uses %s, and does not answer. End its process, then start again.\n", brand.Binary, brand.Binary, baseDir)
		return 1
	default: // forced, or a disk without locks
		fmt.Fprintf(stderr, "%s: warning: %s is not locked against a second %s: %v\n", brand.Binary, baseDir, brand.Binary, err)
	}

	// Load catalog once; share with boot.Boot + runtime.Config so
	// the daemon and the kernel see the same snapshot. An empty catalog
	// on disk is fine: provider selection falls through to the unconfigured
	// sentinel and surfaces a hint in the banner.
	catStore := catalog.NewStore(filepath.Join(baseDir, "catalog"))
	// Validate the catalog file loads; the value is reloaded post-seed (below),
	// so only the error matters here.
	if err := loadCatalog(catStore, stderr); err != nil {
		sayStartFailed(stderr, "catalog load: ", err)
		return 1
	}
	// Load credentials vault (M1.o). Missing file is a valid first-run
	// state — operators can still rely on env vars. Vault entries take
	// precedence over env in the chained lookup below, so `export FOO=...`
	// can temporarily override a vaulted value in a shell session.
	credStore := creds.NewStore(baseDir)
	if err := credStore.Load(); err != nil {
		sayStartFailed(stderr, "", err)
		return 1
	}
	// Machine-bound at-rest encryption (M934): a plaintext vault left over from
	// earlier versions is upgraded in place on boot — every stored key becomes
	// an AES-256-GCM envelope keyed to this machine+user, so a creds.json that
	// leaves the machine (backup, cloud sync, accidental commit) doesn't leak.
	// AGEZT_VAULT_AUTOENCRYPT=off opts out; AGEZT_VAULT_PASSPHRASE still wins.
	credsUpgraded := false
	if up, uerr := credStore.EncryptInPlace(); uerr != nil {
		fmt.Fprintf(stderr, "%s: creds encrypt-in-place: %v (continuing with the plaintext vault)\n", brand.Binary, uerr)
	} else {
		credsUpgraded = up
	}

	// What a person needs at the start is where the console is and what is wrong.
	// The state of every setting is one flag away.
	details := io.Discard
	if verbose {
		details = stdout
	}

	// Config Center bridge (M693): inject the config store + AGEZT_* vault secrets
	// into the process environment so the existing os.Getenv consumers (provider,
	// channels, interfaces) read operator edits unchanged. The real environment
	// wins; the store/vault only fill gaps. Must run BEFORE boot.Boot +
	// channel construction read the env. configPinned (schema vars set in the real env) is
	// handed to the control plane so the Config Center can show them read-only.
	configPinned, err := injectConfig(baseDir, credStore, details)
	if err != nil {
		sayStartFailed(stderr, "", err)
		return 1
	}

	// Typed boot config (Phase 2.5): one Load call parses every post-inject
	// AGEZT_* boot setting — parse shapes, defaults, warn-and-degrade messages,
	// and the historically-fatal cases (which surface here as an error with the
	// same wording and exit). MUST run after injectConfig so the reads see
	// operator edits from the Config Center store + vault. Reads that must stay
	// live at call time (COUNCIL_MEMBERS, DRAIN_TIMEOUT, the tenant lazy-open's
	// EDICT_DURABLE) or that happen pre-inject (FORCE_START) stay inline —
	// see the daemonconfig package comment.
	dcfg, derr := daemonconfig.Load(nil, stderr)
	if derr != nil {
		fmt.Fprintf(stderr, "%s: %v\n", brand.Binary, derr)
		sayWhereSet(stderr, baseDir, derr)
		return 1
	}

	// Make ChatGPT ("Sign in with ChatGPT") discoverable in Models; it only
	// registers as a live provider once the operator signs in. When signed in
	// this also refreshes the served model ids from the backend, so the entry
	// tracks OpenAI's Codex model cadence instead of freezing at first boot.
	boot.SeedChatGPTCatalog(catStore, baseDir, providerPorts())
	cat, _ := catStore.Load()

	// Credential resolution chain (M1.dd):
	//   1. agezt vault (M1.w) — provider-scoped keys first; legacy bare vault
	//      keys only when that env name is unique in the catalog
	//   2. process env — `export FOO=...` stays globally visible
	//   3. ~/.aws/credentials + ~/.aws/config (AWS_PROFILE-aware)
	//   4. EC2 IMDSv2 — instance-role credentials, refreshed on expiry
	// The AWS-specific stages (3-4) answer ONLY the AWS_* names they
	// know about; every other name falls through. Operators on a
	// non-EC2 host pay only a brief, neg-cached IMDS timeout on the
	// first lookup (then nothing for 30s) — the chain remains fast.
	credLookup, awsChainDesc := buildAWSCredChain(catalogScopedVaultLookup(cat, credStore.Lookup))
	credCount := len(credStore.Names())
	atRest := "plaintext (set " + creds.PassphraseEnvVar + ", or unset " + creds.AutoEncryptEnvVar + " on a host with a machine id)"
	switch {
	case credStore.IsEncrypted():
		atRest = "encrypted (AES-256-GCM"
		if credsUpgraded {
			atRest += "; auto-upgraded this boot"
		}
		atRest += ")"
	case credCount == 0 && creds.MachinePassphrase() != "":
		atRest = "empty (will encrypt machine-bound on first save)"
	}
	credDesc := fmt.Sprintf("vault entries=%d at %s — at-rest: %s — %s", credCount, credStore.Path, atRest, awsChainDesc)

	bootRes, err := boot.Boot(bootDeps(cat, credLookup, baseDir, stderr))
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", brand.Binary, err)
		sayWhereSet(stderr, baseDir, derr)
		return 1
	}
	gov, govDesc, model := bootRes.Governor, bootRes.Desc, bootRes.Model

	// Warden is constructed before the kernel so tools that close over
	// it (shell) can be built before runtime.Open. Bus is attached
	// post-Open via SetBus, same pattern as the Governor.
	wardOpts, wardBackendDesc := wardenOptionsFromEnv()
	ward := warden.NewWithOptions(nil, wardOpts)
	wardDesc := fmt.Sprintf("requested=namespace, effective=%s (M1.c facade; downgrades journaled)%s",
		ward.EffectiveProfile(warden.ProfileNamespace), wardBackendDesc)

	// Edict policy mode: AGEZT_APPROVAL_MODE=allow|deny|prompt
	// (M1.a default: allow; M1.d adds prompt for live HITL).
	// AGEZT_POLICY_PROFILE=guarded starts from levels that ask before risky
	// capabilities; unset keeps the allow-by-default posture. ALLOW_ALL below is
	// the louder switch and wins.
	policy := selectBootPolicy(dcfg.Policy.Guarded && !dcfg.Policy.AllowAll)
	askPolicyDesc := policy.askDesc
	// Operator-extensible hard-deny rules (M17): AGEZT_EDICT_DENY appends
	// site-specific rules to the built-in set (e.g. "git push;shell:/etc/shadow").
	// Parsed (and rejected when malformed) by daemonconfig.Load above.
	hardDeny := edict.DefaultHardDeny()
	if extra := dcfg.Policy.EdictDeny; len(extra) > 0 {
		hardDeny = append(hardDeny, extra...)
		askPolicyDesc += fmt.Sprintf("; +%d operator deny rule(s)", len(extra))
	}
	edictOpts := edict.Options{AskPolicy: policy.ask, HardDeny: hardDeny, Guarded: policy.guarded}
	// Master permissive switch (M611): AGEZT_ALLOW_ALL=1 sets EVERY governed
	// capability to L4 (allow) so nothing is denied or prompts — a single-operator
	// dev convenience ("default everything allowed, restrict later"). The built-in
	// catastrophe hard-deny rails (fork-bomb, dd-to-raw-device) deliberately stay,
	// since they guard against self-destruction rather than gate normal tools, and
	// are no-ops on Windows anyway. Loud banner so this is never silent.
	permissive := dcfg.Policy.AllowAll
	if permissive {
		lv := make(map[edict.Capability]edict.TrustLevel, len(edict.AllCapabilities()))
		for _, c := range edict.AllCapabilities() {
			lv[c] = edict.LevelAllow
		}
		edictOpts.Levels = lv
		edictOpts.UnknownAllow = true // also allow capabilities not in the known set (M613)
		askPolicyDesc += "; ALLOW_ALL (every capability L4)"
		fmt.Fprintln(stderr, "WARNING: AGEZT_ALLOW_ALL=1 — every capability is set to allow (L4). Not for production; restrict via the Policy view or unset to restore defaults.")
	}
	edictEng := edict.New(edictOpts)

	// Register the built-in channel manifests (Telegram, WhatsApp, …) BEFORE
	// anything reads the channel registry: notifyTargets just below derives its
	// env names from the manifests, the Channels wizard lists them, and
	// collectChannels() derives `agt status`'s configured-channel view from the
	// registry, so it must be populated by the time collectChannels() feeds
	// Deps.Channels at server construction below.
	// (This call used to sit further down, nested inside an
	// `if k.Forge() != nil` block — pure registration has no business being
	// conditional on the Forge.)
	builtinchannels.RegisterAll()

	// Derive the proactive-messaging targets (`notify`/`send_media`, M143)
	// BEFORE buildTools: the registry specs gate themselves on this map
	// (empty ⇒ not registered), so the tool map is complete before the kernel
	// (and its HTTP servers / channels) start and is never written while the
	// agent loop reads it (a fatal concurrent-map race otherwise). The sender
	// needs the live channels (built after the kernel), so the tools are built
	// unbound and wired later by toolSet.ConfigureLate. Env names come from
	// each kind's manifest (RequiredEnv + AllowlistEnv, Phase 2.1 PR 8): a
	// channel kind contributes targets only when its required env AND a
	// non-empty allowlist are set, so a half-configured channel never
	// advertises a tool that can't send. The kind list stays deliberately
	// restricted to the three chat channels the notify/send_media/briefing
	// surface has always targeted.
	notifyTargets := map[string][]string{}
	for _, kind := range []string{"telegram", "slack", "discord"} {
		m, ok := channel.LookupManifest(kind)
		if !ok || m.AllowlistEnv == "" {
			continue
		}
		configured := len(m.RequiredEnv) > 0
		for _, env := range m.RequiredEnv {
			if strings.TrimSpace(os.Getenv(env)) == "" {
				configured = false
				break
			}
		}
		if !configured {
			continue
		}
		if ids := splitNonEmpty(os.Getenv(m.AllowlistEnv)); len(ids) > 0 {
			notifyTargets[kind] = ids
		}
	}

	tools, toolSet, pluginManifest, pluginToolCaps, toolsDesc, err := buildTools(baseDir, stderr, ward, notifyTargets)
	if err != nil {
		fmt.Fprintf(stderr, "%s: %v\n", brand.Binary, err)
		sayWhereSet(stderr, baseDir, derr)
		return 1
	}
	// Close plugin children at shutdown. Deferred before the kernel opens, so
	// it runs after the kernel's own Close: in-flight runs finish with their
	// plugin tools still alive.
	defer func() {
		if err := toolSet.Close(); err != nil {
			fmt.Fprintf(stderr, "%s: closing tools: %v\n", brand.Binary, err)
		}
	}()

	// OnReload is invoked by the control plane's `provider_reload`
	// command (and `agt provider reload`). It re-reads the vault,
	// re-runs primary-provider selection against the freshly-reloaded
	// catalog, and atomically swaps the Governor's primary registry
	// entry. Catalog refresh happens inside Kernel.Reload before this
	// closure is invoked, so `cat` here is stale — we re-pull it
	// inside via `k.Catalog()` once the kernel exists.
	//
	// Note that this captures `gov` (the Governor instance), `catStore`,
	// `credStore`, and rebuilds via boot.Reload — the same
	// SelectPrimary → BuildFromCatalog path Boot uses — so the live
	// post-reload registry matches what a fresh boot would have
	// produced for the same on-disk state.
	// Memory-lite (ROADMAP §2.3): on by default. The agent reads recalled
	// records as injected context, can remember/recall/forget via the
	// in-process `memory` tool, and multi-tool runs are auto-distilled into
	// durable facts. Set AGEZT_MEMORY=off to disable the per-run behaviour
	// (the store and `agt memory` CLI stay available either way).
	memOn := dcfg.Knowledge.Memory
	// How many tool calls a run must make before it's worth an auto-distillation
	// pass (M993). Higher = fewer, more meaningful auto-memories — simple/short
	// runs no longer each spawn distilled notes. Default 6 (was 4); override with
	// AGEZT_MEMORY_DISTILL_MIN_TOOLS (0 or negative falls back to the default).
	distillMinTools := dcfg.Knowledge.MemoryDistillMinTools
	// Operator profile (M1000): learn who the operator is and inject it into every
	// run. Requires memory; default on, AGEZT_USER_PROFILE=off disables both the
	// injection and the daily auto-synthesis.
	profileOn := dcfg.Knowledge.UserProfile
	// Taste overlay: inject curated "what good looks like" exemplars into runs.
	// Default on; AGEZT_TASTE_INJECT=off disables the injection (the store and
	// `agt taste` CLI stay live regardless).
	tasteOn := dcfg.Knowledge.TasteInject
	// World-model per-run behaviour (entity injection + the `world` tool).
	// The graph store and `agt world` CLI always work; this only gates the
	// in-run wiring. AGEZT_WORLDMODEL=off disables it.
	worldOn := dcfg.Knowledge.WorldModel
	// Forge / skills (SPEC-05 §4-5). Active skills inject into runs and Forge
	// proposes drafts after complex tasks. Store + `agt skill` CLI stay live
	// regardless. AGEZT_SKILLS=off disables injection; AGEZT_FORGE=off
	// disables post-run proposal.
	skillOn := dcfg.Knowledge.Skills
	forgeOn := dcfg.Knowledge.Forge
	// Host-environment preamble (M609): on by default — the model needs to know
	// its OS/shell/workspace to act correctly (esp. on Windows). AGEZT_ENV_INJECT=off
	// disables it for operators who pin everything via a custom system prompt.
	envInjectOn := dcfg.Misc.EnvInject
	// Durable run resume (M1002): on by default (default-allow posture). A root
	// run's dispatch context + conversation snapshot are persisted so a restart
	// — stop/start, self-update, or hard kill — re-dispatches the run instead of
	// abandoning it. AGEZT_RESUME=off restores the historical cancel-and-drop;
	// AGEZT_RESUME_SNAPSHOT_MAX_BYTES caps a serialized ticket.
	resumeOn := dcfg.Lifecycle.Resume
	resumeSnapshotMaxBytes := dcfg.Lifecycle.ResumeSnapshotMaxBytes
	// Multi-agent delegation (P6-MULTI-01): the `delegate` tool lets a lead
	// agent spawn bounded sub-agents (AGEZT_SUBAGENT / _DEPTH / _FANOUT /
	// _SPEND_CAP / _MAX_TOTAL — defaults, rails, and the M843 deep-delegation
	// tree bound live in daemonconfig.Load).
	subAgentOn := dcfg.SubAgents.Enabled
	subAgentDepth := dcfg.SubAgents.Depth
	subAgentFanout := dcfg.SubAgents.Fanout
	subAgentSpendCap := dcfg.SubAgents.SpendCapMicrocents
	subAgentTotal := dcfg.SubAgents.MaxTotal

	// Artifact offload threshold (SPEC-04 §3.6) + context budget caps
	// (SPEC-04 §3 / SPEC-10 §3 / M395 / M398): parsed (with their
	// warn-and-degrade messages) by daemonconfig.Load.
	artifactThreshold := dcfg.Context.ArtifactThreshold
	contextBudget := dcfg.Context.Budget
	contextBudgetAuto := dcfg.Context.BudgetAuto
	contextProtectFirst := dcfg.Context.ProtectFirst
	contextSummarize := dcfg.Context.Summarize

	// Run-safety guards: observation deltas, epistemic/intent HITL gating, and
	// the prompt-injection guard posture (raw value parsed here — unset/unknown
	// means warn mode; "on"/"block" → HITL approval; "off"/"0" → no active
	// intervention).
	observationDeltas := dcfg.Guards.ObservationDeltas
	epistemicEscalation := dcfg.Guards.EpistemicEscalation
	intentRegretGating := dcfg.Guards.IntentRegretGating
	promptInjectionMode := kernelruntime.ParsePromptInjectionMode(dcfg.Guards.PromptInjectionGuard)
	autoPromoteScriptTools := dcfg.Misc.ToolforgeAutoPromote
	disableHeuristicBypass := dcfg.Guards.DisableHeuristicBypass

	// AGEZT_SKILL_SHADOWEVAL=on judges the shadow skills relevant to a completed
	// run against what actually happened (SPEC-05 §5.2). Off by default — it spends
	// extra provider calls per run, so the operator opts in.
	shadowEval := dcfg.Knowledge.SkillShadowEval

	// Provider embeddings for memory recall (M901, DECISIONS C5 opt-in): when
	// AGEZT_EMBED_URL + AGEZT_EMBED_MODEL are both set, recall ranks by TRUE
	// semantic similarity from an OpenAI-compatible /v1/embeddings endpoint —
	// a local Ollama ("http://localhost:11434" + nomic-embed-text, zero cost,
	// no key) or a hosted API (api.openai.com/v1 + text-embedding-3-small +
	// AGEZT_EMBED_KEY). Unset (default) keeps the local feature-hash embedder.
	// Recall falls back to local on any embedder failure, so a wrong URL
	// degrades quality, never availability.
	var memEmbedder memoryapi.Embedder
	if ec := dcfg.Sidecars.Embed; ec.Enabled() {
		memEmbedder = embed.New(ec.URL, ec.Model, ec.Key)
	}

	// Voice adapter (STT + TTS) over an OpenAI-compatible endpoint, same shape as
	// the embeddings adapter. Each half is independent: set AGEZT_STT_URL +
	// AGEZT_STT_MODEL to let agents transcribe inbound audio, and/or AGEZT_TTS_URL
	// + AGEZT_TTS_MODEL to let them synthesize spoken replies. Local (faster-
	// whisper / Kokoro behind an OpenAI shim) or hosted (api.openai.com/v1 +
	// AGEZT_STT_KEY / AGEZT_TTS_KEY). Unset → no voice tool is registered.
	// AGEZT_STT_PROVIDER / AGEZT_TTS_PROVIDER pick the wire dialect (default
	// "openai", any OpenAI-compatible endpoint). Native providers — ElevenLabs,
	// Deepgram, Cartesia — speak their own shapes and supply their own default
	// base URL, so a URL is optional for them. Boot-resilient: a misconfigured
	// half warns and disables itself rather than failing the daemon.
	voiceAdapter := &voice.Adapter{}
	if sc := dcfg.Sidecars.STT; sc.Attempt {
		if sttClient, err := voice.NewSTT(sc.Provider, voice.Config{BaseURL: sc.URL, Model: sc.Model, APIKey: sc.Key}); err != nil {
			fmt.Fprintf(stderr, "%s: transcription disabled: %v\n", brand.Binary, err)
		} else {
			voiceAdapter.STT = sttClient
		}
	}
	if tc := dcfg.Sidecars.TTS; tc.Attempt {
		if ttsClient, err := voice.NewTTS(tc.Provider, voice.Config{BaseURL: tc.URL, Model: tc.Model, Voice: tc.Voice, APIKey: tc.Key}); err != nil {
			fmt.Fprintf(stderr, "%s: synthesis disabled: %v\n", brand.Binary, err)
		} else {
			voiceAdapter.TTS = ttsClient
		}
	}
	var voiceCfg kernelruntime.Voice
	if voiceAdapter.HasSTT() || voiceAdapter.HasTTS() {
		voiceCfg = voiceAdapter // typed-nil avoidance: only assign when something is configured
	}

	// Image generation (M997): when AGEZT_IMAGE_URL + AGEZT_IMAGE_MODEL are set,
	// the `image_generate` tool is registered, generating images via an
	// OpenAI-compatible /v1/images/generations endpoint (api.openai.com/v1 +
	// dall-e-3 + AGEZT_IMAGE_KEY, or a local/compatible gateway). Unset → no tool.
	var imageCfg kernelruntime.ImageGen
	if ic := dcfg.Sidecars.Image; ic.Enabled() {
		imageCfg = image.New(ic.URL, ic.Model, ic.Key)
	}

	// Reranking (M997): when AGEZT_RERANK_URL + AGEZT_RERANK_MODEL are set, the
	// `rerank` tool is registered, reordering candidate documents via a
	// Cohere/Jina-style /rerank endpoint. Unset → no tool.
	var rerankCfg kernelruntime.Reranker
	if rc := dcfg.Sidecars.Rerank; rc.Enabled() {
		rerankCfg = rerank.New(rc.URL, rc.Model, rc.Key)
	}

	cfg := kernelruntime.Config{
		BaseDir:          baseDir,
		Provider:         gov, // Governor implements llm.Provider
		Tools:            tools,
		Plugins:          pluginManifest,
		ToolCapabilities: pluginToolCaps, // M900: manifest-declared policy axes

		Model:                      model,
		System:                     dcfg.Misc.SystemPrompt, // AGEZT_SYSTEM_PROMPT
		Warden:                     ward,
		Edict:                      edictEng,
		AutoApproveCapabilities:    policy.autoApprove,
		AutoApproveFree:            policy.autoApproveFree,
		AutoPromoteScriptTools:     autoPromoteScriptTools,
		Catalog:                    cat,
		CatalogStore:               catStore,
		CatalogSyncer:              catalog.NewSyncer(),
		MemoryInject:               memOn,
		MemoryTool:                 memOn,
		MemoryDistill:              memOn,
		ProfileInject:              profileOn,
		TasteInject:                tasteOn,
		MemoryTopK:                 5,
		MemoryDistillMinTools:      distillMinTools,
		MemoryEmbedder:             memEmbedder, // M901: provider embeddings opt-in (nil = local hashing)
		Voice:                      voiceCfg,    // voice adapter opt-in (nil = no voice tool)
		ImageGenerator:             imageCfg,    // M997: image generation opt-in (nil = no image tool)
		Reranker:                   rerankCfg,   // M997: reranking opt-in (nil = no rerank tool)
		WorldInject:                worldOn,
		WorldTool:                  worldOn,
		WorldTopK:                  5,
		EnvironmentInject:          envInjectOn,
		WorkspaceRoot:              workspaceRoot(baseDir),
		SkillInject:                skillOn,
		SkillTopK:                  3,
		SkillForge:                 forgeOn,
		SkillForgeMinTools:         4,
		ArtifactThreshold:          artifactThreshold,
		ContextBudget:              contextBudget,
		ContextBudgetAuto:          contextBudgetAuto,
		ContextProtectFirst:        contextProtectFirst,
		ContextSummarize:           contextSummarize,
		ObservationDeltas:          observationDeltas,
		EpistemicEscalation:        epistemicEscalation,
		IntentRegretGating:         intentRegretGating,
		PromptInjectionGuard:       promptInjectionMode,
		DisableHeuristicBypass:     disableHeuristicBypass,
		ShadowEval:                 shadowEval,
		SubAgentTool:               subAgentOn,
		ResumeEnabled:              resumeOn,               // M1002: durable in-flight-run resume across restarts
		ResumeSnapshotMaxBytes:     resumeSnapshotMaxBytes, // M1002
		SubAgentMaxDepth:           subAgentDepth,
		SubAgentMaxFanout:          subAgentFanout,
		SubAgentMaxSpendMicrocents: subAgentSpendCap,
		SubAgentMaxTotal:           subAgentTotal,
	}
	// Pre-Open registry hooks (Phase 2.2): each built spec may mutate the
	// runtime Config before Open. Today that's code_exec wiring itself in as
	// cfg.ScriptRunner (M794) — forged tools execute through the same sandbox
	// (warden isolation, scrubbed env); without the sandbox the forge reports
	// itself unavailable.
	//
	// The hook answers the CONTRACT's port, not the configuration type: the
	// registry lives in the contract layer (W3.39h) and may not name the
	// daemon's runtime. The composition root is the one place that knows
	// both, so the adapter lives HERE (it used to live in the registry).
	applyPreOpen(toolSet, &cfg)
	// Per-run wall-clock timeout (M31): AGEZT_RUN_TIMEOUT=<duration> caps how
	// long a single run may take inside a live session. Off by default (only
	// MaxIter + explicit halt bound a run); a positive duration arms the cap.
	// A malformed value is a hard startup error (fast feedback over silent
	// misconfig); a non-positive value is treated as "off".
	runTimeoutDesc := "disabled (set " + brand.EnvPrefix + "RUN_TIMEOUT, e.g. 5m)"
	if d := dcfg.RunLoop.RunTimeout; d > 0 {
		cfg.MaxDuration = d
		runTimeoutDesc = fmt.Sprintf("%s per run (task.failed reason=timeout on overrun)", d)
	}
	// Per-run tool-round cap (M824): AGEZT_MAX_ITER sets how many tool-call rounds
	// a single run may take before it stops with max_iters. Defaults to the agent
	// package's DefaultMaxIter. A malformed or non-positive value is a hard startup
	// error (fast feedback). Raise it for deep agentic tasks; the chat's "Continue"
	// affordance resumes a run that still hit the cap.
	maxIterDesc := fmt.Sprintf("%d per run (default; set %sMAX_ITER to change)", agent.DefaultMaxIter, brand.EnvPrefix)
	if n := dcfg.RunLoop.MaxIter; n > 0 {
		cfg.MaxIter = n
		maxIterDesc = fmt.Sprintf("%d per run", n)
	}

	// Autonomous continue past the round cap (M833): when a run exhausts its
	// tool-round budget without finishing, the loop keeps going on its own — it
	// injects a "keep working" turn and grants another batch of rounds, up to
	// AGEZT_MAX_AUTO_CONTINUE times, until the task completes. Defaults to the
	// agent package's DefaultMaxAutoContinue; a negative value disables it (a run
	// then stops at the cap with max_iters). Set it high for long unattended jobs.
	// AGEZT_AUTO_CONTINUE_WAIT tunes the breather before each continuation.
	autoContinueDesc := fmt.Sprintf("%d×%d rounds (default; set %sMAX_AUTO_CONTINUE)", agent.DefaultMaxAutoContinue, cfg.MaxIter, brand.EnvPrefix)
	if dcfg.RunLoop.MaxAutoContinueSet {
		n := dcfg.RunLoop.MaxAutoContinue
		cfg.MaxAutoContinue = n
		switch {
		case n < 0:
			autoContinueDesc = "disabled (stops at the round cap)"
		case n == 0:
			autoContinueDesc = fmt.Sprintf("%d×%d rounds (default)", agent.DefaultMaxAutoContinue, cfg.MaxIter)
		default:
			autoContinueDesc = fmt.Sprintf("%d×%d rounds", n, cfg.MaxIter)
		}
	}
	cfg.AutoContinueWait = dcfg.RunLoop.AutoContinueWait

	// In-turn parallel tool dispatch (M880): AGEZT_PARALLEL_TOOLS caps how many
	// tool calls from ONE assistant turn execute concurrently. Defaults to the
	// agent package's DefaultMaxParallelTools; 1 disables (strictly sequential).
	if n := dcfg.RunLoop.MaxParallelTools; n > 0 {
		cfg.MaxParallelTools = n
	}

	// Tool discovery (CH-03): AGEZT_TOOL_DISCOVERY_MAX=N trims each provider
	// request to the N most relevant tool schemas using the built-in lexical
	// selector. Off by default so existing deployments keep offering every tool.
	cfg.ToolDiscoveryMax = dcfg.RunLoop.ToolDiscoveryMax

	// Per-tool-call timeout (M34): AGEZT_TOOL_TIMEOUT=<duration> bounds each
	// individual tool invocation. Unlike the per-run cap, an overrun fails
	// only that tool call (the model gets an error result and can adapt) —
	// the run continues. Off by default.
	toolTimeoutDesc := "disabled (set " + brand.EnvPrefix + "TOOL_TIMEOUT, e.g. 30s)"
	if d := dcfg.RunLoop.ToolTimeout; d > 0 {
		cfg.ToolTimeout = d
		toolTimeoutDesc = fmt.Sprintf("%s per tool call (error result on overrun; run continues)", d)
	}
	// HITL approval window (M100): AGEZT_APPROVAL_TIMEOUT=<duration> sets how long
	// a prompt-mode approval blocks waiting for an operator before it auto-denies
	// (DecisionTimeout). Default is approval.DefaultTimeout (5m); right-size it for
	// the deployment — a short window for unattended runs, longer for an operator
	// at the console. Non-positive = use default.
	approvalTimeoutDesc := "default (5m; set " + brand.EnvPrefix + "APPROVAL_TIMEOUT, e.g. 2m)"
	if d := dcfg.Policy.ApprovalTimeout; d > 0 {
		cfg.ApprovalTimeout = d
		approvalTimeoutDesc = fmt.Sprintf("%s per HITL approval (auto-deny on overrun)", d)
	} else if policy.guarded {
		cfg.ApprovalTimeout = guardedApprovalTimeout
		approvalTimeoutDesc = fmt.Sprintf("%s per HITL approval (guarded profile; set %sAPPROVAL_TIMEOUT to change)", guardedApprovalTimeout, brand.EnvPrefix)
	}
	// Secret redaction (M15 / SPEC-06): scrub secrets from every durably-published
	// event before it enters the hash-chained (permanent) journal. On by default;
	// AGEZT_REDACT=off disables. Seeded with the configured provider keys (exact
	// literals) plus built-in high-confidence secret patterns.
	var redactor *redact.Redactor
	redactDesc := "disabled (" + brand.EnvPrefix + "REDACT=off)"
	if dcfg.Misc.Redact {
		redactor = redact.New()
		lits := credSecrets(credStore)
		redactor.SetSecrets(lits)
		redactDesc = fmt.Sprintf("enabled (%d literal secrets + built-in patterns)", len(lits))
		if n := len(extraRedactLiterals()); n > 0 {
			redactDesc += fmt.Sprintf(", %d via %sREDACT_EXTRA", n, brand.EnvPrefix)
		}
	}

	// Forward-declared so OnReload (a closure that runs after Open) can hot-swap
	// the kernel's live default model. Assigned just below by kernelruntime.Open.
	var k *kernelruntime.Kernel
	cfg.OnReload = func() error {
		// Re-load vault (catalog already refreshed by Kernel.Reload).
		if err := credStore.Load(); err != nil {
			return fmt.Errorf("credentials vault: %w", err)
		}
		// Refresh the redactor's literal set so a rotated/added key is scrubbed
		// from here on (the patterns already cover it regardless).
		if redactor != nil {
			redactor.SetSecrets(credSecrets(credStore))
		}
		// catStore stays stable; the catalog data was reloaded by the Kernel —
		// but providerboot needs the actual *catalog.Catalog. Re-load locally so
		// we don't depend on Kernel internals.
		c, err := catStore.Load()
		if err != nil {
			return fmt.Errorf("catalog: %w", err)
		}
		// boot.Reload shares Boot's selection + registration path, so
		// the live post-reload registry matches what a fresh boot would have
		// produced for the same on-disk state (M928/M816 parity).
		model2, err := boot.Reload(gov, providerDeps(c, credStore, baseDir, stderr))
		if err != nil {
			return err
		}
		// Hot-swap the live default model to match the freshly-selected provider
		// (M816). k is non-nil whenever Reload runs (control plane only
		// dispatches it post-Open); guard anyway for safety.
		if k != nil {
			k.SetModel(model2)
		}
		return nil
	}

	// Vision sidecar picker (M821): returns a keyed vision-capable model id the
	// governor can route to, or ("", false) if none. Eligibility is the shared
	// boot.Eligible predicate (supported family + credentialed) so the
	// pick is always routable. Uses the LIVE catalog (k.Catalog()) so a freshly
	// synced/credentialed vision provider is picked up without a restart. Injected
	// into the runtime so DescribeImages can caption images for non-vision models.
	cfg.VisionModel = func() (string, bool) {
		if k == nil {
			return "", false
		}
		cat := k.Catalog()
		if cat == nil {
			return "", false
		}
		lookup, _ := buildAWSCredChain(catalogScopedVaultLookup(cat, credStore.Lookup))
		return cat.VisionCapableAmong(func(provID string) bool {
			return boot.Eligible(providerPorts(), cat.Providers[provID], lookup)
		})
	}

	// Keyed-model predicate (M838 bugfix): true when some registered+credentialed
	// provider actually serves the model id. Delegation uses it to drop unkeyed
	// models from a sub-agent's chain so a delegate never lands on a provider with
	// no API key. Built like VisionModel — the daemon owns the keyed set.
	cfg.ModelAvailable = func(modelID string) bool {
		modelID = strings.TrimSpace(modelID)
		if modelID == "" {
			return false
		}
		if k == nil {
			return true // set not built yet → don't block a non-empty id
		}
		cat := k.Catalog()
		if cat == nil {
			return true
		}
		lookup, _ := buildAWSCredChain(catalogScopedVaultLookup(cat, credStore.Lookup))
		// Accept a bare ("model") or provider-qualified ("provider/model") id.
		want := modelID
		if i := strings.IndexByte(modelID, '/'); i >= 0 {
			want = modelID[i+1:]
		}
		for _, p := range cat.ProviderList() {
			e := cat.Providers[p.ID]
			if !boot.Eligible(providerPorts(), e, lookup) {
				continue
			}
			if _, ok := e.Models[modelID]; ok {
				return true
			}
			if _, ok := e.Models[want]; ok {
				return true
			}
		}
		return false
	}

	// Council of Elders default membership (M837): one seat per KEYED provider's
	// best model, so the panel speaks across providers. AGEZT_COUNCIL_MEMBERS (a
	// comma-separated model list) overrides. Built like VisionModel — the daemon
	// owns the registered+credentialed set; never picks an unkeyed model.
	cfg.CouncilMembers = func() []kernelruntime.CouncilMember {
		// Deliberately a LIVE env read (not daemonconfig.Load): this closure runs
		// on every council convocation, and the Config Center live-applies edits
		// via os.Setenv — capturing at boot would regress restart-free changes.
		if spec := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "COUNCIL_MEMBERS")); spec != "" {
			var ms []kernelruntime.CouncilMember
			for i, part := range strings.Split(spec, ",") {
				m := strings.TrimSpace(part)
				if m == "" {
					continue
				}
				ms = append(ms, kernelruntime.CouncilMember{Seat: councilSeatName(i), Model: m})
			}
			if len(ms) > 0 {
				return ms
			}
		}
		if k == nil {
			return nil
		}
		cat := k.Catalog()
		if cat == nil {
			return nil
		}
		lookup, _ := buildAWSCredChain(catalogScopedVaultLookup(cat, credStore.Lookup))
		models := cat.BestModelsAcross(func(provID string) bool {
			return boot.Eligible(providerPorts(), cat.Providers[provID], lookup)
		}, 3)
		// No keyed provider listed a model → fall back to the active model so a
		// single-provider setup still convenes a (degenerate) council.
		if len(models) == 0 {
			if m := strings.TrimSpace(k.Model()); m != "" && m != "mock" {
				models = []string{m}
			}
		}
		out := make([]kernelruntime.CouncilMember, 0, len(models))
		for i, m := range models {
			out = append(out, kernelruntime.CouncilMember{Seat: councilSeatName(i), Model: m})
		}
		return out
	}

	// Ground the Council of Elders in current facts: today's date for every seat
	// plus a shared web research brief (via the always-registered web_search tool).
	// Default on; AGEZT_COUNCIL_WEBSEARCH=off convenes the panel with the date only.
	cfg.CouncilWebSearch = dcfg.Misc.CouncilWebSearch
	cfg.ConfigVault = credStore // config-center secrets live in the vault

	// The typed schedule library (W3.49) — the DAEMON's file. The daemon
	// opens it (cadence/schedules.json) and hands the kernel the contract's
	// host port; the live cadence resident is built over this very store
	// afterwards, once the kernel exists (buildCadence).
	//
	// A library that cannot be opened is a STARTUP ERROR: the schedule
	// library is part of the daemon, not a convenience.
	schedStore, err := cadence.OpenStore(filepath.Join(baseDir, "cadence"))
	if err != nil {
		sayStartFailed(stderr, "open runtime: ", err)
		return 1
	}
	cfg.Schedules = schedStore

	// The standing-order library (W3.50) — the DAEMON's file. The daemon
	// opens it (standing/standing.json) and hands the kernel the contract's
	// store port; the daemon's own residents (the event runner and the cron
	// ticker) are built over this very store afterwards, once the kernel
	// exists (buildStandingRunner).
	//
	// A library that cannot be opened is a STARTUP ERROR: the standing
	// library is part of the daemon, not a convenience.
	standingStore, err := standing.Open(filepath.Join(baseDir, "standing"))
	if err != nil {
		sayStartFailed(stderr, "open runtime: ", err)
		return 1
	}
	cfg.Standing = standingStore

	var openErr error
	k, openErr = openAppKernel(cfg)
	if openErr != nil {
		sayStartFailed(stderr, "open runtime: ", openErr)
		return 1
	}
	// Before any surface can start a run: what has a ticket now is unfinished
	// work of the last daemon, and nothing else is.
	cutOff := findInterruptedRuns(k)
	// The agent gateway is the DAEMON's transport (W3.67) — the capability-
	// scoped HTTP surface the agent SDK's subprocesses talk to. It is an
	// ADAPTER, so the kernel may not hold one: the daemon builds it over the
	// kernel's own ports (bus, memory, roster, config center, journal) and
	// owns its lifecycle.
	//
	// The shutdown is ONE deferred call, not two: the gateway must close
	// BEFORE the kernel, because its audit flush appends to the kernel's
	// journal. The order is stated in shutdownAgentGateway instead of being
	// left to the order two `defer`s happen to be registered in.
	var agentGW *agentgw.Gateway
	defer func() { shutdownAgentGateway(agentGW, k) }()

	if rec := k.Journal().Recovery(); rec != nil {
		// Owner decision 5.6: a corrupt record mid-journal no longer stops the
		// daemon, but it must never pass unnoticed.
		fmt.Fprintf(stderr, "WARNING: journal: corrupt record at seq %d — everything from there was quarantined (%d bytes kept in %s) and the chain resumed; a journal.recovered event records it. Inspect the quarantined files before deleting them. Cause: %s\n",
			rec.BreakSeq, rec.Bytes, strings.Join(rec.Quarantined, ", "), rec.Reason)
	}

	// Start the gateway over the kernel's ports. A token secret that cannot be
	// resolved is a STARTUP ERROR (the SDK path would fail closed with a 401
	// that reads like a bug); a listener that cannot bind is logged and the
	// daemon carries on.
	agentGW, agentGWErr := startAgentGateway(k, baseDir)
	if agentGWErr != nil {
		fmt.Fprintf(stderr, "%s: agent gateway: %v\n", brand.Binary, agentGWErr)
		return 1
	}

	// Post-Open dependency injection (config's kernel, the artifact index for
	// fetch/browser.action/artifacts/code_exec, the db data lake, the
	// council/conductor/research runners, the kernel Binds for the zero-arg
	// tools) is registry-driven: each spec's Configure hook runs in
	// toolSet.Configure below.

	// Wire the bus into the Governor and the Warden so their events
	// land in the journal. MUST happen before any Run is dispatched.
	gov.SetBus(k.Bus())
	if err := gov.RestoreSpend(k.Journal().RangeBack); err != nil {
		fmt.Fprintf(stderr, "%s: today's spend could not be read back, so its limits start at $0: %v\n", brand.Binary, err)
	}
	ward.SetBus(k.Bus())
	// Skill auto-quarantine (SPEC-05 §5): on by default — an active skill that
	// repeatedly fails in production is pulled automatically (journaled, reversible
	// with `agt skill promote`). AGEZT_SKILL_AUTOQUARANTINE=off disables it.
	autoQDesc := fmt.Sprintf("on (pull active skill after ≥%d failures at ≥%.0f%% rate; set %sSKILL_AUTOQUARANTINE=off to disable)",
		skill.DefaultAutoQuarantineMinFailures, skill.DefaultAutoQuarantineRate*100, brand.EnvPrefix)
	if !dcfg.Knowledge.SkillAutoQuarantine {
		setAutoQuarantine(k, 0, 0)
		autoQDesc = "off (set " + brand.EnvPrefix + "SKILL_AUTOQUARANTINE=on to enable)"
	}
	// Skill auto-shadow (SPEC-05 §5.2): off by default — staging a draft toward
	// production is opt-in. When on, a freshly-authored draft that passes the
	// deterministic shadow-test auto-advances to shadow. AGEZT_SKILL_AUTOSHADOW=on.
	autoShadowDesc := "off (set " + brand.EnvPrefix + "SKILL_AUTOSHADOW=on to auto-stage drafts that pass the shadow-test)"
	if dcfg.Knowledge.SkillAutoShadow {
		setAutoShadow(k, true)
		autoShadowDesc = "on (auto-advance a well-formed draft to shadow on creation)"
	}
	// Shadow evaluation (SPEC-05 §5.2): off by default — judging shadow skills
	// against completed runs spends extra provider calls, so the operator opts in.
	// The flag is read into kernelruntime.Config above via shadowEval.
	shadowEvalDesc := "off (set " + brand.EnvPrefix + "SKILL_SHADOWEVAL=on to judge shadow skills against completed runs)"
	if shadowEval {
		shadowEvalDesc = "on (judge relevant shadow skills against each completed run)"
	}
	// Shadow→active auto-promotion (SPEC-05 §5.2): on by default, but inert unless
	// shadow evaluation is feeding wins. AGEZT_SKILL_AUTOPROMOTE=off disables it.
	autoPromoteDesc := fmt.Sprintf("on (promote a shadow skill after ≥%d helpful evals at ≥%.0f%% rate; set %sSKILL_AUTOPROMOTE=off to disable)",
		skill.DefaultAutoPromoteMinWins, skill.DefaultAutoPromoteRate*100, brand.EnvPrefix)
	if !dcfg.Knowledge.SkillAutoPromote {
		setAutoPromote(k, 0, 0)
		autoPromoteDesc = "off (set " + brand.EnvPrefix + "SKILL_AUTOPROMOTE=on to enable)"
	}
	// Registry-driven post-Open tool wiring (Phase 2.2): Set.Configure walks the
	// registry-built specs and (a) wires the egress-block audit (M109) — when a
	// netguard-guarded tool refuses a dial, a netguard.blocked event is journaled
	// so an operator can see attempted SSRF / metadata reads — and (b) runs each
	// spec's Configure hook: kernel/modules/artifacts injection for
	// the Set*-injection batch and the kernel Binds for the zero-arg tools
	// (schedule, runs, standing, skill, introspect, overseer, tool_forge, mcp,
	// workflow, workboard). Wired here because the tools are built before the
	// kernel exists (same ordering as gov.SetBus).
	if err := toolSet.Configure(toolKernelDeps(k, baseDir, stdout)); err != nil {
		fmt.Fprintf(stderr, "%s: configure tools: %v\n", brand.Binary, err)
		return 1
	}
	// Install the secret redactor on the primary bus before any Run, so no
	// event is journaled un-scrubbed.
	if redactor != nil {
		k.Bus().SetRedactor(redactor)
	}

	// Runtime policy (M20): deny rules (M18), trust levels (M19) and the mode
	// changed with `agt edict` are journaled as policy.changed events; the engine
	// is a projection of them. See restorePolicy for what comes back after a
	// restart. MUST run before any Run is dispatched.
	restoredDesc, rerr := restorePolicy(k, os.Getenv(brand.EnvPrefix+"EDICT_DURABLE"))
	if rerr != nil {
		fmt.Fprintf(stderr, "%s: replay runtime policy: %v\n", brand.Binary, rerr)
		return 1
	}
	askPolicyDesc += restoredDesc

	// Orphaned-run reconciliation (M28). A run that was in-flight when a
	// prior daemon exited (crash or error) sits in the journal as received
	// with no completion; mark each as abandoned now — before any new run
	// starts — so `agt runs` reflects reality instead of "running" forever.
	recoveryDesc := "clean (no in-flight runs from a prior session)"
	if n, rerr := reconcileOrphanRuns(k); rerr != nil {
		fmt.Fprintf(stderr, "%s: reconcile orphaned runs: %v\n", brand.Binary, rerr)
		return 1
	} else if n > 0 {
		recoveryDesc = fmt.Sprintf("%d run(s) abandoned on restart (were in-flight, never completed)", n)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Index offloaded tool outputs (M827): watch tool.result events carrying a
	// raw_ref (the agent stored a large output in the blob store) and add a
	// browsable artifact-index entry, so the file manager lists run outputs
	// alongside inbound images. Best-effort; lives on the daemon ctx.
	wireArtifactIndexer(ctx, k)

	// Shared message board (M647/M937): ONE store instance serves every writer —
	// the `board` tool, the control plane's board_send/board_ack, and the REST
	// mailbox. Each store holds the whole message list in memory and saves it
	// whole, so a second instance would silently clobber the other's last write.
	// boardNotify publishes the board.posted event for ANY door's write: subject
	// routing (board.dm.<slug> / board.help[.<slug>] / board.broadcast /
	// board.<topic>) is what lets a standing order wake the addressed agent.
	//
	// The daemon is the composition root: it opens the board's FILE and hands
	// every holder the CONTRACT's port (boardapi.Store) — the control plane,
	// the REST mailbox, self-repair and the board tool all speak the contract,
	// and none of them may name the module (W3.59).
	boardStore, boardErr := openBoard(baseDir)
	boardNotify := func(m boardapi.Message, corr string) {
		// Help takes precedence so a help-flagged message wakes responders
		// watching board.help.
		subject := "board." + boardSubjectSlug(m.Topic)
		switch {
		case m.Help && m.To != "" && m.To != boardapi.Everyone:
			subject = "board.help." + boardSubjectSlug(m.To)
		case m.Help:
			subject = "board.help"
		case m.To == boardapi.Everyone:
			subject = "board.broadcast"
		case m.To != "":
			subject = "board.dm." + boardSubjectSlug(m.To)
		}
		payload := map[string]any{"topic": m.Topic, "chars": len(m.Text)}
		if m.ID != "" {
			payload["id"] = m.ID
		}
		if m.From != "" {
			payload["from"] = m.From
		}
		if m.To != "" {
			payload["to"] = m.To
		}
		if m.ReplyTo != "" {
			payload["reply_to"] = m.ReplyTo
		}
		if m.Help {
			payload["help"] = true
		}
		_, _ = k.Bus().Publish(event.Spec{
			Subject:       subject,
			Kind:          event.KindBoardPosted,
			Actor:         "board",
			CorrelationID: corr,
			Payload:       payload,
		})
	}

	// Early control-plane dependencies (Phase 2.6 3b-ii): everything below is
	// computed up front and handed to NewServerWithDeps in one shot, so the
	// server never accepts a connection without them.
	//
	// Board writes over the control plane (M937): `agt`/Go-SDK board_send,
	// board_ack go through the shared instance and fire the same notifier. Only
	// when the shared store opened — a failed open leaves board commands
	// unavailable (boardErr is surfaced in the banner phase below).
	//
	// The holder gets the CONTRACT's port, and the conversion happens HERE —
	// while the value is still the concrete store. A nil *board.Store handed
	// to an interface parameter is a NON-NIL interface, and the control plane
	// would then hold a board that is not there.
	srvBoard, srvBoardNotify := boardPort(boardStore), boardNotify
	if boardErr != nil {
		srvBoard, srvBoardNotify = nil, nil
	}
	// Cancel-on-disconnect (M35): when AGEZT_CANCEL_ON_DISCONNECT=on, a
	// streaming `agt run` whose client drops (Ctrl-C / killed) cancels its run
	// server-side instead of running on headless. Off by default so a
	// backgrounded `agt run &` (client still alive) is unaffected.
	cancelOnDisconnect := dcfg.Lifecycle.CancelOnDisconnect
	// Self-update engine (M860): wired when AGEZT_UPDATE_ENDPOINT or
	// AGEZT_UPDATE_GITHUB_OWNER/REPO is set. When not configured, update
	// commands report "update is disabled" rather than erroring.
	var updateSvc *update.Service
	if endpoint := dcfg.Lifecycle.UpdateEndpoint; endpoint != "" {
		updateSvc = update.New(update.Config{
			Source:        update.SourceEndpoint,
			Endpoint:      endpoint,
			BaseDir:       baseDir,
			DrainTimeout:  dcfg.Lifecycle.UpdateDrainTimeout,  // default 30s
			CheckInterval: dcfg.Lifecycle.UpdateCheckInterval, // 0 = disabled by default
		})
	} else if owner := dcfg.Lifecycle.UpdateGitHubOwner; owner != "" {
		updateSvc = update.New(update.Config{
			Source:        update.SourceGitHub,
			GitHubOwner:   owner,
			GitHubRepo:    dcfg.Lifecycle.UpdateGitHubRepo, // defaulted to the binary name in Load
			BaseDir:       baseDir,
			DrainTimeout:  30 * time.Second,
			CheckInterval: 0,
		})
	}
	// The daemon is the composition root: it converts the concrete engine to
	// the CONTRACT's port (W5.4c) here, where the value is still concrete.
	updatePort := updatePort(updateSvc)
	// Record the network-exposed HTTP servers (M137) so `agt status` and the
	// doctor exposure check can flag a non-loopback bind — the agent reachable
	// beyond localhost, gated only by a token. Built from the configured addrs
	// (env-only, so it can run here in the pre-construction deps region, Phase 2.6);
	// the per-server boot banner already warns once, this makes it persistent.
	httpBindings := httpBindingsFromEnv()
	// Multi-tenant registry (ROADMAP P6-MULTI), opt-in via AGEZT_MULTITENANT.
	// Each tenant gets its own isolated base dir under <baseDir>/tenants/<id>
	// and its own kernel — opened with the same provider and model as the
	// primary, but tools, stores, Warden and Edict of its own (so a tenant's
	// files, HALT or policy state are its own) and no reload hook. The primary kernel is unaffected;
	// `agt tenant` manages the registry over the control plane.
	tenantsDesc := "disabled (set " + brand.EnvPrefix + "MULTITENANT=on)"
	var tenantReg *tenant.Registry
	if dcfg.Tenancy.Multitenant {
		// Per-tenant daily spend ceiling (M14 quotas). Each tenant gets its OWN
		// governor (independent ledger) so one tenant exhausting its cap can
		// never block another's runs, while the provider pool stays shared. The
		// ceiling defaults to the primary's; AGEZT_TENANT_DAILY_CEILING (USD)
		// overrides it for every tenant (malformed = daemonconfig.Load error).
		tenantCeiling := gov.DailyCeilingMicrocents()
		ceilingDesc := "inherited"
		if dcfg.Tenancy.DailyCeilingSet {
			tenantCeiling = dcfg.Tenancy.DailyCeilingMicrocents
			ceilingDesc = fmt.Sprintf("$%.2f/day", dcfg.Tenancy.DailyCeilingUSD)
		}
		// Per-tenant per-minute call rate cap (M14 quotas). 0 = unlimited.
		tenantRate := 0
		rateDesc := "unlimited"
		if dcfg.Tenancy.RatePerMinSet {
			tenantRate = dcfg.Tenancy.RatePerMin
			rateDesc = fmt.Sprintf("%d/min", tenantRate)
		}
		programsDesc := "off"
		if dcfg.Tenancy.Programs {
			programsDesc = "on"
		}
		reg, terr := tenant.New(filepath.Join(baseDir, "tenants"), func(id, tdir string) (io.Closer, error) {
			tgov, gerr := gov.WithLimits(tenantCeiling, tenantRate)
			if gerr != nil {
				return nil, fmt.Errorf("tenant %q governor: %w", id, gerr)
			}
			tcfg := cfg                                // the choices; openTenantKernel replaces the live parts
			tcfg.Provider = tgov                       // isolated spend ledger + per-tenant ceiling
			tcfg.Edict = policy.tenantEngine(hardDeny) // fresh per-tenant policy engine
			tk, oerr := openTenantKernel(tcfg, id, tdir, dcfg.Tenancy.Programs, wardOpts, stdout)
			if oerr != nil {
				// Whoever holds the tenant's token reads the answer; the paths of this
				// computer are for its owner.
				fmt.Fprintf(stderr, "%s: tenant %q does not open: %v\n", brand.Binary, id, oerr)
				return nil, fmt.Errorf("it cannot be opened; whoever runs this %s sees why in its log and with `%s doctor`", brand.Name, brand.CLI)
			}
			tgov.SetBus(tk.Bus()) // budget events land in the tenant's journal
			if err := tgov.RestoreSpend(tk.Journal().RangeBack); err != nil {
				fmt.Fprintf(stderr, "%s: tenant %q: today's spend could not be read back: %v\n", brand.Binary, id, err)
			}
			if redactor != nil {
				tk.Bus().SetRedactor(redactor) // same scrub on the tenant's journal
			}
			// Runtime policy per tenant (M22): this tenant's OWN policy.changed
			// history, exactly as the primary's — each tenant's journal is its own
			// source of truth. Best-effort: a journal read error leaves the tenant
			// on its boot policy rather than failing the lazy open. A LIVE env read
			// (not daemonconfig.Load): this closure runs at lazy tenant-open time,
			// and the Config Center live-applies edits via os.Setenv.
			_, _ = restorePolicy(tk, os.Getenv(brand.EnvPrefix+"EDICT_DURABLE"))
			goOnWithTenant(ctx, tk, id, stderr)
			return tk, nil
		})
		if terr != nil {
			fmt.Fprintf(stderr, "%s: tenant registry: %v\n", brand.Binary, terr)
			return 1
		}
		tenantReg = reg
		// Registered before defer srv.Stop() below, so on unwind the control
		// plane stops accepting requests BEFORE the tenant kernels close (the
		// old post-Start wiring closed the tenants first, leaving a brief
		// window where an in-flight request could hit a closed tenant kernel).
		defer reg.CloseAll()
		root := filepath.Join(baseDir, "tenants")
		if infos, _ := reg.List(); infos != nil {
			tenantsDesc = fmt.Sprintf("enabled (root=%s, %d on disk, ceiling=%s, rate=%s, programs=%s)", root, len(infos), ceilingDesc, rateDesc, programsDesc)
		} else {
			tenantsDesc = fmt.Sprintf("enabled (root=%s, ceiling=%s, rate=%s, programs=%s)", root, ceilingDesc, rateDesc, programsDesc)
		}
	}

	// The LATE artifacts: the pulse engine, the live channels and the
	// standing-order runner only exist after the adapter is up. The root
	// declares them here and hands the adapter a way to ASK — the answer is
	// nil until the artifact is ready. There is no phase to bind: the
	// adapter's wiring is one door (P8).
	var (
		pulseEngine    lateHolder[controlplane.PulseController]
		pulseWatch     lateHolder[controlplane.PulseObservers]
		liveSender     lateHolder[controlplane.ChannelSender]
		standingRunner lateHolder[controlplane.StandingFirer]
		publicTunnel   lateHolder[*openTunnel]
	)
	defer func() { publicTunnel.get().close(stdout) }()

	// The agent-repair surface (the overseer's kernel source). The daemon owns
	// the wiring: the control plane and the self-repair module both ASK for a
	// repair, and neither imports the tool that provides it — an adapter
	// reaches the module's vocabulary, never a plugin (archcheck's P5).
	repairSource := overseer.NewKernelSource(overseer.PortsFromKernel(k), baseDir)

	// One-shot early wiring (Phase 2.6 3b-ii): the server comes up with every
	// pre-Start dependency already applied — including the tenant registry, so
	// tenant tokens authorize from the very first accepted connection (the old
	// post-Start SetTenants left a boot window where they were rejected as
	// "unauthorized"). The late artifacts (pulse, channel send, standing fire)
	// are PROVIDERS: the adapter asks when it needs one, and the root
	// publishes them when they are ready.
	//
	// The daemon is the COMPOSITION ROOT: it holds the kernel, and what it
	// hands the control plane is the kernel's SCOPE — every family's ports,
	// filled. The adapter never receives the handle itself (W5.5b).
	browserSessions := builtintools.BrowserSessions(os.Getenv, baseDir)
	if err := browserSessions.Sweep(); err != nil { // what an earlier end could not delete holds cookies
		fmt.Fprintf(stderr, "WARNING: %v\n", err)
	}
	browserSignIn := builtintools.BrowserSignIn(tools)
	defer browserSignIn.Close()
	srv := controlplane.NewServerWithDeps(binding.ScopeFromKernel(k, baseDir), controlplane.Deps{
		ConfigEnvPinned: configPinned,   // M693: Config Center marks env-pinned fields read-only
		Board:           srvBoard,       // M937: the ONE shared board instance…
		BoardNotify:     srvBoardNotify, // …and its board.posted notifier
		// The host CLI-tool inventory + installer (M956). The daemon is the
		// composition root: it hands the control plane the CONTRACT's port
		// (W5.4b), and the control plane never names the toolbox module.
		Toolbox:            toolbox.NewHost(),
		BrowserSessions:    browserSessions, // also when agents may not use a browser now
		BrowserSignIn:      browserSignIn,
		DiskFree:           pulse.DiskUsage,    // M131: cross-platform probe keeps controlplane pulse-free
		UpdateSvc:          updatePort,         // M860: nil = update disabled
		RepairSource:       repairSource,       // the overseer's repair surface
		Tenants:            tenantReg,          // P6-MULTI: nil = single-tenant
		CancelOnDisconnect: cancelOnDisconnect, // M35
		HTTPBindings:       httpBindings,       // M137: exposure check + `agt status`
		CredChain:          awsChainDesc,       // M307: which AWS credential layer engaged
		Channels:           collectChannels(),  // M141: configured channels for `agt status`
		// Post-sign-in ChatGPT catalog refresh + model surface. The kernel never
		// imports the provider layer, so the hook is supplied here.
		ChatGPTSync: func() ([]string, string) { return boot.SyncChatGPTCatalog(catStore, baseDir, providerPorts()) },
		// The late artifacts are PROVIDERS: the answer is nil until the
		// artifact is ready, and the root decides when that changes.
		Pulse:        pulseEngine.get,
		Observers:    pulseWatch.get,
		ChannelSend:  liveSender.get,
		StandingFire: standingRunner.get,
		Tunnel:       func() *controlplane.TunnelInfo { return publicTunnel.get().info() },
	})
	cancelOnDisconnectDesc := "disabled (set " + brand.EnvPrefix + "CANCEL_ON_DISCONNECT=on)"
	if cancelOnDisconnect {
		cancelOnDisconnectDesc = "on (a dropped `agt run` client cancels its run)"
	}
	if err := srv.Start(ctx); err != nil {
		fmt.Fprintf(stderr, "%s: start control plane: %v\n", brand.Binary, err)
		return 1
	}
	defer srv.Stop()

	// Daemon-ready banner: surfaces the stamped build identity so an
	// operator can confirm exactly which commit + build time the
	// running binary was compiled from. brand.BuildStamp() also
	// keeps BuildCommit / BuildTime reachable for the linker — without
	// the reference here, the dead-code eliminator strips them and
	// the `-X` ldflag stamp in the Makefile / scripts/build.sh
	// silently no-ops.
	ver, commit, btime := brand.BuildStamp()
	if commit == "" {
		commit = "unstamped"
	}
	if btime == "" {
		btime = "unstamped"
	}
	fmt.Fprintf(stdout, "%s %s (commit=%s, built=%s) — daemon ready (protocol v%d)\n",
		brand.Name, ver, commit, btime, brand.ProtocolVersion)
	fmt.Fprintf(details, "  base dir         : %s\n", baseDir)
	fmt.Fprintf(details, "  governor         : %s\n", govDesc)
	// First-run nudge (M816): when the daemon booted UNCONFIGURED (no provider
	// selected — the sentinel primary refuses every LLM run), make the fix
	// impossible to miss — point at both the CLI wizard and the Web UI, which
	// auto-opens its setup screen. Keyed off the PRIMARY name, not the model:
	// the old `model == "mock"` check fired exactly backwards (the sentinel
	// resolves model "", and "mock" only appears via the explicit
	// AGEZT_DEMO_ECHO=1 escape hatch, which is a deliberately configured state).
	if firstRunSetupNeeded(bootRes) {
		fmt.Fprintf(stdout, "  ⚠ setup needed   : no model provider works yet — run `%s quickstart`, or open the Web UI (URL below) to set one up\n", brand.CLI)
	}
	if adv := modelAdvisory(cat, model); adv != "" {
		fmt.Fprintf(stdout, "  model advisory   : ⚠ %s\n", adv)
	}
	fmt.Fprintf(details, "  credentials      : %s\n", credDesc)
	fmt.Fprintf(details, "  redaction        : %s\n", redactDesc)
	fmt.Fprintf(details, "  tools            : %s\n", toolsDesc)
	fmt.Fprintf(details, "  policy engine    : edict (%s; %s)\n", policyBanner(k.Edict()), askPolicyDesc)
	fmt.Fprintf(details, "  auto-approvals   : %s\n", policy.autoApproveDesc)
	fmt.Fprintf(details, "  delegation       : %s\n", delegationBanner(k))
	fmt.Fprintf(details, "  run timeout      : %s\n", runTimeoutDesc)
	fmt.Fprintf(details, "  max iterations   : %s\n", maxIterDesc)
	fmt.Fprintf(details, "  auto-continue    : %s\n", autoContinueDesc)
	fmt.Fprintf(details, "  tool timeout     : %s\n", toolTimeoutDesc)
	fmt.Fprintf(details, "  approval timeout : %s\n", approvalTimeoutDesc)
	fmt.Fprintf(details, "  warden           : %s\n", wardDesc)
	fmt.Fprintf(details, "  control plane    : %s\n", srv.Addr())
	fmt.Fprintf(details, "  cancel-on-disc.  : %s\n", cancelOnDisconnectDesc)
	fmt.Fprintf(details, "  tenancy          : %s\n", tenantsDesc)
	fmt.Fprintf(details, "  recovery         : %s\n", recoveryDesc)
	// A daemon with NO world model or NO skill library holds a nil port
	// (W3.54, W3.55): the line reports zero rather than calling into nothing.
	worldEntities, activeSkills := 0, 0
	if g := k.World(); g != nil {
		worldEntities = g.Count()
	}
	if f := k.Forge(); f != nil {
		activeSkills = f.Count()
	}
	fmt.Fprintf(details, "  knowledge        : memory %s · world model %s (%d entities) · skills %s/forge %s (%d active)\n",
		onOff(memOn), onOff(worldOn), worldEntities, onOff(skillOn), onOff(forgeOn), activeSkills)
	fmt.Fprintf(details, "  skill auto-quar. : %s\n", autoQDesc)
	fmt.Fprintf(details, "  skill auto-shadow: %s\n", autoShadowDesc)
	fmt.Fprintf(details, "  skill shadow-eval: %s\n", shadowEvalDesc)
	fmt.Fprintf(details, "  skill auto-promo.: %s\n", autoPromoteDesc)

	// The shared inbound handler, built ONCE for every factory-migrated channel
	// (Phase 2.1): channelwire factories receive it through Deps.Handler.
	relay := newApprovalRelay(k, stderr)
	turns := newTurns(k.LifecycleService().Suspending)
	chanHandler := turns.leftOver(relay.handle(turns.untilStopped(makeChannelHandler(k))))
	relay.parked, cutOff.turns = turns.letGo, turns
	channel.SweepWaiting(waitingDir(baseDir), forgottenMessage)
	cutOff.follow = relay.follow
	relay.files = inboundFiles(workspaceRoot(baseDir))

	// Every channel kind, built and started from its registered manifest
	// (Phase 2.1 PR 8): one uniform loop replaces the 34 hand-written
	// build+start pairs. The per-kind boot-banner label and the "disabled
	// (set ...)" hint live on the manifest (BannerLabel / DisabledHint;
	// empty hint = silent when unconfigured, matching the old push family).
	// Banner order follows Manifests() (sorted by display name) rather than
	// the old hand-ordering.
	//
	// Every configured channel's brief sink is teed below: Pulse briefs and
	// (M782) alert notifications share the same delivery surface. All
	// channels are multi-account now: one brief sink per instance.
	var allInsts [][]chanInstance
	for _, m := range channel.Manifests() {
		insts := wireInstances(channelwire.BuildKind(ctx, m.Kind, k.Bus(), chanHandler))
		relay.bind(insts)
		label := m.BannerLabel
		if label == "" {
			label = m.Kind
		}
		startInstances(channel.WithWaiting(ctx, waitingDir(baseDir), turns.gate), k.Bus(), stdout, details, stderr, m.Kind, label, m.DisabledHint, insts)
		allInsts = append(allInsts, insts)
	}
	if err := relay.start(ctx, k.Bus()); err != nil {
		fmt.Fprintf(stderr, "%s: approval relay: %v\n", brand.Binary, err)
		return 1
	}
	channelSinks := combineSinks(instanceSinks(ctx, allInsts...)...)

	// Pulse — the proactive heart (SPEC-03). On by default; the resident
	// engine runs on the daemon ctx so `agt halt`/SIGTERM/`agt shutdown`
	// stop it with everything else. AGEZT_PULSE=off disables it. When a channel
	// is configured, briefs tee to it (closes the Jarvis loop).
	if eng, pulseDesc := buildPulse(k, ward, model, stdout, channelSinks); eng != nil {
		eng.Start(ctx)
		// Publish the engine + the runtime watch registry (disk watches M767,
		// command probes M768): the adapter builds the observers (the daemon owns
		// the DiskUsage func and the warden) and registers them on the live engine.
		// The adapter ASKS for both; the answer is nil until this point.
		pulseEngine.set(eng)
		pulseWatch.set(pulseObserverAdmin{eng: eng, ward: ward, st: k.State()})
		// Reaper (#53, M903): each beat, scan for dead agents, degraded live agents,
		// and stale artifacts, and surface a low-severity brief when the pile grows.
		// Detection only — retire (graveyard), doctoring, and collect stay gated by
		// the agents/orders that choose to act. Fixed 30-day idle/stale window.
		const reaperWindow = 30 * 24 * time.Hour
		eng.AddObserver(pulse.NewReaperObserver(func() (int, int, int, int, int, int, int, int, int, int) {
			cut := time.Now().Add(-reaperWindow).UnixMilli()
			r := k.ReaperScan(cut, cut)
			return len(r.DeadAgents), len(r.DegradedAgents), len(r.MisconfiguredAgents), len(r.RetryPressure), len(r.RoutingPressure), len(r.RoutingForced), len(r.RoutingForcedFailed), len(r.RoutingForcedExhausted), len(r.RoutingUnstable), r.StaleArtifacts
		}))
		fmt.Fprintf(details, "  pulse            : %s\n", pulseDesc)
	} else {
		fmt.Fprintf(details, "  pulse            : disabled (AGEZT_PULSE=off)\n")
	}

	// Reflection (SPEC-05 §6). Always available via `agt reflect run`; set
	// AGEZT_REFLECT_EVERY (e.g. 24h) to also run a pass on a timer (mirrors
	// the Pulse ticker, on the daemon ctx). Absent → on-demand only.
	if reflectDesc := startReflectTicker(ctx, k, stdout); reflectDesc != "" {
		fmt.Fprintf(details, "  reflection       : %s\n", reflectDesc)
	} else {
		fmt.Fprintf(details, "  reflection       : on-demand (agt reflect run; set AGEZT_REFLECT_EVERY for a timer)\n")
	}

	if wbSweepDesc := startWorkboardSweepTicker(ctx, k, stdout); wbSweepDesc != "" {
		fmt.Fprintf(details, "  workboard sweep  : %s\n", wbSweepDesc)
	} else {
		fmt.Fprintf(details, "  workboard sweep  : on-demand (agt workboard sweep; set AGEZT_WORKBOARD_SWEEP_EVERY for a timer)\n")
	}

	// Brain distillation (M804). Always available via `agt memory
	// consolidate`; set AGEZT_BRAIN_DISTILL_EVERY (e.g. 24h) to run the
	// consolidation pass on a timer — the standing "sleep cycle" that merges
	// accumulated near-duplicate memories. Mirrors the reflection ticker.
	if bdDesc := startBrainDistillTicker(ctx, k, stdout); bdDesc != "" {
		fmt.Fprintf(details, "  brain distill    : %s\n", bdDesc)
	} else {
		fmt.Fprintf(details, "  brain distill    : on-demand (agt memory consolidate; set AGEZT_BRAIN_DISTILL_EVERY for a timer)\n")
	}

	// Operator profile (M1000): inject what we've learned about the operator into
	// every run, and synthesize it on a daily timer. Off with AGEZT_USER_PROFILE=off.
	if pdDesc := startProfileDistillTicker(ctx, k, profileOn, stdout); pdDesc != "" {
		fmt.Fprintf(details, "  user profile     : on, auto-synthesis %s (agt memory profile)\n", pdDesc)
	} else {
		fmt.Fprintf(details, "  user profile     : off\n")
	}

	// Web UI (SPEC-07) — the primary product surface. Default-on, loopback-bound,
	// and auto-opened in the desktop browser unless AGEZT_WEB_OPEN=off.
	webSurface := buildWebUI(ctx, k, baseDir, stdout)
	if webSurface.desc != "" {
		fmt.Fprintf(stdout, "  %s           : %s\n", bannerColor("web ui", "1;35"), webSurface.desc)
	} else {
		fmt.Fprintf(details, "  web ui           : disabled (AGEZT_WEB_ADDR=off; unset it to serve on 127.0.0.1:8787)\n")
	}

	// Tunnel (SPEC-07) — expose a local HTTP service (the Web UI, else the REST
	// API) through a supervised cloudflared/ngrok/tailscale/custom binary.
	// Off unless AGEZT_TUNNEL or AGEZT_TUNNEL_CMD is set; the operator opts in
	// explicitly since this makes the service publicly reachable.
	if tun := buildTunnel(ctx, stdout, webSurface); tun != nil {
		publicTunnel.set(tun)
		if tun.desc != "" {
			fmt.Fprintf(stdout, "  tunnel           : %s\n", tun.desc)
		}
	} else {
		fmt.Fprintf(details, "  tunnel           : disabled (set AGEZT_TUNNEL=cloudflare|ngrok|tailscale|tailscale-funnel or AGEZT_TUNNEL_CMD)\n")
	}

	// OpenAI-compatible API (P7-API-01) — POST /v1/chat/completions,
	// POST /v1/responses, and GET /v1/models so any OpenAI client drives Agezt
	// through the same tool-loop + Edict + journal. Off unless AGEZT_API_ADDR is
	// set; loopback + token.
	if apiDesc := buildOpenAIAPI(ctx, k, tenantReg, baseDir, stdout); apiDesc != "" {
		fmt.Fprintf(stdout, "  openai api       : %s\n", apiDesc)
	} else {
		fmt.Fprintf(details, "  openai api       : disabled (set AGEZT_API_ADDR, e.g. 127.0.0.1:8799)\n")
	}

	// Outbound webhooks (P7-API-02) — POST journal events to operator-configured
	// endpoints (HMAC-signed), so external systems react to Agezt in real time.
	// Runs on the daemon ctx (halt/shutdown stop it). Off unless AGEZT_WEBHOOKS
	// is set.
	if whDesc := buildWebhooks(ctx, k, stdout); whDesc != "" {
		fmt.Fprintf(stdout, "  webhooks         : %s\n", whDesc)
	} else {
		fmt.Fprintf(details, "  webhooks         : disabled (set AGEZT_WEBHOOKS, e.g. https://host/hook|agent.>|secret)\n")
	}

	// Anomaly auto-halt (SPEC-06 §5): a global tool-call-rate circuit breaker
	// that auto-halts the kernel if a runaway/looping agent floods tool calls.
	// On by default; AGEZT_ANOMALY_MAX_TOOLCALLS=0 disables.
	fmt.Fprintf(details, "  anomaly halt     : %s\n", buildAnomaly(ctx, k, stdout))

	// Alert notifications (M782): push warning/critical alerts — run failures,
	// blocked egress, budget/rate trips, halts — to the configured channels, so
	// the operator hears about problems without the console open. Opt-in via
	// AGEZT_ALERT_NOTIFY=1; uses the same sinks Pulse briefs go through.
	fmt.Fprintf(details, "  alert notify     : %s\n", buildAlertNotify(ctx, k, channelSinks))

	// draining flips true at shutdown so /readyz reports not-ready and the daemon
	// drains in-flight runs before exiting (M136). Shared with buildRESTAPI's
	// readiness probe; an atomic so the shutdown goroutine and the HTTP handler
	// race cleanly.
	var draining atomic.Bool

	// Native REST API (P7-API-02) — first-party /api/v1 surface: submit runs
	// (sync or SSE), inspect a run's journaled arc, health/models. Same governed
	// loop as `agt run`. Off unless AGEZT_REST_ADDR is set; loopback + token.
	// The REST mailbox holds the CONTRACT's port too (W3.59). A daemon with no
	// board hands the REST API a nil PORT (not a nil concrete store): the
	// mailbox answers 503, which is what a daemon without a board owes its
	// SDK clients.
	var restBoard boardapi.Store
	if boardErr == nil {
		restBoard = boardPort(boardStore)
	}
	if restDesc := buildRESTAPI(ctx, k, tenantReg, baseDir, &draining, restBoard, boardNotify, updateSvc, stdout); restDesc != "" {
		fmt.Fprintf(stdout, "  rest api         : %s\n", restDesc)
	} else {
		fmt.Fprintf(details, "  rest api         : disabled (set AGEZT_REST_ADDR, e.g. 127.0.0.1:8800)\n")
	}

	// Wire operator-initiated outbound (`agt send`, M142) to the live channels.
	// Built from the channels actually constructed above so a kind only sends when
	// it's configured; senders journal channel.outbound via each channel's Send.
	liveChannels := map[string]channel.Channel{}
	// Every channel is multi-account: register every instance by its instance key
	// ("telegram", "telegram#bot2", "email#work", …).
	registerInstances(liveChannels, allInsts...)
	// Record which channels actually started, so the Channels wizard can show
	// "live" vs merely "configured (restart to start)".
	liveKinds := make([]string, 0, len(liveChannels))
	for k := range liveChannels {
		// An instance key may be "kind#label"; the per-kind "live" flag keys off
		// the base kind, so any live instance lights up the manifest.
		base, _, _ := strings.Cut(k, "#")
		liveKinds = append(liveKinds, base)
	}
	channel.SetLive(liveKinds)
	channel.SetLiveInstances(liveChannelKeys(liveChannels))
	// channelTargets resolves a send target to one or more live channels. An exact
	// instance key ("email#work") hits that one instance; a bare kind ("email")
	// fans out to every instance of that kind (the default + all "#label"
	// accounts). For a single-account kind this is exactly one channel — identical
	// to the pre-multi-account behavior.
	channelTargets := func(target string) []channel.Channel {
		var out []channel.Channel
		for _, key := range instanceMatch(liveChannelKeys(liveChannels), target) {
			if ch, ok := liveChannels[key]; ok {
				out = append(out, ch)
			}
		}
		return out
	}
	channelSend := func(sctx context.Context, kind, id, text string) error {
		chs := channelTargets(kind)
		if len(chs) == 0 {
			return fmt.Errorf("channel %q not configured", kind)
		}
		var firstErr error
		for _, ch := range chs {
			if err := ch.Send(sctx, channel.Outbound{ChannelID: id, Text: text, Priority: channel.PriorityNotify}); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		return firstErr
	}
	channelSendMedia := func(sctx context.Context, kind, id, text string, atts []channel.Attachment) error {
		chs := channelTargets(kind)
		if len(chs) == 0 {
			return fmt.Errorf("channel %q not configured", kind)
		}
		var firstErr error
		for _, ch := range chs {
			if err := ch.Send(sctx, channel.Outbound{ChannelID: id, Text: text, Attachments: atts, Priority: channel.PriorityNotify}); err != nil && firstErr == nil {
				firstErr = err
			}
		}
		return firstErr
	}
	liveSender.set(channelSend)

	// Late registry phase (Phase 2.2 PR 5): Set.ConfigureLate wires the specs
	// that need live infrastructure, at the exact point their hand-wired Binds
	// used to run. notify (M143) gets the channel sender + operator allowlist
	// (destinations stay pinned to each channel's configured allowlist — the
	// agent supplies only text); send_media gets the media sender + the
	// artifact store so it can resolve a ref to bytes; board (M647) gets the
	// SAME store instance the control plane and REST mailbox write through
	// (opened once, before the servers) plus boardNotify, so each post
	// journals a board.posted event (M656) a standing order can trigger on —
	// or board.dm.<recipient> for an addressed message (M788) — and one
	// agent's post wakes another. The posting run's correlation ties into
	// `agt why`.
	// The tool takes the CONTRACT's port (W3.59) — the conversion happens here,
	// while the value is still the concrete store, so a board that could not be
	// opened stays a nil PORT and leaves the tool unbound.
	lateBoard := boardPort(boardStore)
	if boardErr != nil {
		lateBoard = nil // spec leaves the tool unbound; error surfaced below
	}
	// Tool late-bind + seed/banner steps as a flat table (Phase 2.6 3a) so the
	// sequence is scannable — and a natural place to time steps later. Each run
	// func either prints its own (conditional / multi-line) banner output
	// directly, or returns one ready-made banner line as desc. Banner text and
	// order are unchanged. Only the first step is fatal; every other step is
	// best-effort and surfaces its own failures without blocking startup.
	bootSteps := []bootStep{
		{
			// Late registry phase (Phase 2.2 PR 5): Set.ConfigureLate wires the
			// specs that need live infrastructure, at the exact point their
			// hand-wired Binds used to run. notify (M143) gets the channel sender
			// + operator allowlist (destinations stay pinned to each channel's
			// configured allowlist — the agent supplies only text); send_media
			// gets the media sender + the artifact store so it can resolve a ref
			// to bytes; board (M647) gets the SAME store instance the control
			// plane and REST mailbox write through (opened once, before the
			// servers) plus boardNotify, so each post journals a board.posted
			// event (M656) a standing order can trigger on — or
			// board.dm.<recipient> for an addressed message (M788) — and one
			// agent's post wakes another. The posting run's correlation ties
			// into `agt why`.
			name: "late-configure tools", fatal: true,
			run: func() (string, error) {
				if err := toolSet.ConfigureLate(toolregapi.LateDeps{
					KernelDeps: toolregapi.KernelDeps{
						Bus:             busPort(k.Bus()),
						Artifacts:       k.ArtifactIndex(),
						Lake:            lakeStore(k),
						Journal:         journalPort(k.Journal()),
						BaseDir:         baseDir,
						Stdout:          stdout,
						Reasoning:       reasoningPort(k),
						WorkflowRunner:  workflowPort(k),
						WorkboardRunner: workboardPort(k),
						MCP:             mcpPort(k),
						Standing:        standingPort(k),
						AgentLookup:     agentLookup(k),
						Schedules:       schedulesPort(k),
						SkillForge:      skillForgePort(k),
						SkillBundles:    skillBundlesPort(k),
					},
					ChannelSend:      channelSend,
					ChannelSendMedia: channelSendMedia,
					ArtifactBytes:    artifactBytes(k),
					Board:            lateBoard,
					BoardNotify:      boardNotify,
				}); err != nil {
					return "", err
				}
				if len(notifyTargets) > 0 {
					fmt.Fprintf(details, "  notify tool      : enabled (%d channel(s) the agent can ping)\n", len(notifyTargets))
					fmt.Fprintf(details, "  send_media tool  : enabled (the agent can send images/voice/files to the operator)\n")
				}
				return "", nil
			},
		},
		{
			// The schedule/runs/standing tools were wired to the live kernel by
			// their registry specs' Configure hooks (toolSet.Configure, just
			// after Open); only the boot banner remains here.
			name: "schedule tool",
			run: func() (string, error) {
				if k.Schedules() == nil {
					return "", nil
				}
				return "  schedule tool    : enabled (the agent can schedule its own future runs)", nil
			},
		},
		{
			// Board banner / failure surface — the bind itself ran in ConfigureLate.
			name: "board tool",
			run: func() (string, error) {
				if boardErr != nil {
					fmt.Fprintf(stderr, "%s: board tool unavailable: %v\n", brand.Binary, boardErr)
					return "", nil
				}
				return "  board tool       : enabled (agents share a persistent message board)", nil
			},
		},
		{
			// The skill tool was bound to the kernel's Forge (M648) by its
			// registry spec's Configure hook; the banner + the Forge-dependent
			// seeding stay here.
			name: "skill tool + marketplace",
			run: func() (string, error) {
				fg := k.Forge()
				if fg == nil {
					return "", nil
				}
				fmt.Fprintf(details, "  skill tool       : enabled (the agent can author and manage its own skills)\n")

				// Seed the built-in skill bundles baked into the binary (M852), so
				// capabilities like full browser automation work out of the box — the
				// agent gets a ready, active skill with its scripts on disk. Idempotent
				// (content-addressed); best-effort — a seed failure never blocks startup.
				if seeded, serr := skill.SeedBuiltins(fg, ""); serr != nil {
					fmt.Fprintf(stderr, "  built-in skills  : partial (%v)\n", serr)
				} else if len(seeded) > 0 {
					names := make([]string, 0, len(seeded))
					for _, s := range seeded {
						names = append(names, s.Name)
					}
					fmt.Fprintf(details, "  built-in skills  : seeded (%s)\n", strings.Join(names, ", "))
				}
				// Wire the capability marketplace (M-market): the built-in "Official"
				// catalogue (skill/MCP/tool packs) is a plugin the kernel must not import,
				// so it's injected here with this kernel's Forge + MCP as the install
				// targets. Install materializes packs into those existing subsystems. The
				// composite Library also serves synced remote marketplaces from the Store
				// cache (Phase 2); the Syncer fetches them under netguard.
				marketStore := market.NewStore(baseDir)
				k.SetMarket(market.NewManager(market.Config{
					Library: builtinMarketLibrary(marketStore),
					Store:   marketStore,
					Skills:  fg,
					MCP:     k.MCPRegistryService(),
					Now:     func() int64 { return time.Now().UnixMilli() },
					Verify:  func(p market.Pack) (bool, error) { return market.VerifyPack(p, "") },
					Syncer:  market.NewSyncer(),
				}))
				return "  marketplace      : enabled (built-in Official + synced remotes; `agt market`)", nil
			},
		},
		// The introspect (M682) and overseer (M850) tools were bound to the live
		// kernel by their registry specs' Configure hooks; banners stay here.
		{name: "introspect tool", run: func() (string, error) {
			return "  introspect tool  : enabled (the agent can read the daemon's own live state)", nil
		}},
		{name: "overseer tool", run: func() (string, error) {
			return "  overseer tool    : enabled (a brain agent can supervise & intervene on the fleet)", nil
		}},
		{
			// Seed the built-in guardian agents (M961): the daemon's internal
			// self-healing fleet (health / doctor / stuck / budget / routing-429 /
			// code), each a System-marked agent with an event or cadence trigger,
			// wielding the tools bound just above. Idempotent by slug (an operator
			// who pauses/removes one is respected); best-effort — a seed failure
			// never blocks startup.
			name: "built-in guardians",
			run: func() (string, error) {
				guards, gerr := seedBuiltInGuardians(k)
				if gerr != nil {
					fmt.Fprintf(stderr, "  built-in guardians: partial (%v)\n", gerr)
					return "", nil
				}
				created := 0
				for _, g := range guards {
					if g.Created {
						created++
					}
				}
				if created > 0 {
					return fmt.Sprintf("  built-in guardians: seeded %d (health, doctor, stuck, budget, routing, code)", created), nil
				} else if len(guards) > 0 {
					return fmt.Sprintf("  built-in guardians: present (%d)", len(guards)), nil
				}
				return "", nil
			},
		},
		{
			// code_exec wiring — the bus bind (M683, code.executed events) and the
			// Conductor's Verifier backend (M997) — moved to its registry spec's
			// Configure hook. Only the banner remains; the type assertion here is
			// display-only (Languages() isn't on toolapi.Tool).
			name: "code_exec tool",
			run: func() (string, error) {
				if ce, ok := tools["code_exec"].(*codeexec.Tool); ok {
					return fmt.Sprintf("  code_exec tool   : enabled (the agent can write & run code: %s)", strings.Join(ce.Languages(), ", ")), nil
				}
				return "", nil
			},
		},
		{
			// The tool_forge tool (M794) was bound to the live kernel by its
			// registry spec's Configure hook; the banner stays.
			name: "tool_forge tool",
			run: func() (string, error) {
				promoteMode := "auto-promotes tested tools"
				if !autoPromoteScriptTools {
					promoteMode = "operator promotes"
				}
				return "  tool_forge tool  : enabled (the agent can build its own tools; " + promoteMode + ")", nil
			},
		},
		// The workflow (M802) and workboard tools were bound to the live kernel
		// by their registry specs' Configure hooks; banners stay.
		{name: "workflow tool", run: func() (string, error) {
			return "  workflow tool    : enabled (the agent can author & run workflows)", nil
		}},
		{name: "workboard tool", run: func() (string, error) {
			return "  workboard tool   : enabled (agents can coordinate through durable tasks)", nil
		}},
		{
			// The MCP self-install tool (M796) was bound by its registry spec's
			// Configure hook; auto-attach every ENABLED registered server here (it
			// needs the daemon ctx). Per-server failures are reported, never fatal
			// — one broken server must not take the daemon down.
			//
			// The attachments are the EXTENSIONS MODULE's (W3.76w): the boot path
			// asks the module's face, and a daemon with no module has nothing to
			// attach.
			name: "mcp servers",
			run: func() (string, error) {
				registered := k.MCPRegistrationCount()
				if registered == 0 {
					return "  mcp self-install : enabled (the agent can attach MCP servers at runtime; Edict mcp.install gates it)", nil
				}
				svc := k.MCPRegistryService()
				if svc == nil {
					return "  mcp servers      : registered but no registry module to attach them with", nil
				}
				attached, failures := svc.AttachEnabledMCPServers(ctx)
				fmt.Fprintf(details, "  mcp servers      : %d attached of %d registered\n", len(attached), registered)
				for name, aerr := range failures {
					fmt.Fprintf(stdout, "  mcp server %s: could not be started: %v\n", name, aerr)
				}
				return "", nil
			},
		},
	}
	for _, step := range bootSteps {
		desc, err := step.run()
		if err != nil {
			if step.fatal {
				fmt.Fprintf(stderr, "%s: %s: %v\n", brand.Binary, step.name, err)
				return 1
			}
			continue // best-effort steps report their own failures inside run
		}
		if desc != "" {
			fmt.Fprintln(details, desc)
		}
	}

	// Scheduled intents (autonomy) — fire operator-configured intents on a timer
	// through the governed loop. Runs on the daemon ctx (halt/shutdown stop it).
	// Off unless AGEZT_SCHEDULE is set.
	// AGEZT_SCHEDULE_NOTIFY=on (M152) delivers each scheduled run's answer to the
	// operator's configured channels, so a proactive digest reaches them rather than
	// only landing in the journal. Reuses the channel allowlists + sender.
	var onScheduledAnswer func(context.Context, string, string)
	if dcfg.Misc.ScheduleNotify && len(notifyTargets) > 0 {
		onScheduledAnswer = func(dctx context.Context, id, answer string) {
			deliverScheduled(dctx, channelSend, notifyTargets, id, answer)
		}
	}
	chatReply := scheduleReply{live: liveChannels, stderr: stderr, remember: rememberAnswer(k.Bus().Publish)}
	cutOff.reply, cutOff.onScheduled = chatReply, onScheduledAnswer
	if schedDesc := buildCadence(ctx, k, schedStore, workspaceRoot(baseDir), stdout, onScheduledAnswer, chatReply, cutOff); schedDesc != "" {
		fmt.Fprintf(details, "  schedule         : %s\n", schedDesc)
	} else {
		fmt.Fprintf(details, "  schedule         : disabled (set AGEZT_SCHEDULE, e.g. \"1h=summarise new commits\")\n")
	}

	// Background update checker (M860): when updateSvc.CheckInterval > 0, a
	// goroutine fires on that interval. If an update is found, it is
	// auto-applied after the daemon drains (idle). The journal receives an
	// event so the update is auditable. The watchdog is signalled to restart
	// with the new binary; if the update failed the daemon stays running —
	// fail-safe: human must investigate.
	if updateSvc != nil && updateSvc.CheckInterval() > 0 {
		go startUpdateChecker(ctx, k, updateSvc, func() { publicTunnel.get().close(stdout) }, stdout, stderr)
		fmt.Fprintf(details, "  auto-update      : enabled (check every %s)\n", updateSvc.CheckInterval())
	} else if updateSvc != nil {
		fmt.Fprintf(details, "  auto-update      : check-only (set AGEZT_UPDATE_CHECK_INTERVAL to enable auto-apply)\n")
	}

	// Standing-order runner (SPEC-16 §4): wakes an order's governed plan on its
	// event/cron triggers, bounded by its budget + trust ceiling, then briefs the
	// result to the order's configured channel. Wired here (after channelSend +
	// notifyTargets) so briefing can reuse the channel allowlists + sender.
	// briefTargets is the recipient allowlist per channel kind for standing-order
	// briefings: the notify channels (telegram/slack/discord) plus the outbound
	// webhook's allowlist, so an order's `--channel webhook` reaches it too.
	briefTargets := map[string][]string{}
	for kind, ids := range notifyTargets {
		briefTargets[kind] = ids
	}
	if _, ok := liveChannels["webhook"]; ok {
		if wh := dcfg.Misc.WebhookChannels; len(wh) > 0 {
			briefTargets["webhook"] = wh
		}
	}
	standingBrief := func(bctx context.Context, kind, text string) {
		for _, recip := range briefTargets[kind] {
			_ = channelSend(bctx, kind, recip, text)
		}
	}
	standingDesc, fireStandingNow := buildStandingRunner(ctx, k, standingStore, standingBrief, cutOff)
	standingRunner.set(fireStandingNow)
	cutOff.brief = func(bctx context.Context, id, answer string) {
		if o, ok := standingStore.Get(id); ok {
			if text, ok := standing.BriefText(o, answer); ok {
				standingBrief(bctx, o.BriefingChan, text)
			}
		}
	}
	fmt.Fprintf(details, "  standing orders  : %s\n", standingDesc)
	// Resume interrupted runs (M1002): re-dispatch any run that a prior restart —
	// stop/start, self-update, or hard kill — left mid-flight, so ongoing work
	// survives the interruption. Runs the roster + run infra armed just above.
	cutOff.settleTask = srv.CloseWorkboardRun
	for _, l := range cutOff.lost {
		go srv.CloseWorkboardRun(l.corr, l.id, "", "", errStopped)
	}
	fmt.Fprintf(details, "  run resume       : %s\n", buildResumer(ctx, k, cutOff))
	close(turns.resumed)
	if tenantReg != nil {
		go openInterruptedTenants(ctx, tenantReg, stderr)
	}
	// Self-repair posts to the board when it escalates. It takes the
	// CONTRACT's port (W3.59), and the conversion happens HERE: a nil
	// *board.Store handed to the Mailbox interface would be a NON-NIL
	// interface, the callee's nil check would not fire, and the first
	// escalation would dereference a board that is not there.
	fmt.Fprintf(details, "  auto repair      : %s\n", selfrepair.WireAutoRepair(ctx, selfrepairPorts(k), repairSource, boardPort(boardStore), boardNotify))

	// Workflow triggers (M799): arm cron/event triggers for ENABLED workflows.
	// The runner consults the store live, so canvas/CLI saves take effect
	// without a restart; each firing runs the graph under its own correlation
	// (the workflow.* journal arc is the audit trail either way).
	//
	// The fire goes through the kernel so the trigger's source rides the run's
	// provenance: a cron-triggered run is journalled as source:"cron" and an
	// event-triggered one as source:"event" — never as "manual", which is what
	// a run without a trigger is.
	wfFire := k.FireWorkflow
	wfLast, err := workflow.LastCron(k.Journal(), k.Workflows().List(), time.Now())
	if err != nil {
		fmt.Fprintf(os.Stderr, "workflows: when they last ran cannot be read: %v\n", err)
	}
	if err := workflow.StartTriggers(ctx, k.Bus(), k.Workflows(), workflow.RunnerConfig{LastCron: wfLast, Paused: k.LifecycleService().IsHalted}, wfFire); err != nil {
		fmt.Fprintf(stdout, "  workflows        : trigger runner failed to start: %v\n", err)
	} else {
		cron, evt, hook := 0, 0, 0
		for _, w := range k.Workflows().List() {
			if !w.Enabled {
				continue
			}
			switch w.TriggerSpec().Kind {
			case "cron":
				cron++
			case "event":
				evt++
			case "webhook":
				hook++
			}
		}
		fmt.Fprintf(details, "  workflows        : %d defined (%d cron + %d event + %d webhook trigger(s) armed)\n", len(k.Workflows().List()), cron, evt, hook)
	}

	fmt.Fprintf(details, "  client commands  : %s run | halt | resume | why <id> | journal verify\n", brand.CLI)
	if !verbose {
		fmt.Fprintf(stdout, "  data             : %s\n", baseDir)
		fmt.Fprintf(stdout, "  every setting    : %s --verbose, or `%s doctor` while it runs\n", brand.Binary, brand.CLI)
	}
	fmt.Fprintf(stdout, "Press Ctrl+C to stop.\n")

	// With --verbose, stream events to stdout — but SKIP the
	// high-rate ephemeral chunks (llm.token, llm.reasoning). With autonomous
	// agents running, those fire hundreds of times per run and bury the console
	// in "[evt seq=0 kind=llm.reasoning …]" noise (M826; mirrors the CLI filter
	// from M819). The meaningful lifecycle events (task/tool/run/…) still print.
	if verbose {
		sub, err := k.Bus().Subscribe(">", 256)
		if err == nil {
			go func() {
				for ev := range sub.C {
					if ev.Kind == event.KindLLMToken || ev.Kind == event.KindLLMReasoning {
						continue
					}
					fmt.Fprintf(stdout, "  [evt seq=%d kind=%s subject=%s]\n", ev.Seq, ev.Kind, ev.Subject)
				}
			}()
			defer sub.Cancel()
		}
	}

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	// Also block on the control-plane's shutdown channel so `agt
	// shutdown` reaches the same orderly exit path as SIGTERM. The
	// opapi.Shutdown handler ACKs the client first, then closes this
	// channel; main() unblocks here and drops into the existing
	// halt-then-exit sequence.
	select {
	case s := <-sig:
		fmt.Fprintf(stdout, "\n%s: shutting down (signal=%v)...\n", brand.Binary, s)
	case <-srv.Shutdown():
		fmt.Fprintf(stdout, "\n%s: shutting down (requested via %s shutdown)...\n", brand.Binary, brand.CLI)
	}

	// Graceful drain (M136): flip readiness to not-ready FIRST — /readyz now
	// reports "draining", so a load balancer / k8s readiness probe stops routing
	// new traffic here while the process stays alive. Then wait (bounded) for
	// in-flight runs to finish before halting them, so a rolling restart doesn't
	// kill work mid-flight. AGEZT_DRAIN_TIMEOUT tunes the wait (default 15s; 0 =
	// no wait, the old immediate-halt behavior).
	draining.Store(true)
	// Durable resume (M1002): classify in-flight runs as resumable and notify them
	// BEFORE the drain/cancel below, so a run still cancelled at the end of the
	// drain window keeps its ticket (→ resumed on restart) rather than being
	// recorded as operator-cancelled and dropped. Cooperating agents also get the
	// whole drain window to wrap up. Idempotent with the Suspend inside Close.
	if k != nil {
		n := 0
		for _, open := range openKernels(k, tenantReg) {
			n += open.Suspend("shutdown")
		}
		if n > 0 {
			fmt.Fprintf(stdout, "  suspend: %d in-flight run(s) marked to resume on restart\n", n)
		}
	}
	// Deliberately a LIVE env read at shutdown time (not daemonconfig.Load):
	// the Config Center live-applies edits via os.Setenv, so an operator can
	// retune the drain window without a restart.
	drainTimeout := 15 * time.Second
	if v := os.Getenv(brand.EnvPrefix + "DRAIN_TIMEOUT"); v != "" {
		if d, err := time.ParseDuration(v); err == nil && d >= 0 {
			drainTimeout = d
		}
	}
	if k != nil && drainTimeout > 0 {
		active := func() int { return underWay(openKernels(k, tenantReg)) }
		if n := active(); n > 0 {
			fmt.Fprintf(stdout, "  draining: waiting up to %s for %d in-flight run(s)...\n", drainTimeout, n)
			if drainWait(active, drainTimeout) {
				fmt.Fprintf(stdout, "  drained: all in-flight runs completed\n")
			} else {
				fmt.Fprintf(stdout, "  drain timeout: %d run(s) still in flight — cancelling\n", active())
			}
		}
	}

	cancel()
	// Give any still-in-flight runs a moment to react to halt.
	deadline := time.Now().Add(2 * time.Second)
	for k != nil && !k.LifecycleService().IsHalted() && time.Now().Before(deadline) {
		k.LifecycleService().HaltForShutdown()
		time.Sleep(50 * time.Millisecond)
	}
	return 0
}

// drainWait blocks until active() reports 0 (drained → true) or timeout elapses
// (→ false), polling every 100ms. The graceful-shutdown helper (M136), extracted
// so the wait logic is testable without standing up the whole daemon. timeout<=0
// means "don't wait": true only if nothing is in flight already.
func drainWait(active func() int, timeout time.Duration) bool {
	if timeout <= 0 {
		return active() == 0
	}
	deadline := time.Now().Add(timeout)
	for active() > 0 {
		if !time.Now().Before(deadline) {
			return false
		}
		time.Sleep(100 * time.Millisecond)
	}
	return true
}

// defaultChannelHistory is the per-conversation context window (in messages) the
// channels give the agent when AGEZT_CHANNEL_HISTORY is unset. Small enough to
// bound token cost, large enough for genuine multi-turn chat. 0 disables.
const defaultChannelHistory = 10

// channelHistoryLimit reads AGEZT_CHANNEL_HISTORY (messages of prior conversation
// to include as context); defaults to defaultChannelHistory, 0 disables, a
// malformed/negative value falls back to the default.
func channelHistoryLimit() int {
	v := strings.TrimSpace(os.Getenv(brand.EnvPrefix + "CHANNEL_HISTORY"))
	if v == "" {
		return defaultChannelHistory
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 0 {
		return defaultChannelHistory
	}
	return n
}

// makeChannelHandler builds the inbound handler shared by every channel. It gives
// the agent multi-turn context (M144): when prior conversation exists for this
// (kind, channel id), it prepends a compact transcript so a follow-up like "and
// tomorrow?" is understood, then runs the governed loop under the message's
// correlation. With no prior context (or history disabled) it runs the raw
// message text — unchanged first-turn behavior.
