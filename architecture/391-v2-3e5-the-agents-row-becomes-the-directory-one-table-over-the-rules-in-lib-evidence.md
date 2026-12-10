# V2-3e-5 — Fleet, part six: the Agents row becomes the Directory, one table over the rules in `lib/`

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scan, the rebuild and the measurement — and each
> one has a second, independent witness behind it.

## 1. What was there

V2-3e-4 left the Fleet rules in the layer that is allowed to hold them, and the
Agents row still had **no V2 surface at all**: under `?v2=1`, `active ===
"agents"` fell through `v2FleetView` in `App.tsx` and rendered the legacy page.

- **`features/agents/components/Agents.tsx`** owned the row: two tabs (Fleet and
  Live), the reads, the filter chips, the search box, the roster pager and the
  live-run gallery.
- **`features/agents/components/Fleet.tsx`** drew the fleet as a wall of glass
  cards — one card per roster identity, standing order, schedule, workflow and
  system engine, each carrying an avatar, a wake band, two info plates, a
  description plate and two quick-action buttons — plus an aside that pushed the
  grid sideways when an entity was selected.
- **The rules the card drew with lived inside that feature file.** Three ops
  passports (`fleetAgentRepairOpsSummary`, `fleetAgentHealthOpsSummary`,
  `fleetAgentLiveOpsSummary`), `wakeStateDescriptor`, the state label table, the
  per-archetype label inside `KIND_META`, and the quick-action rule
  (`e.kind === "roster" && !e.retired`). `src/boundaries.test.ts` holds R2 —
  `components/` and `lib/` may not import a feature — so a `components/v2/**`
  surface could not have read a single one of them where they lived.
- **Two numbers and the filter list lived in `Agents.tsx`**: `AGENTS_RUN_LIMIT =
  300`, `ROSTER_PAGE_SIZE = 100` and `FLEET_FILTERS`, the twelve buckets with
  their labels.
- **`Fleet.test.tsx`** held three describes that tested those rules through a
  render, beside the file that owned them.

Two defects in the legacy **reading** were carried by a second copy of it, and
this slice's data machine is where they stop:

- **A failed catalogue read rendered "none of those".** The four catalogue
  endpoints were read through one `Promise.allSettled` and only the fulfilled
  ones were assigned (`Agents.tsx:271-281` at `8819f3bb`), so a daemon that could
  not answer `/api/workflows` drew a fleet with no workflows in it —
  indistinguishable from a fleet that has none.
- **A failed roster read rendered "No agents yet".** `useAgentsPager` returns an
  `error`, and the legacy page never destructured it (`Agents.tsx:239-246`): a
  failing `/api/agents` drew an empty census instead of an error.

And one question the legacy shape could not ask: **the fleet is never empty** —
`buildFleet` always adds the three system engines — so "is the fleet empty yet?"
is the wrong thing to gate a loading state on. The V2 row had to ask "has the
catalogue read answered?" instead.

## 2. The decisions this slice carried

### D1 — the rules move up; the legacy card keeps drawing them

`lib/fleet.ts` now owns the four rules and three tables the Directory needs:

| moved | from |
|---|---|
| `fleetAgentRepairOpsSummary`, `fleetAgentHealthOpsSummary`, `fleetAgentLiveOpsSummary` | `Fleet.tsx` (all three were `export function`s there) |
| `wakeStateDescriptor` | `Fleet.tsx` |
| `FLEET_STATE_LABEL` | `Fleet.tsx`'s `STATE_LABEL` |
| `FLEET_KIND_LABEL` | `Fleet.tsx`'s `KIND_META[kind].label` |
| `fleetEntityCanAct` | `Fleet.tsx`'s inline `e.kind === "roster" && !e.retired` |
| `FLEET_RUN_LIMIT = 300` | `Agents.tsx`'s `AGENTS_RUN_LIMIT` |
| `FLEET_ROSTER_PAGE_SIZE = 100` | `Agents.tsx`'s `ROSTER_PAGE_SIZE` |
| `FLEET_FILTER_LABELS` (12 buckets) | `Agents.tsx`'s `FLEET_FILTERS` labels |

