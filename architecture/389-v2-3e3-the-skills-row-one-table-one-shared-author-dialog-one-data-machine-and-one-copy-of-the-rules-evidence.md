# V2-3e-3 — Fleet, part four: the Skills row — one table, one shared author dialog, one data machine, and one copy of the rules

> The **fourth slice of the Fleet section**, and the surface the whole section
> has been circling: the learned-procedure library. It carries the same spine as
> the three before it — **the rules move up first, and the row is built around
> them** — and it pays the last hand-rolled-dialog debt on the Skills surface.
>
> The legacy page was **992 nonblank lines** that owned every rule it drew: the
> lifecycle census, every tone, the filter, the scanner, the line diff, the
> lineage read, the confirm sentences, the import payload and every window size.
> A V2 Skills row could not have reused a single one of them
> (`src/boundaries.test.ts`, R2: `components/` and `lib/` may not import a
> feature). They are now in `src/lib/skills.ts`, and **the bundle proves there is
> one copy**: the legacy page's chunk and the V2 row's chunk both import the same
> `use-skills-*.js`.
>
> This slice continues the direction V2-3e-2b set — one data machine both shells
> read through — and adds the piece that slice did not need: a **per-library
> memo**, because the scan and the parent diff are an (n+1)×(m+1)
> longest-common-subsequence that the legacy page ran for every visible card on
> every render.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §6 (the
> V2-3e row), §4.2 (R2) and O11. Predecessor:
> [388-v2-3e2b-…](388-v2-3e2b-the-execution-profiles-row-one-data-machine-two-shared-dialogs-and-one-copy-of-the-rules-evidence.md).

---

## 1. What was there

| Piece | Nonblank lines (before) |
|---|---|
| `features/skills/components/page.tsx` | 992 |
| `features/skills/components/Skills.tsx` | 14 |
| `features/skills/components/Skills.test.tsx` | 196 |

The page owned every rule it drew:

| Piece | What it was |
|---|---|
| the lifecycle census | `counts[s.status \|\| "draft"]`, drawn over `SKILL_STATUS_ORDER` only |
| `skillStatusTone` / the scan tones | what a status and a severity are called, and in which tone |
| the filter and its threshold | six haystacks and a `> 4` rule, inline |
| `isWorkshopProposal` / the workshop panel | which skills wait for a gate, and `slice(0, 5)` beside `${proposals.length} pending` |
| `scanSkill` | nine heuristics over a body, each with a code of its own, and a worst severity |
| `splitSkillLines` / `lineDiff` / `diffSkillAgainstParent` | a CRLF-normalizing splitter, an LCS diff and the lineage read |
| `skillTriggerWindow` / the finding window / the diff window | three truncations, none of which said what they hid |
| `skillUsageSentence` / `skillIdleUses` | what a row says about use, and what the hygiene panel says |
| `SKILL_ACTIONS` / `skillActionConfirm` | six writes, their toasts and five confirmation sentences |
| `skillImportPayload` / `skillImportValid` / `skillDraftFrom` | the author form's contract |
| `SkillModal` + `AuthorSkillForm` + `SkillFormBlock` | a hand-rolled `role="dialog"` wrapping **four folds** |
| the read, the writes, the busy state | ~120 lines of orchestration, entirely inside the page |

**Twelve things were wrong, and eleven of them were invisible.**

**The census lied twice.** A skill with **no** status was counted as a
**draft** — a proposal waiting for a gate — and a status this console does not
know was counted and then **dropped**, so the stacked bar's segments did not add
up to the total and the chip row said nothing about the skills it was hiding.
Both are now one bucket (`unknown`) that the surface must name, and the legacy
bar draws a segment for it so its widths still reach 100 %.

**Three panels truncated silently.** The workshop panel drew five proposals
beside a status that said all of them; the scan summary drew four finding codes
beside a count that said all of them; a row drew three triggers and said nothing
about the rest. Each window now returns `{ shown, hidden }` and every surface
prints the hidden count.

