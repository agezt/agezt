# V2-3a — Talk: the Chat page, the docked peek, Jarvis and the Voice mode

> **Status:** shipped. **Date:** 2026-11-30. **Slice:** the first SURFACE of the
> console redesign planned in
> [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md).
> **Base:** `main` at `5693e056` (PR #1039, the V2-2 shell).
>
> **What this slice is:** the strangler moves its first real surface. The Chat
> page, the chat peek and Jarvis are drawn by the V2 layer on the semantic
> tokens and the Radix primitives, and Voice stops being a rival destination
> and becomes a **mode** of Chat.
> **What it is not:** the redesign of the other seven sections, and not the
> deletion of the legacy Talk surfaces — they keep serving until V2-4.
> **0 view ids changed, 36 ids intact.** Without `?v2=1` the console is
> byte-for-byte the old shell.

---

## 1. What was there

The Talk section had **three destinations for one job** and a **fourth surface
that was not a row at all**:

| Measured | Where | What it was |
|---|---|---|
| **3** rows in one section | `src/nav.tsx` (Talk) | `jarvis`, `chat`, `voice` — three rows for one capability |
| **1** floating overlay | `components/MiniChat.tsx` (203 L) | a round launcher in the bottom-right corner that expanded into a `position: fixed` panel **over** the page, with a z-index |
| **2** hand-rolled pickers | `components/ModelPicker.tsx` (389 L), `components/AgentPicker.tsx` | each with its own modal, its own focus timing and its own ArrowUp/ArrowDown/Enter handling |
| **1** hand-rolled exec-profile menu | `features/chat/impl/pickers.tsx` (406 L) | a `div` with an outside-click listener and no listbox semantics |
| **1** hand-rolled identity menu | the same file | a `div` overlay with a `textarea`, its own dismissal, no dialog semantics |
| **1** hand-rolled prompt menu | the same file | a scrolling `div` of buttons, no menu semantics |
| **~1,700** lines of surface | `features/chat/impl/**` | the thread, the composer, the conversation list, the queue, the pickers |
| **0** legacy flat colours allowed in a migrated surface | — | there was no gate that could say so |

The floating overlay is the sharpest of these: the peek was the one place
where the console covered the content the operator was reading, and it had no
place in the layout at all.

---

## 2. The decisions this slice carried

### 2.1 O3 — the peek is DOCKED (decided by the owner)

The plan left O3 open: *"Is the floating chat peek a docked bottom-right panel
or a centred overlay?"* The owner chose **docked**.

What "docked" means here is precise, and it is stronger than the plan's own
wording:

- the peek is a **column beside the content**, not a layer over it — opening
  it makes the content **narrower** (the shell's main row is
  `[nav][content][peek]`), so nothing the operator is reading is ever covered;
- the panel is a **non-modal Radix Dialog** (`modal={false}`), so Escape, the
  focus restore and the dialog semantics still come from the primitive, but
  the focus is **not** trapped and the console is **not** dimmed.

The primitive is a new export in `components/ui/v2/dialog.tsx`:
`DockedDialog` + `DockedDialogContent` — the same Radix Dialog with the
**portal** and the **overlay** left off, so the panel can be a flex child of
the layout instead of a layer on top of it.

### 2.2 C2 — Voice becomes a mode of Chat

The plan's C2: *"One capability, one surface, one entry point — with a
shortcut, not a rival."*

So the Talk section has **two** rows in V2 — Jarvis and Chat — and the Voice
row is **folded**. The fold keeps the address: `#voice` still resolves, to Chat
**in voice mode**. The legacy console still has all three rows, because the
fold is V2-only.

The fold is declared in one place (`components/v2/talk/routing.ts`) and both
ends of the contract read it: the shell's nav (which rows to draw) and the
app's router (which view a hash addresses).

---

## 3. What this slice built

### 3.1 The Talk layer — `src/components/v2/talk/` (2,082 lines, 7 files)

| File | Lines | What it is |
|---|---|---|
| `surface.tsx` | 414 | the Chat surface: conversation list, thread, composer — one component, two widths (`page` and `peek`) |
| `composer.tsx` | 610 | the input row: the Combobox pickers, the Select, the persona Popover, the prompt DropdownMenu, the queue |
| `thread.tsx` | 505 | the messages: user bubble, assistant bubble, reasoning block, tool chips, error card, turn meta |
| `jarvis.tsx` | 337 | the presence surface, on the V2 tokens |
| `session.ts` | 85 | the shape the surface consumes (see §3.4) |
| `routing.ts` | 51 | the fold: which id resolves to what, which rows the V2 nav draws |
| `peek.tsx` | 80 | the docked column |

### 3.2 Two new primitives — `src/components/ui/v2/`

| File | Lines | What it is |
|---|---|---|
| `combobox.tsx` | 241 | a searchable listbox in a dialog: `role="combobox"` + `aria-activedescendant` over a `role="listbox"`, with the ranking in `filterOptions` |
| `button.tsx` | 107 | the V2 Button and the V2 Badge — the two primitives V2-1b left out because nothing needed them yet |

The plan listed Combobox among the primitives that were "not installed" and
that land "with the surface that needs it" — V2-3a's pickers are that surface.

### 3.3 The pickers moved onto primitives

| Was | Now |
|---|---|
| `ModelPicker` — a 389-line modal with its own focus handling | a **Combobox** over the daemon's catalog, grouped by provider, credentialed providers only |
| `AgentPicker` — its own filtering and keyboard handling | the same **Combobox** over the roster |
| the exec-profile `div` | a Radix **Select** |
| the identity override `div` | a Radix **Popover** |
| the saved-prompt `div` | a Radix **DropdownMenu** |
| the mode switch (which did not exist) | a Radix **ToggleGroup** |

### 3.4 The V2 layer does not reach into a feature

The frontend has two boundary rules (`src/boundaries.test.ts`): a feature does
not reach into another feature (R1), and **the shared layer does not reach up
into a feature** (R2). `components/v2/talk/` is the shared layer, so it may not
import `features/chat/`.

So the surface declares the shape it needs (`session.ts`) and the application
supplies it: `App.tsx` creates the session with `useChatSession()` and hands it
to both the page and the peek. One session, two windows onto the same
conversation.

### 3.5 What did NOT change

- **The legacy Talk surfaces.** `features/chat/**`, `features/jarvis/**`,
  `features/voice/**` and `components/MiniChat.tsx` are untouched and keep
  serving without the flag.
- **The data layer.** No endpoint, no type, no client change.
- **The view ids.** All 36 still resolve; `voice` is still addressable.
- **The legacy nav.** It still has three Talk rows; the fold is V2-only.

### 3.6 The grafts — debt, named

Six shared components are used as they are, because they are **shared**: they
serve other surfaces too, and migrating them is a shared-component slice, not
a Talk slice.

| Grafted | Where | Why it is still legacy |
|---|---|---|
| `Markdown` | the answer text | a markdown renderer is a dependency, not a surface migration; the legacy renderer draws on the same palette values (`--foreground` ≡ `--ink-primary`) |
| `ToolOutput` | the tool chip's arguments and result | same |
| `AttachPicker` | the attach button | a shared modal used by other surfaces |
| `SuggestionsBar` | the next-prompt chips | a shared component |
| `ChannelSessions` | the conversation list | a shared component |
| `Voice` | the voice mode's pane | the voice COCKPIT is a feature; the V2 layer may not import it, so the application hands it in as a node |

---

## 4. The gates

### 4.1 The Talk surface's own contract — `src/v2talk.test.tsx` (12 tests)

The fold (three assertions), the combobox (two), the docked peek (three: it is
in the layout, it is not modal, Escape closes it) and the surface (four: the
mode switch, the page/peek variants, the voice pane, the composer).

### 4.1.1 The browser — `frontend/e2e/v2-talk.spec.ts` (4 tests)

The fold in the nav, `#voice` still resolving, the mode switch writing the
address, and the docked peek (in the layout, not modal, the content still
visible beside it, Escape closing it).

### 4.2 The token gate now walks the layers RECURSIVELY

`src/tokens.v2.test.ts` read **one directory level**. `components/v2/talk/` is
a directory *below* `components/v2/`, so the gate — which is supposed to hold
"the V2 layers speak only the new vocabulary" — was not looking at it at all.

The walk is now recursive, and the rule that counts **code** rather than prose
was applied to the legacy-colour check too (it already existed for the
raw-literal check). Without it the gate fails on this slice's own comments,
which mention `bg-panel` and `text-foreground` in order to explain what was
replaced.

### 4.3 Two new teeth in `src/ds.v2.test.ts`

| Tooth | What it holds |
|---|---|
| **the V2 layers borrow no primitive from the legacy layer** | a V2 component that imports `@/components/ui/<x>` (other than `ui/v2/` itself) is a surface that only LOOKS moved. One allowance, `components/ui/feedback` — the toast/confirm PROVIDER, which is application state, not a primitive — and the allowance has its own stale tooth |
| **the Talk surfaces hand-roll no interactive role** | no `role="menu"`, `role="listbox"`, `role="switch"` or `role="combobox"` in `components/v2/talk/` — a listbox that owns its own focus management is exactly the debt the migration is paying |

The command palette is deliberately **out of scope** for the second tooth: it
is where the combobox pattern was born, and `components/ui/v2/combobox.tsx`
was extracted from it. It keeps its markup until it is refactored onto the
primitive it became.

### 4.4 The data-contract ratchets

`payloadtypes.ratchet.test.ts` and `viewrows.ratchet.test.ts` flagged the first
version of the Jarvis surface: it spelled the daemon's agent row, run row and
voice status by hand. The V2 Jarvis now takes its members from the generated
types (`AgentListResponseProfilesItem`, `RunsListResponseRunsItem`,
`VoiceStatusResponse`) — the same narrowing the legacy Jarvis does. **No
allowance was added and the data layer did not change.**

---

## 5. The proof

### 5.1 The mutation harness — 15 mutations, all caught, the harness run twice and agreeing

`.temp_files/v2_3a_mutate.ps1`:

| Mutation | Gate | Expected | Got |
|---|---|---|---|
| `voice` stops folding into Chat | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the talk mode is always text | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the V2 nav shows the Voice row again | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the shell nav stops folding | `v2shell.test.tsx` | CAUGHT | CAUGHT |
| the peek becomes modal | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the peek is portalled (a layer over the content again) | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the combobox stops ranking | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the combobox loses Enter | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the mode switch stops reporting | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the peek shows the conversation list | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the composer ignores the session's draft | `v2talk.test.tsx` | CAUGHT | CAUGHT |
| the Talk surface uses a legacy flat colour | `tokens.v2.test.ts` | CAUGHT | CAUGHT |
| the V2 layer borrows a legacy primitive | `ds.v2.test.ts` | CAUGHT | CAUGHT |
| the Talk surface hand-rolls a listbox | `ds.v2.test.ts` | CAUGHT | CAUGHT |
| the Jarvis surface spells a daemon row | `viewrows.ratchet.test.ts` | CAUGHT | CAUGHT |

### 5.2 What the harness found

**A mutation that was a parse error, not a mutation.** The "the peek is
portalled" mutation replaced the docked content with the portalled one — and
left the closing tag behind, so the file did not compile. The harness
classified it as a **BUILDERR** (the runner could not run the gate), not as a
catch; the mutation was rewritten to replace both tags. That distinction is
the whole point of the classification.

**A test that could not fail.** The first version of "the peek is not modal"
asserted `aria-modal` was absent — but **Radix's Dialog does not set
`aria-modal` at all** (verified in the source in V2-2). The assertion was
vacuous: it would have passed with a modal dialog too. The test now asserts
what a modal dialog actually changes — a modal Radix Dialog marks the REST of
the document `aria-hidden` — and the mutation (the peek becomes modal) is
caught.

**A gate that was not looking.** The token gate's V2-layer walk was one level
deep, so `components/v2/talk/` was invisible to it. The gate now walks
recursively; the slice's own comment text is not counted as code.

### 5.3 The tree

| Check | Command | Result |
|---|---|---|
| frontend suite | `npx vitest run --maxWorkers=4` | **1,508 passed / 1,508** (167 files, 91 s) |
| e2e (real daemon, headless Chromium) | `npx playwright test` | **15 passed / 15** (49 s) — the 11 legacy specs plus the 4 new V2 Talk ones |
| typecheck + build | `npm run build` | ✅ |
| dead code | `npm run deadcode` | `{"issues":[]}` |
| docs index | `go run ./tools/docsindex` | OK |
| structure | `go run ./tools/structure-md -check` | OK |
| staticcheck | `staticcheck ./...` | clean (no findings) |

### 5.4 The bundle did not grow

The Talk surface is behind a flag and the peek is closed by default, so both
are **lazy chunks** — the application imports them with `lazy()` and the Voice
cockpit is lazy too (a static import there would have pulled the whole voice
feature into the initial bundle, which the legacy console does not do).

Measured on the initial chunk, two ways:

| | before (`5693e056`) | after | delta |
|---|---|---|---|
| raw bytes | 203,611 | 196,391 | **−7,220 B (−3.5%)** |
| gzip | 63.50 kB | 61.96 kB | **−1.54 kB** |

The V2 surface's own code is in its own chunk (`surface-*.js`), and the
initial chunk does not contain it.

---

## 6. What did not change

- **0 view ids.** All 36 resolve; `#voice` still resolves to Chat in voice mode.
- **0 default-install behaviour.** Without `?v2=1`, the console is byte-for-byte
  the old shell — the legacy nav keeps three Talk rows, the legacy MiniChat
  keeps floating, the legacy Chat keeps its hand-rolled pickers.
- **The legacy Talk surfaces** — untouched, and still on the `role="dialog"`
  ledger where they were before.
- **The data layer** — no endpoint, no type, no client change; the ratchets
  only tightened a browser-side type that was being spelled by hand.
- **The boundary rules** — R1 and R2 were NOT widened. The V2 layer obeys R2
  by taking the session from the application.
- **The IA law** — a section is a job, a row is a noun, a tab is a facet.
  Voice stopped being a row; it is a mode.

---

## 7. What comes next

**V2-3b — Observe** (Monitor, Runs, **Timeline**): the live data path. Two
decisions ride with it:

- **O4** — does the Timeline replace the Live Stream, or sit beside it?
- **O5** — is `timeline` a good permanent address, or should it be `activity`?

The grafts in §3.6 are still owed, and the shared-component migration is the
slice that will pay them.
