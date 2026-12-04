# V2-3d-2 — Govern, part two: the Policy row — a posture, a deny table that says why, and five shared dialogs

> The second slice of the Govern section. The capability control center opens with a
> **posture sentence** — the level most capabilities sit at, and the ones that break
> it — the hard-deny list becomes a **table** that says *why* a rule it may not remove
> has no button, the decision log is **paged** on the daemon's cursor with every row
> opening the run it came from, and the **five forms** are written once on Radix
> `Dialog` and opened by both consoles.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2
> (C14), §6 (the V2-3d row) and §7 (O10). Siblings:
> [382-v2-3d1-…](382-v2-3d1-the-approvals-queue-two-tables-and-one-bell-evidence.md),
> [381-v2-3c6b-…](381-v2-3c6b-the-canvas-graph-one-canvas-two-consoles-evidence.md).

---

## 1. What was there

The legacy Govern section is **2,488 nonblank lines** (Policy 777 · Council 545 ·
Overseer 533 · the council store 309 · Approvals 183 · ApprovalsBell 141), cut **by
surface** (O10). This slice is the Policy surface: `features/policy/components/page.tsx`
was **766 nonblank lines** (777 with its 11-line shim).

That page owned the trust ladder, the ask mode, the hard-deny list, the decision
verdict, the redaction verdict and the decision log **in one component** — which is
exactly the shape the V2 layer cannot migrate, because the V2 layer may not import a
feature at all (`src/boundaries.test.ts`, R2). A V2 policy surface could not have
reused a single one of those rules.

| Piece | What it was |
|---|---|
| the **trust ladder** | a grid of chips whose only affordance was the level itself |
| the **hard-deny list** | a paragraph of inline spans |
| the **decision log** | a flat list of one-line sentences, with no run to open |
| the **five modals** | one hand-rolled `PolicyModal` — a div with `role="dialog"`, its own Escape listener and its own backdrop click |

Three things were wrong rather than merely ugly.

**A deny rule the console may not remove said nothing.** The daemon ships rules as the
safety floor and only `runtime<N>` rules are removable, so the legacy list drew a
**silent gap** where a control should be — an operator looking at a rule with no
button was not told whether the button was broken or the rule was the floor.

**The log was cut off with no way to see more.** It asked `/api/policy_log` for 40 rows
and **ignored `next_cursor`**, so on a busy daemon the history simply ended.

**Every row carried a `correlation_id` and no way to use it.** A decision is one run,
and the row could not open it.

And one rule was wrong outright: `policyModeTone` read an ask mode it did not know as
**good**, so a policy the console had not read yet looked like an autonomous one.

## 2. The decision this slice carried

### C14 — the row leads with a posture, the deny table says why, and the five forms become one implementation

The rules move **up** first, into `lib/policy.ts`, because that is what makes a V2
surface possible at all. Then the row is rebuilt around them.

The **posture** is one function. `policyPosture` computes the dominant level, the
exceptions that break it and the folded majority **together**, so the sentence and the
rows under it cannot disagree — two derivations would drift, and a sentence that
contradicts its own table is worse than no sentence.

The **hard-deny list** becomes a table whose cell says `shipped by the daemon` where
the button is missing. The **log** is paged on the daemon's cursor, and every row opens
its run.

The **five forms** — ask mode, a capability's trust level, a new deny rule, a dry-run
decision and the redaction probe — move to `components/v2/govern/policy-dialogs.tsx` on
Radix `Dialog` and are opened by **both** the V2 surface and the legacy page. That is
what removes the legacy page's hand-rolled `role="dialog"` and drops its `ds.v2` ledger
entry.

One rule changed **on purpose**: an ask mode the console does not know reads
**neutral**, never green, and an unread one says `unknown`. That is a behaviour change
on the legacy page too, and it is the point.

### O10 — Govern is cut into three slices

Unchanged from V2-3d-1, and this slice is its second third. **Approvals** is a
*decision* surface, **Policy** is a *form* surface (an edict level or a deny rule
written wrongly is a permission written wrongly), **Oversight** is *app state*.

