# V2-3e-7c — Fleet, part eleven: the first of the six panels moves, and the Model tab stops being an editor

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scans, the rebuild and the measurement — and each one
> has a second, independent witness behind it.

## 1. What was there

V2-3e-7b moved the **shell** of `AgentDetail` up into `components/v2/fleet/` and left
the six **panels** where they were, arriving through a `renderPanel(tab, ctx)` slot,
because R2 (`src/boundaries.test.ts`) forbids `components/` and `lib/` from importing
a feature. `features/agents/components/agentdetail/ModelTab.tsx` was one of those six,
and it was the only one that carried a **second writer**: the shell's own header model
card already wrote `/api/agents/edit` through `use-agent-detail.ts:saveModel`, and the
panel wrote the same endpoint again through its own picker.

That is the defect this slice had to settle before it could move a line of
presentation, and it is the reason this panel went first rather than last.

## 2. The decisions this slice carried

### D1 — the panel is READ-ONLY, and the header card is the one writer

The Model tab now **explains** the route and **hands off**; it does not edit. The
legacy `ModelTab` picker and its Save are deleted with the file. The header card —
already the shell's own control since 7b — is the single place a model is written.

This is a **deliberate UI change**, and it is recorded here rather than hidden: on
7b's tree the same screen carried two model editors and two writes to one endpoint.
A panel that draws the route and a card that edits it is one rule; two editors is
two rules that agree until they do not.

### D2 — the rule that was in TWO writers became one write

The legacy panel **cleared the per-agent fallbacks** when the model became a named
chain (`fallbacks: isChainRef(id) ? [] : …`); the shell's `saveModel` did not. So
the same gesture produced two different stored profiles depending on which editor
the operator used. The rule moved to the **one** writer:
`saveModel` now sends `fallbacks: isChainRef(modelId) ? [] : profile.fallbacks || []`
and its toast has three arms — `ops model set to chain @x`, `ops model set to <id>`,
`ops model reset to the daemon default`.

### D3 — "daemon default" was a capability the shell did not have

Reset-to-default lived only in the legacy `components/ModelPicker`. Deleting the
panel's editor without moving that would have **removed a capability** the operator
had, so the shared V2 `ModelPicker` gained an **additive** `allowDefault` flag
(default `false`, so no other surface changes): the `id: ""` option leads the list,
is not grouped, and selecting it sends `model: ""`. The header card passes
`allowDefault` and `activeModel="daemon default"`.

The header card can now do everything the deleted panel could — that is the test of
whether the editor could be removed at all.

### D4 — the panel keeps its two GLOBAL reads

`/api/chains` and `/api/catalog` are not per-agent: they are the daemon's registries,
and no badge folds from them. Lifting them into the shell would add two reads to
**every** tab's mount to serve one panel's section; the panel reads them itself, and
a daemon that cannot answer them leaves the panel standing (the test says so).

### D5 — `OpenPanelTab` narrows, so the adapter's switch is a compiler guarantee

`type OpenPanelTab = Exclude<DetailTab, "model">`. The shell maps the moved panel
through `MOVED_PANELS` and only falls through to `renderPanel(id as OpenPanelTab, …)`
for the tabs that are still slots. The adapter's `renderPanel` can no longer be asked
for `model` — the type refuses it — so "the slot is closed" is not a comment, it is
the compiler's answer.

### D6 — `DetailRow` is a new primitive, not a copy

`components/ui/v2/rows.tsx` prints a label and a value, prints **nothing** when the
daemon said nothing, and prints **`0`** because a zero is an answer. The remaining
five panels will use it; the legacy `Row` in `agentdetail/shared.tsx` stays for the
feature files that still draw it.

### D7 — a change with no witness was reverted

`components/ui/v2/combobox.tsx` briefly carried a key change while the panel was being
written. No test held it and nothing in the slice needed it, so it was **reverted** —
the file is byte-identical to the base. A slice that leaves an unheld change in a
shared primitive has left a rule nobody wrote.

## 3. What this slice built

### 3.1 `components/v2/fleet/agent-model-panel.tsx` (new)

