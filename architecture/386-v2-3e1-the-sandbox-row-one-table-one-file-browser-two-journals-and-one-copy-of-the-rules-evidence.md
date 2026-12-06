# V2-3e-1 — Fleet, part one: the Sandbox row — one table, one file browser, two journals, and one copy of the rules

> The **first slice of the Fleet section**, and deliberately its smallest surface.
> Sandbox carries **no ledger debt** — no hand-rolled `role="dialog"`, no raw
> colour literal, no legacy primitive in the way — and it is **independent of the
> open IA question** (whether `agents` and `roster` stay two nav rows or become
> two tabs of one, and what the rail calls the section). A slice that settles
> nothing about the navigation can ship while that question is still open.
>
> What it does carry is the thing the whole section is built on: **the rules move
> up first**. The legacy page owned `isBuildNoise`, the fold, the filter, the
> window sizes, the download and the delete sentence — none of which the V2 layer
> could reach (`src/boundaries.test.ts`, R2). They are now in
> `src/lib/sandbox.ts`, and **the bundle proves there is one copy**: the legacy
> page's chunk and the V2 row's chunk both import the same `sandbox-*.js`.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §6 (the
> V2-3e row) and §4.2 (R2). Predecessor:
> [385-v2-3d4-…](385-v2-3d4-the-council-row-one-question-a-table-of-seats-a-journal-and-one-copy-of-the-rules-evidence.md).

---

## 1. What was there

The Fleet section is the largest left in the console — `Roster.tsx` alone is
1,462 lines — so it is cut **by surface**. Sandbox is the smallest of them, and
the only one whose legacy page was **455 nonblank lines**:

| Piece | Nonblank lines (before) |
|---|---|
| `features/sandbox/components/Sandbox.tsx` | 455 |
| `features/sandbox/components/Sandbox.test.tsx` | 178 |

The page owned **every rule it drew**, in one file:

| Piece | What it was |
|---|---|
| `NOISE_DIR` / `NOISE_EXT` / `isBuildNoise` | what counts as tool-generated rather than agent-authored |
| `PROJECT_WINDOW` / `FILE_WINDOW` (`60`, `60`) | how many project cards and file rows render at once |
| the fold + the filter | which files a project shows, and under what query |
| `downloadText` | the object-URL download, with its own revoke and anchor removal |
| the delete sentence | `Delete project "<name>"?` and the message under it |
| the exit-code rule | `typeof r.exit_code === "number" ? r.exit_code : Number(r.exit_code)`, inline in the log row |

Two things were wrong rather than merely ugly.

**A journal read that failed drew an empty log.** The legacy page hands both
journals to `LogHistoryPanel`, which renders an empty list when the first read
fails — `moreError` only covers *load-more*. An operator looking at "no sandbox
executions" could not tell that from "the daemon did not answer".

**An exit code that was never recorded read as a clean run.** The inline rule
coerced with `Number()`, and `Number(null)` and `Number("")` are both `0` — so
the badge that exists to say *this execution did not exit cleanly* painted green
for an execution whose exit code the daemon never sent.

One thing was right and had to stay right: the legacy page is a **card list with
its own chrome**, and it carries no ledger debt, so there is no "one
implementation, two shells" obligation here. It keeps its markup; it stops
owning the rules.

## 2. The decision this slice carried

### R2 — the rules move up, the row is built around them, and both surfaces read one copy

`components/` and `lib/` may not import a feature. A V2 Sandbox row therefore
could not have reused a single rule from `features/sandbox/`: not the noise
classifier, not the windows, not the confirmation sentence. So `src/lib/sandbox.ts`
is written **first**, and the V2 row is built on it; the legacy page is then
pointed at the same file and loses its copies.

The rule is not only "move it" but "**move it and hold it**": every rule that
moved up has a test that fails when it is broken, and the mutation harness in §5.1
is what asks whether those tests bite.

### C17 — the confirmation is an object, not a sentence in two places

The delete confirmation was the one rule that would have been **most** damaging to
copy: a sentence about what dies. It is now `sandboxDeleteConfirm(p)` — one
object with `title`, `message`, `confirmLabel` and `danger` — and both surfaces
call it. Same for the two window sizes: `SANDBOX_PROJECT_WINDOW` and
`SANDBOX_FILE_WINDOW` are one pair of numbers now, not one pair per surface.

The claim "one copy, two surfaces" is only true once these move too, which is why
they moved in this slice rather than the next.

### C18 — an exit code that was never recorded is not a clean run

`sandboxExitOk` refuses `null`, `undefined` and `""` before it coerces. This is a
**deliberate behaviour change on both surfaces**, including the legacy page: a
sandbox execution whose exit code the daemon did not send now paints as a
failure instead of a clean run.

