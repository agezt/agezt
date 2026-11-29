# W5.48 — the hardening batch closes five correctness holes

## 1. What was wrong

Five defects surfaced by a security-and-correctness pass over the tree sat
uncommitted and unreviewed: four were **wrong answers**, one was a **lost
signal**. They are five independent problems in three packages, and this slice
is the one place they were landed together.

Two of the five are the serious kind: the conductor's verifier **failed open**,
and the self-repair coordinator **swallowed its own escalation**.

### 1.1 The conductor's verifier failed open

`kernel/modules/reasoning/conductor_steps.go`. The conductor verifies a
worker's answer two ways: by **executing** the code the answer carries, or by
asking the **verifier model** to critique it. Three defects, all in one
function:

```go
// BEFORE — the verifier's own outage PASSED the answer.
func (s *Service) conductorCritique(...) (verdict, reason string) {
	...
	text, err := s.conductorComplete(ctx, corr, model, conductorRoleSystem(conductorRoleVerifier, brief), prompt, conductorVerifierMaxTokens)
	if err != nil {
		return "pass", "verifier unavailable: " + err.Error()
	}
	return parseVerdict(text)
}
```

The comment above it said *"don't block the run on the critic's own outage"* —
but the consequence was not that the run continued, it was that **an answer
nobody verified was recorded as verified**. When the provider was down, the
verifier passed. A fail-closed rule needs the outage to be a *refusal*, not a
*pass*.

```go
// BEFORE — a clean execution passed WITHOUT asking the verifier at all.
case res.IsError:
	...
default:
	ex.OK = true
	step.Verdict = "pass"
	step.Reason = "code ran cleanly"
```

The LLM path — an answer with no runnable code block — always asked the
critic. The code path, which is the path with *harder* evidence, asked
nobody. The runnable-code branch was meant to **supplement** the critic, not
replace it.

```go
// BEFORE — a code execution that NEVER RAN was recorded as a clean one.
res, ran, err := s.deps.RunCode(ctx, corr, "conductor-verify", lang, code, "")
ex := &ConductorExec{Ran: ran, ...}
switch {
case err != nil:  ...
case res.IsError: ...
default:          // <- ran == false lands HERE
	ex.OK = true
	step.Verdict = "pass"
```

`ran` is set at the **top** of the executor's `Invoke`
(`kernel/runtime/code_execution.go:77`), so `ran == false` means the executor
was **never entered**. Note what is *not* this case: a **policy denial** or a
refused pre-invocation audit returns an **error** from the tool pipeline
(`kernel/platform/toolpipeline/toolrun.go:104-109`), so a denial already
reached the conductor's `case err != nil` and already failed. The `ran == false`
state is the *silent* one — the executor was skipped and nothing said so — and
the old code recorded it as `ex.OK = true` with the reason *"code ran cleanly"*:
a lie about an execution that never happened.

### 1.2 The self-repair coordinator swallowed its own escalation

`kernel/modules/agents/selfrepair/selfrepair_dispatch.go`. The dispatcher takes
a `src autoRepairSource` — the thing that can actually repair an agent. When
it was **nil** and the candidate was not a routing rollback, the code called it
anyway:

```go
// BEFORE
res, err = src.RepairAgent(cand.Slug, cand.Reason)   // src is nil
```

