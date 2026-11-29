# AGEZT Architecture — Codemap & System Overview

> **Scope:** the entire repository: Go daemon, CLI, kernel, plugins, SDKs, React console, build and CI tooling.
> **Snapshot:** analysed on 2026-10-02 against the working tree at `main` HEAD `f9e2c573`, including the
> ~500 uncommitted files. Every claim was read from source on disk, not from `docs/*.md`. Those docs are
> useful for vocabulary but several are stale; see [§9](#9-verified-findings-register).
> **Language:** English. File/line references use `path:line`.

> **⚠️ This codemap is a 2026-10-02 snapshot, and the tree has moved a long way since.** The program
> has shipped **W0 → W5.47** in the eight weeks since: the import ratchet and the forbidden-call
> ratchet are both at **zero**, the daemon's public surface fell from 284 verbs to **105**, the
> control plane's from 437 methods to **5 exported**, the hand-written route and operation tables are
> **gone** (203 derived console routes, 324 typed operations), and the feature logic that lived in
> `kernel/runtime` now lives in eleven modules under `kernel/modules/*`.
>
> **The measured current state lives in [22-current-state.md](22-current-state.md)** — read that
> first, then use this codemap for *where a thing is*, not for *how many of them there are*.
> Numbers in the pages below that describe the tree as it was on 2026-10-02 are the baseline; where
> one is now simply false, [22](22-current-state.md) carries the measured value and
> [20](20-target-architecture.md) carries the scorecard.

This folder is a **codemap**. For every package it says what it is, which files it has, what each file
does, what it persists, which events it emits, how it is wired, and how to extend it. Start with this
page, then open the area document you need.

---

## 1. Document index

| # | Document | Covers | Size |
|---|---|---|---|
| 00 | **this file** | System overview, layering, package index, end-to-end flows, findings register, glossary | — |
| 01 | [01-daemon-boot-cmd-agezt.md](01-daemon-boot-cmd-agezt.md) | `cmd/agezt` composition root, the 50-step boot sequence, every `AGEZT_*` env var, `AGEZT_HOME` layout, `daemonconfig`, `internal/*`, Makefile/scripts/installers, `tools/*` gates, CI workflow | ~690 lines |
| 02 | [02-cli-cmd-agt.md](02-cli-cmd-agt.md) | `agt` CLI: dispatch/router/help, how it dials the daemon, offline vs daemon commands, complete command table, all 233 files | ~700 lines |
| 03 | [03-control-plane-and-http.md](03-control-plane-and-http.md) | `kernel/controlplane` protocol and the **324 typed operations** it serves, `httpserver`, Web UI Go side (**0 hand-written routes** — 203 derived console routes + 21 console-native endpoints), REST, OpenAI-compatible API, `agentgw`, `auth`, `streamlimit`, `tunnel`, outbound `webhook`; HTTP-edge security; SSE path | ~1300 lines |
| 04 | [04-agent-runtime.md](04-agent-runtime.md) | the loop (`kernel/modules/runs/agent`), the run engine (`kernel/modules/runs/runner`), `kernel/runtime` (+`lifecycle`, `accessors`, `compose`, `types`), policy hook, delegation, steering/intervention, compaction, resume, planner, assure/proof, tool registry | ~730 lines |
| 05 | [05-governance-routing-security.md](05-governance-routing-security.md) | `governor` routing/budgets/breakers, `catalog`, `creds` vault + `sigv4`, `chatgptauth`, `settings`, `configcenter`, `executionprofile`, **Edict** policy, `warden`, `netguard`, `envscrub`, `redact`, `approval`, `seat`, `tenant`, `tenantctx`, `state` | ~720 lines |
| 06 | [06-data-memory-state.md](06-data-memory-state.md) | `event` (170 kinds, registry closed — W1.6), `journal` (BLAKE3 chain), `bus`, `ulid`, `filestore`, `memory`, `worldmodel`, `datalake`, `artifact`, `board`, `workboard`, `okr`, `taste`, `anomaly`, `alerter`; the store table | ~680 lines |
| 07 | [07-autonomy-and-extensibility.md](07-autonomy-and-extensibility.md) | `roster`, `cadence`(+`systemtasks`), `scheduler`, `standing`, `pulse`, `selfrepair`, `skill`, `market`, `plugin`, `mcp`, `acp`, `acpcatalog`, `workflow`, `workflowexec`, `update`, `toolbox`, `channel`, `channelwire`, `stt`, `voicetool`, `imagetool`, `reranktool`; how wakes become governed runs | ~1860 lines |
| 08 | [08-providers.md](08-providers.md) | Provider contract, 8 wire adapters + `compat` factory, sidecars (embed/voice/image/rerank), `providers/boot` boot/reload, ChatGPT subscription, Bedrock/Vertex auth, `plugins/sdk`, `mcpbridge` | ~790 lines |
| 09 | [09-channels.md](09-channels.md) | `Channel` interface, 25 transport packages → 34 channel kinds, `builtinchannels` factories, multi-account `ENV#label`, inbound → run → reply | ~655 lines |
| 10 | [10-tools.md](10-tools.md) | Tool contract, catalog of 30 registered tools + 10 browser verbs, code_exec/shell/file/browser/research/council/conductor/overseer, guardians, built-in market and skills | ~550 lines |
| 11 | [11-frontend-console.md](11-frontend-console.md) | React 19 console: build→embed, hash routing, nav IA (36 views), data layer/SSE, design system, every file, guard tests, e2e | ~670 lines |
| 12 | [12-sdks-and-contract.md](12-sdks-and-contract.md) | Go/Python/Rust/TypeScript SDKs, parity matrix, `contract/` fixtures + codegen, `sdkgen`, API stability | ~450 lines |
| 20 | [20-target-architecture.md](20-target-architecture.md) | **The redesign:** structural faults F1–F4, principles P1–P8 (each enforced), layer stack L0–L7, the three pipelines (Operation / Run / Tool), module catalogue, platform layer, exit metrics. **§8 is the scorecard, now measured** | proposal + measured scorecard |
| 21 | [21-migration-roadmap.md](21-migration-roadmap.md) | How to get there: waves W0–W5, PR slices, domain migration order, risk register, open owner decisions. **Every W0–W5 row is marked done through W5.47** | proposal + per-slice log |
| 22 | [22-current-state.md](22-current-state.md) | **The measured current state (2026-11-29):** gate state, the scorecard with a met / not-met verdict per row, what is structurally done, what is **not** done, the layer roll-up, and the open work in order | ~350 lines |

**How to use it**
- *"Where does X happen?"* Find the package in [§5](#5-package-index) and open its document.
- *"What happens when …?"* Read the flows in [§6](#6-end-to-end-flows). Each flow links to the document with the full detail.
- *"Is this safe to change?"* Every area document ends with **Extension points** and **Gotchas / invariants** sections.

---

## 2. What AGEZT is (one paragraph)

AGEZT is a self-hosted **agentic operating system** written stdlib-first in Go (5 direct third-party
dependencies). It ships two binaries:
- **`agezt`**, a long-running daemon that hosts the kernel.
- **`agt`**, the operator CLI.

A React console is compiled into the daemon. The daemon runs a fleet of durable, named agents. Every
model call goes through the **governor** (routing, fallback chains, budgets, circuit breakers). Every
tool call is gated by the **Edict** policy engine (allow / ask a human / deny). Every step is appended
to a **BLAKE3 hash-chained journal**, which is the single source of truth and the basis of `agt why`.
Agents wake from schedules, standing orders, Pulse observations, workflows, channel messages
(34 channel kinds) or API calls. All of them run under one correlation id per run.

---

## 3. The system at a glance

### 3.1 Size (non-generated, tracked files)

**Measured 2026-11-29** (the 2026-10-02 baseline is in the note under the table). Production = tracked
`.go` files excluding `*_test.go`; lines are physical lines with blank lines included.

| Area | Go packages | Production files | Non-test Go lines | Notes |
|---|---|---|---|---|
| `cmd/` (`agezt`, `agt` + 9 subpkgs) | 11 | 299 | 48,314 | `cmd/agt` alone is 233 files |
| `kernel/` | 238 | 1,228 | 153,441 | `contract` 53 pkgs · `platform` 18 · `modules` 50 · `app` 66 · 8 transports; `controlplane` 101 files, `runtime` 52 |
| `plugins/` | 81 | 286 | 44,656 | providers, channels, tools, built-in seeds, plugin SDK, mcpbridge |
| `internal/` | 5 | 5 | 558 | brand, paths, atomicfile, strutil |
| `sdk/` (Go) | 1 | 6 | 692 | + Python, Rust, TypeScript SDKs |
| `tools/` | 12 | 20 | 6,623 | repo gates and generators |
| `examples/` | 1 | 1 | 78 | demos |
| **Go total** | **349** | **1,845** | **254,362** | (+ **309,518** test lines in 2,045 `_test.go` files) |
| `frontend/src` | — | — | ~66.6k TS/TSX | 36 views, embedded as `kernel/webui/dist` |

*Baseline 2026-10-02: 199 packages, ~208k production lines, ~168k test lines in 992 `_test.go` files.*
The tree grew by ~46k production lines and ~142k test lines while the ratchets went to zero — the
growth is modules moving into their target homes, plus the app layer's typed operation surface.

### 3.2 Runtime topology

```
                       ┌──────────────────────────── agezt daemon (one process) ─────────────────────────────┐
 agt CLI ──TCP 127.0.0.1:rand──▶ controlplane.Server ──┐                                                    │
 (runtime/control.addr/.token)   324 typed ops, NDJSON │                                                    │
                                                       ▼                                                    │
 Browser ──HTTP :8787──▶ webui ──dials control port──▶ (same ops)          ┌──────────── runtime.Kernel ─────┐ │
          ◀──SSE /events── bus subscriber                                  │ runner.Runner → agent.Run loop │ │
 OpenAI clients/IDEs ──▶ openaiapi  ──────(direct kernel iface)──────────▶ │   ├─ governor ─▶ providers      │ │
 REST SDKs (py/ts/rs) ──▶ restapi   ──────(direct kernel iface)──────────▶ │   ├─ policyHook ─▶ Edict/approval│ │
 Agent subprocesses ──▶ agentgw (unix sock, HMAC caps) ─────────────────▶ │   └─ tools (toolreg/plugins/MCP)│ │
 IDEs over ACP (stdio JSON-RPC) ──▶ kernel/acp ─────────────────────────▶ │ bus ─▶ journal (BLAKE3 chain)   │ │
 34 channel kinds (Telegram…) ──▶ channelwire ─▶ InboundHandler ─RunWith─▶ │ stores: memory/world/skills/... │ │
 Webhooks in (/hooks) ──▶ workflow triggers                                └───────────────┬─────────────────┘ │
                                                                                           │ events           │
   resident loops: Pulse · cadence · standing orders · workflow triggers · selfrepair ·    ▼                  │
   resumer · anomaly breaker · alerter · outbound webhooks · tickers   ◀── bus.Subscribe ──┘                  │
                       └──────────────────────────────────────────────────────────────────────────────────────┘
```

Key point: **there are two ways into the kernel.**
- The CLI and the Web UI go through **control-plane ops**.
- REST, the OpenAI-compatible API and agentgw call the kernel **directly** through narrow interfaces.

Image admission is shared by control-plane, REST/OpenAI and channels through `runtime.Kernel.AdmitImages` (W2.2a).
Tool allowlists, execution profiles and agent resolution remain control-plane features. See [03](03-control-plane-and-http.md).

---

## 4. Repository map (top level)

| Path | What it is |
|---|---|
| `cmd/agezt/` | Daemon binary and **composition root**: the only place that sees both the kernel and `plugins/*` and wires them together. → [01](01-daemon-boot-cmd-agezt.md) |
| `cmd/agt/` | Operator CLI (`package main` + `dial`, `format`, `haltresume`, `jsonout`, `keys`, `providerlookup`, `router`, `whoami`). → [02](02-cli-cmd-agt.md) |
| `kernel/` | All core subsystems (94 packages). Must not import `plugins/*`; one known exception, see [§4.1](#41-layering-rules-and-the-verified-import-graph). |
| `plugins/` | Pluggable implementations: `providers/*`, `channels/*`, `tools/*`, `builtin{channels,tools,guardians,market,skills}`, `sdk` (plugin authoring kit), `external/mcpbridge`. |
| `internal/` | Tiny shared leaf helpers (`brand`, `paths`, `atomicfile`, `strutil`). |
| `sdk/` | Go SDK (control plane) + `python/`, `rust/`, `typescript/` REST SDKs. → [12](12-sdks-and-contract.md) |
| `contract/` | `fixtures/` (hand-written JSON event fixtures) and `gen/` (generated from `.project/agezt-contract.jsonc`, the plugin JSON-RPC contract). |
| `frontend/` | React console source (Vite/Vitest/Playwright). Build output goes to `kernel/webui/dist` and is committed and `go:embed`-ded. → [11](11-frontend-console.md) |
| `tools/` | Repo gates: `changelog-lint`, `changelog-split`, `deadcodecheck`, `depscheck`, `docclaimscheck`, `jsonschemagen`, `sdkgen`, `structure-md`. |
| `scripts/` | Build stamping, isolated dev loop (`.dev-home`), e2e/webui smoke harnesses, coverage ranking, nav audits. |
| `ops/wsl-runners/` | Self-hosted CI runner provisioning (historical; CI moved to GitHub-hosted `ubuntu-latest` on 2026-10-01). |
| `.github/workflows/` | `ci.yml` (17 gate jobs + 2 aggregator jobs required by branch-protection rulesets), `publish-sdks.yml`. |
| `examples/` | `agezt-run` (SDK usage) and `autonomous` demos. |
| `docs/` | Human docs, plans and audits (many are point-in-time; verify before trusting). |
| `.project/` | Planning/spec archive: vision docs, `agezt.proto` (deprecated), `agezt-contract.jsonc`, generated `STRUCTURE*`, phase archives. |
| `CHANGELOG/`, `CHANGELOG.md` | Split changelog, enforced by `changelog-lint`. |
| `security-report/` | Point-in-time security findings (go stale; re-verify). |
| `Makefile`, `dev.ps1`/`dev.sh`, `install.ps1`/`install.sh` | Build, dev loop, production installers (systemd / NSSM). |
| `*.exe` at repo root | Stray local build outputs (`agezt.exe`, `agt.exe`, `mcpbridge.exe`, `docclaimscheck.exe`). Not source. |

### 4.1 Layering rules and the verified import graph

```
            cmd/agezt  (composition root: kernel + plugins)        cmd/agt (CLI; kernel types + controlplane client)
               │  ╲                                                   │
               ▼   ╲──────────────▶ plugins/*  ──────────────────────┐│
            kernel/*  ◀──────────────────(plugins import kernel)─────┘│
               │                                                      │
               ▼                                                      ▼
            internal/*  (leaf)                                    internal/*
```

Verified with `go list` (internal edges only):
- **Highest fan-in** (most imported): `kernel/modules/runs/agent` (67 importers; the loop, moved out of the top-level `kernel/agent` in W3.76h), `kernel/event` (61), `kernel/bus` (55),
  `kernel/ulid` (46), `kernel/edict` (46), `kernel/channel` (31), `internal/brand` (21), `kernel/netguard` (17),
  `kernel/runtime` (14), `internal/atomicfile` (14), `kernel/platform/filestore` (13).
- **Highest fan-out:** `cmd/agezt` (59 internal imports), `kernel/controlplane` (49), `kernel/runtime` (48),
  `plugins/builtintools` (36), `cmd/agt` (33), `plugins/builtinchannels` (29).
- **The kernel never imports `plugins/*`.** The last exception was the overseer tool: `kernel/controlplane`
  (`roster_repair.go`, `roster_wake.go`) and `kernel/selfrepair` imported `plugins/tools/overseertool`.
  Those edges are **gone** — the repair engine moved to the app layer
  (`kernel/app/overseer`) behind a contract port (`kernel/contract/overseerapi`),
  and the daemon injects it.
- **Other upward or unusual edges:**
  - `kernel/toolreg` → `kernel/runtime`.
  - `kernel/governor`, `kernel/modules/knowledge/memory` and `kernel/modules/knowledge/worldmodel` → `kernel/modules/runs/agent` (the data layer depends on the loop types; the loop moved there in W3.76h). Since W1.1 the types they use live in `kernel/contract/{llm,toolapi}` (aliased in the loop package); W1.2 repointed the importers: `governor` and `worldmodel` no longer import the loop; `memory` still does, for `GenerateObject` only (a model-gateway helper, moves with `platform/modelgw`).
  - `workboard → proof → assure` puts verifier types into the on-disk task format.
  - `cmd/agezt` imports `plugins/tools/codeexec` only for a banner line.
  - `cmd/agt` imports `plugins/tools/peer` for doctor checks.
- **Third-party dependencies are confined:**
  - `lukechampine.com/blake3`: `event`, `artifact`, `memory`, `plugin`, `skill`, `worldmodel`.
  - `emersion/go-imap/v2`: `channels/email`.
  - `btcsuite/btcec` and `coder/websocket`: `channels/nostr`.
  - `golang.org/x/net/publicsuffix`: `tools/browser`.
  - Everything else is the standard library.

---

## 5. Package index

Every Go package, one line each, with the document that covers it in depth.

### 5.1 `kernel/` — execution core → [04](04-agent-runtime.md)
| Package | Role |
|---|---|
| `agent` | **The** single model→tool loop (`agent.Run`). Defines `Provider`, `Tool`, `CompletionRequest/Response`, `ToolEffect`. Depends only on `bus` + `event`; pricing, policy and steering are injected. |
| `runtime` | `Kernel`: wires journal + state + bus + loop + providers + tools. Owns the policy hook, delegation rails, MCP attach, lock order. The **run registry** is no longer among them: it moved into the runs module in W3.76d (`kernel/modules/runs/registry`), and the daemon holds the store handle. |
| `modules/runs/runner` | The run engine: `Runner.RunWith` (state setup → prompt build → loop config → resume ticket → `agent.Run` → post-run distill/forge/lifecycle). |
| `modules/runs/registry`, `modules/runs/lifecycle` | The runs module's **live-run store** and the halt/resume/cancel surface over it (W3.76d, moved out of `kernel/runtime`). `accessors` is constructed but unused and `compose` has no importers; see findings. |
| `modules/runs/prompt` | The runs module's **prompt assembly** (W3.76e, moved out of `kernel/runtime`): what a run knows before it starts — the live identity, the operator profile, the taste exemplars, the recalled memory, the resolved world entities, the activated skills — plus the host-environment preamble. The daemon keeps two doors and a three-verb host port. |
| `modules/runs/delegation`, `modules/runs/retry` | The runs module's **delegation engine** (W3.76f, moved out of `kernel/runtime` and `kernel/delegation`): who may delegate what, under which bounds (depth, fan-out, tree total, spend), with which identity, on which model, with which retry policy — plus the async spawn handles and the `delegate` / `delegate_await` tools. The daemon keeps fourteen doors (`kernel/runtime/subagent_doors.go`) and the child loop it asks the engine to run. `modules/runs/retry` holds the retry vocabulary both the engine and the daemon's root-run retry use. |
| `modules/runs/loopcfg` | The runs module's **loop configuration** (W3.76g, moved out of `kernel/runtime`): the shape every governed run's loop must have — the tool surface (the run's allowlist, the agent profile's allow/deny policy, the noise policy's pruning), the deferred-discovery tool, the tool selector, the context budget, the artifact offload, the cost function and the elided-output summarizer. The daemon keeps one door (`kernel/runtime/loopcfg_doors.go`) and the state the rule is built from: its effective configuration, live tool surface, tool-phase service, bus, policy hook, artifact port and model catalog. |
| `toolreg` | First-party tool registry: specs with Build/PreOpen/Configure/ConfigureLate hooks, conflict yielding, capability merging. |
| `app/tools` | L4 tool entry injected by primary/tenant daemon composition; delegates to the legacy pipeline during W2.3 convergence. |
| `toolexec` | Direct (operator/CLI) tool execution path outside a run. |
| `toolforge` | Agent-authored script tools promoted into durable callable tools (`forge_*`). |
| `contextselect` | Scores and selects context candidates (memory/world/skills/taste); journals `context.selection`. |
| `convo` | Collapses multi-turn chat into one governed intent (lossy by design). |
| `delegation` | Sub-agent spawn bookkeeping, depth/ancestry helpers (+ unused duplicate tool types). |
| `intent` | Turns an utterance into auditable intent metadata for the intent/regret guard. |
| `intervention` | Grammar for safe live changes to a running agent (pause/step/steer/BTW/lease). |
| `planner` | NL intent → `scheduler.Plan` DAG via the provider. |
| `reflect` | Reflection v1: meta-cognition loop over past runs. |
| `resume` | Durable per-run tickets, so in-flight runs survive restart/update/kill (quarantine on poison). |
| `meshctx` | Cross-node delegation hop count (mesh M8). |
| `assure` | Run → verify → retry-with-gap loop ("do it for sure"). |
| `proof` | Durable evidence that a workboard task met its acceptance criteria (Proof gate). |

### 5.2 `kernel/` — governance, routing, security → [05](05-governance-routing-security.md)
| Package | Role |
|---|---|
| `governor` | LLM routing brain: model→provider resolution, `@chain` expansion, per-task/agent chains, budgets (µ¢), rate limits, circuit breaker, retries, response cache, cost accounting. Itself a `llm.Provider`. |
| `catalog` | Live provider/model registry (models.dev sync; `api.json`/`custom.json`/`local.json`). |
| `creds` (+`sigv4`) | Machine-bound AES-256-GCM vault for provider env vars, multi-key keyring `NAME#label`, AWS credential chain; SigV4 signer. |
| `chatgptauth` | OAuth tokens for "Sign in with ChatGPT" (Codex subscription auth). |
| `settings` | `config.json` + schema registry behind the UI Config Center (non-secret operator settings). |
| `configcenter` | Separate agent-facing typed/audited config store with sensitivity + approval gating. Same name as `settings`' UI but a different store. |
| `executionprofile` | Named execution surfaces (host, docker, …) for high-risk work. |
| `edict` | Policy engine + trust ladder: 37 capabilities default L4 (allow), unknown capability ⇒ deny, shell hard-deny floor, trust ceilings, durable overlay. |
| `approval` | In-memory HITL pause point (5-minute timeout ⇒ deny; session auto-approve). |
| `warden` | Process isolation (process groups/rlimits on Linux; optional Docker backend; little isolation on Windows/macOS). |
| `netguard` | Egress SSRF guard checking the resolved IP at dial time (blocks link-local/metadata always). |
| `platform/netout` | The only HTTP client factory: `Egress` (agent tools: host allowlist per redirect + IP guard), `OperatorClient` (configured endpoints: proxy/pooling as DefaultTransport, metadata refused), `MetadataClient` (IMDS/GCE only). |
| `envscrub` | The child-env rules: launch allowlist + secret-name test. |
| `platform/sandbox` | The only way to build a child process outside warden: `Command`/`CommandContext` preset `IsolatedEnv` (allowlist + grants); `HelperEnv` (all but secrets) for operator helper CLIs. |
| `redact` | Secret scrubbing (vault values + patterns), installed on the bus before journaling. |
| `seat` | Named execution "seats" for workboard dispatch. Now in the work module (`kernel/modules/work/seat`, W3.6). |
| `tenant`, `tenantctx` | Multi-tenancy: one base dir + kernel per tenant; tenant id in `context`. |
| `state` | First-class mutable key/value state namespaces. |

### 5.3 `kernel/` — data, memory and observability → [06](06-data-memory-state.md)
| Package | Role |
|---|---|
| `event` | Canonical event: ULID, seq, BLAKE3 hash, subject/actor/correlation/cause, kind-tagged payload; 164 kind constants. |
| `journal` | Append-only BLAKE3-chained JSONL segments (64 MiB), full re-verify on open, no index (full scans). |
| `bus` | In-process pub/sub. `Publish` journals under lock (+fsync) then fans out non-blocking (slow subscriber drops). `PublishStreaming` skips the journal. |
| `ulid` | 26-char Crockford ULIDs. |
| `platform/filestore` | Tolerant load + atomic private (0600/0700) save for single-file JSON stores, plus a cross-process `Lock` for files the daemon and `agt` both write. |
| `memory` | Content-addressed memory: private by default, shared opt-in, distillation, dedupe, tidy, operator profile facets, keyword + hashed/provider embeddings. |
| `worldmodel` | Journaled graph of the operator's world (entities, relations). |
| `datalake` | File-based structured store ("Personal Data Lake") behind the `db` tool. Now in the artifacts module (`kernel/modules/artifacts/datalake`, W3.4). |
| `artifact` | BLAKE3 content-addressed blob store + index + collection. Now in the artifacts module (`kernel/modules/artifacts/artifact`, W3.4). |
| `board` | Shared topic-addressed message board/mailbox (**one** `board.Store` per daemon). Now in the board module (`kernel/modules/board/board`, W3.5). |
| `workboard` | Durable typed task queue with acceptance criteria and the Proof gate. Now in the work module (`kernel/modules/work/workboard`, W3.6). |
| `okr` | Objectives/key results computed live from workboard status. Now in the work module (`kernel/modules/work/okr`, W3.6). |
| `taste` | Operator-authored "what good looks like" exemplars injected before runs. |
| `anomaly` | Runaway circuit breaker (>120 tool calls / 10 s ⇒ halt). |
| `alerter` | Pushes warning/critical alerts to channels. |

### 5.4 `kernel/` — autonomy and extensibility → [07](07-autonomy-and-extensibility.md)
| Package | Role |
|---|---|
| `roster` | Durable agent profiles: soul, model + fallbacks, task type, trust ceiling, tools/noise policy, system/guardian flag. |
| `cadence` (+`systemtasks`) | Typed schedules waking agents/workflows/system tasks (catalog_sync, artifact_collect, memory_clean/tidy, log_clean, graveyard_scan, profile_distill). |
| `scheduler` | DAG layer above the single-agent loop (plans). |
| `standing` | Standing orders: event/cron triggers → wake bound agent with a task, under a trust ceiling. |
| `pulse` | Proactive heartbeat: observers → importance → tell or act (initiative `off\|ask\|act`). |
| `selfrepair` | Doctor/auto-repair coordinator driven by the reaper observer. |
| `skill` | Forge v1: content-addressed, lifecycle-governed learned skills, SKILL.md bundles, injection. |
| `market` | Capability marketplace: packs, Ed25519 signing, remote sync, vetting, install/uninstall. |
| `plugin` | Out-of-process plugin host (stdio line-JSON, BLAKE3 pins, capability manifest). |
| `mcp` | Durable MCP server registry + client (stdio, Streamable HTTP, lazy dispatcher). |
| `acp`, `acpcatalog`, `platform/acpclient` | ACP server (IDEs drive AGEZT over stdio JSON-RPC), the ACP client (AGEZT drives an external ACP agent — platform layer), and discovery of installed ACP coding agents. |
| `workflow`, `workflowexec` | n8n-style typed node graphs (trigger/tool/llm/condition/transform/delay), store and triggers. **Execution actually lives in `kernel/runtime/workflowrun*.go`**: a sequential breadth-first walk with per-node retry/timeout, every tool/http/code node using the shared governed invoker. `workflowexec` has no importers. |
| `update` | Self-update (endpoint or GitHub, staging, sentinel, watchdog). |
| `toolbox` | Host CLI-tool inventory + cross-platform installer. |
| `channel`, `channelwire` | Channel interface + `UnifiedMessage`, manifest registry, per-kind factories. |
| `stt`, `voicetool`, `imagetool`, `reranktool` | Speech-to-text client; agent-facing voice/image/rerank tools. |
| `internal/testfixtures` | Shared kernel test helpers. |

### 5.5 `kernel/` — surfaces → [03](03-control-plane-and-http.md)
| Package | Role |
|---|---|
| `controlplane` | Daemon↔CLI protocol (TCP loopback, NDJSON, one request per connection). Serves the **324 typed operations** the app layer registers, plus **one** native command (`whoami`). The handlers live in `kernel/app/*`, not here. |
| `httpserver` | Shared HTTP plumbing: auth levels per route, body limits, timeouts. |
| `webui` | Embedded SPA. Routes are **derived** from the op registry — 203 console routes + 21 console-native endpoints, **0 hand-written** route→op mappings — plus login/password, SSE `/events`, file manager. |
| `restapi` | `/api/v1` REST surface for SDKs (opt-in `AGEZT_REST_ADDR`). |
| `openaiapi` | `/v1/chat/completions`, `/v1/responses`, `/v1/models` (opt-in `AGEZT_API_ADDR`). |
| `agentgw` | Unix-socket gateway for agent subprocess code (HMAC capability tokens, journaled audit). |
| `auth` | Transport-independent credential verification and authority tiers. |
| `streamlimit` | 64 concurrent SSE streams per client IP, process-wide. |
| `tunnel` | Supervises cloudflared/ngrok/tailscale to expose the Web UI/REST. |
| `webhook` | Outbound signed webhooks for matching bus events. |

### 5.6 `plugins/`
| Package(s) | Role | Doc |
|---|---|---|
| `providers/{anthropic,bedrock,cohere,google,ollama,openai,openairesponses,vertex}` | Wire adapters implementing `llm.Provider` (+ streaming) | [08](08-providers.md) |
| `providers/compat` | The **only** factory: catalog entry → live provider (10 families via `npm` field) | [08](08-providers.md) |
| `providers/{embed,voice,image,rerank}` | Modality sidecars (embeddings, STT/TTS, image gen, rerank) | [08](08-providers.md) |
| `providers/mock` | Offline echo provider (tests, `AGEZT_DEMO_ECHO=1`) | [08](08-providers.md) |
| `providers/internal/{httpread,provopts,retry,toolname}` | Bounded bodies, Params/ProviderOptions, retry/Retry-After, injective tool-name sanitising | [08](08-providers.md) |
| `providers/boot` | Boot + Reload share one registration path; primary via `AGEZT_PROVIDER` or `unconfigured` sentinel | [08](08-providers.md) |
| `sdk` (+`example/greet`) | Go kit for out-of-process tool plugins | [08](08-providers.md) |
| `external/mcpbridge` | Standalone MCP→plugin-protocol bridge binary (largely superseded by `kernel/modules/extensions/mcp`) | [08](08-providers.md) |
| `channels/*` (25 pkgs) | Telegram, Slack, Discord, Matrix, Signal, WhatsApp (Cloud + gateway), email (SMTP/IMAP), IRC/Twitch, SMS, LINE, Feishu, DingTalk, WeCom, Zalo, OneBot (QQ/WeChat), Nostr, Mastodon, Nextcloud Talk, iMessage (BlueBubbles), Teams, Home Assistant, chat-webhook (Google Chat/Mattermost), generic webhook, push (7 providers) | [09](09-channels.md) |
| `builtinchannels` | Registers 34 manifests + factories, multi-account expansion, Connect wizard metadata | [09](09-channels.md) |
| `tools/*` (30 pkgs) | Agent tools (shell, file, http, fetch, browser, websearch, research, code_exec, council, conductor, overseer, board, workboard, workflow, schedule, standing, skill, config, db, artifacts, notify, send_media, mcp, acp_agent, coding, peer, homeassistant, introspect, runs, tool_forge) | [10](10-tools.md) |
| `builtintools` | Registers 32 tool specs in a ratcheted order; external plugin host last | [10](10-tools.md) |
| `builtinguardians` | 7 seeded system guardian agents (health, doctor, stuck, budget, routing, code, initiative) | [10](10-tools.md) |
| `skills` module | `kernel/modules/skills/skill` + `kernel/modules/skills/builtins` — the Forge, the 16 embedded agentskills.io bundles, seeded + promoted at boot (W3.3) | [07](07-autonomy-and-extensibility.md) |
| `builtinmarket` | Official offline marketplace: 16 single-bundle packs + 12 curated combos | [10](10-tools.md) |

---

## 6. End-to-end flows

### 6.1 Daemon boot (condensed; full 50-step table in [01 §2](01-daemon-boot-cmd-agezt.md))
1. Resolve `AGEZT_HOME`. Refuse to start if a live daemon is probed (unless `AGEZT_FORCE_START=1`).
2. Load and validate the catalog. Load the vault and upgrade it to machine-bound encryption in place.
3. **`injectConfig`**: settings pins + `config.json` + vault `AGEZT_*` values are written into the process env.
   Then `daemonconfig.Load` parses about 75 env vars into a typed `Config` (fatal vs warn per var).
4. `boot.Boot` builds the **governor**. Then warden, Edict (ask-policy, hard-deny floor, optional
   allow-all), channel manifests and tool specs are built.
5. **`runtime.Open(cfg)`** opens the journal (full chain re-verify), state, bus and every store.
6. The governor and warden get the bus. Tools are configured. **The redactor is installed on the bus before any run.**
7. Durable policy overlay replay. Orphan reconciliation (`task.abandoned`). Shared board opened.
8. **The control plane starts** (`runtime/control.addr` + `control.token` written). The banner is printed.
9. Channels are built and started. Then Pulse, tickers, Web UI, tunnel, OpenAI API, outbound webhooks,
   anomaly breaker, alerter and REST start.
10. Late boot steps: channel-bound tools, skill seeding + marketplace, guardians seeded, MCP servers attached.
    Then cadence, the update checker, standing orders, the **resumer** (interrupted runs), selfrepair and
    workflow triggers.
11. Block on a signal or `agt shutdown`. Graceful drain: in-flight runs are **suspended** before cancel,
    so they resume on the next boot.

### 6.2 One governed run (condensed; sequence diagram in [04](04-agent-runtime.md))
1. **Entry:** control-plane `run` op (CLI/Web UI), REST/OpenAI engine, channel `InboundHandler`, cadence,
   standing order, workboard dispatch, selfrepair, overseer, or the boot resumer. All of them reach
   `Kernel.RunWith` / `RunAssured` / `RunWithRetry`.
2. **`runner.Runner.RunWith`:**
   1. Registers the run under a correlation id.
   2. Frames the intent.
   3. Builds the system prompt from the agent profile/soul, operator profile, taste, memory, world model and
      skills. Each injection is journaled as `context.selection`.
   4. Claims a resume ticket.
3. **`agent.Run` loop**, each iteration:
   1. Snapshot for resume.
   2. Apply steering/BTW/intervention at the boundary.
   3. **governor.Complete**: chain resolution → pre-flight (overrides, capability gate, rate limit,
      budgets, pricing) → provider → retry/fallback → cost.
   4. For each tool call, sequential gating: lookup → schema check → duplicate guard → **policyHook**
      (capability resolution → Edict decision with trust ceiling → per-agent hard denies → opt-in guards
      → `approval.Submit` if "ask") → read-only memo.
   5. Then **parallel execution** (default 4). Results go back to the model in the original call order.
   6. Old tool outputs are compacted (journal copy only).
4. **Events:** `policy.decision` always precedes `tool.invoked`; every call gets a `tool.result`; exactly
   one terminal event per run.
5. **Post-run:** skill outcome/forge/shadow-eval, memory distillation, lifecycle hooks, optional assure
   verdict / workboard Proof.

### 6.3 Event path
1. A subsystem publishes on the `bus`.
2. Unless the event is streaming, the bus redacts it, appends it to the `journal` (hash chain, fsync) and
   fans it out.
3. Subscribers include:
   - Web UI `/events` SSE: the whole main-kernel bus, not tenant-filtered.
   - Control-plane streams.
   - Outbound webhooks.
   - Pulse observers.
   - Anomaly breaker and alerter.
   - Workflow triggers and standing orders.
   - The daemon stdout log.
4. `agt why <id>` walks `cause`/`correlation` links backwards over the journal (full scans; there is no
   index). See [06](06-data-memory-state.md).

### 6.4 Inbound channel message
1. A channel `Start` loop (polling, webhook, websocket or IMAP) normalises the input to `UnifiedMessage`.
2. The shared `InboundHandler` (`cmd/agezt/main_channels_handler.go`) adds conversation history, describes
   images and transcribes voice.
3. It calls `k.RunWith` with correlation `chan-<ULID>`.
4. The reply goes back through `Channel.Send` (optionally as voice).
5. Allowlists gate who can trigger runs. See [09](09-channels.md) for per-channel transports and caveats.

### 6.5 Autonomy (who wakes agents without a human)
- **Cadence** schedules: cron, one-shot, daily, continuous.
- **Standing orders**: event or cron triggers.
- **Pulse**: observers produce observations. When initiative is `act`, a `pulse.initiative.act` event
  leads to a standing order and a governed run.
- **Self-repair / guardians**: system agents with clamped budgets and trust L2.
- **Workflow triggers**: events and `/hooks` webhooks.
- **Workboard dispatch**: seats.

All wakes go through the same `RunWith` path, so all are governed and journaled.
Agents do not run between wakes: a `roster.Profile` is just a record. The *when* lives in
`cadence`/`standing`/`pulse`; the *what* (the fire closures) lives in `cmd/agezt` (`main_cadence.go`,
`main_standing.go`, `makeChannelHandler`). Pulse never acts on its own: the bound `guardian-initiative`
standing order ships disabled. System-task cadences (catalog sync, memory tidy, …) bypass Edict;
their safety rests on a closed task list and operator-only creation.
See [07](07-autonomy-and-extensibility.md).

---

## 7. Persistence overview (`AGEZT_HOME`, default `~/.agezt`)

There are **two persistence tiers**:
1. The **journal**, the only immutable record (`journal/NNNNNNNN.jsonl`, 0600/0700).
2. **Mutable JSON projections**, each owned by one package and rewritten whole and atomically through
   `filestore`/`internal/atomicfile`.

Each store must be opened **once** per daemon. Two instances of the same store silently overwrite each
other; the board is the best-known case of this.

| Path | Owner | Doc |
|---|---|---|
| `journal/`, `state/` | journal, state | 06, 05 |
| `catalog/{api,custom,local,meta}.json` | catalog | 05, 08 |
| `creds.json` (encrypted vault) | creds | 05 |
| `config.json`, `schemas/` | settings | 05 |
| `configcenter/` | configcenter | 05 |
| `memory/`, `worldmodel/`, `datalake/`, `artifacts/` (+`index/`) | memory, worldmodel, datalake, artifact | 06 |
| `board/board.json`, `workboard/`, `okr/`, `taste/` | board, workboard, okr, taste | 06 |
| `skills/skills.json`, `skills/bundles/` | skill | 07 |
| `market/{installed,sources}.json`, `market/marketplaces/` | market | 07 |
| `roster/`, `cadence/`, `standing/`, `workflows/`, `mcp/`, `toolforge/`, `seats/` | respective packages | 07 |
| `resume/` (+`quarantine/`) | resume | 04 |
| `runtime/control.addr`, `runtime/control.token`, `runtime/edict_overlay_snapshot.json` | controlplane, edict | 03, 05 |
| `web-password`, `openai.token`, `rest.token` | webui, openaiapi, restapi | 03 |
| `tenants/<id>/…` | tenant (full nested home per tenant) | 05 |
| `workspace/`, `sandbox/`, `browser-sessions/` | file/shell, code_exec, browser | 10 |
| `bin/`, `update.lock`, `update.sentinel` | update, watchdog | 01, 07 |

---

## 8. Cross-cutting invariants (the "laws" encoded in code and guard tests)

| Invariant | Where enforced |
|---|---|
| Nothing is journaled unscrubbed: the redactor is installed on the bus before any run | `cmd/agezt` boot step 21; [01](01-daemon-boot-cmd-agezt.md) |
| `policy.decision` precedes every `tool.invoked`; exactly one terminal event per run; panic firewall in the loop | `kernel/modules/runs/agent`; [04](04-agent-runtime.md) |
| **Default-allow** posture: every known capability is L4 by default; restriction is opt-out. Hard denies, SSRF guards, budgets and explicit HITL stay | `kernel/edict`; [05](05-governance-routing-security.md) |
| **Unmapped tool ⇒ unknown capability ⇒ default-deny** (unless `AGEZT_ALLOW_ALL`); guard tests turn this into a test failure | `plugins/builtintools` guards; [10](10-tools.md) |
| No default provider/model: `unconfigured` sentinel until `AGEZT_PROVIDER`/catalog keys exist | `kernel/modules/providers/boot`; [08](08-providers.md) |
| Recoverable config mismatches warn and degrade; they never hard-fail boot | `daemonconfig`, boot table; [01](01-daemon-boot-cmd-agezt.md) |
| New `AGEZT_*` env vars read in `cmd/agezt` must be added to controlplane `configEnvVars` | controlplane guard test; [01](01-daemon-boot-cmd-agezt.md), [03](03-control-plane-and-http.md) |
| Memory and skills are private to the authoring agent by default; sharing is opt-in | `memory`, `skill`; [06](06-data-memory-state.md), [07](07-autonomy-and-extensibility.md) |
| One shared `board.Store` per daemon (generalises to every JSON store) | boot step 26; [06](06-data-memory-state.md) |
| Suspend-before-cancel on shutdown, so interrupted runs resume | `runtime`, `resume`; [04](04-agent-runtime.md) |
| Committed `kernel/webui/dist` must match the frontend sources | CI `frontend-dist-in-sync`; [11](11-frontend-console.md) |
| Nav IA: section = job, row = noun, tab = facet; the view id is a permanent address; ⌘K keywords mandatory | `nav.test`, `consoledoc.test`; [11](11-frontend-console.md) |
| Every channel manifest has a factory; every HTTP inbound listener rejects requests when its secret is empty | `builtinchannels` guard tests; [09](09-channels.md) |
| Third-party deps must be allowlisted and justified | `tools/depscheck`, `DEPENDENCIES.md`; [01](01-daemon-boot-cmd-agezt.md) |

---

## 9. Verified findings register

The analysis surfaced defects, drift and dead code. Each was **read from code but not runtime-verified**
unless the source document says otherwise. They are collected here so the codemap doubles as an audit
backlog. Details and file references are in the linked documents.

### 9.1 Security / correctness (highest signal)
| Finding | Area |
|---|---|
| Inbound **email trusts the `From:` header** (no DKIM/SPF, W4.4); ✅ case-sensitive allowlist fixed (W0.3). IRC/Twitch allowlist whole `#channel`s (any viewer can trigger billable runs). | [09](09-channels.md) |
| ✅ **Fixed (W0.3):** Channel `Start` errors were ignored (`go ch.Start(ctx)`): a dead channel was still reported live. IRC/email/Mastodon loops lacked `channel.Guard`, so a handler panic crashed the daemon. | [09](09-channels.md) |
| ✅ **Measured (W2.0):** the REST/OpenAI "bypass" is mostly missing features (they offer no `--tools`, execution profiles or `--agent`). The real outlier was the control plane's own direct agent run, which skipped the agent's tool deny-list and trust ceiling; fixed. ✅ **Fixed (W2.2a):** image admission is shared: REST/OpenAI now caption through the configured sidecar, and all three adapters journal correlated rejections. Channels already captioned; their empty-caption and missing-audit drift is fixed. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.1a):** about 40 state-changing control-plane ops (provider keys, config-center entries and ACLs, schedules, routing, data-lake writes, deletions) left **no journal event**. Dispatch now journals every non-read-only op (`op.invoked` / `op.completed` / `op.failed`, secrets redacted). | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.5g):** a controlled legacy native binding with a closed journal still added/revised/forgot/promoted/cleaned memory and returned success. All 16 typed memory/profile specs now use the common host; ten mutations require successful audit admission before services. Actual socket/store/tenant fixtures, source/race tests count=20 and eleven mutations guard the repair; domain correlation/caller-context refinement remains separate. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.5h):** a typed native memory mutation had audit correlation but no domain correlation, and distillation replaced the admitted identity. Eight store mutation paths and both distillation paths retain the context operation ID; context-free calls retain legacy identity behavior. Permanent native/store/bus/journal/controlled-port tests count=20 and ten independent mutations verify the join; distillation caller context remains separate. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.5i):** controlled consolidate/profile-rebuild ports retained waits after caller cancellation and lost deadlines/model context; already-canceled direct calls still entered. Both paths now admit cancellation first and retain caller context under the owned five-minute ceiling. Direct/typed context and source/race contracts count=20 plus six independent mutations verify the repair; live-provider behavior remains outside fixture evidence. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.7b):** closed-journal taste create/delete returned success and changed exemplars despite unavailable audit. Three typed native operations now require audit before either mutation and leave list unaudited; primary-only store/auth, native admission and wire fields retain compatibility. Native/tenant/audit/source/race count=20 plus eight mutations guard the repair. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.8e):** closed-journal fixtures proved all eight skill mutation commands returned success and changed state despite unavailable operation audit. Fourteen typed app specs now require audit before mutations, retain six unaudited reads and primary-only isolation. Source/native/schema/tenant/race count=20 plus eight mutations guard the repair; history/domain identity refinement follows. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.8f):** a real corrupt journal made skill history return successful empty/partial results. The app service now returns the original Range cause and discards partial failed output. Real native and service regressions/source/race count=20 plus three mutations guard the repair. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.8g):** skill mutations emitted empty domain correlation beside admitted audit identity; real share/reassign journal events were hidden from history. Eight methods now forward trusted context identity, and the fold includes ownership kinds. Eight native ordered arcs, actual history/source/race/CLI count=20 plus ten mutations guard the repair. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.9b):** closed-journal board send/ack changed shared state and returned success; send also notified. Seven typed specs now require audit before either mutation and preserve five unaudited reads, shared-writer/fresh-reader selection and primary-only access. Actual native/source/race count=20 plus eight mutations guard the repair. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.6c):** controlled legacy world native binding changed graph nodes/edges and returned success with a closed journal. Nine typed app specs now share the native host; four mutations require audit before effects, five reads remain unaudited and log retains tenant isolation. Native/store/schema/tenant and source/race tests count=20 plus nine mutations guard the repair; world domain correlation remains separate refinement. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W2.6d):** typed native graph mutations had operation audit identity but blank domain correlation. Four mutation paths now retain the context identity, including endpoints created by relate. Native ordered audit/domain arc and four real store/bus/journal paths count=20 plus four independent mutations verify the join; context-free calls retain their legacy behavior. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W0.3):** REST `/metrics`, `/api/v1/health` and `/api/v1/models` answered tenant tokens from the primary kernel. **Correction:** the Web UI `/events` stream being unfiltered is not a leak — the console admits only operator credentials. | [03](03-control-plane-and-http.md) |
| **Partially fixed (W2.xc):** File Manager mkdir/rename/delete are primary-only audited ops, using the app/files adapter through the per-kernel invoker. File.write/file.delete decisions and tool events share the op correlation; denial/unavailable audit prevents effects, including root bootstrap. HTTP contracts and default-allow remain; eight mutations guard the binding. Root/path and mutation primitives moved separately in W2.xa/b. **W2.xd foundation:** rollback types/catalog/restore bodies moved unchanged to platform/rollbackstore, with source/target and four mutation guards. ✅ **Fixed (W2.xe):** primary-only file_restore uses daemon-owned checkpoint data through the shared invoker. File.write/file.delete decisions and tool/op audit apply; bytes stay outside journal payloads, denial/unavailable audit preserves file/catalog, and AppliedMS follows success. Actual HTTP/socket, authority/privacy fixtures and eight mutations retain the guarantees. Legacy catalog discovery remains a separate transport/domain issue. | [03](03-control-plane-and-http.md) |
| ✅ **Fixed (W0.3):** Login lockout counter was global: 8 bad passwords from anyone locked everyone out for 5 minutes. Now per client + global backstop. | [03](03-control-plane-and-http.md) |
| ✅ Fixed (W1.8): `configcenter` stored raw values, secrets included, in plaintext `entry_*.json` (0644, non-atomic); secrets now live in the vault and files are 0600/atomic. Its loader never matched a file name (`[:7]` vs six-byte `"entry_"`), so **no entry survived a restart**; fixed. `Get` held a read lock across a 5-minute approval wait, freezing the center; fixed. Config access is now journaled (`config.access`). | [05](05-governance-routing-security.md) |
| ~~Warden Docker backend passes env secrets as `-e NAME=VALUE` argv~~ ✅ Fixed (W1.5): secrets go by name. Warden isolation is nominal on Windows/macOS. | [05](05-governance-routing-security.md) |
| ✅ **Fixed (W1.3):** vault load-modify-save had no file lock, so daemon and `agt` lost each other's updates; now merge-on-save under a cross-process lock. | [05](05-governance-routing-security.md) |
| Seat `"container"` never maps to the container execution profile (dispatch only knows `"docker"`). | [05](05-governance-routing-security.md) |
| ~~`coding` tool runs `git` with the full daemon env~~ ✅ Fixed (W1.5): sandbox `IsolatedEnv`; toolbox installers/tunnels/probes also stopped inheriting. `coding`/`acp_agent`/browser bypass warden. Browser has a DNS-rebinding window. ~~`fetch` has no host allowlist~~ ✅ Fixed (W1.4): it takes the http tool's posture. `shell` `timeout_ms` is uncapped. | [10](10-tools.md) |
| ✅ **Fixed (W0.3):** Out-of-process plugins inherited the **full daemon environment**; now scrubbed base + `AGEZT_PLUGIN_ENV` grants. ✅ **Fixed (W1.5):** plugins are closed at shutdown (`toolreg.Set.Close`). | [07](07-autonomy-and-extensibility.md) |
| **Self-update cannot apply today**: `DefaultPublicKeyHex` is empty, the GitHub check never fills a SHA-256, apply paths drop the signature (W4.5). ✅ **Fixed (W0.4):** the checker halted the kernel *before* verifying and never resumed it on failure. | [07](07-autonomy-and-extensibility.md) |
| Market install verifies signatures with **no pinned key** (`VerifyPack(p, "")`); authenticity only comes from the source pin at sync time. Partial install failures are not rolled back. | [07](07-autonomy-and-extensibility.md) |
| **Partially fixed (W2.3a):** workflow registered-tool, HTTP, pipeline and canvas-node calls share `RunTool`/`toolexec`, with policy/tool audit, resolved capability metadata and correlated approvals. Direct denials emit terminal `tool.result`; direct lookup includes forge/MCP. ✅ **Fixed (W2.3b):** Council grounding uses the shared invoker and honors web-search level, agent deny-list, trust ceiling and correlated approvals; failed/refused searches preserve date-only deliberation. ✅ **Fixed (W2.3c):** Conductor and workflow code runners use invocation-local adapters through the same governed invoker; denial/audit failure prevents execution, correlated approval and terminal audit apply, and Conductor reports actual executor entry. **W2.3d foundation:** the direct invocation panic firewall lives in `platform/toolinvoke` with unchanged behavior. ✅ **Fixed (W2.3e):** agent-loop execution shares the platform primitive, releases call contexts and settles terminal batches before typed task failure. Sequential abort prevents later effects, skipped results have no invented latency, and terminal hooks/model work are suppressed. **W2.3f foundation:** agent offload representation is shared in `platform/tooloutput` with unchanged behavior. ✅ **Fixed (W2.3g):** runtime invocations share artifact-backed terminal audit via RunWithOptions while full caller/hook bytes, error causes and inline fallback remain intact. **W2.3h foundation:** pure verdict/callback contracts live in `contract/policyapi` and unchanged loop policy rendering lives in `platform/toolaudit`. ✅ **Fixed (W2.3i):** direct policy records share all 23 loop fields, retaining resource/epistemic/observation details and nil/zero representation through the common renderer. **W2.3j foundation:** unchanged schema/policy-context helpers have platform homes and agent forwarding compatibility. **W2.3k repointing:** direct preflight consumes those platform helpers; its production dependency closure no longer includes agent. **W2.3l foundation:** runtime invokes a lower-layer port, constructed separately per kernel with a standalone legacy default and per-call lookup/artifact settings. **W2.3m app binding:** primary/tenant daemon opens inject `app/tools` through the L1 port with fresh host dependencies. **W2.3n engine move:** the single generic pipeline lives in platform/toolpipeline and the app constructor uses it; legacy API aliases/forwarders retain compatibility. **W2.3o repointing:** app/runtime consume platform engine ports directly; app no longer reaches legacy execution/runtime/agent. One standalone legacy fallback remains. **W2.3p foundation:** a shared Decide phase separates mandatory policy audit from execution/memo; direct pipeline uses it and preserves execution context. **W2.3q agent routing:** loop policy admission uses the same Decide phase, preserving scoped taint, default allow and policy-before-memo/batch order. **W2.3r shared resolution:** direct and loop lookup/schema admission use Resolve, retaining caller lookup/error ownership, trusted metadata and schema-before-guard ordering. **W2.3s shared invocation announcement:** Announce owns the invocation kind/payload and mandatory publication while callers retain identity/error envelopes, memo order and batch admission before effects. **W2.3t shared execution:** Execute owns safe invocation and per-call timeout/deadline/cleanup, preserving raw outcomes, caller context and pre-cleanup panic mapping. Batch scheduling and terminal classification remain caller-owned; **W2.3u shared terminal publication:** Settle owns result kind/core fields and preserves caller metadata, error ownership, full model/hook bytes and batch writes. **W2.3v phase-port foundation:** pure toolphaseapi outcomes/port let the constructed service expose all five phases; direct Invoke and explicit RunWithOptions phase selection use that port while nil legacy calls remain. **W2.3w loop binding:** actual app-bound root/delegated runs now use all five phases through the constructed service; primary/tenant policy and child identity are retained. Legacy/standalone/one-shot compatibility remains explicit. ✅ **W2.3 exit verified:** side-path and dynamic fixtures explicitly use the app constructor, with count=20 and durable policy/tool assertions; root/delegated traces, identity joins and compatibility are retained. [Exit evidence](22-w23-exit-evidence.md) records the scope. | [04](04-agent-runtime.md) |
| ✅ **Fixed (W0.4):** `tool_search` and `browser.action` (+10 verbs) declared no capability; `tool_search` was default-denied. Guards now build opt-in tools. | [04](04-agent-runtime.md), [10](10-tools.md) |
| ✅ **Fixed (W0.4):** Provider retry never matched the adapters' `TransientError` wrapper, so connection-refused/reset/DNS errors were **not retried**. | [08](08-providers.md) |
| Anthropic thinking blocks are not replayed across tool turns. Bedrock-Anthropic discards thinking (billed, not shown). Vertex `claude-*` ignores JSON mode. Bedrock non-Anthropic streaming fails. ~~Inconsistent SSRF clients across~~ ✅ Fixed (W1.4, netout) — adapters. | [08](08-providers.md) |
| Agent SDK default socket `@agezt/agentgw.sock` ≠ the daemon's random `agentgw-<hex>.sock` (never published). Python `AgentClient` ignores HTTP status. Python `agent.py` star-import raises. The 30 s SDK timeout cuts long blocking runs. | [12](12-sdks-and-contract.md) |

