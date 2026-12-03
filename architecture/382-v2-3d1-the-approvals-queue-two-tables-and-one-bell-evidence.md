# V2-3d-1 — Govern, part one: the Approvals queue — two tables and one bell

> The first slice of the Govern section. The human-in-the-loop queue becomes
> **two tables** — what is waiting, with the whole decision context under one row
> expansion, and what was already decided — and the header bell is rewritten
> **once** on a Radix `Popover` and rendered by **both** shells, so the old
> `components/ApprovalsBell.tsx` is gone from the tree.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2
> (C13), §6 (the V2-3d row) and §7 (O10). Siblings:
> [381-v2-3c6b-…](381-v2-3c6b-the-canvas-graph-one-canvas-two-consoles-evidence.md),
> [380-v2-3c6a-…](380-v2-3c6a-the-canvas-panels-on-the-v2-primitives-evidence.md).

---

## 1. What was there

The legacy Govern section is **2,488 nonblank lines** (Policy 777 · Council 545 ·
Overseer 533 · the council store 309 · Approvals 183 · ApprovalsBell 141), which
is more than one reviewable PR — so it is cut **by surface** (O10). This slice is
the Approvals surface.

The legacy Approvals page was **183 nonblank lines** of two card stacks, and the
header bell was a **141-line** hand-positioned panel. Three things were true of
them:

| Piece | What it was |
|---|---|
| the **queue** | a card per waiting request, showing the capability, the tool, the reason and the id |
| the **history** | a second card stack, filtered by `granted` / `denied` |
| the **bell** | `absolute right-0 z-50 mt-2 w-80`, its own outside-click listener, no `aria-haspopup`, no `aria-expanded`, no Escape, no focus restore |

**The page showed four of the nineteen fields the daemon sends** for a waiting
request. It hid who asked, which run it belonged to, what the action would
change, which resources it touches, how it could be undone, how confident the
agent is in its own prediction, how ambiguous the request was, the most plausible
**costly** misreading, the question the daemon wants answered, and the verbatim
input the model passed to the tool. That is the whole decision — and an operator
asked to grant `file.delete` on a capability name and a one-line reason is not
deciding, they are guessing.

**The history was wrong in two ways.** It asked for `/api/approvals_log` with no
`limit` and ignored `next_cursor`, while the daemon's default page is **20 rows**
(`kernel/app/approvals/history.go`) — so *"no granted decisions on record"* could
be true while a hundred sat one page away. And it had **no timeout bucket**: the
daemon journals `granted`, `denied` **and** `timeout`, so a request nobody
answered was invisible in history and, when it did render, was drawn as a denial
the operator never made.

**The rules lived in the bell.** `approvalLabel` and the `PendingApproval` type
were exported from `components/ApprovalsBell.tsx`, and the full page imported both
from there — a feature reaching into a shared component for its vocabulary.
Replacing the bell therefore meant losing the rules, and adding a V2 bell meant
**two** bells.

## 2. The decision this slice carried

### C13 — the queue becomes two tables, and the bell becomes one implementation

The queue is a **table** — request · who · run · effect · asked · expires ·
actions — with **one row expansion** carrying the rest of the decision context,
and a second table for what was already decided. The history is **paged** and a
**timed-out** verdict has a bucket of its own.

The bell is a Radix `Popover`, and because it is a widget **both** shells render
(`components/AppNav.tsx` and `components/v2/shell.tsx`) it is written **once** in
`components/v2/govern/approvals-bell.tsx` and both shells import it. The old
`components/ApprovalsBell.tsx` is deleted with the slice, and `ds.v2.test.ts`
holds the law — *exactly one approvals bell, and both shells render it*.

The derivations and the queue reader moved **up** into `lib/approvals.ts` (R2: the
V2 layer may not import a feature).

### O10 — Govern is cut into three slices, and the bell rides with Approvals

The section's three surfaces fail in three different ways: **Approvals** is a
*decision* surface (a wrong row grants a real action), **Policy** is a *form*
surface (an edict level or a deny rule written wrongly is a permission written
wrongly), and **Oversight** is *app state* (the council store is a live store the
`payloadtypes` ratchet pins by path). A slice that carries a decision and a store
cannot be reviewed for either. The **bell rides with Approvals**, not with the
shell: it is the only approvals surface visible from every view, so migrating the
page and leaving the bell would leave the section half-migrated.