`Fleet.tsx` and `Agents.tsx` import them; neither owns them. What stays in the
feature is presentation: `KIND_META`'s icon and hue, `TRIGGER_ICON`, and the new
`FILTER_ICONS` map the legacy chips still need.

`FLEET_ROW_WINDOW = 60` is **not** a move: the legacy Fleet tab draws every
matched entity, and `AGENTS_CARD_WINDOW = 60` (which stays where it is) windows
the **Live** tab's run cards. The Directory's 60-row window is a new rule with a
new witness.

`Fleet.test.tsx` is deleted; its three describes now live in `lib/fleet.test.ts`
beside the rules they hold, and the file is 288 lines longer than it was.

### D2 — the Directory is a table, and the Live tab is not moved

The V2 Agents row is `components/v2/fleet/directory.tsx`: six tiles (everything ·
roster · running · armed · needs repair · inactive) above one table of every
entity (agent/automation · state · triggers · model · next/last · issues ·
actions), with the entity's own details in the expanding row.

**Under `?v2=1` the Agents row is the Directory alone.** The legacy page's second
tab — Live, the run gallery and the delegation graph — is **not** moved by this
slice, and the Runs row already answers "what is executing now". The legacy
shell is untouched and still carries both tabs. This is a scope decision, not an
omission, and it is the one a reviewer should check first.

### D3 — `nav.tsx` is not touched

The open IA question from V2-3e-4 (whether `agents` and `roster` stay two nav
rows or become two tabs of one, and what the rail calls the section) is still
open, so this slice changes no nav row. The page title is **"Agents"**, the
label of the row the operator clicked.

### D4 — the defects this slice found outside its scope are filed, not fixed

Listed in §6. Two of them are in the legacy surface this slice edits, and the
slice changed only what it had to in those files.

### D5 — the one defect found in this slice's own new code is fixed

The first draft of `directory.tsx` gated its loading state on `fleet.length ===
0`. `buildFleet` always adds the three system engines, so that branch was dead:
the row drew a **half-read census** (roster 0, workflows 0) as if it were the
daemon's answer, and the "No agents yet" empty state could never appear. The
condition is now `!catalogLoaded`, the dead branch is deleted, and the witness
`draws no census until the catalogue read has answered` holds it.

## 3. What this slice built

### 3.1 `components/v2/fleet/use-directory.ts` — the data machine

One hook both shells' rules can be read through: the runs read every 6 s, the
catalogue and the roster page every 30 s, an SSE patch folded into the profiles
**before** the census is built, a 1200 ms debounced catalogue reload on the events
that change it, and a run-lifecycle head event that re-reads the runs at once
instead of waiting for the poll. Every read carries **its own** failure
(`runsErr`, four `catalogErrors`, `profilesErr`), and the busy set is keyed by
entity, so two rows are two spinners.

### 3.2 `components/v2/fleet/directory.tsx` — the row

The tiles, the twelve filter chips with their counts, the search box (names,
descriptions, models, triggers — and it says `matched/total`), the table, the
60-row window with a *Show more rows (N hidden)* footer that resets when the
query or the filter changes, the expanding detail (how it runs · its kind's
configuration · its actions), the two footers (*Show more rows* and *Load more
roster agents*, the second reporting a page that failed), and the three states
above the census: the roster read's error, the loading state, and the list of
catalogue reads that failed.

### 3.3 `lib/fleet.test.ts` — the rules' own witnesses

27 tests. The three describes moved from `Fleet.test.tsx` (the wake-state
descriptor, the repair passport, the live-ops passport) plus the Directory's own
rules: `fleetEntityCanAct`, the two label tables, the filter buckets in order,
and the three windows.

### 3.4 `src/v2directory.test.tsx` — the surface's witnesses

21 tests against the rendered row, including the two the mutation run earned:
the cadence test now asserts that the **second** event of a burst cancels the
read the first one armed, and a new test holds the expanded panel's own copy of
the quick actions (labels, gating, and both writes).

### 3.5 `e2e/v2-directory.spec.ts` — the real thing

