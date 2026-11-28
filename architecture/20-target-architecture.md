# 20 — Target Architecture (the redesign)

> **Status:** proposal, 2026-10-02. **Inputs:** the codemap (00–12), its findings register
> ([00 §9](00-README.md#9-verified-findings-register)), and `docs/REFACTORING-SCAN-2026-08.md` (Phases 0–3
> shipped). **Companion:** [21-migration-roadmap.md](21-migration-roadmap.md) says *how and in what order* we
> get here. This document says *what "clean" means*, precisely enough to be checked by a tool.
>
> **Read with [22-current-state.md](22-current-state.md).** This document was written on 2026-10-02 and
> its **"today" column is 8 weeks old**: the program has since shipped W0 through **W5.47**. Where a
> number below describes the tree *as it was on 2026-10-02*, it is kept and labelled as the baseline —
> the baseline is the point of comparison. Where a claim is simply **now false**, it is struck and the
> measured value takes its place. **§8 is the scorecard** and now carries the measured current value
> for every row, with a verdict of met / not met.

---

## 0. Why a redesign, and why not a big-bang rewrite

The 2026-08 refactor fixed **local** structure. Registries replaced switches, `main.go` lost 47%,
`agent.Run` was decomposed and 14 live defects were fixed. It did not change the **global** shape. Four
structural faults remain, and every finding in the register traces back to one of them.

| # | Structural fault | Measured (2026-10-02 → **2026-11-29**) | Findings it produces |
|---|---|---|---|
| **F1** | **Two god objects own the use cases.** `runtime.Kernel` has 284 methods and 60 fields. Feature logic (council, conductor, research, reaper, workboard dispatch, workflow execution, OKR, taste, intent, epistemic) lives *inside* the runtime package. `controlplane.Server` has 437 methods. | `runtime.Kernel` **284 → 105 exported verbs** (134 methods in total; 62 fields); `controlplane.Server` **437 → 5 exported methods** (120 in total). `kernel/runtime` **81 → 52** production files; `kernel/controlplane` **204 → 101**. The feature logic **moved out**: council/conductor/research → `kernel/modules/reasoning`, reaper → `kernel/modules/agents/reaper`, workboard/OKR/proof → `kernel/modules/work`, workflow execution → `kernel/modules/workflows`, taste → `kernel/modules/knowledge`, intent/epistemic → `kernel/platform/policy`. **Still open:** `runtime.Kernel` at 105 exported verbs is the one type left above the 60-method line, and `controlplane` is still the largest package at 101 files. | Hard to test in isolation; every feature edit touches the hub; tenant routing is per-handler discipline. |
| **F2** | **No single application boundary.** CLI and Web UI go through control-plane ops. REST, OpenAI, agentgw, channels, cadence, standing, selfrepair and overseer each call `RunWith` *directly*, each decorating the context in its own way. | The app boundary **exists**: **324 typed operations** built by 95 per-family builders under `kernel/app/*`, dispatched authn → authz → tenant → validate → audit. The **28 hand-written register functions are gone** (one native command remains: `whoami`). The 198 hand-written web routes are **derived** — 203 console routes from the registry + 21 console-native endpoints. `agentgw` and `overseer` no longer reach the runner. **Still open:** 14 `RunWith`/`RunWithRetry`/`RunAssured` call sites in 7 paths remain outside `modules/runs` — 2 in `kernel/app/runs` (the target shape), 10 in `cmd/agezt` (the composition root), and **2 in `kernel/modules/agents/selfrepair`**, a module reaching the host directly. | Run checks bypassed on REST/OpenAI; tenant leaks on `/events` and `/metrics`; unjournaled File Manager writes; SDK ↔ server drift; 198 hand-written web routes. |
| **F3** | **Cross-cutting concerns are opt-in per call site, not structural.** Policy, sandboxing, env scrubbing, SSRF-safe HTTP, journaling and atomic persistence each exist as excellent packages, but a call site must *remember* to use them. | **The opt-in is gone.** `tools/archcheck` now owns three forbidden-call rules — `exec`, `http-client`, `raw-write` — and the call-site allowlist is **empty**: **85 → 0** (exec 13 → 0, http-client 58 → 0, raw-write 14 → 0). A bare `http.Client{}`, a raw `os.WriteFile` and an unmanaged child process now fail CI. The **import** ratchet is **zero** as well (200 → 0). | Workflow nodes, council grounding, conductor verifier and `toolexec` skip policy/journal; plugins and `coding` get the full secret env; 3 different HTTP client postures in providers; configcenter writes plaintext 0644; vault races. |
| **F4** | **Contracts and implementations share packages.** The provider/tool contract lives in `kernel/agent` *with the loop*. Domain stores import it, so the data layer depends upward on execution. `kernel/controlplane`/`selfrepair` → `plugins/tools/overseertool`; `toolreg` → `runtime`. | **Resolved.** `kernel/agent` **no longer exists**: the contracts are `kernel/contract/llm` + `kernel/contract/toolapi` and the kept loop is `kernel/modules/runs/agent`. The upward edges are **0** and the kernel→plugins edge is **0** — the overseer repair engine lives in `kernel/app/overseer` behind `kernel/contract/overseerapi` (W3.8, W3.15), and the self-repair module now holds a `Ports` struct instead of the whole kernel handle (W5.4bd). | Import cycles get "solved" with func-pointer injection and setter wiring (`SetBus`, `SetMarket`, `Bind(LateDeps)`). |

**Decision: redesign every module's boundary and contract, and rewrite a module's internals only where
its internals are the problem.** Do this as a module-by-module *strangler*, not a big-bang branch.

Why not big-bang:
- 208k lines and 168k test lines (**now 254,362 production lines in 1,845 files and 309,518 test lines
  in 2,045 files — 2026-11-29**) encode hundreds of fixed bugs. The tests are the real specification.
- A rewrite from zero discards them and freezes the product for months.
- This repo already proved that a big extraction ships red without source-package tests (memory: *refactor
  extraction semantic drift*).

The strangler keeps `main` green after every PR. It still lets us replace whole modules wholesale. The
rewrite is real; it just lands one module at a time behind a stable contract.

**What gets rewritten from scratch** (internals are the problem):
- the application/op layer (new),
- the control plane (it becomes a transport),
- the run ingress pipeline (new),
- the tool invocation pipeline (new),
- triggers/autonomy (cadence + standing + pulse-initiative + workflow triggers + system tasks unify),
- storage (one store framework),
- the event log index + kind registry,
- config/secrets (settings + configcenter + vault unify),
- the channel supervisor + conversation store,
- the HTTP client factory and process-exec factory.

**What is kept and re-homed** (internals are good; the codemap and the 2026-08 scan agree):
- the `agent.Run` loop,
- the governor routing core,
- Edict's decision engine,
- the journal chain format,
- provider wire adapters (behind a fixed wire layer),
- channel transports,
- tool implementations,
- the skill/market/plugin logic,
- frontend views.

---

## 1. Architectural principles (each one is enforced, not aspirational)

| # | Principle | Enforced by |
|---|---|---|
| P1 | **Dependencies point down the layer stack only** ([§2](#2-the-layer-stack)). No upward, no sideways-between-modules except through the other module's `api` package. | `tools/archcheck` (new) in CI, with a ratchet allowlist that may only shrink |
| P2 | **Every use case is exactly one registered Operation.** All ingress adapters (control plane, Web UI, REST, OpenAI, agentgw, ACP, MCP-server, channels, triggers) call operations; none call domain services or the run engine directly. | archcheck: adapters may import only `app/...` + their transport libs; op-registry coverage test |
| P3 | **Cross-cutting concerns are pipelines, not helpers.** Authn/authz, tenant routing, validation, audit, policy, sandbox, redaction and journaling happen in the pipeline that *every* call traverses. A handler cannot opt out because it never sees an un-piped call. | Pipeline is the only constructor path; `go vet`-style analyzer forbids `exec.Command`, `http.Client{}`, `os.WriteFile` outside the owning platform packages |
| P4 | **Contracts live in leaf packages with zero logic.** Types and interfaces only; a contract package imports only other contract packages and the standard library. | archcheck layer L1 rule |
| P5 | **Each module owns its data exclusively.** Only module `X` reads or writes `X`'s store; others go through `X/api`. A store path can be opened once per process. | Store registry panics on a second open of the same path; archcheck forbids importing `X/internal` |
| P6 | **Fail closed at registration, not at run time.** A tool without a governed capability, an op without an authz level, an event kind without a schema, or a channel without a config schema is a **startup/test error**, never a silent runtime default-deny or no-op. | Registry `Validate()` called in boot + a test per registry |
| P7 | **One way to do each infrastructural thing.** One atomic writer, one store framework, one HTTP client factory, one process launcher, one SSE writer, one retry policy, one projection engine. | Analyzers from P3 + dead-duplicate tests |
| P8 | **Wiring is declarative.** Modules declare `Requires`/`Provides`; the composition root resolves them. No `SetX()` back-wiring, no `Bind(LateDeps)` phases, no func-pointer cycle breakers. | `module` registry topological start/stop; archcheck forbids exported `Set*` on module services |

---

## 2. The layer stack

```
 L7  cmd/agezt (composition root)        cmd/agt (CLI = thin client of L5 control-plane transport)
       │ imports everything below, wires modules, nothing else
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L6  plugins/*  — implementations of L1 contracts: providers, channel transports, tools, seeds
       │ may import L1 contracts + L2 platform (http/exec/...) ONLY. Never app, never modules' internals.
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L5  adapters/* (inbound transports)  controlplane · webui · restapi · openaiapi · agentgw · acp ·
       │                              mcpserver · channel ingress · trigger ingress
       │ may import app/ (operations + schemas) and L2 transport helpers (httpserver, sse, auth)
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L4  app/  — Operation registry + pipelines (authn/z, tenant, validate, audit), RunService (run ingress
       │      pipeline), ToolInvoker (tool pipeline). The ONLY entry to behaviour.
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L3  modules/<domain>/  — one tree per bounded context, each with:
       │   api/       exported service interface + DTOs (what other modules & app may import)
       │   internal/  model, store, service impl, projections (nobody else may import)
       │   ops.go     its Operations, registered into app (handlers call its own service)
       │   tools.go   its agent tools (via ToolInvoker registration)
       │   events.go  its event kinds + payload schemas (registered into eventlog)
       │   module.go  Module{Name, Requires, Provides, Start, Stop}
       │ may import: other modules' api/, L2, L1
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L2  platform/  — infrastructure with no domain knowledge:
       │   eventlog (journal+bus+index+kind registry+projections) · store (framework+registry) ·
       │   modelgw (governor) · policy (edict+approval+guards) · sandbox (warden+envscrub+exec factory) ·
       │   netout (netguard HTTP client factory+retry) · secrets+config (vault+settings unified) ·
       │   tenancy · httpserver/sse/auth helpers · clock/ids
       │ may import L1, L0
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L1  contract/  — pure types+interfaces: llm (Message, CompletionRequest/Response, Provider, Chunk, Usage),
       │          tool (ToolDef, Capability, Effect, Tool, Result), event (Event, Kind), channel
       │          (Channel, UnifiedMessage), op (Operation descriptor), ids
       │ may import L0 + stdlib only
 ────────────────────────────────────────────────────────────────────────────────────────────────
 L0  internal/ — brand, paths, atomicfile, strutil (leaf, stdlib only)
```

Today → target mapping of the key moves. **The "State" column is measured 2026-11-29** — see
[22-current-state.md](22-current-state.md) for the numbers and the commands.

| Today | Target | State | Why |
|---|---|---|---|
| `kernel/agent` (contract **and** loop) | `contract/llm` + `contract/toolapi` (L1, **done W1.1**) and the kept loop in `modules/runs/agent` | ✅ **done** — `kernel/agent` no longer exists; the contracts are `kernel/contract/{llm,toolapi}` and the loop is `kernel/modules/runs/agent/agent_run.go` | F4: data modules stop importing the loop. `memory` and `worldmodel` use only contract types (`Tool`, `Result`, `Provider`, `Message`) |
| `kernel/runtime` (284 methods) | **dissolved**: run engine → `modules/runs`; council/conductor/research → `modules/reasoning`; reaper → `modules/health`; workboard dispatch + proof + OKR → `modules/work`; workflow execution → `modules/workflows`; taste/intent/epistemic → `platform/policy` guards or `modules/knowledge` | ⚠️ **mostly done** — the runtime is down to **52 production files / 105 exported verbs** and the feature logic has moved; the reaper sits in `modules/agents/reaper` (not a `modules/health`); the daemon still holds 105 verbs | F1 |
| `kernel/controlplane` (437 methods) | `adapters/controlplane`: wire framing + auth only (~10 files). Handlers move to each module's `ops.go` | ⚠️ **mostly done** — `controlplane.Server` is down to **5 exported methods** (120 in total) and the handlers moved to `kernel/app/*`; but the package is still **101 production files** and still sits at the top level instead of `adapters/` | F1, F2 |
| `kernel/webui` 198 fixed routes | routes **derived** from op registry metadata (`HTTP: GET /api/x`) | ✅ **done** — **0 hand-written routes**; 203 console routes are derived from the registry plus 21 console-native endpoints | F2; deletes a hand-maintained table |
| `kernel/restapi`, `openaiapi`, `agentgw` call kernel interfaces directly | call `app` operations; OpenAI/REST runs go through `RunService` | ⚠️ **mostly done** — `agentgw` and `overseer` no longer reach the runner; REST and OpenAI still share one direct call at `cmd/agezt/api_engine.go:63` | F2: closes the run-check bypass and tenant leaks |
| `cadence` + `standing` + pulse initiative + `workflow` triggers + `cadence/systemtasks` + `scheduler` | `modules/triggers` (one model: `Trigger{Source, Target, Policy}`) | ❌ **not done** — no `modules/triggers`; the code is still at `kernel/cadence` (+`systemtasks`) and `kernel/standing`, and `kernel/modules/runs/scheduler` holds the plan executor (moved at W3.78) | Five overlapping wake mechanisms, one of which bypasses Edict |
| `settings` + `configcenter` + `creds` | `platform/config` (non-secret settings, schema registry) + `platform/secrets` (vault, keyring, file lock) — one precedence rule | ❌ **not done** — no `platform/config` or `platform/secrets`; the three packages are still separate at the top level. W1.8 did fix the *defects* (plaintext secrets, the loader bug, the lock held across an approval wait, unjournaled config access) but did **not** unify them — that is an owner decision (roadmap 5.5′) | Two "Config Centers", plaintext secrets, opposite precedence, races |
| `warden` + `envscrub` + ad-hoc `exec.Command` in plugins/coding/browser/git | `platform/sandbox` (**done W1.5**): `Command` presets a non-inheriting env; the only way to start a child outside warden (archcheck exec allowlist empty) | ✅ **done** — the exec allowlist is **0** | F3: secret leakage into plugin/git children |
| `netguard` + 3 provider HTTP postures + bare `http.Client` | `platform/netout` (**done W1.4**): `Egress.Client` / `OperatorClient` / `MetadataClient` — the only way to dial out (archcheck allowlist empty); retry stays provider-side | ✅ **done** — the http-client allowlist is **0** | F3: SSRF inconsistency, broken TransientError retry |
| `journal` + `bus` + `event` + 15 projections | `platform/eventlog` with a **kind registry** and a **sidecar index** | ❌ **not done** — no `platform/eventlog`; `kernel/journal`, `kernel/bus` and `kernel/event` are still separate. The **kind registry is done** (0 ad-hoc / 0 dead / 0 reserved, `TestKindRegistryIsClosed`); the **sidecar index is deferred on measurement** (W1.6b) and the journal is still a linear scan | No index (full scans on `why`, channel history, epistemic gate); 8 dead kinds; ad-hoc kinds |
| 13 `jsonstore` users + `board` single-instance rule | `platform/filestore` (**done W1.3**: 0600/0700 + cross-process `Lock`; path registry not needed, see roadmap) | ✅ **done** — `kernel/jsonstore` was deleted; `platform/filestore` now has **17 user packages** | P5; perms; vault races |
| `kernel/channel` + `channelwire` + `builtinchannels` | `contract/channelapi` (**done W1.1**) + `modules/channels` (supervisor, conversation store, accounts from config schema) + `plugins/channels/*` transports | ⚠️ **half done** — `contract/channelapi` exists and the transports are in `plugins/channels/*`; there is **no `modules/channels`**: `kernel/channel`, `kernel/app/channels` and `kernel/platform/channelwire` still hold the supervisor and the conversation store | Silent dead channels, panics crash daemon, history misses replies |
| `kernel/modules/extensions/plugin` + `plugins/sdk` + dead `contract/gen` | `platform/extension` (one out-of-process protocol, kinds: tool now; channel/provider later) + delete the dead schema halves | ❌ **not done** — no `platform/extension`; the protocol still lives in `kernel/modules/extensions/plugin` + `plugins/sdk` | Dead architecture |
| `kernel/controlplane` → `plugins/tools/overseertool` | the repair engine behind a contract port | ✅ **done (W3.8, W3.15)**: the repair engine lives in `kernel/app/overseer` behind the contract port `kernel/contract/overseerapi`; the tool is a thin L6 caller of the port | Kernel→plugins edge |
| **the whole L5 layer** | `adapters/*` | ❌ **not started** — `kernel/adapters/` **does not exist**; the eight transports are still top-level packages. `tools/archcheck/layers.json` already declares the rule, so it matches nothing | P1, P2: every inbound transport is an adapter that may import only `app/…` + transport libs |

---

## 3. The three pipelines (the heart of the redesign)

Every behavioural path in the system goes through one of these three. That is what makes the
cross-cutting guarantees structural (P3).

### 3.1 Operation pipeline (`app.Dispatch`)

```
 transport (cp/webui/rest/openai/agentgw/acp/mcp/channel/trigger)
   └─▶ app.Dispatch(ctx, Caller, OpName, rawArgs)
         1. authenticate   Caller → Principal{kind: operator|tenant|agent|system, tenant, scopes}
         2. resolve op     registry[OpName] → OpSpec{Input schema, Output schema, Authz, Tenancy, Stream, Audit}
         3. authorize      Principal × OpSpec.Authz   (replaces 47-op tenant allowlist & per-route levels)
         4. route tenant   ctx ← tenancy.For(Principal)  (MANDATORY; handlers never pick a kernel)
         5. decode+validate rawArgs → typed Input (JSON Schema generated from Go type)
         6. audit-begin    eventlog: op.invoked (kind registered, redacted args)       [if OpSpec.Audit]
         7. handler(ctx, Input) → Output | Stream[Output]
         8. audit-end      op.completed / op.failed
```

**OpSpec** is the single source of truth. Each of the following is *generated* from it. The middle
column names what each generation **replaced** on 2026-10-02; the right column is the state measured
on 2026-11-29.

| Generated from OpSpec | Replaced (2026-10-02) | State (2026-11-29) |
|---|---|---|
| control-plane op table | 321 ops in 28 hand-written register functions | ✅ **324 typed operations**, built by **95 per-family `Operations()` builders** under `kernel/app/*`; **1** native command left (`whoami`) |
| Web UI HTTP routes (`HTTP` hint) | 198 fixed route→op table entries | ✅ **0 hand-written**; 203 console routes derived from the registry + 21 console-native endpoints |
| REST `/api/v1` routes | hand-written restapi | ✅ **one home** — `kernel/contract/restapiapi`; the daemon registers from it |
| OpenAPI / JSON Schema → TypeScript client for the console | hand-written fetch wrappers | ✅ the generated TS client lives in `frontend/src/app/api`; the browser's payload types are generated too (358 interfaces + 143 aliases) |
| Python/TS/Rust SDK clients + contract fixtures | hand-written SDKs + `sdkparity` freshness check | ✅ the four SDKs are generated from `kernel/contract/restapiapi`; golden fixtures are recorded **by the server** and consumed by every SDK's test suite; `sdkparity` is retired |
| `agt` command help and `--json` shapes | parts of the help data table | ⚠️ **partial** — the operation vocabulary and the CLI command vocabulary each got one home (W3.79–W3.81), but the help text itself is still hand-written |

### 3.2 Run pipeline (`app/runs.Start`)

All ten of today's `RunWith` entry points collapse into **one** request type and one pipeline.

```
 RunRequest{ Intent, Agent?, Source{kind: chat|api|openai|channel|trigger|delegation|repair|resume|workboard},
             Correlation?, ParentRun?, Overrides{model, tools, profile, budget}, Attachments, Stream }
   └─▶ RunService.Start
         1. resolve agent       roster → AgentProfile (soul, model chain, policies, trust ceiling)
         2. effective config    daemon cfg ⊕ live edits ⊕ agent overrides (today's effectiveConfig)
         3. admission gates     vision gate · tool allowlist · execution profile · budget pre-check ·
                                halt state · anomaly breaker   (TODAY: only on the control-plane path)
         4. context assembly    profile/taste/memory/world/skills → context.selection events
         5. resume ticket       stores {agent slug + RunRequest}, NOT resolved overrides
                                (fixes: named agents with soul/model are non-resumable)
         6. loop                modules/runs/internal/loop (today's agent.Run, unchanged contract)
                                  model calls → platform/modelgw
                                  tool calls  → ToolInvoker (§3.3)
         7. post-run            skills outcome/forge · memory distill · proof/assure · lifecycle
```

Sources differ only in `Source.kind` (for labels, quotas and audit) and in which admission gates they
are *allowed* to relax. Relaxation is declared in a table, not in each caller. Delegation (sub-agent) is
just `Start` with `ParentRun` set. The depth, tree and fan-out rails become admission gates, so sub-agents
are governed identically by construction. That generalises the LD-1 fix.

### 3.3 Tool invocation pipeline (`app/tools.Invoke`)

One invoker is used by the agent loop, workflow nodes, `toolexec` (operator direct calls), council
grounding, the conductor verifier, MCP-server exposure and out-of-process plugins.

```
 Invoke(ctx, Caller{run|workflow|operator|system}, ToolName, Input)
   1. lookup         tool registry (static + forge_* + mcp_* + plugin.*)  — unknown ⇒ error
   2. capability     ToolDef.Capability REQUIRED and governed (registration-time error otherwise, P6);
                     dynamic surfaces register their capability when attached
   3. schema         validate Input
   4. policy         platform/policy.Decide(capability, trust ceiling, agent hard-denies, guards)
                     → allow | ask (approval.Submit) | deny          → policy.decision event ALWAYS
   5. execute        inside sandbox profile if the tool spawns processes (Launcher) and
                     netout profile if it dials (Client) — tools receive these, never build their own
   6. journal        tool.invoked / tool.result (redacted, artifact offload) ALWAYS, incl. deny
```

This removes every side-path finding:
- workflow nodes journaling no policy/tool events,
- council `web_search` without a policy check,
- conductor verifier without a `code.exec` decision,
- `toolexec` emitting no `tool.result` on deny,
- `tool_search` and `browser.*` with no capability.

---

## 4. Module catalogue (L3)

Each module = one bounded context with exclusive data ownership. Columns: what it owns, its public `api`,
and the platform services it needs. **The "State" column is measured 2026-11-29**: does
`kernel/modules/<name>` exist, and does the code it was meant to absorb still live at the top level?

| Module | Owns (data) | Public api (examples) | Needs (L2) | Absorbs today's | State |
|---|---|---|---|---|---|
| `runs` | run registry, resume tickets, steering/interventions | `Start`, `Get`, `List`, `Cancel`, `Steer`, `Halt`/`Resume`, `Why` | eventlog, modelgw, policy, tools invoker | `runtime` run engine, the runner, `agent` loop, `resume`, `delegation`, `intervention`, `convo`, `contextselect`, `planner`, `scheduler` (plans), `meshctx` | ✅ **exists** (`kernel/modules/runs`, 83 prod files) — but `kernel/runtime` still holds **52** production files and **105** verbs, and `kernel/planner`, `kernel/contextselect`, `kernel/reflect` are still at the top level |
| `agents` (fleet) | roster profiles, guardians | `Create/Edit/Remove/Wake`, `Repair`, `Overseer.*` | store, runs/api, triggers/api | `kernel/modules/agents/roster`, `kernel/modules/agents/selfrepair`, overseer logic, `builtinguardians` seeding, reaper | ✅ **exists** (`kernel/modules/agents`, 33 prod files) — roster, selfrepair and reaper are in; the overseer app lives at `kernel/app/overseer` behind a contract port (W3.8, W3.15) |
| `knowledge` | memory, world model, taste, operator profile | `Remember/Recall/Forget`, `World.*`, `Taste.*`, `Profile.Distill` | store, eventlog, modelgw (aux) | `memory`, `worldmodel`, `taste`, brain/profile distill | ✅ **exists** (`kernel/modules/knowledge`, 26 prod files: `memory`, `taste`, `worldmodel`) |
| `skills` | skills + bundles | `Create/Promote/Quarantine/Activate`, `Bundle.*` | store, eventlog, modelgw | `kernel/modules/skills` (Forge + built-in bundles + seeding) | ✅ **exists** (`kernel/modules/skills`, 17 prod files: `skill`, `builtins`) |
| `market` | packs, sources, installs | `List/Install/Uninstall/Sync/Publish` | store, netout, skills/api, mcp/api | `market`, `builtinmarket` | ❌ **not created** — still `kernel/market` (14 prod files) at the top level |
| `work` | workboard tasks, OKRs, proofs, seats | `Task.*`, `OKR.*`, `Prove`, `Dispatch` | store, runs/api, eventlog | `kernel/modules/work` (`workboard`, `okr`, `proof`, `assure`, `seat`) | ✅ **exists** (`kernel/modules/work`, 21 prod files: `workboard`, `okr`, `proof`, `seat`, `api`) |
| `workflows` | workflow graphs, run history projection | `Save/Run/Test/Draft` | store, tools invoker, modelgw | `kernel/modules/workflows/workflow` (store, validate, templates, trigger runner, engine, draft, test-node) | ✅ **exists** (`kernel/modules/workflows`, 12 prod files) |
| `triggers` | schedules, standing orders, webhooks-in, observation rules, system tasks | `Create/Fire/Pause`, `SystemTask.*` | store, eventlog, clock, runs/api, workflows/api | `cadence`(+`systemtasks`), `standing`, pulse initiative, workflow triggers | ❌ **not created** — still `kernel/cadence` (12 prod files, incl. `systemtasks`) + `kernel/standing` (6) |
| `pulse` | observers, briefs | `Beat`, `Observers.*`, `Briefs` | eventlog, channels/api (sinks) | `pulse`, `anomaly`, `alerter` | ❌ **not created** — still `kernel/pulse` (14), `kernel/anomaly` (2), `kernel/alerter` (3) |
| `channels` | accounts, conversations (sessions), live state | `Send`, `SendMedia`, `Accounts.*`, `Conversation.*` | config/secrets, netout, runs/api | `channel`, `channelwire`, `builtinchannels`, channel handler in `cmd/agezt` | ❌ **not created** — `kernel/channel` (5), `kernel/app/channels` (20) and `kernel/platform/channelwire` (1) hold it; the transports are already in `plugins/channels/*` |
| `reasoning` | — (stateless harnesses) | `Council`, `Conductor`, `Research` | runs/api, tools invoker, modelgw | `runtime/{council,conductor,research}*` | ✅ **exists** (`kernel/modules/reasoning`, 9 prod files) |
| `board` | board/mailbox | `Post/Read/Watch` | store, eventlog | `kernel/modules/board/board` | ✅ **exists** (`kernel/modules/board`, 1 prod file) |
| `artifacts` | blobs, index, data lake | `Put/Get/List/Collect`, `DB.*` | store | `kernel/modules/artifacts` (`artifact`, `datalake`) | ✅ **exists** (`kernel/modules/artifacts`, 8 prod files) |
| `extensions` | MCP registry, plugin specs, ACP catalog, toolforge, toolbox | `MCP.*`, `Plugins.*`, `Forge.*`, `Toolbox.*` | sandbox, netout, store | `mcp`, `plugin`, `toolforge`, `toolbox`, `acpcatalog` | ✅ **exists** (`kernel/modules/extensions`, 42 prod files) — but the *protocol* target `platform/extension` does not |
| `providers` | catalog, keyring selection, ChatGPT auth, provider bootstrap | `Catalog.Sync`, `Keys.*`, `SignIn` | secrets, netout, modelgw registry | `catalog`, `chatgptauth`, `api`, `boot` | ✅ **exists** (`kernel/modules/providers`, 24 prod files: `api`, `boot`, `catalog`, `chatgptauth`) |
| `system` | update, backups, status, doctor | `Update.*`, `Status`, `Doctor` | sandbox, netout | `update`, status/doctor ops | ❌ **not created** — still `kernel/update` (4) + `kernel/app/system` (5) |
| `media` *(implied by `voicetool`/`imagetool`/`reranktool`)* | media tools | — | sandbox, netout | `voicetool`, `imagetool`, `reranktool` | ❌ **not created** — the three one-file packages are still at the top level |
| `health` | reaper, health probes | `Reap.*`, `Health.*` | store, eventlog | `reaper` | ⚠️ **renamed, not created** — the reaper lives in `kernel/modules/agents/reaper` (inside the fleet module, not its own) |

Rules that keep modules clean:
- A module's **tools** are registered by the module (`tools.go`) and call the module's own service. So
  `plugins/tools/boardtool`, `workboardtool`, `skilltool`, `standingtool`, `workflowtool`, `runstool`,
  `introspecttool`, `overseertool`, `forgetool`, `mcptool`, `config`, `db` and `artifacts` move *into*
  their modules.
- `plugins/tools/*` keeps only tools that are **host capabilities**: shell, file, http, fetch, browser,
  websearch, code_exec, coding, acp_agent, homeassistant, notify/send_media (via `channels/api`), peer.
- **Cross-module calls go through `api` interfaces only.** Cross-module *reactions* go through events
  (`eventlog.Subscribe(kind)`), never through back-pointers.

---

## 5. Platform layer (L2) — one implementation each

**State measured 2026-11-29.** `kernel/platform` holds **16 package directories (18 packages)** /
39 production files / 3,839 lines.

| Package | Contract | Fixes | State |
|---|---|---|---|
| `platform/eventlog` | `Publish(ctx, Event)`, `PublishStreaming`, `Subscribe(filter)`, `Query(index)`; **KindRegistry** (`Register(kind, payloadSchema, journaled bool)`); sidecar **index** by correlation/cause/kind/subject (rebuildable from segments); `Project(kinds, fold)` engine; **tenant-scoped** subscriptions | Full-scan `why`/history/epistemic; dead and ad-hoc kinds; unfiltered `/events`; mid-file corruption aborting boot (quarantine segment + continue read-only) | ❌ **not created** — still `kernel/journal` + `kernel/bus` + `kernel/event`. The **kind registry is done** (0 ad-hoc / 0 dead / 0 reserved) and mid-file corruption is quarantined (W1.6c); the **sidecar index is deferred on measurement** (W1.6b) and the journal is still a linear scan |
| `platform/filestore` (W1.3) | `Load`/`LoadFrom`/`Save` (atomic, 0600/0700), `Lock(path)` (cross-process file lock; vault + settings merge-on-save). `Collection[T]` and a path `Registry` were dropped after measurement: one store has multiple holders and it is already single-instance | Single-instance hazard, 0644 stores, vault races, plaintext configcenter | ✅ **done** — `kernel/jsonstore` was deleted; `platform/filestore` now has 17 user packages |
| `platform/modelgw` | today's governor routing/budget core + aux-call helper; **pricing becomes per-instance** (no package global `liveCatalog`) | Global catalog shared by tenants | ❌ **not created** — still `kernel/governor` (23 prod files) |
| `platform/policy` | Edict decision engine + approval + guards (epistemic, intent/regret, prompt-injection) behind `Decide(ctx, Request) Decision`; approvals **persisted** (survive restart) | Guards scattered in runtime; in-memory approvals lost on restart | ⚠️ **partly done** — `kernel/platform/policy` exists (`admission`, `epistemic`, `guards`), but the Edict engine is still `kernel/edict` (9 prod files) and approvals are still `kernel/approval` (4), in memory |
| `platform/sandbox` | `Launcher.Start(ProcSpec{profile, env policy, cwd, limits})` — env scrubbed by default, secrets by explicit grant; backends: host-pg, docker, (future) job objects/namespaces | Plugin/git/coding/browser children inheriting secrets; Docker `-e` argv secrets; Windows grandchildren | ⚠️ **partly done** — `kernel/platform/sandbox` exists and the **exec allowlist is 0** (W1.5); but `kernel/warden` (11) and `kernel/executionprofile` (15) are still separate top-level packages, and the `Launcher.Start(ProcSpec)` contract was deliberately **not** built (see roadmap W1.5) |
| `platform/netout` | `Client(Profile{public|private-ok|loopback-ok, allowlist})` with uniform retry (transient classification by **type**, not text) + Retry-After + body cap | 3 SSRF postures; TransientError never retried; no `fetch` allowlist | ✅ **done** — the **http-client allowlist is 0** (W1.4); uniform retry was deliberately left provider-side |
| `platform/config` + `platform/secrets` | One precedence: **explicit runtime edit > config store > env > default** for settings; secrets only from vault (env import is a one-shot migration); schema registry is the source for UI, env docs, channel RequiredEnv | Two Config Centers; opposite precedence; RequiredEnv drift; dead env vars | ❌ **not created** — still `kernel/settings` (8), `kernel/configcenter` (14), `kernel/creds` (29). W1.8 fixed the *defects* (plaintext secrets, the loader bug, the lock across an approval wait, unjournaled config access) but the **unification is an owner decision** (roadmap 5.5′) and was not taken |
| `platform/tenancy` | `For(Principal) Scope{base dir, stores, eventlog view, budgets}` | Tenant leak via unscoped surfaces | ❌ **not created** — still `kernel/tenant` (1) |
| `platform/httpx` | httpserver + **one SSE writer** (gate + keepalive) + auth extractors | 9 SSE implementations (partly done) | ❌ **not created** — still `kernel/httpserver` (7), `kernel/auth` (3), `kernel/streamlimit` (1). The server-side SSE writer is now centralized in `kernel/httpserver/sse.go`; three emitters still write `text/event-stream` by hand (`kernel/restapi/restapi_routes_runs.go`, `kernel/modules/extensions/mcp/http.go`, `…/http_helpers.go`) |

---

## 6. Extension model (L6) — one protocol, three kinds

- **In-process plugins** (compiled in) implement L1 contracts and register through their module:
  - providers → `providers` module registry
  - channels → `channels` registry
  - tools → ToolInvoker registry

  Each registration carries its **schema** (config fields, capability, effect). Registries validate at boot (P6).
- **Out-of-process extensions** (`platform/extension`) use one versioned protocol (today's stdio line-JSON
  v1, kept). Kind `tool` ships today; `channel` and `provider` are reserved but **not** half-specified:
  delete the dead `contract/gen` capability halves until implemented. Children are always started through
  `sandbox.Launcher`.
- **Data extensions** (skills, market packs, MCP servers, workflows) stay data and go through their modules'
  ops; this part was already excellent per the 2026-08 scan.

---

## 7. Frontend and SDK alignment

- `frontend/src/app/api` becomes a **generated** typed client from the op registry's OpenAPI. Hand-written
  fetch wrappers disappear, so a renamed field is a TypeScript error instead of an empty table.
- Frontend layering mirrors the backend: `features/*` may import `components/`, `lib/`, `app/`; never the
  reverse; features never import each other. Enforce it with an eslint boundaries rule. Today `components/`
  and `lib/` import `features/`, and features have cycles.
- SDKs (Go/Python/TS/Rust) are generated from the same OpenAPI. Contract fixtures are produced *by the
  server* in tests (golden), consumed by every SDK's test suite. This replaces the self-validating fixtures
  and the freshness-only `sdkparity`.

---

## 8. What "done" looks like (measurable exit criteria)

**Measured 2026-11-29** against `main` at `e92710e2` + the uncommitted hardening edits. Every number
here is reproducible; the commands are in [22-current-state.md §9](22-current-state.md#9-how-to-re-measure-this-document).
The baseline column is the 2026-10-02 measurement, kept so the distance travelled stays visible.

| Metric | Baseline (2026-10-02) | **Today (2026-11-29)** | Target | Verdict |
|---|---|---|---|---|
| archcheck violations (`tools/archcheck/allowlist.txt`) | **200** (88 plugin-reach · 70 cross-module · 34 adapter-bypass · 8 upward) | **0** — the allowlist holds no entries; 348 packages placed | **0** | ✅ **met** |
| Direct `exec.Command` / `http.Client{}` / `os.WriteFile` outside their L2 home (`tools/archcheck/calls-allowlist.txt`) | **85 sites** (13 exec · 58 http-client · 14 raw-write) | **0** (exec 0 · http-client 0 · raw-write 0) — the allowlist is empty | 0 | ✅ **met** |
| Methods on the biggest type | `controlplane.Server` 437, `runtime.Kernel` 284 | **1 type over the line**: `runtime.Kernel` at **105 exported** (134 in total). `controlplane.Server` is down to **5 exported** (120 in total); next largest is `webui.Server` at 56 | no type > 60 methods | ❌ **not met** (one holdout) |
| Largest Go package (production files) | controlplane 204, runtime 81 | controlplane **101**, runtime **52** (the largest single package dir in the repo is `cmd/agt` at 235) | ≤ 40 | ❌ **not met** |
| Run entry points outside `modules/runs` | 10 | **14 call sites in 7 paths**: 2 in `kernel/app/runs` (the target shape), 10 in `cmd/agezt` (composition root), **2 in `kernel/modules/agents/selfrepair`** | **1** (`RunService.Start`, called only from `app` ops and triggers) | ❌ **not met** (2 module sites left) |
| Hand-maintained route/op/SDK tables | control plane table, 198 webui routes, 4 SDKs | **0** — 203 console routes + 21 console-native endpoints are derived; 324 typed operations are built by 95 per-family `Operations()` builders; 4 SDKs are generated from `kernel/contract/restapiapi` | 0 (generated) | ✅ **met** |
| Event kinds without schema / never emitted | ~7 ad-hoc / 8 dead | **0 ad-hoc / 0 dead / 0 reserved** (`TestKindRegistryIsClosed`). Payload schemas per kind: **not yet built** | 0 / 0 | ✅ **met** (payload schemas outstanding) |
| Journal full scans on hot paths (`why`, channel history, epistemic gate) | 3+ per call | **still scan-only** — W1.6b was deferred on measurement (≈490 events/day → ≈33 s per scan at a year's volume); the journal is still linear | 0 (index) | ❌ **not met** (deferred, measured) |
| Registry-time validation (tools, ops, kinds, channels, settings) | partial (tests only) | operations, tools and event kinds validate at registration; **channels and settings do not yet validate against a schema at boot** | all, at boot + test | ⚠️ **partial** |
| Findings register items open | ~60 | the register holds 78 rows, **41 without a ✅ marker** — but it is a 2026-10-02 snapshot and each row's true state now lives in the slice that closed it; it needs a **re-audit**, not a mechanical refresh | 0 | ⚠️ **stale, not re-audited** |

### 8.1 What the scorecard says the remaining work is

The three structural faults are **closed or nearly closed**: F4 is resolved, F3 is met on both
ratchets, and F1's god objects are shrunken to one holdout. What the scorecard still shows is not a
behaviour problem — it is **path and ownership**:

1. **`kernel/adapters/` does not exist.** L5 is still eight top-level transport packages, and
   `tools/archcheck/layers.json` already declares the `kernel/adapters/...` rule, so the rule matches
   nothing. Moving the eight transports is what makes the ≤ 40-file target reachable for
   `controlplane`.
2. **The L2 platform layer is half-built.** `platform/eventlog`, `platform/modelgw`,
   `platform/config` + `platform/secrets`, `platform/tenancy`, `platform/httpx` and
   `platform/extension` do not exist; their code still lives at the top level.
3. **Seven L3 modules were never created** — `triggers`, `pulse`, `channels`, `market`, `system`,
   `media` (and `health`, whose code already sits in `modules/agents/reaper` under another name).
4. **The daemon still holds 105 verbs**, and the self-repair module still reaches the host's runner
   directly (2 call sites).
5. **The journal has no index** — deferred on measurement, and still the right call at this volume.

The full measured list, with the commands to reproduce it, is in
[22-current-state.md](22-current-state.md).

## 9. Non-goals and constraints carried over

- **Stdlib-first** stays; new dependencies follow `DEPENDENCIES.md` + `depscheck`. Whether to adopt an
  embedded SQL store is an owner decision, see [21 §5](21-migration-roadmap.md#5-open-decisions-owner).
- **Default-allow** posture stays. Hard denies, SSRF, budgets and explicit HITL stay (owner law).
- **No default provider/model** stays.
- **Boot resilience** stays: recoverable mismatches warn and degrade.
- **`agt` stays a thin client:** offline commands operate on `AGEZT_HOME` only through the same module
  stores (with the cross-process lock), never by re-implementing file formats.
- **The journal chain format is frozen** (v1 segments stay readable forever). The index is additive and
  rebuildable.