## 3. What this slice built

### 3.1 The shared layer — `src/lib/approvals.ts` (303 nb)

One file, one copy of every rule:

- the **wire types**, narrowed from the generated daemon catalogue
  (`PendingApproval`, `ApprovalHistoryRow`) — a renamed daemon field is a compile
  error instead of a column that silently goes blank. `ApprovalHistoryRow` is a
  **type alias**, not an interface, so it satisfies `useCursorPager`'s
  `Record<string, unknown>` bound;
- the **derivations**: `approvalLabel`, `approvalToolLine`, `approvalHistoryLabel`,
  `approvalStatusTone`, `approvalEffectTone`, `approvalEventMatches`,
  `approvalHistoryRows`, `approvalHistoryCounts`, `approvalCreatedMs`,
  `approvalTimeoutMs`, `approvalExpired`, `approvalQueueCountLabel`,
  `approvalConfidenceLabel`, `approvalAmbiguityLabel`, `approvalCountLabel`;
- the **queue reader** `useApprovalsQueue()` — the 15 s poll and the `approval.*`
  refetch, which the page and the bell each carried a copy of.

Two wire facts are named functions rather than arithmetic at the call site:
`created_unix` / `timeout_unix` are **seconds** (`time.Time.Unix()`) while a
history row's `ts_unix_ms` is **milliseconds**, so the conversion is
`approvalCreatedMs`; and `confidence` / `ambiguity_score` are 0..1 where **0 means
unspecified** (`kernel/approval/approval.go`), so a zero prints nothing rather
than a confident "0%".

### 3.2 The V2 row — `src/components/v2/govern/approvals.tsx` (525 nb)

Two tables. The first is the waiting queue; **Details** expands one row into the
decision context — the question the daemon wants answered, the confidence and
ambiguity percentages, the regret axes, the canonical intent, the costly reading,
the predicted effects, the affected resources, the rollback notes and the verbatim
`prettyJSON(input)`. The second is the decisions on record: `useCursorPager` with
a 50-row page and a **Load older decisions** button, `FilterChips` carrying the
verdict counts, and a `timeout` chip of its own.

An **unread** queue is not an empty one: when the read failed and nothing is
known, the row shows an `ErrorState` and the badge says `unread`, because this is
the queue where a click grants a real action.

### 3.3 The bell — `src/components/v2/govern/approvals-bell.tsx` (176 nb)

A Radix `Popover` with `aria-haspopup="dialog"` and `aria-expanded` on the
trigger, Escape to close and focus restore from the primitive. Two things the
legacy bell did not do:

1. it **swallowed every failure** — a decision that failed left the row in place
   and said nothing, and a queue that could not be read looked exactly like an
   empty one. Both are printed inside the panel now;
2. an **empty** bell navigated to the Approvals page instead of opening. The
   trigger always opens, which answers the question the operator actually asked —
   *"is anything waiting on me?"* — without leaving the page they were reading.

Its accessible name is deliberately not "Approvals": the nav already has a row
with that name, so a full bell announces *"N request(s) awaiting approval"* and
an empty one *"Approvals — nothing is waiting"*.

### 3.4 The legacy page — 183 → **209 nonblank lines**

It keeps its own card layout until V2-4 retires the legacy console. What it no
longer owns is a second implementation of the rules: the label, the tool line, the
history label, the bucket filter and the queue reader all come from
`lib/approvals.ts`. Its own history fetch stays (the legacy page is not a V2
surface), and the sentence it earned — *"The queue could not be read. The count
above is not a real zero."* — is unchanged.

### 3.5 The two shells

`components/AppNav.tsx` and `components/v2/shell.tsx` both import
`ApprovalsBellV2`. `App.tsx` gained the lazy `ApprovalsV2` chunk and the
`v2GovernView` branch. `components/ApprovalsBell.tsx` and its test are **deleted**.

## 4. The gates

### 4.1 The derivations — `src/lib/approvals.test.ts` (22 tests)

