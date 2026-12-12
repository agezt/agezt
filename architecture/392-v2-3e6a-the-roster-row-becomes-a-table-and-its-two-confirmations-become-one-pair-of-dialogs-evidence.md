# V2-3e-6a — Fleet, part seven: the Roster row becomes a table, and its two confirmations become one pair of dialogs

> Every number below was measured on the tree this slice commits, after the
> mutation runs, the residue scan, the rebuild and the measurement — and each
> one has a second, independent witness behind it.

## 1. What was there

V2-3e-5 left the Agents row as the Directory, and the Roster row still had **no
V2 surface at all**: under `?v2=1`, `active === "roster"` fell through the V2
dispatch chain in `App.tsx` and rendered the legacy page — the largest single
surface in the console (`Roster.tsx`, 1,432 nonblank lines at `c0e4294d`).

- **`features/agents/components/Roster.tsx`** answered "which identities do I
  have, and what is each one bound to?" with a wall of glass cards: one card
  per identity, each carrying an avatar, a wake band, up to eighteen pills, a
  fourteen-pair detail disclosure and eight icon buttons.
- **Its census was eight metric cards**, five of them zero and the eighth
  stranded alone on a second row.
- **Its two confirmations were hand-rolled `role="dialog"` panels drawn inline
  in the page body** (`Roster.tsx:820` and `Roster.tsx:883` at `c0e4294d`): no
  focus trap, no Escape handling, no scroll lock, no focus restore, no portal —
  a panel that sat in the document flow and was dismissed by a Cancel button.
  They were the page's two entries in the `src/ds.v2.test.ts` ledger.
- **The rules the card drew with had already moved up in V2-3e-4**
  (`rosterfilters`, `rosterguardians`, `rosterpassports`, `rosterremoval`), but
  **eight of them had not**: the row window (`ROSTER_CARD_WINDOW = 60`,
  `Roster.tsx:137`), the eight census counts (`Roster.tsx:553-559`), the two
  shared-guardian roll-ups (`Roster.tsx:571` and `Roster.tsx:582`), the
  graveyard band (`Roster.tsx:611`), and the removal plan's input, default
  cascade and toggle items.
- **The impact list and the cleanup toggle were a second pair of components**
  in `roster/cards.tsx`, and each drew its own "the first eight, then N more"
  window — the same window twice in one file.

Two defects in the legacy **reading** were carried by a second copy of it, and
this slice's data machine is where they stop:

- **A failed catalogue read rendered "none of those".** `/api/skills`,
  `/api/board` and `/api/schedules` were read through one `Promise.all` with a
  `.catch(() => ({ …: [] }))` on each of the three (`Roster.tsx:243-247` at
  `c0e4294d`), so a daemon that could not answer the board drew a roster with
  an empty inbox, and one that could not answer the schedules drew every
  identity with no schedule pressure — both indistinguishable from a roster
  that genuinely has none.
- **A hung read froze the whole page.** Those three reads had no client-side
  cap at all, and the one signal they shared was aborted by the NEXT poll, so a
  read that never answered cancelled itself every eight seconds and the page
  never painted.

And two defects in the legacy **census** were the same shape:

- **A chip could promise a row its bucket did not contain.** The page counted
  "paused" as `!p.enabled`, which is true for a profile whose `enabled` is
  simply absent, while the filter asks `enabled === false`.
- **Every card printed the same sentence.** The fleet ships seven system
  guardians with the same caps, so each card drew the same amber "daily cap too
  high, run cap too high" banner — seven copies of one sentence, directly under
  the roll-up panel that already says it.

## 2. The decisions this slice carried

### D1 — the scope is the table and the two confirmations; the form is V2-3e-6b

The V2 Roster row is a **table plus the two confirmation dialogs**. The
create/edit form is its own slice, which means that under `?v2=1` the Roster
row has **no "New agent" and no "Edit"**: `/api/agents/add` and
`/api/agents/edit` are still reached only from the legacy form, which the
console still serves while the flag is off.

