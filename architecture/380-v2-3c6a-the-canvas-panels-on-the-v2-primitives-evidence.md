# V2-3c-6a — Automate, part six (a): the canvas panels, on the V2 primitives

> The sixth slice of the Automate section — and the first half of the last one.
> The Workflows canvas held a **graph** and a set of **panels** in one file; the
> panels were the debt, and they moved to the V2 layer: a real **listbox** for a
> choice, a real **switch** for a boolean, real **dialogs** for the copilot and
> the create flow, and a `Field` for every input. The node palette moved with
> them and paid the **last twelve raw colour literals** of the feature.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §4.2 (C11)
> and §7 (O9). Siblings: [379-v2-3c5-…](379-v2-3c5-the-workflows-list-a-table-and-an-address-for-the-canvas-evidence.md),
> [378-v2-3c4-…](378-v2-3c4-the-autonomy-row-a-table-and-one-pulse-console-evidence.md),
> [377-v2-3c3-…](377-v2-3c3-the-standing-orders-a-table-and-one-form-evidence.md).

---

## 1. What was there

V2-3c-5 landed the Workflows **list**. What it left standing was the **canvas** —
the most interactive surface in the Automate section, and the reason the section
was cut into six slices in the first place (**O9**): a canvas failure and a list
failure are different failures.

The legacy page was **1,497 nonblank lines**, and it held two different things:

| Piece | What it was |
|---|---|
| the **graph** | the React Flow host, the node view, the palette, `toFlow` / `fromFlow` / `portsForNode` |
| the **panels** | the node configuration form, the per-node test, the copilot, the run history, the create flow |
| the **modal** | `WorkflowModal` — a `fixed inset-0` overlay with its own Escape and focus behaviour |
| the **option row** | `NodeOptionPicker` — a `role="group"` with `aria-pressed` buttons for the fields with a fixed set of choices |
| the **node palette** | `NODE_META` — fourteen node types, each with a raw `#a78bfa`-style hue, written **twice** (a border accent class and an inline colour) |

Three things were true of the panels:

- the **modal announced nothing**. `WorkflowModal` had no `role="dialog"`, no
  `aria-modal`, no focus trap and no focus restore — so a screen reader said
  nothing at all about the panel that had just taken over the screen;
- the **option row was a hand-rolled listbox**: a row of pressed buttons with no
  typeahead, no roving focus and no listbox semantics;
- the **fields were not labelled**. Every `<label>` wrapped its input without an
  `id`/`htmlFor` pair, so clicking the label did not focus the control and the
  control had no accessible name.

And the node palette was the last place in the Automate section that named a
**raw colour**: twelve literals (`#a78bfa`, `#f472b6`, `#60a5fa`, `#34d399`,
`#fbbf24`, `#818cf8` — each written twice) that no theme can change and no
contrast gate can measure.

## 2. The decision this slice carried

### C11 — the panels move to the V2 layer, and the node rainbow becomes four TONES

- the **panels MOVED** to `components/v2/automate/workflow-*.tsx`, written on the
  V2 primitives — a Radix `Dialog` for the copilot and the create flow, a Radix
  `Select` for a field with a fixed set of choices, a Radix `Switch` for a
  boolean, a Radix `Accordion` for the last-run card, and a `Field` for every
  input;
- the **legacy console renders those same panels** — one implementation, two
  surfaces, the C7/C8/C9 discipline;
- the **derivations moved UP** into `lib/workflowcanvas.ts` (R2) — the per-node-type
  field table, the reliability rules, the node summary and the run fold;
- the **node catalogue moved** with them, and gave fourteen node types four
  **tones** instead of fourteen hues.

### Why the graph did not move in this slice

The canvas is the biggest surface left in the section, and it is two surfaces
under one name: the **panels** (forms, dialogs, lists) and the **graph** (a
React Flow host with a node view, handles, ports and a palette). The panels are
where the primitive debt is; the graph is where the interaction risk is.

They are separable — every panel takes its data through props, and the graph
never imports a panel — so the section was cut once more, inside the slice that
was already cut:

| Slice | What it moves |
|---|---|
| **V2-3c-6a** (this one) | the **panels**: the node form, the copilot, the run history, the create flow, the node catalogue |
| **V2-3c-6b** | the **graph**: the React Flow host, the node view, the palette, `toFlow` / `fromFlow` / `portsForNode` |

### Why the rainbow became four tones

The old palette gave fourteen node types fourteen different hues. A hue that
means nothing is decoration: nothing about "the node is `#fbbf24`" told the
operator anything, and a colour no theme can change is a colour no gate can
measure.

