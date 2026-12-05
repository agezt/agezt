# V2-3d-3 — Govern, part three: the Overseer row — four tables, a graveyard beside the live roster, and one copy of the rules

> The third slice of the Govern section. The supervisory dashboard becomes **four
> tables** — who is asking for help and how long they have waited, what is running
> right now, who is on the roster with the quick actions this console offers, and
> what just happened — with the **graveyard counted beside the live roster** instead
> of inside it, a retired agent carrying the daemon's own reason, a control this
> console will not offer saying why instead of drawing a silent gap, and every read
> reporting its own failure instead of rendering an empty list. Every rule the page
> drew moves **up** into `lib/oversight.ts`, and the legacy page reads the same copy.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2
> (C15), §6 (the V2-3d row) and §7 (O10). Siblings:
> [383-v2-3d2-…](383-v2-3d2-the-policy-row-a-posture-a-deny-table-that-says-why-and-five-shared-dialogs-evidence.md),
> [382-v2-3d1-…](382-v2-3d1-the-approvals-queue-two-tables-and-one-bell-evidence.md).

---

## 1. What was there

The legacy Govern section is **2,488 nonblank lines** (Policy 777 · Council 545 ·
Overseer 533 · the council store 309 · Approvals 183 · ApprovalsBell 141), cut **by
surface** (O10). This slice is the Overseer surface:
`features/overseer/components/Overseer.tsx` was **533 nonblank lines**.

That page owned every rule it drew — which events are worth a refetch, what one
event is called, which runs count as active, how the roster adds up, and the words a
retirement is confirmed with — **in one component**, which is exactly the shape the
V2 layer cannot migrate, because the V2 layer may not import a feature at all
(`src/boundaries.test.ts`, R2). A V2 oversight surface could not have reused a single
one of those rules.

| Piece | What it was |
|---|---|
| the **event vocabulary** | a local `describe()` — a label, a glyph and a hard-coded flat colour per kind, written next to the JSX that drew it |
| the **refetch rule** | `REFRESH_KINDS`, eleven kinds, plus a second `isSignificant` whose only job was to call the first |
| the **fleet counters** | `data.agents.filter(a => !a.retired)` — the graveyard was removed **before** counting |
| the **retire control** | `disabled={busy \|\| slug === "owner"}` — one agent's button, disabled, with no reason on screen |
| the **three reads** | one `Promise.all`, each rejection caught and rendered as an **empty list** |

Three things were wrong rather than merely ugly.

**The only mutations on the page sat behind a fold.** The agent fleet — and with it
pause, retire and revive — lived inside `<Advanced>` disclosures, so an operator who
wanted to know who is on the roster had to open a fold to find out.

**The counters said nothing about the graveyard.** `live` was computed over the
roster with retired agents filtered out, so "3 / 3" was true of the live roster and
silent about the five agents in the graveyard — and "how many agents do I have" is
the first number a supervisor reads.

**A failed read was an empty list.** A dead help read rendered *nobody needs help*; a
dead runs read rendered *nothing is running*. Neither was true, and nothing on screen
said otherwise.

One thing was right and had to stay right: the console refuses to retire `owner`,
because agents name it as the identity they report to.

## 2. The decision this slice carried

### C15 — the row becomes four tables, the graveyard is counted beside the live roster, and every rule moves up

The rules move **up** first, into `lib/oversight.ts`, because that is what makes a V2
surface possible at all. Then the row is rebuilt around them.

The row is **four tables**, and the order is deliberate: **Needs attention → Active
runs → Agent fleet → Recent activity**. What needs a human comes first; the roster —
the only place with writes — comes after the thing it explains; the raw feed is last.

The **graveyard** is counted beside the live roster (`oversightRoster` returns the
live total and the graveyard as separate numbers), and a retired agent carries the
daemon's own `retired_reason`.

The **silent gaps** are closed. A control this console will not offer says why in the
cell where the button would be — `the roster root`, with the reason in its title —
and a roster bigger than the page the row read is **said** rather than silently
truncated.

**Each read reports its own failure**: `Promise.allSettled` plus a per-section error
state carrying the retry, so one dead route can no longer blank the two that
answered.