## 3. What this slice built

### 3.1 The shared layer — `src/lib/policy.ts` (333 nb)

One file, one copy of every rule:

- the **vocabulary**: `POLICY_LEVELS`, `POLICY_MODES`, `policyLevelTone`,
  `policyLevelLabel`, `policyLevelShort`, `policyModeTone`, `policyModeLabel`;
- the **posture**: `policyLevelRows` (alphabetical, so the order never moves),
  `policyPosture` (dominant + exceptions + uniform in one pass),
  `policyCapabilityNames`;
- the **deny-rule spec**: `policyDenyRuleValid`, `policyDenyRuleSpec`,
  `policyDenyRemovable`;
- the **three verdicts**: `policyDecisionOutcome`, `policyRedactOutcome`,
  `policyLogVerdict`, plus `policyDeniedByCapability`;
- the **reader** `usePolicyShow()` — `/api/edict_show`, which the legacy page and the V2
  surface both read, so the two cannot disagree about the posture they are showing.

`lib/policy.ts` deliberately does **not** import `@/app/events`: the legacy test file
mocks `@/app/api` with three functions, and `@/app/events` imports a fourth from it.

### 3.2 The shared forms — `src/components/v2/govern/policy-dialogs.tsx` (568 nb)

`DenyAddForm`, `PolicyTestForm` and `RedactionCheckForm` — the three forms the legacy
page exports, now living here and re-exported from it — plus the five Radix dialogs
that wrap them.

The two **fixed** enumerations (the three ask modes, the five trust levels) are Radix
`ToggleGroup`s: a real radiogroup, one tab stop, arrow keys. The **dynamic** name lists
(capability scope, probe capability) stay `aria-pressed` chip grids, because that is
the contract the legacy tests pin. Radix `ToggleGroup` with `type="single"` publishes
`role="radio"` + `aria-checked` and **no** `aria-pressed`
(`@radix-ui/react-toggle-group/dist/index.mjs:155`), so a chip grid cannot be one.

### 3.3 The V2 row — `src/components/v2/govern/policy.tsx` (596 nb)

The posture sentence over a table of the exceptions and a fold of the majority; the
deny table; the counters and the denial breakdown; and the paged decision log whose
rows open their run through `openRun(correlation_id)`.

### 3.4 The legacy page — 766 → **453 nonblank lines** (−313)

It keeps its own card layout until V2-4 retires the legacy console. What it no longer
owns is a second implementation of the rules, a second copy of the forms, or a modal it
wrote by hand: `Policy`, `DenyAddForm`, `PolicyTestForm` and `RedactionCheckForm` are
still exported from it, the last three re-exported from the shared module.

### 3.5 The routing

`App.tsx` gained the lazy `PolicyV2` chunk and the `v2 && active === "policy"` branch
in `v2GovernView`.

## 4. The gates

### 4.1 The derivations — `src/lib/policy.test.ts` (33 tests)

The trust ladder's tones and labels, the ask mode's refusal to call an unknown mode
green, the alphabetical row order, the dominant level, the exception split, the
capability names, the deny-rule spec (blank, trimmed, scoped, removable floor), and the
three verdicts.

### 4.2 The surfaces — `src/v2policy.test.tsx` (19 tests)

The V2 row (posture sentence, uniform fold, the floor reason, remove, a write that does
not land, the unread policy, the ask-mode chip, the unknown mode, the level dialog, the
mode dialog, the deny dialog, the scoped deny, the dry run, the counters and log, the
paging), the **shared forms** (the redaction probe's error path, and the dry-run form's
late-arriving capability list), and — the tests that matter most — **the legacy page and
the V2 surface compute the SAME posture** and **refuse the same deny rule**.

The legacy page's own suite (`features/policy/components/Policy.test.tsx`, 13 tests)
was **not modified** and still passes: the two surfaces render the same components, and
the file that proves it is untouched.

### 4.3 The browser — `frontend/e2e/v2-policy.spec.ts` (9 tests)