The new catalogue gives each node type a **TONE**, and a tone is a meaning the
whole console already shares (`lib/tone.ts`):

| Tone | What it means | Node types |
|---|---|---|
| `good` | the graph starts here, and the graph ends well | trigger |
| `accent` | this node **does** something | tool, llm, transform, map, filter, sub-workflow |
| `info` | this node talks outward or waits | http, code, delay |
| `warn` | this node **branches** or waits for a human | condition, switch, merge, approval |

Four tones carry the information fourteen hues pretended to, and the icon and
the label still tell the types apart. The raw-literal ledger entry for
`features/workflows/components/page.tsx` went from **12 to zero** in this slice.

### What the ledgers say about that

`ds.v2.test.ts` carried **no** entry for the workflows feature: the legacy
`WorkflowModal` had no hand-rolled `role="dialog"`, so there was no dialog debt
to pay. The ledger's *native `<select>`* cap did not move either — the canvas
never had one.

`tokens.v2.test.ts` DID have an entry, and it is the one that went to zero. The
ledger has two teeth, and the second one is the one that bites here: an entry
that no longer happens is a **lie about the code**, so the entry was removed in
the same slice that paid it.

## 3. What this slice built

### 3.1 The shared layer — `lib/workflowcanvas.ts` (332 nb)

The canvas's vocabulary, moved up out of the feature (R2): the per-node-type
field table (`workflowFieldSpecs`), the reliability rules
(`workflowReliabilitySpecs`, `WORKFLOW_FAILABLE`), the one-line node summary
(`workflowNodeSummary`) and the run fold (`workflowRunStatus`,
`workflowRunSourceLabel`).

Every key, every label, every placeholder and every refusal is the one the
legacy canvas had. A node's configuration is a **contract with the daemon**, and
a form that "improved" the wording of a key would silently change what the
daemon stores.

### 3.2 The node catalogue — `components/v2/automate/workflow-nodes.tsx` (109 nb)

Fourteen node types, each with a label, an icon and a **tone**. The legacy
`NODE_META` is gone, and with it the twelve raw colour literals.

### 3.3 The panels

| File | nb | What it is |
|---|---|---|
| `workflow-node-panel.tsx` | 391 | the node configuration form: a `Field` per field, a Radix `Select` for a choice, a Radix `Switch` for a boolean, a Radix `Accordion` for the last-run card |
| `workflow-copilot.tsx` | 186 | the copilot **form** and the copilot **dialog** |
| `workflow-runs.tsx` | 109 | the run history: the daemon's journal fold, and a replay |
| `workflow-create.tsx` | 198 | the create flow: the name field and the template gallery, in a dialog |

### 3.4 The legacy page

`features/workflows/components/page.tsx` now renders the V2 panels. `WorkflowModal`,
`NodeOptionPicker`, the local `FIELD_SPECS`, `reliabilitySpecs` and the local
`NodePanel` / `CopilotPanel` / `TemplatePicker` / `RunsDrawer` bodies are **gone**
from the tree — **619 nonblank lines** of the old page, and the page ends **693
nonblank lines** shorter (the rest is the new import block and the comments that
say why each panel moved).

The **public surface is unchanged**: `CopilotPanel`, `RunsDrawer`, `summarize`,
`runToStatus`, `workflowRunSourceLabel`, `toFlow`, `fromFlow` and
`portsForNode` are still exported from `features/workflows/components/Workflows.tsx`,
under the same names, because the feature re-exports them from their new homes.
**The 44 legacy workflow tests pass without a single edit** — the aria-labels the
operator (and the tests) rely on are the same words.

## 4. The gates

### 4.1 The panels' contract — `src/v2workflowcanvas.test.tsx` (16 tests)

The node form edits real, labelled controls; a choice is a listbox; a boolean is
a switch; a bad number and a bad JSON are **refused**; the copilot posts the
description and refuses an empty one; the run history lists and replays; the
name rule's refusal lands **beside** the field; and — the test that matters most
— **the legacy console's create flow is a real Radix dialog**, not the hand-rolled
overlay it used to be.

### 4.2 The shared rules' contract — `src/lib/workflowcanvas.test.ts` (12 tests)

The field table is walked in full: every node type has fields, the keys are
**unique** per type, a `select` has choices and nothing else does, every label is
a sentence the operator can read. The reliability rules are pinned (the trigger
has none; every other node has a timeout; **retries only where failure is
transient by nature**). The summary and the run fold are pinned, including the
rule that a **handled** failure is done, not failed.