This is a **capability gap that was chosen, not an omission** — the question
that would have settled it went unanswered and the slice went with the
proposed option rather than stopping. It is the first thing a reviewer should
check, and §6.1 carries it.

### D2 — one implementation, two shells

The two confirmations are Radix `Dialog`s in
`components/v2/fleet/roster-dialogs.tsx`, written **once** and opened by
**both** the V2 row and the legacy page. The hand-rolled panels are deleted,
`roster/cards.tsx` lost the impact list and the cleanup toggle that only they
drew, and the `ds.v2` ledger entry for `Roster.tsx` went from **2 to 0** in the
same slice.

### D3 — the eight rules that were still in the feature move up

| moved | from |
|---|---|
| `ROSTER_ROW_WINDOW = 60` | `Roster.tsx`'s `ROSTER_CARD_WINDOW` |
| `rosterFilterBuckets` (the nine buckets, their labels, their counts, and the rule that an empty bucket is not offered) | `Roster.tsx`'s eight census counts and its filter chips |
| `sharedGuardianNoise` | `Roster.tsx:571` (an inline IIFE) |
| `sharedSystemPolicy` | `Roster.tsx:582` (an inline IIFE) |
| `rosterGraveyardAgents` | `Roster.tsx:611` (an inline `useMemo`) |
| `agentImpactInput` | `Roster.tsx`, where the same twenty-line mapping was written **twice** — once for retirement, once for removal |
| `agentRemovalDefaultCascade` | `Roster.tsx`'s removal draft |
| `agentRemovalToggleItems` | `Roster.tsx`'s removal toggles |

`Roster.tsx` imports them and owns none of them. What stays in the feature is
presentation: the new `FILTER_ICON` map the legacy chips still need.

### D4 — the V2 data machine fixes the reading; the legacy page's own reading is not touched

`use-roster.ts` reads the same four endpoints and keeps the legacy page's
cadences — the roster every 8 s, an SSE patch folded into the profiles before
the list is sorted, and a 1200 ms debounced reload on the events that change
the catalogue. What is new is that **every read carries its own failure and its
own timeout**, and that **a failed read leaves the number it fed alone**: wiping
the inbox count to zero would draw "no messages" for a daemon that simply did
not answer.

The legacy page's copy of that reading is **not** changed; it dies in V2-4
(§6.2).

### D5 — two behaviour changes in the retirement dialog

1. **It draws only the groups this identity actually has.** The legacy page
   drew all nineteen whenever ANY of them was non-empty — fourteen boxes
   reading "0" around the two that carried news.
2. **It stays open until the write has answered.** The legacy page closed it
   first, so a failed retirement left the operator looking at a roster that
   still had the identity, with no way to see why.

Both are changes on the **legacy shell too**, because the legacy page opens the
same dialog.

### D6 — the repair reason is kept byte-identical to the legacy page's

`use-roster.ts:296-299` sends `operator requested repair from ${slug} roster
card` — the legacy page's wording, kept so the daemon's journal carries **one**
sentence for one operator action from either shell. The V2 row is a table and
not a card, so the word is wrong there; the sentence is right in the journal,
and the sentence is what was kept (§6.3).

### D7 — `nav.tsx` is not touched

The open IA question from V2-3e-4 — whether `agents` and `roster` stay two nav
rows or become two tabs of one, and what the rail calls the section — is still
open, so this slice changes no nav row.

### D8 — no avatar, no inline activity panel, no search box

The legacy card's avatar is not drawn; a table row has no avatar to draw. The
**inline activity panel is not moved**: `AgentActivity` is a feature component
and the shared layer may not reach into a feature (R2, `src/boundaries.test.ts`),
so a row opens the **identity page** instead, which answers the same question
with the same data. The search box is not moved either; the buckets are the
filter row.

## 3. What this slice built

### 3.1 `components/v2/fleet/use-roster.ts` — the data machine