One rule changed **on purpose**: `oversightReviveReport` reads the daemon's own
`profile.enabled` and says *"the agent is paused; resume it when it should run
again"* when the revival left it paused — which the daemon's store always does
(`Store.SetRetired` leaves a revived agent paused for the operator to resume
explicitly, and a retired profile cannot be re-enabled while it is in the graveyard).
The first version of the sentence said "nothing is left paused" over an agent that
was sitting disabled.

### O10 — Govern is cut into four slices

V2-3d-1 and V2-3d-2 recorded **three** slices; this slice carries the correction to
**four**, and it is the reason the correction was made: **Overseer** is a *read*
surface whose only writes retire and revive durable agents, and **Council** is *app
state* — a live store that the `payloadtypes` ratchet pins by path. Putting them in
one slice would have carried a view and a store into one review, which is exactly
what O10 exists to prevent. `docs/CONSOLE-V2-PLAN.md` (the O10 row and the V2-3d
row) and `architecture/NEXT.md` are updated in this slice.

## 3. What this slice built

### 3.1 The shared layer — `src/lib/oversight.ts` (421 nb)

One file, one copy of every rule:

- the **vocabulary**: `OversightTone` (the six V2 badge tones), `OversightIcon` (a
  **key**, not JSX — each surface draws its own glyph), `OversightRun`,
  `OversightAgent`, `OversightHelp` (narrowings of the generated daemon catalogue)
  and `OversightAgentState`;
- the **refetch rule**: `overseerShouldRefresh` — eleven kinds by name plus the
  incident family by subject — and `useOverseerReload`, the one subscribe → 700 ms
  debounce → refetch with its 15 s fallback poll and its unsubscribe;
- the **event line**: `oversightEventLine` — one sentence per event, with the tone
  and the icon family it belongs to;
- the **four derivations**: `oversightActiveRuns`, `oversightAgentState`,
  `oversightRoster`, `oversightRecentEvents`;
- the **four wordings**: `oversightRetirable`, `oversightRetireConfirm`,
  `oversightRetireReport`, `oversightReviveReport`;
- the **row view**: `oversightRunView` — the live stream's answer where it has one,
  the run's own row where it does not. A run that began before this browser opened
  carries its `agent` on the row and nothing in the stream, and the row is the only
  answer for it.

The constants are named: `LABEL_CLIP = 64`, `FEED_LIMIT = 10`, `DEBOUNCE_MS = 700`,
`POLL_MS = 15_000`, `OWNER_SLUG = "owner"`.

The icon is a key on purpose: the legacy page keeps its flat-colour glyphs and the V2
row keeps its token classes, and the two cannot disagree about what an event **is**
while still drawing it their own way.

### 3.2 The V2 row — `src/components/v2/govern/oversight.tsx` (608 nb)

A `Page` with a live/offline badge and a Reload, four `StatTile`s (active runs ·
agents enabled / total · retired · open help requests), and the four sections.

**Needs attention** — from · to · topic · what they need · waiting. A broadcast call
reads as `everyone`, the empty state says *Nobody is asking for help*, and the error
state says the help read failed.

**Active runs** — run · agent · doing · tool · model · when. Every row opens its run,
a sub-agent is marked, and the agent cell falls back to the run's own row when the
live stream knows nothing about it.

**Agent fleet** — agent · model · task type · state · actions, with the counts on the
filter chips (All · Enabled · Paused · Retired), a Radix `Switch` for pause/resume
that says which way it will go, Retire and Revive, a retired agent's own reason in
its state badge, the roster root's cell saying why it has no retire control, and the
truncation note when the roster is bigger than the page that was read.

**Recent activity** — when · what happened · who, printed with the shared event line
in the tone the rule gives it, and an empty state that says it is *waiting for
events* rather than showing nothing.

Retire and revive report what the daemon says they paused; a failed write says what
failed and leaves the row busy-safe.

### 3.3 The legacy page — 533 → **448 nonblank lines** (−85)

It keeps its own card layout, its `<Advanced>` folds, its 60-row fleet window and its
`LoadMoreFooter` until V2-4 retires the legacy console. What it no longer owns is a
second implementation of the rules: the local `Run` / `AgentProfile` / `HelpMsg`
shapes, `REFRESH_KINDS`, `isSignificant`, `describe`, the inline debounce-and-poll
effect, the inline retirement confirmation and the retired-filtered counters are
gone, and `overseerShouldRefresh` is no longer exported from a feature — it is
imported from `@/lib/oversight`.