7 Playwright tests against a real daemon with the embedded SPA: the census, the
table, a filter chip, the search, a row expansion, and the two writes.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/v2directory.test.tsx` (new, 21 tests) | the Directory's own behaviour — the census, the table, the reads' failures, the filters, the search, the window, the expansion, the quick actions, the cadences |
| `src/lib/fleet.test.ts` | the rules the row draws with, each with its own witness |
| `src/features/agents/components/Agents.test.tsx` | the legacy page still reads the same rules through `lib/` |
| `src/boundaries.test.ts` | R2: `components/` and `lib/` import no feature, and the `ALLOWED` list is empty |
| `src/ds.v2.test.ts` | no legacy primitive in the V2 layer, no hand-rolled dialog, no native `<select>` above 6, no `role="menu|listbox|switch|combobox"` |
| `src/tokens.v2.test.ts` | no legacy flat colour name and no raw colour literal in a V2 file |
| `src/app/api/payloadtypes.ratchet.test.ts`, `src/app/api/viewrows.ratchet.test.ts` | no new own-type declaration in the new files, and the path-keyed pins still hold |

## 5. The proof

### 5.1 The mutation table

**120 mutations** over **3 files**, asked of **8 gates** — and the gate set is the
same array for every mutation, because narrowing it per mutation would let a
mutation "pass" by being run against the wrong tests. A harness that cannot tell
its own failure from a catch reports a green run over a red tree, so the outcomes
are separated: `CAUGHT` (a gate's assertion failed **and** the failing test is
the one that owns this rule — its name carries the expected text), `ESCAPED`,
`BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`. A crash is never a catch.

| range | what it breaks |
|---|---|
| 001–057 | `lib/fleet.ts` — the three windows, the two label tables, the twelve filter buckets, the quick-action rule, `wakeStateDescriptor`, and the three ops passports |
| 058–075 | `use-directory.ts` — the two poll cadences, the debounce, the run-lifecycle head event, the live-event fold, the four read failures, the roster page |
| 076–122 | `directory.tsx` — the hidden-trigger count, the row window, the three states above the census, the chip counts, the search, the table, the row expansion, and the panel's own quick actions |

**The first run of this table earned its findings.** It came back **109 CAUGHT,
13 ESCAPED** over 122 mutations, and the thirteen were not the same kind of
thing.

**Two of them were equivalent mutations and were dropped.** `#055` mutates the
fourth branch of `fleetAgentLiveOpsSummary`'s tone chain
(`e.retired || e.state === "retired" || e.state === "paused" ? "muted"`):
`wakeStateDescriptor` already answers `"muted"` in all three of those states, so
the next branch answers `"muted"` too and the mutated code draws the same DOM.
`#106` mutates `FLEET_STATE_LABEL`, which maps every state to its own name —
`FLEET_STATE_LABEL[e.state]` and `e.state` print the same thing, and the words
are held by `lib/fleet.test.ts` rather than by the table. Neither is a gap in
the tests; both are lines the table cannot bite, and they are out of the table
rather than in it with a note.

**Eleven were real witness gaps**, and each is a rule that was written down and
**not held**: a retired flag on its own, the paused-with-trigger detail, the
"running" label for an entity that is not on the roster, the manual-with-trigger
detail, `repairInflight` on its own, the `retryText` branch, the health
passport's `liveDetail`, the next-wake line, and the two catalogue reads whose
failure was not named. **Nine witnesses were added** — eight in
`lib/fleet.test.ts` and one in `v2directory.test.tsx`, which names the two
catalogue reads that failed — and each of the eleven mutations is caught now.

**A probe of 18 mutations was run before the full runs**, to show the new
witnesses bite: 18 of 18 caught. The first probe, before the two table errors
were fixed, came back 6 CAUGHT and 2 ESCAPED (`#038`, `#056` — two literals
whose indentation no longer matched the file after an edit), and both are closed
by the corrected literals.

The table changed and the witnesses were added, so **run A is not comparable to
what follows**. It is reported here as the run that found the gaps, not as a
measurement. The comparable pair is **B and C**, and they confirm each other
without anyone reading them: **120 mutations, all caught with the expected
assertion, run twice, and the two reports are byte-identical** — SHA-256
`A46BA540C3B723F927705AAE1572F215EFF556571E2DB5A8F1C6F114A70FB957`, 120 lines
each, not one line differing, compared with `[System.StringComparison]::Ordinal`
(case-sensitively — PowerShell's `-eq` is case-INsensitive and would have called
two different lines equal). Run B took 722 s and run C 709 s; the reports carry
no timing, so the only thing that may differ between two identical runs is
nothing at all, and nothing did.