**The diff preview showed the top of the file.** A body whose only change sat on
line 400 previewed as a file with no change in it. The window is now centred on
the **first change**, with eight lines of context above it.

**The form sent every key.** A blank optional field was posted as an empty
string / empty array, which the daemon reads differently from an absent key — so
"I left it blank" became "I asked for nothing". An empty optional field is now
**omitted**.

**A failed hygiene read rendered "no idle skills".** `getJSON(...).catch(() =>
({ idle: [] }))` turned "the daemon could not answer" into "nothing is stale" —
the one thing a panel about stale skills may not do. The read now reports its own
failure, both shells say so, and the V2 tile prints `?` instead of a zero it
cannot know.

**Only one action could look busy.** `busy` was a single id, so a second action
cleared the first's spinner and the first's finish cleared the second's. The
busy set is keyed by id, so two actions on two skills are two independent
spinners.

**A row's open state was keyed by position.** `s.id || String(i)` meant two
skills without an id resolved to `"0"` and `"1"`, and a filter change could open
the row that had moved into that position. `skillRowKeys` derives a key from the
row's own identity and disambiguates a collision.

**The scan and the diff ran per card, per render.** A keystroke in the filter
box re-diffed the whole library against its parents. `useSkillLibrary` computes
both **once per library**.

**A fold inside a dialog was a second disclosure.** The author form grouped six
fields into four folds (`Identity`, `Procedure`, `Matching and ownership`,
`Lifecycle`) inside a dialog that was already the fold — and a labelled region
sharing a name with the control inside it is an accessible name that answers to
two elements. The six fields are now drawn flat.

**The last hand-rolled dialog on this surface.** `SkillModal` was the one entry
`src/ds.v2.test.ts` still carried for `features/skills/components/page.tsx`. It
is deleted; the form is one Radix dialog both shells open, and the ledger entry
left in the same slice.

**The twelfth was found by this slice's own test while it was being written:**
the sentence that names the unknown statuses said *"1 skill **carry** a status
this console does not know"*. The verb is now inflected with the count
(`carries` / `carry`). It is listed here because a defect found by a test is
still a defect the page had.

**One thing was right and had to stay right:** the legacy page is a *card per
skill under two panels and a stacked lifecycle bar*. That is a layout, and this
slice does not take layouts away from the legacy shell — it takes **rules**.

## 2. The decisions this slice carried

### R2 — the rules move up, the row is built around them, and both surfaces read one copy

`components/` and `lib/` may not import a feature, so a V2 Skills row could not
have reused the census, a tone, the scanner, the diff, a confirmation or the
payload. `src/lib/skills.ts` is written first and the row is built on it; the
legacy page is then pointed at the same file and loses its copies. The
module-private helpers (`isWorkshopProposal`, `severityRank`,
`hasUnpinnedInstall`, `splitSkillLines`, `lineDiff`, `splitList`) stay private
because `frontend/knip.json` lists only `entry` files and `lib/` is not one —
every export has to be reachable from production code.

`SkillDraft` is the browser's own shape (three comma-separated text fields the
operator types), so it is on the payload ledger as **`@own`** rather than
`@pin`: there is no daemon row to pin it to.

### C30 — the author form is one Radix dialog, and the folds are gone on purpose

`SkillAuthorDialog` lives in `components/v2/fleet/skills-dialogs.tsx` and both
shells open it. A fold inside a dialog is a second disclosure the operator has
to open before they can type, and a labelled region that shares a name with the
control inside it is an accessible name that answers to two elements. Six fields
do not need a hierarchy, so they are drawn flat — and the test asserts
`queryByRole("region")` is null inside the dialog.

### C31 — one data machine, plus the memo the previous slice did not need

