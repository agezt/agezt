# V2-3c-5 — Automate, part five: the workflows list, a table and an address for the canvas

> The fifth slice of the Automate section. The legacy 1,471-line Workflows page — a
> stack of glass cards over a React Flow canvas, and **no address at all** for a
> graph — became a **V2 table** on the V2 primitives, with a **new address**
> (`#workflows/<name>`) that both consoles read.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2 (C10)
> and §7 (O9). Siblings: [378-v2-3c4-…](378-v2-3c4-the-autonomy-row-a-table-and-one-pulse-console-evidence.md),
> [377-v2-3c3-…](377-v2-3c3-the-standing-orders-a-table-and-one-form-evidence.md),
> [376-v2-3c2-…](376-v2-3c2-the-schedule-form-one-form-for-both-consoles-evidence.md).

---

## 1. What was there

V2-3c-4 landed the Autonomy **row**. What it left standing was the last list in the
section that was not a table: the **Workflows** view — the graphs the daemon runs.

The legacy page was **1,471 nonblank lines** in one file, and it held two different
things:

| Piece | What it was |
|---|---|
| the **list** | a stack of glass **cards**, one per workflow, each carrying six badges of its own: the name, the enabled badge, the chain-kind chip, the trigger, the node count, the last run, and two action buttons |
| the **canvas** | the React Flow graph editor: the node panel, the per-node test, the AI copilot, the run drawer, the templates |
| the **derivations** | `workflowChainKind`, `WORKFLOW_WINDOW`, the wire types — local to the feature, in `types.ts` and `page.tsx` |
| the create flow | a name field plus the template gallery, in the same page |

Two things were true of it:

- the list was a **card list**. A card that carries six badges is not a row: it is a
  paragraph with a border around it, and the operator cannot compare two graphs
  without reading both of them end to end. "Which one is armed? Which one fires on a
  cron? Which one failed last night?" are questions a **column** answers;
- **a workflow had no address**. The console's hash router is id-only: `#workflows`
  addressed the list, and the canvas opened *in place*. "The graph I was editing
  yesterday" had no URL — it could not be bookmarked, shared or linked from a
  schedule target.

## 2. The decision this slice carried

### C10 — the list becomes a table, and the canvas gets an ADDRESS

So this slice did what V2-3c-1, -3 and -4 did, with the same discipline:

- the **list became a TABLE** — status · workflow · trigger · size · last run · actions —
  with the **counts on the filter chips** (all · draft · scheduled · reactive · on
  demand);
- the **derivations moved UP** into `lib/workflows.ts` — the wire types, the chain
  kinds, the counts and the name rule — so that the V2 layer and the legacy page read
  the **same** rules without importing each other (R2);
- the **canvas stayed legacy** (it is V2-3c-6 — the most interactive surface in the
  section, so it rides last), and the hand-off to it is an **ADDRESS**, not a call.

### Why an address and not a call

The V2 layer may not import a feature (`src/boundaries.test.ts`, R2), so the table
cannot call the legacy canvas. An address is the one hand-off both directions can
make — and it buys what the legacy view never had: **the graph has a URL**.

| Address | What it opens |
|---|---|
| `#workflows` | the list |
| `#workflows/<name>` | that workflow's canvas |
| `#workflows/_new` | the create flow |

A workflow is not a destination the operator navigates *to*; it is a thing they look
*at*. So the Workflows row stays **one row with one view** (`workflows`) — exactly
like a run under the Runs row, an agent under the Agents row, and an incident under
the Autonomy row. The nav surface count does not move, the ⌘K palette does not grow
an entry that needs a workflow name to mean anything, and the address space gains
exactly **one** new shape.

`_new` is safe because a workflow's name must start with a lowercase letter or a
digit (`WORKFLOW_NAME_RULE`): `_new` can never be a workflow's name, so the create
flow and a workflow can never be confused.

**Leaving the canvas lands on `#workflows`** — the list's own address — and not on an
emptied hash, which would resolve to the console's *fallback* view (Mission Control).
That is a real distinction the tests pin: "back to the list" must mean the list.