What it keeps is `ICONS` and `TONE_CLASS`: the glyph and the flat colour each tone
wears **on that surface**. That is the legacy vocabulary, and the V2 layer may not
speak it.

Its own suite (`features/overseer/components/Overseer.test.tsx`, 4 tests) passes. It
grew by 19 nonblank lines for one reason, and the reason is the move itself: the
rules now live behind a hook, so the test's `subscribe` double has to be
**referentially stable** exactly as `useEvents`' is in production — a fresh arrow on
every render made the dashboard's `[subscribe]` effect re-run on every render, so the
mount fetch repeated for as long as the double was mounted.

### 3.4 The routing

`App.tsx` gained the lazy `OverseerV2` chunk and the `v2 && active === "overseer"`
branch (+12 nb). `#overseer` still means the Overseer row in both consoles.

## 4. The gates

### 4.1 The derivations — `src/lib/oversight.test.ts` (37 tests)

The refetch rule (eleven kinds by name, the incident family by subject, the raw feed
noise ignored); the event line (each family, the shared incident summary, a run named
by intent then correlation then `task`, the iteration count, a failure's error only
when there is one, the auto-continue sentence, a sub-agent's task then correlation
then `delegated`, a council consensus read as information rather than a colour of its
own, a call for help separated from an ordinary board post, a retry's attempt and
reason, the raw-kind fallback, a non-text payload value dropped, a long value cut);
the four derivations (a run with no status kept because the daemon omits it in
flight, `retired` read as exact `true`, a disabled agent paused and an absent flag
enabled, a retired agent in the graveyard whatever its flag says, the live total with
the graveyard beside it, the feed newest-first and capped at `FEED_LIMIT`); the four
wordings (the roster root never retirable, the confirmation's target and blast radius
and way back, a retirement that paused nothing reported as zero, a revival that says
the agent itself is paused, a revival that says what it left paused, a revival that
really left nothing saying so plainly, and no claim about an agent when the daemon
sent no profile); and the row view (the stream preferred, the row fallback, no wake
label for a context that carries no wake source, empty strings rather than
`undefined`).

### 4.2 The surfaces — `src/v2oversight.test.tsx` (26 tests)

The guarded retirement (asks with the shared words, posts nothing when it is
declined, retires on confirmation and reports what the daemon says it paused, revives
from the graveyard and reports that the agent itself is still paused, keeps the row
busy-safe when the write fails and says what failed); the roster (pause and resume
through the switch, Resume rather than Pause for an agent that is already paused, the
fleet filtered by state with the counts on the chips, an empty bucket saying so
instead of drawing a blank table, a retired agent's own reason, the graveyard counted
beside the live roster, the truncation note, the roster root's cell saying why it has
no retire control); the four sections (a broadcast call read as everyone, an
unanswered call's waiting time, the agent of a run the stream knows nothing about, an
active row opening its run, a sub-agent marked, the feed saying it is waiting, the
feed printing the shared event line in the tone the rule gives it); the failures (a
failed runs read, a failed roster read and a failed help read each reported by their
own section instead of an empty list, with the two sections that did answer kept);
and — the tests that matter most — **one implementation, two surfaces**: the legacy
page prints the SAME event line and sends the SAME retirement confirmation as the V2
row.

### 4.3 The browser — `frontend/e2e/v2-oversight.spec.ts` (6 tests)

Five V2 tests (the row mounts with its four sections and its tiles; a read that failed
is reported by its own section and the others still answer; a call for help lands in
Needs attention and in the live feed; a retirement round-trips through the graveyard
and reports what it paused; the roster root is not offered a retirement and the cell
says why) and one legacy test (the legacy page keeps its folds and opens the same
confirmation).

The spec **seeds itself**: it adds an agent through the console's own API, sends a
call for help, closes it with a `reply_to` post and takes the agent back out again. A
help request is not closed by an ack — only a reply closes it — so a spec that left
one open would leave every later run reading a call nobody answered. The
section-failure test aborts the help read with `page.route`, which is the only way to
make one read fail while the other two answer.