`use-skills.ts` owns the read of the library and the hygiene list, the writes,
the busy set and the author dialog's open state, and **both shells read through
it**. The confirmation lives in the hook rather than in either surface: the
confirmation is part of the ACTION's rule (`skillActionConfirm`), and a hook
that only wrote would leave each shell to decide when to ask — and the two would
drift the first time either was fixed.

`useSkillLibrary(skills)` is the piece V2-3e-2b had no reason to build: the scan
and the diff depend only on the library itself, so they are computed when the
library changes and read from a Map afterwards. Both shells use it, so the memo
is written once.

### C32 — the census may not invent a status, and the unknown bucket must be named

A skill the daemon said nothing about is not a draft. An unknown status — and a
missing one — go to `unknown`, `unknownTotal` is the number the surface must not
swallow, and `skillUnknownStatusSentence` says it in words. The legacy bar draws
a segment for it, so its widths still add up to 100 %.

### C33 — every window that truncates says what it hid

The workshop panel (5), the scan findings (4), the triggers (3) and the diff
preview (80, centred on the first change) each return `{ shown, hidden }`, and
every surface prints the hidden count. A panel that exists to surface work may
not hide it.

### C34 — a row is keyed by its own identity

`skillRowKeys` derives the key from the row's own identity and disambiguates a
collision (`unidentified:twin`, `unidentified:twin#1`). Both shells use it, so
the legacy `s.id || String(i)` defect is fixed in one place.

### C35 — `promote` asks nothing, and everything else says what it will do

`promote` advances a gate the daemon owns; a dialog in front of it would be a
dialog about work the operator already decided to do. Every other action takes
something away or moves a skill into a pool every agent retrieves, so it says
what happens — and `share`, which takes nothing away, is not a **danger** action
(the key is absent rather than `false`, which is why the test reads it instead
of matching it).

### C36 — an empty optional field is omitted, not sent as nothing

`skillImportPayload` trims what it posts, splits the comma lists and drops the
commas an operator typed twice, and **omits** an optional field the operator left
blank.

### C37 — no poll, on purpose

The legacy Skills page does not poll, and this slice does not add one: a library
of learned procedures changes when a run distils one, and the reload button plus
the post-write reload are the whole refresh story. It is named here so the next
slice decides deliberately rather than discovering it.

### C38 — Escape answers the panel the document says is on top

`webui-e2e` failed on `v2-council.spec.ts:199` — three attempts out of three —
with `getByRole('dialog', { name: 'Council seats' })` finding nothing for the
whole ten-second wait, **after** the model picker had already closed
(`toHaveCount(0)` on the picker passed; the editor was what was gone).

Radix answers "am I the highest layer?" while RENDERING (`index ===
layers.length - 1`) and a layer only joins the stack in an EFFECT:
`react-dismissable-layer` reads `context.layers` while rendering, adds the node
afterwards, and asks every layer to re-render by dispatching a
`dismissableLayer.update` event on the document. An Escape that lands in that
window is answered by a panel that is not on top. This machine never reproduced
it — three attempts passed, and so did a 20× CPU throttle — so the fix does not
depend on reproducing it: `DialogContent` reads the **document** instead of
Radix's word, and a dialog that is not the last open one refuses the dismissal.

The query is `[role="dialog"][data-state="open"]`, and NOT
`[aria-modal="true"]`. The `aria-modal` filter was written first and then
removed: every Radix content writes `data-state`, and none of the console's
hand-rolled `role="dialog"` panels do (the legacy `Modal.tsx`, the nav drawer,
the feedback dialogs), so `data-state` alone already excludes them. The
`aria-modal` filter could not be shown to change any reachable outcome, and a
rule that cannot be broken is a rule that is not held.

**What is known, and what is not.** The witness for the window itself is CI's
`webui-e2e`. What is held locally is the RULE, and it is held by a test that
reaches the state on purpose: `renderStale` swallows the
`dismissableLayer.update` event while the stack mounts, so every panel keeps the
answer it computed while rendering — the editor still believes it is the only
layer in it. An Escape in that state must not take the editor with it.