Eight V2 tests (the row mounts with its sections; the posture it actually has; the
ask-mode chip never claims a mode it was not told; the mode dialog is a real dialog
Escape closes; the trust-level dialog is a radiogroup Escape closes; the redaction probe
round-trips; a deny rule round-trips through the table and says why the floor stays; the
log pages on the daemon's cursor) and one legacy test (the legacy page keeps its cards
and opens the shared Radix dialogs).

The demo daemon manages **37 capabilities**, all at one level, so the spec sees the
uniform posture rather than an empty state — and the "Change" buttons live inside a
folded Accordion, which is why the trust-level test opens the fold first.

**The trust-level test can skip itself, and it did.** Its condition is narrow and
honest: if there is no visible "Change the trust level of …" control **and** no fold to
open, the daemon governs no capability at all, and the test reports that rather than
failing on an environment problem. Across four runs of this spec it fired **once** — the
run in which the runner's `agt catalog sync --local` did not produce a catalog. The
runner had been swallowing that command's output **and** its exit code, so the failure
was invisible and showed up only as a skip. The runner now prints both, because a
silent environment failure must not be able to hide behind a skip. The rule the test
holds — five levels, exactly one of them checked, Escape closes — is asserted by
`v2policy.test.tsx` as well, and is not dependent on the demo daemon's catalog.

**The redaction probe's fixture was wrong, and CI is what found it.** The first version
sent an `api_key` assignment whose value was a **sixteen-character** `sk-` key, and
the assertion accepted **any** of the three verdicts the probe can give, so the test
passed — over a fixture the daemon does not consider a secret at all.
`redact.MatchedCategories` returns `[]` for it: the
`openai/anthropic-key` rule wants **at least twenty characters after the dash**, and this
one had sixteen. The probe was answering `no match`, and the test was recording that as a
round-trip. The fixture is now a **bare** `sk-` key with twenty-six characters after the
dash, and the assertion demands the **positive** verdict — `would redact` — because both
e2e runners boot the daemon without `AGEZT_REDACT=off`, which is the default, so a live
redactor is always there. A `no match` would now mean the fixture stopped being a secret;
a `redactor OFF` would mean the run could no longer prove anything. Neither is a pass.
That same fixture was also the one thing in the slice the secret scan refused; §5.4.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `typecheck` (`tsc --noEmit`) | ✅ |
| `knip` (unused exports and types) | ✅ `{"issues":[]}` |
| the whole unit suite | ✅ **182 files / 1,778 tests** |
| `staticcheck ./...` | ✅ no findings |
| `build` → `kernel/webui/dist` | ✅ **byte-identical to the committed dist** (138 files, 2,820,938 B, SHA-256 digest unchanged across the rebuild) |
| the browser e2e | ✅ **9/9** (and see §4.3: the trust-level test skips itself when the daemon governs no capability, and did so in two of six runs) |
| `go test ./tools/openapi/` | ✅ added after CI — see §5.4 |
| `gitleaks detect --no-banner --redact -s . -b .gitleaks-baseline` | ✅ **no leaks found**, whole history — added after CI — see §5.4 |

The suite went from **180 files / 1,726 tests** to **182 / 1,778**: `lib/policy.test.ts`
brought **33** and `v2policy.test.tsx` **19**, and nothing else changed count.

## 5. The proof

### 5.1 The mutation harness — 45 mutations, all caught, run twice

`.temp_files/v2_3d2_mutate.ps1` mutates the slice's own code and asks the gates whether
they noticed. A mutation counts as **caught** only when a gate's assertion failed **and**
the failing test is the one that owns the rule; a mutation that did not change the tree
is a **BAD-COMMAND**; a broken module graph is a **BUILDERR**; a runner that collected
zero tests is **NO-TESTS**; anything else — a crash, or a *different* test — is
**UNKNOWN** and is never counted as a catch. **The gate set is the same six files for
every mutation**: narrowing it per mutation would let a mutation "pass" by being run
against the wrong tests. A run that examined nothing is a harness failure, not a pass.