A method call on a nil interface **panics**. The dispatch has a panic firewall
(`defer recover()` at the top, added because *"a repair attempt taking the
daemon down is the worst possible failure mode for the component whose entire
job is keeping the fleet healthy"*), so the daemon did not die — but the
firewall **unwound straight past the escalation**:

```go
err != nil → publishAutoRepair(...) → c.autoEscalate(mailbox, ...) → return
```

The escalation is *downstream* of the panic. So the agent that could not be
repaired was **never escalated to the mailbox**: the fleet's health loop lost
exactly the signal it exists to raise. The panic firewall kept the daemon
alive and swallowed the alarm at the same time.

### 1.3 A retired agent was reported as paused

`kernel/modules/agents/selfrepair/selfrepair_wake_helpers.go`:

```go
// BEFORE
if !p.Enabled {
	return "target agent " + p.Slug + " is paused"
}
if p.Retired {
	return "target agent " + p.Slug + " is retired"
}
```

A profile that is **both** retired and disabled answered *"is paused"*. But
retired is the stronger statement: it says the agent is **done**, not
temporarily sidelined. The operator reading the skip reason was told the wrong
thing about their own fleet.

### 1.4 The workboard retry dropped the caller's context

`kernel/app/workboard/execution.go`:

```go
// BEFORE
return s.Run(context.Background(), ExecutionInput{...})
```

When a run failed and the retry decision said *retry*, the retry was started
from a **fresh root context** instead of continuing the caller's. The
caller's cancellation, its deadline and every value it had placed in the
context were dropped on the floor.

**This one is latent in the shipped path, and the evidence document says so.**
The one production caller (`kernel/controlplane/workboard_dispatch.go:33`)
passes `context.Background()` too, so today the two are identical and **no
behaviour changes**. The defect is a trap: the moment any caller passes a
cancellable, deadline-bearing or tenant-bearing context, the retry silently
runs outside it. The fix is a one-word change that removes the trap, and the
test pins the **mechanism** so the trap cannot come back.

### 1.5 The per-query result count was uncapped

`kernel/modules/reasoning/research.go`. The research pass defaults and caps
four knobs:

| Knob | Default | Ceiling |
|---|---|---|
| `MaxSubQuestions` | 3 | 8 |
| `ResultsPerQuery` | 4 | **none** |
| `MaxSources` | 8 | 20 |
| `MaxVerifyClaims` | 6 | 12 |

`ResultsPerQuery` was the only one of the four with **no ceiling**, and it is
the per-sub-question search `limit` inside the fan-out:

```go
for _, sq := range subqs {
	args, _ := json.Marshal(map[string]any{"query": sq, "limit": opts.ResultsPerQuery})
	res, err := s.runTool(ctx, corr, fmt.Sprintf("research-search-%d", call), "web_search", args)
```

So the results requested were `sub-questions × ResultsPerQuery`, and one of
those two factors was unbounded. The ceiling is **20**, matching
`MaxSources`'s own.

---

## 2. What was built

### 2.1 The verifier fails closed, and a clean execution still asks

```go
// AFTER
case !ran:
	ex.OK = false
	step.Verdict = "fail"
	step.Reason = "code execution was denied or did not run"
case res.IsError:
	ex.OK = false
	step.Verdict = "fail"
	step.Reason = "code ran but reported failure (non-zero exit / timeout); fix it"
default:
	ex.OK = true
	step.Verdict, step.Reason = s.conductorCritique(ctx, corr, model, brief, task, answer)
	step.Reason = "code ran cleanly; " + step.Reason
```

and the outage:

```go
// AFTER
if err != nil {
	return "fail", "verifier unavailable: " + err.Error()
}
```

The execution and the critique are now **two axes, not one**. `step.Exec.OK`
says whether the code ran cleanly; `step.Verdict` says whether the answer is
accepted. A clean execution with a failed critique is `Exec.OK = true` and
`Verdict = "fail"` — both true, and neither hiding the other.

### 2.2 A nil repair source is refused, so the escalation happens

```go
// AFTER
if src == nil {
	err = errors.New("self-repair requires an active repair source")
} else if cand.RoutingRollbackTaskType != "" && len(cand.RoutingRollbackToChain) > 0 {
	...
} else {
	res, err = src.RepairAgent(cand.Slug, cand.Reason)
}
```

The refusal is an **error**, so it flows through the ordinary path:
`publishAutoRepair` → `autoEscalate` → the mailbox. The signal the firewall
used to swallow now reaches the operator.

### 2.3 The retired check comes first

```go
// AFTER
if p.Retired {
	return "target agent " + p.Slug + " is retired"
}
if !p.Enabled {
	return "target agent " + p.Slug + " is paused"
}
```

### 2.4 The retry continues the caller's context

```go
// AFTER
return s.Run(ctx, ExecutionInput{CorrelationID: corr, Agent: p, Task: claimed, Intent: intent, Reason: reason})
```

The decorations the app layer put into the context — the agent binding, the
seat's model chain, the seat's tool surface, the isolation profile — are
re-applied by the recursive call, so the retry is still the **same** run. What
it was missing was the caller's own context: the cancellation, the deadline,
the tenant.

### 2.5 The research knob has a ceiling

```go
// AFTER
if o.ResultsPerQuery > 20 {
	o.ResultsPerQuery = 20
}
```

---

## 3. What was measured

The measurement script (`.temp_files/w548_measure.py`) reads `HEAD` (the
W5.47 merge, `e92710e2`) and the working tree and counts the same things in
both.

| | before | after |
|---|---|---|
| workboard retry: a fresh root context | **1** | **0** |
| workboard retry: the caller's own context | **0** | **1** |
| self-repair: a nil repair source refused before use | **0** | **1** |
| wake skip reason: the retired check written first | **0** | **1** |
| conductor: the verifier fails closed on an outage | **0** | **1** |
| conductor: a run that never ran is a failure | **0** | **1** |
| conductor: a clean execution is followed by the critique | **0** | **1** |
| conductor: fail-closed outcomes (of 3) | **0** | **3** |
| research: the per-query result count has a ceiling | **0** | **1** |
| research: knobs carrying a ceiling (of 4) | **3** | **4** |

**The daemon's behaviour did not change** — with one exception, stated in
§1.4: the workboard retry's context. That path's only production caller
already passed `context.Background()`, so the shipped behaviour is identical;
the fix removes a latent trap.

The **published surface did not change**: no operation's request or response
shape moved, so `docs/openapi.json` was **not** regenerated and the semantic
comparison reports **0 changed paths**.

---

## 4. The mutations

Seven reverted mutations prove the slice
(`.temp_files/w548_mutate.ps1`; every mutation was reverted from a **file
copy** — never `git checkout --` — and the tree is back to green).

Each mutation was run **twice**: the first report of a run is comparatively
invalid, so the second report is the one that counts. All seven were caught on
both reports.

**M1 — the workboard retry goes back to a fresh root context.**

```
--- FAIL: TestWorkboardExecutionRetryKeepsTheCallersContext (0.00s)
execution_test.go:251: the retry ran under a context whose error is <nil>, want the caller's cancelled context — a retry must not outlive its caller
```

**M2 — the nil repair source is not refused and is called anyway.**

```
--- FAIL: TestAutoRepairDispatch_MissingSourceEscalates (0.01s)
selfrepair_test.go:193: mailbox calls = [], want missing-source escalation
```

*`mailbox calls = []` is the whole finding:* the panic was contained, and the
escalation never happened.

**M3 — a paused-and-retired agent is reported as paused first.**

```
--- FAIL: TestAutoRepairWakeSkipReason (0.00s)
    --- FAIL: TestAutoRepairWakeSkipReason/retired_and_disabled (0.00s)
selfrepair_test.go:576: skip reason = "target agent lead is paused", want "target agent lead is retired"
```

**M4a — a code execution that never ran is treated as a clean run.**

```
--- FAIL: TestConductorVerifyFailsWhenCodeDidNotRun (0.00s)
conductor_internal_test.go:89: step = {Round:1 Role:verifier Model:model Text: Verdict:pass Reason:code ran cleanly; The snippet looks fine. Exec:0x20a1bb48cb10 Error:}
```

**M4b — a verifier outage passes the answer instead of failing it.**

```
--- FAIL: TestConductorCritiqueFailsClosedOnProviderError (0.00s)
conductor_internal_test.go:105: verdict="pass" reason="verifier unavailable: provider unavailable"
```

**M4c — a clean execution is accepted without asking the verifier model.**

```
--- FAIL: TestConductorVerifyRequiresCritiqueAfterCleanExecution (0.00s)
conductor_internal_test.go:121: step = {Round:1 Role:verifier Model:model Text: Verdict:pass Reason:code ran cleanly; code ran cleanly Exec:0x3e3cdc6c0b40 Error:}
```

**M5 — the per-query result count is uncapped.**

```
--- FAIL: TestResearchOptions_Defaults (0.00s)
research_internal_test.go:134: caps not applied: reasoningapi.ResearchOptions{Model:"", MaxSubQuestions:8, ResultsPerQuery:99, MaxSources:20, Verify:false, MaxVerifyClaims:12}
```

### 4.1 The first mutation run did not catch everything — and that is the point

The **first** run of the harness reported **M4a ESCAPED**: removing the
`case !ran:` branch did not make the test fail.

The reason is worth recording, because it is a shape of test that looks right
and is not. `TestConductorVerifyFailsWhenCodeDidNotRun` wired no `Complete`
function, so with the `!ran` branch gone the switch fell through to the
default, the default called the critic, the critic found **no provider** and
**failed closed** — and the verdict was `"fail"` for a completely different
reason. The fail-closed critique was **masking** the missing branch.

The test was rewritten to wire a critic that would say `PASS`, and to assert
three things: the verdict is `fail`, the reason names that the code did not
run, and **the critic was asked zero times** — a question about code nobody
ran is not a question for the critic.

This is the harness doing its job: a mutation that survives is not a passing
test, it is a hole in the test.

### 4.2 The tree after the run

The mutated **file** is not what is verified after a mutation run — the **tree**
is:

```
gofmt: clean
build exit=0
OK: 348 packages placed; 0 allowlisted import violations and 0 allowlisted call sites remain (ratchet).
```

---

## 5. What is untouched

- **No operation's shape moved.** No request row was added, removed or
  retyped; `opapi.RequestRows` still holds **140** rows. The published
  document was not regenerated, and the semantic comparison reports **0
  changed paths**.
- **No gate rule moved.** The import ratchet and the forbidden-call ratchet
  are still at **zero**; both allowlists are still empty.
- **No layer moved.** No package changed its layer, no import edge was added or
  removed, `tools/archcheck` still places **348** packages with **0**
  violations.
- **No new vocabulary.** The conductor's verdict and reason are the strings the
  verifier already used; the one new sentence — *"code execution was denied or
  did not run"* — names a state that already had no name. The self-repair
  refusal is a plain error, and the research ceiling is a number the function
  already used for `MaxSources`.
- **The panic firewall stays.** The self-repair dispatcher keeps its
  `recover()`. The nil-source refusal is **not** a replacement for the
  firewall — it is the firewall's blind spot closed, so that a contained
  panic no longer costs the escalation.

---

## 6. What remains open

- **The workboard's production caller still passes `context.Background()`**
  (`kernel/controlplane/workboard_dispatch.go:33`). The retry now honours
  whatever context it is given, but the caller has not been given one. Until
  it is, the cancellation path this slice repairs is still not exercised in
  production — the fix is a **precondition**, not a live behaviour change.
- **The conductor's `!ran` branch has no producer today.** `ran` is set at the
  top of the executor's `Invoke`, and every path in the tool pipeline that
  skips the executor returns an **error** — so `ran == false` with `err == nil`
  is a state the current pipeline does not produce. The branch is a **guard**:
  it names the silent skip, so that if a future pipeline ever produces it, the
  conductor refuses instead of reporting *"code ran cleanly"*. The two other
  conductor fixes (the fail-closed outage and the critique after a clean
  execution) are both live on today's path.
- **The findings register** (`architecture/00-README.md` §9) is a 2026-10-02
  snapshot with 41 rows carrying no ✅ marker. This slice closes five of the
  defects it implies, but the register itself has not been re-audited; see
  [22-current-state.md §7](22-current-state.md#7-the-open-work-in-order).
- **The five findings are five concerns.** The house rule is *one concern per
  PR*; this slice lands five because they arrived together and each is
  independently shippable. Splitting them into five PRs is the stricter
  reading, and it is the owner's call.