## 3. What this slice built

### 3.1 The shared rules — `src/lib/skills.ts` (**616 nb**, new)

Seven types (`Skill`, `SkillScanFinding`, `SkillScanReport`, `SkillDiffLine`,
`SkillDiffReport`, `SkillDraft`, `SkillConfirm`), the lifecycle order and its
tones, the census, the unknown-status sentence, the filter and its threshold,
the workshop queue and its window, the scanner, the finding window, the lineage
diff and its window, `shortRef`, the trigger window, the usage sentences, the
action table and its confirmations, the draft helpers, the import payload, the
row keys and the render window.

### 3.2 The shared author dialog — `src/components/v2/fleet/skills-dialogs.tsx` (**221 nb**, new)

`SkillAuthorDialog` on the V2 Radix skin: six flat fields, two badges that say
whether the draft is ready and whether it configures matching, and a post to
`/api/skill/import`. The draft is rebuilt from what the dialog was opened WITH,
so a dialog that keeps the previous skill's text can never silently revise the
wrong thing.

### 3.3 The data machine — `src/components/v2/fleet/use-skills.ts` (**164 nb**, new)

`useSkills()` — the two reads (each reporting its own failure), the writes, the
busy set, the confirmation and the author dialog's state. `useSkillLibrary()` —
the per-library scan/diff memo, keyed by id, with the empty string for a skill
the daemon sent without one.

### 3.4 The V2 row — `src/components/v2/fleet/skills.tsx` (**738 nb**, new)

Six census tiles (skills · active · shadow · draft · quarantined · idle) above a
table of the skills (skill · status · owner · triggers · usage · risk) whose row
opens its own details — the stored fields, the scanner's findings, the diff
against the parent, the procedure body and the six actions. The Forge Workshop
queue and the idle list are sections of their own above the table, because they
are work waiting for a decision. Each tile is found by the hint that says what it
counts, so an assertion cannot accidentally read a row's number.

### 3.5 The legacy page — 992 → **588 nonblank lines** (−404)

It keeps the cards, its `StatusSummary` bar (now with the unknown segment), its
`SectionPanel`s and its `LoadMoreFooter`, and the legacy primitives. `SkillModal`,
`AuthorSkillForm` and `SkillFormBlock` are **deleted** — it opens the shared
dialog — and it reads every rule, the data machine and the memo from the shared
files. The shim drops to **9** lines (`export { Skills } from "./page";`), and
the legacy test was rewritten to test the legacy LAYOUT and the shared dialog
rather than a second copy of the rules.

### 3.6 The routing

`App.tsx` gains a lazy chunk and a `v2 && active === "skills"` branch. The
legacy route is untouched; without the flag the console serves the legacy page.

### 3.7 The V2 dialog skin — `src/components/ui/v2/dialog.tsx` (215 → **266 nonblank lines**)