| # | The mutation | Caught by |
|---|---|---|
| 1 | L4 reads neutral | `policy.test.ts` — *reads L4 as good, L0 as bad, and every level in between as one accent* |
| 2 | L0 reads accent | `policy.test.ts` — *reads L4 as good, L0 as bad…* |
| 3 | the label fallback drops the raw level | `policy.test.ts` — *labels a level with both halves, falling back to the raw level* |
| 4 | the short word is the whole label | `policy.test.ts` — *prints the word half of a label, and nothing for a level it does not know* |
| 5 | an unknown ask mode reads green | `policy.test.ts` — *reads an ask mode it does not know as NEUTRAL, never green* |
| 6 | `allow` is not called autonomous | `policy.test.ts` — *calls allow 'autonomous' and says nothing it was not told* |
| 7 | an empty mode is not `unknown` | `policy.test.ts` — *calls allow 'autonomous' and says nothing it was not told* |
| 8 | the capability map is not sorted | `policy.test.ts` — *sorts the capability map alphabetically, so the order never moves* |
| 9 | the dominant level is the least common | `policy.test.ts` — *picks the MOST common level, not the first one it saw* |
| 10 | the exception split is inverted | `policy.test.ts` — *finds the dominant level and splits the rows against it* |
| 11 | the capability names are the levels | `policy.test.ts` — *takes the capability half of each row, in order* |
| 12 | a blank substring is accepted | `policy.test.ts` — *refuses a substring that is empty or only spaces* |
| 13 | the spec does not trim | `policy.test.ts` — *posts a bare, TRIMMED substring when the rule is not scoped* |
| 14 | the spec drops the scope | `policy.test.ts` — *scopes the rule to one capability when a scope is chosen* |
| 15 | the shipped floor is removable | `policy.test.ts` — *refuses the floor the daemon ships, and a rule with no name* |
| 16 | a hard deny does not outrank | `policy.test.ts` — *lets a hard deny outrank everything else* |
| 17 | a deny that requires approval reads as a denial | `policy.test.ts` — *reads a deny that REQUIRES APPROVAL as an ask, not a denial* |
| 18 | `would_ask` is ignored | `policy.test.ts` — *reads a would_ask as an ask even when the decision allows* |
| 19 | the redactor-OFF verdict is gone | `policy.test.ts` — *says the redactor is OFF before it says anything else* |
| 20 | a no-match reads good | `policy.test.ts` — *says a live redactor would redact, or found no match* |
| 21 | a logged allow is not good | `policy.test.ts` — *reads an allowed decision as good* |
| 22 | a hard denial is not separated | `policy.test.ts` — *separates a hard denial from a plain one* |
| 23 | the denial breakdown is unordered | `policy.test.ts` — *orders the capabilities most-denied first, with their counts* |
| 24 | Add is never disabled | `Policy.test.tsx` — *disables Add until a substring is entered* |
| 25 | the deny error is swallowed | `Policy.test.tsx` — *surfaces an error* |
| 26 | Check is never disabled | `Policy.test.tsx` — *disables Check until text is entered* |
| 27 | the dry-run error is swallowed | `Policy.test.tsx` — *surfaces a probe error* |
| 28 | the dry run probes a capability nobody chose | `Policy.test.tsx` — *probes the chosen capability + input and shows an ALLOW verdict with level* |
| 29 | the chip group loses its name | `Policy.test.tsx` — *probes the chosen capability + input…* |
| 30 | the sentence counts the exceptions | `v2policy.test.tsx` — *leads with the posture sentence and the exceptions that break it* |
| 31 | the floor reason is removed | `v2policy.test.tsx` — *explains a deny rule it cannot remove instead of drawing a silent gap* |
| 32 | every rule is removable | `v2policy.test.tsx` — *explains a deny rule it cannot remove instead of drawing a silent gap* |
| 33 | the log never pages | `v2policy.test.tsx` — *pages the decision log with the daemon's cursor* |
| 34 | a row never opens its run | `v2policy.test.tsx` — *shows the counters, the denial breakdown and the decision log* |
| 35 | the legacy page computes a different posture | `v2policy.test.tsx` — *computes the SAME posture on the legacy page and the V2 surface* |
| 36 | the legacy page removes the floor | `v2policy.test.tsx` — *refuses the same deny rule on both surfaces* |
| 37 | the legacy page hand-rolls a dialog | `ds.v2.test.ts` — *does not hand-roll a dialog outside the shared primitives* |
| 38 | the V2 row borrows a legacy primitive | `ds.v2.test.ts` — *borrows no primitive from the legacy layer* |
| 39 | the shared dialogs borrow a legacy primitive | `ds.v2.test.ts` — *borrows no primitive from the legacy layer* |
| 40 | the V2 row reaches into a feature | `boundaries.test.ts` — *keeps a feature out of another feature…* |
| 41 | the V2 row names a raw colour | `tokens.v2.test.ts` — *does not add a raw colour literal* |
| 42 | the V2 row names a legacy flat colour | `tokens.v2.test.ts` — *names no legacy flat colour* |
| 43 | the V2 row hand-rolls an interactive role | `ds.v2.test.ts` — *does not hand-roll an interactive role in the migrated surfaces* |
| 44 | the redaction probe swallows its error | `v2policy.test.tsx` — *drops the previous answer when the probe errors* |
| 45 | the dry-run form never repairs its picker | `v2policy.test.tsx` — *selects a capability when the list arrives after the form mounts* |