## 3. What this slice built

### 3.1 The shared rules — `src/lib/sandbox.ts` (**211 nb**, new)

| Export | What it owns |
|---|---|
| `SbFile`, `SbProject` | the two wire shapes, indexed from the generated rows |
| `SANDBOX_PROJECT_WINDOW`, `SANDBOX_FILE_WINDOW` | `60` and `60` — one pair, both surfaces |
| `isBuildNoise(path)` | a directory segment **equal to or ending with** a noise word, or a file whose own extension is build output |
| `sandboxFileCounts(files)` | authored vs generated; a missing list is zero, not a failure |
| `sandboxVisibleFiles(files, query, showNoise)` | the fold and the filter, matching the query exactly as typed |
| `sandboxFileIsCode(name)` | source vs prose, case-insensitively, anchored |
| `sandboxProjectSentence`, `sandboxFileSentence` | the two count sentences, pluralised in the operator's own words |
| `sandboxFilesEmptyReason(fileCount, query)` | **why** a file browser is empty: empty project, filter matched nothing, or all-noise |
| `sandboxCensus(projects)` | the totals the tiles show |
| `sandboxExitOk(exit)` | §2 C18 |
| `sandboxDeleteConfirm(p)` | §2 C17 |
| `downloadText(name, text)` | the download, with its revoke and its anchor removal |

### 3.2 The V2 row — `src/components/v2/fleet/sandbox.tsx` (**603 nb**, new)

Built on the V2 primitives only (`Page`, `StatGrid`/`StatTile`, `Table`, `Field`,
`Switch`/`Label`, `Button`, `Badge`):

- **four tiles above the table** — Projects · Authored files · Generated files ·
  On disk — so the totals are read before the rows;
- **a project table** — Project · Authored · Generated · Size · Modified ·
  Actions — windowed at 60 with a real *Load 60 more projects*;
- **a file browser that is a separate section**, opened by a project and closing
  again, with the filter, the generated switch that says how many files it
  reveals, the 60-row window, and a row that expands to the file's content and
  offers the download;
- **two journals** (warden executions and blocked egress) on the daemon's own
  cursor, **each reporting its own failed read** — the thing the legacy panel
  could not do;
- an **8-second poll**, a reload button, and a delete that asks
  `sandboxDeleteConfirm(p)` before it posts.

### 3.3 The legacy page — 455 → **398 nonblank lines** (−57)

Its `NOISE_DIR`, `NOISE_EXT`, `isBuildNoise`, `downloadText`, `SbFile`,
`Project`, both window constants, the fold, the filter, the counts and the
delete sentence are **gone**; it imports them from `src/lib/sandbox.ts`. It keeps
its cards, its `LogHistoryPanel`s and its `ToggleChip`, and it now paints the
exit badge through `sandboxExitOk` — so it inherits the C18 correction.

### 3.4 The routing

`src/App.tsx` gains a lazy `SandboxV2` chunk and one `v2FleetView` branch
(`v2 && active === "sandbox"`). `src/ds.v2.test.ts` gains `components/v2/fleet/`
in `MIGRATED` (+2 lines), which is what holds the new row to the V2 rules.

## 4. The gates

| Gate | Count |
|---|---|
| `src/lib/sandbox.test.ts` | **20 tests** |
| `src/v2sandbox.test.tsx` | **19 tests** |
| `features/sandbox/components/Sandbox.test.tsx` | **8 tests** (was 5 blocks; the `isBuildNoise` describe left with the rule) |
| `frontend/e2e/v2-sandbox.spec.ts` | **6 tests** |

The 47 unit tests are counted two ways: vitest reports **3 files / 47 tests**,
and the files hold 20 + 19 + 8 = 47 `it(` blocks.

The browser spec covers: the row mounting with its census, table and both
journals; the browser folding, filtering and reading a file; a journal read that
failed being reported **by its own section** while the census is unaffected; the
delete naming its blast radius and a decline changing nothing; the legacy page
folding the same files and opening the same confirmation; and the legacy page
**not** reporting a failed journal read — the difference from §1 is asserted, not
assumed.

Gates that already held and still hold: `boundaries.test.ts` (R2),
`tokens.v2.test.ts` (no raw colour literal, no legacy flat colour),
`ds.v2.test.ts` (no hand-rolled role, no legacy primitive in the V2 layer),
`payloadtypes.ratchet.test.ts`, `knip` (`npm run deadcode` → `{"issues":[]}`).

## 5. The proof

### 5.1 The mutation harness — 60 mutations, all caught, run twice

