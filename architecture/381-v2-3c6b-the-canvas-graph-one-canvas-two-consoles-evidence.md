# V2-3c-6b — Automate, part six (b): the canvas GRAPH — one canvas, two consoles

> The second half of the last slice of the Automate section. V2-3c-6a moved the
> canvas **panels** to the V2 layer; this one moves the **graph** — the React
> Flow host, the node card, the palette — and the editor around them. After it
> there is **one** canvas and **two** shells: the legacy console page and the
> V2 table open the same component, and the **address** is what carries the
> operator between them.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2
> (C12) and §7 (O9). Siblings:
> [380-v2-3c6a-…](380-v2-3c6a-the-canvas-panels-on-the-v2-primitives-evidence.md),
> [379-v2-3c5-…](379-v2-3c5-the-workflows-list-a-table-and-an-address-for-the-canvas-evidence.md).

---

## 1. What was there

V2-3c-6a landed the canvas **panels** and left the **graph** in the feature.
The legacy page was **804 nonblank lines** after that slice, and it still held
two different things:

| Piece | What it was |
|---|---|
| the **list** | a card per workflow, the enable/disarm and remove actions, the last-run stamp |
| the **graph** | the React Flow host, the node view, the palette, `toFlow` / `fromFlow` / `portsForNode` |
| the **editor** | the live SSE subscription, the save and run paths, the toolbar, the selected-node state |

And the **V2 console** did not own its canvas. While `#workflows/<name>` was
live, the V2 branch **stood down** and the **legacy** page rendered — so a V2
operator landed on a legacy surface, and the `App` carried a `workflowName`
state of its own to decide when to stand down. The address was read in **two**
places (the `App` and the legacy page), and the two consoles had two ways to
open the same graph.

Three things were true of the graph:

- the **node card drew itself in the legacy flat vocabulary** — `bg-card`,
  `text-muted`, `bg-panel` — while the panels around it had already moved to
  the V2 tokens;
- the **conversion helpers spoke React Flow's shapes** inside a feature file:
  `toFlow` and `fromFlow` are `Node` / `Edge` / `MarkerType` values, and the
  file that held them was a page about workflows;
- the **ports a node declares** — the one piece of the graph that is *not*
  React Flow's — had no home in the shared layer, so the node card and the
  node form could not both read it.

## 2. The decision this slice carried

### C12 — the graph moves to the V2 layer, and the address becomes the hand-off

- the **graph MOVED** to `components/v2/automate/workflow-graph.tsx` (the host,
  the node view, the palette) and the **editor** to
  `components/v2/automate/workflow-canvas.tsx` (the live arc, the save and run
  paths, the toolbar);
- the **helpers split by what they speak**: `toFlow` and `fromFlow` are React
  Flow's shapes, so they live **with the graph**; the one pure piece — the
  ports a node declares — moved **up** into `lib/workflowcanvas.ts` as
  `workflowNodePorts`, next to the field table and the node summary;
- the **new workflow's starting graph** became `workflowDraft` in the same
  shared layer, so both consoles build "a new workflow" the same way;
- **there is now ONE canvas**: the legacy page renders it, and the V2 table
  **reads the address itself** — `#workflows` is the table,
  `#workflows/<name>` is the canvas, `#workflows/_new` is the create flow — so
  the `App` keeps no workflow address of its own.

### Why the address stayed the hand-off

The V2 layer may not import a feature (`src/boundaries.test.ts`, R2), so the
table cannot call the canvas the way the legacy page used to. It **addresses**
it instead. V2-3c-5 gave the address; V2-3c-6b made the address the **whole**
hand-off: the table no longer stands down and waits for a legacy page to
notice.

### Why the graph and the panels are two files

The graph is React Flow; the panels are Radix. They share the node's *data*
(one type, `WorkflowNodeData`), and nothing else. The graph imports that type
**as a type only** — so the node panel does not drag React Flow into its
chunk, and the panel does not drag the graph into the table's.

## 3. What this slice built

### 3.1 The graph — `components/v2/automate/workflow-graph.tsx` (319 nb)

