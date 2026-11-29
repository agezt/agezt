# V2-2 — the V2 shell: AppShell, the navigation and the command palette

> **Status:** shipped. **Date:** 2026-11-29. **Slice:** the shell of the console
> redesign planned in [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md).
> **Base:** `main` at `bf2bd425` (PR #1038, the V2-1b token scale and primitive
> layer).
>
> **What this slice is:** a second shell, behind a flag, that replaces the
> frame around every view — the header, the navigation, the tab strip and the
> command palette — with Radix and the V2 token scale.
> **What it is not:** the redesign of the views. **0 views changed, 0 view ids
> changed, 36 view ids intact.** The old shell keeps serving by default.

---

## 1. What was there

The shell was **617 lines inside `App.tsx`**, and it carried four things a
shell should never carry.

| Measured | Where | What it was |
|---|---|---|
| **617** lines | `src/App.tsx` | the frame, the app state and the view body in one component |
| **1** hand-rolled modal | `App.tsx` | the mobile nav drawer: `role="dialog"`, `aria-modal="true"`, and then **40 lines** of hand-written focus trap, Escape, scroll lock and focus restore |
| **1** hand-rolled typeahead | `components/CommandPalette.tsx` (128 L) | a fixed overlay with its own focus timing, its own selected index, its own ArrowUp/ArrowDown/Enter/Escape handler — and **no dialog semantics at all**: no `role="dialog"`, no `aria-modal`, no focus trap |
| **1** hand-painted tab strip | `components/AppNav.tsx` (397 L) | `role="tablist"` with the ARIA right and the keyboard wrong: no arrow keys, no roving focus, no Home/End |
| **14** raw `oklch()` colours | `components/AppNav.tsx` | the section hues, computed in JavaScript — colours no theme can change and no gate can check |
| **0** `aria-current` | the nav | the active row was told to the operator by its **tint alone** |

The last one is the sharpest: the navigation told a screen reader which row was
on screen by its colour. A screen reader does not read colour.

---

## 2. What this slice built

### 2.1 The flag

`src/lib/v2flag.ts` — 37 lines, one pure function:

```ts
v2Enabled("?v2=1")   // true
v2Enabled("?v2=0")   // false
v2Enabled("?v2")     // false
```

Only the exact value `"1"` turns it on, because a flag that half-works is a
flag whose state nobody can reason about from the URL.

**The flag is a query parameter, not a hash.** The hash is the address of a
view: `#/runs` must keep meaning "the runs view" in both shells, and a shell
flag must not compete with it for the same slot.

### 2.2 The shell

`src/components/v2/shell.tsx` — **371** lines. The frame is now a component of
its own, and the app state stays in the app.

The parts that changed, and why:

| Was | Now | Why |
|---|---|---|
| a `div` that claimed `role="dialog"`, with 40 lines of focus trap | **Radix `Dialog`** | the trap, the Escape, the scroll lock and the focus restore are behaviour, and Radix ships them once |
| the active row told by its tint | **`aria-current="page"`** on both the section and the row | a screen reader reads `aria-current`; it does not read colour |
| the section hues computed in JavaScript | **`--section-talk-hue` … `--section-admin-hue`** in `index.css` | a hue in a token can be themed and can be checked; a hue in a string cannot |
| the active state in the section's hue | **the active state in the accent** | the accent is the operator's own colour and the product's "you are here"; the section hues stay as the rail's tint, so the rail still reads as a map |

### 2.3 The navigation

`src/components/v2/nav.tsx` — **229** lines. The structure is unchanged (a
section is a job, a row is a noun), because the structure was right. What
changed is that the state is announced, the colours are tokens, and the whole
file speaks the V2 vocabulary.

### 2.4 The command palette

`src/components/v2/command-palette.tsx` — **184** lines. Radix Dialog over the
console's own `filterCommands` ranking.

The palette keeps exactly one thing of the old one — the fuzzy ranking, which
is pure and unit-tested — and takes everything else from Radix: the dialog
semantics, the focus trap, the scroll lock, the Escape handling and the focus
restore.

It also gains the semantics it never had:

```
input   role="combobox"  aria-expanded  aria-controls  aria-activedescendant
list    role="listbox"    aria-label="Results"
group   role="group"      aria-label="Go to" | "Action" | "Open agent" | "Open run"
item    role="option"     aria-selected
```

The input keeps the focus and the selection moves — the typeahead pattern a
screen reader expects, and the one the old palette could not express.

### 2.5 The tab strip