`isTopmostModal`, the `onEscapeKeyDown` wrapper that refuses a dismissal the
document does not agree with, and the `panelRef`/`setRef` merge that gives the
wrapper the panel's own node. See §2 C38.
`frontend/src/components/ui/v2/dialog.test.tsx` is new (**192 nb**, 5 tests).

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/lib/skills.test.ts` (38 tests) | every rule that moved up — the census, the tones, the filter, the workshop queue, the scanner, the diff, the windows, the usage sentences, the actions and the import payload |
| `src/v2skills.test.tsx` (27 tests) | the V2 row's own behaviour — the census in tiles, the table, the expanding row, the workshop queue, the windows that say what they hid, the one dialog, the two-action busy set, the row keys and the per-library memo |
| `src/features/skills/components/Skills.test.tsx` (8 tests) | the legacy page still opens the SAME dialog, still draws a bar whose segments add up, and still says what it hid |
| `src/ds.v2.test.ts` | no hand-rolled dialog (the Skills ledger entry is gone), no legacy primitive, no native `<select>` above 6 |
| `src/boundaries.test.ts` | R2: `components/` and `lib/` import no feature |
| `src/tokens.v2.test.ts` | no raw colour literal outside the token file |
| `src/app/api/payloadtypes.ratchet.test.ts` | `SkillDraft` is on the ledger as the browser's own (`@own`) |
| `src/components/ui/v2/dialog.test.tsx` (5 tests) | the skin's Escape rule — a single dialog closes, a stacked pair loses only the layer on top and the editor under it is a dialog again, and an Escape while the layer stack is stale must not take the editor with it |

## 5. The proof

### 5.1 The mutation harness — 114 mutations

Every rule this slice added or moved gets a mutation that breaks it, and the
gates are asked to notice. The gate set is **the same seven files for every
mutation**; narrowing it per mutation would let a mutation pass by being run
against the wrong tests. Outcomes are classified `CAUGHT` (a gate's assertion
failed **and** the failing test is the one that owns the rule — its name carries
the expected text), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and
`UNKNOWN`; a crash is never counted as a catch.

**The first run of this harness was thrown away, and it earned two findings.**

- **`#06` BAD-COMMAND — "the verb is not inflected."** The harness reported that
  its own regex found nothing, which is the harness saying the tree was not the
  tree it expected. It was right. An earlier run of the same harness had been
  **cancelled mid-mutation** so the residue baseline could be captured first,
  and the cancellation killed the process while mutation 06 was on disk: the
  tree carried `const verb = "carry";` — a line that reads as plausible code, and
  one a marker scan would have had to be told about. Worse, the baseline the
  residue scan compares against was captured **from that mutated tree**, so the
  scan would have called the residue clean. The tree was repaired before
  anything else ran, and the residue baseline was captured again from a verified
  tree.

  The lesson is recorded rather than buried: **a cancelled mutation run leaves
  the tree mutated, and a baseline captured afterwards launders the residue.**
  The scan's `-Capture` must happen before the first mutation is written, and a
  run must not be cancelled — if it must be, the tree has to be verified before
  anything else runs. The cheapest verification is the harness's own dry run:
  it asks, for all 110 mutations, whether the mutation still applies, which is
  exactly the question "is the tree the tree the table was written against?".

- **`#24` UNKNOWN — "findings are not deduped."** The mutation removed
  `if (seen.has(code)) return;` and **nothing noticed** — not because the test
  was weak, but because the rule could not be violated by any input. `add()` is
  called once per RULE, and every rule has a code of its own, so the dedup set
  was **unreachable**: a protection the code claimed and no test could have seen
  break. The guard is deleted; the property it claimed is now true by
  construction, `reports one finding per code` stays as the canary that would
  catch a future rule reusing a code, and the comment in `scanSkill` says so. The
  mutation slot was spent on a rule that CAN be broken (the finding window
  drawing everything instead of the first four codes).

**The runs.** The table was run three times over the repaired tree. Run **A**
(441 s) reported `CAUGHT 110`; its output was not kept on disk, and **the first
report of a harness is the one that must not be compared against anything** —
it is the run that discovers the harness's own mistakes, as this one did. Runs
**B** (454 s) and **C** (440 s) were therefore re-run with `-Report`, which
writes one `N / class / caught-by / detail` line per mutation. The elapsed time
is deliberately **not** in the report: two runs of the same table do not take
the same number of seconds, and putting the clock in would have made the two
reports differ for a reason that says nothing about the gates.

```
mutations: 110   CAUGHT 110
B  SHA256 6705990DA56570622978C1ACEF10F0EF94EEF4A4E19DFA3AE4BC2E8402F5FDAC
C  SHA256 6705990DA56570622978C1ACEF10F0EF94EEF4A4E19DFA3AE4BC2E8402F5FDAC
equal = True
B lines 110, C lines 110 — Compare-Object (case-sensitive): no difference
class distribution (C): CAUGHT=110
```