Whole package: **16 specs / 75 tests, 75/75**.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `typecheck` (`tsc --noEmit`) | ✅ |
| `knip` (unused exports and types) | ✅ `{"issues":[]}` |
| the whole unit suite | ✅ **184 files / 1,841 tests** |
| `vitest --coverage` (the voice config) | ✅ 7 files / 77 tests, **100 %** statements · branches · functions · lines (553 / 434 / 154 / 470) |
| `staticcheck ./...` | ✅ no findings |
| `go test ./tools/openapi/` | ✅ |
| `go run ./tools/docsindex` | ✅ the documentation index agrees with the `docs/` tree |
| `go run ./tools/structure-md -check` | ✅ exit 0 |
| `gitleaks detect` (whole history) | ✅ **no leaks found** — 3,045 commits, 454.86 MB |
| `build` → `kernel/webui/dist` | ✅ **byte-identical rebuild** (140 files, SHA-256 digest unchanged) |
| the browser e2e | ✅ **75/75** across all 16 specs |

The suite went from **182 files / 1,778 tests** to **184 / 1,841**:
`lib/oversight.test.ts` brought **37** and `v2oversight.test.tsx` **26**, and nothing
else changed count.

**One local caveat, recorded because it is a real difference from CI.** The full
suite is green at `--maxWorkers=2`. With this machine's default worker count (32
CPUs) two runs dropped **17 files / 28 tests** — 27 of them `Test timed out in
5000ms` and one a `waitFor` timeout. None of the 28 was an assertion failure: they are
the suite's 5-second per-test budget under 32-way parallel load, and CI runs on 4
vCPUs with the default pool. Every count in this document comes from a
`--maxWorkers=2` run.

## 5. The proof

### 5.1 The mutation harness — 73 mutations, all caught, run twice

`.temp_files/v2_3d3_mutate.ps1` mutates the slice's own code and asks the gates
whether they noticed. A mutation counts as **caught** only when a gate's assertion
failed **and** the failing test is the one that owns the rule; a mutation that did not
change the tree is a **BAD-COMMAND**; a broken module graph is a **BUILDERR**; a
runner that collected zero tests is **NO-TESTS**; anything else — a crash, or a
*different* test — is **UNKNOWN** and is never counted as a catch. **The gate set is
the same seven files for every mutation** — `lib/oversight.test.ts`,
`v2oversight.test.tsx`, the legacy `Overseer.test.tsx`, `ds.v2.test.ts`,
`boundaries.test.ts`, `tokens.v2.test.ts` and `payloadtypes.ratchet.test.ts` —
because narrowing it per mutation would let a mutation "pass" by being run against
the wrong tests. A run that examined nothing is a harness failure, not a pass.

The 73 mutations are **38 on the shared rules**, **30 on the V2 row** and **5 on the
legacy page**; **62 replace**, **5 remove** and **6 add** text.