### 4.3 The browser — `frontend/e2e/v2-workflow-canvas.spec.ts` (3 tests)

Against a real daemon: the create flow opens a **real dialog**, its refusal is
**beside the field**, the panel is still reachable (the overlay does not eat the
clicks — the defect this console once had), Escape closes it; the node form's
choice is a **listbox that opens**, its boolean is a **switch**, and every field
is named; the copilot is a real dialog whose textarea takes the text.

### 4.4 The gates that already held

| Gate | Result |
|---|---|
| `npm run typecheck` | ✅ no errors |
| `npm run deadcode` (knip) | ✅ `{"issues":[]}` |
| `npm run build` | ✅ built |
| the unit suite | ✅ **178 files / 1,669 tests** |
| the e2e suite | ✅ **51/51** (48 before + 3 new) |
| `staticcheck ./...` | ✅ exit 0 |
| `go run ./tools/docsindex` | ✅ OK |
| `go run ./tools/structure-md -check` | ✅ exit 0 |
| the ratchets (`payloadtypes`, `viewrows`, `viewtypes`, `requestrows`, `ds.v2`, `tokens.v2`, `boundaries`) | ✅ all green, with the raw-literal ledger entry removed in this slice |

## 5. The proof

### 5.1 The mutation harness — 20 mutations, all caught, run twice

`.temp_files/v2_3c6a_mutate.ps1` mutates the slice's own code and asks the gates
whether they noticed. The discipline is the repo's: a mutation counts as
**caught** only when the gate failed **with the expected assertion**; a mutation
that did not change the tree is a **BAD-COMMAND**; a runner that could not start
is a **BUILDERR** — never a catch.

| # | The mutation | Caught by |
|---|---|---|
| 1 | the choice stops being named | `v2workflowcanvas` — *edits the node's fields with real, labelled controls* |
| 2 | the fields stop carrying their labels | `v2workflowcanvas` — *edits the node's fields with real, labelled controls* |
| 3 | a boolean stops being a switch | `v2workflowcanvas` — *gives a boolean a switch, not a pair of pressed buttons* |
| 4 | the number stops being refused | `v2workflowcanvas` — *refuses a CONFIG value that is not a number* |
| 5 | the JSON stops being parsed | `v2workflowcanvas` — *refuses a JSON field that does not parse* |
| 6 | the copilot stops posting the description | `v2workflowcanvas` — *posts the description and hands the drafted graph back* |
| 7 | the copilot stops refusing an empty description | `v2workflowcanvas` — *refuses an empty description without calling the daemon* |
| 8 | the run history stops listing | `v2workflowcanvas` — *lists the runs the journal folded…* |
| 9 | the run history stops replaying | `v2workflowcanvas` — *lists the runs the journal folded…* |
| 10 | the name refusal leaves the field | `v2workflowcanvas` — *shows the name rule's refusal BESIDE the field* |
| 11 | the create flow accepts an illegal name | `v2workflowcanvas` — *refuses a name the daemon would refuse* |
| 12 | the create flow drops the template | `v2workflowcanvas` — *hands the name and the chosen template to the canvas* |
| 13 | the legacy console stops opening the V2 create dialog | `v2workflowcanvas` — *the legacy console's create flow is a real dialog now* |
| 14 | the node catalogue re-introduces a raw hue | `tokens.v2` — *does not add a raw colour literal* |
| 15 | a V2 panel borrows a legacy primitive | `ds.v2` — *borrows no primitive from the legacy layer* |
| 16 | a V2 panel reaches into a feature | `boundaries` — *keeps a feature out of another feature…* |
| 17 | the reliability rules offer retries to everything | `lib/workflowcanvas` — *offers retries ONLY where failure is transient by nature* |
| 18 | a choice field loses its choices | `lib/workflowcanvas` — *gives every choice field its choices…* |
| 19 | the run fold counts a handled failure as failed | `lib/workflowcanvas` — *counts a HANDLED failure as done* |
| 20 | the node summary loses the cron case | `lib/workflowcanvas` — *says what the node does, in one line* |

**Both runs: 20/20 CAUGHT, with the expected assertion in every case, and the two
runs agree line for line** (20 verdict lines each, compared with `Compare-Object`).

Two mutations **escaped** the first run, and both escapes were holes in a
*mutation*, not in a test:

- *the number stops being parsed* — the first mutation changed the **assignment**
  (`config[f.key] = n` → `config[f.key] = raw`), not the **refusal**. The form
  still said no to a bad number; it merely stored a different thing after saying
  no. The refusal is the `!Number.isFinite` guard, and that is what the mutation
  now removes.
