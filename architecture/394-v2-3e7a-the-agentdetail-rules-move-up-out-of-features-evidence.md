# V2-3e-7a — Fleet, part nine: the AgentDetail surface's rules move up out of `features/`

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scan, the rebuild and the measurement — and each
> one has a second, independent witness behind it.

## 1. What was there

`AgentDetail` is the last surface in the Fleet section, and it is the largest:
**16 production files / 6,646 nonblank** plus `AgentDetail.test.tsx` at 2,576.
The largest Fleet slice before it (V2-3e-6a) moved **+1,688** production lines,
so the surface cannot ride in one reviewable PR — the plan's own O9/O10 rule.

Its shape: `AgentDetail.tsx` (963) is a shell with a header and **six tabs**
(`overview · activity · wiring · mind · model · diag`), all of them **local
state**; 15 read endpoints fold through one `Promise.allSettled`, and there are
8 write paths. Around the shell sit `agentdetail/{shared,capability,comms,lifecycle}.tsx`
and seven tab files.

Three of those four `agentdetail/` files held **rules** — pure arithmetic and
pure string building — mixed with components:

- `capability.tsx` (302) was 19 pure functions plus one card.
- `comms.tsx` (604) was 9 pure functions plus a tab and a lineage component.
- `shared.tsx` (736) was 15 row mirrors, the tab model, the ONE
  `/api/agents/edit` payload and 11 components.
- `lifecycle.tsx` (439) was **pure already**: twelve rules and five types, no
  React and no feature import.

`src/boundaries.test.ts` holds **R2** — `components/` and `lib/` may not import
a feature — so a V2 AgentDetail could not reach any of it. A surface that reached
back into `features/` for its arithmetic would not have MOVED, it would only look
like it had.

## 2. The decisions this slice carried

### D1 — the first slice is the rules, and it is the whole slice

The scope question — how to cut a 9,222-line surface — **went unanswered**, and
the slice went with the proposed option rather than stopping: **V2-3e-7a moves
the pure rules and changes no UI at all.** The shell, the six tabs, the V2
primitives they will be drawn with and the `#agent/<slug>` address are
**V2-3e-7b**. This is recorded here rather than buried, and it is the one a
reviewer should check first.

The sub-letter is **7a** by analogy with V2-3e-2a/2b and -6a/6b: `V2-3e-7` does
not appear in any plan document, so nothing was renamed to fit one.

### D2 — the rules go to `lib/agentdetail<role>.ts`

`lib/agentdetail.ts` already exists (~1,900 lines of deep-panel helpers) and the
V2 layer already reads it, so the four new files are named by role to sit beside
it without colliding: `agentdetailshared.ts`, `agentdetailcapability.ts`,
`agentdetailcomms.ts`, `agentdetaillifecycle.ts`.

### D3 — `lifecycle.tsx` moved WHOLE, and the other three were split

`lifecycle.tsx` imported no feature and no React, so it moved as a file and
**nothing in it was rewritten** — `agentdetaillifecycle.ts` is that file. The
other three carry components, and a component is presentation: `WorkflowToolAccessCard`
stays in `capability.tsx`, `CommsTab` + `CommsCausalityLineage` stay in
`comms.tsx`, and the eleven components plus the `TABS` label/icon table stay in
`shared.tsx` (a table of icon components is not a rule). `agentdetail/lifecycle.tsx`
is **deleted**.

### D4 — the pins move in the same slice

`payloadtypes.ratchet.test.ts` pins five `@own` paths and one `@pin`, and
`viewtypes.ratchet.test.ts` pins one. All of them named `features/agents/…`;
they now name `lib/agentdetail*.ts`, and `viewrows.ratchet.test.ts`'s ledger
follows. This is the V2-3e-2b precedent: a rule that moves and a pin that stays
behind is a ratchet that has stopped looking.

### D5 — `AgentProfile` is read from `@/lib/agentshared` inside `lib/`

The features still import `AgentProfile` through the `Roster` re-export facade;
only the file that moved into `lib/` reads it from its own home, because R2
forbids a `lib/` file from importing a feature.

### D6 — `AgentGovernanceSnapshot` stays unexported

It is unused. Exporting it would be an API change nobody asked for and deleting
it would be a change beyond the move; it moved as it was.

## 3. What this slice built

### 3.1 Four `lib/` files

