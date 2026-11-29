# 22 — Current State (measured, 2026-11-29)

> **What this document is:** the answer to *"where does AGEZT stand?"*, written against the
> **tree as it is on 2026-11-29** — `main` at `71c59032` (the merge of the **W5.48** slice,
> PR #1033), which is the tree described in [§8](#8-the-hardening-batch-slice-w548).
>
> **What it is not:** a plan. The plan is [21-migration-roadmap.md](21-migration-roadmap.md); the
> *intent* is [20-target-architecture.md](20-target-architecture.md); the per-slice handoff is
> [NEXT.md](NEXT.md). This document says what is **true now**, with a number and a command for
> every claim, so the next reader does not have to re-derive it.
>
> **Measurement method (one definition, used everywhere below).** Production = tracked `.go` files
> excluding `*_test.go`, taken from `git ls-files '*.go'`; lines are physical lines with blank
> lines included (`[System.IO.File]::ReadAllLines(f).Count`). Method counts (exported methods,
> operations, routes, request rows) are measured by **calling the thing**, not by grepping it:
> the AST for methods, `controlplane.AppOperationSchemas()` for operations,
> `opapi.ConsoleRoutes()` for routes, `opapi.RequestRows` for rows. The scratch programs used are
> listed in [§9](#9-how-to-re-measure-this-document); they live in `.temp_files/`, which the go
> tool ignores.

---

## 1. The gate state — everything the repo measures is green

| Gate | Command | Result |
|---|---|---|
| Build | `go build ./...` | **exit 0** |
| Vet | `go vet ./...` | **exit 0** |
| Tests | `go test ./...` | **exit 0**, no failing package |
| Format | `gofmt -l` over tracked files | **clean** |
| Architecture ratchet | `go run ./tools/archcheck` | `OK: 348 packages placed; 0 allowlisted import violations and 0 allowlisted call sites remain (ratchet)` |
| Request bodies behind doors | `go run ./tools/bodydoor` | `OK: 22 request-body read(s), every one behind a door (7 declared exception(s))` |
| Structure document | `go run ./tools/structure-md -check -out .project/STRUCTURE.generated` | **exit 0** |
| Doc claims | `go run ./tools/docclaimscheck -base origin/main` | `OK: no deliverable is added or edited on this branch` |
| Dead code | `go run ./tools/deadcodecheck` | `OK: no unexpected dead code; 33 public SDK findings and 4 cross-package test seams allowlisted` |
| Dependencies | `go run ./tools/depscheck` | `OK: 24 core dependencies, all justified.` |
| SDK catalogue | `go run ./tools/sdkgen -check` | **exit 0** |
| Docs index | `go run ./tools/docsindex` | `OK: the documentation index agrees with the docs/ tree.` |

**The two ratchets are at zero and both allowlists are empty** — `tools/archcheck/allowlist.txt`
and `tools/archcheck/calls-allowlist.txt` hold nothing but their header comments. This is the
program's central structural claim, and it is met:

- the **import** ratchet reached zero at **W5.4bd** (the last edge, `selfrepair → runtime`);
- the **forbidden-call** ratchet reached zero earlier: `exec` 0, `http-client` 0, `raw-write` 0 —
  so no `exec.Command`, no bare `http.Client{}` and no raw `os.WriteFile`/`os.Create` exist outside
  their owning platform packages.

---

## 2. Where the program stands

| Wave | Subject | State |
|---|---|---|
| **W0** | Guardrails and the P0 defects | ✅ complete — W0.1–W0.5, all marked |
| **W1** | Contracts and platform foundations | ✅ **9 of 10** rows marked. The open one is **W1.6b** (the journal sidecar index), deferred **on measurement** — the journal is still scan-only (`kernel/journal/doc.go`: *"There is no index: every read is a sequential scan"*) |
| **W2** | Application layer and single ingress | ⚠️ **284 of 289** rows marked. The real open one is **W2.2** — *"re-point all 10 entry points"* onto `app/runs.Start`; see [§5.5](#55-the-daemon-is-still-105-verbs-and-self-repair-still-reaches-it). The other four unmarked rows are section headers and one `? local` delivery marker |
| **W3** | Dissolve the kernel into modules | ✅ **122 of 122** rows marked — but its **stated exit is not met**: *"kernel/runtime and kernel/controlplane (handlers) no longer exist; no type has more than 60 methods."* `kernel/runtime` still holds **52 files / 105 verbs**, and one type is still over 60 |
| **W4** | Autonomy, channels, config | ❌ **not started** — **0 of 5** rows marked. W4.1–W4.3 are the three missing L3 modules (`triggers`, `pulse`, `channels`); W4.4 (email DKIM/SPF) and W4.5 (self-update signing) are the two open defects |
| **W5** | Generated surfaces and cleanup | ✅ **110 of 111** rows marked, through **W5.47**. The one unmarked row is the **W5.2 parent row** — its three sub-rows (W5.2a, W5.2b, W5.2c) are all done |

**W5 did not end; it continued** as a series of "one family, one request row" slices. The slice that
follows W5.47 is **not** a new wave: it is the next family in the same series, and the remaining
families are enumerated in [NEXT.md](NEXT.md#what-the-next-slice-should-do).

### 2.1 The headline numbers

| Quantity | 2026-10-02 baseline | **2026-11-29 today** |
|---|---|---|
| archcheck import violations | 200 (88 plugin-reach · 70 cross-module · 34 adapter-bypass · 8 upward) | **0** |
| Forbidden-call sites (exec / http-client / raw-write) | 85 (13 / 58 / 14) | **0 / 0 / 0** |
| `runtime.Kernel` public verbs | 284 | **105 exported** (134 methods in total) |
| `controlplane.Server` methods | 437 | **5 exported** (120 methods in total) |
| Types with more than 60 exported methods | 2 (the two god objects) | **1** (`runtime.Kernel` at 105) |
| Largest package (production files) | `controlplane` 204, `runtime` 81 | `controlplane` **101**, `runtime` **52** |
| Hand-written route→op tables | 198 webui routes, 321 ops in 28 register functions | **0** — 203 console routes and 324 typed operations are **derived** |
| Typed operations served | — | **324** + 1 native command (`whoami`) |
| Contract request rows | — | **140** |
| Hand-written input schemas in the app layer | — | **60** |
| Repo size | 208k prod lines / 168k test lines | **254,362** prod lines (1,845 files) / **309,518** test lines (2,045 files) |

---

## 3. The scorecard, measured

This is [20-target-architecture.md §8](20-target-architecture.md#8-what-done-looks-like-measurable-exit-criteria)
with the "Today" column measured. **Met** / **not met** is the honest verdict.

| Metric | Target | **Measured 2026-11-29** | Verdict |
|---|---|---|---|
| archcheck violations | 0 | **0** (348 packages placed) | ✅ **met** |
| Forbidden call sites outside their L2 home | 0 | **0** (exec 0, http-client 0, raw-write 0) | ✅ **met** |
| No type > 60 methods | ≤ 60 | **1 type over**: `runtime.Kernel` at **105 exported** (134 total). Next largest: `webui.Server` 56, `governor.Governor` 53 | ❌ **not met** |
| Largest Go package | ≤ 40 files | `controlplane` **101**, `runtime` **52** | ❌ **not met** |
| Run entry points outside `modules/runs` | 1 | **14 call sites in 7 paths**; only `kernel/app/runs/ports.go` is the target shape — the rest are `cmd/agezt` (composition root, 10 sites) and `kernel/modules/agents/selfrepair` (2 sites) | ❌ **not met** |
| Hand-maintained route/op/SDK tables | 0 | **0** — 203 console routes derived from the op registry, 21 console-native endpoints, 324 typed operations built by 95 per-family `Operations()` builders, 4 SDKs generated from `kernel/contract/restapiapi` | ✅ **met** |
| Event kinds without schema / never emitted | 0 / 0 | **0 ad-hoc / 0 dead / 0 reserved** (`TestKindRegistryIsClosed`); per-kind payload schemas **not built** | ✅ **met** (partly — payload schemas outstanding) |
| Journal full scans on hot paths | 0 (index) | **still scan-only** — W1.6b deferred on measurement (`journal.Open` 323 ms, `Range` 78 ms on a 3.8 MB dev journal) | ❌ **not met** (deferred, measured) |
| Registry-time validation | all, at boot + test | Operations, tools and kinds validate at registration; **channels and settings** do not yet validate against a schema at boot | ⚠️ **partial** |
| Findings register items open | 0 | [00-README §9](00-README.md#9-verified-findings-register) holds **78 rows, 41 without a ✅ marker** — but the register is a 2026-10-02 snapshot and each open row's true state now lives in the slice that closed it | ⚠️ **stale, not re-audited** |

---

## 4. What is structurally done

These are the achievements, measured — not intentions.

1. **The layer stack is enforced, not described.** `tools/archcheck` places **348 packages** and
   the import ratchet is at **zero**. A module may not name another module's internals, an adapter
   may not bypass the app layer, a plugin may not reach into the kernel, and a contract package may
   import only the standard library and other contracts.

2. **The god objects are shrunken.** `runtime.Kernel` fell from 284 verbs to **105**, and a ratchet
   (`kernel/runtime/dead_surface_ratchet_test.go`) holds the ceiling at 105 so the surface cannot
   grow back. `controlplane.Server` fell from 437 methods to **5 exported** — the control plane is
   now a transport that frames the protocol and answers one native command (`whoami`); everything
   else is an app operation.

3. **The operation pipeline is the only way in.** **324 typed operations** are registered by
   **95 per-family builders** under `kernel/app/*`; each op declares its authz level, its tenancy,
   its input and output types, and the schema is **derived from the Go type** when no explicit
   schema is given (`kernel/app/operation.go`). Dispatch is authn → authz → tenant → validate →
   audit → handler.

4. **The contract owns the request rows.** **140 rows** in `kernel/contract/opapi/requests.go` are
   the single declaration of a request shape; the registry derives the schema from the row, the app
   layer decodes it, and the console builds its arguments from it. **60** hand-written input
   schemas remain in the app layer — that is the *remaining* work of this kind, not a solved
   problem.

5. **The browser is bound to the daemon, not to a hand-written mirror.** 203 console routes are
   derived from the registry; the browser's payload types are generated (358 interfaces + 143
   aliases), and the frontend's module boundaries are lint-enforced with an **empty** debt ledger.

6. **The SDKs are generated and the fixtures are server-produced.** Go/Python/TypeScript/Rust
   clients come from one catalogue (`kernel/contract/restapiapi`); golden fixtures are recorded
   from the daemon's own handlers and consumed by every SDK's test suite.

7. **The kernel's feature logic has moved out.** The features that lived inside `kernel/runtime` now
   live in their modules: `modules/reasoning` (council, conductor, research), `modules/runs` (the
   loop, the run engine, delegation, steering, resume, plans), `modules/agents/reaper`,
   `modules/work` (workboard, OKR, proof), `modules/workflows`, `modules/knowledge` (memory, taste,
   world model). What remains in `kernel/runtime` is the **host** — the ports, the wiring and the
   105 verbs the layers above call — not the feature logic.

---

## 5. What is **not** done — the honest list

These are the gaps between the tree and [20-target-architecture.md](20-target-architecture.md).
They are ordered by how much they cost, not by effort.

### 5.1 The L5 adapter layer was never created

The target stack says L5 is `adapters/*`. **`kernel/adapters/` does not exist.** The eight inbound
transports are still top-level packages: `kernel/controlplane` (101 prod files), `kernel/webui`
(24), `kernel/agentgw` (15), `kernel/openaiapi` (12), `kernel/restapi` (11), `kernel/acp` (4),
`kernel/webhook` (3), `kernel/tunnel` (3). `tools/archcheck/layers.json` already declares the
`kernel/adapters/...` rule, so **the rule currently matches nothing**.

This is a **path and ownership** move, not a rewrite: the transports are already transport-shaped.
It is the largest remaining *structural* item, and it is also the one that makes the §3 "largest
package ≤ 40 files" target reachable for `controlplane`.

### 5.2 The L2 platform layer is only partly built

`kernel/platform` holds **16 package directories** (18 packages) / 39 production files / 3,839
lines. These target packages do **not** exist yet:

| Target | Still lives at |
|---|---|
| `platform/eventlog` | `kernel/journal`, `kernel/bus`, `kernel/event` |
| `platform/modelgw` | `kernel/governor` |
| `platform/config` + `platform/secrets` | `kernel/settings`, `kernel/configcenter`, `kernel/creds` |
| `platform/tenancy` | `kernel/tenant` |
| `platform/httpx` | `kernel/httpserver`, `kernel/auth`, `kernel/streamlimit` |
| `platform/extension` | `kernel/modules/extensions/plugin` + `plugins/sdk` |

`platform/filestore` (W1.3), `platform/netout` (W1.4) and `platform/sandbox` (W1.5) **are**
built and are in their target home. `platform/policy` exists but is **only partly** there: the Edict
engine is still `kernel/edict` (9 prod files) and approvals are still `kernel/approval` (4), in
memory.

### 5.3 Seven L3 modules were never created

`kernel/modules` holds **11 modules / 50 packages**, 276 production files / 39,129 lines. The
modules are `agents`, `artifacts`, `board`, `extensions`, `knowledge`, `providers`, `reasoning`,
`runs`, `skills`, `work`, `workflows`. These target modules do **not** exist yet, and their code
still lives at the top level:

| Target module | Still lives at |
|---|---|
| `triggers` | `kernel/cadence` (+`systemtasks`), `kernel/standing` |
| `pulse` | `kernel/pulse`, `kernel/anomaly`, `kernel/alerter` |
| `channels` | `kernel/channel`, `kernel/app/channels`, `kernel/platform/channelwire` |
| `market` | `kernel/market` |
| `system` | `kernel/update`, `kernel/app/system` |
| `media` | `kernel/voicetool`, `kernel/imagetool`, `kernel/reranktool` |
| `health` | `kernel/modules/agents/reaper` (already in a module, under a different name) |

### 5.4 Two L1 contracts were never moved

`contract/event` is still `kernel/event` and `contract/ids` is still `kernel/ulid`. Both are
leaves; the move is a path change with importers to follow.

### 5.5 The daemon is still 105 verbs, and self-repair still reaches it

- `runtime.Kernel` holds **105 exported verbs** — the last measurement of the dissolution was
  105, and the ceiling has not moved since. The target is "no type > 60 methods".
- **Run entry points:** 14 call sites in 7 paths reach `RunWith`/`RunWithRetry`/`RunAssured`
  outside `modules/runs`. Two of them are `kernel/app/runs/ports.go` — the target shape. Ten are
  `cmd/agezt`, the composition root, which may legitimately hold doors it wires. **Two are
  `kernel/modules/agents/selfrepair`**, a module reaching the host directly — the last shape the
  W3 dissolution was meant to close.
- **This is roadmap row W2.2**, and it is still unmarked: *"re-point all 10 entry points" onto
  `app/runs.Start`*. The ten the row names are the `cmd/agezt` sites (`api_engine`,
  `main_cadence`, `main_channels_handler`, `main_standing*`) plus `roster_escalation`,
  `workboard_dispatch`, `selfrepair_wake_agent` and the control plane's `server_handle_run`. Some
  of those have since moved to other doors, but the row's outcome — **one** run ingress — has not
  been reached.

### 5.6 The journal has no index

Deferred on measurement at W1.6b and still true: every journal read is a sequential scan. The
measurement that justified the deferral still holds (≈490 events/day → ≈33 s per full scan at a
year's volume, ≈2 min of boot verification). It becomes worth building when the journal nears
~500k events, not before.

### 5.7 Three rules in the gate itself that can no longer fire

`tools/archcheck/layers.json` carries three rules that match nothing in the tracked tree:

| Rule | Layer | Why it cannot fire |
|---|---|---|
| `kernel/delegation` | 3 | the package no longer exists — it was dissolved into `kernel/modules/runs/delegation` at W3.76f. W3.78 recorded this as debt |
| `kernel/adapters/...` | 5 | `kernel/adapters/` was never created (§5.1) |
| `contract/...` | 7 | `contract/` holds no **tracked** `.go` file — its only Go file, `contract/gen/types.gen.go`, is generated and gitignored |

A rule for a path that cannot exist is a rule that can never fire. The first and third should be
deleted; the second should stay only while the adapter move is pending, and it becomes wrong the
moment the transports move without it.

**What is not stale:** the three `calls` rules (`exec` → `kernel/warden` + `kernel/platform/sandbox/…`,
`http-client` → `kernel/netguard` + `kernel/platform/netout/…`, `raw-write` →
`kernel/platform/filestore/…` + `tools/…` + `kernel/internal/testfixtures`) all name packages that
exist, and their allowlists are empty — every legitimate call site was moved to its declared home.

---

## 6. The layer inventory, measured

Layer = the first matching rule in `tools/archcheck/layers.json`. Production files and lines.

| Layer | Target home | In the target home today | Still outside it |
|---|---|---|---|
| **L0** | `internal/*` | 5 pkgs / 5 files / 558 lines | — |
| **L1** | `kernel/contract/*` | **53 pkgs**, 136 files / 18,830 lines | 5 pkgs, 5 files / 1,520 lines (`kernel/channel`, `kernel/event`, `kernel/ulid`, `kernel/tenantctx`, `kernel/meshctx`) |
| **L2** | `kernel/platform/*` | **18 pkgs**, 39 files / 3,839 lines | 21 pkgs, 186 files / 18,655 lines |
| **L3** | `kernel/modules/*` | **50 pkgs** (11 modules), 276 files / 39,129 lines | 16 pkgs, 122 files / 15,217 lines |
| **L4** | `kernel/app/*` | **66 pkgs**, 317 files / 40,308 lines | — |
| **L5** | `kernel/adapters/*` | **does not exist** | 8 pkgs, 173 files / 15,697 lines |
| **L6** | `plugins/*` | 83 pkgs, 286 files / 44,656 lines | — |
| **L7** | `cmd/*`, `tools/*`, `sdk/` | 26 pkgs, 55,953 lines | — |

(The roll-up counts **351** directories that hold Go files; `tools/archcheck` places **348**
packages. The difference is directories that hold only test files — two of them are
`plugins/channels` and `plugins/tools`.)

**The shape of the remaining work is now clear:** L4 (`kernel/app`) is done and is the largest
layer; L1 is nearly done; **L2, L3 and L5 are the unfinished layers**, and each unfinished layer
is a *relocation* of code that already exists and already passes the gates. The architecture
program's remaining cost is **path and ownership**, not behaviour.

---

## 7. The open work, in order

1. **The 60 hand-written input schemas in the app layer.** The rule is in place; the rows are the
   remaining work. The biggest families are `tools` (5), `audit` (5), `approvals` (4) and `system`
   (4), with **26** further packages holding one to three each.
2. **The L5 adapter layer** — create `kernel/adapters/`, move the eight transports, delete the
   `layers.json` rule for the old paths. This is what makes `controlplane` a ≤ 40-file package.
3. **The remaining L3 modules** — `triggers`, `pulse`, `channels`, `market`, `system`, `media`.
   The first three are roadmap rows **W4.1–W4.3**, and W4 is the one wave that never started.
4. **The remaining L2 platform packages** — `eventlog`, `modelgw`, `config`+`secrets`, `tenancy`,
   `httpx`, `extension`.
5. **The daemon's last 105 verbs**, the **W2.2** single run ingress (14 call sites in 7 paths, two
   of them in a module), and the three `layers.json` rules that can no longer fire
   (`kernel/delegation`, `kernel/adapters/...`, `contract/...`).
6. **The journal index** (W1.6b) — deferred on measurement; re-measure when the journal nears
   ~500k events.
7. **The two open W4 defects** — email DKIM/SPF (W4.4) and self-update signing (W4.5).
8. **The findings register** (§9 of the codemap) — 41 rows still carry no ✅ marker, and the
   register is a 2026-10-02 snapshot. It needs a re-audit against the current tree, not a
   mechanical refresh.

---

## 8. The hardening batch (slice W5.48)

The five fixes that were sitting uncommitted in the tree were landed as
**W5.48** with an evidence document of their own
([368-w548-the-hardening-batch-closes-five-correctness-holes-evidence.md](368-w548-the-hardening-batch-closes-five-correctness-holes-evidence.md)).
They are:

| File | Change |
|---|---|
| `kernel/app/workboard/execution.go` | the retry path passed `context.Background()`; it now continues the caller's context. **Latent in the shipped path** — the one production caller passes `context.Background()` too, so no behaviour changes |
| `kernel/modules/agents/selfrepair/selfrepair_dispatch.go` | a **nil** repair source is now refused with a readable error instead of being called (which panicked, and the panic firewall unwound past the escalation) |
| `kernel/modules/agents/selfrepair/selfrepair_wake_helpers.go` | a **retired** agent is reported as retired before it is reported as paused |
| `kernel/modules/reasoning/conductor_steps.go` | the conductor verifier **fails closed**: a provider outage is no longer a pass, a clean execution is now followed by a model critique, and an execution that never ran is a failure |
| `kernel/modules/reasoning/research.go` | `ResultsPerQuery` is capped at 20 — the only research knob that had no ceiling |

Each change has a test, and each test is **mutation-verified**: seven reverted
mutations, all caught. The **first** mutation run caught only **six** — the
seventh escaped because the fail-closed critique was masking it — and the test
was rewritten to isolate the branch.

The `security-report/sc-auth-session-client-results.md` and
`security-report/sc-injection-results.md` deletions (point-in-time reports) are
part of the same commit.

**Delivery.** The slice was published through **PR #1033** at
`43511eb306afebed221bb2f638b8e9defc1d673b` after all **24** exact-head CI jobs
succeeded (run `46253166022`), and merged as
`71c59032accb82a39e58b3918510b6796adcc1d4`. The **merge tree equals the tested
head** — both are the tree `a504511eb155e681c2a30fde5db809f3207cacbc` — so the
measurements in this document describe the tree that is now on `main`. The PR
arrived on the transport branch `arch/w2-dispatch`, which is now at the merge
commit and ready for the next slice; the slice's own branch
(`arch/w548-hardening`) was deleted after the merge.

---

## 9. How to re-measure this document

| Number | Command |
|---|---|
| gate state | `make check` (or the individual `go run ./tools/...` commands in §1) |
| packages placed, violations | `go run ./tools/archcheck` |
| largest types by method count | AST walk over tracked `*.go` excluding `_test.go`, counting exported methods per receiver type |
| typed operations | `controlplane.AppOperationSchemas()` → `len(...)` |
| console routes / native endpoints | `opapi.ConsoleRoutes()` / `opapi.ConsoleNativeRoutes()` → `len(...)` |
| contract request rows | `opapi.RequestRows` → `len(...)` |
| hand-written input schemas in the app layer | count of `InputSchema:` in tracked non-test `kernel/app/**/*.go` |
| repo size | `git ls-files '*.go'`, split on `_test.go`, `[System.IO.File]::ReadAllLines(f).Count` |

The scratch programs that produced the AST measurements for this document live in `.temp_files/`
(the directory the go tool ignores). They are throwaway instruments; the numbers above are
re-derivable without them.

---

## 10. Where to go next

- **The intent and the target:** [20-target-architecture.md](20-target-architecture.md).
- **The order of work:** [21-migration-roadmap.md](21-migration-roadmap.md).
- **The next slice, in detail:** [NEXT.md](NEXT.md).
- **The per-package map:** [00-README.md](00-README.md) and its area documents `01`–`12`.
- **The per-slice evidence:** `architecture/NNN-wNNN-*-evidence.md`, one file per slice, each with
  its own measurement, its mutations and its ratchets.