**Both runs: 45/45 CAUGHT, with the expected assertion in every case, and the two runs
agree line for line** (91 verdict + caught-by lines each, compared with
`Compare-Object -CaseSensitive`).

### 5.1.1 Three mutations escaped, and each escape was a different kind of thing

This is the part of the harness that earns its cost. The first full run caught 42 of 44
and let **two** through, and a third was found while fixing one of them.

**#44 — a real gap in the tests.** The redaction probe has its **own** catch block, a
second `setErr`/`setResult` pair next to the dry run's, and nothing held it: deleting it
left every gate green. An answer left on screen beside an error is an answer the operator
reads as the current one, so the rule is now asserted —
*`v2policy.test.tsx` — drops the previous answer when the probe errors* — and it covers
both halves of the catch block: the error is shown **and** the answer it replaces is
gone.

**#28 — an equivalent mutant, so the mutation was wrong, not the gate.** The first
version replaced the dry-run form's `useState(capabilities[0] ?? "")` initialiser with
`useState("")`, and it escaped. The reason is in the form: an effect
(`policy-dialogs.tsx:348`) repairs the picker when the capability list arrives after
mount, so the initialiser is restored on the very next commit and **no test could have
caught it** — the mutation did not change behaviour. It was redesigned to break the rule
it was reaching for (the dry run posts a capability the operator did not choose), and the
repair itself became **#45**, with the test that holds it.

**#43 — a defect in a GATE.** This one is the interesting one, and it is in
§5.1.2.

### 5.1.2 The comment stripper was blind to a region of the tree

`ds.v2.test.ts` and `tokens.v2.test.ts` both count through `codeOnly`, which blanked
block comments with `/\/\*[\s\S]*?\*\//g`. A `/*` that sits **inside a string** — a URL
glob such as `` `/api/edict/*` `` — opened a block comment that ran to the next
terminator and blanked the code in between.

In `components/v2/govern/policy.tsx` that was **lines 25–95**: the rest of the header
comment, the **whole import block**, and the constants. Mutation #43 added a hand-rolled
`role="listbox"` inside that region and the interactive-role gate did not see it.

It is not one file. **Twelve** still carry such a region — `policy.tsx` was the
thirteenth, and §5.4 is why it no longer is:

| File | Code lines the old stripper erased |
|---|---|
| `features/agents/components/Roster.tsx` | 112 |
| `lib/markdown.ts` | 30 |
| `features/skills/components/page.tsx` | 26 |
| `components/v2/observe/timeline.tsx` | 11 |
| `features/auth/components/Login.tsx` | 9 |
| `lib/schedules.ts` | 8 |
| `features/market/components/page.tsx` | 6 |
| `lib/standing.ts` | 6 |
| `nav.tsx` | 5 |
| `features/agents/components/roster/form.tsx` | 1 |
| `features/artifacts/components/FileManagerWorkspace.tsx` | 1 |
| `features/channels/components/page.tsx` | 1 |

The fix is one alternation: **string literals are matched first, in the same pass**, so a
`/*` inside a string can never open a comment.

The blast radius was measured before it was applied, not after. Over **311** source
files, the new stripper differed from the old one in **14** at that moment — the thirteen
above plus `components/AgentRepair.tsx`, where the difference is whitespace — and **no
gate count changed anywhere**: not the hand-rolled-dialog ledger, not the native-select
ceiling, not the raw-colour ledger, not the legacy-flat-colour rule. A fix that changed a
ledger would have been a different slice; this one changes none.

Re-measured on the tree that ships, the number is **13** — `policy.tsx` is out of the
list, because the string that opened its region is gone (§5.4) — over the same 311 files,
and **still 0 files whose gate counts change**.

The proof that it works is the mutation that found it: **#43 escaped before the fix and
is caught after it**, by the same test, in the same run.

### 5.1.3 The residue scan

`.temp_files/v2_3d2_residue_scan.ps1` is the inverse of the harness: it checks each
mutation's **pair** — the text it adds and the text it removes — in the tree the harness
leaves behind. A plain "the mutated text is present" test is not enough (the mutated text
is often already in the file), and a plain "the original is gone" test is not enough
either (an additive mutation keeps the original). The added text is matched **literally**
and the removed text as a **regex**, because that is how the harness wrote and matched
them. The table is **parsed out of the harness** rather than copied, so the two cannot
drift.

One mutation adds no text at all — #44 replaces the redaction catch block with `$1`, a
capture-group reference — so its residue is the removed half alone.

Run as a pre-flight and a post-flight around each run: **residue 0/45, every time**, and
the four mutated files carry the **same SHA-256** across every measurement
(`lib/policy.ts` `90AE6C55…`, `policy-dialogs.tsx` `3296F3F1…`, `policy.tsx`
`0279C1B5…`, `page.tsx` `92108F3A…`).

**The whole harness was re-run over the tree that ships.** The two CI findings (§5.4)
changed `policy.tsx`'s header comment, and a recorded hash that no longer describes the
committed file is not evidence. Three runs again — the first discarded, the second and
third compared — **45/45 CAUGHT in each**, the two compared runs agreeing on **91 verdict
lines, line for line**, and four residue scans (before the first run, and after each of
the three) at **0/45** with the tree clean. Only `policy.tsx`'s hash moved, which is
exactly the file the fix touched.

### 5.2 The bundle

The baseline is the **committed `dist` at `2c8d4f28`** (the merge of V2-3d-1), measured
with `.temp_files/measure_bundle_3d2.ps1` — raw bytes and gzip over the whole `dist`. The
baseline side was read from a scratch worktree at that commit; the current side was built
from scratch, and the rebuild is **byte-identical** to the committed tree
(138 files, 2,820,938 B).

The source changed once more after that measurement — `policy.tsx`'s header comment was
rewritten (§5.4) — and the bundle did **not** move: the rebuild is still byte-identical to
the committed `dist`, so no dist commit was needed and `frontend-dist-in-sync` has nothing
to catch. A comment does not survive minification, which is the whole reason a source
change and a bundle change are two separate claims and not one.