| file | nonblank | what moved in |
|---|---|---|
| `lib/agentdetailshared.ts` | 255 | the fifteen daemon-row mirrors, `EMPTY_BOARD_MESSAGES`, `DetailTab` + `PRIMARY_TABS`, `editableAgentProfile`, `tabCount` |
| `lib/agentdetailcapability.ts` | 301 | 19 rules: the effective tool permissions, the wake-access summary, the managed-sub-agent reader, the config-access label/detail, the noise normaliser, the microcent↔dollar pair, the CSV/list editors, the config-override text round trip |
| `lib/agentdetailcomms.ts` | 163 | 9 rules: the mailbox subjects, the subject binding, the two wake-arm refusals, the board selectors, the inbox priority summary |
| `lib/agentdetaillifecycle.ts` | 457 | `lifecycle.tsx` whole: the cascade preset, the risk label, the retire/revive/remove sentences, the decision ledger, the schedule title, the impact adapter, the lifecycle/retry/repair summaries |

Every row mirror is still spelled as an access into the generated daemon catalog,
so a field the daemon renames is a **compile** error in the browser.

### 3.2 `src/agentdetailrules.test.ts` — the one-home ledger

**44 rules** in a `ONE_HOME` map, plus a tooth that asks whether a rule left the
file it moved out of behind. **3 tests.** This is the same shape as
`rosterrules.test.ts`: a rule that exists in two homes will drift, and the only
thing that notices is a test that counts homes.

### 3.3 The witnesses

**14 unit tests moved with their rules, bodies unchanged** — 2 to
`agentdetailcapability.test.ts`, 6 to `agentdetailcomms.test.ts`, 6 to
`agentdetaillifecycle.test.ts`. A moved test that was also rewritten would prove
nothing about the move. `AgentDetail.test.tsx` went **66 → 52** tests.

**23 tests were WRITTEN, and the reason is a finding rather than a plan** — see
§5.1.

### 3.4 The consumers