The two reports are **byte-identical**, so the two runs confirm each other
without anyone reading them: the same 110 mutations were applied, each was
classified the same way, and each was caught by the same test **with the same
assertion text**. Every one of the 110 carries its expected assertion in the
test's name, which is what makes a `CAUGHT` here a catch rather than a crash
that happened to land on a red exit code.

**The set grew to 114, and the whole table was run again.** `webui-e2e` failed
on `v2-council.spec.ts:199` (§2 C38), the skin's Escape rule was added, and four
mutations came with it: `#111` the guard never refuses, `#112` every Escape is
refused, `#113` the first open dialog is the top one, `#114` every panel is the
top one. A sixth target (`skin`) and a seventh gate (`dialog.test.tsx`) joined
the harness, and the gate set stayed **the same seven files for all 114**.

**A guard with no witness is not a guard, and this one had none.** The first
version of the fix was measured before anything else ran: with the guard line
removed, `dialog.test.tsx` passed **4 of 4**. Radix's layer stack is flushed
before jsdom delivers a keypress, so the state the guard exists for was never
reached — the four tests were pinning behaviour Radix already had, and the
harness would have reported `#111` and `#114` as `ESCAPED`. `renderStale` was
written to reach the state on purpose; the same removal now fails exactly one
test, `an Escape while the layer stack is stale must not take the editor with
it`, and passes the other four.

The table was then run three times over that tree (559 s / 544 s / 536 s). All
three reports are **byte-identical** — including the first, which the rule
would have thrown away:

```
mutations: 114   CAUGHT 114
A  SHA256 D45069438A3F40CD860E04EFC15B34F4301F6575C768FD2FD03998B0EC2EB595
B  SHA256 D45069438A3F40CD860E04EFC15B34F4301F6575C768FD2FD03998B0EC2EB595
C  SHA256 D45069438A3F40CD860E04EFC15B34F4301F6575C768FD2FD03998B0EC2EB595
B lines 114, C lines 114 — Compare-Object (case-sensitive): no difference
A vs C: no difference (case-sensitive)
class distribution (C): CAUGHT=114
```

### 5.2 The residue scan — byte-exact, and shown to bite

The harness restores the tree from an in-memory backup in `finally`. That is the
harness's own word about itself, so it is not evidence. The scan asks the
**tree**: it takes a byte-exact baseline of the **six** mutated files **before**
the run (`-Capture`) and compares bytes afterwards — a design that removes the
"that mutation's text also exists legitimately in this file" trap at its root. It
also checks that no file under `frontend` appeared or vanished, that the seven
gates are green again, and that the whole frontend typechecks.

**A scan that has never rejected anything proves nothing**, so the probe builds
three scratch trees — one holding a deliberately mutated `skills.ts` (mutation
59, `SKILL_CARD_WINDOW = 60` → `30`, a leftover a marker scan could easily miss
because `= 30` reads as plausible code), one holding a `dialog.tsx` with the
guard line removed (mutation 111, a leftover that leaves the file perfectly
parseable), and one pristine — and points the same comparison at each:

```
A (pristine) exit=0
B (mutation 59 left behind) exit=1
  caught on src/lib/skills.ts, as it should be
C (mutation 111 left behind) exit=1
  caught on src/components/ui/v2/dialog.tsx, as it should be

THE SCAN BITES: a pristine tree passes, a one-line leftover is rejected on the right file
```

Clean after the run, comparing the six files byte for byte, re-running the seven
gates and typechecking the whole frontend:

```
compared 6 file(s) against the baseline

NO RESIDUE — the tree is the tree the gates were asked about
```

**The file-set half had a bug, and running it found it.** The first scan after
the mutation runs reported `RESIDUE FOUND`, listing thirteen files "no longer in
the working tree". Nothing had been lost. The check asked **git** whether the
slice's files were still there, and they were not in `git status` because they
had been **committed** in this slice. Presence is a question for the tree;
appearance is a question for git; conflating the two made every committed file
read as a residue. The check now asks each question of the right witness, and
the half that had never been shown to bite was shown to bite: with one unowned
file added under `frontend/src`, the scan reports