| # | The mutation | Caught by |
|---|---|---|
| 01 | the incident family is not asked | oversight.test.ts — *overseerShouldRefresh refetches on an incident-family SUBJECT the kind does not name* |
| 02 | a refresh kind is dropped | oversight.test.ts — *overseerShouldRefresh refetches on every state-changing kind, by name* |
| 03 | the raw feed noise refreshes | oversight.test.ts — *overseerShouldRefresh ignores the raw feed noise* |
| 04 | a repair is not a warning | oversight.test.ts — *oversightEventLine paints an automatic repair as a warning and the rest of the family as information* |
| 05 | the incident summary is dropped | oversight.test.ts — *oversightEventLine reads an incident event with the shared incident summary* |
| 06 | a run is named by intent only | oversight.test.ts — *oversightEventLine names a run by its intent, then its correlation id, then the word task* |
| 07 | the iteration count is dropped | oversight.test.ts — *oversightEventLine counts the iterations a completed run took, and says nothing when there were none* |
| 08 | a failure prints a dangling colon | oversight.test.ts — *oversightEventLine prints a failure's error, and only when there is one* |
| 09 | the continue sentence is generic | oversight.test.ts — *oversightEventLine says an auto-continued run passed its iteration limit* |
| 10 | a sub-agent loses its correlation | oversight.test.ts — *oversightEventLine names a spawned sub-agent by its task, then its correlation, then the word delegated* |
| 11 | a consensus reads neutral | oversight.test.ts — *oversightEventLine reads a council consensus as information, not as a colour of its own* |
| 12 | a call for help is a plain post | oversight.test.ts — *oversightEventLine separates a call for help from an ordinary board post* |
| 13 | a retry loses its attempt | oversight.test.ts — *oversightEventLine prints a retry's attempt and its reason* |
| 14 | the raw kind is dropped | oversight.test.ts — *oversightEventLine falls back to the raw kind, and to the word event* |
| 15 | a non-text value is printed | oversight.test.ts — *oversightEventLine drops a payload value that is not text instead of printing it* |
| 16 | a long value is not cut | oversight.test.ts — *oversightEventLine cuts a long payload value instead of printing all of it* |
| 17 | a run with no status is finished | oversight.test.ts — *oversightActiveRuns keeps a run with no status, because the daemon omits it while a run is in flight* |
| 18 | retired is read as truthy | oversight.test.ts — *oversightAgentState reads retired as an exact true, not as anything truthy* |
| 19 | a disabled agent reads enabled | oversight.test.ts — *oversightAgentState reads a disabled agent as paused and an absent flag as enabled* |
| 20 | a retired agent reads paused | oversight.test.ts — *oversightAgentState puts a retired agent in the graveyard whatever its enabled flag says* |
| 21 | the total folds in the graveyard | oversight.test.ts — *oversightRoster counts the LIVE roster and reports the graveyard beside it* |
| 22 | the feed keeps the noise | oversight.test.ts — *oversightRecentEvents keeps the significant events, newest first, and nothing else* |
| 23 | the feed is oldest first | oversight.test.ts — *oversightRecentEvents keeps the significant events, newest first, and nothing else* |
| 24 | the feed limit is not applied | oversight.test.ts — *oversightRecentEvents keeps at most the feed limit* |
| 25 | the roster root is retirable | oversight.test.ts — *oversightRetirable never offers to retire the identity the others report to* |
| 26 | the words drop the blast radius | oversight.test.ts — *oversightRetireConfirm names the target, the blast radius and the way back* |
| 27 | the report invents its numbers | v2oversight.test.tsx — *the V2 Overseer row — the guarded retirement retires on confirmation, and reports what the daemon says it paused* |
| 28 | a count is not a number | oversight.test.ts — *oversightRetireReport reports a retirement that paused nothing as zero, not as nothing at all* |
| 29 | the revival hides the agent | oversight.test.ts — *oversightReviveReport says the agent itself is paused, because a revival does not resume it* |
| 30 | the revival hides the triggers | oversight.test.ts — *oversightReviveReport says what a revival left paused, because it does not re-enable them* |
| 31 | nothing paused prints nothing | oversight.test.ts — *oversightReviveReport says so plainly when a revival really left nothing paused* |
| 32 | no profile claims a paused agent | oversight.test.ts — *oversightReviveReport claims nothing about the agent when the daemon sent no profile* |
| 33 | the row outranks the stream | oversight.test.ts — *oversightRunView prefers the live stream where it has an answer* |
| 34 | the row fallback is gone | oversight.test.ts — *oversightRunView falls back to the run's own row, which is the only answer for an older run* |
| 35 | a context with no wake prints one | oversight.test.ts — *oversightRunView prints no wake label for a context that carries no wake source* |
| 36 | an empty row answers undefined | oversight.test.ts — *oversightRunView answers with empty strings rather than undefined for a row with nothing* |
| 37 | a failed runs read is an empty list | v2oversight.test.tsx — *the V2 Overseer row — a read that failed reports a failed runs read instead of an empty list* |
| 38 | a failed roster read is an empty fleet | v2oversight.test.tsx — *the V2 Overseer row — a read that failed reports a failed roster read instead of an empty fleet* |
| 39 | a failed help read says nobody needs help | v2oversight.test.tsx — *the V2 Overseer row — a read that failed reports a failed help read instead of 'nobody needs help'* |
| 40 | a failed read blanks a section that answered | v2oversight.test.tsx — *the V2 Overseer row — a read that failed keeps the two sections that did answer* |
| 41 | the help section reads the roster answer | v2oversight.test.tsx — *the V2 Overseer row — a read that failed keeps the two sections that did answer* |
| 42 | the truncation note is gone | v2oversight.test.tsx — *the V2 Overseer row — the roster says when the roster is bigger than the page it read* |
| 43 | the roster root gets a retire button | v2oversight.test.tsx — *the V2 Overseer row — the guarded retirement says why the owner has no retire control, instead of drawing a silent gap* |
| 44 | the switch posts the wrong way | v2oversight.test.tsx — *the V2 Overseer row — the roster pauses and resumes an agent through the switch* |
| 45 | the switch does not say which way | v2oversight.test.tsx — *the V2 Overseer row — the roster offers Resume, not Pause, for an agent that is already paused* |
| 46 | the fleet is not filtered | v2oversight.test.tsx — *the V2 Overseer row — the roster filters the fleet by state, with the counts on the chips* |
| 47 | the chip counts are the whole roster | v2oversight.test.tsx — *the V2 Overseer row — the roster filters the fleet by state, with the counts on the chips* |
| 48 | an empty bucket draws a blank table | v2oversight.test.tsx — *the V2 Overseer row — the roster says so when no agent is in the bucket, instead of drawing a blank table* |
| 49 | a retired agent says nothing about why | v2oversight.test.tsx — *the V2 Overseer row — the roster prints a retired agent's own reason* |
| 50 | the graveyard is inside the live roster | v2oversight.test.tsx — *the V2 Overseer row — the roster counts the graveyard beside the live roster instead of inside it* |
| 51 | the retirement is not confirmed | v2oversight.test.tsx — *the V2 Overseer row — the guarded retirement asks with the shared words, and posts nothing when it is declined* |
| 52 | the retirement says nothing it paused | v2oversight.test.tsx — *the V2 Overseer row — the guarded retirement retires on confirmation, and reports what the daemon says it paused* |
| 53 | the revival hides the paused agent | v2oversight.test.tsx — *the V2 Overseer row — the guarded retirement revives from the graveyard, and reports that the agent itself is still paused* |
| 54 | a failed write says nothing | v2oversight.test.tsx — *the V2 Overseer row — the guarded retirement keeps the row busy-safe when the write fails, and says what failed* |
| 55 | a broadcast call is not everyone | v2oversight.test.tsx — *the V2 Overseer row — the four sections says a broadcast call went to everyone* |
| 56 | the waiting time is not shown | v2oversight.test.tsx — *the V2 Overseer row — the four sections lists an unanswered call for help, and how long it has waited* |
| 57 | the agent cell asks only the stream | v2oversight.test.tsx — *the V2 Overseer row — the four sections names the agent of a run the live stream knows nothing about* |
| 58 | an active row does not open its run | v2oversight.test.tsx — *the V2 Overseer row — the four sections opens the run an active row names* |
| 59 | a sub-agent is not marked | v2oversight.test.tsx — *the V2 Overseer row — the four sections says a run is a sub-agent when it has a parent* |
| 60 | the feed does not wait | v2oversight.test.tsx — *the V2 Overseer row — the recent feed says it is waiting when the stream has delivered nothing significant* |
| 61 | the feed prints its own line | v2oversight.test.tsx — *the V2 Overseer row — the recent feed prints the shared event line, in the tone the rule gives it* |
| 62 | the legacy page prints its own line | v2oversight.test.tsx — *one implementation, two surfaces prints the SAME event line on the legacy page and the V2 row* |
| 63 | the legacy page confirms in its own words | v2oversight.test.tsx — *one implementation, two surfaces sends the SAME retirement confirmation from the legacy page and the V2 row* |
| 64 | the legacy page ignores the stream | Overseer.test.tsx — *Overseer shows active run live context from the event stream* |
| 65 | the legacy page never reloads | Overseer.test.tsx — *Overseer shows active run live context from the event stream* |
| 66 | a hand-rolled dialog | ds.v2.test.ts — *primitive discipline does not hand-roll a dialog outside the shared primitives* |
| 67 | a legacy primitive in the V2 row | ds.v2.test.ts — *the V2 layers borrows no primitive from the legacy layer* |
| 68 | a feature import in the V2 row | boundaries.test.ts — *frontend boundaries keeps a feature out of another feature, and the shared layer out of the features* |
| 69 | a feature import in the shared layer | boundaries.test.ts — *frontend boundaries keeps a feature out of another feature, and the shared layer out of the features* |
| 70 | a raw colour literal | tokens.v2.test.ts — *no raw colour literal outside the token file does not add a raw colour literal* |
| 71 | a legacy flat colour | tokens.v2.test.ts — *the V2 layers speak only the new vocabulary names no legacy flat colour* |
| 72 | a hand-rolled interactive role | ds.v2.test.ts — *the V2 layers does not hand-roll an interactive role in the migrated surfaces* |
| 73 | a hand-written daemon row | payloadtypes.ratchet.test.ts — *the browser's payload views pin every daemon field they name by hand* |