A read-only panel in two sections. **Route**: primary model (or `(daemon default)`),
what a named chain expands to (from the daemon's own registry, `· 1 model` for a chain
of one, `no such chain (falls through to default)` for a name the registry does not
have), the per-agent fallback chain in order — and *not* under a named chain, where
the daemon ignores it — the task type (`—` when the daemon did not say) and the global
task chain. **Routing & fallbacks**: the badge (`fallback pressure` / `stable route`),
the hop count, and the hops themselves, capped at `MAX_HOPS = 30`, each with its
one-line `summarizeProviderRoutingRow` summary and the full text in `title` while the
visible cell is `clip(detail, 80)`.

Two hand-offs, because a read-only panel still has to be able to send the operator to
where the thing is edited: **routing** always, **chains** only when the model is a
chain. Plus one sentence saying where the model itself is edited — the model card
above.

### 3.2 `components/ui/v2/rows.tsx` (new)

`DetailRow` — the primitive described in D6.

### 3.3 The shell, the adapter and the deletion

- `agent-detail.tsx`: `MOVED_PANELS`, `OpenPanelTab`, the slot loop, and the header
  card's `allowDefault` + `activeModel="daemon default"`.
- `use-agent-detail.ts`: the chain-aware `saveModel` and its three-arm toast.
- `features/agents/components/AgentDetail.tsx`: the `model` case and the `ModelTab`
  import are gone; `renderPanel` takes `OpenPanelTab`.
- `features/agents/components/agentdetail/ModelTab.tsx`: **deleted** with `git rm`.

### 3.4 The tests