```
  - a file appeared under frontend that this slice does not own: frontend/src/zz-residue-probe.ts
```

and the probe file was removed.

### 5.3 The bundle — and the proof that there is one copy

`kernel/webui/dist` is committed and CI rebuilds it on Linux and diffs it, so the
bundle is measured, not assumed:

| | base `9c5ae28c` | this slice | delta |
|---|---|---|---|
| files | 149 | 151 | +2 |
| total bytes | 2,878,607 | 2,896,070 | +17,463 (+0.61 %) |
| legacy `Skills-*.js` | 25,387 B | 13,366 B | −12,021 |
| new `skills-BoBhqecd.js` (the V2 row) | — | 16,108 B | new |
| new `use-skills-Cdsdkz05.js` (the data machine + the dialog) | — | 13,026 B | new |

**146 of the 151 files are byte-identical** after hash normalization; the three
content changes are the legacy `Skills` chunk (25,387 → 13,296 characters), the
`index.css` (+179) and the `index.js` (+229). Everything else in the delta is
the rename chain caused by the entry chunk's new hash.

**The Escape rule moved the entry chunk and nothing else.** The fix lives in
`components/ui/v2/dialog.tsx`, which the entry chunk imports, so that chunk's
hash changed and every chunk naming it was renamed. Pairing by name-minus-hash
and normalizing the hashed references:

| | `aca6258e` (Skills alone) | with the Escape rule | delta |
|---|---|---|---|
| files | 151 | 151 | 0 |
| total bytes | 2,896,070 | 2,896,410 | +340 |
| identical after normalizing hashes | — | **150 of 151** | — |
| `index-*.js` | 216,850 chars | 217,190 chars | +340 |

**One copy, proven in the bundle.** The rules and the data machine live in
`use-skills-FObcNzoy.js`; `skills-3JCAUii1.js` (the V2 row) and
`Skills-Ch4hJDXF.js` (the legacy page) **both** import it. The claim is checked
the other way round too: the rule strings `unpinned-install`, `workshop reject`
and `Idle skill retired` each appear in **exactly one** chunk — the shared one —
and the unknown-status sentence appears once in the shared chunk and once in the
legacy chunk, where it is the legacy bar segment's own `title` text rather than a
second copy of the rule. The strings `scanner finding`, `not shown` and `Forge
Workshop` appear in both surface chunks **on purpose**: they belong to the two
presentation copies named in §6, not to a rule.

### 5.4 The lines (nonblank, both sides measured the same way)