One hook, 437 nonblank lines: the four reads through `Promise.allSettled`, each
with its own `timeoutMs` (**agents 5000**, the three catalogue reads **6000**)
and the shared per-reload `AbortController` that lets the next tick supersede
the one in flight; four failure slots (`profilesErr`, `skillsErr`, `boardErr`,
`schedulesErr`); the live patches folded in before the sort; a busy set keyed by
identity, so two rows are two spinners; and the **nine writes** — revive,
enable/pause, wake, repair, quiet the noisy guardians, pause one identity's
frequent schedules (behind a confirmation), retire, remove, and the two impact
reads that open the dialogs.

### 3.2 `components/v2/fleet/roster.tsx` — the row

822 nonblank lines. The buckets are the filter row, and each chip's count is the
filter's own answer; the table draws one row per identity (identity · state ·
bound to · needs attention · actions); a row expands into the identity's own
configuration and its soul; the guardian-noise roll-up and the graveyard band
sit above the table; the 60-row window has a *Show more rows (N hidden)* footer
that resets when the bucket changes; and the three states above the census are
the roster read's own error, the loading state, and the list of catalogue reads
that failed — plus the note that the rows below are the last roster this console
read when a later roster read fails.

### 3.3 `components/v2/fleet/roster-dialogs.tsx` — the two confirmations

641 nonblank lines, one implementation for both shells: `RetireAgentDialog`
(the nineteen groups retirement touches, drawn only when non-empty, with the
operator's reason) and `RemoveAgentDialog` (the eight cleanup toggles, the
eleven groups removal never cleans, and the cascade the dialog builds and hands
to `onConfirm`). `ItemWindow` is the "first eight names, then how many it hid"
window, **once** — it was written twice in the legacy card components.

Each dialog owns a **draft** built from what it was opened with, and the caller
renders it keyed by the target's slug, so a dialog can never delete the previous
identity's resources.

### 3.4 The four `lib/roster*.ts` additions

Pure rules only — no reading, no writing, no React: the row window and the
bucket list (`rosterfilters.ts`), the two shared-guardian roll-ups
(`rosterguardians.ts`), the graveyard band (`rosterpassports.ts`), and the
impact input, the default cascade and the toggle items (`rosterremoval.ts`).
Both shells read the same copy.

### 3.5 `src/v2roster.test.tsx` — the surface's witnesses

29 tests in three describes: *the roster rules both shells read*, *the V2 Roster
row*, and *the roster dialogs are one implementation*.

### 3.6 `e2e/v2-roster.spec.ts` — the real thing

8 Playwright tests against a real daemon with the embedded SPA: the row and its
buckets, the named failed catalogue read, the failed roster read, a bucket
filter whose chip count is the number of rows it shows, a retirement with the
operator's reason, a removal with the cascade the dialog built, a read of the
real daemon's own answers with no route in the way, and — the eighth — the
**legacy** roster's removal confirmation, which is now the same Radix dialog.

## 4. The gates

| Gate | What it holds |
|---|---|
| `src/v2roster.test.tsx` (new, 29 tests) | the row's own behaviour — the buckets and their counts, the window, the row and its expansion, the three states, the graveyard band, the nine writes, and the two dialogs |
| `src/features/agents/components/Roster.test.tsx` (59 tests) | the legacy page still reads the same rules through `lib/` and opens the same dialogs |
| `src/boundaries.test.ts` | R2: `components/` and `lib/` import no feature, and the `ALLOWED` list is empty |
| `src/ds.v2.test.ts` | no legacy primitive in the V2 layer, no hand-rolled dialog, no native `<select>` above 6, no `role="menu|listbox|switch|combobox"` — and the ledger entry for `Roster.tsx` is gone |
| `src/tokens.v2.test.ts` | no legacy flat colour name and no raw colour literal in a V2 file |
| `src/app/api/payloadtypes.ratchet.test.ts`, `src/app/api/viewrows.ratchet.test.ts` | no new own-type declaration in the new files, and the path-keyed pins still hold |

## 5. The proof

### 5.1 The mutation table