The palette, the React Flow host and the node card, on the V2 tokens and the
V2 **tones** the catalogue gave the node types in V2-3c-6a. The card says
three things — what **kind** of node it is, what the operator **named** it,
and what it is configured to do ("cron every 30s") — and the type's ports are
drawn under it, so a branch is visible without opening the node.

`toFlow`, `fromFlow`, `connectEdge` and `freshWorkflowID` live here too: they
speak React Flow's types, so they belong with the graph.

### 3.2 The canvas — `components/v2/automate/workflow-canvas.tsx` (345 nb)

The editor: the toolbar, the live node status from the journal arc, the save
and run paths, the copilot, the run history and the node form. It opens the
workflow the **address** names, and it opens an **unsaved** graph when the
caller hands one over (that is what the create flow does: a template's graph
under a new name, waiting to be reviewed and saved).

### 3.3 The shared layer — `lib/workflowcanvas.ts` (332 → 374 nb)

Two additions, both pure and both read by both consoles:

- `workflowNodePorts(type, config)` — the ports a node declares: `out`, the
  `error` branch of a failable node, a condition's `true` / `false`, a
  switch's own cases plus `default`;
- `workflowDraft(name, template)` — the graph a **new** workflow starts with:
  a template's graph under a new name, **unsaved**, or one trigger node when
  there is no template.

### 3.4 The legacy page — 804 → **343 nonblank lines**

The React Flow host, the node view, the palette, the editor state, the local
`toFlow` / `fromFlow` / `portsForNode` and the fresh-id helper are **gone**
from the feature. The page is now the **list** and the address; the canvas it
opens is the V2 one.

The **public surface is unchanged**: `CopilotPanel`, `RunsDrawer`, `summarize`,
`runToStatus`, `workflowRunSourceLabel`, `toFlow`, `fromFlow` and
`portsForNode` are still exported from `features/workflows/components/Workflows.tsx`,
under the same names, because the feature re-exports them from their new
homes. **The 44 legacy workflow tests pass without a single edit.**

### 3.5 The V2 table — the address, read

`components/v2/automate/workflows.tsx` (335 → 414 nb) now decides what the
address means: the **table**, the **canvas** for a named workflow, or the
**table with the create flow open**. The table's own polling stops while a
canvas is on screen — the canvas has its own live arc.

### 3.6 The `App` — one address state fewer

`App.tsx` (866 → 858 nb) no longer keeps a `workflowName` state: it renders
the Workflows row, and the row reads the address. The V2 branch stands down
for nothing any more.

## 4. The gates

### 4.1 The graph's contract — `src/v2workflowgraph.test.tsx` (17 tests)

The conversion is pinned in both directions (a grid for an unpositioned node,
the edge's port, the `out` handle meaning the kernel's default `""` port, the
configuration and the reliability settings surviving the round trip); the node
card says its type, its name and its gist; the palette offers every type but
the trigger and adds the one it is asked for; the canvas opens the workflow
the address names, saves the graph it shows, and runs what it saved; and — the
three that matter most — **the V2 table opens the canvas the address names**,
**the legacy console opens the SAME canvas**, and **the create flow hands the
canvas an UNSAVED graph**.

### 4.2 The browser — `frontend/e2e/v2-workflow-canvas.spec.ts` (7 tests)

Against a real daemon: the create flow is a real dialog with its refusal
beside the field; the node form is a listbox and a switch; the copilot is a
real dialog; and — for the graph — the canvas really **DRAWS** (React Flow
measures its container, so a node that was never measured is in the DOM but
invisible), the palette adds a node, the **legacy console draws the same
graph**, and the address carries the operator from the table to the canvas and
back.

### 4.3 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | ✅ no errors |
| `npm run deadcode` (knip) | ✅ `{"issues":[]}` |
| `npm run build` | ✅ built |
| the unit suite | ✅ **179 files / 1,686 tests** |
| the e2e suite | ✅ **55/55** (51 before + 4 new) |
| `staticcheck ./...` | ✅ exit 0 |
| `go run ./tools/docsindex` | ✅ OK |
| `go run ./tools/structure-md -check` | ✅ exit 0 |
| the ratchets (`payloadtypes`, `viewrows`, `viewtypes`, `requestrows`, `ds.v2`, `tokens.v2`, `boundaries`) | ✅ all green — the raw-literal ledger stays at zero and the V2 layer still names no legacy flat colour and no legacy primitive |

