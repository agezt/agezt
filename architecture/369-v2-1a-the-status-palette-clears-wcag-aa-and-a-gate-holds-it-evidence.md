# V2-1a — the status palette clears WCAG AA, and a gate holds it

> **Status:** shipped. **Date:** 2026-11-29. **Slice:** the first code slice of the
> console redesign planned in [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md)
> (D9). **Base:** `main` at `3131e36e`.
>
> **What this slice is:** a colour correction, and the gate that keeps it corrected.
> **What it is not:** the redesign. No primitive, no layout, no view, and no IA change
> ships here. The four colours that carry the console's *meaning* were illegible in the
> light theme, and this slice fixes them and proves the fix with a test that measures
> the real token file.

---

## 1. The defect

`lib/tone.ts` gives five meanings a colour — `good`, `warn`, `bad`, `accent`, `muted` —
and those colours are the console's status language. They are not decoration:

| Class | Uses | What it says |
|---|---|---|
| `text-good` | **103** | "this is working" |
| `text-warn` | **91** | "look at this" |
| `text-bad` | **148** | "this is broken" |
| `text-accent` | **380** | "this is live / the primary thing" |
| `text-muted` | **1,255** | "context" |

Against the **light** theme, the first four failed WCAG AA (4.5:1 for body text) — and
`warn`, the colour that exists to say *look at this*, was the **least legible colour in
the product** at **2.55:1**.

