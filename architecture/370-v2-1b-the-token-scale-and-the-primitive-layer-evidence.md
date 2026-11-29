# V2-1b — the token scale and the primitive layer

> **Status:** shipped. **Date:** 2026-11-29. **Slice:** the second code slice of the
> console redesign planned in [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md).
> **Base:** `main` at `8f9353ee` (PR #1037, the V2-1a contrast slice).
>
> **What this slice is:** the substrate the redesign stands on — a real token scale
> and the first Radix primitives, plus the two gates that keep them from eroding.
> **What it is not:** the redesign. **0 views change, 0 shell changes, 0 IA changes.**
> Every new primitive is added *beside* the old one, because V2 is a strangler and
> the surfaces migrate one at a time (V2-3a..h).

---

## 1. What was there

The console's colour vocabulary was a **flat list**:

```
--background --foreground --card --panel --muted --border --accent --accent-2
--good --warn --bad  +  --elev-1..3  +  a radius scale
```

A flat list cannot say *"the surface this floats on"* or *"the border that carries
meaning"*. So every surface invented its own: `bg-panel` for a toolbar, `bg-card`
for a card, `bg-background` for the page, and the elevation read as noise rather
than as depth.

The primitive substrate was the same story. At the start of this slice:

| Measured | Count | Where |
|---|---|---|
| Radix packages in use | **2** | `react-tabs`, `react-tooltip` |
| hand-written `role="dialog"` | **25** occurrences / 23 files | the whole app |
| hand-positioned dropdown panels | 32 | 22 files |
| native `<select>` | 7 | 6 files |
| hand-written `<input>` / `<label>` | 108 / 85 | the whole app |
| raw colour literals in `.tsx` | 18 `oklch()` + 12 `#hex` | 3 files |
| V2 primitive files | **0** | — |

The plan's slice order ([§6](../docs/CONSOLE-V2-PLAN.md)) puts the token scale and
the primitive layer in **V2-1** precisely so that the surfaces that come later have
something to be built on. This is that layer.

---

## 2. The token scale

### 2.1 What was added

`frontend/src/index.css` gains **27** new tokens, in three tiers, in **both**
themes:

| Tier | Tokens | Count |
|---|---|---|
| **2 — semantic** | `--surface-canvas/raised/overlay/sunken/inset`, `--ink-primary/secondary/muted/inverted`, `--line-subtle/default/control/strong`, `--status-good/warn/bad/info`, `--focus-ring` | 18 |
| **3 — component slots** | `--control-height`, `--control-radius`, `--row-height` | 3 |
| **spacing** | `--space-gutter/section/block/inline/field-gap/row-gap` | 6 |

Every colour token is mapped into `@theme inline`, so it is reachable as a utility:
`bg-surface-overlay`, `text-ink-primary`, `border-line-default`, `text-status-bad`,
`ring-focus-ring`, `h-control`, `rounded-control`, `px-gutter`, `gap-field-gap`.

### 2.2 The namespace decision — and why the names are not the plan's

The plan (§3.1) names the tier-2 tokens `--text-primary` and `--border-subtle`.
Tailwind's colour namespace would render those as `text-text-primary` and
`border-border-subtle` — which read as typos. So the two families that collide with
a utility prefix are exposed as **`ink`** and **`line`**:

| Plan's name | CSS variable | Utility | Why |
|---|---|---|---|
| `--text-primary` | `--ink-primary` | `text-ink-primary` | "ink" is what it is; the utility prefix is a namespace, not a second name for the idea |
| `--border-subtle` | `--line-subtle` | `border-line-subtle` | same |

The CSS variables keep the plan's *semantics* and the plan is updated to match
([§2.4](#24-the-plan-was-updated-not-the-code)).

### 2.3 The border rule has a split — and this is a decision, not an oversight

WCAG 1.4.11 governs borders that carry **meaning**, not separators. The console's
M979 decision is *"borders recede; depth comes from elevation and glass"*. So the
scale answers the question with two families:

| Family | Tokens | Floor | Why |
|---|---|---|---|
| decorative | `--line-subtle`, `--line-default` | none — they must stay **recessive** | a 3:1 hairline would draw a table around every page |
| meaningful | `--line-control`, `--line-strong` | **3:1** (WCAG 1.4.11) | the frame a control draws around itself; an emphasised divider |

Asserting 3:1 on *every* line would have meant rewriting the console's visual
language; asserting *nothing* would have let a control's frame disappear. The gate
holds both halves — including the half that says a decorative hairline must **not**
become loud.

### 2.4 The plan was updated, not the code

`docs/CONSOLE-V2-PLAN.md` §3.1 and §5 now describe the names as shipped and record
that **G3 and G4 ship as one file**: a token's existence and a token's legibility
are one question, and splitting them would have meant two parsers of the same CSS.

---

## 3. The measurement

### 3.1 How the colours were measured

The audit reads the **real** values out of `frontend/src/index.css` — not a copy —
and converts OKLCH to sRGB the way a browser does: **reducing chroma** until the
colour is in gamut, keeping lightness and hue (CSS Color 4 §13). Clipping the
channels instead produces a *different colour*, and therefore a different ratio.

The measurement tool is `.temp_files/console_v2_tokens.py`; the gate that holds it
is `frontend/src/tokens.v2.test.ts`.

### 3.2 The numbers — 86 measured pairs

Every ink and status colour against every surface, in both themes:

| | worst pair | ratio | floor |
|---|---|---|---|
| light | `status-warn` on `surface-sunken` | **4.74:1** | 4.5 |
| light | `ink-muted` on `surface-inset` | **4.88:1** | 4.5 |
| dark | `status-warn` on `surface-sunken` | **9.00:1** | 4.5 |
| dark | `ink-muted` on `surface-overlay` | **4.83:1** | 4.5 |

The meaningful borders:

| | worst pair | ratio | floor |
|---|---|---|---|
| light | `line-control` on `surface-raised` | **3.16:1** | 3.0 |
| dark | `line-control` on `surface-raised` | **3.18:1** | 3.0 |

The decorative borders, measured to confirm they stay recessive:

| | pair | ratio |
|---|---|---|
| light | `line-subtle` on `surface-canvas` | 1.10:1 |
| dark | `line-subtle` on `surface-raised` | 1.02:1 |

**86 pairs measured, 86 pass.**

### 3.3 The first pass found 13 real failures

The values were not guessed. The first measurement of the first candidate palette
failed **13** pairs, and two of them were design errors worth recording:

- **`status-info` on `surface-inset`** — 4.38:1 in the light theme. Fixed by
  darkening the token (L 0.52 → 0.505), not by lowering the floor.
- **every `line-*` token** — the first candidate held all three lines to 3:1 and
  failed all of them. That was the *rule* being wrong, not the values: the split
  in §2.3 is what the measurement produced.

### 3.4 The migration — measured before and after

The V2 primitive layer named the legacy flat colours **53** times. After the
migration it names them **0** times:

| Legacy utility | V2 layer, before | V2 layer, after | Replaced by |
|---|---|---|---|
| `text-foreground` | 12 | 0 | `text-ink-primary` |
| `text-muted` | 13 | 0 | `text-ink-muted` |
| `border-border` | 8 | 0 | `border-line-default` |
| `bg-panel` | 7 | 0 | `bg-surface-sunken` |
| `bg-border` | 3 | 0 | `bg-line-subtle` |
| `bg-card` | 1 | 0 | `bg-surface-raised` |
| `text-bad` / `bg-bad` | 5 | 0 | `text-status-bad` / `bg-status-bad` |
| `bg-accent` / `text-accent` / `border-accent` | 10 | 10 | *kept* — the accent is already a semantic name |

The rest of the application still uses the flat vocabulary: **3,725** legacy colour
utilities outside the V2 layer, unchanged by this slice. That number is the debt
the strangler pays down, surface by surface, from V2-3a onward.

The spacing migration is the same size by another unit: **27** numeric spacing
utilities in the V2 layer became semantic ones (`px-gutter`, `gap-field-gap`, …),
each paired with the numeric value it replaced, so **no pixel moved**.

### 3.5 The radius scale is untouched

M984 — near-square corners, max 4px — is an owner decision and this slice does not
reopen it. The V2 layer's four corner radii (`rounded-xl/lg/md/sm`) collapse onto
**one** radius, `--control-radius` (3px), which is inside M984's bound.
`rounded-full` — avatars, dots, pills — is not a corner radius and is left alone.

---

## 4. The primitive layer

Five files, **858** lines, in `frontend/src/components/ui/v2/`:

| File | Lines | Radix package | What it replaces |
|---|---|---|---|
| `dialog.tsx` | 162 | `react-dialog` | the hand-rolled `Modal.tsx` (203 L) and the 25 `role="dialog"` sites |
| `dropdown-menu.tsx` | 161 | `react-dropdown-menu` | 32 hand-positioned dropdown panels |
| `select.tsx` | 127 | `react-select` | 7 native `<select>`s |
| `controls.tsx` | 280 | `react-popover`, `react-switch`, `react-checkbox`, `react-radio-group`, `react-toggle-group`, `react-accordion`, `react-label`, `react-separator`, `react-visually-hidden` | the ad-hoc switches, checkboxes, segmented controls and disclosures |
| `field.tsx` | 128 | (uses `react-label`) | 108 hand-built fields with 85 hand-written labels |

**Radix packages: 2 → 14.** Twelve were added; six of the eighteen candidates were
**not** added and are not installed, because nothing in this slice uses them
(`avatar`, `progress`, `scroll-area`, `slot`, `slider`, `toast`). A dependency that
no file imports is not inventory, it is weight.

### 4.1 The old primitives stay

`components/ui/Modal.tsx`, `Segmented.tsx`, `disclosure.tsx` and the rest are
**untouched**. The strangler moves surfaces one at a time; until a surface
migrates, its old primitive must still work. The old `Modal.tsx` is also *not*
cloned by the new `dialog.tsx` — a drop-in clone would let the hand-rolled call
sites keep their old shape forever.

### 4.2 `field.tsx` is the field contract

The one thing the console had no contract for: a field's label, description,
error, required marker and `aria-invalid` were assembled differently by every
form. `field.tsx` makes the label the Radix `Label` (so clicking it focuses the
control), wires the description and the error with `aria-describedby`, and marks
the invalid state with `aria-invalid`.

---

## 5. The gates

Two new gates, **645** lines, both with the two teeth this repo requires.

### 5.1 `src/ds.v2.test.ts` (194 lines) — primitive discipline

A component may not hand-roll a dialog. The gate carries a **ledger** of the
measured debt:

- **25 `role="dialog"` occurrences across 21 files** outside the shared
  primitives, listed with their counts;
- **7 native `<select>`s**, the measured ceiling.

Two teeth: a hand-rolled dialog that is **not** on the ledger fails, and a ledger
entry that no longer happens fails too — so the ledger cannot rot.

The counts are counted in **code**, not in prose: comments are stripped first, so a
file that merely *mentions* `role="dialog"` in a sentence is not a debt. (It was
exactly that: `components/ui/v2/dialog.tsx` names the attribute in its own header
comment.)

### 5.2 `src/tokens.v2.test.ts` (451 lines) — token discipline and legibility

Six rules:

1. every semantic token exists in the **light** theme **and** the **dark** theme,
   under the same name;
2. every colour token is mapped into `@theme inline`, so it is reachable as a
   utility;
3. the V2 primitive layer names **no** legacy flat colour;
4. every ink and status colour clears **AA 4.5:1** on every surface, in both
   themes;
5. every meaningful border clears **3:1**, and every decorative border stays
   **recessive**;
6. no raw `oklch()`/`#hex` outside the token file — a **ledger** of the measured
   **18 + 12** literals in 3 files, with the same two teeth.

---

## 6. The proof

### 6.1 The mutation harness

A gate that cannot fire is a gate that lies. Each new gate was proven against
mutations, and the harness separates the outcomes that all end in a non-zero exit
code — `CAUGHT` / `BUILDERR` / `NO-TESTS` / `PASSED` — because a harness that
fails for the wrong reason is worse than no harness.

**`.temp_files/v2_ds_mutate.ps1` — 4/4 caught:**

| Mutation | Expected | Got |
|---|---|---|
| a hand-rolled dialog in a file not on the ledger | CAUGHT | CAUGHT |
| the listed debt disappears (stale ledger) | CAUGHT | CAUGHT |
| one native `<select>` above the ceiling | CAUGHT | CAUGHT |
| the same attribute inside a comment (negative control) | PASSED | PASSED |

**`.temp_files/v2_tokens_mutate.ps1` — 8/8 caught:**

| Mutation | Expected | Got |
|---|---|---|
| a token missing from the light theme | CAUGHT | CAUGHT |
| a colour token with no `@theme` mapping | CAUGHT | CAUGHT |
| a decorative separator stops being recessive | CAUGHT | CAUGHT |
| a meaningful border drops below 3:1 | CAUGHT | CAUGHT |
| an ink drops below AA | CAUGHT | CAUGHT |
| a legacy flat colour back in the V2 layer | CAUGHT | CAUGHT |
| a raw colour literal not on the ledger | CAUGHT | CAUGHT |
| a listed raw literal disappears (ledger goes stale) | CAUGHT | CAUGHT |

**Both harnesses were run twice and agreed on every mutation.** (The rule in this
repo is that the first report of a mutation run is comparatively void and must be
repeated.)

Two harness defects were found and fixed by the harness's own checks, and they are
recorded here because they are the kind of thing that silently produces a green
build:

- the first token harness used `--reporter=basic`, which vitest 4 does not have —
  so **all four** mutations "failed" with a startup error, and three of them were
  being counted as caught for the wrong reason;
- the first primitive harness matched anchors that did not exist in the files
  (indentation and line endings), so two mutations **never applied** and the gate
  passed vacuously.

Both are now impossible: a mutation that does not change the tree is a
`BAD-COMMAND` that fails the run, and a `CAUGHT` must carry the expected assertion
text, not merely a non-zero exit.

### 6.2 The tree

| Check | Command | Result |
|---|---|---|
| frontend suite | `npm test` | **1,475 passed / 1,475** (165 files) |
| build + typecheck | `npm run build` | ✅ |
| dead code | `npm run deadcode` | `{"issues":[]}` |
| dependency audit | `npm audit` | **10** (2 low, 4 moderate, 4 high) — the pre-slice baseline; **0** Radix-specific |
| committed bundle | `npm run build` → `kernel/webui/dist` | regenerated and committed (CI's `frontend-dist-in-sync` proves it) |

The dependency audit is worth a note: the slice **added twelve packages and ended
at the baseline it started from** — the six unused Radix packages were removed
rather than left in place, so the added surface costs zero audit findings.

**One honest note about the test run.** The suite was first run in the background
while the machine was under load, and it reported **13 failures across 11 files**
in 117 seconds against 16 seconds for the same tree run alone. Those failures are
timeouts from the loaded machine, not defects: the same 11 files pass unchanged in
the single run above, and CI runs the suite on its own runner. This is the same
pattern this repo has seen before, and it is recorded here rather than quietly
dropped.

---

## 7. What did not change

- **0 views.** No view id, no route, no nav entry moved.
- **0 shell changes.** The rail, the command palette and the layout are untouched.
- **The flat token list stays.** The old components still use it; it is deleted in
  V2-4, with the old `components/ui/`.
- **The dark theme's existing tokens are untouched.** `--background`, `--card`,
  `--panel`, `--muted`, `--border`, `--accent`, `--good`, `--warn`, `--bad` keep
  their values in both themes.
- **The radius scale is untouched** (M984).
- **The data layer, the hash router, the IA law, the boundary ratchet and the e2e
  nav audit are untouched.** The 36 view ids all still resolve.

---

## 8. How to re-measure

```
cd frontend
npx vitest run src/tokens.v2.test.ts src/ds.v2.test.ts src/contrast.test.ts
npm test
npm run build
npm run deadcode

cd ../..
python .temp_files/console_v2_tokens.py     # the 86 contrast pairs
pwsh -File .temp_files/v2_ds_mutate.ps1     # the primitive gate, 4 mutations
pwsh -File .temp_files/v2_tokens_mutate.ps1 # the token gate, 8 mutations
```

---

## 9. What the next slice does

**V2-1 is complete: the substrate exists and both gates hold it.** The next slice
is **V2-2 — the shell**, behind a flag (`?v2=1`), with the old shell still serving
by default:

- the nav rail on the new surface tokens;
- the command palette, rebuilt on Radix Dialog, with the **entity search** the plan
  calls the single biggest usability win (open decision **O2**);
- the layout, and the uniform empty / loading / error states.

The two gates this slice installed become the thing that keeps the shell honest:
the shell is the first surface to speak the new vocabulary, and the first to be
able to grow a raw colour literal by accident.