**78 mutations** over **8 files**, asked of **7 gates** — and the gate set is
the same array for every mutation, because narrowing it per mutation would let a
mutation "pass" by being run against the wrong tests. A harness that cannot
tell its own failure from a catch reports a green run over a red tree, so the
outcomes are separated: `CAUGHT` (a gate's assertion failed **and** the failing
test is the one that owns this rule — its name carries the expected text),
`ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND` and `UNKNOWN`. A crash is never
a catch.

| range | what it breaks |
|---|---|
| 001–006 | `lib/rosterfilters.ts` — the row window, the bucket list and its counts, and the paused / direct / mailbox branches |
| 007–010 | `lib/rosterguardians.ts` — `sharedGuardianNoise` (the two-guardian floor, the all-agree rule) and `sharedSystemPolicy` (the same floor, the uniformity test) |
| 011–014 | `lib/rosterpassports.ts` — `rosterGraveyardAgents`: newest first, the tie-break by slug, the cap, and the retired filter |
| 015–027 | `lib/rosterremoval.ts` — the impact input's holes, the default cascade (authored memory, standing, sub-agents), the toggle items' tree, `blockedBySubagents`, the cascade presets, and the decision summary's words |
| 028–039 | `use-roster.ts` — the board read's failure, the roster read's failure, the retirement dialog staying open, the wake / repair / enable payloads, the two schedule-enable writes, the confirm before pausing schedules, the impact read's failure, and the removal draft and write |
| 040–049 | `roster-dialogs.tsx` — the retirement groups filtered to the non-empty, the eight-name window and its "N more", the blocked-by-tree button, the decision banner, both confirms, the impact-error branch, and the cascade toggles |
| 050–073 | `roster.tsx` — the chips, the window and its footer, the wake/repair gating and their titles, the identity page, the row expansion and its rows, the named failed reads, the roster error, the graveyard band, the state word, the lifecycle badge, the inbox count, and the quiet-guardians button |
| 074–078 | `features/agents/components/Roster.tsx` — the shared dialog (the ledger entry), the legacy removal draft, the shared guardian noise, the shared system policy, and the graveyard band |

**The first run of this table earned its findings.** It came back **75 CAUGHT,
2 ESCAPED, 1 UNKNOWN** over 78 mutations in 465 s, and the three were not the
same kind of thing.

**`#077` was a harness bookkeeping error, not a witness gap.** The mutation
(`sharedSystemPolicy(list)` → a fixed all-null answer) *was* caught by the legacy
suite, but the `own` text the table carried named a test that does not exist, so
the harness could not confirm the catch and reported `UNKNOWN`. The `own` text
now names the test that actually holds the rule —
`Roster drops the identity chips every system guardian shares, and keeps the odd
one out` — and the mutation is `CAUGHT`.

**`#076` and `#078` were real witness gaps**, and each is a rule that was
written down and **not held**:

- `#076` replaces `sharedGuardianNoise(list, schedulePressure)` with `null`, so
  every card's shared noise banner disappears. Nothing said that the banner is
  printed **once** for the fleet and repeated by no card.
- `#078` windows the legacy graveyard band at **one** identity instead of six.
  Nothing said the band is a window and that the census still counts them all.

**Three witnesses were added** to `Roster.test.tsx` — *says the guardian noise
every card shares once, and no card repeats it*, *keeps the noise banner of the
guardian that is NOT like the others*, and *windows the graveyard band at the
six most recently retired, and the census still counts them all* — and each of
the two mutations is caught now. `Roster.test.tsx` is **59 tests, all green**.

The table changed and the witnesses were added, so **run A is not comparable to
what follows**. It is reported here as the run that found the gaps, not as a
measurement. The comparable pair is **B and C**, and they confirm each other
without anyone reading them: **78 mutations, all caught with the expected
assertion, run twice, and the two reports are byte-identical** — SHA-256
`8BB0D371BB20DF1155572C1606C44D4DAC5211FA98155E2E719586E695BBBBDA`, 78 lines
each, **0 lines differing** under `[System.StringComparison]::Ordinal`
(case-sensitively — PowerShell's `-eq` is case-INsensitive and would have called
two different lines equal), and the two file hashes are equal as well. Run B
took 468 s and run C 456 s; the reports carry no timing, so the only thing that
may differ between two identical runs is nothing at all, and nothing did.