The `approvalLabel` tests **moved** here from the deleted
`components/ApprovalsBell.test.tsx`, and the rules the V2 table added came with
them: the tool-difference guard, the history fallback order, the status and effect
tones, the event prefix, the buckets and their counts, the seconds→milliseconds
clock, the expiry, the unspecified zero, the percentage clamp, the badge cap and
the unread queue.

### 4.2 The surfaces — `src/v2approvals.test.tsx` (18 tests)

The V2 row (queue table, decision context, decide, failure, unread queue, empty
queue), the history (chips and counts, empty bucket, paging, event refetch), the
bell (disclosure, approve, failure, empty-open, unread) and — the test that
matters most — **the legacy page renders the same label, the same tool line and
the same history bucket** as the V2 table. Radix needs four jsdom shims
(`scrollIntoView`, `hasPointerCapture`, `releasePointerCapture`, a no-op
`ResizeObserver`); a missing helper must not take the popover down.

The legacy page's own suite (`features/govern/components/Approvals.test.tsx`, 11
tests) was **not** modified and still passes.

### 4.3 The browser — `frontend/e2e/v2-approvals.spec.ts` (5 tests)

Four V2 tests (the row mounts with its two sections; the chips count the verdicts;
the bell is a real disclosure and an empty one still opens; the bell's Open action
reaches the row from anywhere) and one legacy test (the legacy header renders the
**same** bell, and the legacy page keeps its cards).

**What this spec cannot seed, and why that is not a gap.** A pending approval
exists only when a tool call lands on an ask-class capability under
`AskPolicy=AskPrompt`. The e2e daemon runs the offline demo echo provider
(`AGEZT_DEMO_ECHO=1`), which answers with text and never calls a tool
(`cmd/agezt/boot_providerports.go`), so no request can be queued from the harness.
The **queue rows** — the label, the tool line, the effect class, the decision
context, grant and deny — are held by the unit tests; the spec holds everything
that does not depend on a seeded request. This is stated at the top of the spec.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `typecheck` (`tsc --noEmit`) | ✅ |
| `knip` (unused exports and types) | ✅ `{"issues":[]}` |
| `build` → `kernel/webui/dist` | ✅ 2,554 modules |
| the whole unit suite | ✅ **180 files / 1,726 tests** |
| `staticcheck ./...` | ✅ no findings |
| `go run ./tools/docsindex` | ✅ the index agrees with `docs/` |
| `go run ./tools/structure-md -check` | ✅ |

The suite went from **179 files / 1,686 tests** to **180 / 1,726**: the deleted
`ApprovalsBell.test.tsx` took **1** test with it, `lib/approvals.test.ts` brought
**22**, `v2approvals.test.tsx` **18**, and `ds.v2.test.ts` gained **1** (the
one-bell law).

## 5. The proof

### 5.1 The mutation harness — 28 mutations, all caught, run twice

`.temp_files/v2_3d1_mutate.ps1` mutates the slice's own code and asks the gates
whether they noticed. The discipline is the repo's: a mutation counts as **caught**
only when a gate's assertion failed **and** the failing test is the one that owns
the rule; a mutation that did not change the tree is a **BAD-COMMAND**; a broken
module graph is a **BUILDERR**; a runner that collected zero tests is
**NO-TESTS**; anything else — a crash, or a *different* test — is **UNKNOWN** and
is never counted as a catch. **The gate set is the same six files for every
mutation**: narrowing it per mutation would let a mutation "pass" by being run
against the wrong tests.