`.temp_files/v2_3e1_mutate.ps1` breaks every rule this slice added or moved and
asks the gates to notice. The gate set is **the same six files for every
mutation**: `src/lib/sandbox.test.ts`, `src/v2sandbox.test.tsx`,
`src/features/sandbox/components/Sandbox.test.tsx`, `src/ds.v2.test.ts`,
`src/boundaries.test.ts`, `src/tokens.v2.test.ts`. Outcomes are classified
`CAUGHT` / `ESCAPED` / `BUILDERR` / `NO-TESTS` / `BAD-COMMAND` / `UNKNOWN`, and a
`CAUGHT` must be **the test that owns the rule** — its name carries the expected
text — so a crash or a neighbour's failure is never counted as a catch.

| Target | Mutations |
|---|---|
| `src/lib/sandbox.ts` | 23 (01–23) |
| `src/components/v2/fleet/sandbox.tsx` | 26 (24–49) |
| `src/features/sandbox/components/Sandbox.tsx` | 5 (50–54) |
| `ds.v2` / `tokens.v2` | 4 (55–58) |
| `boundaries` | 2 (59–60) |

**The two runs agree line for line.** Both reports are 187 lines; every line is
identical except the elapsed time (324 s and 293 s). Both end
`EVERY MUTATION WAS CAUGHT`, exit 0.

#### 5.1.1 The first run let one mutation through, and it was a real gap

Mutation 01 drops the **suffix** half of the directory rule
(`seg === d || seg.endsWith(d)` → `seg === d`). It **ESCAPED**: every existing
fixture named a noise directory *exactly* (`.git`, `.deps`, `node_modules`), so
the `endsWith` half had never been exercised. The rule had moved up faithfully
and was still not held. A test was added — *"flags a noise directory by its
SUFFIX, not only by its whole name"* — and mutation 01 is now caught by exactly
that test.

The second run then reported mutation 01 as **UNKNOWN**, not `CAUGHT`: the
harness's expected-text label still named the old expectation, so the run failed
on the new test and the harness could not call it the rule's own. That is the
harness's mistake, not a catch, and it was fixed by naming the new test — never
by widening the classification.

### 5.2 The residue scan — and the scan's own bug

The harness restores the tree in `finally`. That is the harness's word about
itself, so the residue scan asks the **tree**: the file set this slice owns (via
`git status --porcelain -uall`), every mutation's own marker, every line a REMOVE
mutation deleted, the six gates, and a whole-frontend typecheck.