`src/components/ui/v2/tabs.tsx` — **82** lines, on Radix Tabs. The strip still
**navigates** (each tab sets its own view's hash), so a bookmark, a deep link,
a help topic and a ⌘K entry keep working. What it gains is the keyboard: arrow
keys, Home/End and a roving focus.

### 2.6 The page scaffold and the three states

`src/components/ui/v2/page.tsx` — **229** lines: `Page` (the scroll-safe
scaffold, with the **same** `mode` and `width` contract as the old
`components/ui/page.tsx`), plus `EmptyState`, `LoadingState` and `ErrorState`.

The plan calls these "one empty, one error, one loading — the same in all 36
views". They are defined here so that the views that migrate in V2-3 have
them to migrate TO, rather than each one inventing its fourth spinner.

### 2.7 The grafted-in widgets

The header's existing widgets — the connection chip, the activity chip, the
notification and approval bells, the accent picker, the advanced toggle, the
theme toggle, the console name and the inspector — are **grafted in
unchanged**. They are the console's existing components and they keep their
own tokens until their own surface migrates.

The V2 shell's own chrome is written on the V2 tokens, and the gate says so:
**0** legacy flat colour utilities in the new layers.

---

## 3. The contract the e2e suite holds

A second shell is only safe if it is navigable the way the first one was. The
e2e specs drive the console through `getByRole("navigation")` and read the
section and row buttons out of it, so the V2 shell keeps **exactly** that:

| The spec does | The V2 shell must | |
|---|---|---|
| `page.getByRole("navigation")` | **exactly one** navigation landmark | the drawer adds a second one only while it is open |
| `nav.getByRole("button", {name: section, exact: true}).first()` | the section buttons **first**, each named by its section | |
| `nav.getByRole("button", {name: row, exact: true}).last()` | the row buttons **after** them, each named by its row | |
| `page.getByRole("tab", {name: item, exact: true})` | the strip is a real tablist with `aria-selected` | |
| `page.locator("[data-view-root]")`, `data-view` | the view body is marked the same way | |
| `page.locator("main")` | the view body is inside `<main>` | |

The order matters and is load-bearing: the specs pick the **first** match for a
section and the **last** for a row, so a row that shares a section's name must
come after the section button. `src/v2shell.test.tsx` asserts that order, and
`frontend/e2e/v2-shell.spec.ts` drives the flagged shell through the same
selectors against a live daemon.

---

## 4. The gates

### 4.1 The shell's own contract — `src/v2shell.test.tsx` (329 L, 17 tests)

The flag, the navigation contract, the tab strip, the palette's semantics, and
the shell's landmarks.

### 4.2 The two gates from V2-1b, widened

`src/tokens.v2.test.ts` now walks **both** V2 layers — `components/ui/v2/` and
`components/v2/` — so "the V2 layers name no legacy flat colour" covers the
shell as well as the primitives.

It also learned something: the raw-literal rule now counts **code**, not prose.
The shell's own comment says `oklch()` in order to explain what was replaced,
and the gate was counting that sentence as a colour. A gate that counts
prose is a gate that rots the first time someone writes a comment.

`src/ds.v2.test.ts` needed no change: `components/v2/` is not exempt, so a
hand-rolled `role="dialog"` in the new shell fails — the old shell's drawer
stays on the ledger, the new one must not join it.

### 4.3 The data-contract ratchets

Two ratchets — `payloadtypes.ratchet.test.ts` and `viewrows.ratchet.test.ts` —
flagged the new shell's `TabItem` type: it has three members (`id`, `label`,
`icon`) and the daemon's chat-suggestion row has the same three names.

It is **not** a copy of that row — a tab is a tab, and a suggestion is a
suggestion. But the ratchets cannot know that, so the browser's own vocabulary
is declared, which is the mechanism both ratchets already provide:

```
// @pin components/ui/v2/tabs.tsx:TabItem | ChatSuggestionsResponseSuggestionsItem | pinned= | own=id,label,icon
```
```
"components/ui/v2/tabs.tsx": "TabItem",
```

The data layer itself is untouched: no endpoint, no type, no client change.

---

## 5. The proof

### 5.1 The mutation harness

**19 mutations, all caught, each harness run twice and agreeing.**

`.temp_files/v2_shell_mutate.ps1` — **7/7**:

