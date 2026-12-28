# 04 — Agent Runtime (kernel/runtime, the loop in kernel/modules/runs/agent, tool execution, delegation, resume, proof)

**Scope:** `kernel/runtime` (61 non-test files); the agent loop `kernel/modules/runs/agent` (W3.76h moved it out of the top-level `kernel/agent`); the run engine `kernel/modules/runs/runner` (W3.76j moved it out of the daemon's `kernel/runtime/runexec`); and the satellite packages `kernel/toolexec`, `kernel/modules/extensions/toolforge`, `kernel/contextselect`, `kernel/delegation`, `kernel/intent`, `kernel/planner`, `kernel/reflect`, `kernel/modules/runs/resume`, `kernel/modules/runs/api` (W3.76z — the runs module's vocabulary and ports), `kernel/modules/runs/steer`, `kernel/modules/runs/intervention`, `kernel/modules/runs/runctx`, `kernel/modules/runs/registry`, `kernel/modules/runs/state` (W3.76ae — the live-run state: the steering registry and the per-run registration/cleanup), `kernel/modules/runs/publish` (W3.76ag — what a run says about itself), `kernel/modules/runs/lifecycle`, `kernel/modules/runs/prompt`, `kernel/meshctx`, `kernel/modules/work/proof` and the contract rows they now hold (`kernel/contract/proofapi`, `kernel/contract/assureapi`). The **seat catalog** (`kernel/modules/work/seat`) is the composition root's file; the kernel holds its port (`kernel/contract/seatapi`, W3.41). The tool registry is **no longer among them**: it moved down to the contract layer in W3.39h (`kernel/contract/toolregapi`) and is described in [10-tools.md](10-tools.md). The **run context** — the vocabulary a run carries — moved into the runs module in W3.76c (`kernel/modules/runs/runctx`); the daemon keeps the doors. The **resume ticket's lifecycle** — who owns the durable ticket, when it is refreshed and when it is deleted — moved into the runs module in W3.76ah (`kernel/modules/runs/resume`); the daemon keeps only its **boot-time resumer** and its **shutdown protocol** over the tickets, and asks the module for both. The **run registry** — the live-run store, the halt latch and the drain accounting — moved into the runs module in W3.76d (`kernel/modules/runs/registry`), together with the halt/resume/cancel surface over it (`kernel/modules/runs/lifecycle`); the daemon keeps only the store handle and the two side effects the module cannot perform itself. The **prompt assembly** — what a run knows before it starts: the live identity, the operator profile, the taste exemplars, the recalled memory, the resolved world entities, the activated skills and the host-environment preamble — moved into the runs module in W3.76e (`kernel/modules/runs/prompt`); the daemon keeps the two doors and the three-verb host port (the live identity, the bus, the clock).

Everything below was read from the working tree on disk (2026-10-02), not from `docs/`. Where a code comment contradicts the code, the code wins and the discrepancy is listed under "Gotchas".

Sibling docs: governor, Edict, approvals, warden: [05-governance-routing-security.md](05-governance-routing-security.md). Journal, bus, event kinds, memory, worldmodel, workboard, okr: [06-data-memory-state.md](06-data-memory-state.md). Control-plane `handleRun`, REST, OpenAI API: [03-control-plane-and-http.md](03-control-plane-and-http.md). Daemon boot, `runtime.Config` population from env, the boot-time resumer: [01-daemon-boot-cmd-agezt.md](01-daemon-boot-cmd-agezt.md). Concrete tools: [10-tools.md](10-tools.md). Providers: [08-providers.md](08-providers.md). Scheduler, cadence, standing, pulse, MCP, workflow: [07-autonomy-and-extensibility.md](07-autonomy-and-extensibility.md).

---

## 1. Responsibilities at a glance

| Concern | Owner | One-liner |
|---|---|---|
| Single-agent tool loop | `kernel/modules/runs/agent.Run` | model request, then tool gate/execute/finalize, then repeat. Panic firewall, iteration and cost caps, auto-continue, compaction, steering, checkpoint. |
| Provider and Tool contracts | `kernel/modules/runs/agent` (`Provider`, `StreamingProvider`, `Tool`, `ToolDef`, `Result`) | Every LLM adapter and every tool in the repo implements these. |
| Composition root | `runtime.Open` (`compose.go`) | Opens ~20 stores under `AGEZT_HOME`, builds `*Kernel`, registers in-process tools (memory/world/delegate), starts the agentgw listener. The daemon's own composition root (`cmd/agezt`'s `openAppKernel`) adds the voice/image/rerank/market tools and the seats, lake and artifact ports on top (W3.41–W3.46). |
| Run engine | `runner.Runner.RunWith` (+ `RunAssured`, `RunWithRetry`) | Run registration, ctx stamping, intent framing, heuristic bypass, system-prompt assembly, model resolution, LoopConfig, resume ticket, post-run hooks (distill/forge/shadow-eval/lifecycle). **W3.76ac** moved the daemon's five doors over those operations away: the daemon hands over the module's **FACE** (`RunnerService`, the port `api.RunnerService` in the runs module's own api package) and the run identity (`NewCorrelation`) stays with the host. |
| Tool-call policy | `(*Kernel).policyHook` (`policy.go`) | Adapts Edict to `agent.Policy`: capability resolution, trust ceiling, per-agent tool policy, epistemic gate, intent/regret gate, prompt-injection guard, auto-approve grant, live HITL via `approval.Registry.Submit`. |
| Halt / cancel / drain | `kernel/modules/runs/lifecycle.Manager` (over `kernel/modules/runs/registry.Registry`) | `Halt`, `HaltWith`, `CancelRun`, `DrainAndHalt`, `Resume`, `NewCorrelation` (`run-<ulid>`). W3.76d moved the manager and the store it holds into the runs module; the daemon keeps the two side effects the module cannot perform itself (`Suspend`, `PublishBus`). **W3.76aa** moved the daemon's nine verbs over those operations away too: the daemon hands over the module's **FACE** (`LifecycleService`) and the run identity (`NewCorrelation`, `SubjectForRun`) stays with the host. |
| Live steering | `kernel/modules/runs/steer` + `kernel/modules/runs/intervention` | pause / step / resume / steer / BTW note / lease-bounded intervene, applied at the loop's iteration boundary. |
| Delegation | `kernel/modules/runs/delegation` (+ `kernel/modules/runs/retry`) | `delegate` / `delegate_await` tools; depth, fan-out, tree-total and spend rails; async spawns. **W3.76f** moved the engine out of `kernel/runtime` (and the vocabulary out of `kernel/delegation`); the daemon keeps the fourteen doors in `subagent_doors.go` and the child loop the engine asks it to run. **W3.76ai**: the `retry` package's rules are the module's own for the root run as well — the daemon's three forwarding verbs over them are gone. |
| Loop configuration | `kernel/modules/runs/loopcfg` | The **shape** every governed run's loop must have, root or delegated: the tool surface (the run's allowlist, the agent profile's allow/deny policy, the noise policy's pruning), the deferred-discovery tool, the tool selector, the context budget, the artifact offload, the cost function and the elided-output summarizer. **W3.76g** moved the rule out of `kernel/runtime`; **W3.77** moved the **door** with it: the run engine and the delegation engine — both inside the module — hold the module's service and ask it (`Service.Build`), and the daemon keeps only the **wiring** (`loopcfg_wiring.go`: the projection of its effective configuration and the live collaborators the rule is built from — the live tool surface, the tool-phase service, the bus, the policy hook, the artifact port, the model catalog). |
| Restart resume | `runtime/resume.go` + `kernel/modules/runs/resume` | Durable per-run ticket and per-iteration conversation snapshot. **W3.76ah** moved the ticket's **lifecycle** (the claim, the snapshot, the finalization) into the module's own service; the daemon keeps the boot-time resumer and the `Suspend` protocol. |
| Completion assurance | `contract/assureapi` (the rows, the parser and the bounded loop), `Runner.VerifyCompletion`, `kernel/proof`, `ProveTask` | Verify-and-retry loop; acceptance-criteria proof gate for workboard tasks. |
| Shared direct/workflow tool path | `toolapi.Invoker` via `(*Kernel).RunTool` (default `toolexec.NewInvoker`) | Operator/CLI/research plus registered-tool, HTTP, pipeline and canvas-node workflow calls: merged lookup, schema, resolved definition → policy, audit, execution. |
| Tool registry (boot) | `kernel/contract/toolregapi` | Spec registry with Build / PreOpen / Configure / Late phases used by `plugins/builtintools`. |
| Script tools | `kernel/modules/extensions/toolforge` + `scripttool.go` | Agent-authored scripts. Lifecycle draft, test, promote, quarantine. Exposed as `forge_<name>`. |
| Context selection audit | `kernel/contextselect` + the runs module's publish surface (`kernel/modules/runs/publish`) | Candidate scoring and `context.selection` manifests for memory/world/skill injection; the failure analysis (W3.76ag). |
| Intent framing | `kernel/intent` | Deterministic utterance → `Frame` (ambiguity, harmful reading), action regret axes, confirmation gating. |
| Aux "multi-model" features | `kernel/modules/reasoning` (council, conductor, research) + `workflow*.go` | Council of Elders, Conductor (thinker/worker/verifier), deep research, workflow graph execution and drafting. The three reasoning features moved to their own module in W3.1; the workflows stay here. All use `completeAux`. |

---

## 2. Package dependency map

From `internal-deps.txt` (`pkg -> deps`):

```
kernel/modules/runs/agent -> kernel/bus kernel/event                 (leaf-ish; imported by every provider and tool)
kernel/runtime      -> brand, agent, approval, bus, configcenter,
                       contextselect, edict, event, governor, intent, intervention,
                       journal, reflect, resume, roster,
                       runner, state,
                       tenantctx, toolexec, ulid, warden, worldmodel
                       (modules/runs/{delegation,retry} — the delegation engine and the retry vocabulary, W3.76f)
                       (modules/runs/loopcfg — the loop configuration's rule, W3.76g)
                       (modules/runs/scheduler — the plan DAG executor, W3.78: its path moved into the module)
                       (contract/{artifactapi,assureapi,cadenceapi,catalogapi,datalakeapi,marketapi,mediaapi,mcpapi,memoryapi,okrapi,proofapi,seatapi,skillapi,standingapi,tasteapi,toolforgeapi,toolregapi,workboardapi,workflowapi,worldmodelapi} — the rows and ports, W3.41–W3.58)
kernel/modules/runs/runner -> agent, approval, bus, configcenter,
                            edict, event, intent, journal, reflect, resume, roster, scheduler,
                            state, warden, worldmodel           (never imports kernel/runtime; KernelAPI interface)
kernel/modules/runs/lifecycle -> event, ulid, modules/runs/registry
kernel/runtime/compose   -> agent, edict, imagetool, reranktool, voicetool, warden    (NO importers: dead)
kernel/contract/types    -> (none)   (the shared value types; L1 contract, W2.58)
kernel/app/tools   -> contract/{toolapi,toolphaseapi}, platform/toolpipeline
kernel/toolexec     -> contract/toolapi, platform/toolpipeline (legacy forwarding only)
kernel/platform/toolpipeline -> contract/{llm,policyapi,toolapi,toolphaseapi}, event, platform/{policyctx,schema,toolaudit,toolinvoke,tooloutput}
kernel/contract/toolregapi -> contract/{acpapi,agentapi,artifactapi,boardapi,cadenceapi,channelapi,configapi,datalakeapi,eventapi,introspectapi,journalapi,mcpapi,overseerapi,pluginapi,reasoningapi,skillapi,standingapi,toolapi,toolforgeapi,types,wardenapi,workboardapi,workflowapi}
kernel/modules/extensions/toolforge    -> filestore, ulid
kernel/modules/runs/delegation -> agent, edict, event, modules/runs/{prompt,registry,retry,runctx,steer}, contract/{agentapi,toolapi}
kernel/modules/runs/retry      -> contract/agentapi
kernel/modules/runs/resume -> internal/atomicfile, contract/llm, contract/agentapi, runs/runctx, event   (W3.76ah: the ticket's lifecycle lives here too — it reads the run's own context and publishes its anomalies)
kernel/planner      -> internal/strutil, agent, intent
kernel/reflect      -> bus, event, journal, worldmodel
kernel/contextselect-> worldmodel   (the memory's rows come from contract/memoryapi, W3.57)
contract/assureapi   -> (none)   (the rows, the parser and the bounded loop — W3.31, W3.64)
contract/proofapi    -> contract/assureapi
modules/work/proof   -> contract/proofapi
modules/work/intent, intervention, meshctx -> (none)
```

Reverse deps (who uses this area):