| # | The mutation | Caught by |
|---|---|---|
| 1 | the reason is no longer trimmed | `approvals.test.ts` — *joins capability and reason, falling back through the available fields* |
| 2 | the label prefers the tool over the capability | `approvals.test.ts` — *names the CAPABILITY when the tool is a different word* |
| 3 | the tool line loses the difference guard | `approvals.test.ts` — *prints the tool only when it says something the capability does not* |
| 4 | the history fallback order is swapped | `approvals.test.ts` — *falls back from the reason to the capability to the tool* |
| 5 | a timeout reads as a denial | `approvals.test.ts` — *reads a timeout as its own thing, not as a denial* |
| 6 | an irreversible action reads neutral | `approvals.test.ts` — *grades an action by how reversible the daemon says it is* |
| 7 | the event prefix loses its dot | `approvals.test.ts` — *matches the approval lifecycle and nothing else* |
| 8 | the `all` bucket is emptied | `approvals.test.ts` — *returns every row for `all`, and only that verdict for a bucket* |
| 9 | the granted counter stops counting | `approvals.test.ts` — *counts each verdict, and counts every row under `all`* |
| 10 | seconds are read as milliseconds | `approvals.test.ts` — *converts the wire's SECONDS to milliseconds* |
| 11 | a zero time is accepted as a deadline | `approvals.test.ts` — *treats a missing or zero time as absent* |
| 12 | the expiry is inverted | `approvals.test.ts` — *knows when the auto-deny deadline has passed* |
| 13 | an unspecified confidence is printed | `approvals.test.ts` — *prints a confidence only when the daemon measured one* |
| 14 | the percentage clamp is dropped | `approvals.test.ts` — *never prints a percentage above a hundred* |
| 15 | the badge cap moves to 999 | `approvals.test.ts` — *collapses a hundred or more so the badge never grows* |
| 16 | an unread queue is called empty | `v2approvals.test.tsx` — *refuses to call an unread queue empty* |
| 17 | the decide payload drops the id | `v2approvals.test.tsx` — *grants through /api/decide and says so* |
| 18 | the costly reading is never drawn | `v2approvals.test.tsx` — *opens the decision context under the row* |
| 19 | the timeout chip is removed | `v2approvals.test.tsx` — *counts the verdicts on the chips and shows a timeout as its own verdict* |
| 20 | the load-older button is removed | `v2approvals.test.tsx` — *asks for the next page when the log has one* |
| 21 | the bell's Approve posts a denial | `v2approvals.test.tsx` — *approves from the bell* |
| 22 | the bell's failure reason is emptied | `v2approvals.test.tsx` — *keeps the row and says why when a decision fails* |
| 23 | the legacy page stops using the shared label | `Approvals.test.tsx` — *shows the pending count and each queued capability* |
| 24 | the legacy page stops using the shared bucket | `Approvals.test.tsx` — *filters history by decision, and says why pending shows nothing* |
| 25 | a V2 surface borrows a legacy primitive | `ds.v2.test.ts` — *borrows no primitive from the legacy layer* |
| 26 | a V2 surface reaches into a feature | `boundaries.test.ts` — *keeps a feature out of another feature…* |
| 27 | the bell names a raw colour | `tokens.v2.test.ts` — *does not add a raw colour literal* |
| 28 | the legacy header is re-pointed at a copy | `ds.v2.test.ts` — *has exactly one approvals bell, and both shells render it* |

**Both runs: 28/28 CAUGHT, with the expected assertion in every case, and the two
runs agree line for line** (56 verdict + caught-by lines each, compared with
`Compare-Object -CaseSensitive`).

**One mutation escaped the first run, and the escape was a hole in the *mutation*,
not in a gate.** The first version of #18 replaced `{a.harmful_interpretation}`
with `{a.harmful_interpretation || ""}` — inside a block that only renders when
the value is **truthy**, so the `|| ""` can never change what is drawn. It was an
**equivalent mutant**: no test could have caught it, because it does not change
behaviour. The mutation was redesigned to invert the guard
(`{!a.harmful_interpretation && (`), which is a real defect — the costly reading
is never drawn — and the harness caught it in the expected test. A mutation that
does not touch the contract it names is not a catch waiting to happen; it is a
lucky escape.

### 5.1.1 The residue scan