The measurement is in [§2](#2-the-measurement). The fix is in [§3](#3-the-fix). The
proof is in [§4](#4-the-proof).

---

## 2. The measurement

### 2.1 How it was measured

The audit reads the **real** token values out of `frontend/src/index.css` — not a copy —
and converts them the way a browser does.

Two details decide whether the number is right, and both were wrong in the first pass:

**1. Gamut mapping, not clipping.** `oklch(0.62 0.15 150)` (the light theme's `good`) is
**outside sRGB** — its green channel computes to −0.081. A browser maps it by reducing
**chroma** until the colour fits, keeping lightness and hue (CSS Color 4 §13). Clipping
the channels instead produces a *different colour* and therefore a different ratio. The
first pass clipped, and its numbers for `good` and `warn` were wrong.

**2. The chip case is the binding one.** `lib/tone.ts` paints a chip as
`bg-good/10 text-good` — the foreground sits on a 10% tint of its own hue, not on the
plain surface. That tint moves the background **toward** the text colour, so the chip
contrast is **lower** than the flat contrast at the same lightness. A check that only
measures flat text passes a palette that fails in its most common form.

Both are implemented in `frontend/src/contrast.test.ts`, which is now a permanent gate.

### 2.2 The numbers, before the fix

Light theme, measured with CSS Color 4 gamut mapping:

| Tone | Surface | Flat text | Chip text | Verdict |
|---|---|---|---|---|
| accent | background | 4.07:1 | 3.60:1 | ❌ |
| accent | card | 4.33:1 | 3.82:1 | ❌ |
| accent | panel | 3.88:1 | 3.44:1 | ❌ |
| good | background | 3.20:1 | 2.88:1 | ❌ |
| good | card | 3.41:1 | 3.06:1 | ❌ |
| good | panel | 3.06:1 | 2.76:1 | ❌ |
| warn | background | **2.55:1** | **2.34:1** | ❌ |
| warn | card | 2.72:1 | 2.48:1 | ❌ |
| warn | panel | 2.43:1 | **2.24:1** | ❌ |
| bad | background | 4.11:1 | 3.57:1 | ❌ |
| bad | card | 4.38:1 | 3.80:1 | ❌ |
| bad | panel | 3.92:1 | 3.42:1 | ❌ |
| muted | background | 5.63:1 | 4.93:1 | ✅ |
| muted | card | 6.00:1 | 5.24:1 | ✅ |
| muted | panel | 5.37:1 | 4.72:1 | ✅ |

**24 failures of 30 pairs.** The **dark** theme passed every text pair (`accent` 7.25:1,
`good` 8.35:1, `warn` 9.56:1, `bad` 6.15:1) and every chip pair — so this was a
**light-theme** defect, and the fix touches only the light theme.

### 2.3 The accent is worse than one number

The accent's **hue is user-tunable** (M716) and `lib/accent.ts` offers ten presets: Blue
255, Indigo 280, Violet 300, Magenta 330, Rose 10, Orange 45, Amber 75, Green 150, Teal
185, Cyan 220. So the accent has to clear AA at **every** one of them — otherwise the
console is legible in the theme of the operator's choosing and unreadable in nine
others.

Measured across all ten hues, the **before** state's worst pair was **3.17:1** (hue 150,
chip on panel). That is the number the fix is judged against.

### 2.4 What is deliberately NOT counted as a failure

The **border** token measures 1.17:1 against the light background and 1.25:1 against the
dark one. That is **not** a defect and this slice does not change it: a recessive border
is the design (M979 — *"borders recede; depth comes from elevation + glass"*), and WCAG
1.4.11 governs borders that carry **meaning**, not separators. A control's own boundary
is a meaningful border and is a different token — `--border-default` in the V2 scale —
which the V2 token layer introduces and the contrast gate then measures at 3:1.

---

## 3. The fix

Only the **lightness** moved; every hue and every chroma stayed. The values were found by
searching lightness downward until both the flat and the chip case cleared 4.5:1 against
all three surfaces — the **lightest** value that works, so the palette darkens as little
as possible.

| Token | Before | After | ΔL | Worst flat | Worst chip |
|---|---|---|---|---|---|
| `--accent` | `oklch(0.58 0.17 255)` | `oklch(0.48 0.15 255)` | −0.10 | 6.21:1 | 5.12:1 |
| `--good` | `oklch(0.62 0.15 150)` | `oklch(0.49 0.15 150)` | −0.13 | 5.27:1 | 4.58:1 |
| `--warn` | `oklch(0.70 0.14 80)` | `oklch(0.51 0.14 80)` | −0.19 | 5.22:1 | 4.57:1 |
| `--bad` | `oklch(0.60 0.21 25)` | `oklch(0.525 0.21 25)` | −0.075 | 5.39:1 | 4.53:1 |
| `--muted` | `oklch(0.5 0.012 260)` | **unchanged** | — | 5.63:1 | 4.72:1 |

**The accent's chroma moved too** (0.17 → 0.15). That was not a free choice: at
`L 0.48 / C 0.17` the teal and green presets still failed the chip case (4.21:1 and
4.40:1). Dropping the chroma to 0.15 is what makes **all ten** presets clear — the
worst hue now measures **4.77:1** (was 3.17:1).

**After: 24 failures → 0.**

The dark theme is **untouched**. Its text pairs already cleared AA, and changing a palette
that is correct would be a redesign, not a fix.

---

## 4. The proof

### 4.1 The gate

**`frontend/src/contrast.test.ts`** — four tests that read the token file, map the
colours the way a browser does, and assert:

1. both themes were actually parsed (so the audit cannot pass vacuously);
2. every tone clears **4.5:1** as flat text on every surface, in the **light** theme;
3. every tone clears **4.5:1** as flat text on every surface, in the **dark** theme;
4. the accent clears **4.5:1** at **every one of the ten selectable hues**, in both
   themes, in both the flat and the chip case.

### 4.2 It was red before it was green

The gate was written against the **unfixed** tree and failed with the measured numbers —
not with a guessed message:

```
FAIL  src/contrast.test.ts > clears WCAG AA for every status colour in the LIGHT theme
  light: accent on background — flat text 4.07:1 (need 4.5)
  light: good on background — flat text 3.20:1 (need 4.5)
  light: warn on background — flat text 2.55:1 (need 4.5)
  light: bad on background — flat text 4.11:1 (need 4.5)
  …
  light: warn on panel — chip text 2.24:1 (need 4.5)
```

### 4.3 Five mutations, five catches

A gate that cannot fire is a gate that lies. Five mutations were applied to the token
file — each putting a colour back to its broken value — and each was caught, with the
error text captured verbatim:

| Mutation | Outcome | First failure line |
|---|---|---|
| `accent` back to `0.58 / 0.17` | **CAUGHT** | `light: accent on background — flat text 4.37:1 (need 4.5)` |
| `good` back to `0.62 / 0.15` | **CAUGHT** | `light: good on background — flat text 3.20:1 (need 4.5)` |
| `warn` back to `0.7 / 0.14` | **CAUGHT** | `light: warn on background — flat text 2.55:1 (need 4.5)` |
| `bad` back to `0.6 / 0.21` | **CAUGHT** | `light: bad on background — flat text 4.11:1 (need 4.5)` |
| `muted` lightened to `0.65` | **CAUGHT** | `light: muted on background — flat text 3.03:1 (need 4.5)` |

**5 / 5 caught.**

**The first run reported 4 / 5, and that report was wrong.** The fifth mutation
*darkened* `muted` to `0.4`, and darkening a text colour **raises** its contrast — so the
gate correctly stayed green, and the mutation was not a mutation at all. It was a badly
chosen probe. The replacement *lightened* `muted` to `0.65`, which genuinely breaks the
palette, and the gate caught it. **A mutation that escapes because it did not break
anything is not an escaped mutation — it is a bad probe**, and the fix is to write a
probe that breaks the thing.

The harness is `.temp_files/v2_contrast_mutate.ps1`. It restores the token file from a
**copy**, never `git checkout --` — which would wipe the fix along with the mutation.

### 4.4 The tree, not the file

After the mutation run the **tree** was verified, not just the mutated file:

| Gate | Result |
|---|---|
| `npm test` (full suite) | **1460 / 1460 passed** — 163 files, 0 failed |
| `npm run build` | ✅ built — the committed bundle rebuilt |
| `src/contrast.test.ts` | 4 / 4 passed |
| `src/designsystem.test.ts`, `src/nav.test.ts`, `src/boundaries.test.ts` | 32 / 32 passed |

**A note on the 14 failures.** The first full-suite run reported **14 failures**. They
were **not** caused by this change: the same nine test files pass on the **unmodified**
tree, and the failures were `Test timed out in 5000ms` from running the suite
concurrently with other heavy work on this machine. Re-running the suite **alone**
gave **1460 / 1460**. The lesson is the repo's own: heavy jobs run one at a time, or the
machine answers with timeouts that look like defects.

---

## 5. What this slice did not do

- **No primitive.** The Radix layer, the `DataTable`, the `Field` — all of that is V2-1b
  and later, per the plan's slice order.
- **No layout, no view, no IA change.** The 36 view ids, the 8 sections and the 27 rows
  are untouched.
- **No border change.** A recessive border is the design; the meaningful border is a
  different token that the V2 scale introduces.
- **No dark-theme change.** It already cleared AA.
- **The accent's chroma dropped** (0.17 → 0.15) so that all ten selectable hues clear the
  chip case. This is the one change that is a *trade* rather than a pure correction:
  the light theme's accent is slightly less vivid. The alternative — keeping the chroma
  and letting three presets fail — is worse.

---

## 6. How to reproduce

```bash
cd frontend
npm test -- src/contrast.test.ts        # the gate
npm run build                           # rebuild the committed bundle
```

The measurement scripts (throwaway instruments, gitignored) are in `.temp_files/`:
`console_contrast.py` (the audit), `console_contrast_beforeafter.py` (the before/after
table) and `v2_contrast_mutate.ps1` (the mutation harness). The gate itself —
`frontend/src/contrast.test.ts` — is the permanent artefact and needs none of them.