### What the ledgers say about that

`ds.v2.test.ts` carried **no** entry for the workflows feature: the legacy
`WorkflowModal` has no hand-rolled `role="dialog"`, so there is no dialog debt to
pay here. The canvas's forms are not Radix dialogs yet because the canvas is not
migrated yet — that is V2-3c-6's slice, and the ledger will follow it.

Two other ledgers **did** have entries, and they moved with the types:

| Ledger | Before | After |
|---|---|---|
| `viewrows.ratchet.test.ts` | `features/workflows/components/types.ts: WorkflowChainKind` | `lib/workflows.ts: WorkflowChainKind` |
| `payloadtypes.ratchet.test.ts` | three `@pin` entries and one `@own` entry on `features/workflows/components/types.ts` | the same four, on `lib/workflows.ts` |

A ratchet that names a file is a ratchet that names a **place**, and the place moved.
The pins are the type-level proof that the browser's `Wf`, `WfRun` and `WfTemplate`
still say what the daemon's rows say; the `@own` entry is the browser's own chain
vocabulary, which is not a daemon row.

### What did NOT change

- the **daemon bodies and the endpoints** — the same `/api/workflows`,
  `/api/workflows/enable`, `/api/workflows/remove`, and the same `with_runs=true`
  fold of the journal;