| Mutation | Gate | Expected | Got |
|---|---|---|---|
| the flag accepts any value | `v2shell.test.tsx` | CAUGHT | CAUGHT |
| the shell loses its navigation landmark | `v2shell.test.tsx` | CAUGHT | CAUGHT |
| the nav drops `aria-current` | `v2shell.test.tsx` | CAUGHT | CAUGHT |
| the tab strip stops rendering | `v2shell.test.tsx` | CAUGHT | CAUGHT |
| the palette stops being a combobox | `v2shell.test.tsx` | CAUGHT | CAUGHT |
| the shell reaches for a legacy flat colour | `tokens.v2.test.ts` | CAUGHT | CAUGHT |
| the shell hand-rolls a dialog again | `ds.v2.test.ts` | CAUGHT | CAUGHT |

`.temp_files/v2_ds_mutate.ps1` — **4/4** (unchanged from V2-1b).
`.temp_files/v2_tokens_mutate.ps1` — **8/8** (unchanged from V2-1b).

### 5.2 Two things the harness found — and one it could not

**The `aria-current` mutation escaped.** The first version of the nav test
asserted "at least one element is current"; the mutation removed the
*section's* `aria-current` and the *row's* survived, so the test still passed.
The test now asserts **exactly two** current markers — the section and the row
— and the mutation is caught. A gate that can be weakened by a mutation is a
gate that was never a gate.

**A mutation went stale when the gate improved.** The raw-literal mutation
added an `oklch()` in a **comment**; when the gate learned to count code rather
than prose, that mutation became a no-op — correctly ignored. A probe that
cannot fail proves nothing, so the mutation was rewritten to put the literal in
**code**, and it is caught again.

**One mutation could not be written the obvious way.** The shell holds two
`<nav>` elements, so replacing the desktop one with a `div` has to replace the
whole block — a naive first-match replacement pairs the desktop opening tag with
the drawer's closing tag and produces a parse error, not a mutation. The
harness now classifies a parse error as a **BUILDERR** (the runner could not
run the gate) rather than as a catch.

### 5.3 The tree

| Check | Command | Result |
|---|---|---|
| frontend suite | `npm test` | **1,492 passed / 1,492** (166 files) |
| build + typecheck | `npm run build` | ✅ |
| dead code | `npm run deadcode` | `{"issues":[]}` |
| docs index | `go run ./tools/docsindex` | OK |
| structure | `go run ./tools/structure-md -check` | OK |
| bundle | `npm run build` → `kernel/webui/dist` | regenerated and committed |

**One honest note about the test run.** On a loaded machine the suite reported
**12–16 timeouts** across the feature tests — the same files, in 12–28 seconds
each, against 2.65 s for the same files run alone. That is the runner, not the
code: with the worker count pinned to 4, the whole suite is green in 102 s, and
CI runs it on its own runner. The earlier slices saw the same pattern and
recorded it the same way.

---

## 6. What did not change

- **0 views.** No view id, no route, no nav entry moved. The 36 ids all resolve.
- **0 shell behaviour for the default install.** Without `?v2=1`, the console is
  byte-for-byte the old shell.
- **The old shell is untouched** — `AppNav.tsx`, `CommandPalette.tsx` and the
  old drawer all stay, including the old drawer's one hand-rolled `role="dialog"`
  (it is on the ledger, and it stays there until V2-4).
- **The data layer.** No endpoint, no type, no client change; the two ratchets
  only gained a declaration about a browser-side type.
- **The IA law, the hash router, the boundary ratchet** — untouched.
- **The radius scale** (M984) — the V2 shell's corner radius is `--control-radius`
  (3px), inside the near-square bound.

---

## 7. How to re-measure

```
cd frontend
npx vitest run src/v2shell.test.tsx src/tokens.v2.test.ts src/ds.v2.test.ts
npm test -- --maxWorkers=4      # the suite on a loaded machine
npm run build
npm run deadcode

pwsh -File .temp_files/v2_shell_mutate.ps1    # the shell's contract, 7 mutations
pwsh -File .temp_files/v2_ds_mutate.ps1      # the primitive gate, 4 mutations
pwsh -File .temp_files/v2_tokens_mutate.ps1  # the token gate, 8 mutations
```

---

## 8. What the next slice does

**V2-2 is complete: the shell exists, it is reachable behind a flag, and it is
held by three gates.** The next slice is **V2-3a — Talk**: Chat, Jarvis and
Voice mode re-render on the V2 shell and the V2 primitives.

That is the first slice where the strangler actually **moves a surface**, and
it is where the shell stops being a proposal: the old shell and the old
primitives have to keep serving the other 33 views while three of them move.
The open decision the plan records for it is **O3** — whether the floating chat
peek is a docked bottom-right panel or a centred overlay — and it has to be
settled before the Chat surface is written, not after.