### 9.2 Reliability / data
| Finding | Area |
|---|---|
| ✅ Fixed (W1.6c): one corrupt mid-journal line aborted `runtime.Open`; it is now quarantined and the gap journaled. Open: no journal index — `agt why` = 3 full scans (measured, deferred: W1.6b). | [06](06-data-memory-state.md) |
| Operator-profile facet text changes create a second active record (the old one is never superseded); both are injected into every run. | [06](06-data-memory-state.md) |
| ✅ **Fixed (W0.4):** Anomaly breaker disarmed after one trip and was not re-armed after resume. Anomaly/alerter watchers died silently on panic. | [06](06-data-memory-state.md) |
| ✅ **Fixed (W3.4):** Artifact GC can delete blobs still referenced by journal `raw_ref`. The collector asks the journal which refs it still names (once per operation, the whole batch at a time) and leaves those blobs alone; an explicit delete of such an artifact is refused. ~~JSON stores are written 0644~~ ✅ Fixed (W1.3): 0600/0700. Failed distillation is journaled as `memory.written`. | [06](06-data-memory-state.md) |
| ✅ **Fixed (W2.2b):** new root runs with profile-sourced soul/model values remain resumable. Provenance is tied to the agent slug; explicit per-run system/model/tools overrides stay non-resumable. The control plane no longer re-copies profile defaults as explicit overrides. Older non-resumable tickets are still quarantined. | [04](04-agent-runtime.md) |
| `epistemicGate` scans the whole journal on every gated tool call, even when escalation is off. | [04](04-agent-runtime.md) |
| Conversation history misses agent replies on most channels (only Telegram/Slack/Discord/Matrix/Signal fold them back). | [09](09-channels.md) |
| ✅ **Fixed (W3.3):** Built-in skills re-promote a quarantined (unchanged) built-in skill at next boot — the seeding now stops at a quarantined or archived built-in. ✅ **Fixed (W3.8):** Guardian reconcile resets operator-lowered spend caps to $5/$10 every boot — the built-in caps are ceilings and the reconcile only tightens, so a cap the operator lowered survives the boot. `SelfRepairPolicy.EscalateTo` is ignored. Pulse initiative level is neither live-changeable nor persisted. ✅ **Fixed (W3.7):** Cron/event workflow runs are labelled `source:"manual"` — the trigger runner now hands the host what fired the workflow, so a cron fire is journalled as `source:"cron"` and an event fire as `source:"event"` with the matched subject. `reranktool` can panic on a short `scores` slice. | [07](07-autonomy-and-extensibility.md) |
| Channel conversation continuity is a journal fold per sender/thread that **re-scans the whole journal for every inbound message** (there is no session object). | [07](07-autonomy-and-extensibility.md) |