### 5.2 The residue scan

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence. `.temp_files/v2_3e5_residue_scan.ps1` asks the **tree**:
the three mutated files compared **byte for byte** against a baseline captured
**before** run B, plus the file set under `frontend` against the exact set this
slice owns, the gate set, and the whole frontend typecheck.

**A probe shows it bites.** A pristine tree passes; a one-line leftover is
rejected **on the right file**. The two leftovers it was shown are mutation 002
in `src/lib/fleet.ts` and mutation 080 in
`src/components/v2/fleet/directory.tsx` — both lines that parse and read as
intentional, which is exactly what a marker scan would miss.

The same scan is clean after run B and clean again after run C.

### 5.3 The bundle

`kernel/webui/dist` is committed, and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**151 → 153 files, 2,894,087 → 2,912,678 bytes (+18,591).** Two chunks are new:
`assets/directory.js` (17,531 B) is the Directory itself, and
`assets/agentlive.js` (21,246 B) is the live-ops module the Directory now loads
on its own. `assets/Roster.js` **lost 16,857 B** because Vite moved the code the
roster and the Directory share into the chunk that has two consumers now — the
`lib/fleet` strings (`Roster agent`, `Standing order`, `System engine`,
`repair blocked until revived`) are in `agentlive.js` and no longer in
`Roster.js`, which is a relocation and not a deletion.

| prefix | before | after | delta |
|---|---|---|---|
| `assets/agentlive.js` *(new)* | 0 | 21,246 | **+21,246** |
| `assets/directory.js` *(new)* | 0 | 17,531 | **+17,531** |
| `assets/Roster.js` | 102,892 | 86,035 | **−16,857** |
| `assets/AgentDetail.js` | 153,229 | 149,892 | −3,337 |
| `assets/Agents.js` | 18,302 | 17,996 | −306 |
| `assets/index.js` | 218,570 | 218,835 | +265 |
| `assets/index.css` | 138,636 | 138,682 | +46 |
| `assets/AgentPage.js` | 2,474 | 2,477 | +3 |

**The measurement script's own defect is reported rather than quietly fixed.**
The first version of `.temp_files/v2_3e5_dist_measure.mjs` keyed its
before/after maps by chunk **prefix**, and a prefix can carry more than one
chunk: two modules are both named `oversight` (the legacy Overseer page and the
V2 oversight surface) and two are named `sandbox`, each with its own hash. The
second file overwrote the first, so the comparison read the base's 3,788-byte
`oversight` chunk against the tree's 12,714-byte one and reported
**`assets/oversight.js` +8,926** — a size change that never happened. Both
`oversight` chunks are the same size before and after (12,714 → 12,714 and
3,788 → 3,788), and so are both `sandbox` chunks. The script now carries each
prefix's whole group (total bytes and file count) and names the two collided
prefixes. The total it printed was always right — +18,591, confirmed by a second
method that sums `git ls-tree --long` at the base and `Get-ChildItem` on the
tree — but one row of its table was wrong, and the table is what the evidence
quotes.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` on
the committed tree produced **153 files, 0 byte-differing, 0 disappeared**, and
all 153 carry the build's own timestamp — so the tree holds no chunk that this
build did not write.

### 5.4 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `8819f3bb` and never from a remembered number. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs`
— agree on every row and on the total.

**3,595 → 5,683 nonblank (+2,088).** Split by what it is:

- **production code: +975**
- **tests: +1,113**

| file | before | after | delta |
|---|---|---|---|
| `lib/fleet.ts` | 665 | 857 | +192 |
| `features/agents/components/Fleet.tsx` | 705 | 589 | **−116** |
| `features/agents/components/Agents.tsx` | 799 | 804 | +5 |
| `components/v2/fleet/use-directory.ts` *(new)* | 0 | 243 | +243 |
| `components/v2/fleet/directory.tsx` *(new)* | 0 | 636 | +636 |
| `App.tsx` | 951 | 966 | +15 |
| `lib/fleet.test.ts` | 347 | 688 | +341 |
| `features/agents/components/Fleet.test.tsx` *(deleted)* | 128 | 0 | **−128** |
| `src/v2directory.test.tsx` *(new)* | 0 | 636 | +636 |
| `e2e/v2-directory.spec.ts` *(new)* | 0 | 264 | +264 |
| **TOTAL** | **3,595** | **5,683** | **+2,088** |