| File | Before | After | Delta |
|---|---|---|---|
| legacy page | 992 | 588 | −404 |
| legacy shim | 14 | 9 | −5 |
| legacy test | 196 | 204 | +8 |
| `lib/skills.ts` (the rules, new) | 0 | 616 | +616 |
| `lib/skills.test.ts` (the rules' test, new) | 0 | 453 | +453 |
| the V2 row (new) | 0 | 738 | +738 |
| the shared dialog (new) | 0 | 221 | +221 |
| the data machine (new) | 0 | 164 | +164 |
| `v2skills.test.tsx` (new) | 0 | 527 | +527 |
| `e2e/v2-skills.spec.ts` (new) | 0 | 366 | +366 |
| the V2 dialog skin | 215 | 266 | +51 |
| `ui/v2/dialog.test.tsx` (new) | 0 | 192 | +192 |
| **total** | **3,524** | **6,466** | **+2,942** |

Both sides were produced by the same script and then re-measured by a second,
independent one (a Node implementation that reads the base out of `git show` and
does its own arithmetic); the two agree exactly. The base column is the committed
tree at `9c5ae28c`, not a recollection.

The number is not small, and it should not be read as a regression: the slice
adds a second surface **and** 1,538 nonblank lines of new tests for it (453 + 527
+ 366 + 192), while the legacy page loses 404. The Skills half of the slice
measured **3,309 → 6,008 (+2,699)**; the dialog skin joined the same table when
its Escape rule was added (§2 C38), which is where the other 243 lines come
from.

### 5.5 The tree

| Gate | Result |
|---|---|
| `npm run typecheck` (src + e2e) | clean |
| the gate files | **9 files / 105 tests passed** (the seven gates plus the two ratchet files) |
| full vitest (from `frontend/`) | **195 files / 2,137 tests passed** (base 192 / 2,073) |
| `npm run deadcode` (knip) | `{"issues":[]}`, exit 0 |
| `npm run test:coverage:voice` | 7 files / 77 tests, 100 % statements (553/553) · branches (434/434) · functions (154/154) · lines (470/470) |
| `e2e/v2-skills.spec.ts` | 12 / 12 (inside the full run) |
| full Playwright suite | **113 passed, 1 skipped, 0 failed**, exit 0 |
| `kernel/webui/dist` | rebuilt; a second rebuild reproduces all 151 files **byte for byte** |
| `go test ./tools/openapi/` | ok |
| `staticcheck ./...` | clean (with `GOTOOLCHAIN=go1.27.1`) |
| `go run ./tools/docsindex` | OK |
| `go run ./tools/structure-md -check` | clean |
| `gitleaks` — whole history (3,057 commits) | no leaks |
| `gitleaks` — working tree `frontend/`, `architecture/`, `docs/` | no leaks |

## 6. What did not change

- **The legacy Skills page is not deleted.** It keeps its cards, its stacked
  lifecycle bar, its two `SectionPanel`s and its `LoadMoreFooter`, and it reads
  the rules, the dialog and the data machine. It goes in V2-4 with the rest of
  the legacy shell.
- **The scan summary and the diff preview are drawn twice** — `ScanSummary` /
  `DiffPreview` in the V2 row, `SkillScanSummary` / `SkillDiffPreview` in the
  legacy page. That is a **presentation** copy on purpose: the two shells use
  different primitives, and the rules (the window, the label, the tone) are
  shared. It is named here so the next slice can decide deliberately.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No poll** (§2 C37).
- **The IA question is still open**: whether `agents` and `roster` stay two nav
  rows or become two tabs of one, and what the rail calls the section. This slice
  does not touch `nav.tsx`.

### Flagged, out of scope, not changed

- **`architecture/11-frontend-console.md` §6.4** — the `src/lib/` table still
  misses `approvals.ts`, `policy.ts`, `schedules.ts` and `standing.ts`. This slice
  added only its own entry (`skills.ts`).
- **`architecture/11-frontend-console.md` does not describe the V2 primitive
  layer's own rules.** The Escape rule in §2 C38 lives in this evidence file
  only; giving that file a primitives section is a document change of its own,
  and it was not made here.
- **The Escape race is no longer on this list.** It was flagged as unmeasured in
  the three previous slices' evidence and in the first version of this file. It
  is now fixed and held (§2 C38, §5.1); CI's `webui-e2e` is the witness for the
  window, and this machine's inability to reproduce it is stated rather than
  papered over.

## 7. What comes next

The Fleet section continues by surface:

1. **V2-3e-4 the Fleet rules move up** — `roster/*`, `agentlive`, `agentactivity`
   into `lib/` (**sixteen** copy-pairs, measured in the tree rather than
   remembered; `lib/fleet.ts` already carries a third copy of three of the
   rules, and `AgentDetail.tsx:213` carries a fourth that is missing a
   `!s.target` guard)
2. **V2-3e-5 Agents (Directory) + `Fleet.tsx`**
3. **V2-3e-6 Roster** — the two ledger dialogs close
4. **V2-3e-7 AgentDetail / AgentPage**