| | baseline (`2c8d4f28`) | this slice | change |
|---|---|---|---|
| dist total | 2,803,671 B | 2,820,938 B | +17,267 B (+0.62 %) |
| dist files | 135 | 138 | +3 |
| initial chunk (raw) | 212,134 B | 213,620 B | +1,486 B |
| initial chunk (gzip) | 66,718 B | 67,291 B | +573 B |
| CSS (raw) | 137,428 B | 137,621 B | +193 B |
| the legacy `Policy` chunk | 20,100 B | 9,940 B | **−10,160 B** |
| the V2 `policy` chunk | — | 12,826 B | new |
| the shared `policy-dialogs` chunk | — | 12,537 B | new |
| the shared `filter-chips` chunk | — | 887 B | new |

Three things are worth reading out of that table.

The **legacy chunk lost 10,160 B** — half its size — even though the page it builds is
the same surface. The rules and the five forms moved out of it.

The **shared `policy-dialogs` chunk is a dependency of both** the legacy `Policy` chunk
and the V2 `policy` chunk, which is the bundle-level statement of *one implementation,
two surfaces*. The legacy path costs 9,940 + 12,537 = 22,477 B (+2,377 B over the
baseline's 20,100 B); the V2 path costs 12,826 + 12,537 = 25,363 B.

`filter-chips` is **new as a chunk** (887 B) and is now a dependency of seven lazy
chunks — approvals, autonomy, runs, schedules, standing, workflows and the index
manifest. Rolldown hoisted a module that used to be folded into one of them. The chunk
names in the `index` chunk are in its `__vite__mapDeps` manifest, which is a **lazy
reference, not a static import**: the splitting is preserved.

### 5.3 The tree

| | before | after |
|---|---|---|
| `features/policy/components/page.tsx` | 766 nb | **453 nb** |
| `features/policy/components/Policy.test.tsx` | 135 nb | 135 nb (untouched) |
| `lib/policy.ts` | — | 333 nb |
| `lib/policy.test.ts` | — | 328 nb |
| `components/v2/govern/policy-dialogs.tsx` | — | 568 nb |
| `components/v2/govern/policy.tsx` | — | 597 nb |
| `v2policy.test.tsx` | — | 496 nb |
| `e2e/v2-policy.spec.ts` | — | 204 nb |
| `App.tsx` | 872 nb | 885 nb |
| `ds.v2.test.ts` | 341 nb | 357 nb |
| `tokens.v2.test.ts` | 456 nb | 468 nb |
| `app/help/system.ts` | 510 nb | 511 nb |

The legacy page **lost 313 nonblank lines** — the only surface in the Govern section so
far that got smaller, because the forms were five modals and the rules were six
derivations. `ds.v2.test.ts` and `tokens.v2.test.ts` grew for the stripper fix (§5.1.2),
and `ds.v2.test.ts` grew twice more for §5.4; `policy.tsx` and the e2e spec grew by a
comment and by the fixture's explanation. None of that is code.

### 5.4 What CI found that the local gate list did not

The slice was committed, pushed, and **red on three jobs**. Two of them — `test (linux)`
and `race-breadth (linux, cgo)` — were one failure, and the third, `secrets (gitleaks)`,
was another. Neither had a local counterpart, and that is the real finding: the local
gate list was a **subset** of CI's, and a subset is not a gate list. Both are run locally
now.

#### 5.4.1 A URL glob in a comment is not a route

`tools/openapi`'s `TestTheBrowserOnlyNamesPathsTheConsoleAnswers` reads every `.ts` and
`.tsx` file under `frontend/src` — **test files included, comments included** — and every
quoted string that begins with `/api`, `/hooks`, `/oauth`, `/events`, `/assets` or
`/favicon` must be a path the console actually answers (`opapi.ConsoleRoutes()` ∪
`opapi.ConsoleNativeRoutes()`). Three files named a **glob** in a comment:

> `components/v2/govern/policy.tsx names the console path "/api/edict/*", which is neither a catalogue route nor a console-native endpoint`
>
> `ds.v2.test.ts names the console path "/api/edict/*", which is neither a catalogue route nor a console-native endpoint`
>
> `tokens.v2.test.ts names the console path "/api/edict/*", which is neither a catalogue route nor a console-native endpoint`

The glob was never a request — it was prose about a route *family*. It is now the real
routes (`/api/edict_show`, `/api/edict/test`, `/api/edict/set_mode`, `/api/edict/set_level`,
`/api/edict/deny_add`, `/api/edict/deny_rm`, `/api/redact/test`, `/api/policy`,
`/api/policy_log`), and the two gate files say the same thing in words. `go test
./tools/openapi/` is green locally.

There is a second, quieter consequence. That glob was also the string that opened the
`codeOnly` blind region in `policy.tsx` (§5.1.2) — a `/*` inside a string. Removing it
closed the region, which is why the stripper now differs in **13** files rather than 14.

#### 5.4.2 A fixture that was a secret to nobody

`secrets (gitleaks)` reported `leaks found: 1`, and the job log carries only that summary
— not the finding — so the diagnosis was reproduced locally with the same pinned version
(`v8.30.1`). It is:

| | |
|---|---|
| rule | `generic-api-key` |
| file | `frontend/e2e/v2-policy.spec.ts:153` |
| entropy | 4.2479277 |
| match | an `api_key` assignment with a sixteen-character `sk-` value |

The exact string is deliberately **not** written out here. Reproducing it would put the
shape the scan refuses back into the repository — in prose this time, which is the same
mistake in a different file, and the scan would catch it again. It did: the first version
of this section quoted the fixture verbatim and the scan reported four findings in this
file and in `NEXT.md`.

A full-history scan (`3028` commits in CI, `3045` locally) finds **exactly that one**, so
nothing else in the slice, and nothing in history, is involved.

The interesting part is what the fixture was doing. It tripped the scanner, **and it was
not a secret to the daemon either**: `redact.MatchedCategories` returns `[]` for that
string, because the `openai/anthropic-key` rule wants twenty characters after the dash
and this had sixteen. The e2e accepted `no match` as a pass, so it had been green
over a probe that recognised nothing. The scanner and the test were pointing at the same
wrong string from opposite ends.

**The fix is the fixture, and the branch was rewritten rather than exempted.** Two
alternatives were available and both were worse:

- *a follow-up commit* cannot work — `gitleaks detect` scans the **whole history**, so a
  finding stays live in the commit that introduced it, permanently;
- *an allowlist entry* would have worked, and `.gitleaks.toml` does allowlist test
  fixtures — but it would have been a **permanent hole** in a gate whose stated purpose is
  to stay at zero, and it would have left a fixture that is wrong on its own terms.

So the slice's branch was amended before it reached `main`. Nothing was ever journaled
into the permanent history and **no exemption was added**: the scan is at zero with the
allowlist exactly as it was.

The new fixture is a **bare** key — `sk-1234567890abcdefghijklmnop`, twenty-six characters
after the dash — measured both ways:

| | |
|---|---|
| `redact.MatchedCategories` | `[openai/anthropic-key]` |
| `gitleaks detect --no-git -s frontend/e2e` | `no leaks found` |
| the e2e, asserting `/^would redact$/` | ✅ passes |

and the assertion no longer accepts `no match` (§4.3).

## 6. What did not change

- the **daemon's contract**: the same `/api/edict_show`, `/api/edict/{set_mode,set_level,
  deny_add,deny_rm,test}`, `/api/redact/test`, `/api/policy` and `/api/policy_log`, and the
  same payloads;
- the **refusal to call an unread policy an empty one** — true of the legacy page, true of
  the V2 row;
- the **legacy page's own surface**: it still renders its own cards. Retiring that surface
  is V2-4's business;
- the **legacy page's own test file** — 13 tests, **unmodified**, still green. The two
  surfaces render the same components, and the file that proves it was not touched;
- the **address**: `#policy` still means the Policy row in both consoles.

## 7. What comes next

**V2-3d-3 — Oversight**, the last third of Govern: `Overseer` and `Council`, with
`lib/council.ts` and the council store moving up. It rides last because the council store
is app state that the `payloadtypes` ratchet pins by path — a store is not a view, and a
slice that carries a decision and a store cannot be reviewed for either.