The first scan reported **two residues that were not residues**: mutation 44's
text `setErr(null);` and mutation 30's text `{counts.generated}</span>` both
exist **legitimately** in the original file (two error clears, and the "Files a
tool left behind" cell). Asking "is it absent?" can only ever answer "no" there,
so the scan was asking the wrong question. It now asks **how many** —
`setErr(null);` must appear exactly twice, `setErr((e as Error).message);`
exactly twice, and each of the two table cells exactly once.

A scan that was just made to pass proves nothing unless it is shown to fail on
what it is meant to catch, so `.temp_files/v2_3e1_residue_probe.ps1` rebuilds
**both** leftovers in a copy under `.temp_files` (the repository tree is never
touched) and asks the same two questions of the copy:

```
caught mutation 44 (setErr(null)):
    count: 'setErr(null);' is 4, original 2
    count: 'setErr((e as Error).message);' is 0, original 2
caught mutation 30 (authored cell):
    count: '<span title="Files the agents wrote">{counts.authored}</span>' is 0, original 1
    absent: '<span title="Files the agents wrote">{counts.generated}</span>' is present
THE TIGHTENED SCAN BITES: both leftovers are rejected, the original passes
```

The scan then ran against the real tree: **`NO RESIDUE — the tree is the tree the
gates were asked about`**, exit 0.

### 5.3 The bundle — and a second witness for the restore

`kernel/webui/dist` is committed and CI rebuilds it on Linux and diffs it, so the
bundle is measured, not assumed:

| | base `4775cb3f` | this slice | delta |
|---|---|---|---|
| files | 143 | 145 | +2 |
| total bytes | 2,845,910 | 2,858,011 | +12,101 |
| `index-*.js` raw / gzip | 217,125 / 68,286 | 217,381 / 68,379 | +256 / +93 |
| `*.css` raw / gzip | 138,154 / 21,376 | 138,154 / 21,376 | 0 |
| legacy `Sandbox-*.js` | 9,166 (gzip 3,492) | 7,962 (gzip 2,886) | −1,204 (−606) |
| new `sandbox-AwHQLVpa.js` (the V2 row) | — | 11,265 (gzip 3,392) | new |
| new `sandbox-Bi3W6VUa.js` (the shared rules) | — | 1,784 (gzip 981) | new |

Both file counts and both byte totals were measured a second way — `git ls-tree -r
--long 4775cb3f -- kernel/webui/dist` gives 143 files and 2,845,910 bytes for the
base, and the working tree gives 145 and 2,858,011.

**One copy, proven in the bundle.** The legacy page's chunk and the V2 row's
chunk each import `sandbox-Bi3W6VUa.js` exactly once. The claim is not only true
of the source tree; it is true of what ships.

**The restore is confirmed by the bundle too.** The dist was rebuilt after the
mutation runs and its SHA-256 manifest compared with the build taken before them:
145 files, **byte-identical**. A restore that had silently lost a line would have
moved the bundle.

### 5.4 The lines (nonblank, both sides measured the same way)

| File | Before | After | Delta |
|---|---|---|---|
| legacy Sandbox page | 455 | 398 | −57 |
| legacy Sandbox test | 178 | 175 | −3 |
| `lib/sandbox.ts` (new) | 0 | 211 | +211 |
| `lib/sandbox.test.ts` (new) | 0 | 255 | +255 |
| the V2 Sandbox row (new) | 0 | 603 | +603 |
| `v2sandbox.test.tsx` (new) | 0 | 406 | +406 |
| `e2e/v2-sandbox.spec.ts` (new) | 0 | 269 | +269 |
| `App.tsx` | 905 | 917 | +12 |
| `ds.v2.test.ts` | 361 | 363 | +2 |
| **total** | **1,899** | **3,597** | **+1,698** |

### 5.5 The tree

| Gate | Result |
|---|---|
| `npm run typecheck` (src + e2e) | clean |
| `npm run deadcode` (knip) | `{"issues":[]}`, exit 0 |
| full vitest (`--maxWorkers=4`) | **189 files / 1,926 tests passed** |
| `npm run test:coverage:voice` | 7 files / 77 tests, 100% statements · branches · functions · lines |
| `e2e/v2-sandbox.spec.ts` | 6 / 6 |
| full Playwright suite | 86 passed, 1 skipped, 0 failed |
| `go test ./tools/openapi/` | ok |
| `staticcheck ./...` | clean (with `GOTOOLCHAIN=go1.27.1`) |
| `go run ./tools/docsindex` | OK |
| `go run ./tools/structure-md -check` | clean |
| `gitleaks` — whole history | 3,049 commits, no leaks |
| `gitleaks` — working tree `frontend/`, `architecture/`, `docs/` | no leaks |

The 189 test files are counted two ways as well: vitest reports **Test Files 189
passed (189)**, and the tree holds 189 `*.test.ts` / `*.test.tsx` files under
`frontend/src` (plus 19 Playwright specs under `frontend/e2e`).

## 6. What did not change

- **The legacy Sandbox page is not deleted.** It carries no ledger debt, so the
  "one implementation, two shells" rule does not apply to it: it keeps its own
  chrome and reads the rules. It goes in V2-4 with the rest of the legacy shell.
- **The legacy page still does not report a failed journal read.** The V2 row
  does. The difference is asserted by an e2e test rather than left implicit.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **The IA question is still open**: whether `agents` and `roster` stay two nav
  rows or become two tabs of one, and what the rail calls the section. This slice
  deliberately does not touch `nav.tsx`.

### Flagged, out of scope, not changed

- `frontend/e2e/v2-council.spec.ts:199` — *"the shared seat editor round-trips a
  membership"* failed in one of two full e2e runs: after `Escape` on the picker,
  `getByRole('dialog', { name: 'Council seats' })` was not found. Two stacked
  Radix dialogs (the seats dialog and the Combobox dialog) race on Escape. It
  belongs to the previous slice's files, which this slice does not touch, and CI's
  `retries: 2` absorbs it. **Not measured** — no dedicated repeat runs were done.
- `frontend/src/components/AgentPicker.test.tsx:11` — the same
  `beforeEach(() => getJSON.mockReset())` trap vitest 4.1.11 punishes (a function
  returned from `beforeEach` is called as cleanup).
- `architecture/11-frontend-console.md` §6.4 — the `src/lib/` table is still
  missing `approvals.ts`, `policy.ts`, `schedules.ts` and `standing.ts`. This
  slice added only its own entry (`sandbox.ts`).

## 7. What comes next

The Fleet section continues by surface, largest risk last:

1. **V2-3e-2 Capabilities** — `market` (896) + `execution-profiles` (1,177)
2. **V2-3e-3 Skills** (992)
3. **V2-3e-4 the Fleet rules move up** — `roster/*`, `agentlive`, `agentactivity`
   into `lib/` (ten copy-pairs)
4. **V2-3e-5 Agents (Directory) + `Fleet.tsx`**
5. **V2-3e-6 Roster** — the two ledger dialogs close
6. **V2-3e-7 AgentDetail / AgentPage**