**What the table does not cover is said rather than implied.** The poll cadence
(8 s), the 1200 ms debounce, the two `timeoutMs` values and the abort/supersede
logic in `use-roster.ts` are **not** in the table, because no witness in this
slice claims them; the same is true of the dialogs' `key={slug}` and its
`[slug]` effect, which are two mechanisms for one outcome and are therefore
pinned once (through the rebuilt draft) and not twice (§6.4).

### 5.2 The residue scan

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence. `.temp_files/v2_3e6a_residue_scan.ps1` asks the
**tree**: the eight mutated files compared **byte for byte** against a baseline
captured **before** run B, plus the file set under `frontend` against the exact
set captured at the same moment, the seven gates, and the whole frontend
typecheck.

**A probe shows it bites.** A pristine scratch tree passes (exit 0); a one-line
leftover is rejected **on the right file** — mutation 001 in
`src/lib/rosterfilters.ts` (`ROSTER_ROW_WINDOW = 60` → `6`) and mutation 054 in
`src/components/v2/fleet/roster.tsx` (`matched.slice(0, win)` → `matched`),
both lines that parse and read as intentional, which is exactly what a marker
scan would miss.

The scan after run C: **8 files compared, 14 frontend file-set lines before and
14 now, the gate set green, the typecheck clean — NO RESIDUE.**

### 5.3 The bundle

`kernel/webui/dist` is committed, and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**153 → 155 files, 2,912,678 → 2,937,995 bytes (+25,317).** Two chunks are new:
`assets/roster.js` (24,203 B) is the V2 row, and `assets/roster-dialogs.js`
(34,030 B) is the shared dialogs — the chunk **both** shells load, which is why
`assets/Roster.js` **lost 33,718 B** (86,035 → 52,317): the code the legacy page
and the V2 row now share is in `roster-dialogs.js` and no longer in `Roster.js`,
which is a relocation and not a deletion.

| prefix | before | after | delta |
|---|---|---|---|
| `assets/roster-dialogs.js` *(new)* | 0 | 34,030 | **+34,030** |
| `assets/roster.js` *(new)* | 0 | 24,203 | **+24,203** |
| `assets/Roster.js` | 86,035 | 52,317 | **−33,718** |
| `assets/index.css` | 138,682 | 139,162 | +480 |
| `assets/index.js` | 218,835 | 219,108 | +273 |
| `assets/AgentDetail.js` | 149,892 | 149,934 | +42 |
| `assets/controls.js` | 4,517 | 4,524 | +7 |
| `assets/schedule-form.js` | 28,149 | 28,154 | +5 |
| `assets/policy-dialogs.js` | 12,534 | 12,529 | −5 |

**Two prefixes carry more than one chunk** — `oversight` (the legacy Overseer
page and the V2 oversight surface) and `sandbox` — and both are **unchanged in
total** (16,502 → 16,502 and 13,049 → 13,049), which is the collision the
measurement script reports rather than silently pairing one chunk against the
other.

The total is confirmed by a second method: `git ls-tree -r --long HEAD --
kernel/webui/dist` at the base (153 files, 2,912,678 B) against
`Get-ChildItem -Recurse` on the tree (155 files, 2,937,995 B) — **+2 files,
+25,317 B**, the same numbers.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build` on
the committed tree produced **155 files, 0 byte-differing, 0 disappeared**.

### 5.4 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `c0e4294d` and never from a remembered number. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs`
— agree on every row and on the total.

**5,264 → 7,954 nonblank (+2,690).** Split by what it is:

- **production code: +1,688**
- **tests: +1,002**