Three new files and three redirected ones: `agent-model-panel.test.tsx` (21),
`rows.test.tsx` (4), `model-picker.test.tsx` (+3), plus the shell's own file and the
surface's file, which were **re-pointed** rather than duplicated — the full-payload
witness ("saves a model change … without dropping lifecycle, tasklist, or policy
fields") now drives the header card, and the surface's file gained one test that the
Model tab has no editor of its own.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/components/v2/fleet/agent-model-panel.test.tsx` (21) | the panel's route, its chain expansion, its fallbacks, its pressure badge, its 30-hop cap, its clipping, its two hand-offs, its two global reads, and that it writes nothing |
| `src/components/ui/v2/rows.test.tsx` (4) | the label before the value, the empty value, and `0` as an answer |
| `src/components/v2/model-picker.test.tsx` (+3) | `allowDefault` off by default, the default leading the list and clearing the override, and what the surface is currently running |
| `src/v2agentdetail.test.tsx` | the shell draws the Model panel itself, hands it the folds/profile/hand-off, and the header card's three write arms |
| `src/features/agents/components/AgentDetail.test.tsx` | the real surface through the adapter, plus "leaves the Model tab with no editor of its own" |
| `src/boundaries.test.ts` (2) | R2: the V2 layer imports no feature |
| `src/ds.v2.test.ts` (9) | no legacy primitive, no hand-rolled dialog, no native `<select>` above 6 |
| `src/tokens.v2.test.ts` (11) | no legacy flat colour name and no raw colour literal in a V2 file |
| `src/app/api/viewrows.ratchet.test.ts` (2) | no hand-written copy of a daemon row, no stale ledger entry |

Those nine are the gates this slice **changed or wrote against**. The mutation set and
the residue scan use **thirteen** files: the nine above plus `ui/v2/tabs.test.tsx`,
`ui/v2/tiles.test.tsx`, `agentdetailrules.test.ts` and `AgentPage.test.tsx` — the 7b
files that hold the shell and the surface's address and did not change here. A gate set
that dropped them would have let a mutation "pass" against a tree whose neighbours were
never asked.

## 5. The proof

### 5.1 The mutation table

**55 mutations** over **5 files**, asked of the **same 13 gates for every mutation** —
narrowing the set per mutation would let a mutation "pass" by being run against the
wrong tests. Classes are separated because a harness that cannot tell its own failure
from a catch reports a green run over a red tree: `CAUGHT` (an assertion failed **and**
the failing test is the one whose name carries this rule), `ESCAPED`, `BUILDERR`,
`NO-TESTS`, `BAD-COMMAND`, `UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m031 | `agent-model-panel.tsx` | the route's six rows, the chain expansion, the missing-chain fallback, the fallback suppression under a chain, the dash for a missing task type, the two registry reads, the pressure badge and its count, the hop list and its `MAX_HOPS` cap, the clip and its `title`, the two hand-offs, and the sentence that says where the model is edited |
| m032–m035 | `ui/v2/rows.tsx` | the empty value twice, the label's span and the value's span |
| m036–m040 | `model-picker.tsx` | `allowDefault` defaulting to false, the default's id, its label, its hint, and its place at the head of the list |
| m041–m046 | `use-agent-detail.ts` | the chain-aware fallbacks (both arms of the ternary), the model field, and the toast's three arms |
| m047–m048 | `agent-detail.tsx` | `MOVED_PANELS` and the slot loop |
| m049–m055 | `agent-detail.tsx` | the header card's `allowDefault`, `allowChains`, `activeModel`, and the four props the shell hands the panel |

`m029` carries `nth=2`: the literal it breaks is drawn twice, and mutating the wrong
one would report a catch for a surface no test looks at. The report carries the
occurrence count (`occ=2`) and the chosen index beside every row.

**Run A is a discovery run and is not the measurement** — this slice did not need one:
the table was built from the witnesses as they were written, the dry run confirmed
**55/55 APPLIED** (`occ=1` for 54, `occ=2`/`nth=2` for m029), and no mutation was
carried into a full run untested.

### 5.2 Runs B and C

Run B (**599 s**) and run C (**602 s**): **55 mutations, all caught with the expected
assertion, run twice, and the two reports are byte-identical** — SHA-256
`E6CC814262954852D59FA63B6F10E7901C661BEACA0FD8759572415D00867793`, **20,567 bytes
each, 0 lines differing of 55**. Both reports carry `CAUGHT=55` and no other class,
and all 55 ids in the table appear exactly once.

The reports carry no timing, so the only thing that may differ between two identical
runs is nothing at all.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a gate was
RED for the whole run, so its failure appeared in the `Hits` column of **every** row.
Here the `Hits` column was read across all 55 rows: **37 distinct failing tests, the
most frequent appearing in 12 rows, none in all 55.** A green verdict over a set that
contains a permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about itself
and not evidence, so the **tree** is asked: the five mutated files compared **byte for
byte** against a baseline captured **before** the runs, the file set under `frontend`
compared against the set captured at the same moment, the 13 gates, and the whole
frontend typecheck.

Three scans ran: **after run B**, **after run C**, and **once more by hand on the
finished tree**. All three: `compared 5 file(s) against the baseline`, `frontend file
set: 12 line(s) before, 12 now`, `NO RESIDUE — the tree is the tree the gates were
asked about`, exit 0.

**The scan was timed, and the timing is the reason it is trusted.** The hand-run scan
takes **13.0 s**. That number settles a question the earlier turn raised and got
wrong: the gap between run B's report and run C's first mutation is about ten seconds,
which looked too short for a scan that runs 13 gates *and* a typecheck — and it is
not. The scan is that quick, it printed its own lines, and it exited 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the tree to
be unchanged, so the bundle is measured on the tree this slice commits.

**155 → 155 files, 2,944,366 → 2,944,049 bytes (−317).** No file appeared or vanished.
Chunks are paired by **prefix**, because Vite renames a chunk whose content changed:
**153 prefixes, 150 identical in size, 3 changed, 80 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/AgentDetail.js` | 151,712 | 151,282 | **−430** |
| `assets/model-picker.js` | 5,290 | 5,409 | **+119** |
| `assets/index.js` | 219,330 | 219,324 | **−6** |

The two prefixes that carry more than one chunk are unchanged in total
(`assets/oversight.js` 16,502 and `assets/sandbox.js` 13,049).

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` produced
**155 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of the
git object at `dedcf176` and never from a remembered number — a file that does not
exist there counts 0 (which is how a new file reports honestly) and a file that does
not exist now counts 0 (which is how the deleted `ModelTab` reports). Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs` —
agree on **every row, both subtotals and the total**.

**Group 1, the files this slice touched: 5,212 → 5,696 (+484). Group 2, the
seventeen files it did not: 5,382 → 5,382 (0).**

| file | before | after | delta |
|---|---|---|---|
| `components/v2/fleet/agent-model-panel.tsx` *(new)* | 0 | 252 | +252 |
| `components/ui/v2/rows.tsx` *(new)* | 0 | 42 | +42 |
| `components/v2/fleet/agent-detail.tsx` | 557 | 586 | +29 |
| `components/v2/fleet/use-agent-detail.ts` | 606 | 621 | +15 |
| `components/v2/model-picker.tsx` | 172 | 202 | +30 |
| `features/…/AgentDetail.tsx` | 217 | 210 | **−7** |
| `features/…/agentdetail/ModelTab.tsx` *(deleted)* | 330 | 0 | **−330** |
| `src/v2agentdetail.test.tsx` | 615 | 733 | +118 |
| `components/v2/fleet/agent-model-panel.test.tsx` *(new)* | 0 | 225 | +225 |
| `components/ui/v2/rows.test.tsx` *(new)* | 0 | 43 | +43 |
| `components/v2/model-picker.test.tsx` | 227 | 266 | +39 |
| `features/…/AgentDetail.test.tsx` | 2,354 | 2,382 | +28 |
| `features/…/AgentPage.test.tsx` | 134 | 134 | 0 |
| **group 1** | **5,212** | **5,696** | **+484** |
| the five remaining panels, `shared.tsx`, `AgentPage.tsx`, `capability.tsx`, `comms.tsx`, `tabs.tsx`, `tiles.tsx` and the four rule files (17 files) | 5,382 | 5,382 | **0** |
| **TOTAL** | **10,594** | **11,078** | **+484** |

**Split by what it is: production code +31, tests +453.**

Production is the two new files (252 + 42), three files that grew (29 + 15 + 30), the
adapter that lost its sixth case (−7) and the panel that left the tree (−330) — all but
**thirty-one lines** of this slice is test code: the panel's own 225, the primitive's
43, the picker's 39, the shell's 118 and the surface's 28.

**The seventeen untouched files are a measured zero**, which is what "the other five
panels did not move in this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.sh` boots the real daemon with the `go:embed`-ded SPA and drives it
in headless Chromium — 134 tests. The slice was run against binaries built from this
tree: **132–133 passed**, and one test failed in the first two runs:

`v2-council.spec.ts:199` — *the shared seat editor round-trips a membership* — fails at
`await expect(picker).toHaveCount(0)` after `Escape`: the editor's nested model picker
stays open. This is the failure V2-3e-7b filed as pre-existing and did **not** fix.

**It was chased, and the chase is worth recording because its first answer was wrong.**
Rebuilding the SPA from the tree with every one of this slice's source changes reverted
still failed, and that build's `dist` came out **byte-identical to the committed one**
(155 files, 2,944,366 bytes, `git status` clean) — so the binary under test embedded the
base SPA and still failed. Then the **same binary passed on the next run.** Two more
runs of the same artifact: one failed, one passed.

So the test is **flaky on this machine**, not broken by this slice: the identical
artifact produced both answers, which is the only evidence that can separate a flake
from a regression. `Escape` in a dialog nested inside a dialog is a race between two
Radix layer stacks and cmdk's own key handling, and it is load-sensitive — which is
also why 7b saw CI "mask it as a flaky retry". CI, on Linux with its own retries, is the
authority for this gate; the local number is reported as it is rather than rounded up.

A second, different failure appeared once and not again: `v2-sandbox.spec.ts:89`
(`fs.rmSync` → `EPERM` on a throwaway sandbox project directory) — a Windows-only
cleanup race, in a spec this slice does not touch.

### 5.7 What was restored, and how it is known

While chasing the flake, four of this slice's files were reverted to the base in the
working tree, three of them without a backup. They were recovered from the **residue
baseline** captured at 22:50:45 — the byte-exact copies the mutation scan keeps — and
the adapter was re-applied by hand, because it is not one of the mutated files.

**The recovery is measured, not asserted**: the rebuilt bundle is **155 files /
2,944,049 bytes**, which is exactly the number this slice's own bundle measurement
recorded before the revert, and its three changed prefixes keep their deltas
(`AgentDetail.js` −430, `model-picker.js` +119, `index.js` −6). A tree that had lost or
gained a line anywhere in the built graph could not reproduce that byte count.