`AgentDetail.tsx`, `TriggersTab`, `ModelTab`, `LifecyclePanel`, `MindTab`,
`DiagTab`, `CapabilityPanel` and `Overview` now import the rules from `lib/`.
`shared.tsx` no longer imports `types.generated` at all.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/lib/agentdetailcapability.test.ts` (13 tests) | the effective permissions, the wake summary, the config access, the noise normaliser, the microcent pair, the list editors and the override round trip |
| `src/lib/agentdetailcomms.test.ts` (7) | the subjects, the binding, both refusals, the board selectors and the inbox buckets |
| `src/lib/agentdetaillifecycle.test.ts` (14) | the cascade preset, the risk label, the three action results, the intervention summary, the ledger, the schedule title, the lifecycle/retry/repair summaries |
| `src/lib/agentdetailshared.test.ts` (3, new) | `tabCount`'s two badges and its no-badge arm |
| `src/agentdetailrules.test.ts` (3, new) | every moved rule has exactly one home, and left nothing behind |
| `src/features/agents/components/AgentDetail.test.tsx` (52) | the shell still reads the same rules through `lib/` |
| `src/rosterrules.test.ts` (3) | the Roster's own one-home ledger is untouched |
| `src/boundaries.test.ts` (2) | R2: `components/` and `lib/` import no feature, and the `ALLOWED` list is empty |
| `src/ds.v2.test.ts` (9) | no legacy primitive in the V2 layer, no hand-rolled dialog, no native `<select>` above 6, no `role="menu|listbox|switch|combobox"` |
| `src/tokens.v2.test.ts` (11) | no legacy flat colour name and no raw colour literal in a V2 file |
| `src/app/api/payloadtypes.ratchet.test.ts` (3), `viewrows.ratchet.test.ts` (2), `viewtypes.ratchet.test.ts` (1) | no new own-type declaration in the new files, and the path-keyed pins moved with the rules |

## 5. The proof

### 5.1 The mutation table

**58 mutations** over **4 files**, asked of **13 gates** — and the gate set is the
same array for every mutation, because narrowing it per mutation would let a
mutation "pass" by being run against the wrong tests. A harness that cannot tell
its own failure from a catch reports a green run over a red tree, so the outcomes
are separated: `CAUGHT` (a gate's assertion failed **and** the failing test is
the one that owns this rule — its name carries the expected text), `ESCAPED`,
`BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`. A crash is never a catch.

| range | what it breaks |
|---|---|
| 001–019 | `lib/agentdetaillifecycle.ts` — the cascade preset's mode, the sub-agent block, the three action-result labels, the retention tone, the intervention tones, the ledger's state/tasks/remove rows, the schedule title's intent, the impact adapter's sub-agents, the effective lifecycle mode, the single-attempt boundary, the repair cooldown, the queued repair, the loading decision and the action-name fallback |
| 020–041 | `lib/agentdetailcapability.ts` — both workflow labels, the managed-sub-agent wake gate, delegation from a parent or owner, the three ways an identity is managed, the denylist, the allowlist, Edict L0, the name sort, the snapshot status, the config label and detail, the memory normalisation, the microcent pair, the overlap reader, the four list editors and the override separator |
| 042–052 | `lib/agentdetailcomms.ts` — the DM subject, the event-trigger binding, the channel refusal, the managed parent name, the graveyard refusal, the acknowledged message, the newest-first sort, the ack casing, the answered message, the stale bucket and the priority tone |
| 053–057 | `lib/agentdetailshared.ts` — the two payload fields, both tab badges and the sixth tab |
| 058 | `lib/agentdetaillifecycle.ts` — the **second** occurrence of the blocked-removal tone (the ledger's remove row); the intervention summary's copy is 008 |

**Run A is a discovery run and is not the measurement.** The table's `own` field
was written from the rules rather than from test names, so the harness reported
**36 UNKNOWN** (a gate failed, but not the test the table named) and **22
ESCAPED** (every gate passed). Both numbers are findings:

- The 36 UNKNOWN are a **harness-table defect**, not a tree defect: the report
  carries every failing test, so each `own` was corrected from evidence rather
  than from a second guess.
- The 22 ESCAPED split in two. **Two of them (001 and 041) turned out to be
  EQUIVALENT mutations** — a literal the code overwrites and a guard the code
  cannot reach — so their escape says nothing about whether a witness existed.
  The other **twenty are rules that were written down and nothing held them.**

**Twenty-three witnesses were written because of that, and the evidence says so
rather than implying the rules were held all along.** Twenty-two of them are
exactly the ones the 22 escaped mutations needed — 001's witness pins what the
wrapper actually does and 041's pins the refusal once the dead guard was gone —
8 in `agentdetaillifecycle.test.ts`, 11 in `agentdetailcapability.test.ts`, 1 in
`agentdetailcomms.test.ts` and 2 in `agentdetailshared.test.ts` — and the
twenty-third pins `tabCount`'s no-badge arm, which no mutation in the table
breaks. Each is named after the rule it holds, so the harness can tell a catch
from a crash.

**Two source findings came out of the same run, and one of them changed the
tree.**

1. **Mutation 001 could only ever escape, because the rule it broke does not
   exist.** `agentDetailRemovalCascadePreset` is
   `return { workspace: false, ...agentRemovalCascadePreset(mode) }` — the
   literal is written FIRST and the spread that follows it always answers
   `workspace`, so the literal is overwritten in both modes. The first witness
   written for it asserted `workspace: false` for `clean_all` and **failed on
   the unmutated tree**, which is how the fact was found rather than assumed.
   The rule the wrapper actually has is *relay the caller's mode*, so the table
   now breaks the mode argument and the witness pins what the function does.
   **The dead literal is filed (§6.1), not deleted** — this slice moves rules, it
   does not change what they do.
2. **Mutation 041 could only ever escape for the same reason, and there the dead
   guard was deleted.** `parseConfigOverridesText` carried two guards: `eq <= 0`
   and, after it, `if (!key)`. The second is unreachable — `line` is trimmed
   before `indexOf`, so `eq > 0` implies a non-blank key — and it neutralised
   every mutation of the first. One line was removed so the refusal has exactly
   one guard that a mutation can break. It is a behaviour-preserving deletion in
   a file this slice authored, and it is the only source line outside the move
   that changed.

**Runs B and C are the comparable pair, and they confirm each other without
anyone reading them.** Run B (408 s) and run C (404 s): **58 mutations, all
caught with the expected assertion, run twice, and the two reports are
byte-identical** — SHA-256
`C0060A7801755FD1B68E5D13B21348C8960EE8DEAC698779DDE56812948D6358`, 58 lines
each, **0 lines differing** under `[System.StringComparison]::Ordinal`
(case-sensitively — PowerShell's `-eq` is case-INsensitive and would have called
two different lines equal). The reports carry no timing, so the only thing that
may differ between two identical runs is nothing at all.

### 5.2 The residue scan

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence. `.temp_files/v2_3e7a_residue_scan.ps1` asks the **tree**:
the four mutated files compared **byte for byte** against a baseline captured
**before** run B, plus the file set under `frontend` against the exact set
captured at the same moment, the thirteen gates, and the whole frontend typecheck.

**A probe shows it bites.** A pristine scratch tree passes (exit 0); a one-line
leftover is rejected **on the right file** — mutation 015 in
`src/lib/agentdetaillifecycle.ts` (`max <= 1` → `max <= 0`) and mutation 057 in
`src/lib/agentdetailshared.ts` (the sixth tab dropped from `PRIMARY_TABS`), both
lines that parse and read as intentional, which is exactly what a marker scan
would miss.

**The scan was run after runs B and C**: 4 files compared, 25 frontend file-set
lines before and 25 now, the gate set green, the typecheck clean — **NO
RESIDUE**, twice.

### 5.3 The bundle

`kernel/webui/dist` is committed, and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**155 → 155 files, 2,941,274 → 2,941,224 bytes (−50).** One chunk changed size
and no chunk appeared or vanished:

| prefix | before | after | delta |
|---|---|---|---|
| `assets/AgentDetail.js` | 149,965 | 149,915 | **−50** |

`assets/agentdetail.js` (27,801 B, the `agentdetail/` folder chunk) is
**unchanged**, and the two prefixes that carry more than one chunk — `oversight`
and `sandbox` — are unchanged in total (16,502 → 16,502 and 13,049 → 13,049).
153 prefixes, 152 of them identical in size.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` on
the tree produced **155 files, 0 byte-differing, 0 disappeared**.