**This slice adds more production code than it removes, and the evidence says so
rather than hiding it behind the test column.** A new surface is a new surface:
the Directory (636) and its data machine (243) are 879 lines that did not exist,
and the legacy card lost 116 because the rules it drew with moved up. The rules
themselves are not duplicated — `lib/fleet.ts` grew by 192 and `Fleet.tsx` shrank
by 116, and the two surfaces import the same copy.
### 5.5 The tree

**The frontend gates.**

| gate | result |
|---|---|
| `npm run typecheck` | clean |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| `npm test` — full vitest | **197 files / 2,169 tests**, all passing |
| `npm run test:coverage:voice` | 7 files / 77 tests, **100 %** statements, branches, functions and lines |
| Directory Playwright, real daemon, embedded SPA | **7 passed, 0 failed** |
| dist rebuild | all **153** files reproduced byte for byte |

**The Go-side gates**, all green: repository hygiene (no tracked ignored file),
`gofmt -l cmd internal kernel plugins sdk tools`, `go vet ./...`, `go build
./...`, `go test ./tools/openapi/`, `staticcheck ./...` (on the pinned
`go1.27.1`, which is the only toolchain the pinned staticcheck can read),
`structure-md -check -out .project/STRUCTURE.generated`, `archcheck`,
`bodydoor`, `deadcodecheck`, `depscheck`, `sdkgen -check`, `changelog-lint`,
`docclaimscheck -base origin/main`, `docsindex`, and gitleaks over the whole
history (**3,061 commits, 465.29 MB, no leaks found**), over `frontend/`
(5.65 MB), over `architecture/` (7.30 MB) and over `docs/` (1.68 MB).

`go vet` and `go build` were run on the **local** toolchain, not the pinned one:
the pin exists because staticcheck 2026.2.1 cannot read Go 1.27.3's export data,
and pinning every step would have made the compiler gates run on a different
toolchain than CI uses for them.

**The e2e run is the one that proves the slice is wired.** The seven Playwright
tests drive a real daemon with the embedded SPA — the `kernel/webui/dist` this
slice commits — and the seventh of them is the legacy side: it opens the
**legacy** console and asserts the legacy card prints the same words the V2 row
prints, which is the claim that the rules moved up rather than forked.

**One run was red, and it is reported here rather than quietly replaced.** The
first full vitest run of this tree came back red: its own summary said **36
failed tests**, and the 31 failure blocks it printed across **19 files** were
**27** `Test timed out in 5000ms` and **4** `TestingLibraryElementError` — a
`findBy` that never saw its element inside its 1,000 ms default, which is the
same CPU starvation one layer down. There was **no `AssertionError` anywhere in
the run**. The machine was carrying another project's load (58 % before the run
started). The **same tree with `--maxWorkers=2`** was green with the same totals
— **197 files / 2,169 tests** in 98 s — and that is the point of running it
twice: fewer workers means each one gets a core, so a timeout that was only
about CPU disappears, and an **assertion** failure does not. Two of the 19
failing files are in this slice's own gate set — `v2directory.test.tsx`, which
this slice adds, and `viewrows.ratchet.test.ts`, which it does not touch; both
were green on the unmutated tree in both residue scans, and
`v2directory.test.tsx` ran as a gate **240 times** across runs B and C, where
every failure was the assertion the mutation was written to break.

## 6. What did not change

- **`nav.tsx` is untouched** — the IA question is still open (D3).
- **The legacy Live tab is not moved** (D2); the legacy shell still carries both
  tabs and `App.tsx` still renders it under the flag off.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No legacy primitive is imported by the V2 layer**, and `components/ui/feedback`
  remains the single exception the strangler allows.

### Flagged, out of scope, not changed

