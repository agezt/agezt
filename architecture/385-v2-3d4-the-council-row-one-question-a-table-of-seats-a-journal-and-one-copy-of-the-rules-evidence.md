# V2-3d-4 — Govern, part four: the Council row — one question, a table of seats, a journal, and one copy of the rules

> The fourth and last slice of the Govern section, and the one O10 made ride last:
> **Council is app state**, a live store the `payloadtypes` ratchet pins by path, so
> it could not share a review with a view. The legacy page was **545 nonblank
> lines** and owned every rule it drew — the round counts, the seat monogram's
> colour, the deliberation itself and a hand-rolled modal — in **one** component,
> exactly the shape the V2 layer cannot migrate (`src/boundaries.test.ts`, R2).
> The rules and the store move **up** first (`src/lib/council.ts`,
> `src/lib/councilStore.ts`, the `@pin` path moving with them), then the row is
> built around them, and the legacy page keeps its own chrome and nothing else.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2
> (C16), §6 (the V2-3d row) and §7 (O10). Siblings:
> [384-v2-3d3-…](384-v2-3d3-the-overseer-row-four-tables-a-graveyard-beside-the-live-roster-and-one-copy-of-the-rules-evidence.md),
> [383-v2-3d2-…](383-v2-3d2-the-policy-row-a-posture-a-deny-table-that-says-why-and-five-shared-dialogs-evidence.md).

---

## 1. What was there

The legacy Govern section is **2,488 nonblank lines** (Policy 777 · Council 545 ·
Overseer 533 · the council store 309 · Approvals 183 · ApprovalsBell 141), cut **by
surface** (O10). This slice is the Council surface:

| Piece | Nonblank lines |
|---|---|
| `features/council/components/Council.tsx` | 545 |
| `features/council/lib/council.ts` (the rules) | 198 |
| `features/council/lib/councilStore.ts` (the store) | 111 |

The two `lib/` files are the "council store 309" the plan counts. They were **not**
reachable from the V2 layer: `components/` and `lib/` may not import a feature
(R2), so a V2 council surface could not have reused a single rule — not the fold,
not the selectors, not the round counts.

| Piece | What it was |
|---|---|
| the **round counts** | `[0, 1, 2, 3, 4, 5]` — drawn inline, in the legacy page **and** nowhere else, and offering a `0` the daemon rewrites |
| the **seat monogram** | a raw `oklch()` hue per seat index (`hue = 250 + i * 47`) — fourteen hues that said nothing about the seat |
| the **deliberation** | `CouncilLive` + `SeatNode`, written into the page |
| the **seat editor** | a hand-rolled `CouncilModal` — `role="dialog"` outside the shared primitives |
| the **model choice** | the legacy `ModelPicker` chunk, a second picker beside the V2 one the Talk composer drew |

Two things were wrong rather than merely ugly.

**The console offered a round count the daemon does not run.** `rounds <= 0` is
replaced by the daemon's default of one
(`kernel/modules/reasoning/council.go`), so a `0` control asked for one thing and
ran another — and the sentence under it would have said "0 deliberation rounds".

**A seat's colour was an index, not a state.** The monogram's hue was a function of
the seat's position in the panel, so the one thing the live view has to say about a
seat — *waiting, thinking, done, errored* — was carried by a colour that meant
nothing, while the tone sat in a second place.

One thing was right and had to stay right: the store is wired at **app** level, so a
deliberation keeps assembling while the operator is on another page. That is why the
rules are in the entry chunk — see §5.2.

## 2. The decision this slice carried

### C16 — the rules move up, the row is built around them, and both surfaces draw one copy

The rules move **up** first, into `src/lib/council.ts`, and the store with them into
`src/lib/councilStore.ts`, because that is what makes a V2 surface possible at all.
The `@pin` in `payloadtypes.ratchet.test.ts` moves with the file
(`lib/council.ts:CouncilRun`).

The row is **one question, one table of seats and a journal**: the question and its
round count; the seats at the table with the shared seat editor; the live
deliberation; the past convenings, replayed on click.

**The seat editor and the live deliberation are written once** and rendered by
**both** surfaces (`components/v2/govern/council-seats.tsx`,
`council-live.tsx`), so the legacy page cannot drift from the V2 row about what a
seat is or what a round looks like.