- *a V2 panel reaches into a feature* — the first mutation targeted a file that
  does not import `getJSON`, so it was a **BAD-COMMAND**, not an escape. The
  mutation now targets the file that does.

A harness that reports a catch it cannot back with the expected assertion is a
harness that lies, and a mutation that does not touch the contract it names is
not a catch — it is a lucky escape.

### 5.1.1 The residue scan

`.temp_files/v2_3c6a_residue_scan.ps1` is the inverse of the harness: it checks
each mutation's **pair** — the text it adds and the text it removes — in the tree
the harness leaves behind. A plain "the mutated text is present" test is not
enough (the mutated text is often already in the file), and a plain "the original
is gone" test is not enough either (an additive mutation keeps the original).

The scan is wired into the harness as a **pre-flight** (a dirty tree fails the run
before it starts) and a **post-flight** (the tree the harness leaves behind is
*checked*, not assumed). Both runs of this slice: **pre-flight clean, post-flight
clean, residue 0/20**.

### 5.2 The bundle

The baseline is **the same tree at `91f33346`** (the merge of V2-3c-5), measured
with the same script (`.temp_files/measure_bundle_3c5.ps1`: raw bytes and gzip,
over the whole `dist`). The baseline side was extracted from the commit in a
scratch worktree and measured with the same script; the current side was built
from scratch.

| | baseline (`91f33346`) | this slice | change |
|---|---|---|---|
| dist total | 2,782,969 B | 2,789,196 B | +6,227 B (+0.22 %) |
| dist files | 136 | 136 | 0 |
| initial chunk (raw) | 206,418 B | 206,978 B | +560 B |
| initial chunk (gzip) | 64,841 B | 65,035 B | +194 B |
| CSS (raw) | 137,406 B | 137,269 B | **−137 B** |
| CSS (gzip) | 21,393 B | 21,339 B | **−54 B** |
| the legacy Workflows chunk | 33,087 B | 34,183 B | +1,096 B |

The CSS **shrank**: the fourteen arbitrary hues and their arbitrary Tailwind
classes left the stylesheet with the V2 tones. The legacy Workflows chunk grew
by the panels it now renders — they are still reachable only from the legacy
page, so they land in its chunk; V2-3c-6b moves the graph into the V2 shell and
they split out with it.

### 5.3 The tree

| | before | after |
|---|---|---|
| `features/workflows/components/page.tsx` | 1,497 nb | **804 nb** |
| `lib/workflowcanvas.ts` | — | 332 nb |
| `components/v2/automate/workflow-nodes.tsx` | — | 109 nb |
| `components/v2/automate/workflow-node-panel.tsx` | — | 391 nb |
| `components/v2/automate/workflow-copilot.tsx` | — | 186 nb |
| `components/v2/automate/workflow-runs.tsx` | — | 109 nb |
| `components/v2/automate/workflow-create.tsx` | — | 198 nb |

The legacy page lost **693 nonblank lines**. The lines that moved came with
their reasons attached — the repo's style is that a file says *why* it is the way
it is — so the moved code is bigger than the code it replaced.

## 6. What did not change

- the **daemon's contract**: the same endpoints (`/api/workflows/draft`,
  `/api/workflows/refine`, `/api/workflows/runs`, `/api/workflows/templates`),
  the same field keys, the same labels, the same placeholders, the same refusals
  ("not a number", "invalid JSON", "test data: invalid JSON");
- the **copilot's promise**: what it returns is still **unsaved** — the canvas
  shows it for review, Save persists it;
- the **name rule**: `workflowNameError` is the same function the V2 list and
  the CLI's own check read; the dialog only *shows* its answer;
- the **graph**: the React Flow host, the node view, the palette, `toFlow`,
  `fromFlow` and `portsForNode` are untouched — that is V2-3c-6b;
- the **feature's public surface**: `CopilotPanel`, `RunsDrawer`, `summarize`,
  `runToStatus`, `workflowRunSourceLabel`, `toFlow`, `fromFlow`,
  `portsForNode` are all still exported, under the same names, and the 44 legacy
  workflow tests pass without an edit;
- the **address**: `#workflows/<name>` and `#workflows/_new` still mean what they
  meant.

## 7. What comes next

**V2-3c-6b — the canvas GRAPH.** The React Flow host, the node view and the
palette move to the V2 layer; `toFlow`, `fromFlow`, `portsForNode` and the node
summary move up into `lib/workflowcanvas.ts`; and the V2 shell opens the graph
by the **address** it already reads. After that the Automate section is done,
and V2-3d (**Govern**) opens.