### 5.4 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the
git object at `5a4c0325` and never from a remembered number. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs` —
agree on every row and on the total.

**9,869 → 10,447 nonblank (+578).** Split by what it is:

- **production code: +103**
- **tests: +475**

| file | before | after | delta |
|---|---|---|---|
| `lib/agentdetailshared.ts` *(new)* | 0 | 255 | +255 |
| `lib/agentdetailcapability.ts` *(new)* | 0 | 301 | +301 |
| `lib/agentdetailcomms.ts` *(new)* | 0 | 163 | +163 |
| `lib/agentdetaillifecycle.ts` *(new)* | 0 | 457 | +457 |
| `lib/agentdetailcapability.test.ts` *(new)* | 0 | 181 | +181 |
| `lib/agentdetailcomms.test.ts` *(new)* | 0 | 153 | +153 |
| `lib/agentdetaillifecycle.test.ts` *(new)* | 0 | 234 | +234 |
| `lib/agentdetailshared.test.ts` *(new)* | 0 | 53 | +53 |
| `agentdetailrules.test.ts` *(new)* | 0 | 117 | +117 |
| `features/…/AgentDetail.tsx` | 963 | 965 | +2 |
| `features/…/AgentDetail.test.tsx` | 2,576 | 2,313 | **−263** |
| `features/…/agentdetail/capability.tsx` | 302 | 25 | **−277** |
| `features/…/agentdetail/comms.tsx` | 604 | 462 | **−142** |
| `features/…/agentdetail/shared.tsx` | 736 | 514 | **−222** |
| `features/…/agentdetail/lifecycle.tsx` *(deleted)* | 439 | 0 | **−439** |
| `features/…/agentdetail/TriggersTab.tsx` | 461 | 461 | 0 |
| `features/…/agentdetail/ModelTab.tsx` | 329 | 330 | +1 |
| `features/…/agentdetail/LifecyclePanel.tsx` | 474 | 474 | 0 |
| `features/…/agentdetail/MindTab.tsx` | 234 | 234 | 0 |
| `features/…/agentdetail/DiagTab.tsx` | 563 | 564 | +1 |
| `features/…/agentdetail/CapabilityPanel.tsx` | 601 | 603 | +2 |
| `features/…/agentdetail/Overview.tsx` | 347 | 348 | +1 |
| `app/api/payloadtypes.ratchet.test.ts` | 797 | 797 | 0 |
| `app/api/viewrows.ratchet.test.ts` | 259 | 259 | 0 |
| `app/api/viewtypes.ratchet.test.ts` | 184 | 184 | 0 |
| **TOTAL** | **9,869** | **10,447** | **+578** |

**This slice adds lines, and the evidence says so rather than hiding it behind
the move.** 1,176 nonblank lines arrived in `lib/` and 1,080 left `features/`;
the difference is the 23 witnesses and the 44-rule ledger, which did not exist
before. `AgentDetail.test.tsx` lost 263 because fourteen of its tests moved with
the rules they pin.

### 5.5 The tree

**The frontend gates.**

| gate | result |
|---|---|
| `npm run typecheck` | clean |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| the 13 gate files, targeted | **13 files / 123 tests**, all passing |
| `npm test` — full vitest (`--maxWorkers=2`) | **204 files / 2,259 tests**, all passing, 87.44 s |
| dist rebuild | all **155** files reproduced byte for byte |

The targeted gate count was **measured, not derived**: a JSON-reporter run of
the same thirteen files reports 123 tests — 13 + 7 + 14 + 3 + 3 + 52 + 3 + 2 + 9
+ 11 + 3 + 2 + 1.

**The Go-side gates**, all green: `gofmt -l cmd internal kernel plugins sdk
tools`, `go vet ./...`, `go build ./...`, `go test ./tools/openapi/`,
`staticcheck ./...` (on the pinned `go1.27.1`, which is the only toolchain the
pinned staticcheck can read), `structure-md -check -out
.project/STRUCTURE.generated`, `archcheck`, `bodydoor`, `deadcodecheck`,
`depscheck`, `sdkgen -check`, `changelog-lint`, `docclaimscheck -base
origin/main`, `docsindex`, and gitleaks over the three trees this slice touches
(`frontend/` 5.86 MB, `architecture/` 7.42 MB, `docs/` 1.69 MB — **no leaks
found** in any of them) and over the whole history with CI's own command
(`detect --no-banner --redact -s . -b .gitleaks-baseline`: **3,068 commits,
470.25 MB, no leaks found**). Without `-b` the history scan reports the ONE
finding the baseline already carries — `security-report/infra-results.md:1601`
at commit `3147a2f9`, a `private-key` rule match in a security report — which is
what the baseline exists for and is not this slice's.

`go vet` and `go build` were run on the **local** toolchain, not the pinned one:
the pin exists because staticcheck 2026.2.1 cannot read Go 1.27.3's export data,
and pinning every step would have made the compiler gates run on a different
toolchain than CI uses for them. **This slice changes no Go source**, so
`go test ./...`, the two race passes and the cross-build are CI's to run and were
not run locally.

## 6. What did not change

- **No UI changed.** Every component, every class, every label is what it was;
  the diff is imports, deletions of pure code and new `lib/` files.
- **`nav.tsx` is untouched** — the IA question from V2-3e-4 is still open.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No legacy primitive is imported by the V2 layer**, and
  `components/ui/feedback` remains the single exception the strangler allows.

### Flagged, out of scope, not changed

Each of these was found while building this slice, verified down to the line, and
left exactly as it is.

1. **`agentDetailRemovalCascadePreset`'s `workspace: false` is dead** (§5.1).
   The wrapper relays the Roster preset's own answer. Removing the literal, or
   moving it behind the spread so the identity page really does leave the
   workspace alone, are both **behaviour** decisions and neither belongs in a
   slice whose promise is that nothing changed.

2. **Twenty moved rules had no witness before this slice, and that debt was not
   created here.** They were unwitnessed in the 6b tree too; the move made them
   visible because a mutation table can now ask about them one at a time. Two
   more could not be asked about at all, because the mutation that would have
   broken them is equivalent (§5.1). The 23 witnesses in §5.1 are this slice's
   answer, and the rule for the next slice is the same one: a rule that moved is
   a rule that gets asked about.

3. **The surface's accessibility defects are untouched**, because fixing them is a
   UI change: `role="tablist"` is drawn with **no** `role="tab"` and **no**
   `role="tabpanel"` anywhere, `Overview.tsx:189-264` nests interactive controls,
   `MindTab.tsx:123` still uses a native `<select>` (one of the six the
   `ds.v2` ceiling allows), and the legacy `components/ModelPicker` is not
   portaled. They are V2-3e-7b's to carry.

4. **`#agent/<slug>` has no end-to-end spec.** Nothing under `frontend/e2e/`
   opens the identity page, so every rule in this slice is held by vitest only —
   the mutation harness asks vitest, and a rule held only by a real browser is a
   rule the harness cannot bite.

5. **The V2 primitives this surface will need do not exist yet**: a `KeyValue`
   for heterogeneous `ReactNode` rows, a log/code viewer, a file-tree browser, a
   sparkline, a skeleton and a tooltip. `ViewTabs` does not export a
   `TabsContent`. That inventory is V2-3e-7b's first task, not a gap this slice
   opened.

6. **`AgentProfile` is still reached through the `Roster` re-export facade from
   the feature files** (D5). Only the moved file reads it from `@/lib/agentshared`,
   because R2 forbids anything else.

7. **`AgentGovernanceSnapshot` stays unexported and unused** (D6).

## 7. What comes next

**V2-3e-7b — the AgentDetail shell.** The rules are up; what is left is the
surface: the six tabs on the V2 primitives, the header's model card and glance
metrics, the 15 reads and the 8 writes, and the accessibility debt in §6.3.

Two questions are still open and neither was answered by this slice:

1. **The IA question** — whether `agents` and `roster` stay two nav rows or
   become two tabs of one, and what the rail calls the section. This slice did
   not touch `nav.tsx`.
2. **The seven items in §6** — filed, not fixed.