**The round counts are one rule.** `COUNCIL_ROUND_CHOICES = [1, 2, 3, 4, 5]` lives in
`lib/council.ts` and both surfaces draw it; the `0` is gone from the tree, and
`councilRoundsSentence(<= 0)` says what the daemon actually does
(*"The daemon answers 0 with its default: 1 deliberation round after the opening
positions."*) instead of printing a sentence it would break.

**The monogram's colour becomes a tone that means the seat's state** —
`councilSeatTone` — so the fourteen hues are gone from the tree and the two
`tokens.v2` ledger entries went with them.

**The model picker becomes shared.** The V2 Talk composer drew its own picker; a
council seat editor would have drawn a second. `components/v2/model-picker.tsx` is
the one V2 picker, drawn by the composer and by the seat editor. The legacy
`components/AgentPicker` / `ModelPicker` are untouched — that is V2-4's business.

### O10 — this is the fourth slice, and Govern is now fully migrated

O10 cut Govern into four slices by surface, with Council last. With this slice all
four surfaces have a V2 row; the legacy pages remain as the fallback the flag
selects, and V2-4 deletes them.

## 3. What this slice built

### 3.1 The shared rules — `src/lib/council.ts` (198 → **335 nb**)

One file, one copy of every rule:

- the **one event rule**: `isCouncilEvent` — the single test for "this firehose
  event belongs to a council", drawn by the live ingest, the replay **and** the fold.
  The reducer's own `default: return run` already makes a foreign event harmless, so
  this predicate is not about the answer; it is about never handing the firehose's
  noise to the reducer at all (§5.1.1);
- the **fold**: `newCouncilRun` and `foldCouncilEvent` — convened · brief ·
  member.started · opinion · consensus, unknown kinds ignored, a re-delivered
  opinion replacing its predecessor rather than duplicating it;
- the **selectors**: `seatStatus`, `currentRound`, `opinionsByRound`, `roundLabel`,
  `progressLabel` and `lastOpinionFor` — a seat's **latest** opinion, which is what
  its state is read from;
- the **rules both surfaces draw**: `councilSeatTone`, `councilMonogram`,
  `councilSeatsValid` (the one refusal to save a membership the daemon would
  refuse), `councilPastRow`, `councilRoundsSentence` and `COUNCIL_ROUND_CHOICES`.

### 3.2 The store — `src/lib/councilStore.ts` (111 → **116 nb**)

`startCouncilRun` seeds the run the instant Convene is pressed, before any event
arrives; `ingestCouncilEvent` folds the whole firehose (wired by `App.tsx`);
`applyCouncilResult` upgrades the event-clipped opinions with the blocking POST's
un-clipped ones; `hydrateCouncilRun` replays a journaled convening **oldest-first**
and finishes it, so a run whose consensus event was pruned cannot spin forever;
`useCouncilStore` and `genCouncilCorr`.

### 3.3 The V2 row — `src/components/v2/govern/council.tsx` (**399 nb**)

A `Page` with the tiles (seats · past convenings), the question with its round
sentence and its round chips, the seats as a table with **Edit seats**, the live
deliberation and the journal. A failed membership read is **reported** — *the
council membership could not be read* — instead of rendering an empty table, and
says why an empty table would have been a lie ("an empty table here would mean you
have no keyed providers"); a failed ask says the deliberation streams on its own, so
a verdict may still arrive. One seat is called a monologue; an empty council says it
is empty and offers the seat that would fill it.

### 3.4 The shared seat editor — `components/v2/govern/council-seats.tsx` (**153 nb**)

A Radix `Dialog` both surfaces open: the drafted membership, the shared model picker
per seat, **Save** refused while a seat names no model (with the sentence saying
why), and a write that fails leaving the draft in the dialog instead of closing it.
The toast reports the models the daemon does not know.

### 3.5 The shared deliberation — `components/v2/govern/council-live.tsx` (**210 nb**)

The phase strip, each seat's node in the tone the rule gives it, the transcript
grouped by round with the opening round named, the research brief the panel was
grounded in, the verdict and the dissent. Rendered by the V2 row **and** by the
legacy page.

### 3.6 The shared picker — `components/v2/model-picker.tsx` (**109 nb**)

The one V2 picker: it reads the catalog **when it opens** (not at mount), offers only
the models whose provider has a key, names the seat it is choosing for, shows what
the surface is running when nothing is chosen, and offers nothing — saying so — when
the catalog cannot be read. The Talk composer lost 64 nonblank lines to it
(585 → 521) and now draws the same module.

### 3.7 The legacy page — 545 → **277 nonblank lines** (−268)

It keeps its own card layout, its chips and its `<Advanced>` folds until V2-4 retires
the legacy console. What it no longer owns is a second implementation of anything:
`CouncilModal`, `CouncilLive` and `SeatNode` are gone, and it imports the shared
seat editor, the shared deliberation and the shared rules. Its `ds.v2` ledger entry
(the hand-rolled dialog) and its two `tokens.v2` entries (the monogram's
`oklch()` hues) left the ledgers in this slice, and `components/v2/model-picker`
joined the `ds.v2` MIGRATED list.

### 3.8 The routing

`App.tsx` gained the lazy `CouncilV2` chunk and the `v2 && active === "council"`
branch (+8 nb). `#council` still means the Council row in both consoles.

## 4. The gates

### 4.1 The rules — `src/lib/council.test.ts` (**18 tests**)

The tone a seat's state reads as, without a hue of its own; the monogram's two
letters; the one refusal to save a membership the daemon would refuse (a blank
model, an empty panel); the journaled row and the row that lost its payload; the
fold (convened, the dated brief, a started turn, an opinion with its error text, a
re-delivered opinion replacing rather than duplicating, the verdict clearing
thinking and completing the run, a foreign and a corr-less event ignored); the
selectors (the furthest round, the opening round's name, the phase label, **a seat's
newest opinion rather than its first**); the round sentence for a count the daemon
rewrites; and the offered counts.

### 4.2 The store — `src/lib/councilStore.test.ts` (**13 tests**)

A run exists the instant Convene is pressed; the firehose folds into the run it
names, and an event for a run this browser has never seen **creates** that run; a
foreign event and an event with no correlation are ignored — **and never reach the
reducer at all** (§5.1.1); a `council.convened` takes the active slot and a later
event for another run does not steal it back; the blocking POST's answer upgrades the
event-clipped opinions and completes the run, and an answer carrying none must not
erase the ones the events delivered; a replay folds the journal **oldest-first** and
is finished by definition; a replay skips the events that are not council events.

### 4.3 The surfaces — `src/v2council.test.tsx` (**18 tests**)

The row's tiles and seat table; a failed membership read reported with a real retry;
the one-seat nudge and the empty council; the question and its round sentence and
round chips; Convene seeding the live view and posting the selected round count; a
failed ask reported with the verdict-still-possible sentence; the seat editor
(refuses a seat with no model, posts the draft, reports the models the daemon does
not know, stays open when the write fails); the journal (the past convenings as a
table, one replayed on click, and **a journal that cannot be read neither taking the
page down nor borrowing the membership's error**); the shared deliberation printing
the phase, the seats' states, the verdict, the dissent and the brief.

### 4.4 The picker — `src/components/v2/model-picker.test.tsx` (**7 tests**)

Only keyed models are offered; a model is chosen by its id and the picker closes;
the catalog is read when the picker opens, not when it mounts; a catalog that cannot
be read offers nothing and says so; an empty catalog says so; the trigger names the
seat it chooses for; and the trigger shows what the surface is running when nothing
is chosen.

### 4.5 The legacy page — `features/council/components/Council.test.tsx` (**5 tests**)

Its own chrome still draws, and it draws the **same** deliberation, opens the **same**
seat editor, offers the **same** round counts, lists the journal the same way and
posts the selected round count.

### 4.6 The browser — `frontend/e2e/v2-council.spec.ts` (**6 tests**)

The row mounts with its tiles and its seat table; a membership read that failed is
reported and the retry is real; an empty council says so and offers the seat that
would fill it; a convened deliberation renders live and reaches its verdict; the
journal replays a past convening; and the legacy page mounts beside it. The spec
**seeds itself**: a keyless daemon's catalog offers nothing, so the membership is
seeded through `POST /api/council/set` with the `mock` model and taken back out
again.

Whole package: **16 specs / 81 tests, 80 passed, 1 skipped** — the skip is
`v2-policy.spec.ts`'s own conditional skip from V2-3d-2, not this slice's.

### 4.7 The gates that already held

| Gate | Result |
|---|---|
| `typecheck` (`tsc --noEmit`) | ✅ |
| `knip` (unused exports and types) | ✅ `{"issues":[]}` |
| the whole unit suite | ✅ **187 files / 1,888 tests** |
| `vitest --coverage` (the voice config) | ✅ 7 files / 77 tests, **100 %** statements · branches · functions · lines |
| `staticcheck ./...` | ✅ no findings |
| `go test ./tools/openapi/` | ✅ |
| `go run ./tools/docsindex` | ✅ the documentation index agrees with the `docs/` tree |
| `go run ./tools/structure-md -check` | ✅ exit 0 |
| `gitleaks detect` (whole history) | ✅ **no leaks found** — 3,047 commits, 456.33 MB |
| `build` → `kernel/webui/dist` | ✅ **byte-identical rebuild** (143 files, 2,845,910 B) |
| the browser e2e | ✅ **80/80** across all 16 specs (1 skipped, another slice's) |

The suite went from **187 files / 1,887 tests** to **187 / 1,888**:
`lib/council.test.ts` gained the one test that owns `lastOpinionFor` (§5.1.1), and
nothing else changed count.

**Two local caveats, recorded because they are real differences from CI.** The full
suite is green at `--maxWorkers=2`; this machine's Node is **26.13.0** while
`frontend/.nvmrc` pins **24**, and Node ≥ 25 defines its own experimental global
`localStorage` that vitest's jsdom environment cannot overwrite — without
`NODE_OPTIONS=--no-experimental-webstorage` twelve files fail on storage. And
`staticcheck` 2026.2.1 cannot read this machine's Go 1.27.3 export data, so it runs
under `GOTOOLCHAIN=go1.27.1`. Every count in this document comes from a run with
those two settings.

## 5. The proof

### 5.1 The mutation harness — 110 mutations, all caught, run twice

`.temp_files/v2_3d4_mutate.ps1` mutates the slice's own code and asks the gates
whether they noticed. A mutation counts as **caught** only when a gate's assertion
failed **and** the failing test is the one that owns the rule; a mutation that did
not change the tree is a **BAD-COMMAND**; a broken module graph is a **BUILDERR**; a
runner that collected zero tests is **NO-TESTS**; anything else — a crash, or a
*different* test — is **UNKNOWN** and is never counted as a catch. **The gate set is
the same ten files for every mutation** — `lib/council.test.ts`,
`lib/councilStore.test.ts`, `v2council.test.tsx`, the legacy `Council.test.tsx`,
`model-picker.test.tsx`, `v2talk.test.tsx`, `ds.v2.test.ts`, `boundaries.test.ts`,
`tokens.v2.test.ts` and `payloadtypes.ratchet.test.ts` — because narrowing it per
mutation would let a mutation "pass" by being run against the wrong tests. A run
that examined nothing is a harness failure, not a pass.

The 110 mutations are **37 on the shared rules**, **19 on the store**, **25 on the V2
row**, **9 on the legacy page**, **8 on the shared deliberation**, **7 on the shared
picker** and **5 on the shared seat editor**; **95 replace**, **9 remove** and **6
add** text.

| # | The mutation | Caught by |
|---|---|---|
| 01 | a thinking seat reads muted | council.test.ts — *the rules both surfaces draw councilSeatTone says what a seat's state means, without a hue of its own* |
| 02 | a seat that has spoken reads muted | council.test.ts — *the rules both surfaces draw councilSeatTone says what a seat's state means, without a hue of its own* |
| 03 | an errored seat reads good | council.test.ts — *the rules both surfaces draw councilSeatTone says what a seat's state means, without a hue of its own* |
| 04 | a waiting seat reads accent | council.test.ts — *the rules both surfaces draw councilSeatTone says what a seat's state means, without a hue of its own* |
| 05 | the monogram is one letter | council.test.ts — *the rules both surfaces draw councilMonogram takes the first letter of the first two words* |
| 06 | the monogram is not upper-cased | council.test.ts — *the rules both surfaces draw councilMonogram takes the first letter of the first two words* |
| 07 | a blank model is allowed | council.test.ts — *the rules both surfaces draw councilSeatsValid refuses a membership the daemon would refuse* |
| 08 | an empty panel is a membership | council.test.ts — *the rules both surfaces draw councilSeatsValid refuses a membership the daemon would refuse* |
| 09 | the row counts no seats | council.test.ts — *the rules both surfaces draw councilPastRow reads a journaled convening, and survives one that lost its payload* |
| 10 | the row invents a round count | council.test.ts — *the rules both surfaces draw councilPastRow reads a journaled convening, and survives one that lost its payload* |
| 11 | the row drops the question | council.test.ts — *the rules both surfaces draw councilPastRow reads a journaled convening, and survives one that lost its payload* |
| 12 | the row drops the correlation | council.test.ts — *the rules both surfaces draw councilPastRow reads a journaled convening, and survives one that lost its payload* |
| 13 | a count the daemon rewrites is offered | council.test.ts — *the rules both surfaces draw offers only the round counts the daemon will actually run* |
| 14 | the sentence ignores a rewritten count | council.test.ts — *the rules both surfaces draw councilRoundsSentence says what a round count means* |
| 15 | the sentence is always plural | council.test.ts — *the rules both surfaces draw councilRoundsSentence says what a round count means* |
| 16 | the sentence stops saying what the count is on top of | council.test.ts — *the rules both surfaces draw councilRoundsSentence says what a round count means* |
| 17 | convened ignores the seats | council.test.ts — *foldCouncilEvent convened sets seats/rounds and moves to deliberating* |
| 18 | convened ignores the rounds | council.test.ts — *foldCouncilEvent convened sets seats/rounds and moves to deliberating* |
| 19 | convened stays convening | council.test.ts — *foldCouncilEvent convened sets seats/rounds and moves to deliberating* |
| 20 | convened drops the question | council.test.ts — *foldCouncilEvent convened sets seats/rounds and moves to deliberating* |
| 21 | the brief text is dropped | council.test.ts — *foldCouncilEvent brief records the dated research brief* |
| 22 | the brief date is dropped | council.test.ts — *foldCouncilEvent brief records the dated research brief* |
| 23 | a started turn does not mark thinking | council.test.ts — *foldCouncilEvent member.started marks a seat thinking; opinion clears it and records text* |
| 24 | an opinion leaves the seat thinking | council.test.ts — *foldCouncilEvent member.started marks a seat thinking; opinion clears it and records text* |
| 25 | an opinion error is dropped | council.test.ts — *foldCouncilEvent opinion with error_text surfaces the error* |
| 26 | a re-delivered opinion duplicates | council.test.ts — *foldCouncilEvent re-delivered opinion replaces, not duplicates* |
| 27 | the first opinion is kept | council.test.ts — *selectors lastOpinionFor answers with the newest opinion for a seat, not the first* |
| 28 | the verdict does not complete the run | council.test.ts — *foldCouncilEvent consensus sets the verdict, clears thinking, completes the run* |
| 29 | the verdict leaves seats thinking | council.test.ts — *foldCouncilEvent consensus sets the verdict, clears thinking, completes the run* |
| 30 | the verdict drops the dissent | council.test.ts — *foldCouncilEvent consensus sets the verdict, clears thinking, completes the run* |
| 31 | the council rule accepts a foreign event | councilStore.test.ts — *ingestCouncilEvent ignores an event that is not a council event, or that names no correlation* |
| 32 | the transcript is newest round first | council.test.ts — *selectors currentRound tracks the furthest round and groups opinions ascending* |
| 33 | the opening round is renamed | council.test.ts — *selectors roundLabel names opening vs deliberation* |
| 34 | a verdict reads as deliberating | council.test.ts — *selectors progressLabel reflects phase* |
| 35 | an errored seat reads done | council.test.ts — *foldCouncilEvent opinion with error_text surfaces the error* |
| 36 | the seed drops the question | councilStore.test.ts — *startCouncilRun seeds the run the instant Convene is pressed, and makes it the active one* |
| 37 | the seed drops the round count | councilStore.test.ts — *startCouncilRun seeds the run the instant Convene is pressed, and makes it the active one* |
| 38 | the seed does not take the active slot | councilStore.test.ts — *startCouncilRun seeds the run the instant Convene is pressed, and makes it the active one* |
| 39 | a foreign event is ingested | councilStore.test.ts — *ingestCouncilEvent ignores an event that is not a council event, or that names no correlation* |
| 40 | an event with no correlation is ingested | councilStore.test.ts — *ingestCouncilEvent ignores an event that is not a council event, or that names no correlation* |
| 41 | the replay hands a foreign event to the fold | councilStore.test.ts — *hydrateCouncilRun skips the events that are not council events* |
| 42 | any event steals the active slot | councilStore.test.ts — *ingestCouncilEvent keeps the active run when a later event belongs to another one* |
| 43 | the answer does not upgrade the opinions | councilStore.test.ts — *applyCouncilResult upgrades the event-clipped opinions and completes the run* |
| 44 | the answer discards the streamed opinions | councilStore.test.ts — *applyCouncilResult keeps the opinions the events delivered when the answer carries none* |
| 45 | the answer invents a run it never saw | councilStore.test.ts — *applyCouncilResult does nothing at all for a run it has never seen* |
| 46 | the answer does not complete the run | councilStore.test.ts — *applyCouncilResult upgrades the event-clipped opinions and completes the run* |
| 47 | the answer drops the consensus | councilStore.test.ts — *applyCouncilResult upgrades the event-clipped opinions and completes the run* |
| 48 | the answer drops the dissent | councilStore.test.ts — *applyCouncilResult upgrades the event-clipped opinions and completes the run* |
| 49 | the answer drops the brief | councilStore.test.ts — *applyCouncilResult upgrades the event-clipped opinions and completes the run* |
| 50 | the answer drops the brief date | councilStore.test.ts — *applyCouncilResult upgrades the event-clipped opinions and completes the run* |
| 51 | the replay folds newest-first | councilStore.test.ts — *hydrateCouncilRun folds the journal oldest-first and finishes the run* |
| 52 | the replay does not finish a pruned run | councilStore.test.ts — *hydrateCouncilRun finishes a replay whose consensus event was pruned, so it cannot spin forever* |
| 53 | the replay does not take the active slot | councilStore.test.ts — *hydrateCouncilRun folds the journal oldest-first and finishes the run* |
| 54 | the correlation id loses its prefix | councilStore.test.ts — *genCouncilCorr mints an id the daemon's sanitizeCorr accepts, and a fresh one each time* |
| 55 | a failed membership read reads as empty | v2council.test.tsx — *the V2 Council row — the table of seats reports a failed membership read instead of telling the operator to buy a key* |
| 56 | the retry is not real | v2council.test.tsx — *the V2 Council row — the table of seats reports a failed membership read instead of telling the operator to buy a key* |
| 57 | the failed read stops naming the empty table | v2council.test.tsx — *the V2 Council row — the table of seats reports a failed membership read instead of telling the operator to buy a key* |
| 58 | the one-seat nudge is gone | v2council.test.tsx — *the V2 Council row — the table of seats nudges for a second seat when the council is a monologue* |
| 59 | an empty council says nothing | v2council.test.tsx — *the V2 Council row — the table of seats says an empty council is an empty council, and offers the seat* |
| 60 | the seat table is not drawn | v2council.test.tsx — *the V2 Council row — the table of seats draws who sits at the table, and opens the shared editor* |
| 61 | the seats tile counts zero | v2council.test.tsx — *the V2 Council row — the table of seats counts the seats and the past convenings on its tiles* |
| 62 | the past tile counts zero | v2council.test.tsx — *the V2 Council row — the table of seats counts the seats and the past convenings on its tiles* |
| 63 | the round sentence is not printed | v2council.test.tsx — *the V2 Council row — the question and its rounds says what the round count means, instead of leaving it in a tooltip* |
| 64 | the row offers a count the daemon rewrites | v2council.test.tsx — *the V2 Council row — the question and its rounds offers exactly the round counts the shared rule allows* |
| 65 | Convene does not seed the live view | v2council.test.tsx — *the V2 Council row — the question and its rounds seeds the live view the instant Convene is pressed, and posts the round count* |
| 66 | Convene posts the wrong round count | v2council.test.tsx — *the V2 Council row — the question and its rounds seeds the live view the instant Convene is pressed, and posts the round count* |
| 67 | a failed ask is not reported | v2council.test.tsx — *the V2 Council row — the question and its rounds reports an ask that failed, and says the verdict may still arrive* |
| 68 | a failed ask stops saying the verdict may arrive | v2council.test.tsx — *the V2 Council row — the question and its rounds reports an ask that failed, and says the verdict may still arrive* |
| 69 | the ask error shows only after the verdict | v2council.test.tsx — *the V2 Council row — the question and its rounds reports an ask that failed, and says the verdict may still arrive* |
| 70 | the unknown models are not reported | v2council.test.tsx — *the V2 Council row — the seat editor posts the drafted membership and reports the models the daemon does not know* |
| 71 | a failed write closes the editor | v2council.test.tsx — *the V2 Council row — the seat editor keeps the dialog open when the write fails, instead of dropping the draft* |
| 72 | the replay folds nothing | v2council.test.tsx — *the V2 Council row — the journal lists the past convenings as a table and replays one on click* |
| 73 | a failed journal read takes the page down | v2council.test.tsx — *the V2 Council row — the journal keeps the page up when the journal cannot be read* |
| 74 | the past table loses its seat count | v2council.test.tsx — *the V2 Council row — the journal lists the past convenings as a table and replays one on click* |
| 75 | the past table loses its round count | v2council.test.tsx — *the V2 Council row — the journal lists the past convenings as a table and replays one on click* |
| 76 | the editor opens empty | v2council.test.tsx — *the V2 Council row — the seat editor posts the drafted membership and reports the models the daemon does not know* |
| 77 | Save is enabled for a seat with no model | v2council.test.tsx — *the V2 Council row — the seat editor refuses to save a seat that names no model — the daemon refuses it too* |
| 78 | the refusal sentence is gone | v2council.test.tsx — *the V2 Council row — the seat editor refuses to save a seat that names no model — the daemon refuses it too* |
| 79 | a new seat arrives with a model | v2council.test.tsx — *the V2 Council row — the seat editor refuses to save a seat that names no model — the daemon refuses it too* |
| 80 | the picker stops naming its seat | v2council.test.tsx — *the V2 Council row — the table of seats draws who sits at the table, and opens the shared editor* |
| 81 | an errored seat carries no error title | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 82 | an errored opinion prints its text | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 83 | the verdict is not printed | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 84 | the dissent is not printed | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 85 | the transcript loses its round heading | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 86 | the phase strip prints the phase | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 87 | the seats are not drawn | v2council.test.tsx — *the shared deliberation view prints the phase, the seats' states, the verdict and the dissent* |
| 88 | the research brief is hidden | v2council.test.tsx — *the shared deliberation view shows the research brief the panel was grounded in* |
| 89 | the legacy page draws its own deliberation | v2council.test.tsx — *one implementation, two surfaces draws the SAME deliberation on the legacy page and the V2 row* |
| 90 | the legacy Edit action opens nothing | Council.test.tsx — *Council edits council members in the shared seats dialog instead of an inline settings panel* |
| 91 | the legacy chips offer a rewritten count | Council.test.tsx — *Council offers exactly the round counts the shared rule allows* |
| 92 | the legacy strip reads the row itself | Council.test.tsx — *Council lists past convenings from the journal and replays one on click* |
| 93 | the legacy replay folds nothing | Council.test.tsx — *Council lists past convenings from the journal and replays one on click* |
| 94 | the legacy monologue banner is gone | Council.test.tsx — *Council nudges for a second seat when the council is a monologue* |
| 95 | the legacy page posts the wrong round count | Council.test.tsx — *Council convenes with the selected round count from the segmented control* |
| 96 | an unkeyed model is offered | model-picker.test.tsx — *the shared V2 model picker offers only the models whose provider has a key* |
| 97 | the picker answers with a display name | model-picker.test.tsx — *the shared V2 model picker chooses a model by its id, and closes* |
| 98 | the catalog is read at mount | model-picker.test.tsx — *the shared V2 model picker reads the catalog when the picker opens, not when it mounts* |
| 99 | a failed read offers a stale model | model-picker.test.tsx — *the shared V2 model picker offers nothing when the catalog cannot be read, instead of crashing* |
| 100 | an empty catalog says nothing | model-picker.test.tsx — *the shared V2 model picker says so when the catalog offers nothing it can run* |
| 101 | the trigger stops naming its seat | model-picker.test.tsx — *the shared V2 model picker names the seat it is choosing for, and shows what is chosen* |
| 102 | the trigger hides what the surface runs | model-picker.test.tsx — *the shared V2 model picker shows what the surface is running when nothing is chosen* |
| 103 | a hand-rolled dialog on the legacy page | ds.v2.test.ts — *primitive discipline does not hand-roll a dialog outside the shared primitives* |
| 104 | a hand-rolled role in the V2 row | ds.v2.test.ts — *the V2 layers does not hand-roll an interactive role in the migrated surfaces* |
| 105 | a legacy primitive in the V2 row | ds.v2.test.ts — *the V2 layers borrows no primitive from the legacy layer* |
| 106 | a raw colour literal in the V2 row | tokens.v2.test.ts — *no raw colour literal outside the token file does not add a raw colour literal* |
| 107 | a legacy flat colour in the V2 row | tokens.v2.test.ts — *the V2 layers speak only the new vocabulary names no legacy flat colour* |
| 108 | a hand-written daemon row in the rules | payloadtypes.ratchet.test.ts — *the browser's payload views pin every daemon field they name by hand* |
| 109 | a feature import in the shared layer | boundaries.test.ts — *frontend boundaries keeps a feature out of another feature, and the shared layer out of the features* |
| 110 | a feature import in the legacy page | boundaries.test.ts — *frontend boundaries keeps a feature out of another feature, and the shared layer out of the features* |

**Both runs: 110/110 CAUGHT, with the expected assertion in every case, and the two runs
agree line for line** (220 verdict + caught-by lines each, compared with
`Compare-Object -CaseSensitive`; 777 s and 738 s). A third run in between them **crashed** —
see §5.1.2, which is why the second compared run is the one after the fix.

### 5.1.1 The first run let five mutations through, and every one of them was a real gap

The first full run — over the tree **before** the fixes below — reported **101
CAUGHT, 5 ESCAPED, 1 UNKNOWN, 1 BUILDERR** out of 108. None of them was noise, and
the two "harness" verdicts were the harness's own fault.

**#16 — BUILDERR, the harness's own fault.** The mutation removed the text
`"s"} after the opening positions.` from a template literal, which left the literal
unterminated: no test could have caught it because no test could run. A mutation that
breaks the module graph proves nothing, so it was redesigned as a **replace** with
valid text (`in total.`) and now tests the rule it was written for.

**#27 — UNKNOWN, a real gap.** `lastOpinionFor` answers with a seat's **latest**
opinion, and the mutation made it answer with the **first**. The rule had no test of
its own: the re-delivery test uses a run with a single opinion, where first and last
are the same. What failed was an unrelated test — the tone test that folds two rounds
and reads the seat's state — so the verdict was UNKNOWN, not a catch. The selector
now has its own test, and the mutation's `E` points at it.

**#31 and #39 — ESCAPED, and they were the same lesson.** `foldCouncilEvent` returns
`run` for any kind it does not know (`default: return run`), so a foreign event is
**harmless** whichever guard is missing: the state assertions cannot tell. What the
guards actually buy is **cost** — the firehose carries every agent event in the
daemon, and without them each one builds a throwaway run and walks the reducer for
nothing. The fix has two halves:

- the three copies of the prefix test became **one rule**, `isCouncilEvent`, drawn by
  the live ingest, the replay and the fold — so a foreign event cannot reach the
  reducer through one of them and not another;
- and the store's test now wraps `foldCouncilEvent` in a **spy** and asserts it is
  never called for a foreign event, for an event with no correlation, or for a
  non-council event in a replay. That is the difference between a guard that is
  *written* and a guard that is *held*.

**#40 — ESCAPED, a real gap.** The test asserted that a `council.convened` takes the
active slot, and never that a **later event for another run does not steal it back**.
The mutation removed exactly that distinction and nothing noticed. The test now folds
an opinion for the first run after the second became active and pins the slot.

**#49 — ESCAPED, a real gap.** A replay is forced `done` at the end, so the finished
run cannot show which way the journal was folded — the order was **unobservable in
the answer**. The order is the rule, so the test now pins the reducer's **calls**:
`[10, 11, 12]`, oldest first.

**#71 — ESCAPED, a real gap with a timing trap.** `loadPast`'s catch is empty on
purpose: a journal that cannot be read must not take the page down. The mutation made
that catch report through the **membership** error instead — and the test did not
notice, because the membership read **clears its own error on success** and, in the
test's timing, it settled *after* the journal rejection. The wrong error was erased
by luck. The test now fails the journal read **last**, waits for it to land, and
asserts both that the seats table is up and that the membership's sentence is not on
screen.

The nine affected mutations were then re-run **alone** (`-Only 16,27,31,39,40,41,42,51,73`)
over the fixed tree — **9/9 CAUGHT**, each by the test that owns its rule — before
either full run, so no fix was accepted on the strength of a run that had already
been invalidated.

The mutation set changed with the fixes, and the table above is the one that ships:
**108 → 110** (#31 retargeted to the predicate, #39 split into the council rule and
the correlation rule, one mutation added for the replay's guard, #16 redesigned,
#27's `E` repointed). The first run's 108-mutation table is superseded and is not
evidence for anything.

### 5.1.2 The second run crashed on a Windows file lock — and the residue scan is what caught it

Run B was not a verdict: it **crashed**. After mutation **80** (`the picker stops naming its
seat`) the harness restored the tree, and `WriteAllText` on
`features/council/components/Council.tsx` failed with *"The requested operation cannot be
performed on a file with a user-mapped section open"* — a watcher or a language server
holding the file memory-mapped for a moment. The restore loop had no retry, so the exception
aborted it mid-way and **left mutation 80 in the tree**: `council-seats.tsx` still said
`Choose model for` where the shipped tree says `Choose the model for`.

That is exactly the failure the residue scan exists for.
`.temp_files/v2_3d4_residue_scan.ps1` does not ask the harness whether it restored — it asks
the **tree**: the file set under `frontend/src` against the exact set this slice owns, every
mutation's own marker text scoped per file, the ten gate files green again, and a
whole-frontend typecheck so a restore that lost a line cannot hide behind a test that no
longer imports it. Run against the crashed tree it reported **RESIDUE FOUND —
`council-seats.tsx`: 'Choose model for'**, and with it the four tests that marker breaks
(`Council.test.tsx` 1, `v2council.test.tsx` 3).

The line was put back **by hand**, the scan re-run — **NO RESIDUE** — and the harness's
restore was made retry-safe (8 tries, 400 ms apart; if the write still fails the run is
abandoned loudly rather than leaving a mutated tree). The run was then executed again **in
full**. The lesson is the one the scan was written for: a harness that restores from an
in-memory backup is the only witness to its own restore, and a crashed run is precisely the
case where that witness is least trustworthy.

### 5.1.3 The residue scan, and a second way to ask the same question

After the two compared runs the scan was run once more: **NO RESIDUE** — the file set is the
slice's own, no mutation's text is left in any target file, the ten gate files are green and
the frontend typechecks.

A second method asks the same question from the other end: the **bundle**. `kernel/webui/dist`
was built from the tree the gates were asked about, and its per-file SHA-256 manifest was
recorded before the runs. A fresh build after both runs reproduces that manifest **exactly**
(143 files, 2,845,910 B) — which is only possible if the source is byte-for-byte the source
that produced it. A restore that lost or kept a line would have moved a chunk hash.

### 5.2 The bundle

The baseline is the **committed `dist` at `c5a69345`** (the merge of V2-3d-3),
measured with `.temp_files/measure_bundle_3d4.ps1`. The baseline side was extracted
with `git archive` rather than a scratch worktree; the current side was built from
scratch, and a second build is **byte-identical** to the first (143 files,
2,845,910 B — compared as a per-file SHA-256 manifest, not as a directory listing).

| | baseline (`c5a69345`) | this slice | change |
|---|---|---|---|
| dist total | 2,835,514 B | 2,845,910 B | +10,396 B (+0.37 %) |
| dist files | 140 | 143 | +3 |
| the entry chunk (raw) | 216,084 B | 217,125 B | +1,041 B |
| the entry chunk (gzip) | 67,938 B | 68,286 B | +348 B |
| CSS (raw) | 137,529 B | 138,154 B | +625 B |
| CSS (gzip) | 21,343 B | 21,376 B | +33 B |
| the legacy `Council` chunk | 13,534 B | 6,310 B | **−7,224 B** |
| the V2 `council` chunk | — | 8,004 B | new |
| the shared `council-seats` chunk | — | 7,642 B | new |
| the shared `model-picker` chunk | — | 4,833 B | new |

**The first paint is the honest number, and this slice moved it.**
`.temp_files/measure_initial_payload.ps1` walks the static closure from `index.html`
instead of reading the entry file alone:

| | baseline (`c5a69345`) | this slice | change |
|---|---|---|---|
| static chunks | 15 | 15 | 0 |
| JS (raw) | 875,959 B | 877,000 B | **+1,041 B** |
| JS (gzip) | 259,051 B | 259,399 B | **+348 B** |
| CSS (raw) | 137,529 B | 138,154 B | +625 B |
| CSS (gzip) | 21,343 B | 21,376 B | +33 B |
| **first paint (raw)** | 1,013,488 B | 1,015,154 B | **+1,666 B** |
| **first paint (gzip)** | 280,394 B | 280,775 B | **+381 B** |

Three things are worth reading out of those tables.

**The rules are in the entry chunk, and they were already.** `App.tsx` wires
`ingestCouncilEvent` for the whole firehose, so `lib/council.ts` has been in the
entry chunk since before this slice — `Opening positions` is in `index-*.js` in
**both** trees. What changed is that ~137 nonblank lines of rules **moved into that
module** from the lazy legacy page. So the first paint pays **+1,041 B raw / +348 B
gzip** for the rules being shared, and the lazy legacy chunk pays **−7,224 B** for no
longer carrying its own copy. That is the trade, stated plainly: one copy of the
rules costs the first paint about a kilobyte and saves the Council surface seven.

**The +625 B of CSS is seven new rule heads in one global sheet.** Tailwind emits a
single stylesheet, so a lazy component's classes are paid at first paint. The diff is
`bg-status-bad/15`, `bg-status-good/15`, `bg-status-warn/5`, `bg-status-warn/10` and
`border-b-0` (plus one `@supports (color: color-mix(…))` block), against `.w-7` and
one `bg-status-warn` head that went away — the seat tones the new surfaces draw.

**The three new chunks are lazy and shared.** `council-seats` and `model-picker` are
imported by **both** the V2 row and the legacy page — the bundle-level statement of
*one copy, two surfaces*. Nothing was deleted: the legacy `ModelPicker` chunk is
unchanged and still imported by six other chunks (Chat, AgentDetail, Chains,
ModelChip, Roster, the entry), which is exactly why the shared V2 picker was worth
extracting rather than duplicating.

### 5.3 The tree

| | before | after |
|---|---|---|
| `features/council/components/Council.tsx` | 545 nb | **277 nb** |
| `features/council/components/Council.test.tsx` | 123 nb | 139 nb |
| `lib/council.ts` (was `features/council/lib/council.ts`) | 198 nb | **335 nb** |
| `lib/councilStore.ts` (was `features/council/lib/councilStore.ts`) | 111 nb | **116 nb** |
| `lib/council.test.ts` (was `features/council/lib/council.test.ts`) | 117 nb | 218 nb |
| `lib/councilStore.test.ts` | — | 234 nb |
| `components/v2/govern/council.tsx` | — | 399 nb |
| `components/v2/govern/council-seats.tsx` | — | 153 nb |
| `components/v2/govern/council-live.tsx` | — | 210 nb |
| `components/v2/model-picker.tsx` | — | 109 nb |
| `components/v2/model-picker.test.tsx` | — | 131 nb |
| `v2council.test.tsx` | — | 455 nb |
| `e2e/v2-council.spec.ts` | — | 298 nb |
| `components/v2/talk/composer.tsx` | 585 nb | **521 nb** |
| `App.tsx` | 897 nb | 905 nb |
| `ds.v2.test.ts` (the ledger) | 357 nb | 361 nb |
| `tokens.v2.test.ts` (the ledger) | 468 nb | 473 nb |
| `app/api/payloadtypes.ratchet.test.ts` | 796 nb | 796 nb |

Both sides are counted the same way — nonblank lines, read from the text — and the
baseline side is read out of git at `c5a69345`, never from a remembered number. Every
row above was re-counted by a second method (the baseline read through
`git show`, the current side read from the working tree) and the two counts agree.

## 6. What did not change

- the **daemon's contract**: the same `/api/council/members`, `/api/council/set`,
  `/api/council/ask`, `/api/journal` and `/api/catalog`, and the same payloads;
- the **address**: `#council` still means the Council row in both consoles;
- the **store's wiring**: still app-level, still folding the whole firehose;
- the **legacy page's own surface**: its cards, its chips and its folds. Retiring
  that surface is V2-4's business;
- the **legacy `components/AgentPicker` and the legacy `ModelPicker` chunk** — the
  shared V2 picker is a second picker in the tree on purpose, and the legacy one
  goes with V2-4.

Three drifts were found and **deliberately left alone**, because they are not this
slice's and fixing them would widen the diff:

- `frontend/src/components/AgentPicker.test.tsx:11` carries the same
  `beforeEach(() => getJSON.mockReset())` trap this slice hit in the picker test
  (vitest calls a function **returned** from `beforeEach` as cleanup, so an
  expression-bodied `mockReset()` returns the mock and a queued
  `mockRejectedValue` becomes an unhandled rejection in every test). It is harmless
  today — that file never queues a rejection — and it is another slice's file;
- `architecture/11-frontend-console.md` §6.4 says its `src/lib/` table lists "every
  non-test source file", and four files from earlier slices (`approvals.ts`,
  `policy.ts`, `schedules.ts`, `standing.ts`) are still not in it. This slice added
  `council.ts` and `councilStore.ts` and nothing else;
- the same file's §6.6 still says `Tests (166 files)`; the suite is **187** files.

## 7. What comes next

**V2-3e — Fleet**: Agents · Roster (one row, two tabs), Skills, Capabilities,
Sandbox. It is the highest-risk section in the plan — `Roster.tsx` is **1,462
lines**, the largest single surface in the console — and it is the first section
with no Govern-style cut decided yet, so its slicing is the first decision that
slice has to make.