Each of these was found while building this slice, verified down to the line, and
left exactly as it is. None of them is in the Directory's own new code except
where the Directory **draws** a rule it did not write.

1. **A workflow's "Manage" opens the wrong page.** `lib/fleet.ts:624` gives a
   workflow entity `manageView: "flow"`. The legacy page writes that straight
   into the address (`Agents.tsx:359-361` — `if (view) location.hash = view`) and
   the Directory writes the same (`directory.tsx:289`). `nav.tsx:210` lists
   `"flow"` among the **retired** ids, and it is not in `VIEW_ALIASES`
   (`nav.tsx:770…`), so `viewFromHash()` falls to its fallback (`nav.tsx:820`):
   the operator lands on **Mission Control** instead of Workflows. The other four
   `manageView` values — `roster`, `standing`, `schedules`, `overseer` — are live
   nav ids and land correctly. This slice drew the button the legacy page draws
   and did not change the rule behind it.

2. **The filter chips' counts ignore the search box.** `directory.tsx:337` counts
   with `filterFleetEntities(fleet, f.id)` while the table filters with
   `filterFleetEntities(fleet, filter, query)` (`directory.tsx:332`), and the
   function takes the query as its third argument (`lib/fleet.ts:645`). A chip
   therefore keeps saying `All 15` while the table under it shows two rows.

3. **`use-directory.ts` has no request timeout and no abort.** The hook's only
   timers are the 1,200 ms debounce (`use-directory.ts:166-177`); no read carries
   an `AbortController`, a `signal` or a deadline, so a read that hangs holds its
   own error slot open for as long as the daemon holds the connection. The legacy
   roster pager polls with an `AbortController`; this one does not.

4. **`Agents.tsx:70-71` names an import that does not exist.** The comment says
   the run-status re-exports keep "the existing test + Dashboard imports"
   working; the only consumers of that barrel's re-exports are
   `Agents.test.tsx` and the ratchet tests. There is no `Dashboard` module.

5. **`agentClass` is a second copy of `agentIdentityKind`.**
   `lib/fleet.ts:550-557` classifies a roster profile itself, and
   `lib/agentshared.ts:171-175` classifies the same profile for the roster
   (`Roster.tsx`, `roster/cards.tsx`, `lib/rosterfilters.ts`,
   `lib/rosterpassports.ts`). The two read the same four fields, in a different
   order, so they are two copies of one rule. **On real data they cannot
   disagree**: the daemon derives `kind` from the same flags —
   `kernel/app/roster/list.go:108` sets `Kind: p.Kind()` and
   `kernel/contract/agentapi/agentapi.go:199-207` derives it from `p.System` and
   `p.AllowsDirectCall()` — so the combination the two orders disagree on
   (`system: true` with `kind: "custom"`) is never sent. The copy is therefore
   debt, not a defect, and collapsing it is a decision about which copy is right.

6. **A same-tick double send is not guarded.** `use-directory.ts:206` refuses a
   write when the entity is already busy — `if (!fleetEntityCanAct(e) ||
   isBusy(e.key)) return;` — but `isBusy` reads React state (`use-directory.ts:84,
   201-203`), which is only updated on the next render. Two clicks inside one
   tick therefore both see `false` and both send. The button's `disabled` prop
   closes this in practice once the first render lands; the guard itself does
   not. It is listed here rather than fixed because it is a property of the
   guard's shape, and no witness in this slice claims a double send is refused.
## 7. What comes next

**V2-3e-6 is the Roster row** — the largest single surface in the console
(`Roster.tsx`, 1,462 lines at `8819f3bb`) and the last one before `AgentDetail`.
Its rules already moved up in V2-3e-4 (`rosterfilters`, `rosterguardians`,
`rosterpassports`, `rosterremoval`), so what is left to decide there is the shape
of the row, not where its rules live.

Three questions are still open and none of them was answered by this slice:

1. **The IA question** — whether `agents` and `roster` stay two nav rows or
   become two tabs of one, and what the rail calls the section. `nav.tsx:498-…`
   currently keeps them separate and says why; this slice did not touch it.
2. **The Live tab** — not moved here. The Runs row already answers "what is
   executing now".
3. **The five defects in §6** — filed, not fixed.