- the **name rule** — the same `^[a-z0-9][a-z0-9._-]{0,63}$`, now in one place and
  read by both consoles (the legacy page's own copy of the regex is gone);
- **no row-level "Run now"**. The legacy console runs a workflow from its **canvas**
  (the run saves the canvas first and then runs it). A row-level button would have
  to mean "run the SAVED graph" — a different thing, silently — or "save the canvas
  and run it", which is a side effect a list row must not have. So the row offers
  **Open**, and the canvas owns running, as it does today.

## 3. What this slice built

### 3.1 The table — `components/v2/automate/workflows.tsx` (335 nb)

One row per workflow, with the columns an operator scans:

| Column | What it says |
|---|---|
| **Status** | the enabled badge and the chain-kind badge (the one word: *draft*, *scheduled*, *reactive*, *on demand*) with the sentence behind it in the tooltip |
| **Workflow** | the name in the console's monospace face, and the description under it |
| **Trigger** | the trigger kind and its detail |
| **Size** | the node count |
| **Last run** | the status, when, and how long — or *never run* |
| **Actions** | **Open** (by address), enable/disable, remove (confirmed) |

Above it: the **filter chips** with their counts, and a **Load more** footer behind
the same `WORKFLOW_WINDOW` the legacy list uses.

The list is **windowed** and **refreshed** every 15 s, exactly as the legacy list is.

### 3.2 The shared layer — `lib/workflows.ts` (228 nb)

The wire types (narrowings of the generated catalog, not copies of it), the chain
kinds, the counts, the filter, the name rule and the window — all of them moved up
out of the feature, so that the V2 table and the legacy page read **one** copy.

`features/workflows/components/types.ts` survives as the feature's **view** of those
types (24 nb, a re-export), so every existing import keeps working.

### 3.3 The address — `lib/workflownav.ts` (102 nb)

The module that reserves `#workflows/<name>`, in the shape of `lib/runnav.ts`:
`openWorkflow`, `openWorkflowCreate`, `closeWorkflow`, `workflowNameFromHash`,
`workflowCreateRequested`. The name is percent-encoded (it comes from the daemon),
and a malformed `%`-escape names a workflow literally rather than crashing.

### 3.4 The legacy page and the router

The legacy page reads the address itself (`openName ?? workflowNameFromHash()`), so
**a bookmark opens the same graph in either console** — and its "Back to list" now
gives the address up as well, so the V2 table is what the address takes the operator
back to.

`nav.tsx`'s `viewFromHash()` resolves `#workflows/<name>` to the **workflows** view,
so the Workflows row stays highlighted while the canvas is open.

## 4. The gates

### 4.1 The table's and the address's contract — `src/v2workflows.test.tsx` (14 tests)

- the list is a **real table** — a caption, column headers, one row per workflow, and
  the columns' contents;
- the **counts** are on the chips, and a bucket with no workflows says **0** rather
  than disappearing;
- the **filter** narrows the list, and an empty **bucket** says "Nothing in this
  bucket" while an empty **list** says "No workflows yet" — two different truths;
- the **actions**: Open addresses the canvas, New workflow addresses the create flow,
  the enable **flips** the flag (`enabled: "true"` / `"false"`), and the remove
  **asks first**;
- the **hand-off is real in both directions**: the legacy canvas opens the workflow
  the address names, opens the create flow the address names, and gives the address
  up when it lets go of the graph;
- the address reaches the **Workflows row** (`viewFromHash()`), and an ordinary view
  is not a workflow.

### 4.2 The shared derivations' contract — `src/lib/workflows.test.ts` (11 tests)

The name rule (and that `_new` can never be a legal name), the four chain kinds
(including that a **disarmed** workflow is a *draft* whatever its trigger says), the
counts on the chips, and the bucket filter.

### 4.3 The address's contract — `src/lib/workflownav.test.ts` (6 tests)

The extraction, the refusal (a list address, a blank selection, and a **long foreign
hash** — reading past the prefix would carve a name out of it), the encoding
round-trip, the reserved create name, and both ways of leaving.

### 4.4 The browser — `frontend/e2e/v2-workflows.spec.ts` (5 tests)

Against a real daemon: the table with its caption and headers, the chips with their
counts, **Open → `#workflows/e2e-workflow` → the canvas → Back to list → the table
again**, a **bookmarked** workflow opening the same canvas, and the **legacy console
still rendering its own list**.

The harness now seeds a workflow beside the run, the schedule and the standing order
(`agt workflow save --file …`, in both `scripts/webui-e2e.sh` and
`scripts/webui-e2e.ps1`), so the row has something to render.

### 4.5 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | ✅ no errors |
| `npm run deadcode` (knip) | ✅ `{"issues":[]}` |
| `npm run build` | ✅ built |
| the unit suite | ✅ **176 files / 1,641 tests** |
| the e2e suite | ✅ **48/48** (43 before + 5 new) |
| `staticcheck ./...` | ✅ exit 0 |
| `go run ./tools/docsindex` | ✅ OK |
| `go run ./tools/structure-md -check` | ✅ exit 0 |
| the ratchets (`payloadtypes`, `viewrows`, `viewtypes`, `requestrows`, `ds.v2`, `tokens.v2`, `boundaries`) | ✅ all green, with the two ledgers moved in this slice |

## 5. The proof

### 5.1 The mutation harness — 26 mutations, all caught, run twice

`.temp_files/v2_3c5_mutate.ps1` mutates the slice's own code and asks the gates
whether they noticed. The discipline is the repo's: a mutation counts as **caught**
only when the gate failed **with the expected assertion**; a mutation that did not
change the tree is a **BAD-COMMAND**; a runner that could not start is a
**BUILDERR** — never a catch.

| # | The mutation | Caught by |
|---|---|---|
| 1 | the table loses its caption | `v2workflows` — *renders the list as a real table* |
| 2 | a column header is renamed away | `v2workflows` — *renders the list as a real table* |
| 3 | the filter stops filtering | `v2workflows` — *filters the list to one bucket* |
| 4 | the Open button stops addressing | `v2workflows` — *opens the canvas by ADDRESS* |
| 5 | the create button stops addressing | `v2workflows` — *asks for the create flow by address* |
| 6 | the enable stops flipping the flag | `v2workflows` — *disables an armed workflow and enables a disarmed one* |
| 7 | the remove stops asking first | `v2workflows` — *confirms before it removes a workflow* |
| 8 | the list stops folding the journal | `v2workflows` — *renders the list as a real table* |
| 9 | every bucket counts as one | `lib/workflows` — *counts every bucket* |
| 10 | a disarmed workflow is not a draft | `lib/workflows` — *a disabled workflow is a draft* |
| 11 | the name rule accepts anything | `lib/workflows` — *refuses an empty name and an illegal one* |
| 12 | the scheduled kind is renamed | `lib/workflows` — *a cron trigger is scheduled* |
| 13 | the bucket filter returns everything | `lib/workflows` — *filters the rows to one bucket* |
| 14 | the address stops naming a workflow | `lib/workflownav` — *returns null for the list address* |
| 15 | the name is not percent-encoded | `lib/workflownav` — *round-trips a name that needs encoding* |
| 16 | leaving the canvas empties the address | `lib/workflownav` — *closing the canvas lands on the list* |
| 17 | closing the canvas does nothing | `lib/workflownav` — *closing leaves an ordinary view alone* |
| 18 | the create flow takes a legal name | `lib/workflownav` — *names the create flow with the reserved name* |
| 19 | the legacy canvas stops reading the address | `v2workflows` — *the legacy canvas opens the workflow the address names* |
| 20 | the legacy canvas stops opening the create flow | `v2workflows` — *the legacy canvas opens the CREATE flow* |
| 21 | the canvas keeps the address on the way out | `v2workflows` — *leaving the canvas leaves the address too* |
| 22 | the address stops reaching the Workflows row | `v2workflows` — *the hash that names a workflow resolves to the Workflows view* |
| 23 | the V2 layer borrows a legacy primitive | `ds.v2` — *borrows no primitive from the legacy layer* |
| 24 | the V2 surface reaches up into a feature | `boundaries` — *keeps a feature out of another feature* |
| 25 | the shared layer reaches up into a feature | `boundaries` — *…and the shared layer out of the features* |
| 26 | a V2 surface uses a legacy flat colour | `tokens.v2` — *uses a legacy flat colour* |

**Both runs: 26/26 CAUGHT, with the expected assertion in every case, and the two
runs agree line for line** (28 verdict lines each, compared with `Compare-Object`).

The first run of the harness was **not** accepted: three mutations escaped it, and
each escape was a hole in a *test*, not in the code:

- *the scheduled kind is renamed* — the library test asserted the chain **id** but
  not the chain's **word**. The word is the contract (the row prints it), so the
  test now asserts it;
- *the address stops naming a workflow* — the guard that stops a foreign hash from
  being carved up was invisible to the tests, because every hash they tried was
  shorter than the prefix (a short hash slices to the empty string anyway). The
  test now tries a **long** foreign hash;
- *closing the canvas does nothing* — the mutation was caught, but by a **different**
  test than the one the harness named. The gate is the contract; the harness's
  expectation was corrected to the test that actually holds it.

A harness that reports a catch it cannot back with the expected assertion is a
harness that lies, and a test that cannot see a broken rule is a test that does not
exist.

### 5.1.1 The residue scan

`.temp_files/v2_3c5_residue_scan.ps1` is the inverse of the harness: it checks each
mutation's **pair** — the text it adds and the text it removes — in the tree the
harness leaves behind. A plain "the mutated text is present" test is not enough (the
mutated text is often already in the file), and a plain "the original is gone" test
is not enough either (an additive mutation keeps the original).

The scan is wired into the harness as a **pre-flight** (a dirty tree fails the run
before it starts) and a **post-flight** (the tree the harness leaves behind is
*checked*, not assumed). Both runs of this slice: **pre-flight clean, post-flight
clean, residue 0/26**.

The scan found three things about **itself** before the first run, and all three
were fixed: the check for "the enable flag stopped flipping" searched for a comma
that is not in the file (`enabled: w.enabled ? "false" : "true",`); the check for
"the bucket filter was removed" had the same text on both sides of the pair (a check
that cannot tell the two apart); and the check for "the shared layer reached up"
searched for a path that the file mentions **in a comment**, so it fired on a clean
tree.

### 5.2 The bundle

The baseline is **the same tree at `ed82493d`** (the merge of V2-3c-4), measured with
the same script (`.temp_files/measure_bundle_3c5.ps1`: raw bytes and gzip, over the
whole `dist`). The baseline side was extracted from the commit in a scratch worktree
and measured with the same script; the current side was built from scratch.

| | baseline (`ed82493d`) | this slice | change |
|---|---|---|---|
| initial chunk (raw) | 204,857 B | 206,418 B | +1,561 B (+0.76 %) |
| initial chunk (gzip) | 64,399 B | 64,841 B | +442 B |
| CSS (raw) | 137,406 B | 137,406 B | 0 |
| CSS (gzip) | 21,393 B | 21,393 B | 0 |
| the legacy Workflows chunk | 33,464 B | 33,087 B | −377 B |
| the V2 table chunk (new) | — | 5,521 B | +5,521 B |
| the shared derivations chunk (new) | — | 1,244 B | +1,244 B |
| the whole `dist` | 2,775,015 B | 2,782,969 B | **+7,954 B (+0.29 %)** |
| files in `dist` | 134 | 136 | +2 |

The whole bundle grew by **7,954 B (+0.29 %)** for a second list surface, and the
legacy chunk gave **377 B** back (the name rule and the chain kind left it for the
shared layer). The CSS did not move at all — the V2 table brings no new style, it
reuses the primitives that are already there.

### 5.3 The tree

```
 M architecture/11-frontend-console.md
 M architecture/NEXT.md
 M docs/CONSOLE-IA.md
 M docs/CONSOLE-V2-PLAN.md
 M docs/CONSOLE.md
 M frontend/src/App.tsx
 M frontend/src/app/api/payloadtypes.ratchet.test.ts
 M frontend/src/app/api/viewrows.ratchet.test.ts
 M frontend/src/app/help/automation.ts
 M frontend/src/features/workflows/components/page.tsx
 M frontend/src/features/workflows/components/types.ts
 M frontend/src/nav.tsx
 M scripts/webui-e2e.ps1
 M scripts/webui-e2e.sh
?? frontend/e2e/v2-workflows.spec.ts
?? frontend/src/components/v2/automate/workflows.tsx
?? frontend/src/lib/workflownav.test.ts
?? frontend/src/lib/workflownav.ts
?? frontend/src/lib/workflows.test.ts
?? frontend/src/lib/workflows.ts
?? frontend/src/v2workflows.test.tsx
```

(`kernel/webui/dist` is the rebuilt bundle; it is committed because `go:embed` needs
it and CI proves it is in sync.)

### 5.4 The sizes, measured the same way

Nonblank lines, measured the same way for every file.

| File | before | after | change |
|---|---|---|---|
| `lib/workflows.ts` | — | 228 | new |
| `lib/workflownav.ts` | — | 102 | new |
| `components/v2/automate/workflows.tsx` | — | 335 | new |
| `features/workflows/components/types.ts` | 100 | 24 | −76 |
| `features/workflows/components/page.tsx` | 1,471 | 1,497 | +26 |
| `src/lib/workflows.test.ts` | — | 122 | new |
| `src/lib/workflownav.test.ts` | — | 74 | new |
| `src/v2workflows.test.tsx` | — | 275 | new |
| `e2e/v2-workflows.spec.ts` | — | 107 | new |

The legacy page grew by **26 lines**: the address it reads, the effect that opens it,
and the "Back to list" that gives the address up. It did not shrink, because the
**canvas** is still in it — that is V2-3c-6's slice, and the page shrinks then.

The types file fell from 100 to 24 lines: what is left is the feature's **view** of
the shared layer.

## 6. What did not change

- the daemon: no Go file changed in this slice; `staticcheck` is clean and the
  contract is the daemon's, unchanged;
- the endpoints and their bodies, the `with_runs=true` fold, the enable/remove
  bodies;
- the legacy console's Workflows row: it still renders the legacy card list and the
  legacy canvas, and V2-3c-5 changed **nothing** about how it behaves;
- the nav surface: no view id was added, renamed or retired; the Workflows row is
  still one row with one view.

## 7. What comes next

**V2-3c-6 — the Workflows canvas.** The React Flow editor: the graph, the node panel,
the per-node test, the copilot, the run drawer, and the create form — on the V2
primitives, with the `ds.v2` ledger following whatever the canvas still hand-rolls.
It is the last piece of the Automate section and the most interactive surface in it,
which is why it rides last.