**Both runs: 73/73 CAUGHT, with the expected assertion in every case, and the two runs
agree line for line** (146 verdict + caught-by lines each, compared with
`Compare-Object -CaseSensitive`).

### 5.1.1 One mutation escaped, and it was a real gap in the tests

The first full run caught 71 of 73, let **one** through, and turned one into a build
error. The escape is the part of the harness that earns its cost.

**#20 — a real gap in the tests.** `oversightAgentState` reads `retired` before
`enabled`, and the test pinned only `{ retired: true, enabled: true }` — a
combination the daemon never sends. `Store.SetRetired` sets `Enabled = false` on the
way to the graveyard ("a graveyard agent does not run"), so **every real retired agent
arrives with `enabled: false`**, and a rule that read the flag first would have called
all of them *paused*. The mutation was therefore not an equivalent mutant: it was a
rule the tests did not hold. The test now pins
`{ retired: true, enabled: false } → "retired"`, and the mutation is caught.

### 5.1.2 Two mutations were the harness's own fault

Both were **BUILDERR**, which is why BUILDERR is a verdict of its own and never a
catch.

**#08** — the replacement text carried a backslash before a backtick. In a .NET
replacement string a backslash is literal, so the file received a stray `\` and the
module failed to parse.

**#41** — the pattern matched only the opening `Promise.allSettled([`, so the three
reads and the closing `]);` were left dangling and the file did not parse. The
pattern was widened to the whole statement.

Both were fixed in the harness, and the two mutations were re-run **alone**
(`-Only "8,20"`) before the full runs, so a fix was never accepted on the strength of
a run that had already been invalidated.

Then the whole harness was run **three times** over the tree that ships — the first
report discarded as invalid for comparison, the second and third compared:
**73/73 CAUGHT in each** (379 s and 343 s), agreeing on **146 verdict lines, line for
line**.

### 5.1.3 The residue scan

`.temp_files/v2_3d3_residue_scan.ps1` is the inverse of the harness: it checks each
mutation's **pair** — the text it adds and the text it removes — in the tree the
harness leaves behind. A plain "the mutated text is present" test is not enough (the
mutated text is often already in the file), and a plain "the original is gone" test is
not enough either (an additive mutation keeps the original). The added text is matched
**literally** and the removed text as a **regex**, because that is how the harness
wrote and matched them. The table is **parsed out of the harness** rather than
copied, so the two cannot drift.

Run after each of the two compared runs: **residue 0/73 both times**, and the three
mutated files carry the **same SHA-256** across every measurement —
`lib/oversight.ts` `5D9F1807…8B69`, `components/v2/govern/oversight.tsx`
`375429E5…EBB3`, `features/overseer/components/Overseer.tsx` `0CA1A18E…307B`.

### 5.2 The bundle

The baseline is the **committed `dist` at `787a18f6`** (the merge of V2-3d-2),
measured with `.temp_files/measure_bundle_3d3.ps1`. The baseline side was extracted
with `git archive` rather than a scratch worktree; the current side was built from
scratch, and the rebuild is **byte-identical** to the tree's `dist` (140 files,
2,835,514 B).

| | baseline (`787a18f6`) | this slice | change |
|---|---|---|---|
| dist total | 2,820,938 B | 2,835,514 B | +14,576 B (+0.52 %) |
| dist files | 138 | 140 | +2 |
| the entry chunk (raw) | 213,620 B | 216,084 B | +2,464 B |
| the entry chunk (gzip) | 67,291 B | 67,938 B | +647 B |
| CSS (raw) | 137,621 B | 137,529 B | −92 B |
| CSS (gzip) | 21,371 B | 21,343 B | −28 B |
| the legacy `Overseer` chunk | 12,234 B | 10,117 B | **−2,117 B** |
| the V2 `oversight` chunk | — | 12,714 B | new |
| the shared `oversight` rules chunk | — | 3,788 B | new |

**The entry-chunk row is not the first paint, and this slice is where that shows.**
The entry chunk statically imports fourteen other chunks, so a re-partition can move
bytes between files without moving a single byte of what the browser fetches.
`.temp_files/measure_initial_payload.ps1` walks the static closure from `index.html`
instead:

| | baseline (`787a18f6`) | this slice | change |
|---|---|---|---|
| static chunks | 15 | 15 | 0 |
| JS (raw) | 875,693 B | 875,959 B | **+266 B** |
| JS (gzip) | 259,004 B | 259,051 B | **+47 B** |
| CSS (raw) | 137,621 B | 137,529 B | −92 B |
| CSS (gzip) | 21,371 B | 21,343 B | −28 B |
| **first paint (raw)** | 1,013,314 B | 1,013,488 B | **+174 B** |
| **first paint (gzip)** | 280,375 B | 280,394 B | **+19 B** |

The +2,464 B on the entry chunk is almost entirely a **re-partition**, and it is worth
naming because the earlier evidence documents report the entry file alone. In the
baseline one shared chunk (`dialog-CpeBW6Fg.js`, 6,715 B) carried the V2 **dialog**
primitives *and* the **controls** (ToggleGroup, Switch, Popover) for the entry chunk
and nine lazy chunks. In this build the controls are the shared chunk
(`controls-B7VjRyEU.js`, 4,517 B) and the **dialog primitives moved into the entry
chunk**: `DialogContent`, `DialogOverlay`, `DialogTitle` and `DockedDialogContent`
are in `index-p0vHwseW.js` and were in `dialog-CpeBW6Fg.js` before. The entry chunk
was already importing that chunk statically, so those bytes were already in the first
paint; what changed is the number of files, not the payload. The honest number for
this slice is **+174 B raw / +19 B gzip**, and the entry-file row should be read as a
file size, not as a cost.

Three things are worth reading out of the rest of the table.

The **legacy chunk lost 2,117 B** even though the page it builds is the same surface:
the rules moved out of it.

The **shared `oversight` rules chunk (3,788 B) is a dependency of both** the legacy
`Overseer` chunk and the V2 `oversight` chunk — the bundle-level statement of *one
copy of the rules, two surfaces*. The legacy path costs 10,117 + 3,788 = 13,905 B
(+1,671 B over the baseline's 12,234 B); the V2 path costs 12,714 + 3,788 = 16,502 B.
Both are lazy: neither is in the first paint.

The **+14,576 B on the dist total is almost all lazy**: the two new chunks (16,502 B)
minus the legacy chunk's loss (2,117 B) and the shared chunk's shrink (2,198 B).

### 5.3 The tree

| | before | after |
|---|---|---|
| `features/overseer/components/Overseer.tsx` | 533 nb | **448 nb** |
| `features/overseer/components/Overseer.test.tsx` | 164 nb | 183 nb |
| `lib/oversight.ts` | — | 421 nb |
| `lib/oversight.test.ts` | — | 369 nb |
| `components/v2/govern/oversight.tsx` | — | 608 nb |
| `v2oversight.test.tsx` | — | 418 nb |
| `e2e/v2-oversight.spec.ts` | — | 271 nb |
| `App.tsx` | 885 nb | 897 nb |

Both sides are counted the same way — nonblank lines, read from the text — and the
baseline side is read out of git at `787a18f6`, never from a remembered number.

## 6. What did not change

- the **daemon's contract**: the same `/api/runs`, `/api/agents`, `/api/board/help`
  and `/api/agents/{enable,retire,revive}`, and the same payloads;
- the **refusal to retire the identity the others report to** — now said on the V2
  row, still a disabled button on the legacy page;
- the **legacy page's own surface**: its cards, its folds and its 60-row window.
  Retiring that surface is V2-4's business;
- the **address**: `#overseer` still means the Overseer row in both consoles;
- **`app/help/system.ts`** — the console's help topics have no `overseer` topic, so
  nothing there needed to move.

Two documentation drifts were found and **deliberately left alone**, because they are
not this slice's and fixing them would widen the diff:

- `architecture/11-frontend-console.md` §6.4 says its `src/lib/` table lists "every
  non-test source file", and four files from earlier slices (`approvals.ts`,
  `policy.ts`, `schedules.ts`, `standing.ts`) are still not in it. This slice added
  `oversight.ts` and nothing else;
- the same file's §6.6 still says `Tests (166 files)`; the suite is **184** files.

## 7. What comes next

**V2-3d-4 — Council**, the last quarter of Govern:
`features/council/components/Council.tsx` (545 nb) with `lib/council.ts` and the
council store (309 nb) moving up, the `@pin` path change the `payloadtypes` ratchet
pins, and the two ledger drops that come with it. It rides last because a store is not
a view, and a slice that carries a view and a store cannot be reviewed for either.