| file | before | after | delta |
|---|---|---|---|
| `lib/rosterfilters.ts` | 54 | 99 | +45 |
| `lib/rosterguardians.ts` | 269 | 311 | +42 |
| `lib/rosterpassports.ts` | 178 | 195 | +17 |
| `lib/rosterremoval.ts` | 132 | 222 | +90 |
| `components/v2/fleet/roster-dialogs.tsx` *(new)* | 0 | 641 | +641 |
| `components/v2/fleet/use-roster.ts` *(new)* | 0 | 437 | +437 |
| `components/v2/fleet/roster.tsx` *(new)* | 0 | 822 | +822 |
| `features/agents/components/Roster.tsx` | 1,432 | 1,085 | **−347** |
| `features/agents/components/roster/cards.tsx` | 109 | 39 | **−70** |
| `App.tsx` | 966 | 977 | +11 |
| `features/agents/components/Roster.test.tsx` | 1,750 | 1,839 | +89 |
| `src/ds.v2.test.ts` | 374 | 379 | +5 |
| `src/v2roster.test.tsx` *(new)* | 0 | 601 | +601 |
| `e2e/v2-roster.spec.ts` *(new)* | 0 | 307 | +307 |
| **TOTAL** | **5,264** | **7,954** | **+2,690** |

**This slice adds more production code than it removes, and the evidence says so
rather than hiding it behind the test column.** A new surface is a new surface:
the row (822) and its data machine (437) are 1,259 lines that did not exist. The
legacy page lost 347 and its card components 70 — **417 nonblank lines** — because
the two confirmations, the impact list, the cleanup toggle, the census counts,
the two guardian roll-ups and the graveyard band stopped being drawn there. The
rules are not duplicated: the four `lib/roster*.ts` files grew by 194 in total
and the legacy page reads the same copy.

### 5.5 The tree

**The frontend gates.**

| gate | result |
|---|---|
| `npm run typecheck` | clean |
| `npm run deadcode` (knip) | `{"issues":[]}` |
| the 7 gate files, targeted | **7 files / 115 tests**, all passing |
| `npm test` — full vitest (`--maxWorkers=2`) | **198 files / 2,201 tests**, all passing, 96.20 s |
| `npm run test:coverage:voice` | 7 files / 77 tests, **100 %** statements (553/553), branches (434/434), functions (154/154) and lines (470/470) |
| Roster Playwright, real daemon, embedded SPA | **8 passed, 0 failed** |
| dist rebuild | all **155** files reproduced byte for byte |

**One number in this table was wrong and is corrected here rather than left
standing.** The targeted gate count was first measured as *7 files / 112 tests*
— a figure taken **before** the three witnesses of §5.1 were added, and therefore
stale by exactly those three. Re-measured on the tree this slice commits it is
**7 files / 115 tests**: 29 in `v2roster.test.tsx`, 59 in `Roster.test.tsx` and
27 across the five boundary/design-system/token/ratchet gates. The table carries
the re-measured number.

**The Go-side gates**, all green: repository hygiene (0 tracked ignored files),
`gofmt -l cmd internal kernel plugins sdk tools`, `go vet ./...`, `go build
./...`, `go test ./tools/openapi/`, `staticcheck ./...` (on the pinned
`go1.27.1`, which is the only toolchain the pinned staticcheck can read),
`structure-md -check -out .project/STRUCTURE.generated`, `archcheck` (348
packages placed, 0 allowlisted violations), `bodydoor` (22 request-body reads,
all behind a door), `deadcodecheck`, `depscheck` (24 core dependencies, all
justified), `sdkgen -check`, `changelog-lint`, `docclaimscheck -base
origin/main`, `docsindex`, and gitleaks over the whole history (**3,063 commits,
466.84 MB, no leaks found**) and over `frontend/` (5.77 MB).

`go vet` and `go build` were run on the **local** toolchain, not the pinned one:
the pin exists because staticcheck 2026.2.1 cannot read Go 1.27.3's export data,
and pinning every step would have made the compiler gates run on a different
toolchain than CI uses for them.