## 5. The proof

### 5.1 The mutation harness — 20 mutations, all caught, run twice

`.temp_files/v2_3c6b_mutate.ps1` mutates the slice's own code and asks the
gates whether they noticed. The discipline is the repo's: a mutation counts as
**caught** only when the gate failed **with the expected assertion**; a
mutation that did not change the tree is a **BAD-COMMAND**; a runner that
could not start is a **BUILDERR** — never a catch.

| # | The mutation | Caught by |
|---|---|---|
| 1 | the graph forgets the grid | `v2workflowgraph` — *puts an unpositioned node on a grid, so an old graph still renders* |
| 2 | the edge loses its port | `v2workflowgraph` — *names the edge's port, and the default port stays unnamed* |
| 3 | the `out` handle stops meaning the default port | `v2workflowgraph` — *turns the canvas back into the daemon's wire shape* |
| 4 | a connection stops labelling its port | `v2workflowgraph` — *labels a connection with the port it leaves from* |
| 5 | the node id stops being unique | `v2workflowgraph` — *gives a new node an id no node on the canvas is using* |
| 6 | the node card stops saying its type | `v2workflowgraph` — *says what KIND of node it is, what it is called and what it does* |
| 7 | the node card stops saying what the node does | `v2workflowgraph` — *says what KIND of node it is, what it is called and what it does* |
| 8 | the palette stops adding the node | `v2workflowgraph` — *offers every node type but the trigger in the palette* |
| 9 | the ports stop being declared | `v2workflowgraph` — *shows the ports a node declares, so a branch is visible* |
| 10 | the reliability settings are lost | `v2workflowgraph` — *keeps a node's configuration and its reliability settings* |
| 11 | the canvas stops saving the graph | `v2workflowgraph` — *saves the graph the canvas shows* |
| 12 | the canvas stops running what it saved | `v2workflowgraph` — *runs what it saved, and says the run started* |
| 13 | the canvas stops loading the addressed workflow | `v2workflowgraph` — *opens the workflow the address names* |
| 14 | the V2 table stops reading the address | `v2workflowgraph` — *the V2 table opens the canvas the address names* |
| 15 | the legacy console stops rendering the V2 canvas | `v2workflowgraph` — *the legacy console opens the SAME canvas* |
| 16 | the create flow stops handing over the graph | `v2workflowgraph` — *the create flow hands the canvas an UNSAVED graph* |
| 17 | the canvas stops giving the address back | `v2workflowgraph` — *leaving the canvas gives the address back* |
| 18 | a V2 canvas borrows a legacy primitive | `ds.v2` — *borrows no primitive from the legacy layer* |
| 19 | a V2 canvas reaches into a feature | `boundaries` — *keeps a feature out of another feature…* |
| 20 | the graph names a raw colour | `tokens.v2` — *does not add a raw colour literal* |

**Both runs: 20/20 CAUGHT, with the expected assertion in every case, and the
two runs agree line for line** (20 verdict lines each, compared with
`Compare-Object`).

Two mutations **escaped** the first run, and both escapes were holes in a
*test* or in a *harness*, not in the gate:

- *the node id stops being unique* — the first version of the test asked
  "is the second id different from the first?", and the **counter** alone
  guarantees that. The guard the mutation removes is the one that skips an id
  **already on the canvas**, so the test now hands in the exact id the counter
  would produce next and asks whether the canvas skips it.
- *the canvas stops saving the graph* — the mutation was caught, but with a
  `TypeError` (the test read `workflow.nodes.map` off a payload that had no
  nodes), and a `TypeError` is not an **assertion**. The harness classifies
  that as UNKNOWN, not CAUGHT — which is right: a harness that counts a crash
  as a catch is a harness that lies. The assertion now reads the nodes
  optionally, so the failure is the assertion it means to be.