### 9.3 Drift, dead code, docs
| Finding | Area |
|---|---|
| ✅ **Resolved (W3.8, W3.15):** the kernel→plugins edge `kernel/controlplane`, `kernel/selfrepair` → `plugins/tools/overseertool` is gone — the repair engine moved to the app layer behind a contract port. Module→adapter edge: `kernel/runtime` (+`accessors`) → `kernel/agentgw`. All forbidden edges are now tracked by `tools/archcheck` (ratchet). | §4.1, [20](20-target-architecture.md) |
| ✅ **Removed (W0.5, W3.40):** `kernel/workflowexec` and `kernel/runtime/compose` had no importers. Open: `acpcatalog.ResolveLaunch` and plugin host callbacks/`Reload` have no production caller. `delegation` tool types duplicate runtime's. `ErrHalted`/`ErrNoVisionModel` are each defined twice. — **`runtime/accessors` was constructed but unused and is now deleted (W3.40):** it was a second, unreachable copy of the kernel's read surface, and it carried eleven allowlisted edges that bought nothing (the kernel's module reach was counted twice). The ratchet went 77 → **66**. | [04](04-agent-runtime.md) |
| ✅ **Fixed (W0.5):** `contract/gen` CI drift check could never fail (gitignored output + `git diff`); it now builds the package. Open: the SDK surface now has one home (`kernel/contract/restapiapi` + `tools/sdkgen`); the event fixtures are still self-validating only. | [12](12-sdks-and-contract.md) |
| `designsystem.test.ts` scans only `components/`, not `features/`. 9 frontend modules are used only by their tests. Monaco loads from a CDN the CSP blocks. Fake file tree on 404. Observe badge never clears. | [11](11-frontend-console.md) |
| ✅ **Fixed (W1.6a):** never-emitted kinds deleted, ad-hoc `event.Kind("…")` strings (market included) made constants; `TestKindRegistryIsClosed` keeps the registry closed. | [06](06-data-memory-state.md), [07](07-autonomy-and-extensibility.md) |
| Stale package docs: `governor` (`PreferredProvider`), `creds` ("unencrypted"), Edict "ask-first" comments, several provider docs ("unsupported"), `journal` (sidecar index), email ("outbound-only"), `restapi` (doc lost). | [05](05-governance-routing-security.md), [06](06-data-memory-state.md), [08](08-providers.md), [09](09-channels.md) |
| ✅ **Fixed (W0.5):** `AGEZT_BROWSER_COOKIES` was never read — a lost feature, rewired. Open: ~15 channel `RequiredEnv` values disagree with factory gates. qq/wechat/zalo have no Config Center section. Boot banner says 6 guardians, 7 ship. | [09](09-channels.md), [10](10-tools.md) |
| CI aggregator `success*` match may not evaluate `needs.*.result`. `gofmt` roots differ between CI and `make fmt`. `scripts/webui-e2e.sh` still sets `AGEZT_MODEL=mock`. | [01](01-daemon-boot-cmd-agezt.md), [11](11-frontend-console.md) |

---

## 10. Glossary

| Term | Meaning |
|---|---|
| **Kernel** | `runtime.Kernel`, the in-process aggregate of journal, bus, stores, loop, governor and tools that a daemon (or tenant) hosts. |
| **Run / correlation id** | One governed execution of an intent. Every event of a run (and its sub-agents, policy decisions, tool calls) shares the correlation id. |
| **Governor** | Routing/budget layer in front of every model call; itself a `llm.Provider`. |
| **Chain / `@name`** | Ordered model fallback ladder (per task, per agent, named and reusable); expanded at one point in the governor. |
| **Edict** | Policy engine. Capability + trust level (L0–L4) → allow / ask / deny. |
| **Capability** | Policy axis a tool call maps to (e.g. `shell`, `http.post`, `code.exec`, `mcp.call`). |
| **Trust ceiling** | Upper bound on trust for a run (standing order, agent profile). It can only lower the level. |
| **HITL / approval** | Human-in-the-loop pause created when Edict says "ask" or a guard forces it. |
| **Warden** | Process isolation layer for tools that spawn processes. |
| **Netguard** | Egress SSRF guard. |
| **Journal** | Append-only BLAKE3 hash-chained event log; the system of record. |
| **Bus** | In-process pub/sub; durable publishes are journaled before fan-out. |
| **Roster / agent profile** | Durable named agent identity (soul, model, policies). |
| **Guardian** | Built-in system agent of the self-healing fleet. |
| **Soul** | An agent's persona/system prompt. |
| **Standing order** | Durable trigger rule: "when X (event/cron), wake agent with task Z". |
| **Cadence** | Typed schedule subsystem. |
| **Pulse** | Proactive heartbeat that observes, ranks importance, and tells or acts. |
| **Forge / skill** | Learned procedure with a governed lifecycle (draft→shadow→active→quarantined/archived). |
| **Pack / marketplace** | Installable bundle of skills + MCP servers + tool requirements; catalogue of packs. |
| **Workboard / seat / Proof** | Typed task queue; execution seat for a task; evidence gate before done. |
| **Assure** | Run → verify → retry-with-gap loop. |
| **Taste** | Operator exemplars of good output, injected before runs. |
| **World model** | Graph of the operator's projects, people, accounts and relations. |
| **Data lake** | File-based structured store exposed via the `db` tool. |
| **Board / mailbox** | Shared topic-addressed message board between agents and the operator. |
| **Control plane** | Loopback TCP NDJSON protocol between `agt`/Web UI and the daemon. |
| **agentgw** | Unix-socket gateway for agent-spawned subprocess code. |
| **ACP / MCP** | Agent Client Protocol (IDE ↔ agent); Model Context Protocol (tool servers). |
| **µ¢ (microcents)** | Money unit on the wire: $1 = 1e9 µ¢. |