- `kernel/runtime` is imported by `cmd/agezt`, `kernel/controlplane`, `kernel/app/overseer`, `kernel/app/introspect`, `kernel/app/guardians`, `plugins/builtintools`, and the tools `conductor`, `council`, `research`. The **cadence system tasks** are NOT among them (W5.4e): they used to take a live kernel, and they now take the **contract's** port set (`cadenceapi.SystemTaskPorts`), which the kernel hands over — so the cadence module names the contract and never the kernel. Neither is the **self-repair module** (W5.4bd), and it is the last one: it used to hold the whole kernel handle and ask it for eleven verbs, and it now holds a **Ports** struct that the composition root fills (`cmd/agezt/selfrepair_port.go`) — so the module names no handle at all, and the **last** cross-module edge in the tree is gone.
- `kernel/modules/runs/agent` (the loop; W3.76h moved it out of the top-level `kernel/agent`) is imported by every provider (`plugins/providers/*`), every tool (`plugins/tools/*`), `governor`, `skill`, `scheduler`, `market`, `plugin`, `worldmodel`, `controlplane`, `cmd/agt`, `cmd/agezt`. Two modules are NOT among them, for the same reason: the **memory module** (W3.57) and the **pulse module** (W3.66) both need the structured-output path, and a module may not name another module — so the path became a **port** the daemon injects. The port lives in the provider's own contract (`llm.Generator`), and `memoryapi.Generator` is its **alias**, so there is one spelling of the path in the tree.
- The **agent gateway** is the **daemon's** transport (W3.67): it used to be built inside `runtime.Open`, which made the kernel (L3) import an **adapter** (L5) — an upward edge — and gave every kernel (the primary, and every tenant that booted) a gateway of its own over a socket path that was never written anywhere or exported to a child process, so nobody could reach it. It is now built by the **composition root** (`cmd/agezt`) over the kernel's own ports (`k.Bus()`, `k.Memory()`, `k.Roster()`, `k.ConfigCenter()`, `k.Journal()`), started and closed there — **one gateway per daemon**, not per kernel — and the kernel's `AgentGateway()` accessor, which had **no caller at all**, is gone (its absence is pinned by name, like `ConfigMu`'s). A kernel opened without a daemon has no gateway, and the SDK subprocess path is simply not served.
- The **conversation collapse** is the contract's now (`kernel/contract/convoapi`, W3.65): the `kernel/convo` package is **gone**, and the OpenAI-compatible API (`kernel/openaiapi`), the Web UI Chat view (`kernel/webui`) and the app layer's summarizer (`kernel/app/chat`) all name the contract's row and rule. `kernel/meshctx` by `restapi`, `plugins/tools/peer`, `cmd/agt`. `kernel/planner` by `controlplane`, `cmd/agt`. The verifier's rows live in the **contract layer** now (`kernel/contract/proofapi` and `kernel/contract/assureapi`, W3.31) — the `proof` module keeps its names as aliases, and `kernel/modules/work/workboard` names the contract's rows. The `assure` **module** is gone (W3.64): the measurement found it held no store, no file, no bus, no model and no clock — only two closures, a budget and the loop — so the loop moved into `kernel/contract/assureapi/loop.go` beside the rows it produces, and the kernel's last edge into a module's implementation was closed. `kernel/modules/extensions/toolforge` by `cmd/agezt` and `controlplane` — the forgetool (a plugin) reads it through the contract's port (`contract/toolforgeapi`), so it no longer names the module, and the **kernel no longer names it either** (W3.45): the script-tool store is the composition root's file, the kernel holds `cfg.ToolForge` (the contract's host port), and the forge lifecycle refuses rather than panicking when no store was injected. `kernel/modules/runs/resume` by `cmd/agezt` (boot resumer). The **market module** is the same shape now (W3.46): the kernel holds `marketapi.Manager` — the contract's eight-verb marketplace port — instead of the module's `*market.Manager`, the five rows that port carries live in the contract (the module keeps their names as aliases), and the `market` **tool** is the composition root's: it is built over the port and handed over in `cfg.Tools`, bound to that kernel's own port — so a tenant never borrows the primary's marketplace. The **task board** is the same shape one slice later (W3.47): the kernel holds `workboardapi.HostStore` — the contract's **host** port, twenty verbs — instead of the module's `*workboard.Store`, the board's file is the composition root's (`cmd/agezt` opens it and hands over `cfg.Workboard`), and the plugin's `workboard` tool keeps the **read side only** (`Get`, `List`) — a plugin that could claim or complete a task would be driving another agent's work item. A kernel without a board refuses every board operation ("the task board is not available on this daemon") instead of calling into nothing, and the app layer refuses the same way. The **workflow library** is the same shape one slice later (W3.48): the kernel holds `workflowapi.Store` — the contract's **read side**, two verbs — and the `workflowapi.Engine` port, **eight** verbs, instead of the module's `*workflow.Store` and `workflow.Engine`; the library's file is the composition root's (`cmd/agezt` opens it and hands over `cfg.Workflows`), and the **engine** is the composition root's too — built over that store and over the kernel's own ports (`k.WorkflowPorts()`) and handed over with `SetWorkflowEngine`, because a module's implementation is not the host's to name. The rows that travel with the port (`Ports`, `Provenance`, `Trigger`, `ErrHalted`, and the approval rows `approvalapi.SubmitSpec`/`Outcome`) live in the contract layer, with the module keeping every name as an alias. A kernel without an engine refuses every workflow operation ("the workflow engine is not available on this daemon") instead of calling into nothing, and the app layer refuses the same way ("the workflow library is not available on this daemon"). The **typed schedule library** is the same shape one slice later (W3.49): the kernel holds `cadenceapi.HostStore` — the contract's **host** port, twenty verbs (the agent-facing tool's eleven plus the nine the host drives) — and the `cadenceapi.Engine` port, **four** verbs, instead of the module's `*cadence.Store` and `*cadence.Engine`; the library's file is the composition root's (`cmd/agezt` opens `cadence/schedules.json` and hands over `cfg.Schedules`), and the **resident** is the composition root's too — built over that store and handed over with `SetScheduleEngine`, so the kernel's port and the resident read the same rows. The host's port **embeds** the tool's eleven-verb `cadenceapi.Store`, so the two shapes cannot drift. A kernel without a library holds a nil port, and the app layer refuses on every surface ("the schedule library is not available on this daemon") instead of calling into nothing. The **standing-order library** is the same shape one slice later (W3.50): the kernel holds `standingapi.Store` — the contract's **store** port, **seven** verbs (`Add`, `SetEnabled`, `Update`, `Remove`, `Get`, `List`, `Count`), the module's whole public surface and no more — instead of the module's `*standing.Store`; the library's file is the composition root's (`cmd/agezt` opens `standing/standing.json` and hands over `cfg.Standing`), and the library's **residents** (the event runner and the cron ticker) are the composition root's too — built over that very store, so the kernel's port and the residents read the same rows. `ErrNotFound` moved to the contract with the rows (the kernel compares against it and may not name a module; the module keeps the name as an alias). A kernel without a library holds a nil port: the kernel, the app layer (on all five of its surfaces) and the guardians' host refuse ("the standing library is not available on this daemon") instead of calling into nothing, and the control plane's roster surfaces read the port defensively. The **catalog** is the same shape one slice later (W3.51): the kernel holds `catalogapi.Store` (the contract's store port, **five** verbs — what the layers above actually drive) and `catalogapi.Syncer` (**one** verb, whose URL and timeout are **parameters**, not fields), and the `Catalog` aggregate **with its nine rules** (the down-routing that picks a tool-capable sibling, the vision sidecar's choice, the council's seats, the pricing table's lookup) moved to the contract — a Go type alias cannot carry methods, so a rule that stayed in the module could not have been reached by the governor. The catalog's **directory** and its **syncer** are the composition root's: `cmd/agezt` opens `catalog/` and hands the ports over, and the scheduled system task reaches the syncer through the kernel (`k.CatalogSyncer()`). A daemon with no catalog answers **two** ways on purpose: the read surface answers the **empty** catalog (`k.Catalog()` is never nil — "no providers" is an honest answer), while the write surfaces refuse ("the catalog library is not available on this daemon"). The **curated exemplar library** is the same shape one slice later (W3.52): the kernel holds `tasteapi.Store` — the contract's store port, **five** verbs (`Create`, `Get`, `List`, `ForScope`, `Delete`), the module's whole public surface — instead of the module's concrete `*taste.Store`, and the module keeps the `Exemplar`, `CreateSpec` and `Filter` rows and the `ErrNotFound` sentinel as **aliases**. The port carries **no clock**: `Create` takes `nowMS int64`, because the contract layer may not name one. The library's **file** is the composition root's: `cmd/agezt`'s `openAppKernel` opens `taste/taste.json` and hands the port over, and because the library lives under the **base dir**, a **tenant** curates its own exemplars — the config copy in the tenant closure carries the primary's port and the composition root drops it. A daemon with no library answers **two** ways on purpose: the read surface answers the **empty** list, while the write surfaces refuse ("the exemplar library is not available on this daemon"). The **objective library** is the same shape one slice later (W3.53): the kernel holds `okrapi.Store` — the contract's store port, **nine** verbs, the module's whole public surface — instead of the module's concrete `*okr.Store`, and the module keeps the objective, key-result, progress, create and filter rows, the status constants and the three sentinels as **aliases**. The **rollup RULE** ("does this goal count as met?") was a method on the objective, and a Go type alias cannot carry methods: so the rule moved **with the row** into the contract, and the module's objective is an alias that keeps it. The port carries **no clock**: the six verbs that stamp a row take `nowMS int64`. The library's **file** is the composition root's: `cmd/agezt`'s `openAppKernel` opens `okr/okr.json` and hands the port over, and because the library lives under the **base dir**, a **tenant** curates its own objectives. A daemon with no library answers **three** ways on purpose: the list answers the **empty** list; the named read **refuses** (a named thing cannot be answered from an empty library — "unknown objective" would blame the id); and the write surfaces refuse ("the objective library is not available on this daemon"). The **roster** is the same shape one slice later (W3.56), and it is the **cheapest** of the series — its rows were already in the contract (`agentapi.Profile` moved there in W3.14), so what was missing was only the **port**, the **sentinels** and the **rule**: the kernel holds `agentapi.Store` — the contract's store port, **eight** verbs (`Add`, `SetEnabled`, `SetRetired`, `Update`, `Remove`, `Get`, `List`, `Count`) — instead of the module's concrete `*roster.Store`, and the module keeps the profile row, the repair result and the two sentinels (`ErrNotFound`, `ErrRetired`) as **aliases**, so `errors.Is` matches on both sides of the module boundary. The **port is split, not widened**: the gateway takes the two-verb `agentapi.Reader` and a repair pass takes the one-verb `agentapi.RepairSource`. The **rule travels with the row**: the autonomy runbook — a profile's trigger/route/recovery/sleep contract — moved with the profile it judges into the contract, because the control plane's wake evidence, the run executor's sub-agent prep and the daemon's cadence all build the same payload and may not name the module to reach the rule; the clock seam (`SetNowForTest`) deliberately stays **off** the port, because a port is what the layers above the module may call and a clock hook is not theirs. The roster's file is the composition root's (`cmd/agezt` opens `roster/roster.json` and hands over `cfg.Roster`), so a **tenant** keeps **its own** agents. A daemon with no roster answers **two** ways on purpose: the reads answer **"no agents"** (through the kernel's nil-safe helpers — the app layer, the control plane and the gateway all go through them, because a method value taken from a nil port panics before the first call), while the write surfaces refuse ("the roster is not available on this daemon").

Layering notes:
- `kernel/contract/toolregapi` (the tool registry) **used to** import `kernel/runtime` — an upward edge, because `KernelDeps` carried `*runtime.Kernel`. That edge is **gone** (W3.39h): the registry moved down to the contract layer, so it names **no** platform package and **no** module at all. The last two names it carried went with it — `channel.Attachment` became `channelapi.Attachment` and `runtime.PluginInfo` became `types.PluginInfo` (both were already aliases, so there is one row and one spelling of it) — and the pre-Open phase stopped taking the daemon's configuration: `Spec.PreOpen` answers the **contract's** port (`toolregapi.Config`, one verb), and the **composition root** (`cmd/agezt`) wraps the daemon's configuration in that port and hands it over (W3.38 for the port, W3.39h for the adapter's move). A tool still never names `*runtime.Config`, and now neither does the registry.
- The kernel never imports `plugins/*`. Plugins are injected through interfaces: `toolforge.Runner`, `CodeExecutor`, `Voice`, `ImageGen`, `Reranker`, `memory.Embedder`, and the closures `VisionModel`, `ModelAvailable`, `CouncilMembers`.
- `kernel/runtime` imports `kernel/modules/reasoning/api` — the reasoning module's vocabulary and ports — but not the module's implementation. The module's **rows** live one layer lower, in `kernel/contract/reasoningapi` (W3.13): the council, the conductor and the research tools are plugins, and a plugin may only reach the contract — so the tools name the contract's rows directly and the module re-exports them as aliases (one type, three names). A module may import another module's api package and nothing else (P5), so the reasoning module is injected into the kernel by the composition root (`cmd/agezt`) instead of being imported from it. `kernel/modules/reasoning` itself imports only the contract layer (`llm`, `toolapi`, `types`), `kernel/event` and `kernel/ulid` (W3.1).
- `kernel/runtime` imports `kernel/modules/agents/api` — the agents module's vocabulary and ports — but not the module's implementation, for the same reason: the reaper is injected into the kernel by the composition root (`cmd/agezt`) with `SetReaperScanner`, and the **roster service** (W3.76n) is injected the same way, as the **builder** the composition root hands over (`cfg.RosterService`) and the kernel calls while opening itself. `kernel/modules/agents/reaper` itself imports only its own module (`agents/api`, `agents/roster`), `kernel/event` and `internal/brand` (W3.9).

---

## 3. kernel/modules/runs/agent — the loop

**W3.76h moved the loop.** It used to be a top-level package, `kernel/agent`
(**20** production files, **2,629** non-blank lines). It is now
`kernel/modules/runs/agent` — the runs module's own subtree — and the move
changed **no** behaviour: the daemon's line count, its public verbs (**238**)
and the contract's rows are all unchanged. The package name **stayed**
`agent`, because the name is what every caller writes (`agent.Run`,
`agent.LoopConfig`, `llm.Provider`).

The address is **not** `modules/runs/internal/loop` (the target architecture's
name for it) because the loop is imported from **outside** the runs module:
the run engine (`kernel/modules/runs/runner`), the
scheduler, `cmd/agezt`, and the runs module's own `delegation`, `loopcfg` and
`steer` packages. `internal/` means *importable only from inside the tree*,
so that address becomes reachable in the **W3 exit** — when `kernel/runtime`
and `kernel/controlplane` are dissolved and the daemon is reduced to a host.

The classifier's hand-written `kernel/agent` rule is **gone** from
`tools/archcheck/layers.json`: the tree now says the same thing by itself.

### 3.1 Purpose
The canonical single-agent tool loop (DECISIONS B0d). It defines `Provider` (LLM adapters) and `Tool` (tool adapters), plus `Run`, which wires them together. Each iteration is interleaved (one model turn, then its tools), not plan-then-execute. It depends only on `kernel/bus` and `kernel/event`. Pricing comes in through `CostFn`, policy through `Policy`, artifacts through `ArtifactPutter`, steering through `Steerer`. These are all injected.

The **`Steerer` and `Directive` ports stay in the loop** (W3.76h): they are the
**consumer's** ports — the loop declares what it needs from a steering
controller and the steering module implements it. This is the same seam
W3.76f drew for the delegation engine (`delegation.Host`).

### 3.2 Key types (agent_loop.go, agent_steer.go, agent_context_policy.go)

| Type | Fields / methods (real names) |
|---|---|
| `Message` | `Role` (`system`/`user`/`assistant`/`tool`), `Content`, `ToolCalls []ToolCall`, `ToolCallID`, `Images []string` |
| `ToolCall` | `ID`, `Name`, `Input json.RawMessage` |
| `ToolDef` | `Name`, `Description`, `InputSchema`. Off the wire (`json:"-"`): `Effect ToolEffect`, `Capability ToolCapability` |
| `ToolCapability` | `Name` (fallback axis), `Field` (input field selecting the axis, e.g. `op`), `ByValue map[string]string`. `For(input)` resolves the axis per call; `IsZero()` |
| `ToolEffect` / `EffectClass` | `read_only` / `reversible` / `compensable` / `irreversible`; `PredictedEffects`, `AffectedResources`, `RollbackNotes`, `Confidence` |
| `CompletionRequest` | `Model, System, Messages, Tools, MaxTokens`. Governor-only hints: `TaskType, ModelChain, Agent, AgentDailyCeilingMc, CorrelationID`. Also `JSONMode`, `Params`, `ProviderOptions` |
| `CompletionResponse` | `Message`, `StopReason` (`end_turn`/`tool_use`/`max_tokens`), `Usage` (input/output/cached/cache-write tokens, `Model`), `ReasoningContent` |
| `Params` | pointer knobs: `Temperature, TopP, TopK, Stop, Seed, FrequencyPenalty, PresencePenalty, ReasoningEffort`; `IsZero()` |
| `Provider` | `Name() string`; `Complete(ctx, CompletionRequest) (*CompletionResponse, error)` |
| `StreamingProvider` | `CompleteStream(ctx, req, onChunk func(Chunk) error)`. It must return the same response as `Complete`. |
| `Chunk` | `TextDelta`, `ToolUseStart *ToolCall`, `ToolInputJSONDelta`, `ToolUseStop`, `ReasoningDelta`; `IsEmpty()` |
| `Tool` | `Definition() ToolDef`; `Invoke(ctx, json.RawMessage) (Result, error)`. Implementations must be goroutine-safe because the same instance serves concurrent runs and in-turn parallel calls. |
| `Result` | `Output`, `IsError`, `ObservationTrust` (`""`/`trusted`/`untrusted`), `ObservationSource` |
| `PolicyVerdict` | `Allow, Capability, Reason, WouldAsk, HardDenied, EffectClass, AffectedResources`, epistemic fields (`EpistemicAction/Reason/Signals/Confidence, FailureMatches, WeightedFailures, SchemaHash, InputShape, TemporalSensitive, NovelTool`), injection fields (`UntrustedObservation, ObservationSources, ObservationDirectiveLike, ObservationDirectiveMatches`) |
| `Policy` | `func(ctx, ToolCall) PolicyVerdict` |
| `Steerer` | `Wait(ctx) error`; `Drain() []Directive`. `Directive{Text, Note}` |
| `LoopConfig` | see 3.3 |
| `ToolSelector` / `ToolSelectionRequest` | `func(ctx, {Intent, Iter, Messages, Tools}) ([]ToolDef, error)` |
| `ToolMemo` | per-run TTL+LRU cache of successful read-only results. Keys are SHA-256 of name+input. Defaults `DefaultToolMemoTTL=5m`, `DefaultToolMemoMaxEntries=256` |
| `ArtifactPutter` | `Put([]byte) (ref, error)`. `kernel/modules/artifacts/artifact.Store` satisfies it |
| `Middleware` / `Wrap` | provider middleware (M997): `TransformRequest`, `WrapComplete`, `WrapStream`, `SynthesizeStream`. Helpers: `ExtractReasoningMiddleware`, `SimulateStreamingMiddleware`, `DefaultParamsMiddleware` |
| `GenerateObject` | JSON-schema-constrained one-shot with `DefaultObjectRepairs=2` repair rounds. Returns `*ObjectError` wrapping `ErrNoObjectGenerated` |

W2.3h moved these contracts verbatim to `kernel/contract/policyapi`; agent aliases retain exact callback/verdict type identity. The loop forwards policy journal rendering to `kernel/platform/toolaudit.PolicyDecisionPayload`, preserving its 23 fields and nil/zero JSON representation. W2.3i measured and repaired the direct invoker's eight-field map: `toolexec.Run` now uses the same 23-field renderer through both legacy and options entry points. Resource/epistemic/observation data and explicit nil/zero values are retained without changing the verdict or admission sequence. Same-verdict loop/direct/options and actual direct/workflow/canvas/code allow/deny journal tests reproduced the old loss; eight mutations guard wiring, metadata, identity and mandatory preflight error propagation. Source/actual-loop tests and four mutations guard the extraction.

W2.3j extracted the unchanged schema validator (`platform/schema`) and policy context helpers (`platform/policyctx`) so the direct invoker can stop depending on the loop implementation. `contract/policyapi` owns the observation-taint type; agent forwards its existing public helpers. Exact error/validation and cross-accessor/parent-context tests plus seven mutations protect the move. W2.3k repointed direct Run/RunWithOptions to the platform validators/context helpers; its production dependency closure no longer reaches agent. Old/new source invoker tests preserve unknown/schema refusal before policy/backend/audit/hooks and resolved metadata, provenance, identity and allow/deny semantics. Five mutations and 20-repeat entry-point tests guard the repointing. The loop's compatible helper calls and its memo/guard/batch admission sequence remain.

W2.3l adds the pure `toolapi.Invoker`/`Invocation` port. `runtime.Open` binds a service once through `Config.NewToolInvoker`, defaulting to the unchanged `toolexec.NewInvoker` compatibility pipeline. Each call forwards its lookup override and effective artifact store/threshold; per-kernel constructors bind own policy/audit/noise ports. Nil service results fail startup before gateway launch and release opened stores. Four actual-path offload, two-kernel policy/journal and nil/reopen tests plus seven mutations guard injection. Pipeline ownership and agent batch admission still remain legacy; L4 app/daemon binding follows.

W2.3m binds `app/tools.NewInvoker` at daemon composition through shared `openAppKernel` for primary and tenant kernels. The service forwards context and Invocation to the canonical legacy pipeline; each Open creates fresh host dependencies. Actual app-bound offload and full policy/provenance paths, two-kernel isolation and live approval identity remain covered, with six mutations. Standalone runtime.Open keeps its legacy default. The L4 entry now exists, while implementation ownership and agent admission convergence remain open.

W2.3n moved the generic governed direct engine into `platform/toolpipeline`, which imports only contracts/event/platform helpers and stdlib. Business policy/audit/hook hosts remain injected. The app constructor now builds that engine; legacy toolexec keeps type aliases and public forwarding adapters, including one shared terminal output decorator. Standalone fallback keeps old APIs reachable in production. Execution/recovery/output/constructor bodies compare unchanged; primitive/source contracts and eight mutations cover the move. App/runtime dependency declarations still use compatibility aliases until the separate repointing.

W2.3o repoints app/runtime dependency declarations to the platform ports. App dependency closure excludes toolexec/runtime/agent; runtime keeps only the explicit standalone legacy constructor fallback. Its public forwarding APIs and app entry execute the same engine. Behavior is preserved; agent batch admission/memo remains outside this direct engine pending a phased boundary.

W2.3p introduces the shared `toolpipeline.Decide` policy/audit phase. It binds resolved ToolDef, calls the supplied policy and records the decision through the caller's audit envelope; it has no executor or memo access. Direct Run keeps its returned metadata context for execution/hooks. Primitive contracts and six mutations preserve the phase. New actual agent contracts passed on old source: batch policy/invoked admission completes before tool effects, and a later denial wins over memo (count=20). Agent policy routing is still unchanged until the separate repointing.

W2.3q removes the unused `agent.WithPolicyToolDef` setter shim (use `platform/policyctx.WithPolicyToolDef`) and routes agent policy admission through `toolpipeline.Decide`. The loop supplies its scoped observation taint and explicit no-policy allow callback, retains its journal/error envelope, checks memo only after the audited decision and leaves execution context unchanged. Batch effects still wait for all admission. Actual batch/memo/audit-failure and causal-window/provenance contracts pass count=20; seven mutations protect the repointing. Availability/schema/loop guard, memo scheduling, execute/settle/timeout remain caller-owned pending remaining phase convergence.

### 3.3 LoopConfig fields (agent_loop.go)
Required: `Provider`, `Bus`, `Actor` (`validateLoopConfig` fails before `task.received`). Everything else is optional.

- Bounds: `MaxIter` (default `DefaultMaxIter=50`), `MaxAutoContinue` (default `DefaultMaxAutoContinue=5`; negative disables), `AutoContinueWait` (default 2s), `ToolTimeout` (per call), `MaxParallelTools` (default 4; 1 or less means sequential), `MaxIdenticalToolCalls` (default 5; negative disables), `MaxRunCostMicrocents` + `CostFn`, `MaxTokens`.
- Routing and identity hints: `Model`, `TaskType`, `ModelChain`, `Agent`, `AgentDailyCeilingMc`, `JSONMode`, `Params`.
- Provenance (stamped on `task.received`): `WakeSource, WakeReason, ScheduleID, StandingID, StandingName, TriggerSubject, ParentCorrelation`, `Images`.
- Governance: `Policy`, `DirectiveTaintWindow` (default 1), `ToolSelector`, `ObservationDeltas`, `ToolMemo`, `ToolResultHook`.
- Context: `ContextBudget` (chars), `ContextProtectLast` (default 4), `ContextProtectFirst` (default 0), `SummarizeElided`, `ContextRescueMarkers`, `Artifacts`, `ArtifactThreshold` (default 8 KiB).
- Live control and durability: `Steer`, `Checkpoint func(iter, messages)`, `PriorMessages`, `StartIter`.

### 3.4 Run algorithm (agent_run.go, `Run(ctx, cfg, userIntent) (answer, runErr)`)

```
validateLoopConfig ─fail→ return (no events)
normalizeLoopConfig
publish task.received (taskReceivedPayload)
defer: if runErr != nil → publish task.failed {error, reason=failureReason()}
defer: recover() → runErr = ErrPanic wrap                     (panic firewall, M168; registered last so it runs first)
messages = initialMessages()      (fresh user turn, or a COPY of PriorMessages on resume)
tools    = buildToolDefs()        (LintToolSchema on every tool; a malformed schema fails the run)
st = newRunState(); summarizeElided = newElisionSummarizer()
for iter := StartIter; ; iter++:
   if iter >= segmentEnd:                                     (auto-continue, M833)
       if continues used up → break → ErrMaxIter
       publish task.continued {attempt, of, iters_so_far}; wait AutoContinueWait (ctx-aware)
       append user turn autoContinuePrompt; segmentEnd += MaxIter
   ctx.Err() → return
   cfg.Checkpoint(iter, messages)                             (resume snapshot, M1002)
   cfg.Steer.Wait(ctx); for d in Steer.Drain(): append user turn (prefix
       "[operator steering] " or "[operator note — FYI; ...] "), publish run.steered {iter, directive, mode}
   if ContextBudget>0: compactMessagesDetailed → publish context.compacted if anything was elided
   offered = st.offeredTools(tools)  (drops tools denied >= maxToolDenials=2 times, or hard-denied once)
   if ToolSelector: offered = normalizeSelectedTools(offered, selector(...))
   publish llm.request {iter, messages, model, tools, context_chars, context_by_role[, tool_discovery, tools_before_discovery]}
   resp = callProvider(completionRequestFor(...))   (streaming → ephemeral llm.token / llm.reasoning)
   publish llm.response {iter, stop_reason, usage, text_chars, reasoning_chars, tool_calls}
   cost cap: spent += CostFn(billedModel, in, out); if spent >= cap → ErrRunBudgetExceeded
   append resp.Message
   if StopReason != tool_use || no ToolCalls:
       publish task.completed {iters, chars, stopped, answer(truncated to 8192 runes)}; return answer
   jobs = st.gateToolCalls()      (phase 1, sequential, in call order)
   executeToolJobs()              (phase 2, parallel up to MaxParallelTools; per-goroutine recover)
   messages = st.finalizeToolJobs()  (phase 3, original order: classify, tool.result, append tool turns)
return ErrMaxIter
```

`failureReason` tags: `panic`, `max_iters`, `cost_budget`, `canceled`, `timeout`, `error`.

### 3.5 Tool turn: gate / execute / finalize (run_tools.go, run_tools_gate.go)

W2.3v adds the pure toolphaseapi.Phases port and moves the unchanged resolution/decision/execution types behind platform aliases. The separate contract avoids the existing llm→toolapi dependency cycle; publisher strings bridge registered kinds without importing event. The per-kernel platform/app service implements all phases, and its direct Invoke routes through that port. Explicit RunWithOptions phase selection works through legacy forwarding; nil retains the existing path. Eleven mutation guards and app/trace contracts cover phase routing, early stops, typed errors and lookup ownership. W2.3w binds this port per kernel into the shared root/delegation loop builder. All five loop phases consume the injected service; a nil standalone LoopConfig.ToolPhases gets one canonical service per run. Legacy runtime exposes phases, while old one-shot-only factories retain historical loop behavior through one canonical host-bound compatibility service per kernel. Actual app-bound kernel root/tenant/delegated traces and compatibility tests pass count=20; ten mutations cover the binding. Caller batch/memo/taint/output/error/hook behavior stays unchanged. W2.3 exit is verified by explicit app-bound side-path/dynamic fixtures (count=20), root/delegated traces, identity tests and source-boundary review; see [exit evidence](22-w23-exit-evidence.md).

W2.3r shares lookup and schema admission through `toolpipeline.Resolve`. It performs one caller-owned lookup and one definition read, retaining the complete metadata even on schema rejection. No policy/audit/tool effects occur in this phase. Both callers retain their existing unavailable/schema error formatting and lookup scope. Old-source gate and actual mixed-batch contracts pass count=20; eight mutations cover name, ordering, metadata, schema and quota boundaries.

**Gate** (`(*runState).gateToolCalls`), for each call in order:
1. Tool not in `cfg.Tools`: the synthetic error result is `tool "x" is not available`.
2. Shared `toolpipeline.Resolve` validates the resolved definition/input using `platform/schema`: on failure the result is `tool call rejected by schema: …`. Steps 1–2 precede guard quota, policy and memo.
3. Loop guard (M116): key `name\x00input`. Above `MaxIdenticalToolCalls`, the model gets a "loop guard: …" error result.
4. Policy: `toolpipeline.Decide` binds trusted metadata and audits the callback; the loop supplies `WithUntrustedObservationTaint(ctx, scopedTaint)`. `scopedTaint.DirectiveLike` is true only while `iter - directiveObsIter <= directiveWindow`. If no Policy is configured, the verdict is `Allow` with reason `"no policy configured"`. **`policy.decision` is always published**, with the 23-field `policyDecisionPayload`.
5. Deny: increment `toolDenials` (hard-deny sets it to the max at once). The result is `tool call denied by policy: <reason>`. No `tool.invoked`.
6. Memo: if `ToolMemo != nil` and the call is read-only (verdict or def effect class), a cache hit or an in-turn duplicate becomes `memoHit`. **Policy runs before the memo lookup**, so memoization never grants permission.
7. Shared `toolpipeline.Announce` publishes `tool.invoked {tool, call_id, input}` through the loop envelope; `job.tool = tool` only after successful audit. Any invocation-audit failure aborts the whole admission phase before effects.

W2.3s shares invocation announcement with direct calls. The phase owns event kind and the unchanged three-field payload, accepts no executor/context, and returns the mandatory publisher error unchanged. Denial, memo hits and coalesced duplicates skip announcement. Caller subject/actor/correlation and error formatting remain separate; announcing loop calls does not execute them. Old-source gate/direct and actual batch/memo contracts pass count=20; nine mutations protect event identity, input, audit cause and admission/effect ordering. Execution/timeout/settlement remain caller-owned.

The HITL approval wait happens inside step 4 (`policyHook` blocks in `approvals.Submit`). Approvals for a multi-call turn are therefore requested **sequentially**, before any call of that turn executes.

**Execute** (`executeToolJobs` → `invokeToolJob` → `toolpipeline.Execute`): the loop assembles WithCorrelation(ctx, corr), then the shared phase owns optional positive ToolTimeout, safe toolinvoke.Invoke, panic mapping, deadline capture and context cleanup. Panic mapping runs before cleanup so context-sensitive formatter text and ErrPanic identity remain unchanged. Direct calls pass zero timeout/no mapper and retain their caller budget/error text. Raw backend result/error and panic/timeout facts return to callers for settlement. Old-source loop/direct and actual panic/cancel/timeout contracts pass count=20; twelve mutations guard the phase and wiring. One job, or MaxParallelTools <= 1, runs inline; otherwise the existing semaphore-bounded fan-out and worker recover remain.

**Finalize** (`finalizeToolJobs` → `toolpipeline.Settle`), in original order:

W2.3u shares terminal kind/core fields and mandatory publication. Caller observation/artifact/delta/memo/skipped fields are copied without normalizing nil/empty values; call/result identity wins over extra fields. The loop sends an audit preview copy and keeps full model/hook output. Direct deny/error/panic/success use the same phase through their existing output decorator and envelope. Classification, error joins, remaining batch writes, cancellation checks and hook/model ownership stay outside the phase. Old-source and actual terminal/delta/memo contracts pass count=20; twelve mutations protect the boundaries. Per-kernel app/loop invocation routing remains open.
- A panicked job returns `ErrPanic` and terminates the run.
- A run-ctx error returns `ctx.Err()` (run-level terminal).
- A tool timeout gives the error result `tool "x" exceeded its <d> timeout` and the run continues.
- Other invoke errors become `Result{Output: err.Error(), IsError: true}`.
- Memo store on success. Observation deltas (CH-04): `DiffObservation(prev, curr)` for a repeated (tool, input).
- **Observation boundary**: `ObservationBoundaryForTool`. Untrusted by default for `browser.read`, `http`, `fetch`, `web_search`, `mcp_*`, `forge_*`, or whenever the tool set `Result.ObservationTrust`. For untrusted output: merge taint (sources, matches), record `directiveObsIter` if directive-like (`directiveInjectionNeedles`), and wrap the content in the `UNTRUSTED OBSERVATION … END UNTRUSTED OBSERVATION` envelope the model sees.
- Artifact offload: above `ArtifactThreshold`, the event carries a 512-byte preview plus `raw_ref` and `output_bytes`. **The model still receives the full output.**
- Publish `tool.result`, call `ToolResultHook`, append a `RoleTool` message.

### 3.6 Context compaction (agent_context.go)
- `compactMessagesDetailed` elides the oldest `RoleTool` message contents in `[ContextProtectFirst, len-ContextProtectLast)` until total chars fit two thirds of the budget (`compactRoom`), so that the next steps repeat the request and the provider reads it from its cache. Skipped: already-elided stubs (prefix `[tool output elided to fit context budget`), and outputs containing a rescue marker (`DefaultContextRescueMarker = "_agezt_context_rescue"`). The stub embeds either an abstractive summary (≤160 chars, from `SummarizeElided`, cached per distinct output) or an 80-char head snippet. A stub is only used if it is shorter than the original.
- The budget is on by default (half the catalog context window); `AGEZT_CONTEXT_BUDGET=0` turns it off.
- Only tool outputs are ever elided. User, assistant and system turns are never touched.
- `AutoContextBudgetChars(ctxTokens) = tokens * 4 * 0.5`.
- `contextSize` is a char count by role, including the system prompt and tool-call argument JSON, excluding images.

### 3.7 Agent-loop invariants (verified in code)
0. A reply that ended at the length limit is not an answer: the loop asks the model to go on (`maxCuts` times in a row) and joins the parts. Its tool calls do not run. Off when the caller set `MaxTokens`.
1. `task.received` is published before anything else. Validation failures publish nothing.
2. Exactly one terminal event per started run: `task.completed` on the success return, otherwise `task.failed` from the defer. A panic is converted to `ErrPanic` first.
3. `policy.decision` precedes `tool.invoked` for every executed call. A denied, schema-rejected, unknown or loop-guarded call never reaches `Tool.Invoke`.
4. Every requested call yields exactly one `tool.result` and one `RoleTool` message with the matching `ToolCallID`, in the model's call order, regardless of parallelism. Denied calls also get a `tool.result` (with `error:true`). Memo hits get `memo_hit:true` and no `tool.invoked`.
5. Checkpoint, steering, compaction and auto-continue run only at the top of an iteration. At that point `messages` ends on a settled assistant→tool set, so no tool_call is ever dangling.
6. Taint is set by the tool-result boundary, never by the model. Provenance is sticky for the whole run. Only the gating flag decays after `DirectiveTaintWindow` iterations.
7. The cost cap is post-call: a run can overshoot by at most one call.
8. A paused run is still killable, because `Steer.Wait` returns `ctx.Err()`.
9. `CompletionRequest` construction lives in one place (`completionRequestFor`), so a new routing field cannot be forgotten on the wire.

### 3.8 File table — kernel/modules/runs/agent

| File | What it does |
|---|---|
| `doc.go` | Package doc: canonical loop, Provider/Tool interfaces, panic containment. |
| ~~`agent.go`~~ | **Gone (W3.76i).** The file held type aliases only (W1.1): the provider contract (Role, Message, ToolCall, CompletionRequest/Response, StopReason, Usage, Params, Provider, StreamingProvider, Chunk) lives in `kernel/contract/llm`; the tool contract (Tool, ToolDef, ToolCapability + `For`, EffectClass, ToolEffect, Result, ObservationTrust) in `kernel/contract/toolapi`. The loop no longer re-exports either — a caller names `llm.Provider` or `toolapi.Tool` directly, and the loop's own API (`agent.Run`, `agent.LoopConfig`, the selectors, the memo) is what it still exports. |
| `agent_loop.go` | `LoopConfig` (every knob documented) and the start of the `Steerer` doc. |
| `agent_steer.go` | `Steerer`, `Directive`, compaction constants (`DefaultContextProtectLast/First`, `ContextCharsPerToken=4`, `DefaultCompressFraction=0.5`). |
| `agent_run.go` | `Run`, the main loop driver, plus `failureReason`. |
| `run_setup.go` | Prologue helpers: `normalizeLoopConfig`, `validateLoopConfig`, `taskReceivedPayload`, `initialMessages`, `buildToolDefs`, `newElisionSummarizer`, `resolveDirectiveWindow`. |
| `run_provider.go` | `callProvider` (streaming vs non-streaming; ephemeral `llm.token` / `llm.reasoning`; nil-response guard) and `completionRequestFor`. |
| `run_tools.go` | `toolJob`, `runState` (callCounts, observations, toolDenials, taint window), `newRunState`, `directiveActive`, `offeredTools`, `maxToolDenials=2`. |
| `run_tools_gate.go` | `gateToolCalls`, `policyDecisionPayload`, `executeToolJobs`, `invokeToolJob` (shared platform primitive, cleanup on panic), `finalizeToolJobs` (settles terminal batches before failure, joins audit/terminal causes). Skipped sequential calls are marked `not_executed`; terminal batches suppress result hooks. |
| `agent_context.go` | Budget and compaction (`AutoContextBudgetChars`, `compactMessagesDetailed`, `rescuedToolOutput`, `contextSize`, `truncateForJournal`), loop defaults, sentinels (`ErrMaxIter`, `ErrPanic`, `ErrRunBudgetExceeded`, `ErrUnknownTool`), steering prefixes, `autoContinuePrompt`. |
| `agent_context_offload.go` | Compatibility `ArtifactPutter`/default aliases and `offloadToolOutput` forwarding to `platform/tooloutput.Offload` (W2.3f move only). Threshold, preview and best-effort fallback are unchanged. |
| `agent_context_policy.go` | Exact `PolicyVerdict`/`Policy` compatibility aliases to `contract/policyapi` (W2.3h move only). |
| `observation.go` | Trust boundary (the `ObservationTrust` type itself is in `contract/toolapi`): `ObservationBoundary`, `ObservationBoundaryForTool`, `RenderObservationForModel`, `MergeUntrustedObservationTaint`, directive-needle matching, `DiffObservation`, `DefaultDirectiveTaintWindow=1`. |
| `toolctx.go` | Policy ToolDef/taint compatibility helpers forward to `platform/policyctx`; `UntrustedObservationTaint` aliases `contract/policyapi`. Invocation identity/workdir helpers live in `contract/toolapi`. |
| `toolselect.go` | `LexicalToolSelector`, `DeferredLexicalToolSelector` (pinned `tool_search`, no fallback-all), `normalizeSelectedTools`, scoring. `max <= 0` returns a nil selector. |
| `schema.go` | Compatibility `ValidateToolInput`, `ValidateJSON`, `LintToolSchema` forwarding to unchanged `platform/schema` validation (W2.3j). |
| `memo.go` | `ToolMemo` (`NewToolMemo`, `Get`, `Set`, LRU order), `memoKey` (SHA-256). |
| `middleware.go` | `Middleware`, `Wrap`, synthesized streams, `ExtractReasoningMiddleware`, `SimulateStreamingMiddleware`, `DefaultParamsMiddleware`. |
| `generate.go` | `GenerateObject` (JSONMode plus schema instruction, `extractJSON`/`balancedSpan`, validate, repair loop), `ObjectError`. |

Tests (34 files): `agent_test.go` (loop end to end with mock provider), `panic_test.go` (firewall), `parallel_test.go` (M880 ordering), `runcost_test.go`, `steer_test.go`, `resume_seed_test.go`, `compact_internal_test.go`/`context_*_test.go` (compaction), `directive_test.go`/`observation_test.go` (injection window), `offload*_test.go`, `memo_test.go`, `middleware_test.go`, `generate_test.go`, `toolselect_test.go`, `vision_test.go`, `run_tools_internal_test.go`, plus the three W3.76h files: `home_internal_test.go` (the four ratchet tests that hold the move in place), `rules_test.go` and `rules_internal_test.go` (the twenty calibration tests that close the loop's rules from the side they were not closed on).

---

## 4. kernel/runtime — the Kernel

### 4.1 Kernel struct and concurrency (runtime_kernel.go)
`Kernel` holds `cfg Config`, the stores (journal, state, bus, edict, warden, approvals, scheduler, memory/world/forge stores, the runs module's **ticket service** (W3.76ah), toolForge, seat, artifacts + artIndex, lake, reflect, configCenter) and the HOST PORTS the daemon injects (`marketapi.Manager` — W3.46, `workboardapi.HostStore` — W3.47, `workflowapi.Store` + the `workflowapi.Engine` port — W3.48, `cadenceapi.HostStore` + the `cadenceapi.Engine` port — W3.49, `standingapi.Store` — W3.50, `catalogapi.Store` + `catalogapi.Syncer` — W3.51, `tasteapi.Store` — W3.52, `okrapi.Store` — W3.53, `worldmodelapi.Graph` + `worldmodelapi.Store` — W3.54, `skillapi.Curator` + `skillapi.Store` — W3.55, `agentapi.Store` — W3.56, `memoryapi.Manager` + `memoryapi.Store` — W3.57, `mcpapi.Registry` — W3.58, plus the `mcpapi.Dialer` + `mcpapi.HTTPDialer` seams the daemon injects so the kernel never names the module's clients), `tools` (the effective in-process map), `conductorExec`, `reasoning` (the reasoning module's service, injected by the composition root), `mcp` (the **extensions module's** registry service — W3.71: the module keeps the MCP lifecycle, the live attachments and the bridge, and the daemon keeps the names; the composition root builds it over the store, the two dialers and the kernel's own publisher), the catalog snapshot, and two sub-managers (`accessors` and, since W3.76j, the run engine in the runs module) plus the **runs module's live-run registry** (`registry.Registry`, W3.76d): the store holds the live correlations and their cancels, the halt latch, the drain waitgroup and the suspend latch. The daemon holds the **store itself**; the module's lifecycle manager (`kernel/modules/runs/lifecycle`) owns the halt/resume/cancel surface over it and reaches the daemon only for the two side effects it cannot perform itself (`Suspend`, `PublishBus`). **W3.76ae** added the runs module's **live-run state** (`kernel/modules/runs/state`): the steering registry (the live control of every run in flight) and the per-run registration and cleanup — the daemon held both, and the run engine — which lives inside that module — asked the host for them through its port. The daemon holds the state to wire the module's steering service, the delegation engine's child runs and the shutdown broadcast to it.

Mutexes, with a mandatory acquisition order (documented on the struct and in the runner's doc.go):
```
registry lock < configMu < the live-run state's own lock
```
| Mutex | Guards |
|---|---|
| `configMu` | live `system`, `model`, `cfg`, `catalog`, `schedEngine`, `mcp` |
| the registry's own lock (`registry.Registry.Lock`) | the live runs (`entries map[corr]CancelFunc`), the `halted` latch — it is the **store's** lock and it is the outermost one (W3.76d) |
| the live-run state's own lock (`kernel/modules/runs/state`) | the live steering controls (`steers map[corr]*steer.Control`) — **W3.76ae** moved the map out of the daemon, and the daemon's `steersMu` with it |

The delegation engine's own lock (the fan-out tally, the tree-total tally and the async spawn handles) lives in the **module** since W3.76f and is a **leaf**: the engine never calls back into the daemon while holding it. The daemon's `fanoutMu`, `treeMu` and `spawnsMu` are gone with the state they guarded.

The MCP attachments' own lock (`mcpMu`) moved with the attachments into the extensions module (W3.71): the daemon no longer holds a live connection.

Also: `toolCaps` (read-only after Open); `startTime`. The `suspending atomic.Bool` (latched by `Suspend`, never cleared) and the `runWG sync.WaitGroup` (root runs plus async spawns, drained by `Close`/`DrainAndHalt`) are **no longer daemon fields**: both moved into the runs module's registry with their owners in W3.76d, and the daemon reaches them through the store.

Goroutines started by the runtime: one per async sub-agent (the delegation engine's `Spawn`), the drain waiters in `Close`/`DrainAndHalt`, and the tool fan-out workers inside `agent.Run`. Everything else runs on the caller's goroutine. The **agentgw listener is not one of them** (W3.67): the gateway is the **daemon's** transport, so the daemon starts it.

**The daemon's public surface — 121 verbs (W3.76ad).** The Kernel's exported
methods are the host's **doors**: the verbs the layers above call and the
verbs the daemon's own production paths open. A public verb that nobody
calls is a second, unreachable copy of a surface, and the target architecture
dissolves this kernel — so W3.76k measured the surface and retired the
**eighteen** verbs that no caller reached: the artifact-store getter, the bus
publisher the deleted `Accessor` sub-package owned, the scheduler getter, the
daemon's two forwarding copies of the runs module's vocabulary (the run
timeout, the auto-approve merge — both of which were also entries of the run
engine's `KernelAPI` port that the engine never opened), the daemon's six
unread memory operations, its second spelling of the two distill operations
(`DistillBrain` / `MemoryDistillBrain` — one operation, one name), the OKR
rollup-by-id verb, the two wiring setters the composition root replaced with
`Config.ForgeBuilder` / `Config.MCPBuilder`, and the daemon's own two MCP
readers (the row surface above them answers the same rows). The daemon's
memory surface is now **the port, the count and the two distill doors** — the
family itself is the knowledge module's. W3.76l retired **fifteen** more: the
run context's vocabulary (the wake's fields, the images, the json mode, the
cost ceiling, the model chain, the agent's daily ceiling, the actor) is the
**runs module's**, and the run engine — which lives inside that module — was
asking the host for it through the port; W3.76m retired the **last two**
(`AgentSlugFromCtx`, `AgentRetryPolicyFromCtx`), so the run engine's context
doors are all gone and the host's port carries no run-context vocabulary at
all. W3.76o retired **four** more from the run engine's port: the roster's two
**writes** (`UpdateProfile`, `SetProfileRetired`) are the **agents module's**
operations, and the run engine — which retires an agent whose run completed
and advances the agent's cycle counter — now asks the **module** for them
instead of asking the host to ask the module; the two roster entries nobody in
the runs module ever opened (`Roster`, `RosterList`) went with them, so the
run engine's port carries **60** entries, and W3.76p retired **thirteen** of
them: nobody in the runs module ever opened `Approvals`, `ArtifactIndex`,
`CatalogStore`, `ConfigCenter`, `DataLake`, `Edict`, `Reflect`, `RunAssured`,
`Schedules`, `Standing`, `StandingList`, `Voice` or `Warden`, so the port stopped
promising them — **60 → 47** entries. The daemon keeps all thirteen verbs (the
application layer, the composition root and the plugins call them): a **port
entry** is a promise to *this* module, a **public verb** is the host's face to
everyone else. The roster's **read** stayed
(`RosterGet`): a read over the contract's port is the host's own state. W3.76q moved
the **resume handshake** out of the host too: the owned marker and the seeded
conversation are the **resume module's** vocabulary (they describe its ticket),
so they live in `kernel/modules/runs/resume` and the run engine — which lives
next to that module — reads them from there. The daemon's two readers went with
them: **203 → 201** public verbs, **6,162 → 6,121** production lines, and the
run engine's port **47 → 45**. W3.76r retired **seven** more: the **objective
lifecycle** is the **work module's** — the goals, the key results and the
rollup rule — and the daemon held six forwarders over the module's own
operations (`CreateObjective`, `AddObjectiveKeyResult`, `LinkObjectiveTask`,
`UnlinkObjectiveTask`, `ArchiveObjective`, `Rollup`) plus the two wiring doors
(`SetObjectiveLibrary`, `ObjectiveLibraryDependencies`). The **application**
now binds the **module** (`kernel/app/okr` holds the work module's
`ObjectiveService` and does not import the daemon at all), the daemon keeps
the library's **file** (`OKR`, the contract's store port — W3.53) and the
module's **face** (`Objectives`), and the composition root hands the kernel the
**builder** (`cfg.ObjectiveLibrary`) that names the module: **201 → 194** public
verbs, **6,121 → 6,107** production lines. W3.76s retired **fifteen** more —
the **task board**'s sixteen forwarders over the work module's own operations
(`CreateWorkboardTask` … `SweepStaleWorkboardClaims` and `ProveTask`) were a
second spelling of every board verb, and the daemon held a second copy of the
whole board surface for the application layer and the plugin to call through.
The **contract** already named that surface (`workboardapi.Runner` — "claim a
workboard task"), so the **module** implements the contract's port over its own
service (`kernel/modules/work/workboard/runner.go`) and the daemon keeps three
things: the board's **FILE** (`Workboard`), the board's **WIRING**
(`WorkboardDependencies`) and the module's **FACE** (`BoardRunner`). The
application binds the runner — `kernel/app/workboard` no longer imports
`kernel/runtime` at all — and the plugin binds the module's runner too
(`workboardPort(k)` answers `k.BoardRunner()`): **194 → 179** public verbs,
**6,107 → 5,979** production lines, and the app packages that name the daemon
**41 → 40**. W3.76t retired **six** more — the **script forge**'s seven
forwarders over the extensions module's own operations (`DraftScriptTool`,
`UpdateScriptTool`, `TestScriptTool`, `PromoteScriptTool`,
`RequestToolPromotion`, `QuarantineScriptTool`, `RemoveScriptTool`) were a
second spelling of every forge verb. The **contract** already named that
surface (`toolforgeapi.Runner` — "draft a script tool", "test a script
tool"), so the **module** answers in the contract's names and the daemon
spells none of them: the module's own port (`extapi.ForgeRunner`) **embeds**
the contract's `Runner` and adds the three verbs the contract does not name
(promote, quarantine, remove) plus the bridge. The daemon keeps two things:
the forge's **FILE** (`ToolForge`) and the module's **FACE** (`ForgeRunner`).
The application binds the module's face — `PortsFromKernel` fills
`ForgeWriter` with `k.ForgeRunner()`, and a daemon with no forge holds no
writer at all — and the plugin binds the module's runner too
(`forgeRunnerPort(k)` answers `k.ForgeRunner()`): **179 → 173** public verbs,
**5,979 → 5,899** production lines. W3.76u retired **seven** more — the
**workflow engine**'s eight forwarders over the workflows module's own
operations (`SaveWorkflow`, `RestoreWorkflow`, `SetWorkflowEnabled`,
`RemoveWorkflow`, `RunWorkflow`, `TestWorkflowNode`, `DraftWorkflow`,
`RefineWorkflow`) were a second spelling of every engine verb, and the
**contract** had named the family TWICE: `workflowapi.Engine` (eight verbs:
`Save`, `Restore`, `SetEnabled`, `Remove`, `Run`, `TestNode`, `Draft`,
`Refine`) and `workflowapi.Runner` (three verbs, with the long names). One
vocabulary now: the **widest** port's spelling is the family's and the narrow
port is a **subset** of it (`Runner` embeds into `Engine`). The run's
**provenance** — why it exists — is filled from the host's wake context, which
a module may not read, so it became a **port** (`Ports.Provenance`, the
eleventh host capability) instead of a parameter. The daemon keeps three
things: the library's **FILE** (`Workflows`), the engine's **WIRING**
(`WorkflowPorts`) and the module's **FACE** (`WorkflowEngine`); the
application binds the module's engine (`PortsFromKernel` fills `Writer` and
`Designer` with `k.WorkflowEngine()`, and a daemon with no engine holds no
writer — the application then refuses with the contract's row
`workflowapi.ErrNoEngine`), and the plugin binds the module's engine too
(`workflowPort(k)` answers `k.WorkflowEngine()`): **173 → 166** public verbs,
**5,899 → 5,813** production lines. W3.76v retired **two** more — the
**reasoning capability** is the **reasoning module's** (the Council of Elders,
the Conductor and the deep-research harness), and the daemon held three
forwarders over the module's own operations (`Council`, `Conduct`, `Research`):
a second spelling of every verb the **contract** already named in four widths
(`reasoningapi.CouncilRunner`, `ConductorRunner`, `ResearchRunner` and their
union `Runner`). The module's service has answered that port all along —
`var _ reasoningapi.Runner = (*Service)(nil)` — so the daemon's copy was never
the port's to implement. The daemon keeps three things: the module's
**WIRING** (`ReasoningDependencies` — the host's own governed paths), the
**SETTER** the composition root injects with (`SetReasoning`) and the module's
**FACE** (`ReasoningService`). The **application** binds the module's face
(`EnginesFromKernel` asks `k.ReasoningService()` and drives `Council` and
`Conduct` on it; the research application asks the same face for `Research`),
and a daemon with no module holds **no** face — the applications then refuse
with the contract's row (`reasoningapi.ErrNoService`) instead of calling into
nothing; the plugin binds the module's face too (`reasoningPort(k)` answers
`k.ReasoningService()`, and a daemon with no module hands over a nil port, so
the three tools answer "unavailable" themselves). The daemon's own **read**
over the panel (`CouncilDefaultMembers`) stayed — a read over the host's own
configuration is the host's: **166 → 164** public verbs, **5,813 → 5,796**
production lines. W3.76w retired **eight** more — the **MCP registry's**
vocabulary is the **contract's** (`mcpapi.Runner` already named the seven verbs
the agent-facing MCP tool drives: `AddMCPServer`, `AttachMCPServer`,
`DetachMCPServer`, `RemoveMCPServer`, `MCPServers`, `MCPServer`,
`MCPAttached`), and the daemon held **nine** verbs over the same ground
(the seven plus `SetMCPServerEnabled` and `AttachEnabledMCPServers`) while the
**module** spoke a third spelling (`Add`, `SetEnabled`, `Attach`, … with two
*private* reads where the contract named two public ones). Three spellings
became one: the **module** answers in the contract's names now, its port
(`extapi.MCPRegistryService`) **embeds** the contract's runner and adds the
four verbs the contract does not name, and the daemon's nine verbs are gone.
The daemon keeps four things: the registry's **FILE** (`MCPStore`, the
contract's store port — the composition root opens it), its nil-safe **READ
GATES** (`MCPReader`, `MCPRegistrationCount` — a read over the host's own store
is the host's) and the module's **FACE** (`MCPRegistryService`). The
**application** binds the module's face (its own port already spoke the
contract's names, so no adapter was written) and became **nil-safe**: a daemon
with no module holds no writer, and the lifecycle refuses with the contract's
row (`mcpapi.ErrNoRegistry`); the **plugin** binds the module's face too
(`mcpPort(k)` answers `k.MCPRegistryService()`, and a daemon with no module
hands over a nil port); the **boot path** and the **marketplace** ask the same
face. The daemon's own alias `runtime.ErrNoMCPRegistry` went with it — the
daemon raises no refusal of its own, and one row has one home:
**164 → 156** public verbs, **5,796 → 5,704** production lines. W3.76x retired
**four** more — the **standing library's** lifecycle is the **standing
package's**: the package holds the orders' data *and* their meaning (the rules
that validate them, the ids it assigns, the transitions it journals), and the
daemon held **five** verbs over it — four forwarders (`AddStanding`,
`SetStandingEnabled`, `UpdateStanding`, `RemoveStanding`) and one reader of its
own (`StandingList`). The **contract** now names the family once
(`standingapi.Lifecycle` — the tool's three verbs plus the pause and the edit),
so the daemon spells none of them. The daemon keeps two things: the library's
**FILE** (`Standing` — the contract's store port; the composition root opens
it) and the library's **FACE** (`StandingService`). The **application** binds
the face (its own `Writer` port already spoke the contract's names, so no
adapter was written) and became **nil-safe**: a daemon with no library holds no
face, and the application refuses with the contract's row
(`standingapi.ErrNoLibrary`); the **guardians' seeder** binds the same face and
writes through it — which is what closed the bug the slice was built on: it
used to plant its orders straight into the store, so their transitions never
reached the journal; the **plugin** binds the face too (`standingPort(k)`
answers `k.StandingService()`, and a daemon with no library hands over a nil
port); the **composition root** hands the kernel the library's **builder**
(`cfg.StandingBuilder`), so the kernel holds a face without naming the
package's implementation. The daemon's own alias `errNoStandingLibrary` went
with them, and so did the guardians application's own spelling of the same
refusal — the missing library is one fact, and one row has one home:
**156 → 152** public verbs, **5,704 → 5,657** production lines. W3.76y retired
**five** more — the **roster's** lifecycle is the **agents module's**, and the
daemon held **five** verbs over the module's own operations (`AddProfile`,
`SetProfileEnabled`, `SetProfileRetired`, `UpdateProfile`, `RemoveProfile`):
a third spelling of one family, because the module's service already answered
the **contract's** names (`Add`, `SetEnabled`, `SetRetired`, `Update`,
`Remove`). The daemon keeps the roster's **FILE** (`Roster` — the contract's
store port), its **read gates** (`RosterGet`, `RosterList` — the host's
nil-safe view) and the read that answers what depends on an agent
(`AgentImpact` — the standing orders are another domain's rows, so that read
stayed with the host), and it hands over the module's **FACE**
(`RosterService`). The **contract did not move at all**: it already named the
family, and the refusal row (`agentapi.ErrNoRoster`) was already there. The
**applications** bind the face — the roster application (the control plane's
roster handlers), the overseer (the fleet's supervision), the config tool's
adapter (the agent-scoped write path the plugin reaches) and the guardian
seeder — and they became **nil-safe**: a daemon with no roster holds no face,
and the writes refuse with the contract's row instead of calling into nothing;
the agents module's own **self-repair** asks the same face. **156 → 148**
public verbs, **5,657 → 5,635** production lines. W3.76z retired **six** more
— the **steering family's** names are the **runs module's** (the target
architecture gives the module the "steering/interventions": pause, resume,
step, steer, observe, intervene), and the daemon held **six** verbs over the
module's own operations (`PauseRun`, `ResumeRun`, `StepRun`, `SteerRun`,
`RunControlState`, `InterveneRun`) — a second spelling of one family, because
the module's service already answered in the module's names (`Pause`, `Resume`,
`Step`, `Steer`, `State`, `Intervene`). This time there was **no contract** to
lean on: the steering family had no contract row at all, so the module grew
**its own port package** (`kernel/modules/runs/api` — the sixth module with an
`api` package, after agents, extensions, providers, reasoning and work), and
the daemon hands over the module's **FACE** (`SteeringService`). The daemon
keeps the **doors**: the live runs the module steers (the live-run state's own registry, W3.76ae), the bus it
publishes on and the cancel it asks for — the module never names the daemon.
The **application** binds the face and speaks the module's vocabulary
(`kernel/app/steer`'s `Runs` port carries the module's six verbs plus the
daemon's own `CancelRun`), and a daemon with no steering service holds **no**
face — the module's service answers "nothing was steered" instead of calling
into nothing. **148 → 143** public verbs; the daemon's production lines stayed
at **5,635** (the six forwarders' lines were the six names the module already
answered in — the account of the move took their place). W3.76aa retired
**nine** more — the **run lifecycle's** operations are the **runs module's**
(the halt latch, the drain, the cancel and the queries over the module's own
live-run registry), and the daemon held **nine** verbs over the module's own
operations (`IsHalted`, `Halt`, `HaltWith`, `Resume`, `ResumeWith`,
`CancelRun`, `DrainAndHalt`, `ActiveRuns`, `ActiveRunIDs`): the module's
manager already answered in exactly these names, so the daemon's nine were a
second spelling of one family. The daemon holds the module's **FACE**
(`LifecycleService`) now, and every caller above asks the module — the
**daemon-lifecycle application** (the drain the update flow needs), the
**overseer** (the live fleet it supervises), the **overview** (the daemon's
own gate: the halt, the resume and the journal's hash-chain check — the check
is the **journal's** operation since W3.76ad), the
**introspector** (the halted flag and the run count) and the **runs
application** (the cancel). The **run identity** stayed with the host:
`NewCorrelation` and `SubjectForRun` are the daemon's own doors (the adapters
subscribe to a run by its subject, and the run engine asks the host for the
id of a run it starts), so they live in `kernel/runtime/run_identity.go` — the
daemon holds no verb per lifecycle operation, but it still owns the name of a
run. The daemon's own **store** door stays too (`k.registry`): the run-start
path registers and unregisters the live runs, and that bookkeeping is the
host's own. **143 → 135** public verbs; the daemon's production lines went
**5,635 → 5,648** and its files **54 → 55** — the nine one-line forwarders
gave way to the face, to the identity door and to the account of the move,
and the line count grew while the surface shrank. W3.76ab retired **six**
more — the **run engine's** own operations are the **runs module's** (the
engine lives in `kernel/modules/runs/runner`, and the daemon holds it), and
the daemon held six **wrappers** over the module's own body
(`DescribeImages`, `MaybeDistill`, `MaybeForge`, `MaybeShadowEval`,
`VerifyCompletion`, `PublishHeuristicBypass`) that **nobody outside the
daemon called**. What made them a copy rather than a door was the **round
trip**: the run engine asked the **host** for them through its `KernelAPI`
port, and the host asked the run engine back. A port entry that is a round
trip is a promise the host never had to keep — so the port carried **eight**
entries of the run engine's own operations (`VerifyCompletion` among them),
and the run engine now calls its own methods. The daemon still **names** the
run engine where it needs it (the image admission asks the module for the
vision sidecar; the workboard's proof asks the module for the verification) —
naming the module is the host's business, answering for it twice is not. The
**host's own doors** stayed: `Run`, `RunWith`, `RunWithRetry`, `RunAssured`
and `CompleteAgentLifecycle` are how the callers above start and close a
run. **135 → 129** public verbs; the daemon's production lines went **5,648 →
5,622** (the wrappers' bodies and their account left with them) and its
files stayed at **55**. W3.76ac retired **five** more — the **host's own run
doors** were the same second spelling one slice later: the run engine already
answered `RunWith`, `RunWithRetry`, `RunAssured` and `CompleteAgentLifecycle`
in exactly those names, and `Run` (which minted a correlation and ran) had **no
production caller at all** — only the tests. The daemon holds the module's
**FACE** now (`RunnerService` — `api.RunnerService`, the runs module's own port
package, and the engine says it *is* that port), and every caller above asks
the module: the **runs application** (the launch, the retry launch and the
assured loop), the **loop runner**, the **child lifecycle's close**, the
**self-repair wake** and the **command** (the cadence, the channels, the
standing runner, the OpenAI adaptör). What stayed with the host is the run's
**identity**: the correlation id a run carries is still minted at the host's own
door (`NewCorrelation`), because the name of a run is the host's vocabulary.
**129 → 125** public verbs; the daemon's production lines went **5,622 → 5,579**
and its files stayed at **55**. W3.76ad retired **four** more — the **journal's
provenance walks** (`Why`, `Causes`, `ParentOf`, `Verify`) are the **event
log's** own operations: the log is the host's file, and it answers them in its
own names. The run engine re-exported all four (each one a one-line
passthrough to `r.k.Journal().…`) and the daemon copied them again, so one
family had **three** spellings. Three of the daemon's four had **no
production caller at all** — only the daemon's own tests — and the fourth, the
journal's hash-chain check, had exactly one: the **daemon-overview's gate**.
The daemon holds **no** verb per journal operation now; the gate asks the
journal through the daemon's own journal door (`k.Journal().Verify`), and the
engine asks the journal through its port. The control plane's guard learned
the change: `Verify` left the **daemon** family. **125 → 121** public verbs;
the daemon's production lines went **5,579 → 5,571** and its files stayed at
**55**. W3.76af took the **prompt** doors, W3.76ag the **publish** doors, W3.76ah the
run's **ticket** doors (the claim, the per-iteration snapshot and the
finalization) and W3.76ai the run's **retry** doors — the durable ticket is
the **resume module's** own state, so the run engine — which lives inside
that module — asked the host for the operations over it
(`ClaimResumeTicket`, `FinalizeResumeTicket`, `ResumeCheckpointFn`): a round
trip inside one module, three times. The retry rules are the **runs module's**
own too (W3.76f moved them there for the delegation engine), and the daemon
held three verbs over them (`RetryReason`, `AgentRetryable`, `RetryDelay`)
that forwarded to the very package next door: the same round trip, three
times more. The daemon
keeps **two** duties over the tickets and only two — the boot-time resumer and
the shutdown protocol — and it asks the module for both. **W3.76aj** took the
run's **tool-fold** door (`FoldRunTools`): counting one run's tool results is a
walk over the **event log**, so it is the **journal's** own operation — the
same place the provenance walks live since W3.76ad — and the run engine asks
the log through the journal the port already carries (`Journal().FoldTools`).
The daemon holds no delegate wrapper at all any more, and its delegate file is
gone. **W3.76ak** took the
**plan runner**'s two verbs (`RunPlan`, `LoopRunner`): the scheduler that
executes a plan is the runs module's family (the architecture gate placed
`kernel/scheduler` in the module, and **W3.78** moved the package's path into
it: `kernel/modules/runs/scheduler`) and the plan's registration is over the
module's own live-run registry, so the daemon held a second handle to the
module's machinery and spoke for it in its own words. The daemon holds the
module's **FACE** (`PlanService` — `api.PlanService`) and registers nothing:
not a run, not a plan. **W3.76al** took the **model's resolution**: the daemon's
`ResolveRunModel` answered "which model, and is it explicit?", but the per-run
pick is the **run context's** own vocabulary — so the rule lives in
`kernel/modules/runs/runctx` (`ResolveModel`) and the run engine — which lives
inside the module — applies it; the daemon keeps only the host's **DEFAULT**
(`EffectiveModel(ctx)` — the live default with the agent's own overrides
applied). **W3.77** took the **loop configuration's door**: the daemon's
`BuildLoopConfig` projected its effective configuration, wired its live
collaborators and called the runs module's rule — and the run engine, which
lives inside the module that owns the rule, asked the host for it through its
port, while the delegation engine (next door in the same module) asked the
host for the child's base through a door of its own: two round trips inside
one module. The **door is the module's** now (`loopcfg.Service.Build`), the
run engine and the delegation engine hold that very service, and the daemon
keeps only the **wiring** (`loopcfg_wiring.go`) — the state the rule is built
from. **121 → 118 → 116 →
114 → 111 → 108 → 107 → 106 → 105** public verbs; the daemon's production lines went **5,571 → 5,418 →
5,417 → 5,372 → 5,277 → 5,246 → 5,213 → 5,213 → 5,214** and its files **55 → 55 → 55 → 54 → 54 → 53 → 52 → 52 → 52**. The daemon
keeps the doors a **module** needs without naming the runs
module (`WithAgentProfile`, `WithMaxCost`) and the host's own state (the
effective config, the resolved model). The surface is **pinned**:
`kernel/runtime/dead_surface_ratchet_test.go` fails if a retired name comes
back or if the public surface grows past **105** — the ceiling now FOLLOWS the
floor (220 → 201 → 194 → 179 → 173 → 166 → 164 → 156 → 152 → 148 → 143 → 135 → 129 → 125 → 121 → 118 → 116 → 114 → 111 → 108 → 107 → 106), because a ceiling that stays put while the
surface shrinks permits exactly what the program exists to remove — and the run
engine's own ratchet requires that it reads the run's context through the
module.

### 4.2 Composition: `Open(cfg Config) (*Kernel, error)` (compose.go)
Order (each store registers a closer; `fail()` unwinds them in reverse):

1. `journal.Open(<BaseDir>/journal)` and `state.Open(<BaseDir>/state)`.
2. Edict (`cfg.Edict` or `edict.New`), `bus.New(journal)`, Warden (`warden.New(bus)` default), Approvals (`approval.New{Bus, Timeout: ApprovalTimeout}`), `scheduler.New{Bus, Monitor: ContextInvariantMonitor}`.
3. `worldmodel.Open(worldmodel/)` + `NewGraph`. The **memory is NOT opened here** (W3.57) — it is the composition root's file (`memory/memory.json`), and the kernel holds `cfg.MemoryStore` + `cfg.MemoryBuilder`, the contract's store port and the **builder** the composition root injects; the kernel calls the builder with the store and its own publisher, so the manager journals through the kernel's bus without either side naming the other's implementation.
4. The **standing-order library is NOT opened here** (W3.50) — it is the composition root's file (`standing/standing.json`), and the kernel holds `cfg.Standing`, the contract's store port; the library's **residents** (the event runner and the cron ticker) are the composition root's too, built over that store and handed over after `Open` (they are started by `cmd/agezt`, not by the kernel). The library's **lifecycle is the standing package's** (W3.76x): the kernel holds `cfg.StandingBuilder`, the **builder** the composition root injects, and calls it with the store above and its own publisher — so every standing transition journals through the kernel's bus without either side naming the other's implementation. A daemon that was given neither holds **no** face: the standing writes refuse with the contract's row (`standingapi.ErrNoLibrary`) rather than calling into nothing. The **artifact store and its metadata index are NOT opened here** — they are the composition root's files (W3.43), and the kernel holds `cfg.Artifacts` and `cfg.ArtifactIndex`, the contract's ports. The **typed schedule library is NOT opened here either** (W3.49) — it is the composition root's file (`cadence/schedules.json`), and the kernel holds `cfg.Schedules`, the contract's host port; the **resident** is the composition root's too, built over that store and handed over after `Open` with `SetScheduleEngine`.
5. `resume.Open(resume/, ResumeSnapshotMaxBytes)`, only when `ResumeEnabled`.
6. `workboard/` store; `reflect.New(journal, world, bus)`. The **seat catalog is NOT opened here** — it is the composition root's file (W3.41), and the kernel holds `cfg.Seats`, the contract's port. The **script-tool store is NOT opened here either** (W3.45) — the kernel holds `cfg.ToolForge`, the contract's host port. The **workflow library is NOT opened here either** (W3.48) — it is the composition root's file, and the kernel holds `cfg.Workflows`, the contract's host port. The **engine** is the composition root's too: it is built over that store and over the kernel's own ports (`k.WorkflowPorts()`) and handed over after `Open` with `SetWorkflowEngine`. The **curated exemplar library is NOT opened here** (W3.52) — it is the composition root's file (`taste/taste.json`), and the kernel holds `cfg.TasteStore`, the contract's store port; a kernel with no library injects **no** exemplars into a run rather than calling into nothing. The **objective library is NOT opened here** (W3.53) — it is the composition root's file (`okr/okr.json`), and the kernel holds `cfg.OKRStore`, the contract's store port; a kernel with no library refuses the objective writes rather than calling into nothing. Its **lifecycle is the work module's** (W3.76r): the kernel holds `cfg.ObjectiveLibrary`, the **builder** the composition root injects, and calls it with the store above and its own ports (the bus it publishes through and the board it asks for a task's status) — so every objective change journals through the kernel's bus without either side naming the other's implementation. The **world model is NOT opened here** (W3.54) — it is the composition root's file (`worldmodel/worldmodel.json`), and the kernel holds `cfg.WorldStore` + `cfg.WorldGraph`, the contract's store port and the **builder** the composition root injects; the kernel calls the builder with the store and its own publisher, so the graph journals through the kernel's bus without either side naming the other's implementation. The **skill library is NOT opened here** (W3.55) — it is the composition root's file (`skills/skills.json`), and the kernel holds `cfg.SkillStore` + `cfg.SkillCurator`, the contract's store port and the **builder** the composition root injects; the kernel calls the builder with the store and its own publisher, so every transition journals through the kernel's bus without either side naming the other's implementation. A kernel with no library holds a **nil** port: the run carries no skill, the run executor proposes nothing and the status reports **zero** rather than calling into nothing. The **roster is NOT opened here either** (W3.56) — it is the composition root's file (`roster/roster.json`), and the kernel holds `cfg.Roster`, the contract's **store** port (`agentapi.Store`, eight verbs); the agent gateway takes the contract's narrower **reader** port (two verbs), because a gateway that lists agents has no business retiring one. Because the roster lives under the **base dir**, a **tenant** keeps **its own** agents. A kernel with no roster holds a **nil** port: the reads answer **"no agents"** through the kernel's nil-safe helpers and the writes refuse ("the roster is not available on this daemon") rather than calling into nothing. The roster's **LIFECYCLE** is the agents module's (W3.76n): the kernel holds `cfg.RosterService`, the **builder** the composition root injects, and the kernel calls it with the store and its own publisher, so every roster change journals through the kernel's bus without either side naming the other's implementation. The module keeps the **writes**, the events those writes publish and the rule that a shipped guardian may be paused or retired but never removed; the daemon keeps the **names** (`AddProfile` and its four siblings) and forwards. The **reads** stayed with the host — they are the nil-safe view over the contract's port (W3.58) — and `AgentImpact` stayed too, because the standing orders it reads are another domain's rows. The **memory is NOT opened here either** (W3.57) — it is the composition root's file (`memory/memory.json`), and the kernel holds `cfg.MemoryStore` + `cfg.MemoryBuilder` + `cfg.MemoryGenerator` + `cfg.MemoryEmbedder`: the contract's store port, the **builder** the composition root injects, the structured-output path and the embedder seam. The kernel calls the builder with the store and its own publisher, so the manager journals through the kernel's bus without either side naming the other's implementation. A kernel with no memory holds a **nil** port: the reads answer **"no memory"** (the count is 0, the active list is empty, the profile block is empty, the searches find nothing) and the writes **refuse** (`ErrNoMemory`) rather than calling into nothing — the refusal is deliberately not a silent no-op, because "nothing was forgotten" and "there is nothing to forget" are different answers. The **MCP registry is NOT opened here either** (W3.58) — it is the composition root's file (`mcp/servers.json`), and the kernel holds `cfg.MCPStore`, the contract's **store** port (six verbs: `Add`, `SetEnabled`, `Remove`, `Get`, `List`, `Count`); the catalog layer reads through the kernel's nil-safe `MCPReader` (one verb) rather than the raw port, which is a **nil-able** thing. The **dialers are the composition root's too**: the clients live in the module and the kernel may not name them, so the daemon injects `cfg.MCPDialer` and `cfg.MCPHTTPDialer` — the contract's **seams**. The kernel's old **fallback** (calling the module's client itself when no dialer was configured) is gone: a kernel with no dialer refuses the attach with a readable error rather than calling a nil func value, which would panic at the call. Because the registry lives under the **base dir**, a **tenant** keeps **its own** servers. A kernel with no registry holds a **nil** port: the reads answer **"no servers"** (the count is 0, the list is empty, a lookup finds nothing) and the writes **refuse** (`ErrNoMCPRegistry`) rather than calling into nothing.
7. Effective tools: `cfg.Tools` plus `memory` (MemoryTool), `world` (WorldTool), `delegate` and `delegate_await` (SubAgentTool). The **voice, image_generate and rerank tools are NOT registered here** — they live in their own packages, and the kernel is a module that may not name a module's implementation, so the composition root builds them and hands them over in `cfg.Tools` (W3.44). The **market tool is NOT registered here either** (W3.46) — it lives in the market module and drives the contract's marketplace port, so the composition root builds it and hands it over the same way.
8. Catalog: `cfg.Catalog`, or `cfg.CatalogStore.Load()` when the daemon handed a store over, else the **empty** catalog — then `governor.SetCatalog(cat)` (global). The **catalog directory is NOT opened here** (W3.51) — it is the composition root's file, and the kernel holds `cfg.CatalogStore` and `cfg.CatalogSyncer`, the contract's ports. The **snapshot is never nil** ("no providers" is an honest answer); the **write** surfaces refuse when the store port is nil.
9. Build `*Kernel`, then late-bind the closures: `subTool.Run=k.delegation.Run`, `subTool.Spawn=k.delegation.Spawn`, `awaitTool.Await=k.delegation.Await` — the delegation **engine** is the runs module's (W3.76f); the daemon only wires its runners.
10. `configcenter.Open`. The **agent gateway is NOT built here** (W3.67) — it is an **ADAPTER** (L5), the transport the agent SDK's subprocesses talk to, and the kernel is a module (L3) that may not hold one. The composition root (`cmd/agezt`) builds it over the kernel's own ports (`k.Bus()`, `k.Memory()`, `k.Roster()`, `k.ConfigCenter()`, `k.Journal()`), starts it and closes it.
11. `registry.New()`, `lifecycle.New(k.registry, k)`, `runner.New(k)`. The **registry** is the runs module's live-run store (W3.76d); the **lifecycle manager** is built over that store and over the daemon as its host — the host interface holds exactly the two verbs the module cannot do itself (`Suspend`, `PublishBus`).

`Close()` (compose_close.go): `Suspend("close")`, `Halt()`, a bounded wait on the **registry's** drain waitgroup (`DefaultShutdownDrainTimeout=5s`; on timeout it publishes `anomaly.detected{anomaly:shutdown_drain_timeout}`), `closeMCPConns`, `bus.Close`, then `closeAll(state, worldDir, skillStore, journal)` joined with `errors.Join`. The world-model, skill and **memory** stores are the **host's** (W3.54, W3.55, W3.57): a host that was given none holds a nil port, and there is nothing to close. The **agent gateway is closed by the daemon, BEFORE the kernel** (W3.67): the gateway's audit trail is buffered and flushed on Close, and the flush appends to the kernel's journal — so the daemon's shutdown order is the gateway first, the kernel second (`cmd/agezt`'s `shutdownAgentGateway`). Inside the kernel it was the other way round: the journal closed before the gateway flushed, and the flush was lost.

**Persistence under AGEZT_HOME (BaseDir) opened by the runtime:** `journal/`, `state/`, `worldmodel/`, `resume/` (+ `resume/quarantine/`), `workboard/` — and the fourteen the composition root opens: `seats/` (W3.41), the datalake dirs (W3.42), `artifacts/` (W3.43), `toolforge/` (W3.45), `workflows/` (W3.48), `cadence/` (W3.49), `standing/` (W3.50), `catalog/` (W3.51), `taste/` (W3.52), `okr/` (W3.53), `skills/` (W3.55), `roster/` (W3.56), `memory/` (W3.57) and `mcp/` (W3.58) — plus the configcenter files. The **agentgw files** (`agentgw.secret`, `agentgw/audit/`) belong to the **daemon's** gateway now (W3.67), not to the runtime's. Formats belong to the owning packages (see 06/07). This area owns only `resume/<corr>.json` and `toolforge/scripttools.json`.

### 4.3 Run entry points and callers

| Entry | Body | Callers |
|---|---|---|
| `(*Kernel).RunnerService()` | the **runs module's** run engine, under the module's own port `api.RunnerService` (W3.76ac) | every caller below, and the applications and the command that start or close a run |
| `(*Kernel).RunWith(ctx, corr, intent)` (on the module's face) | rejects empty corr, then `runner.Runner.RunWith` | controlplane `handleRun` (socket/console; REST `POST /api/v1/runs` reaches it via `kernelAPIEngine.RunModel` in `cmd/agezt/api_engine.go`), channel inbound (`makeChannelHandler`), cadence (`buildCadence`), standing orders (`buildStandingRunner`), workboard dispatch, roster escalation, selfrepair wake, overseer tool, `LoopRunner()` (scheduler DAG `loop` nodes), boot resumer |
| `RunAssured(ctx, corr, intent, n)` (on the module's face) | `Runner.RunAssured` → `assureapi.Until(run=RunWith/RunWithRetry, verify=VerifyCompletion)` | controlplane (`assure` arg), cadence, standing, resumer |
| `RunWithRetry(ctx, corr, intent, roster.RetryPolicy)` (on the module's face) | `Runner.RunWithRetry`: up to `min(MaxAttempts,10)` RunWith attempts, `agent.retry` events, backoff via the module's own `retry.Delay` (**W3.76ai**) | the same callers when a roster profile has a `RetryPolicy` |
| `RunPlan(ctx, plan, planID)` (on the module's face) | the **runs module's** plan runner (`kernel/modules/runs/plan`, **W3.76ak**): refuses a halted daemon, mints `plan-<ulid>` for an empty id, registers the plan in the module's own live-run registry and drives the module's scheduler | controlplane `plan` |
| `RunTool(ctx, corr, callID, name, args)` | `toolexec.Run`; stamps runtime actor/corr for approvals, resolves merged forge/MCP tools, carries the trusted ToolDef to policy | controlplane direct tool calls, research, workflow tool/HTTP/pipeline and canvas-node calls, Council web grounding |

The daemon's **own** five run doors (`Run`, `RunWith`, `RunWithRetry`, `RunAssured`, `CompleteAgentLifecycle`) are **gone** (W3.76ac): the run engine already answered in exactly those names, so the daemon's five were a second spelling of one family. The daemon hands over the module's **FACE** (`RunnerService` — `api.RunnerService`, in the runs module's own api package) and keeps the **identity**: the correlation id a run carries is still the host's (`NewCorrelation`).

Callers stamp the run context before calling, using the exported helpers of the **runs module's** `runctx` package (`kernel/modules/runs/runctx`, W3.76c): `WithAgentProfile`, `WithAgentIdent`, `WithWakeContext`, `WithModel`, `WithModelChain`, `WithSystem`, `WithTools` (allowlist), `WithImages`, `WithJSONMode`, `WithRunTimeout`, `WithMaxCost`, `WithTrustCeiling`, `WithAutoApproveCapabilities`, `WithTrustedObservations`. The run context also owns the **model's resolution** (W3.76al): `ResolveModel(ctx, defaultModel)` — a per-run pick wins and is reported as EXPLICIT, otherwise the host's default answers. The **resume** handshake (`WithSeed`, `WithOwned`) is the **resume module's** vocabulary (W3.76q) — and so is the ticket's **lifecycle** (the claim, the snapshot, the finalization) since W3.76ah: a ticket is the run's own durable state, so the module that keeps the ticket keeps what happens to it. The daemon exposes the same binding as **doors** on the kernel handle (`k.WithAgentProfile`, `k.WithMaxCost`, `k.WithActorCorrelation`) for the hosts that hold a handle rather than the module.

### 4.4 End-to-end lifecycle of ONE run

```mermaid
sequenceDiagram
    autonumber
    participant C as Caller (controlplane.handleRun / channel handler / cadence / standing / REST engine)
    participant K as runtime.Kernel
    participant R as runner.Runner
    participant A as agent.Run
    participant G as governor (cfg.Provider)
    participant P as Kernel.policyHook
    participant E as edict.Engine
    participant AP as approval.Registry
    participant T as toolapi.Tool
    participant B as bus → journal
    participant LC as loopcfg.Service (the MODULE's loop configuration)

    C->>K: NewCorrelation() → "run-<ulid>"; ctx = With*(…)
    C->>K: RunWith(ctx, corr, intent) [or RunAssured / RunWithRetry]
    K->>R: Runner.RunWith
    R->>S: SetupRunState(corr) — the MODULE's live-run state (registry lock: halted? dup corr? → WithTenant, auto-approve, WithTimeout/WithCancel, registry.Register(corr), registry.Add(1), steers[corr]=newRunControl)
    R->>R: WithActorCorrelation("agent-"+corr), memory/world/warden.WithCorrelation
    R->>R: skillapi.ParseActivationDirective; intent.Interpret → WithFrame
    R->>PB: IntentInterpreted (the MODULE's publish surface) → R->>B: intent.interpreted
    alt deterministicHeuristicBypass (time/date)
        R->>B: task.received, info{bypass}, task.completed{stopped:heuristic_bypass}
        R-->>C: canned answer
    end
    R->>P: Build (profile, taste, memory, world, skills → taste.injected / context.selection / skill.activated / memory.retrieved / worldmodel.retrieved)
    R->>K: EffectiveModel (the host's DEFAULT), ModelChainFromCtx
    R->>LC: Build (the MODULE's loop configuration: tools base+forge_+mcp_ → agent tool policy → noise policy → allowlist → tool_search; selector; ctx budget; CostFn; Artifacts; ToolMemo)
    R->>RC: ResolveModel (the run context's own RULE: a per-run pick wins)
    R->>P: BuildEnvironment; R->>TL: Claim (the MODULE's ticket lifecycle) → resume/<corr>.json
    R->>A: agent.Run(runCtx, lc, intent)
    A->>B: task.received
    loop each iteration
        A->>TL: Checkpoint(iter, messages) → resume.Store.Snapshot
        A->>K: Steer.Wait / Drain → run.steered
        A->>B: context.compacted (if elided)
        A->>B: llm.request
        A->>G: CompleteStream/Complete(CompletionRequest{TaskType:"chat", ModelChain, Agent, CorrelationID…})
        G-->>B: budget.consumed / provider.fallback (governor-owned)
        G-->>A: CompletionResponse (llm.token/llm.reasoning ephemeral)
        A->>B: llm.response
        alt final answer
            A->>B: task.completed
        else tool_use
            loop each ToolCall (sequential gate)
                A->>A: lookup, ValidateToolInput, loop guard
                A->>P: Policy(ctx+ToolDef+scoped taint, tc)
                P->>E: Decide / DecideWithCeiling(capabilityFor(tc,def), input)
                P->>P: approvalDecisionBundle, epistemicGate, agentToolPolicyDenial, noise denial, intent regret, injection guard
                opt RequiresApproval and not auto-approved
                    P->>AP: Submit(SubmitSpec) — blocks (approval.requested → granted/denied/timeout)
                end
                P-->>A: PolicyVerdict
                A->>B: policy.decision
                A->>B: tool.invoked (if allowed and not memo)
            end
            par up to MaxParallelTools
                A->>T: Invoke(WithCorrelation(ctx), input) [ToolTimeout]
            end
            A->>B: tool.result (original order; trust/taint/raw_ref)
        end
    end
    A-->>R: answer / err (task.failed via defer on error)
    R->>TL: Finalize (the MODULE's ticket lifecycle), Forge.RecordOutcome    R->>S: DeregisterRunSteer
    alt error
        R->>PB: ContextFailureAnalysis (the MODULE's publish surface) → R->>B: context.selection{phase:failure_analysis}
    else success
        R->>R: MaybeDistill / MaybeForge / MaybeShadowEval (threshold-gated, best-effort)
        R->>R: CompleteAgentLifecycle → roster.updated{lifecycle_cycle_completed} / retire
    end
    R->>S: (defer) CleanupRunState: delete the registry entry/fanout/tree/steers, cancel orphan async spawns, registry.Done
    opt RunAssured
        K->>K: VerifyCompletion (completeAux taskType "verify") → assure.verdict; retry with gap
    end
    K-->>C: answer, err
```

Numbered narrative with the real function names:
1. **Intent submission.** The caller mints `corr = k.NewCorrelation()` (`lifecycle.Manager.NewCorrelation`, `"run-"+ulid`). It may subscribe to `k.SubjectForRun(corr)` = `agent.agent-<corr>.>` first, then calls `RunWith`/`RunAssured`/`RunWithRetry`.
2. **Registration** (`SetupRunState` — the runs module's **live-run state**, `kernel/modules/runs/state`, since W3.76ae). Under the **registry's** lock it refuses with `ErrHalted` or on a duplicate corr (M480). It stamps the tenant (`tenantctx.WithTenant`) and the merged auto-approve caps, then derives `runCtx` with `MaxDuration` or the per-run `WithRunTimeout` (DeadlineExceeded) or a plain cancel. It records `registry.Register(corr, cancel)`, calls `registry.Add(1)`, and registers the steering control (taking the state's own lock while still holding the registry's lock, which follows the lock order).
3. **Context stamping** (`Runner.RunWith`). Actor is `"agent-"+corr`. Correlation is threaded into memory/world/warden contexts and passed **explicitly** to the skill curator's verbs (W3.55 — the skill module's own context key was dead plumbing and is gone). An explicit `/skill` directive is stripped. The `intent.Frame` is computed (`intent.Interpret`) unless the caller supplied one, and `intent.interpreted` is journaled.
4. **Heuristic bypass.** Exact-match time/date questions return without any LLM call. Disable with `DisableHeuristicBypass` or the agent override `AGEZT_DISABLE_HEURISTIC_BYPASS`.
5. **System prompt** (the runs module's **prompt service**, `kernel/modules/runs/prompt`, W3.76e; **W3.76af**: the run engine holds the module's service and asks the module — the daemon holds no door over the assembly). Base is `k.System()` (live) or `WithSystem` (the agent profile soul). Then the operator profile (`ProfileInject`), taste exemplars, memory recall (`RecallScoped`), world entities (`Resolve`), and skills (`ActivateFor`/`ActivateExplicitFor`). Each injection publishes a `context.selection` manifest (chosen vs rejected candidates). System agents (`roster.Profile.System`) skip all injection.
6. **Model.** The run context's own rule (`runctx.ResolveModel`, W3.76al) uses `WithModel` (explicit) or else the host's default (`k.EffectiveModel(ctx)` — the live default with the agent's own overrides). An explicit pick with no chain becomes `ModelChain=[model]` (M931) so it wins over the task chain.
7. **LoopConfig** (the runs module's **loop configuration**, `kernel/modules/runs/loopcfg`, W3.76g; **W3.77**: the run engine holds the module's service and asks the module — the daemon holds no door over the rule, only the wiring), shared with sub-agents. The knobs are the daemon's **effective configuration** (`effectiveConfig` = cfg + live model/system + per-agent `ConfigOverrides`), projected per run. Tools = `mergeMCPTools(mergeScriptTools(k.tools))`, then `applyAgentToolPolicy`, `applyAgentNoisePolicyToPromptTools`, the `WithTools` allowlist, and `withToolSearch` when over `ToolDiscoveryMax`. Policy is `k.policyHook`. `CostFn = governor.CostMicrocents`. `Artifacts = k.artifacts`. A new `ToolMemo` per run. The context budget is explicit or auto (catalog `Limit.Context`). The elision summarizer is optional (`makeElidedSummarizer`, 64 tokens, or 1024 for reasoning models).
8. **Host environment** (the same module: `BuildEnvironment`/`injectEnvironment`; the run engine asks the module's service directly since W3.76af). OS, shell hint, workspace, date and tool briefing, prepended last.
9. **Resume ticket** (the runs module's **ticket lifecycle**, `kernel/modules/runs/resume`, W3.76ah; the run engine holds the module's service and asks the module — the daemon holds no door over it), only for root runs. Then the root identity fields: `TaskType="chat"`, Agent, daily ceiling, Wake*, images, JSON mode, `MaxRunCostMicrocents` (`WithMaxCost`), `Steer`, `Checkpoint`, `PriorMessages`/`StartIter`.
10. **`agent.Run`** iterates as in section 3.4. Model calls go to `cfg.Provider`. In the daemon this is the governor router, which owns routing, fallbacks, budgets and `budget.consumed`; see 05.
11. **Tool call → Edict gate.** `policyHook`, section 4.5. Allow runs the tool. Deny returns an error result to the model. **Ask** blocks in `approval.Registry.Submit` until grant, deny, timeout (`ApprovalTimeout`, default `approval.DefaultTimeout` 5m) or run cancel.
12. **Completion.** The module's ticket lifecycle `Finalize` (keeps the ticket if the run was interrupted by shutdown), `DeregisterRunSteer` immediately, skill outcome attribution, then on success distill/forge/shadow-eval (thresholds `MemoryDistillMinTools`/`SkillForgeMinTools`, default 4 tool results counted by the **journal's** fold — `Journal().FoldTools(corr)`, **W3.76aj**) and `CompleteAgentLifecycle` (idempotent per corr via `Lifecycle.LastCompletedRun`). Cleanup always runs in the defer.
13. **Assure / proof** (optional). `RunAssured` loops verify→retry (≤10 attempts, default 3) under the same corr. `ProveTask` (workboard) judges acceptance criteria and gates the task's `done` state (section 10).

### 4.5 policyHook — the Edict gate in detail (policy.go, policy_helpers.go, epistemic.go, intent.go)
1. `capabilityFor(tc, def)`: the **rule** is the platform's (`kernel/platform/policy/admission`, W3.75): (a) `def.Capability.For(input)` if it names a capability Edict knows; (b) else `k.toolCaps[name]` (plugin manifest overlay M900, validated at Open by `admission.ValidatedToolCaps`); (c) else `edict.CapabilityForToolCall` (name switch: `forge_*`→`code.exec`, `mcp_*`→`mcp.call`, …). A declaration naming a capability Edict does not govern is IGNORED rather than honoured, and resolution continues down the list. An unknown capability name falls through to `Capability(toolName)`, which Edict default-denies unless `AGEZT_ALLOW_ALL` (`unknownAllow`).
2. `edict.DecideWithCeiling(cap, input, ceiling)` when the ctx carries a trust ceiling (agent profile `TrustCeiling`, pulse initiative); otherwise `Decide`.
3. `approvalDecisionBundle`: the **rule** is the platform's (`kernel/platform/policy/admission`, W3.75): effect class from the ToolDef, else the capability's own class (`admission.EffectClassFor`). Also predicted effects, affected resources (from input), rollback notes, confidence — each defaulting to the platform's row when the tool declared none. The daemon supplies the **tool map** through the lookup port.
4. `epistemicGate`: the **rule** is the platform's (`kernel/platform/policy/epistemic`), asked through three host ports — the journal scan, the clock and the tool map. Signals `dynamic_tool_surface`, `temporal_sensitive`, `novel_tool_conditions`, `matched_failure_conditions:N`, `low_effect_confidence:X`, `permissive_schema_effectful_tool`. History comes from the platform's `matchHistoricalToolOutcomes`, a **full `journal.Range`** over `policy.decision`/`tool.result`, keeping the last 4096 and weighting failures by time decay. The result is advisory unless `EpistemicEscalation` is set.
5. Hard denials that bypass approval: `agentToolPolicyDenial` (profile `ToolAllow`/`ToolDeny`) and `agentNoisePolicyDenial` (e.g. memory writes disabled, notify throttling).
6. Fail-closed guards that each force HITL with their own reason: the **rules** are the platform's (`kernel/platform/policy/guards`, W3.74) — the epistemic escalation (opt-in), intent/regret gating (`IntentRegretGating`, publishes `intent.confirmation_required`), and the prompt-injection guard (`PromptInjectionOn` and not `WithTrustedObservations`; in `Warn` mode it publishes `prompt_injection.warned` and allows). They are evaluated in that order and the **first** one that raises wins, so the operator sees one reason — the guard's own. The injection guard only fires for non-read-only effect classes. The daemon gathers the evidence, asks `guards.Evaluate`, and applies the outcome.
7. Session auto-approve (`autoApproveCap`) satisfies **only** the Edict Ask axis, never a guard. It publishes `policy.auto_approved`.
8. Live HITL: `k.approvals.Submit(ctx, approval.SubmitSpec{Capability, ToolName, Input, Reason, Actor, CorrelationID, EffectClass, PredictedEffects, AffectedResources, RollbackNotes, Confidence, CanonicalIntent, HarmfulInterpretation, AmbiguityScore, RegretAxes, ConfirmationPrompt})`. Grant gives `Allow=true`, `Reason="approval granted by <who>"`. Anything else gives `approval <decision>: <reason>`.

### 4.6 Halt / cancel / drain (kernel/modules/runs/lifecycle)
- The OPERATIONS are the runs module's and the daemon spells **none** of them (W3.76aa): the module's manager answers them under the module's own names and the daemon hands over the module's **FACE** (`LifecycleService` — `api.LifecycleService`). The manager is nil-receiver safe, so a daemon that was never opened answers "nothing is halted, no runs are in flight" instead of panicking.
- `HaltWith(reason)` sets the registry's halt latch, snapshots and empties the registry, calls every cancel (Canceled → `task.failed{reason:canceled}`), and publishes `halt` (`kernel.halt`, `{cancelled_runs, reason}`). New `RunWith`/`RunPlan`/async spawns return `ErrHalted` until `ResumeWith` (`resume` event, `kernel.resume`).
- `CancelRun(corr)` cancels one registered run: a root run, a plan, or an **async** sub-agent. Sync sub-agents are not in the registry; they die with their parent's ctx.
- `DrainAndHalt(timeout)`: `Suspend("drain")` → `Halt()` → bounded wait on the registry's drain counter. Used by self-update.
- `ActiveRuns`, `ActiveRunIDs` (sorted), `SubjectForRun`.
- The run **identity** is the host's: `NewCorrelation` and `SubjectForRun` are the daemon's own doors (`kernel/runtime/run_identity.go`), because the adapters subscribe to a run by its subject and the run engine asks the host for the id of a run it starts.
- Halt during an approval wait: `Submit` sees ctx cancel and resolves to cancel, so the verdict is denied and the loop's next `ctx.Err()` check ends the run.

### 4.7 Live steering, queue and BTW (kernel/modules/runs/steer, kernel/modules/runs/intervention)
- The steering surface is the runs module's `steer.Control`: `mu`, `paused`, `pauseUntil` (lease), `stepOnce`, `directives []agent.Directive`, a `wake` channel (closed and replaced to broadcast), and idempotency `results`.
- The steering OPERATIONS are the runs module's too (`steer.Service`), and since W3.76z the daemon spells **none** of them: the module's own **port** (`kernel/modules/runs/api` — `SteeringService`: `Pause`, `Resume`, `Step`, `Steer`, `State`, `Intervene`) is the family's one vocabulary, the daemon hands over the module's **FACE** (`SteeringService()`) and keeps the doors — the live runs the module steers, the bus it publishes on and the cancel it asks for — and the module reaches the live runs, the bus and the cancel through four ports. The events are the module's too (`run.paused`, `run.resumed`, `run.stepped` — one iteration then re-block — `run.steered{mode:steer|note}` when a queued directive is folded in, and `run.intervention`).
- `kernel/modules/runs/intervention` is the wire grammar only. Primitives: `halt` (lease-bounded pause, default `DefaultLease=5m`), `abort` (→ `CancelRun`), `redirect` (forceful steer), `adjust` (note/BTW), `query`. Idempotency key replay returns the prior `Result`. Publishes `run.intervention`.
- Directives are applied **only at the next iteration boundary**. A run blocked in a long tool call sees them after the tool returns. Steering exists for root runs (the module's live-run state registers them) and each sub-agent (the delegation engine registers the child's control through the same module's state, M631).
- `Suspend` injects a shutdown note into every live run as a `Note` directive.

### 4.8 Checkpoint and resume across daemon restart (runtime/resume.go + kernel/modules/runs/resume + cmd/agezt resumer)

The durable ticket and the three rules that judge it moved into the **runs module** in W3.76a (`kernel/modules/runs/resume`): the **scope** rule (a root run carries a ticket), the **resumability** rule (a per-run override cannot be reconstructed) and the **keep/delete** rule (a run interrupted by a restart keeps its ticket). **W3.76ah** moved the ticket's **LIFECYCLE** with them: the claim, the per-iteration snapshot, the finalization and the suspend transition are the module's own service (`resume.Service`), and the run engine — which lives inside that module — asks the module instead of asking the host. The daemon held three verbs over those operations (`ClaimResumeTicket`, `FinalizeResumeTicket`, `ResumeCheckpointFn`) and the run engine asked the host for them through its port: a round trip inside one module, three times. The daemon keeps **two** duties over the tickets and only two: the **boot-time resumer** (which enumerates the suspended tickets and re-dispatches them) and the **shutdown protocol** — and it asks the module for both.

1. **Claim** (the module's `Service.Claim`): only if the store exists && `Enabled()` && `resume.CarriesTicket(WakeContext.ParentCorrelation)` (root runs) and no outer frame owns it (`resume.WithOwned`). The module's `buildTicket` collects the facts and the module builds the ticket from them: `AgentSlug`, `MaxCostMc`, `TrustCeiling *int`, `RunTimeoutMs`, Wake*, `Kind` (`run`/`assured`/`retry`), `AssureBudget`. `Resumable=false` for explicit `WithSystem`, `WithModel` or `WithTools` overrides, which the ticket does not record — that is the module's `JudgeResumability` rule. Profile-sourced model/system values carry their source slug in the module's `setting`; values from the same named profile can be reconstructed on boot and do not block resume (W2.2b). Unnamed or retargeted profile values fail closed. The control plane preserves this provenance rather than re-copying profile defaults through explicit setters. Existing non-resumable tickets stay quarantined; their missing provenance cannot be guessed.
2. **Checkpoint** (the module's `Service.CheckpointFn`): at the top of every iteration it copies `messages` and calls `Store.Snapshot(corr, msgs, iter)`. That is an atomic tmp+fsync+rename via `internal/atomicfile`, 0600, pretty JSON. Above `DefaultSnapshotMaxBytes = 2 MiB`, the messages are dropped and `SnapshotDropped=true`, so resume falls back to intent replay. `RunAssured` and `RunWithRetry` own the ticket for all their attempts: `Service.BeginTry` writes the number of each new attempt and, for an assured run, what the verifier found missing, and the conversation it starts with. That is the one of the attempt before (`resume.Track`, `resume.AfterFailure`), with what is missing or what failed: an attempt from the task alone would repeat what was done. Delegated children retry in the same way. A resumed loop goes on with the attempt that was cut off (`TryFromCtx`). `VerifyCompletion` shows the checker the tool calls of the run from the journal.
3. **Shutdown**: `Close`/`DrainAndHalt` call `Suspend(reason)` **before** cancelling. It CASes the registry's suspend latch, injects the notice, asks the module for the suspend transition (`Service.SuspendAll` → `MarkSuspendedAll()`), and publishes `info` on subject `run.suspending`.
4. **Finalize** (the module's `Service.Finalize`): keeps the ticket iff the suspend latch is set && err is Canceled/DeadlineExceeded. Otherwise it deletes it (clean, failed, operator-cancelled, timed out). The daemon's `ResumeFinalize` — the **boot resumer's** door, for the runs it re-dispatches itself — asks the module for the same operation.
5. **Boot** (`buildResumer`, cmd/agezt/main_standing_resume.go): for each ticket, quarantine (`resume/quarantine/`, `anomaly.detected` on `run.resume.quarantined`) if it is non-resumable, has `Attempts >= AGEZT_RESUME_MAX_ATTEMPTS` (default 3), or its agent is gone/retired/disabled. Otherwise `IncrementAttempt` (fsynced **before** dispatch), rebuild the ctx (`WithOwned`, `WithAgentProfile`, `WithWakeContext{Reason:"resumed"}`, `WithTrustCeiling`, `WithMaxCost`, `WithRunTimeout`, `WithSeed` with the messages, and `WithTry` with the attempt that was cut off), publish `info` `run.resumed`, and dispatch on a goroutine through the matching entry point. `ResumeFinalize` runs on return. The resumed loop starts at `StartIter=t.Iter` with a fresh `MaxIter` segment.
6. Anomalies (`run.resume.anomaly`, `anomaly.detected`): `ticket_write_failed`, `snapshot_failed`, `ticket_delete_failed`, `mark_suspended_failed`. They travel on the **host's bus** — the module's `Publish` port — and resume is best-effort: it never fails a run.

### 4.9 Delegation / sub-agent model (kernel/modules/runs/delegation, kernel/modules/runs/retry)
- Tools: `delegate` (input `task`, `model`, `task_type`, `agent`, `async`) and `delegate_await` (`spawn_id`). Both declare `Capability{Name: edict.CapDelegate}`. `delegate` effect is compensable; `delegate_await` is reversible. They are registered at Open when `cfg.SubAgentTool` is set (daemon: `AGEZT_SUBAGENT != off`).
- The engine's `Prepare` (identical for sync and async):
  1. Resolve a named agent (`roster.Get`). Reject unknown, retired, paused, or `!AllowsDelegationFrom(caller)`. Managed agents need a live, enabled manager (`validateDelegationManager`).
  2. Model: explicit > profile `Model` > profile `AGEZT_MODEL` override > live `k.Model()`. Task type: explicit > profile > `"delegate"`. The chain is primary + profile `Fallbacks`, filtered by `delegation.KeyedModelChain(…, cfg.ModelAvailable, default)` (M838: drop unkeyed models).
  3. **Rails, enforced before spawn:**
     - depth: `delegation.DepthFromCtx(ctx) >= SubAgentMaxDepth` (kernel default 1 if unset; **daemon default `AGEZT_SUBAGENT_DEPTH=3`**) is refused.
     - fan-out: the engine's own `fanout[parentCorr] >= SubAgentMaxFanout` (`AGEZT_SUBAGENT_FANOUT`, 0 = unbounded).
     - tree total: the engine's own `tree[rootCorr] >= SubAgentMaxTotal` (`AGEZT_SUBAGENT_MAX_TOTAL`; daemon derives **48** when unset and depth > 1, M843).
     - spend: the engine's spend walk over the journal >= SubAgentMaxSpendMicrocents (`AGEZT_SUBAGENT_SPEND_CAP` USD×1e9), computed by scanning the journal for `budget.consumed` under the children's correlations.
     
     A violated rail becomes a tool error the lead model sees ("delegation failed: …").
  4. `childCorr = NewCorrelation()`, actor `subagent-<childCorr>`. Register the child's control in the module's live-run state (`steers[childCorr]`). Publish **`subagent.spawned` under the parent correlation** with payload `{task, child_correlation, depth, parent, model, task_type[, agent, autonomy_runbook, wake_source:"delegated", delegated_by, parent_correlation_id][, async]}`.
  5. Child ctx: `delegation.WithDepth(depth+1)`, `runctx.WithActor` (the actor and the correlation), `runctx.WithRoot` (the tree root propagates), `runctx.WithAgentProfile` for named agents. System = `delegation.SystemPrompt` + (profile soul or live `k.System()`).
- The engine's `Execute`: the loop configuration shared with root runs (LD-1: cost, compaction, memo, tool policy) comes from the **runs module's** own service (`kernel/modules/runs/loopcfg` — **W3.77**: the engine holds that very service and asks it; the `BaseLoopConfig` door is gone), and the child's prompt through the runs module's prompt service. Then `TaskType`, `ModelChain`, `WakeSource="subagent"`, `WakeReason="delegation"`, `ParentCorrelation`, `MaxRunCostMicrocents=profile.MaxCostMc`, `Steer=rc`, and the daemon's `RunChild` door runs `agent.Run`. Profile `RetryPolicy` retries inline (`agent.retry` with `subagent:true`). On exit it releases `fanout[childCorr]` and the module's steering control (`steers[childCorr]`). `CompleteAgentLifecycle` runs on success. **No resume ticket and no registry entry for sync children.**
- Async (the engine's `Spawn`, M881): `context.WithoutCancel(childCtx)` plus a kernel-owned `WithCancel`. Under the registry's lock → the engine's own lock it records `spawns[childCorr]` and `registry.Register(childCorr, cancel)`, plus `registry.Add(1)`. A goroutine runs the child and publishes **`subagent.completed`** under the parent correlation (`{child_correlation, ok, async, error|chars}`) **before** closing `done`. `Await` refuses foreign callers (`caller != parentCorr`). A ctx timeout returns "still running", and the handle remains collectable. A result is collected exactly once. When the parent run ends, `cleanupRunState` cancels every un-awaited spawn whose `rootCorr` or `parentCorr` is the ending run.
- Sub-agents inherit the parent ctx values: trust ceiling, auto-approve caps, tenant, intent frame, memory scope (unless overridden by profile). Daemon-wide `AutoApproveCapabilities` are documented as inherited.
- Cross-node delegation (`remote_run` / mesh) is a different mechanism: `kernel/meshctx` hop counter (section 11).

### 4.10 The Tool interface: registration, description to models, execution
1. **Contract**: `toolapi.Tool{Definition() ToolDef; Invoke(ctx, json.RawMessage) (Result, error)}`. Declare `ToolDef.Capability` (a missing or unknown capability means DEFAULT-DENY via the Edict fallback). Declare `ToolDef.Effect` for HITL bundles, memo eligibility (read-only) and the injection guard (non-read-only).
2. **Boot registration** (`kernel/contract/toolregapi`): each first-party tool package calls `toolregapi.Register(Spec{Name, Build, PreOpen, Configure, Late, Netguard, YieldOnConflict})` (from `plugins/builtintools`). The daemon calls `BuildAll(BuildDeps)`, which aborts on a name collision unless the later spec is `YieldOnConflict` (the plugin host loses to in-process). Then `Set.Tools()` → `runtime.Config.Tools`, `Set.ApplyPreOpen(port)` — the daemon's configuration wrapped in the contract's port by the composition root (`cmd/agezt`'s `applyPreOpen`) —, `Set.ToolCapabilities()` → `Config.ToolCapabilities`, `Set.PluginManifest()` → `Config.Plugins`; after `Open`, `Set.Configure(KernelDeps)` (wires `NetguardAware.SetOnBlock`) and `Set.ConfigureLate(LateDeps)` (channels, board).
3. **Kernel-registered tools** at `Open`: `memory`, `world`, `delegate`, `delegate_await`, `market`. The **voice, image_generate and rerank tools are the host's** (W3.44): the daemon's composition root builds them over its own adapter seams and hands them over in `cfg.Tools`, so they arrive like any other tool.
4. **Per-run dynamic tools** (the runs module's loop-configuration rule): `mergeScriptTools` adds every ACTIVE toolforge script as `forge_<name>` (`forgedTool`, executed through `cfg.ScriptRunner`, capability `code.exec`). `mergeMCPTools` adds live MCP attachments as `mcp_<server>_<tool>` (`bridgedMCPTool`, name sanitized and capped at 64 chars), or one `mcp_<server>` `lazyMCPDispatch` when the server is `Lazy`, honouring per-server `ToolAllow`. Then the agent tool policy, noise policy and allowlist filters apply, then `tool_search` injection.
5. **Description to model**: `buildToolDefs` lints the schemas. Each iteration offers `offeredTools` (minus repeatedly-denied ones), optionally narrowed by the `ToolSelector` (lexical; deferred mode pins `tool_search`). `ToolDef` travels in `CompletionRequest.Tools`, and each provider adapter translates it (`plugins/providers/internal/toolname` sanitizes names). The host-environment preamble also lists the tools in prose (`capabilityBriefing`, `forgeBias`).
6. **Execution**: inside the loop (section 3.5), or shared direct/workflow `RunTool` → `toolexec.Run`. Workflow tool/HTTP/pipeline/canvas calls reach it through `invokeWorkflowTool(ctx, corr, ...)`; parsed outputs and workflow error ports are preserved. Each physical workflow tool attempt appends a ULID to its node/step hint so retries/nested runs cannot reuse an audit identity. Workflow code nodes still call `ScriptRunner` after a separate policy check and await convergence.

### 4.11 Per-agent overrides (agentconfig*.go)
`agentOverrides` maps profile `ConfigOverrides` keys to Config fields: `AGEZT_MODEL`, `AGEZT_MAX_ITER`, `AGEZT_MAX_AUTO_CONTINUE`, `AGEZT_AUTO_CONTINUE_WAIT`, `AGEZT_PARALLEL_TOOLS`, `AGEZT_TOOL_DISCOVERY_MAX`, `AGEZT_CONTEXT_BUDGET`, `AGEZT_OBSERVATION_DELTAS`, `AGEZT_DISABLE_HEURISTIC_BYPASS`. Malformed values are ignored at run time and reported by `agentRuntimeConfigIssues` (used by the reaper's misconfigured-agent scan).

### 4.12 Aux LLM features hosted by the runtime
All of these use `completeAux(ctx, corr, taskType, req)`, the single funnel that fills `CorrelationID` and `TaskType` so governor routing and spend attribution work (LD-5). The direct `cfg.Provider.Complete` call bypasses the agent loop, so there is no `llm.request`/`llm.response`, only governor events.

| Feature | Entry | Task type | Events |
|---|---|---|---|
| Completion verify | `Runner.VerifyCompletion` | `verify` | `assure.verdict` |
| Criteria proof | `ProveTask`/`verifyCriteria` | `verify` | `assure.verdict`, `workboard.task.proved/unproven` |
| Council of Elders | `Council` → the reasoning module (`kernel/modules/reasoning`: `councilRound`, `councilSynthesize`, `councilGrounding` → shared `RunTool(web_search)` with unique search IDs). Reached through the module's **face** (`Kernel.ReasoningService()`) since W3.76v — the daemon holds no `Council` verb. Refusal/failure yields date-only grounding | per seat model | `council.started/brief/convened/opinion/consensus`; correlated policy/tool search audit and approvals |
| Conductor | `Conduct` → the reasoning module (`conductor`: thinker/worker/verifier; verifier may run code via `CodeExecutor.RunScript`), through the module's **face** (`Kernel.ReasoningService()`) since W3.76v | `conductor` | `conductor.started/step/done` |
| Deep research | `Research` → the reasoning module (`research`: plan → `RunTool(web_search)` → `RunTool(browser.read)` → synth → `verifyResearchClaims`), through the module's **face** (`Kernel.ReasoningService()`) since W3.76v | `research` | tool events via toolexec, plus its own |
| Workflows | `RunWorkflow`/`runWorkflowGraph`/`execWorkflowNode`/`TestWorkflowNode`; `DraftWorkflow`/`RefineWorkflow` | `workflow` | `workflow.started/node/completed/failed/drafted/saved/...` |
| Image admission / vision sidecar | `Kernel.AdmitImages` shared by control-plane, REST/OpenAI and channels → `Runner.DescribeImages` (`VisionModel()`; `ErrNoVisionModel`) — the sidecar is the **run engine's** operation and the daemon names the module for it (W3.76ab). Confirm primary vision or caption; empty/failed caption rejects; cancelled context stays cancelled | vision | `capability.rerouted`; correlated `capability.rejected` |
| Elision summary | `makeElidedSummarizer` | — | — |
| Memory distill / forge / shadow eval | `MaybeDistill`, `MaybeForge`, `MaybeShadowEval` (the **run engine's own** operations since W3.76ab), `DistillBrain`, `DistillProfile` | (memory/skill pkgs) | `memory.*`, `skill.*` |

### 4.13 kernel/modules/reasoning — the reasoning module (W3.1)

The Council of Elders, the Conductor and the deep-research harness moved out of `kernel/runtime` into their own module. The module is **stateless**: it holds no provider, no tool registry and no bus. Everything it needs arrives through its ports, so every call it makes keeps the host's policy checks, its audit arc and its spend attribution.

| Layer | Package | What it holds |
|---|---|---|
| vocabulary (L3, `…/api`) | `kernel/modules/reasoning/api` | The **aliases** of the rows (`CouncilMember`, `Opinion`, `CouncilResult`, `ConductorConfig/Step/Exec/Result`, `ResearchOptions/Source/Claim/Report` — the rows themselves live in the contract layer, `kernel/contract/reasoningapi`, since the agent-facing tools that show them are plugins and a plugin may only reach the contract), the pure helpers both sides share (`NormalizeMembers`, `OrPlaceholder`, `Clip`), the module's ports (`Dependencies`) and its surface (`Service`). A module may import another module's **api** package and nothing else (P5), so this is the only door between the module and the host. |
| implementation (L3) | `kernel/modules/reasoning` | `council.go` (deliberation + grounding + chair synthesis), `conductor.go` + `conductor_steps.go` (thinker/worker/verifier, the exec-verification path and the critique fallback), `research.go` + `research_helpers.go` + `research_prompts.go` + `research_verify.go` (plan → gather → fetch → cited synthesis → adversarial verification), `reasoning.go` (the ports and the service). |

Wiring, in one line each:

- The **host** (`kernel/runtime/reasoning.go`) keeps its public names as aliases of the module's vocabulary and holds the module as `api.Service`. It cannot import the module's implementation (L3 → L3 across modules), so it talks to it through the api package only. Since W3.76v the host holds **no verb per operation**: the daemon's `Council`, `Conduct` and `Research` forwarders are gone, and the host hands over the module's **face** (`ReasoningService`) instead — the application layer and the plugin bind that.
- The **ports** (`api.Dependencies`): `Complete` (the host's aux-completion funnel — every aux call still carries its correlation id and task type), `HasProvider`, `RunTool` (the governed tool invoker — the council's grounding and the research searches/fetches keep their policy checks, approvals and audit arcs), `ToolAvailable`, `Publish` (the host's bus), `Members` (the default panel), `WebSearch`, `CodeExecAvailable` and `RunCode` (the sandboxed code runner, through the host's governed path).
- The **composition root** (`cmd/agezt/main_toolinvoker.go: openAppKernel`) builds the service over the host's ports and injects it with `SetReasoning`. The primary kernel and every tenant kernel go through the same function, so both are wired.

Behaviour is unchanged: the same error texts ("council: question required", "research: no provider configured", …), the same event subjects and kinds (`council.<corr>`, `conductor.<corr>`), the same token budgets, the same audit arcs and the same wire JSON. The one string that moved is the refusal for a daemon that holds no module: it was the host's private guard ("runtime: reasoning module not wired"), and it is now the **contract's row** (`reasoningapi.ErrNoService` — "reasoning: the reasoning capability is not available on this daemon"), raised by the layer that asks (the applications) — because the daemon holds no reasoning verb to raise it with.

---

### 4.14 kernel/modules/agents — the agents module's reaper (W3.9)

The reaper — the read-only DETECTION half of the fleet's health scan — moved out of `kernel/runtime` into the agents module. The module holds **no kernel of its own**: it has no journal, no roster, no artifact index and no provider. Everything it reads arrives through its ports, so every fact it judges is the host's own fact.

| Layer | Package | What it holds |
|---|---|---|
| vocabulary (L3, `…/api`) | `kernel/modules/agents/api` | The finding rows (`ReaperAgent`, `DegradedAgent`, `MisconfiguredAgent`, `RetryPressureAgent`, `RoutingPressureAgent`, `RoutingForcedAgent` with the three phase names kept as aliases, `RoutingUnstableAgent`, `ReaperReport` + `Empty()`), the rows the host and the module share (`ConfigIssue`, `Binding`), the module's ports (`ReaperPorts`) and its surface (`ReaperScanner`). A module may import another module's **api** package and nothing else (P5), so this is the only door between the module and the host. |
| implementation (L3) | `kernel/modules/agents/reaper` | `reaper.go` (the scan: dead agents, degraded agents, misconfigured agents, stale artifacts), `reaper_health.go` (the health classification: degraded, misconfigured, the trigger bindings and the hierarchy references), `reaper_routing.go` (the routing and retry pressure + their env knobs), `reaper_probation.go` (the forced-chain probation, the exhausted and the unstable chains), `reaper_helpers.go` (the pure payload helpers). |

Wiring, in one line each:

- The **host** (`kernel/runtime/reaper.go`) keeps its public names as aliases of the module's vocabulary and holds the module as `api.ReaperScanner`. It cannot import the module's implementation (L3 → L3 across modules), so it talks to it through the api package only.
- The **ports** (`api.ReaperPorts`): `Journal` (the durable journal — the scan reads the task, retry, provider-fallback and doctor events from it), `Profiles` (the fleet), `RuntimeConfigIssues` (the host's own runtime-override validation — the doctor and the reaper cannot disagree about what is valid), `StaleArtifacts` (the artifact index), `TaskModelChain` (the governor's live routing), `Schedules` and `Standing` (the trigger bindings).
- The **composition root** (`cmd/agezt/main_toolinvoker.go: openAppKernel`) builds the scanner over the host's ports and injects it with `SetReaperScanner`. The primary kernel and every tenant kernel go through the same function, so both are wired.

Behaviour is unchanged: the same findings, the same rows, the same wire JSON and the same env knobs (`AGEZT_ROUTING_PRESSURE_THRESHOLD/WINDOW`, `AGEZT_RETRY_PRESSURE_THRESHOLD/WINDOW`, `AGEZT_ROUTING_FORCE_PROBATION`, `AGEZT_ROUTING_UNSTABLE_THRESHOLD/WINDOW`). A kernel whose composition root forgot the wiring answers with an **empty report** — the module is injected, not built inside the runtime — so the daemon's wiring is covered by a permanent test in `cmd/agezt`.

---

## 5. Run events emitted (this area)

Subjects for loop events are `agent.<actor>.<suffix>`, with actor `agent-<corr>` (root) or `subagent-<childCorr>`. Every event carries `CorrelationID`. Ephemeral events use `bus.PublishStreaming` (not journaled).

| Kind | Emitter | Subject suffix | Payload fields |
|---|---|---|---|
| `task.received` | `agent.Run`, heuristic bypass | `.task` | `intent`, `images`, `agent`, `wake_source`, `wake_reason`, `schedule_id`, `standing_id`, `standing_name`, `trigger_subject`, `parent_correlation` (absent when empty) |
| `task.continued` | `agent.Run` | `.task` | `attempt`, `of`, `iters_so_far` |
| `task.completed` | `agent.Run`, bypass | `.task` | `iters`, `chars`, `stopped` (stop reason or `heuristic_bypass`), `answer` (≤8192 runes) |
| `task.failed` | `agent.Run` defer | `.task` | `error`, `reason` (`panic`/`max_iters`/`cost_budget`/`canceled`/`timeout`/`error`) |
| `run.steered` | `agent.Run` | `.steer` | `iter`, `directive`, `mode` (`steer`/`note`) |
| `context.compacted` | `agent.Run` | `.context` | `elided`, `reclaimed_chars`, `context_chars_before`, `context_chars_after`, `budget`, `skill_rescued_count`, `skill_rescued_chars` |
| `llm.request` | `agent.Run` | `.llm` | `iter`, `messages`, `model`, `tools`, `context_chars`, `context_by_role`, `tool_discovery`, `tools_before_discovery` |
| `llm.token` / `llm.reasoning` (ephemeral) | `callProvider` | `.llm` | `iter`, `text` |
| `llm.restarted` (ephemeral: the answer starts over, drop the text shown since the last `llm.request`) | `callProvider` | `.llm` | `iter` |
| `llm.response` | `agent.Run` | `.llm` | `iter`, `stop_reason`, `usage`, `text_chars`, `reasoning_chars`, `tool_calls` |
| `policy.decision` | `gateToolCalls` (`.policy`); `toolexec.Run` (subject `policy`, 8 fields) | `.policy` | `tool, call_id, capability, allow, reason, would_ask, hard_denied, effect_class, affected_resources, epistemic_action, epistemic_reason, epistemic_signals, epistemic_confidence, failure_matches, weighted_failures, schema_hash, input_shape, temporal_sensitive, novel_tool, untrusted_observation, observation_sources, directive_like, directive_matches` |
| `tool.invoked` | gate / toolexec | `.tool` | `tool`, `call_id`, `input` |
| `tool.result` | finalize / toolexec | `.tool` | `tool, call_id, output, error, observation_trust, observation_source, directive_like, directive_matches`, plus `raw_ref, output_bytes` (offload), `observation_delta, model_output_bytes, raw_output_bytes`, `memo_hit` |
| `intent.interpreted` | the runs module's publish surface (`publish.IntentInterpreted`) | — | intent `Frame` (hash, canonical intent, ambiguity, …) |
| `intent.confirmation_required` | policyHook | — | frame, regret axes, prompt |
| `policy.auto_approved` | `publishAutoApprove` | `policy.auto_approved` | capability, tool |
| `prompt_injection.warned` | `publishPromptInjectionWarned` | `prompt_injection.warned` | tool, capability, sources, trusted_run |
| `approval.requested/granted/denied/timeout` | `approval.Registry` (see 05) | — | — |
| `subagent.spawned` | the delegation engine's `Prepare` (parent corr) | `agent.subagent-<c>.subagent` | see 4.9 |
| `subagent.completed` | async goroutine (parent corr) | same | `child_correlation`, `ok`, `async`, `error`/`chars` |
| `agent.retry` | `RunWithRetry`, the delegation engine's `Execute` | `agent[.<slug>].retry` | `agent, attempt, next_attempt, max_attempts, reason, error, delay_ms, backoff, base_delay_sec, max_delay_sec, retry_on` / `subagent` |
| `assure.verdict` | `VerifyCompletion`, `verifyCriteria` | `agent.agent-<corr>.assure` | `complete`, `gap`, `criteria` |
| `run.paused/resumed/stepped` | steer ops | `kernel.steer` | `correlation_id` (+ `primitive`, `lease_expires_unix`) |
| `run.intervention` | `InterveneRun` | `kernel.intervention` | `primitive, correlation_id, accepted, applied, state, paused, pending, scope, idempotency_key, reason, lease_expires_unix, directive` |
| `halt` / `resume` | lifecycle | `kernel.halt` / `kernel.resume` | `cancelled_runs`, `reason` |
| `info` | Suspend; resumer | `run.suspending` / `run.resumed` | `suspended_runs`, `reason` / `corr, agent, kind, iter, attempt, seeded` |
| `anomaly.detected` | resume, Close | `run.resume.anomaly`, `run.resume.quarantined`, `kernel.shutdown` | `anomaly`, `severity`, `correlation_id`, `error` |
| `context.selection` | the runs module's prompt service | `context.selection` | `contextselect.Manifest{phase, query, budget_chars, chosen, rejected, summary}`. Phases: `memory`, `world`, `skill`, `failure_analysis` |
| `taste.injected` | the runs module's prompt service | `agent.agent-<corr>.taste` | `count`, `ids`, `scope` |
| `roster.updated` | `CompleteAgentLifecycle` | `roster.<slug>` | `slug, action:"lifecycle_cycle_completed", completed_cycles, max_cycles, run` |
| `scripttool.*`, `mcp.*`, `workflow.*`, `workboard.task.*`, `okr.*`, `standing.*`, `roster.*`, `council.*`, `conductor.*`, `reflection.completed` | the respective kernel methods | — | see the owning docs |

---

## 6. runtime sub-packages

| Package | Files | Status / role |
|---|---|---|
| `modules/runs/runner` | `doc.go`, `api.go` (`KernelAPI`, **23 entries** — the host's capabilities), `runner.go` (`Runner`, `New`, `Run`, **`RunWith` — the real run body**), `runner_lifecycle.go` (`CompleteAgentLifecycle`, `RunAssured`, `MaybeDistill/Forge/ShadowEval`), `runner_retry.go` (`RunWithRetry`, `VerifyCompletion`, `PublishHeuristicBypass`, `DescribeImages`, `ErrNoVisionModel` duplicate), `helpers.go` (`ErrHalted` duplicate, `shadowEvalLimit=2`, `assureVerifyMaxTokens=400`, `visionDescribeMaxTokens=1024`, `buildTranscript`, `deterministicHeuristicBypass`, `shouldRetireAgentAfterComplete`, `resetCompletedCycleTasks`) | Live. Never imports kernel/runtime; reaches the kernel through public wrapper methods (`BuildRunPrompt`, `ResolveRunModel`, …). **W3.76ab**: the run engine's **own** operations left its host port — `PublishHeuristicBypass`, `MaybeDistill`, `MaybeForge`, `MaybeShadowEval`, `RunWith`, `RunWithRetry`, `CompleteAgentLifecycle` and `VerifyCompletion` were eight **round trips** (the engine asked the host, the host asked the engine back), so the port carries **37** entries and the engine calls its own methods. Test: `helpers_test.go`. **W3.76ac**: the module's own **face** (`api.RunnerService` — `RunWith`, `RunWithRetry`, `RunAssured`, `CompleteAgentLifecycle`) is what the daemon hands over; the daemon's five doors over these operations are gone. **W3.76ad**: the engine re-exports **none** of the journal's provenance walks (`Why`, `Causes`, `ParentOf`, `Verify`) — the event log is the host's file, and the engine asks it. **W3.76ae**: the engine no longer asks the host for the **live-run state** (`SetupRunState`, `CleanupRunState`, `DeregisterRunSteer`) — those three entries left the port (**37 → 34**) and the engine drives the module's own state package (`kernel/modules/runs/state`) directly. **W3.76af**: the engine no longer asks the host for the **prompt assembly** (`BuildRunPrompt`, `InjectHostEnvironment`) either — those two entries left the port (**34 → 32**), and the engine holds the module's own prompt service (`kernel/modules/runs/prompt`), the same service the delegation engine holds. **W3.76ag**: the engine no longer asks the host what the run says about itself (`PublishIntentInterpreted`, `PublishContextFailureAnalysis`) either — those two entries left the port (**32 → 30**), and the engine holds the module's own publish surface (`kernel/modules/runs/publish`). **W3.76ah**: the engine no longer asks the host about the run's **ticket** (`ClaimResumeTicket`, `FinalizeResumeTicket`, `ResumeCheckpointFn`) either — those three entries left the port (**30 → 27**), and the engine holds the module's own ticket lifecycle (`kernel/modules/runs/resume`). **W3.76ai**: the engine no longer asks the host about the **retry rules** (`RetryReason`, `AgentRetryable`, `RetryDelay`) either — those three entries left the port (**27 → 24**), and the engine asks the module's own rules (`kernel/modules/runs/retry`), the way the delegation engine always has. **W3.76aj**: the engine no longer asks the host to **fold** the run's tool results either (`FoldRunTools`) — that entry left the port (**24 → 23**), and the engine folds the **event log** itself through the journal the port already carries (`Journal().FoldTools(corr)`, `kernel/journal/fold.go`). |
| `modules/runs/registry` | `registry.go` (`Registry`: `New`, `Lock/Unlock`, `Halted/SetHalted`, `Running`, `Register/Unregister/Cancel`, `Count/IDs/Cancels`, `HaltAll`, `Add/Done/Wait`, `Suspending`) | Live. The runs module's **live-run store** (W3.76d), moved down from the daemon: the live correlations and their cancels, the halt latch, the drain waitgroup and the suspend latch. The lock discipline is the store's — the daemon's compound cleanups hold it across the fan-out, tree, steer and spawn locks, so it is the **outermost** lock. Test: `registry_test.go`. |
| `modules/runs/publish` | `publish.go` (`Publisher`: `New`, `IntentInterpreted`, `ContextFailureAnalysis`; the `Bus`, `Journal` and `Selection` ports, `Dependencies`) | Live. The runs module's **publish surface** (W3.76ag): what a run says about itself — the reading it made of the user's utterance (`intent.interpreted`) and the analysis of what its context selection left out (a `context.selection` manifest with the phase `failure_analysis`). The daemon held two verbs over them (`PublishIntentInterpreted`, `PublishContextFailureAnalysis`) and the run engine — which lives inside this module — asked the host for them: a round trip inside one module. The dependencies are narrow ports, never the host's implementations: the bus the events travel on, the journal the analysis scans and the prompt module's manifest publisher. Test: `publish_test.go`. |
| `modules/runs/state` | `state.go` (`State`: `New`, `SetupRunState`, `CleanupRunState`, `DeregisterRunSteer`, `RegisterSteer`/`UnregisterSteer`, `Control`, `BroadcastShutdown`, `ErrHalted`, `Dependencies`, `Delegation`) | Live. The runs module's **live-run state** (W3.76ae): the steering registry (the per-run `*steer.Control` map and its own lock), the per-run registration and cleanup (halted check, duplicate-correlation guard, tenant / auto-approve / run-ceiling decoration, registry register + count, steer creation) and the shutdown broadcast. It reaches the store through the `Registry` port, the delegation engine through the `Delegation` port (it does **not** import the delegation package — no cycle), and it is the **one** owner of `ErrHalted` (`state.ErrHalted` → `runner.ErrHalted` → `runtime.ErrHalted` are aliases of the same value). The daemon keeps only the store handle (`k.registry`) and the module's face. Test: `state_ratchet_test.go`. |
| `modules/runs/lifecycle` | `doc.go`, `api.go` (`Host`: `Suspend/PublishBus`), `manager.go` (`Manager`: `New`, `IsHalted`, `Halt/HaltWith`, `DrainAndHalt`, `CancelRun`, `Resume/ResumeWith`, `ActiveRuns/ActiveRunIDs`, `NewCorrelation`, `SubjectForRun`) | Live (section 4.6). **Moved from `kernel/runtime/lifecycle` in W3.76d**: the manager holds the module's own registry directly and reaches the daemon only through the two-verb `Host` interface, so the daemon's six public verbs (`Halted/SetHalted/Runs/RunsMu/RunWG/Suspending`) are gone. **W3.76aa**: the manager answers the module's own **PORT** (`api.LifecycleService`) and is nil-receiver safe, and the daemon's nine verbs over it are gone too — the daemon hands over the module's face. Test: `manager_test.go`. |
| `modules/runs/plan` | `plan.go` (`Service`: `New`, `Run`, `LoopRunner`; the `Runner` face, the `Dependencies{Registry, Scheduler, Runner}`) | Live. The runs module's **plan runner** (W3.76ak): the plan's execution and its registration as a live run. The scheduler that executes a plan is the module's family (the architecture gate placed `kernel/scheduler` in the runs module, and **W3.78** moved the package's path into it: `kernel/modules/runs/scheduler`) and the plan's registration is over the module's own live-run **registry** — so the daemon held a second handle to the module's machinery and spoke for it (`RunPlan`, `LoopRunner`). The daemon's two verbs are gone; it hands the module's **FACE** (`api.PlanService` — `Run`, `LoopRunner`) over, and the application binds the plan runner's ports from it. The plan refuses a halted daemon with the module's own sentinel (`state.ErrHalted`) and mints `plan-<ulid>` for an empty id. Test: `plan_test.go`. |
| `modules/runs/scheduler` | `doc.go`, `scheduler.go` (`Executor`, `New`), `nodes.go` (`LoopNode`, `GateNode`), `scheduler_publish.go`, `scheduler_run.go` | Live. The **plan DAG executor** (W3.78): the package's body, names and callers did not move — only its path. The architecture gate had placed `kernel/scheduler` in the runs module long before, so the path was the last thing out of place; a plan is the runs module's own work unit (`kernel/modules/runs/plan`), and this executor is the half that walks the graph. The gate's rule for the old path is gone with it, so the architecture is fail-closed: a package that reappears at `kernel/scheduler` matches no placement rule and the gate says so. |
| `runtime/accessors` | — | **Deleted (W3.40).** It was constructed in Open (`k.accessors = accessors.New(k)`) and read by **nobody**: `*Kernel`'s own `accessors_*.go` methods kept the bodies (they read the fields directly — an Accessor dispatching back through the implicit `KernelAPI` would recurse). 48 functions, a 413-line test file, and **eleven allowlisted edges that bought nothing**: the package was a second, unreachable copy of the read surface, so the kernel's module reach was counted twice. The two copies journalled the same events, so nothing was lost — and the shape test in `submanager_test.go` now pins the kernel's sub-manager set and its accessor surface by name, so a second copy cannot reappear quietly. |
| `runtime/compose` | `doc.go`, `api.go` (`OpenAPI` interface), `stores.go` (intentionally empty) | **Dead**: no importers. Day-20b extraction rolled back; `Open` lives in `runtime/compose.go`. |
| `contract/types` | `doc.go`, `types.go` (`SubAgentLimits`, `PluginInfo`, `CouncilMember`, `Opinion`, `TenantInfo`) | The shared value types (L1 contract). The runtime aliases them (`PluginInfo`, `CouncilMember`, `SubAgentLimits`, `Opinion`) and so does the application layer (`app/council.Member`, `app/council.OpinionRow`, `app/plugins.Registration`, `app/tenants.Row`, `app/system.DelegationStatus`), so the host and the application name the same type. Moved here from `runtime/types` in W2.58; the opinion, tenant and delegation rows joined it in W2.62. |

---

## 7. kernel/runtime file-by-file

Root package, grouped by concern; every non-test file is listed.

**Composition and core**

| File | What it does |
|---|---|
| `doc.go` | Package doc: composition root, one Kernel per process, sub-package split. |
| `lifecycle.go` | Stub (package clause only). |
| `runtime.go` | `Config` (every runtime knob: tools, subagent rails, edict/warden/approvals, memory/world/skill/taste/profile injection, context budget, guards, resume, closures VisionModel/ModelAvailable/CouncilMembers, OnReload) and the `PluginInfo` alias. |
| `runtime_kernel.go` | `Kernel` struct, mutex inventory and lock order. |
| `compose.go` | `Open` (store opening, tool registration, catalog), `DefaultShutdownDrainTimeout`. |
| `compose_close.go` | `Close` (Suspend, Halt, bounded drain, MCP detach, store close), `closeAll`. |
| `runtime_accessors.go` | Simple getters (Journal, Bus, State, Edict, Warden, Approvals, Scheduler, Provider, Memory, AgentGateway, Schedules, Tools), `ErrHalted`. |
| `runtime_lifecycle.go` | The bus door (`PublishBus`) and the runs module's **FACE** (`LifecycleService` — W3.76aa: the daemon's nine verbs over the run lifecycle are gone, and the module's own port carries the operations). The daemon spells **none** of the run engine's own operations (W3.76ab): `DescribeImages`, `MaybeDistill`, `MaybeForge`, `MaybeShadowEval`, `VerifyCompletion` and `PublishHeuristicBypass` are gone — the run engine asks nobody, and the daemon answers for nobody. **W3.76ae**: the run engine's wrappers (`SetupRunState`, `CleanupRunState`, `DeregisterRunSteer`) are gone too — the live-run state is the runs module's own (`kernel/modules/runs/state`), so the daemon holds no verb over it. **W3.76ag**: the run's own publish helpers (`PublishIntentInterpreted`, `PublishContextFailureAnalysis`) are gone as well — what a run says about itself is the module's own (`kernel/modules/runs/publish`). |
| `run_identity.go` | The run **identity**: `NewCorrelation` and `SubjectForRun` — the host's own doors for the id a run carries and the bus subject its events travel on (W3.76aa). The adapters subscribe to a run by its subject, and the run engine asks the host for the id of a run it starts, so these two stay with the daemon even though the module's manager mints the same ids. |
| `accessors.go`, `accessors_ctx.go`, `accessors_misc.go`, `accessors_roster.go`, `accessors_standing.go` | Read/mutate surface: schedule engine, world/forge/market, ctx-derived getters for the run engine (`WakeContext*`, `ImagesFromCtx`, …), `Model/SetModel`, `System/SetSystem` (live, configMu), `Catalog/ReloadCatalog/Reload` (calls `OnReload`), `SubAgentLimits`, roster reads (`RosterGet`, `RosterList`, `AgentImpact`) and the daemon's face over the **standing library**: its FILE (`Standing` — the contract's store port) and the library's FACE (`StandingService`). **W3.76al**: the model's RESOLUTION is gone from this file — `ResolveRunModel` answered "which model, and is it explicit?", but the per-run pick is the run context's own vocabulary, so the rule lives in `kernel/modules/runs/runctx` (`ResolveModel`) and the engine applies it; the daemon keeps only the host's **DEFAULT** (`EffectiveModel(ctx)` — the live default with the agent's own overrides applied). **W3.76ak**: the plan runner's own verbs (`LoopRunner`, `RunPlan`) are gone from this file — the scheduler that executes a plan and the live-run registry that holds the plan's cancel are both the runs module's, so the daemon holds the module's **FACE** (`PlanService` — `api.PlanService`) and registers nothing: not a run, not a plan. **W3.76ah**: the `ResumeCheckpointFn` door is gone from this file — the run's ticket is the module's own, so the snapshot that refreshes it is the module's operation too. The library's **lifecycle is the standing package's** (W3.76x) — the package answers in the contract's names (`AddStanding`, `SetStandingEnabled`, `UpdateStanding`, `RemoveStanding`, `StandingList` — with the `standing.*` events) and the daemon's five verbs are gone. The **roster's** half of the file is the same shape (W3.76y): the roster's FILE (`Roster` — the contract's store port), its read gates (`RosterGet`, `RosterList`), the impact read (`AgentImpact`) and the agents module's FACE (`RosterService`); the roster's lifecycle is the module's — it publishes the `roster.*` events — and the daemon's five verbs (`AddProfile`, `SetProfileEnabled`, `SetProfileRetired`, `UpdateProfile`, `RemoveProfile`) are gone. |
| `toolseams.go` | Aliases `Reranker`, `ImageGen`, `Voice` to the contract's seam rows (`kernel/contract/mediaapi` — W3.44). |
| `taste.go` | `Taste()` (the contract's `tasteapi.Store` port — W3.52) and `Seats()` getters. |
| `world_publisher.go` | The adapter that turns the kernel's bus into the contract's publisher port (W3.54) — it answers with the event's id, which is the graph's provenance. |
| `skill_publisher.go` | The adapter that turns the kernel's bus into the skill contract's publisher port (W3.55) — it answers with the event's id, which is the skill's provenance (`SourceEvent`). |

**Run engine and context**

| File | What it does |
|---|---|
| `runner.go` | The runs module's **FACE** (`RunnerService` — W3.76ac: the daemon's five doors over the run engine's operations are gone, and the module's own port `api.RunnerService` carries them). **W3.76ah**: the `ClaimResumeTicket` / `FinalizeResumeTicket` wrappers are gone — the ticket's lifecycle is the resume module's own (`kernel/modules/runs/resume`), and the engine asks it. **W3.76ai**: the `RetryReason` / `AgentRetryable` / `RetryDelay` wrappers are gone — the retry rules are the runs module's own (`kernel/modules/runs/retry`), and the engine asks them. |
| `runner_lifecycle.go` | `ErrNoVisionModel`. The daemon's own `RunWith` and `CompleteAgentLifecycle` are gone (W3.76ac) — the run engine's body is the module's, and the module answers them. **W3.76ae**: `setupRunState`, `cleanupRunState` (5-mutex release, orphan spawn cancels, `registry.Done`) and `deregisterRunSteer` left the daemon as well — they are the module's own state package's operations now, driven by the run engine itself. |
| `runner_helpers.go` | **Gone in W3.76ai**: the daemon's `retryReason`, `agentRetryable` (default RetryOn `error`,`timeout`) and `retryDelay` forwarded to the runs module's `retry` package — a forwarding desk for rules the module keeps. The rules and their tests live in `kernel/modules/runs/retry`; the elided-summary half had already moved to the module's loop configuration in W3.76g. |
| `runner_delegates.go` | **Gone in W3.76aj**: the file held the daemon's own copy of the **run's tool fold** (`FoldRunTools` — a journal scan for `tool.result`), and the fold is the **journal's** operation: counting one run's tool results is a walk over the event log, so the log answers it (`kernel/journal/fold.go`, `Journal().FoldTools(corr)`). **W3.76ad** had already taken the four provenance walks (`Why`, `Causes`, `ParentOf`, `Verify`) the same way — one family had three spellings. The daemon holds **no** delegate wrapper at all now; the note lives in the daemon's package doc. |
| `loopconfig.go` | **Gone in W3.76g**: the daemon's own assembler for the shared LoopConfig base — the rule is the runs module's (`kernel/modules/runs/loopcfg`). |
| `loopcfg_wiring.go` | The daemon's **wiring** for the runs module's loop configuration. `loopcfgConfig` projects the daemon's effective configuration into the knobs the rule needs (per run: the operator's live edits plus the agent's own overrides), and `loopcfgDeps` wires the live collaborators the rule is built from (the merged tool surface, the tool-phase service, the bus, the policy hook, the noise-policy hook, the artifact port, the model catalog). **W3.77**: the file was `loopcfg_doors.go` and it kept one door — `BuildLoopConfig`, over the module's own rule; the run engine and the delegation engine (both inside the module) hold that service now and ask it, so the door is gone and the daemon only wires it. |
| `agentconfig.go` | `agentOverrides` table, `applyAgentOverrides`, `agentRuntimeConfigIssues`, `effectiveConfig`. **W3.76al**: the private `resolveRunModel` copy is gone — the model's resolution is the run context's own rule (`runctx.ResolveModel`), and the daemon keeps only the host's default (`EffectiveModel`). |
| `agentconfig_helpers.go` | `overrideString/Int/Bool/Duration` setter adapters. |
| `agentconfig_parsers.go` | Raw override lookup and typed parsers. |
| `completeaux.go` | `completeAux`/`CompleteAux`: the aux-completion funnel. |
| `promptinjection.go` | The prompt-injection **MODE** as the daemon's name: `PromptInjectionMode`, `PromptInjectionOn`/`Warn`/`Off`, `ParsePromptInjectionMode` — the platform's rule (W3.74), kept as the daemon's aliases. The run context's own rows moved to the runs module (W3.76c); the mode stayed because the **guard** that reads it is the platform's. |
| `image_admission.go` | Shared image admission and `ImageAdmission{Intent, Images, Caption}`; caption text replaces raw refs before the primary run, while channel artifacts retain the caption. |
| `resume.go` | Resume integration (section 4.8): `ResumeStore`, `WithResumeSeed`, `WithResumeOwned`, `claimResumeTicket`, `buildResumeTicket`, `resumeCheckpointFn`, `finalizeResumeTicket`, `ResumeFinalize`, `Suspend`, `publishResumeAnomaly`. |
| `steer.go` | The daemon's steering DOORS: `PauseRun`, `ResumeRun`, `StepRun`, `SteerRun`, `RunControlState`, `InterveneRun` (each one line, delegating to the runs module's service). **W3.76ae**: `controlFor` is gone — the live steering controls live in the module's own live-run state (`kernel/modules/runs/state`), and the daemon reads them through it. |

**Prompt assembly and context selection**

| File | What it does |
|---|---|
| `modules/runs/prompt` | `doc.go` (the package contract), `config.go` (`Config` snapshot, the three-verb `Host` port, the four store dependencies), `service.go` (`Service`, `Build`, `BuildEnvironment`, `BuildSubagent`, `PublishSelection`), `inject.go` (the five injection helpers), `environment.go` (`injectEnvironment`, `capabilityBriefing`, `forgeBias`, `shellGuidance`, `FirstSentence`), `selection.go` (the three candidate adapters) | Live. The runs module's **prompt assembly** (W3.76e): what a run knows before it starts — the live identity, the operator profile, the taste exemplars, the recalled memory, the resolved world entities, the activated skills — plus the host-environment preamble. **W3.76af**: the daemon keeps **no** door over the assembly — the run engine holds the module's service and asks the module (the same service the delegation engine holds), and the daemon's own use of it is one call: the context-selection manifest. The daemon keeps the three-verb host port. Test: `service_test.go`, `environment_internal_test.go`, `profile_internal_test.go`, `taste_internal_test.go`. |
| `runtime/prompt_host.go` | The daemon's side of the prompt service: the `promptHost` adapter (the live identity, the bus, the clock) and the `promptConfig` snapshot. **W3.76af**: the two doors (`BuildRunPrompt`, `InjectHostEnvironment`) are gone — the run engine asks the module's service, so the daemon holds no verb over the assembly. The file is NOT named `prompt.go` on purpose: the daemon's `prompt.go` was the run context's profile renderer and it moved to the runs module in W3.76c — the ratchet in `runctx_ratchet_test.go` watches that name. |


**Policy and safety**

| File | What it does |
|---|---|
| `policy.go` | `validatedToolCaps`, `capabilityFor`, `policyHook` (section 4.5). The guards' rules are the platform's (W3.74) and the admission rules are the platform's (W3.75): the hook gathers the evidence, asks, and applies what comes back. |
| `policy_helpers.go` | Noise policy denial/notify (`agentNoisePolicyDenial`, `completeAgentNoiseNotify`, state in `state` ns `agent_noise`), `approvalBundle`/`approvalDecisionBundle` (the platform's bundle, asked over the tool map — W3.75), `defaultEffectClass`, `affectedResourcesFromInput`, rollback/confidence defaults. |
| `epistemic.go` | The host's half of the epistemic gate (W3.73): `epistemicGate` asks the platform's rule (`kernel/platform/policy/epistemic`) over three ports — `epistemicScan` (the journal), `epistemicLookup` (the tool map) and the clock. |
| `intent.go` | The daemon's own POLICY publishers: `intent.confirmation_required`, `policy.auto_approved`, `prompt_injection.warned`; `regretAxesPayload`. **W3.76ag**: `intent.interpreted` left this file — the run's own reading is the runs module's (`kernel/modules/runs/publish`). |
| `toolpolicy.go` | `applyAgentNoisePolicyToPromptTools`, `filterTools`, `applyAgentToolPolicy`, `agentToolPolicyDenial`. |

**Tools**

| File | What it does |
|---|---|
| `toolrun.go` | `LookupTool`, `CheckPolicy`, `PublishEvent`, `NotifyNoise` (toolexec interfaces), `RunTool`, private `runToolWithLookup` for runner adapters. |
| `code_execution.go` | The host's code-execution port: the `CodeExecutor` interface and `SetConductorExec` (the injection point the daemon uses, unchanged), plus the invocation-local `code_exec` adapter around the existing `CodeExecutor`/`ScriptRunner`; trusted code.exec capability/effects, shared invoker and unique IDs, actual executor-entry marker for Conductor `Ran`. Does not register/replace a tool or change sandbox/network settings. The reasoning module reaches it through its `RunCode` port, so the run keeps the host's policy checks and audit arc (W3.1). |
| `toolsearch.go` | `tool_search` deferred-catalog tool (`withToolSearch`, lexical scoring; default 8, max 20 results). |
| `scripttool.go` | The daemon's face over the **script-tool forge**: the forge's FILE (the contract's store port `toolforgeapi.HostStore` — W3.45) and the module's FACE (`ForgeRunner`). The **lifecycle** is the extensions module's (W3.76t): the module answers in the contract's names (`DraftScriptTool`, `UpdateScriptTool`, `TestScriptTool`, `RequestToolPromotion`, `PromoteScriptTool`, `QuarantineScriptTool`, `RemoveScriptTool` — with `scripttool.*` events and the `toolforge.promote` approval capability) and the daemon's seven forwarders are gone. `mergeScriptTools` folds the promoted scripts into a run's tool map. |
| `mcptool.go` | The daemon's face over the **MCP registry**: the registry's FILE (the contract's store port `mcpapi.Registry` — the composition root opens it, W3.58), its nil-safe READ GATES (`MCPReader`, `MCPRegistrationCount`) and the module's FACE (`MCPRegistryService`). The **lifecycle** is the extensions module's (W3.71, W3.76w): the module answers in the contract's names (`AddMCPServer`, `SetMCPServerEnabled`, `AttachMCPServer` — through the **injected** `mcpapi.Dialer` / `mcpapi.HTTPDialer` seams, the module's clients, which the kernel may not name; a kernel with no dialer refuses — `DetachMCPServer`, `RemoveMCPServer`, `AttachEnabledMCPServers`, `MCPAttached`, `MCPServers`, `MCPServer`) and the daemon's nine forwarders and readers are gone. `closeMCPConns` asks the module to close every live attachment. |
| `mcptool_bridge.go` | `mcpToolName`, `mergeMCPTools`, `bridgedMCPTool`, `lazyMCPDispatch`. |
| `subagent.go` | `subAgentTool` struct (run/spawn closures). |
| `subagent_tool.go` | `delegate`/`delegate_await` Definition and Invoke, `spawnHandle`, `subAgentPrep`. |
| `subagent_doors.go` | The daemon's fourteen doors for the delegation engine (the roster, the profile model, the live model and identity, the halt latch and its error, the correlation mint, the bus, the journal, the steering registry, the skill forge, the base loop configuration, the child lifecycle), the live policy projection and the child-runner callback. The engine itself is the runs module's (`kernel/modules/runs/delegation`: `prep.go`, `exec.go`, `service.go`, `spend.go`, `tool.go`, `vocabulary.go`, `config.go`, `host.go`, `plan.go`). |
| (moved) | `subagent_exec.go` → the engine's `exec.go` (the child loop plus the retry). |
| (moved) | `subagent_run.go` → the engine's `service.go` (`Run`, `Spawn`, `Await`). |
| (moved) | `subagent_inject.go` → the prompt service's `BuildSubagent` (W3.76e) and the engine's `spend.go` (journal sum of `budget.consumed` over the parent's children via `SpawnLink`/`BudgetCostMicrocents`). |

**Domain features hosted on the Kernel**

| File | What it does |
|---|---|
| `workboard.go` | The daemon's face over the **task board**: the board's FILE (the contract's store port `workboardapi.HostStore` — W3.47), the board's WIRING (`WorkboardDependencies` — the bus, the completion judge, the model, the artifact index, the journal) and the module's FACE (`BoardRunner` / `SetBoardRunner`). The **lifecycle** is the work module's (W3.76s): the module implements the contract's runner port over its own service, and the daemon's sixteen forwarders are gone. |
| `workboard_proof.go` | **Gone with the daemon's forwarders (W3.76s).** The proof CYCLE is the work module's: `kernel/modules/work/workboard/workboard_proof.go` keeps `verifyCriteria`, `parseCriteriaVerdict` and `gatherProofEvidence` (artifacts plus journal seq range under corr), and the module's runner answers the contract's `ProveTask`. |
| `okr.go` | The daemon's face over the **objective library**: the library's FILE (the contract's store port `okrapi.Store` — W3.53), the module's FACE (`Objectives`, the work module's `ObjectiveService`) and the board's completion glue (`recomputeOKRForTask`). The **lifecycle** is the work module's (W3.76r): the daemon's six forwarders over the module's own operations are gone, and the application binds the module directly. |
| `reasoning.go` | The runtime's face of the reasoning module: the `Council`/`Opinion`/`Conductor*`/`Research*` aliases of the module's vocabulary, `SetReasoning` (the composition root injects the module's service), `ReasoningDependencies` (the host's ports: the aux-completion funnel, the governed tool invoker, the event bus, the default panel, the sandboxed code runner) and the module's **FACE** (`ReasoningService` — the port the application layer and the plugin bind). Since W3.76v the file holds **no verb per operation**: the daemon's `Council`, `Conduct` and `Research` forwarders are gone, and the module answers in the contract's names (`reasoningapi.Runner`). The module itself cannot be imported from here — a module may import another module's api package and nothing else (P5) — so the kernel holds it as `api.Service` (W3.1). |
| `workflowrun.go`, `workflowrun_graph.go`, `workflowrun_node.go`, `workflowrun_helpers.go`, `workflowtestnode.go` | Workflow execution: `RunWorkflow` (step cap 256), graph walk, per-node retry/timeout (`execNodeWithReliability`), node kinds (llm, tool, code_exec, pipeline, subflow depth ≤3, conditions/items), `TestWorkflowNode`. |
| `workflowdraft.go` | Workflow copilot `DraftWorkflow`/`RefineWorkflow` (one repair round; returned unsaved), `autoLayoutWorkflow`. |
| `braindistill.go` | `DistillBrain`, `DistillProfile` wrappers over kernel/memory. |
| `reaper.go` | The runtime's face of the agents module's reaper: the `ReaperAgent`/`DegradedAgent`/`MisconfiguredAgent`/`RetryPressureAgent`/`RoutingPressureAgent`/`RoutingForcedAgent`/`RoutingUnstableAgent`/`ReaperReport` aliases of the module's vocabulary, `SetReaperScanner` (the composition root injects the module's scanner), `ReaperPorts` (the host's ports: the journal, the fleet, the runtime-config validation, the artifact index, the governor's live model chains, the trigger bindings) and the delegating `ReaperScan`. The scan itself lives in `kernel/modules/agents/reaper` (W3.9) and the finding rows are declared once, in the module's api package: the three forced phases are one row (`RoutingForcedAgent`, with the three phase names kept as aliases) and every field is always present, so the daemon's scan publishes the findings as they are (W2.63, W3.9). |

Tests (59 files), grouped:
- Loop integration and approvals: `runtime_test.go`, `approval_test.go`, `autoapprove_test.go`.
- Guards and safety: `promptinjection*_test.go`, `capability_guard_test.go`, `policy_capability_internal_test.go`, `toolcaps_test.go`.
- Delegation: `subagent*_test.go` (async, cycle, keyed chain, roster, runcost).
- Lifecycle and resume: `drain_test.go`, `closeall_internal_test.go`, `resume_lifecycle_test.go`, `runtime_steer_test.go`, `steer_internal_test.go`.
- Context: `context_budget_test.go`, `context_selection_test.go`, `environment*_test.go`.
- Workflows: `workflow*_test.go`.
- Features: `reaper`, `epistemic`, `intent`, `tenant`, `world`, `memory`, `skill`, `scripttool`, `mcptool`, `toolsearch`.
- Reasoning (the council, the conductor and the research harness): the module's own tests live in `kernel/modules/reasoning` (the parsers, the verdict/role-brief/code-block parsers and the research helpers). The host-side tests stay here, because they exercise the host's wiring — the governed tool path, the audit arcs and the bus: `council_internal_test.go`, `council_grounding_audit_test.go`, `conductor_internal_test.go`, `code_execution_audit_test.go` and the two `reasoning_wiring*_test.go` helpers that inject the module into a kernel the test opened (W3.1).

---

## 8. kernel/toolexec, kernel/contract/toolregapi, kernel/modules/extensions/toolforge

### kernel/toolexec
- W2.3f adds `platform/tooloutput.Offload`, moving the agent's existing audit representation unchanged: 8 KiB default, byte threshold, full artifact bytes plus preview/ref, inline fallback on nil store/Put failure/empty ref. Three mutations and original source tests preserve the contract. **Fixed W2.3g:** runtime paths use `RunWithOptions` with the runtime store/effective threshold. Every terminal outcome shares the audit representation while caller/hook output stays complete; legacy `Run` retains its signature and inline behavior. Tests: `toolexec/offload_test.go`, runtime `tool_offload_audit_test.go` (four actual paths, configured threshold); seven mutations cover the boundaries.
- W2.3d extracts the existing invocation-only panic firewall to `kernel/platform/toolinvoke.Invoke`. The forwarding helper retains direct-call behavior; the primitive returns the recovered value so agent-loop orchestration can retain its own typed panic classification. Lookup, schema, policy, timeout and journal remain caller responsibilities. Contract tests preserve one call, result/error identity, correlation context and panic text; three mutations fail. This is a foundation, not the complete app pipeline.
- `toolrun.go`: interfaces `ToolLookup`, `PolicyChecker`, `EventPublisher`, `NoiseNotifier`. `Run(ctx, corr, callID, toolName, args, …)`: runtime lookup includes registered + active forge + live MCP tools (registered names win); schema validation; trusted resolved `ToolDef` and tool correlation in the policy context; `CheckPolicy`; mandatory `policy.decision` (8-field payload); allow → mandatory `tool.invoked` → panic-contained invocation → `tool.result`; deny → failed `tool.result` with no invocation/no noise callback. Audit failures before invocation prevent execution; terminal audit failures are reported alongside an invocation error or refusal. Existing unknown-tool/schema rejections remain before policy. Used by direct/workflow tool/HTTP/pipeline/canvas and Council grounding through `(*Kernel).RunTool`; Conductor and workflow code runners use invocation-local adapters through the same `runToolWithLookup` machinery (W2.3c). Tests: `toolrun_test.go`, runtime `workflow_tool_audit_test.go`, control-plane `tool_audit_identity_test.go` (log/stats join within the run and omit latency samples on denial). Agent-loop convergence, output offload and full policy-payload convergence remain W2.3 work.

### kernel/contract/toolregapi
The tool registry, in the **contract layer** (W3.39h). It used to be `kernel/toolreg` (L3, module "runs"), which forced the last `plugin-reach` edge — `plugins/builtintools -> kernel/toolreg` — into the allowlist: the built-in tools are a **plugin**, and a plugin may name the contract layer and nothing else. The move took the registry's rows and its own functions down together, and the edge fell (**ratchet 78 → 77**).
- `toolregapi.go`: package doc (4 lifecycle phases), the pre-Open port `Config` (one verb: `SetScriptRunner`) and the `ScriptRunner` it takes (one verb: `RunScript`).
- `registry.go`: package doc (4 lifecycle phases), `BuildDeps` (BaseDir, WorkspaceRoot, Warden — the contract's `wardenapi.Engine` port, Stderr, Get, AllowAll, NotifyTargets), `KernelDeps` (ForgeRunner — the contract's `toolforgeapi.Runner` port, ConductorExec — a plain closure over the contract's `toolregapi.ScriptRunner`, Bus — the contract's `eventapi.Publisher` port, Artifacts — the contract's `artifactapi.Index` port, Lake, Journal — the contract's `journalapi.Reader` port, BaseDir, Stdout, NetguardPublish, Reasoning — the contract's `reasoningapi.Runner` port, WorkflowRunner — the contract's `workflowapi.Runner` port, WorkboardRunner — the contract's `workboardapi.Runner` port, MCP — the contract's `mcpapi.Runner` port, Standing — the contract's `standingapi.Host` port, AgentLookup — a plain closure, Schedules — the contract's `cadenceapi.Store` port, SkillForge — the contract's `skillapi.Forge` port, SkillBundles — the contract's `skillapi.BundleStore` port), `LateDeps` (ChannelSend, ChannelSendMedia — over the contract's `channelapi.Attachment`, ArtifactBytes — a plain closure over the artifact blob store, Board — the contract's `boardapi.Store` port, BoardNotify), `Built` (Tool, Extra, Desc, Caps, Infos — over the contract's `types.PluginInfo`), `Spec`, `NetguardAware`, the global registry (`Register`, `Names`, `snapshot`; `regMu` RWMutex), `Set`. **The live kernel is no longer a row** (W3.39g): `KernelDeps.K` was the last field whose type a plugin may not name, and it is gone — the three uses it served (the forge's runner, the Verifier's code executor, the artifact bytes) each became a contract port or a plain closure.
- `registry_set.go`: `BuildAll`, `add` (collision and YieldOnConflict), `Tools`, `ApplyPreOpen` (takes the contract's port — the daemon's configuration is wrapped in it by the **composition root**, `cmd/agezt`), `Configure`, `ConfigureLate`, `Descs`, `PluginManifest`, `ToolCapabilities` (skips dropped names), `NetguardGaps` (a registry-driven guard test asserts this is empty).
- `Names()` exists only for the `plugins/builtintools` ratchet test (deadcodecheck allowlist, keyed `kernel/contract/toolregapi/registry.go|Names`). Tests: `registry_test.go`, `close_test.go`, `registry_shape_test.go`.

### kernel/modules/extensions/toolforge
- `doc.go`: lifecycle draft → test → (operator) promote → active `forge_<name>`; quarantine is the kill switch; any code edit demotes to draft and clears the test record.
- `toolforge.go`: `ScriptTool{ID, Name, Description, Language, Code, InputSchema, Status, TestedOK, TestedMS, CreatedMS, UpdatedMS}`; `Status` draft/active/quarantined; `Runner.RunScript(ctx, language, code, inputJSON)`; `Validate` (name `^[a-z][a-z0-9_]{0,39}$`, code ≤128 KiB, desc ≤2 KiB, schema ≤16 KiB); `ErrNotFound`, `ErrUntested`; `safeCall`.
- `toolforge_store.go`: `Store` (single JSON `toolforge/scripttools.json` via `filestore`, mutex) with `Add`, `Update`, `RecordTest`, `Promote` (requires `TestedOK`), `Quarantine`, `Remove`, `Get`, `List`, `Active`, `Count`.
- Tests: `toolforge_test.go`, `r7_proof_test.go`, `coverage_supp_test.go`.

---

## 9. kernel/contextselect, delegation, intent, intervention, planner, reflect

| Package / file | Content |
|---|---|
| `contextselect/doc.go` | Package doc. |
| `contextselect/context.go` | `CandidateLimit=12`, `rejectedLimit=5`, `Candidate` (source, id, score, tokens, hard/soft/risk cost, freshness, confidence, chosen, reason, signals), `Manifest`, `SplitCandidates`, `Summary`, `ChosenIDSet`, `CandidateIDs`, `FailureAnalysisSuspects`. |
| `contextselect/context_adapters.go` | `MemoryCandidates`, `WorldCandidates`, `SkillCandidates` — over the contract's rows (`skillapi.Scored`, `skillapi.Skill` — W3.55). |
| `contextselect/context_scoring.go` | `TokenCost` (~4 chars/token), `Freshness`, `Risk`, skill confidence. |
| `contract/convoapi/convoapi.go` | **The conversation collapse is the contract's** (W3.65; the `kernel/convo` package is deleted). `Turn{Role, Text}` and `TranscriptIntent(turns)`: a lone user turn passes through verbatim; otherwise system/developer guidance goes first, then a `User:`/`Assistant:` transcript. Used by openaiapi, webui and `kernel/app/chat` to fold multi-turn chat into one intent (the loop is single-intent). |
| `delegation/doc.go`, `delegation.go` | `DepthKey`, `SystemPrompt` (used), and `SpawnHandle`, `Prep`, `DefaultSubAgentMaxDepth=8`, `SubAgentTool`, `SubAgentAwaitTool` (**unused duplicates** of runtime's live implementations; different schema field `agent_ref` vs `agent`). |
| `delegation/delegation_context.go` | `DepthFromCtx`, `WithDepth`. |
| `delegation/delegation_helpers.go` | `SpawnLink`, `BudgetCostMicrocents`, `KeyedModelChain`, `AppendUniqueStrings`/`String`, `ValidateSpawnTask`, `FormatDuration`. |
| `intent/intent.go` | `Frame{UserUtteranceHash, CanonicalIntent, Assumptions, ExplicitExclusions, CandidatePlans, HarmfulReading, AmbiguityScore, Underdetermined}`, `Action`, `RegretAxes{Physical, Informational, Social, Identity}` with `Max`/`Sum`. `Interpret` is deterministic keyword heuristics (EN+TR): mutating + broad scope → 0.85, mutating → 0.6, read-only → 0.15, else 0.3; underdetermined at ≥0.6. `RegretForAction` (effect class + keyword haystack). `RequiresConfirmation` (underdetermined && (max≥0.75 or sum≥1.0)). `ConfirmationPrompt`. |
| `intent/context.go` | `WithFrame`, `FrameFromContext`. |
| `intervention/intervention.go` | `Primitive` (halt/abort/redirect/adjust/query), `Request`, `Result`, `Normalize`, `DefaultLease=5m`. Wire contract only. |
| `planner/doc.go` | Single-call DAG planner, node kinds `loop`/`gate`, validation rules. |
| `planner/planner.go` | `TaskType="plan"`, `SystemPrompt`, `Config{Provider, Model, MaxTokens, SystemOverride}`, `DefaultMaxTokens=2048`, `Generate`, `GenerateFromIntent` (sends the intent Frame JSON, not the raw utterance), `Plan`, `Node`, `extractJSONBlock`. |
| `planner/planner_validate.go` | `ValidateJSON`, `parseAndValidate`, `validateDAG` (Kahn topological walk), `validateIntentBoundary` (an underdetermined intent requires a `gate` ancestor before any high-regret `loop` node). |
| `planner/refine.go` | `RefineSystemPrompt`, `Refine` (operator feedback). |
| `planner/cost.go` | `CostEstimate`, `EstimateCost` (3000 in / 1000 out tokens per node), `CostEstimator`, `FormatUSD`. |
| `reflect/reflect.go` | `Engine` (`New(journal, world, bus, Config)`), `Reflect(ctx, corr)` (full-journal fold into `Observations`, `world.Decay`, advisory `Proposals`, never raises autonomy), `Latest`, publishes `reflection.completed`. No own state. |

The planner is used by controlplane/`agt plan` and executes through the scheduler (`RunPlan`, `LoopRunner`). It is not part of the per-run loop.

---

## 10. kernel/contract/assureapi and kernel/contract/proofapi

- `contract/assureapi/assureapi.go`: `DefaultMaxAttempts=3`, `MaxMaxAttempts=10`, `Verdict{Complete, Gap}`, `Attempt`, `Result{Answer, Complete, Attempts, Gap, History}`, `ParseVerdict` (tolerates fences and prose; the kernel treats unparseable output as incomplete). The **rows and the parser** live in the contract layer (W3.31) — the verdict travels with the proof that carries it, and the `workboard` tool is a plugin, so a plugin may name the contract and nothing else.
- `contract/proofapi/proof.go`: `Criterion{Text, Met, Note}`, `Evidence{Corr, Artifacts, JournalFrom, JournalTo}`, `Proof{Verdict, Criteria, Evidence, Attempts, Judge, ProvedMS}`, `Satisfied()` (verdict complete AND all criteria met), `UnmetCount`, `Clone`. Pure data — moved here with `git mv` (W3.31).
- `contract/assureapi/loop.go`: the **loop** — `RunFn`, `VerifyFn`, `Until`: run, then verify against the **original** task; if incomplete, retry with `retryInstruction(task, gap)`. A run or verify error aborts. The loop moved here in **W3.64** and the `modules/work/assure` package was **deleted**: the measurement found it held no store, no file, no bus, no model and no clock — only two closures, a budget and the loop — so it was never a module, and it was the kernel's last edge into one. The rows, the parser and the loop are now in one place, and there is one spelling of each.
- Flow: `RunAssured` → `assureapi.Until` → per attempt `RunWith`/`RunWithRetry` (same corr; `CompleteAgentLifecycle` is idempotent per corr) → `VerifyCompletion` (`completeAux` "verify", 400 max tokens) → `assure.verdict`. Workboard: `ProveTask(ctx, corr, id, answer)` → `gatherProofEvidence` → `verifyCriteria` (falls back to `VerifyCompletion` with no criteria) → `workboard.Prove` → `workboard.task.proved|unproven` → `recomputeOKRForTask`. Tasks without criteria are never gated (default-allow posture).
- Tests: `contract/assureapi/assureapi_test.go`, `contract/assureapi/loop_test.go`, `contract/assureapi/parse_verdict_test.go`, `contract/proofapi/proof_test.go` (moved with the rows), `contract/proofapi/proof_wire_test.go`.

---

## 11. kernel/modules/runs/resume and kernel/meshctx

| File | Content |
|---|---|
| `modules/runs/resume/doc.go` | Why the durable ticket is the runs module's: a rule that owns a store is a module's rule — and, since W3.76ah, why the ticket's LIFECYCLE is the module's too. Imports only the contract rows, the module's own run context and the event spec (+atomicfile), so it never imports kernel/runtime (which imports it) — no cycle. |
| `modules/runs/resume/service.go` | **W3.76ah**: the ticket's lifecycle — `Service` over the `Dependencies{Store, Enabled, Publish, Suspending}` ports: `Claim` (the ownership dance), `Finalize` (the keep/delete rule), `CheckpointFn` (the per-iteration snapshot), `SuspendAll` (the shutdown transition), `Store` (the handle the host's boot resumer enumerates). The store is the module's own; the three ports are the host's config, the host's bus and the module's own suspend latch. |
| `modules/runs/resume/resume.go` | `KindRun/KindAssured/KindRetry`, `StatusActive/StatusSuspended`, `DefaultSnapshotMaxBytes=2 MiB`, `Ticket` (see 4.8), `Store{dir, quarDir, maxBytes, mu}`, `Open` (mkdir `quarantine`, 0700), `Dir`. |
| `modules/runs/resume/resume_helpers.go` | `safeName` (strips `/ \ .. :`), `path` (`<dir>/<corr>.json`), `writeAtomic` (atomicfile 0600). |
| `modules/runs/resume/resume_ops.go` | `Put`/`putLocked` (stamps times; drops messages above cap), `Snapshot` (no-op if the ticket is gone, so a deleted ticket is never resurrected), `Get`, `List`, `Delete`, `MarkSuspendedAll`, `IncrementAttempt`, `Quarantine`. All under `Store.mu`. |
| `modules/runs/resume/rules.go` | The three ticket rules: `CarriesTicket` (scope), `TerminalOutcome` (keep/delete) and `JudgeResumability` (reconstructibility), with the `Disposition`/`Resumability` verdicts. |
| `modules/runs/resume/ticket.go` | `Setting{Set, SourceProfile}` and `Reconstructible`, the `Facts` the **module's** service resolves (W3.76ah), and `Build` — which assembles the ticket and asks `JudgeResumability` for the verdict. |
| `meshctx/meshctx.go` | Cross-node delegation hop guard: `MaxHops=8`, `EnvMaxHops="AGEZT_MESH_MAX_HOPS"` (valid 1..64), `HopHeader="X-Agezt-Mesh-Hop"`, `MaxHopsFromEnv`, `MaxHopsConfig`, and ctx helpers. The REST handler reads the header and refuses above the limit; `remote_run` forwards hop+1. |

---

## 12. Config / env vars touching this area
Read **directly** in scope: `AGEZT_AGENTGW_SOCKET` (the **daemon's** gateway — `cmd/agezt`, W3.67), `AGEZT_MESH_MAX_HOPS` (meshctx), the reaper knobs (4.12/7), and the per-agent override keys (4.11, read from profile `ConfigOverrides`, not the process env).

Everything else reaches `runtime.Config` through `cmd/agezt/internal/daemonconfig` (see 01): `AGEZT_MAX_ITER`, `AGEZT_MAX_AUTO_CONTINUE`, `AGEZT_AUTO_CONTINUE_WAIT`, `AGEZT_PARALLEL_TOOLS`, `AGEZT_TOOL_DISCOVERY_MAX`, `AGEZT_CONTEXT_BUDGET` (`auto`), `AGEZT_ARTIFACT_THRESHOLD`, `AGEZT_OBSERVATION_DELTAS`, `AGEZT_SUBAGENT`, `AGEZT_SUBAGENT_DEPTH` (3), `AGEZT_SUBAGENT_FANOUT`, `AGEZT_SUBAGENT_SPEND_CAP`, `AGEZT_SUBAGENT_MAX_TOTAL` (48 derived), `AGEZT_RESUME` (default on), `AGEZT_RESUME_MAX_ATTEMPTS` (boot resumer), `AGEZT_USER_PROFILE`, `AGEZT_TASTE_INJECT`, `AGEZT_COUNCIL_WEBSEARCH`, `AGEZT_ALLOW_ALL` (Edict unknown-allow), and the prompt-injection mode.

---

## 13. Extension points

- **Add a tool**: implement `toolapi.Tool`; set `ToolDef.Capability` (multi-axis via `Field`/`ByValue`, with a safe fallback `Name`) and `ToolDef.Effect`; set `Result.ObservationTrust=untrusted` for external-world content. Register a `toolregapi.Spec` in `plugins/builtintools` (and update its ratchet test). Add `NetguardAware` if it makes outbound connections. If the capability is new, add it to Edict (see 05); an undeclared or unknown capability is default-denied.
- **Add a provider**: implement `llm.Provider` (optionally `StreamingProvider`; must return the same response). Honour `Params`, `JSONMode`, `ProviderOptions[family]`. Never read the Governor-only hints. See 08.
- **Add a per-run knob**: add a field to `runtime.Config`, thread it in the daemon's projection of the effective configuration (`loopcfgConfig` in `kernel/runtime/loopcfg_wiring.go` — shared by root and sub-agent; never only in `RunWith`), and if it is per-agent tunable, add an `agentOverrides` row. New `AGEZT_*` read in cmd/agezt must be listed in controlplane `configEnvVars`.
- **Add a run-context value**: add a `ctxKey` constant plus `WithX`/`XFromCtx` in the runs module's `runctx` package (`kernel/modules/runs/runctx`, W3.76c — the daemon holds no context key of its own for the run's dispatch). If resume must reconstruct it, add it to `resume.Facts`/`resume.Build`, otherwise mark the ticket `Resumable=false`, and handle it in the boot resumer.
- **Add a policy guard**: implement it in `policyHook` after the Edict decision, set `guardRaised` so auto-approve cannot satisfy it, and add fields to `contract/policyapi.PolicyVerdict` and `platform/toolaudit.PolicyDecisionPayload` if they must be audited (both loop and direct paths use that renderer).
- **Add an aux LLM feature**: call `k.completeAux(ctx, corr, "<taskType>", req)`, never `cfg.Provider.Complete` directly, so spend is attributed.
- **Steering primitive**: extend `kernel/modules/runs/intervention.Primitive` and the switch in the runs module's `steer.Service.Intervene`. Effects must apply via `steer.Control` at the iteration boundary.
- **Context injection layer**: add an `injectX` in the runs module's `inject.go`, call it in the module's `Build` (and in `BuildSubagent` for children), and publish a `contextselect.Manifest`.

---

## 14. Gotchas / invariants / surprises

1. **Lock order** `registry lock < configMu < the live-run state's own lock` is load-bearing; `-race` tests guard it. `setupRunState` takes the live-run state's own lock inside the registry's lock — **W3.76ae** moved that lock (the daemon's `steersMu`) into the runs module's state package together with the steering map it guards. The delegation engine's own lock is a **leaf** (W3.76f): the engine never calls back into the daemon while holding it. (The MCP attachments' lock left the daemon together with the attachments in W3.71.)
2. **One corr, one live run** (M480). Re-running under the same corr is only legal sequentially (RunAssured / RunWithRetry / resumer).
3. **Stale comments in the runner.** `runner/doc.go`, `runner.go`'s `Runner` doc, the daemon's `runner.go` file comment and `compose.go` say "the 260-line RunWith body stays on *Kernel". It does not: the full body is `runner.Runner.RunWith`. `spawnHandle`'s comment says "Guarded by k.mu"; the actual lock is `spawnsMu`.
4. **Dead or duplicate code:**
   - `kernel/runtime/compose` has no importers.
   - ✅ **Removed (W3.40):** `kernel/runtime/accessors` was constructed but never called (`k.accessors` had zero uses) and `*Kernel` re-implemented the same standing/roster mutators. The package is deleted: it was a second, unreachable copy of the read surface, and it carried **eleven allowlisted edges** that bought nothing — the kernel's module reach was counted twice. `submanager_test.go` now pins the kernel's sub-manager set and its accessor surface by name.
   - `kernel/delegation`'s `SubAgentTool`, `SubAgentAwaitTool`, `SpawnHandle`, `Prep`, `DefaultSubAgentMaxDepth=8` are unused duplicates of runtime's live versions, with a divergent schema (`agent_ref`).
   - `ErrHalted` and `ErrNoVisionModel` are each defined twice with different identities (runtime and runner); the wrapper translates via `errors.Is` for `ErrNoVisionModel` only.
5. ✅ **Fixed: `tool_search` capability.** The tool declares `CapIntrospect`, so the policy knows it (`loopcfg/search_capability_test.go`).
6. **Resume vs overrides (fixed W2.2b).** Profile model/system settings carry their source slug and are reconstructed via `WithAgentProfile` on boot. Explicit `WithSystem`/`WithModel` replace both value and source, so even an explicit value identical to the profile remains non-resumable until tickets record overrides. `WithTools` (including an empty list) is also non-resumable. A change of identity cannot reuse another profile's provenance. Trust/cost/time ceilings are still captured and restored; the durable attempt increment precedes dispatch. Approvals are re-asked, not persisted.
7. **Policy audit gaps on side paths.**
   - ✅ **Fixed W2.3a:** `invokeWorkflowTool` uses shared `RunTool` for tool/HTTP/pipeline/canvas calls, with correlated policy/invoked/result audit on allow, deny, invocation error and reported error. Approval identity and per-call capability axes come from the resolved context/definition. Workflow **code** nodes joined through their runner adapter in W2.3c below.
   - ✅ **Fixed W2.3b:** Council `councilSearch` invokes `web_search` through shared `RunTool`, respecting explicit capability/profile/trust restrictions and approval before search or panel execution. One search grounds the panel; failure, refusal, malformed output or panic leaves only the date and never injects a failed brief. Disabled/missing tools remain no-ops. Search audit IDs are unique even under a reused run correlation.
   - ✅ **Fixed W2.3c:** Conductor verifier and workflow code nodes adapt their existing runners into the same invoker. Code.exec/profile/ceiling restrictions, correlated approval and mandatory preflight audit apply; denial reports `Ran=false` and a false live execution flag, failing verification without LLM fallback. Errors, reported failures and panics produce terminal audit. Canvas/retries/error ports use the same route; unique IDs prevent attempt collisions. Regression: `code_execution_audit_test.go`, including unavailable audit and unchanged input/output semantics.
   - ✅ **Fixed W2.3a:** direct denials emit failed terminal results, direct lookup includes active forge/MCP, policy sees resolved tool metadata, and audit failures cannot silently permit execution. The invoker catches tool panics and reports terminal audit-write errors; its call primitive moved to `platform/toolinvoke` in W2.3d.
   - ✅ **Fixed W2.3e:** actual agent-loop panic/cancel turns settle every admitted terminal result before task failure; per-call contexts are released and the shared platform primitive retains typed panic classification. Sequential panic prevents later effects, with `not_executed` results; parallel dispatch/order stay intact. Terminal hook/model work is suppressed. Audit errors retain terminal causes and later writes are attempted. Tool-log/stats expose skipped results without execution latency. Regressions: `tool_terminal_audit_test.go`, `tool_terminal_audit_internal_test.go`, `tool_audit_identity_test.go`; twelve mutations guard the boundaries. Admission/policy/memo and result formatting still belong to the loop pending app convergence.
8. **Performance hot spots.**
   - `epistemicGate` → `matchHistoricalToolOutcomes` does a full `journal.Range` on every gated tool call, even with `EpistemicEscalation` off (the signals are always computed and journaled).
   - the **journal's** fold of one run's tool results (`Journal().FoldTools`, **W3.76aj**), the runs module's context failure analysis (`publish.ContextFailureAnalysis`), the delegation engine's spend walk and `reflect.observe` also scan the whole journal.
9. **HITL is serialized per turn.** Approvals happen in the sequential gate phase, so a parallel fan-out waits for every approval before any call executes.
10. **The cost cap is post-call** (overshoot ≤ 1 call). Sub-agent spend is checked only at spawn time, from the journal.
11. **Sync sub-agents are not in the run registry.** `CancelRun(childCorr)` returns false for them; they die with the parent ctx. Async children are registered and cancellable, and are cancelled when the root run's cleanup runs.
12. **Steering is boundary-only.** A run wedged in a long tool call (or an approval wait) does not see pause or steer until that returns. Halt and cancel do interrupt via ctx.
13. **Model output vs journal.** The model always gets the full tool output. Only the journaled `tool.result` is slimmed (artifact `raw_ref`) and the journaled answer capped at 8192 runes. Untrusted outputs are wrapped for the model but journaled raw.
14. **`Close` does not close `configCenter`** (it is in Open's failure-unwind `closers`, but not in `closeAll`).
15. **Heuristic bypass** emits `task.received` without the wake/agent provenance fields that `agent.Run` adds, and skips policy, memory and lifecycle except `CompleteAgentLifecycle`.
16. **`governor.SetCatalog` is process-global**: two Kernels in one process (multi-tenant) share it.
17. **The agentgw listener goroutine** uses `context.Background()` and is not tied to `Close` cancellation; it relies on `gw.Close()`. It is the **daemon's** goroutine, not the runtime's (W3.67): the gateway is an adapter, the daemon owns it, and the daemon closes it **before** the kernel — the audit flush needs the journal open.
18. **Guard tests to know:**
    - The `toolregapi` NetguardGaps test and the builtintools ratchet (`Names`).
    - `-race` lock-order tests (`drain_test`, `runtime_steer_test`).
    - Panic-firewall tests (`agent/panic_test.go`, `subagent_*`).
    - `prompt-injection*_test` (window decay, auto-approve not satisfying guards).
    - `resume_lifecycle_test` (Suspend before cancel keeps the ticket), `resume_profile_internal_test` (profile provenance vs explicit overrides), `cmd/agezt/resume_profile_test` (actual interrupted run → reopened stores → boot resumer, durable attempts, saved ceilings, quarantine rails), and `controlplane/run_resume_profile_test` (direct-agent defaults stay reconstructible).