A harness that reports a catch it cannot back with the expected assertion is a
harness that lies, and a mutation that does not touch the contract it names is
not a catch — it is a lucky escape.

### 5.1.1 The residue scan

`.temp_files/v2_3c6b_residue_scan.ps1` is the inverse of the harness: it checks
each mutation's **pair** — the text it adds and the text it removes — in the
tree the harness leaves behind. A plain "the mutated text is present" test is
not enough (the mutated text is often already in the file), and a plain "the
original is gone" test is not enough either (an additive mutation keeps the
original).

The scan is wired into the harness as a **pre-flight** (a dirty tree fails the
run before it starts) and a **post-flight** (the tree the harness leaves
behind is *checked*, not assumed). Both runs of this slice: **pre-flight
clean, post-flight clean, residue 0/20**.

### 5.2 The bundle

The baseline is **the same tree at `792c76cd`** (the merge of V2-3c-6a),
measured with the same script (`.temp_files/measure_bundle_3c5.ps1`: raw bytes
and gzip, over the whole `dist`). The baseline side was built from the commit
in a scratch worktree and measured with the same script; the current side was
built from scratch.

| | baseline (`792c76cd`) | this slice | change |
|---|---|---|---|
| dist total | 2,789,196 B | 2,791,281 B | +2,085 B (+0.07 %) |
| dist files | 136 | 136 | 0 |
| initial chunk (raw) | 206,978 B | 207,486 B | +508 B |
| initial chunk (gzip) | 65,035 B | 65,208 B | +173 B |
| CSS (raw) | 137,269 B | 137,343 B | +74 B |
| CSS (gzip) | 21,339 B | 21,344 B | +5 B |
| the legacy Workflows chunk | 34,183 B | **5,285 B** | **−28,898 B** |
| the V2 Workflows chunk | 5,521 B | 6,078 B | +557 B |
| the shared workflow chunk | — | 31,092 B | new |

The **legacy Workflows chunk lost 28,898 bytes**: the graph, the canvas and
the panels it alone used to carry are now shared with the V2 table, and
Rollup hoisted them into a chunk both consoles reach. That is the
"one implementation, two surfaces" bill coming due in the bundle: the code
stopped being downloaded twice.

### 5.3 The tree

| | before | after |
|---|---|---|
| `features/workflows/components/page.tsx` | 804 nb | **343 nb** |
| `components/v2/automate/workflows.tsx` | 335 nb | 414 nb |
| `lib/workflowcanvas.ts` | 332 nb | 374 nb |
| `App.tsx` | 866 nb | 858 nb |
| `components/v2/automate/workflow-graph.tsx` | — | 319 nb |
| `components/v2/automate/workflow-canvas.tsx` | — | 345 nb |

The legacy page lost **461 nonblank lines** in this slice (and 1,154 since the
Workflows surface started moving). The lines that moved came with their
reasons attached — the repo's style is that a file says *why* it is the way it
is — so the moved code is bigger than the code it replaced.

## 6. What did not change

- the **daemon's contract**: the same endpoints (`/api/workflows/show`,
  `/save`, `/run`, `/test_node`, `/draft`, `/refine`, `/runs`,
  `/templates`), the same wire shape, the same refusals;
- the **copilot's promise**: what it returns is still **unsaved** — the canvas
  shows it for review, Save persists it;
- the **run's contract**: a run is still **asynchronous**, the canvas follows
  it live on the SSE arc, and the node statuses are the same rule (a node that
  failed but was **handled** is done, not failed);
- the **address**: `#workflows/<name>` and `#workflows/_new` still mean what
  they meant;
- the **feature's public surface**: `toFlow`, `fromFlow`, `portsForNode`,
  `summarize`, `runToStatus`, `workflowRunSourceLabel`, `CopilotPanel` and
  `RunsDrawer` are all still exported, under the same names;
- the **list**: the legacy console still lists the workflows as cards — that
  surface is V2-4's business, and this slice did not touch it.

## 7. What comes next

**V2-3d — Govern.** Approvals, Policy and Oversight. With it the Automate
section is complete: Workflows, Triggers and Autonomy are all V2, and the
console's next section is the one about *permission*.