`.temp_files/v2_3d1_residue_scan.ps1` is the inverse of the harness: it checks
each mutation's **pair** — the text it adds and the text it removes — in the tree
the harness leaves behind. A plain "the mutated text is present" test is not
enough (the mutated text is often already in the file — mutation 21's added text
*is* the bell's Deny button), and a plain "the original is gone" test is not
enough either (an additive mutation keeps the original). The added text is matched
**literally** and the removed text as a **regex**, because that is how the harness
wrote and matched them.

Run as a pre-flight and a post-flight around each run: **clean before, clean
after, residue 0/28**, every time.

### 5.2 The bundle

The baseline is the **committed `dist` at `3bcd5ec3`** (the merge of V2-3c-6b),
measured with `.temp_files/measure_bundle_3d1.ps1` — raw bytes and gzip over the
whole `dist`. The baseline side was read from a scratch worktree at that commit;
the current side was built from scratch.

| | baseline (`3bcd5ec3`) | this slice | change |
|---|---|---|---|
| dist total | 2,791,281 B | 2,803,671 B | +12,390 B (+0.44 %) |
| dist files | 136 | 135 | −1 |
| initial chunk (raw) | 207,486 B | 212,134 B | +4,648 B |
| initial chunk (gzip) | 65,208 B | 66,718 B | +1,510 B |
| CSS (raw) | 137,343 B | 137,428 B | +85 B |
| CSS (gzip) | 21,344 B | 21,357 B | +13 B |
| the legacy Approvals chunk | 5,209 B | 5,102 B | −107 B |
| the shared approvals chunk | — | 10,139 B | new |

Two things are worth reading out of that table.

The **shared chunk is new** (`approvals-M6P-en00.js`, 10,139 B): the rules, the
queue reader, the V2 row and the bell are now code that more than one lazy surface
reaches, so Rolldown hoisted them. The legacy Approvals chunk got **smaller**
(−107 B) even though its page grew from 183 to 209 nonblank lines — the rules it
used to carry moved out of it.

The **initial chunk grew by 4,648 B** and the dist lost a file, because the V2
`button` primitive is no longer emitted as its own chunk: the bell sits in the
initial graph (both shells render it on every screen) and now imports the V2
`Button` directly, so that chunk was folded into the entry. That is the honest
price of a bell that is a real Radix disclosure on every view — and it is paid
once, not per surface.

### 5.3 The tree

| | before | after |
|---|---|---|
| `features/govern/components/Approvals.tsx` | 183 nb | **209 nb** |
| `components/ApprovalsBell.tsx` | 141 nb | **deleted** |
| `components/ApprovalsBell.test.tsx` | 13 nb | **deleted** |
| `lib/approvals.ts` | — | 303 nb |
| `lib/approvals.test.ts` | — | 222 nb |
| `components/v2/govern/approvals.tsx` | — | 525 nb |
| `components/v2/govern/approvals-bell.tsx` | — | 176 nb |
| `v2approvals.test.tsx` | — | 337 nb |
| `e2e/v2-approvals.spec.ts` | — | 124 nb |
| `App.tsx` | 858 nb | 872 nb |
| `components/AppNav.tsx` | 396 nb | 399 nb |
| `components/v2/shell.tsx` | 376 nb | 378 nb |
| `ds.v2.test.ts` | 315 nb | 341 nb |
| `v2shell.test.tsx` | 322 nb | 324 nb |
| `app/help/system.ts` | 508 nb | 510 nb |

The legacy page **grew** by 26 nonblank lines while losing the rules: it now
imports them, and the import block plus the comments that say why it no longer
owns them cost more than the code it gave up. The moved code came with its
reasons attached — the repo's style is that a file says *why* it is the way it is
— so the V2 files are bigger than the code they replace.

## 6. What did not change

- the **daemon's contract**: the same `/api/approvals`, `/api/approvals_log` and
  `/api/decide`, the same `{id, decision}` payload, the same event kinds
  (`approval.requested|granted|denied|timeout`);
- the **refusal to call an unread queue empty** — it was true of the legacy page
  and it is true of the V2 row and the bell;
- the rule that **a decision which did not land is not a decision**: the row
  stays and the buttons come back;
- the **legacy page's own surface**: it still renders its two card stacks, its own
  history fetch and its own filter chips. Retiring that surface is V2-4's
  business, and this slice did not touch it;
- the **legacy page's own test file** — 11 tests, unmodified, still green;
- the **address**: `#approvals` still means the Approvals row in both consoles.

## 7. What comes next

**V2-3d-2 — Policy.** The edict surface: per-capability trust levels, the
ask-mode, hard-deny rules, the test-a-decision form, the secret-redaction tester
and the policy decision log — with its dialogs written once and opened by the
legacy page too, and the derivations moved up to `lib/policy.ts`. **V2-3d-3 —
Oversight** (Overseer + Council) rides last, because the council store is app
state that the `payloadtypes` ratchet pins by path.