**The e2e run is the one that proves the slice is wired.** The eight Playwright
tests drive a real daemon with the embedded SPA — the `kernel/webui/dist` this
slice commits — and the eighth of them is the legacy side: it opens the
**legacy** console and asserts that the removal confirmation there is the same
Radix dialog, which is the claim that the two confirmations moved up rather than
forked.

## 6. What did not change

- **`nav.tsx` is untouched** — the IA question is still open (D7).
- **The create/edit form is not moved** (D1); the legacy shell still carries it.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **No legacy primitive is imported by the V2 layer**, and
  `components/ui/feedback` remains the single exception the strangler allows.

### Flagged, out of scope, not changed

Each of these was found while building this slice, verified down to the line,
and left exactly as it is.

1. **The V2 Roster row cannot create or edit an identity.** Under `?v2=1` the
   row has no "New agent" and no "Edit", and `/api/agents/add` and
   `/api/agents/edit` are reached only from the legacy form. The question that
   would have settled whether to close the gap in this slice or the next went
   unanswered, and the slice went with the proposed option. **V2-3e-6b is the
   form**, and until it lands an operator who wants a new identity must turn the
   flag off. This is the one a reviewer should check first.

2. **The legacy shell still answers a failed catalogue read with an empty
   list.** `Roster.tsx:229-233` is unchanged: one `Promise.all` with
   `.catch(() => ({ …: [] }))` on `/api/skills`, `/api/board` and
   `/api/schedules`, and no client-side cap on those three. The V2 machine is
   where both defects stop; the legacy copy is not fixed here because the page
   is deleted in V2-4, and fixing it would mean a second copy of the reading
   that this slice deliberately did not write.

3. **The repair reason says "card" in a table.** `use-roster.ts:296-299` sends
   the legacy page's sentence verbatim, so the daemon's journal carries one
   wording for one operator action from either shell. The V2 row is a table, so
   the word is wrong on that surface and right in the journal.

4. **The dialogs' draft reset is written twice and pinned once.** The caller
   renders each dialog keyed by the slug, and each dialog also carries a
   `[slug]` effect that rebuilds its draft in place. The two are redundant with
   each other, so the mutation table pins the outcome — *the roster dialogs are
   one implementation rebuilds the removal draft for a new identity* — and
   cannot pin either mechanism on its own. A change that deleted one of the two
   would not be caught by this table.

5. **The retire dialog behaves differently on the legacy shell too** (D5): it
   draws only the groups the identity has, and it stays open until the write has
   answered. Both are deliberate, and both are visible to an operator who never
   turns the V2 flag on.

6. **`rosterFilterBuckets` computes each bucket twice.** The function decides
   whether a bucket is offered with `filterAgentRoster(...).length > 0` and
   then counts it again in the `map`. It is the same rule asked twice, so the
   two answers cannot disagree — which is the point — and the cost is one extra
   pass over the roster per bucket per render. It is listed rather than
   optimized because no witness in this slice claims a cost.

7. **The table does not cover the cadences or the timeouts.** §5.1 says which
   lines of `use-roster.ts` are mutated and which are not: the 8 s poll, the
   1200 ms debounce, the 5000/6000 ms timeouts and the supersede logic are
   written and **not held by a witness**, so they are reported as uncovered
   rather than as held.

## 7. What comes next

**V2-3e-6b is the Roster form** — create/edit on the V2 primitives, opened by
the V2 row **and** by the legacy page, which is what closes the capability gap
this slice left open (§6.1) and what would take the legacy page's remaining
hand-rolled form to zero.

Then **`AgentDetail`**, the last surface in the Fleet section.

Three questions are still open and none of them was answered by this slice:

1. **The IA question** — whether `agents` and `roster` stay two nav rows or
   become two tabs of one, and what the rail calls the section. This slice did
   not touch `nav.tsx`.
2. **The legacy Live tab** — still not moved (V2-3e-5).
3. **The seven items in §6** — filed, not fixed.
