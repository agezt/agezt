# Console V2 — the blank-slate plan

> **Status:** proposal, 2026-11-29. **Measured against** `main` at `3131e36e` (the W5.48 merge).
> **Companions:** [CONSOLE-IA.md](CONSOLE-IA.md) is the *current* IA law (it holds the shipped
> console to 8 sections / 27 rows / 36 views). This document is the *next* IA. [../architecture/11-frontend-console.md](../architecture/11-frontend-console.md)
> describes the console as it is today.
>
> **This is a plan, not an intent.** Every number below is measured, and every claim says how it
> was measured. Where a decision is still open, the document says so rather than pretending it is
> settled.

---

## 0. What was actually measured (2026-11-29)

The tree as it stands, before a single line of V2 exists:

| Quantity | Measured | How |
|---|---|---|
| Console source files | **419** `.ts`/`.tsx` under `frontend/src` | `Get-ChildItem -Recurse -Include *.tsx,*.ts` |
| Console source lines | **99,964** | same walk, `Get-Content … .Count` summed |
| Production `.tsx` (no tests) | **302** files, largest `features/workflows/components/page.tsx` at **1,537** lines | same walk, sorted |
| Nav surface | **8 sections · 27 rows · 36 views** | `frontend/src/nav.tsx` `NAV_GROUPS`; asserted by `nav.test.ts` |
| Retired view ids kept addressable | **25** in `REMOVED_VIEW_IDS` + **3** in `VIEW_ALIASES` | `nav.tsx` |
| Radix packages in use | **2** (`react-tabs`, `react-tooltip`) | `grep '@radix-ui/'` → 2 hits |
| Hand-rolled interactive primitives | **Modal** (203 L), **Disclosure** (102 L), **Segmented** (127 L) | `components/ui/` |
| Hand-written `role="dialog"` sites | **26**, spread over **24** files | per-file count |
| Hand-rolled dropdown-ish panels (`absolute top-/left-/right-/bottom-`) | **32 occurrences in 22 files** | regex over production `.tsx` |
| Native `<select>` elements | **7** | production `.tsx` |
| `<input>` elements | **108** (with **85** `<label>`) | production `.tsx` |
| `<button>` elements | **625** | production `.tsx` |
| API call sites in views | **303** `getJSON`/`postAction`/`postJSON` calls in **62** files | production `.tsx` |
| Typed path union in the generated client | **218** literal `/api/...` paths; **0** view call sites fall outside it | `app/api/client.ts` regex vs. every call site |
| E2E specs | **5** files; `nav-audit.spec.ts` enumerates **all 36** views by `{section, row, id}` | `frontend/e2e/` |
| Committed bundle | **103** files, **2.3 MB** at `kernel/webui/dist` (go:embed'd) | `git ls-files kernel/webui/dist` |
| Raw colour literals in a `.tsx` | **16** `oklch()` (14 in `AppNav.tsx`, 2 in `Council.tsx`) + **12** `#hex` (all in `features/workflows/components/page.tsx`) | regex over production `.tsx` |
| **WCAG contrast failures** (current tokens) | **9 of 26** audited pairs fail — **7 in light**, **2 in dark** | `.temp_files/console_contrast.py` (OKLCH → sRGB → WCAG 2.x) |

**The most important line in that table is the 218 / 0 pair.** Every path the browser calls is
already in the generated, typed union — the *data layer* is not the problem. `getJSON` rejects a
path it does not know at compile time, and `viewrows.ratchet.test.ts` /
`viewtypes.ratchet.test.ts` / `payloadtypes.ratchet.test.ts` / `requestrows.ratchet.test.ts` hold
the browser to the daemon's own row vocabulary.

**The problem is the 2.** Two Radix primitives against **26 hand-written dialogs**, **32 hand-rolled
dropdown panels**, **7 native selects**, **625 hand-written buttons** and **108 hand-written inputs**
with no shared form primitive. Every one of those is a place where focus management, keyboard
navigation, ARIA wiring and screen-reader announcements were re-implemented by hand, per surface.

That is the gap V2 closes. Not a restyle — an **accessibility and interaction substrate**.

---

## 1. What is wrong, and what is *not*

Being honest here saves the rewrite. Three things are already good and must not be disturbed.

**1.1 What must NOT be thrown away**

| Asset | Why it is keepable | How V2 treats it |
|---|---|---|
| The **typed data layer** (`app/api/client.ts`, `types.generated.ts`, 4 ratchet tests) | 218 paths, 0 untyped call sites, compile-time rejection of a drift | **Untouched.** V2 views call the same `getJSON`/`postAction` |
| The **hash router and view-id contract** | every deep link, bookmark, help topic, ⌘K entry and the 36-row E2E audit are keyed on the view id | **Untouched.** V2 changes the *rendering* of a view id, never the id |
| The **section/row/view IA law** | 8 operator jobs, ≤6 rows per section, pinned by `nav.test.ts` | **Extended, not replaced.** V2 adds rows; the law still holds |
| The **OKLCH token layer** (`index.css`, `--background/--card/--panel/--accent/--good/--warn/--bad`, `--elev-1..3`) | perceptually uniform, light+dark, user-tunable accent hue | **Replaced by a proper scale** (§3) — but built *from* these values, not against them. The near-square **radius** scale stays exactly as it is (owner decision M984) |
| The **boundary ratchet** (`boundaries.test.ts`) | a feature may not import another feature; `components/`+`lib/` may not import `features/`; the debt ledger is **empty** | **Kept, extended.** V2 adds a third rule (§5) |
| The **design-system ratchet** (`designsystem.test.ts`) | one SectionPanel, one tone language, one metric tile — enforced by regex over the source | **Replaced** by the V2 primitive contract (§5) |
| The **e2e nav audit** | mounts every view against a live daemon and asserts real content | **Kept.** The 36 `{section, row, id}` triples stay valid |

**1.2 What is actually broken**

| # | Defect | Measured | Cost |
|---|---|---|---|
| **D1** | **Interaction primitives are hand-rolled per surface.** Two Radix packages against 26 hand-written `role="dialog"` sites, 32 hand-positioned dropdown panels, 7 native `<select>`s | 26 / 32 / 7 | Focus trap, Escape, focus restore and ARIA are re-implemented in ~24 files. A bug fixed in `Modal.tsx` does not reach the other 23 |
| **D2** | **No form primitive.** 108 `<input>` + 85 `<label>`, each page inventing its own field layout, validation placement and error rendering | 108 / 85 | No consistent keyboard order, no consistent error announcement, 85 chances to forget the `for`/`id` pairing |
| **D3** | **No data-table primitive.** 7 native `<table>` implementations, each with its own column model, sort state, empty state and row density | 7 | A sortable, virtualized, keyboard-navigable grid written seven times — and seven times differently |
| **D4** | **Command surface is thin.** `⌘K` finds *views and actions*; it does not find **runs, agents, channels, workflows or settings** | 4 command groups | The operator who knows an agent's slug still has to navigate to it |
| **D5** | **Voice is two surfaces.** `features/voice/` (13 files) is a nav row; `features/chat/impl/Chat.tsx:302` also links into `#voice` as "Hands-free Voice mode" | 2 entry points | Two ways into one capability, one of them a redirect from a different feature |
| **D6** | **The IA is a package index in four places.** `Chat` appears as a nav row *and* as `MiniChat` (a floating overlay). `agents` and `roster` are two nav rows over the same `/api/agents` collection | 2 nav rows + 1 overlay | The browser keeps a second, hidden copy of the primary surface |
| **D7** | **The bundle is committed.** `kernel/webui/dist` is **103 files / 2.3 MB** in git and go:embed'd into the daemon | 103 files | Every UI change is a bundle diff; a redesign is a bundle rewrite |
| **D8** | **22 god files.** `features/workflows/components/page.tsx` 1,537 L; `schedules` 1,514 L; `Roster.tsx` 1,462 L; `IncidentPage.tsx` 1,359 L; `execution-profiles` 1,235 L | 22 files > 700 L | A view is a monolith: data fetching, layout, interaction and rendering in one file |
| **D9** | **The status palette fails WCAG AA as text.** `text-good` (103 uses), `text-warn` (91), `text-bad` (148), `text-accent` (380) are the console's meaning-carrying colours — and on the **light** theme `good` is **3.20:1**, `warn` **2.55:1**, `bad` **4.11:1**, `accent` **4.07:1** against the background, all under the 4.5:1 floor. **9 of 26** audited pairs fail (7 light, 2 dark). The dark theme passes every text pair | 342 status-text uses | "warn" in light mode is the *least* legible colour in the product, and it is the one that says "look at this" |
| **D10** | **Colour literals escape the token layer.** 16 raw `oklch()` and 12 raw `#hex` sit inside `.tsx` files — the 8 per-section hues in `AppNav.tsx` are computed in JavaScript, and `features/workflows/components/page.tsx` carries 12 hex values | 28 literals in 3 files | The palette cannot be changed from one place; two views can disagree about the same colour without a test noticing |

**1.3 The verdict**

V2 is **not** a rewrite of the product. The daemon, the contract, the typed client and the IA law
are the product; they stay. V2 replaces the **browser's substrate** — the primitives, the shell,
the form/table vocabulary — and re-renders the existing 36 view ids on top of it.

---

## 2. The plan in one page

```
┌── SLICE V2-0 ──────────────────────────────────────────────────────────┐
│ THE PLAN (this document) + the shell skeleton + the primitive contract │
│ No user-visible change. main stays green.                                │
└────────────────────────────────────────────────────────────────────────┘
┌── SLICE V2-1 ──────────────────────────────────────────────────────────┐
│ THE PRIMITIVE LAYER — components/ui/ rebuilt on Radix + a real token    │
│ scale. Every new primitive is ADDITIVE: the old ones stay until each    │
│ surface migrates. 0 views change.                                       │
└────────────────────────────────────────────────────────────────────────┘
┌── SLICE V2-2 ──────────────────────────────────────────────────────────┐
│ THE SHELL — nav rail, command palette, layout, empty/loading/error      │
│ states. Rendered behind a flag; the old shell still serves.             │
└────────────────────────────────────────────────────────────────────────┘
┌── SLICE V2-3 ──────────────────────────────────────────────────────────┐
│ THE SURFACES — one section per slice, oldest-unsafe first. Each slice   │
│ re-renders existing view ids; the hash contract never breaks.            │
│   V2-3a Talk · V2-3b Observe · V2-3c Automate · V2-3d Govern            │
│   V2-3e Agents · V2-3f Knowledge · V2-3g Connect · V2-3h Admin          │
└────────────────────────────────────────────────────────────────────────┘
┌── SLICE V2-4 ──────────────────────────────────────────────────────────┐
│ THE CUT — the old components/ui/ and the old shell are deleted. The     │
│ bundle is rebuilt once. The 36 E2E triples must still pass.             │
└────────────────────────────────────────────────────────────────────────┘
```

**The law that governs this: `main` is green after every slice, and every slice is independently
shippable.** A redesign that lands as one 100k-line diff cannot be reviewed, cannot be bisected and
cannot be rolled back — and this repo has already paid for that lesson once (the Day-1-18 frontend
sprint exists *because* the console was rewritten as one piece).

---

## 3. The design system

### 3.1 The token scale (replaces the flat token list)

Today: `--background --foreground --card --panel --muted --border --accent --accent-2 --good --warn
--bad` + `--elev-1..3` + a radius scale. That is a **flat list** — it cannot express "surface-3" or
"border-subtle", so every surface invents `bg-panel` or `bg-card` and the elevation reads as noise.

V2 uses a **three-tier scale**, all OKLCH, all theme-aware:

```css
/* Tier 1 — primitives: a ramp per hue, never referenced by a component. */
--neutral-1 … --neutral-12      /* the dark-mode surface ramp  */
--accent-1 … --accent-12       /* hue rotates with --accent-hue */
--green-1 …  --amber-1 …  --red-1 …

/* Tier 2 — semantic: what a component actually asks for. */
--surface-canvas   --surface-raised   --surface-overlay   --surface-sunken
--surface-inset
--text-primary     --text-secondary   --text-muted       --text-inverted
--border-subtle    --border-default   --border-strong
--status-good      --status-warn      --status-bad       --status-info
--focus-ring

/* Tier 3 — component slots: only where a component needs to differ. */
--control-height   --control-radius   --row-height
```

**SHIPPED (V2-1b).** Tier 2, tier 3 and the semantic spacing scale are **in the
tree** (`frontend/src/index.css`), in both themes, with every colour mapped into
`@theme inline`. Two things changed against the sketch above, and both are
recorded rather than quietly applied:

1. **The two families that collide with a Tailwind utility prefix are renamed.**
   `--text-primary` would give `text-text-primary` and `--border-subtle` would give
   `border-border-subtle`. The shipped names are **`--ink-primary`** and
   **`--line-subtle`** — the utility prefix is a namespace, not a second name for
   the idea. Every other tier-2 name is as written above.
2. **The line family is split in two**, because WCAG 1.4.11 governs borders that
   carry *meaning*, not separators. `--line-subtle` and `--line-default` are
   decorative and are deliberately recessive (M979); `--line-control` (the frame a
   control draws around itself) and `--line-strong` are meaningful and are held to
   **3:1**.

Tier 1 (the ramps) has **not** landed yet: nothing consumes a ramp today, and a
ramp with no consumer is dead weight in a stylesheet. It arrives with **V2-2**,
when the shell is the first thing that would use it.

The evidence is in
[../architecture/370-v2-1b-the-token-scale-and-the-primitive-layer-evidence.md](../architecture/370-v2-1b-the-token-scale-and-the-primitive-layer-evidence.md).

**Rules the token layer must obey:**

1. **A component never names a tier-1 token.** `bg-accent-6` in a component is a defect; the
   ratchet (§5) greps for it.
2. **Light and dark are the *same* semantic names with different values.** No `bg-dark-panel`.
3. **The accent hue stays user-tunable** (`--accent-hue`), exactly as today — that is a shipped
   feature (`AccentPicker`, `lib/accent.ts`, exported in the appearance bundle).
4. **Contrast is checked, not asserted.** Every `--text-*` on `--surface-*` pairing must clear
   **WCAG AA (4.5:1)**, and the AA-large threshold (3:1) is the floor for borders and icons. The
   check is a test (§5), not a review comment.
   **The baseline is 9 failures out of 26 pairs** (`.temp_files/console_contrast.py`), and the
   failing ones are the *meaning-carrying* colours: on the light theme `good` is 3.20:1, `warn`
   **2.55:1**, `bad` 4.11:1 and `accent` 4.07:1 against the background. **"Warn" is today the least
   legible colour in the product.** V2 starts from that number and ends at zero.
5. **Radius and spacing come from a scale, not from `rounded-xl` sprinkled by taste.** The
   **radius** scale stays where it is: the near-square geometry (max 4px) is a deliberate owner
   decision recorded as M984, and V2 does not reopen it — Space Grotesk's squared terminals are
   chosen to match it. What V2 fixes is the **spacing** scale, which does not exist today: a
   fixed `2, 4, 8, 12, 16, 24, 32, 48` px rhythm that page padding, panel gaps and form field
   spacing draw from, so two surfaces cannot disagree about how far apart two things sit.
6. **No colour literal outside the token file.** The 16 raw `oklch()` and 12 raw `#hex` in `.tsx`
   files today (D10) move into tokens — including the 8 per-section hues, which become
   `--section-<name>-hue` entries rather than JavaScript-computed colours.

### 3.2 The primitive inventory — Radix for behaviour, Tailwind for paint

Radix ships **behaviour** (focus, keyboard, ARIA, portals, dismissal); the paint is Tailwind v4 +
our tokens. That split is why we use Radix primitives and not a component library: no library
opinion about how a product should look.

| Primitive | Radix package | Replaces | Why |
|---|---|---|---|
| Dialog | `@radix-ui/react-dialog` | hand-written `Modal.tsx` (203 L) + 26 `role="dialog"` sites | focus trap, `aria-modal`, scroll lock, Escape, focus restore — once, in one place |
| Dropdown menu | `@radix-ui/react-dropdown-menu` | 32 hand-positioned panels | roving focus, typeahead, `Escape` + outside-click |
| Popover | `@radix-ui/react-popover` | ad-hoc hover panels | dismissal semantics without hijacking focus |
| Select | `@radix-ui/react-select` | 7 native `<select>` | typeahead, listbox semantics, mobile |
| Combobox | `@radix-ui/react-combobox` | `ModelPicker` (389 L), `AgentPicker` (134 L) hand-rolled | filtered async selection with a real listbox |
| Tabs | `@radix-ui/react-tabs` ✓ already | — | keep |
| Tooltip | `@radix-ui/react-tooltip` ✓ already | — | keep |
| Switch | `@radix-ui/react-switch` | ad-hoc boolean toggles | `role="switch"`, not a checkbox in disguise |
| Checkbox | `@radix-ui/react-checkbox` | ad-hoc checkboxes | indeterminate state |
| Radio group | `@radix-ui/react-radio-group` | `Segmented.tsx` (127 L) | arrow-key navigation between options |
| Toggle group | `@radix-ui/react-toggle-group` | `Segmented.tsx` / `ToggleChip` | multi-select chip rows |
| Accordion | `@radix-ui/react-accordion` | `disclosure.tsx` (102 L) | single & multiple, arrow keys |
| Scroll area | `@radix-ui/react-scroll-area` | ad-hoc scroll panes | consistent scrollbars, no layout shift |
| Slider | `@radix-ui/react-slider` | ad-hoc range inputs | keyboard step, `aria-valuenow` |
| Progress | `@radix-ui/react-progress` | ad-hoc meters | indeterminate state |
| Avatar | `@radix-ui/react-avatar` | `AgentAvatar.tsx` | fallback + image |
| Separator | `@radix-ui/react-separator` | ad-hoc `<hr>` | orientation-aware |
| Label | `@radix-ui/react-label` | 85 hand-written `<label>` | click-to-focus, required marking |
| Toast | `@radix-ui/react-toast` | `feedback.tsx`'s hand-rolled toast | live region, swipe, timed dismissal |
| Visually hidden | `@radix-ui/react-visually-hidden` | ad-hoc `sr-only` | one implementation |

**Versions (verified against the registry on 2026-11-29):** `react 19.3.1` (repo has 19.2.8),
`tailwindcss 4.3.5` (repo has 4.3.3), `@radix-ui/react-dialog 1.3.1`, `react-select 2.4.1`,
`react-dropdown-menu 2.2.1`, `react-switch 1.4.1`, `react-popover 1.3.1`. All are additive
dependency changes with no peer conflict; `npm ls` must stay clean.

**SHIPPED (V2-1b).** Twelve Radix packages are installed and **14** in total (the
two that were already there). The primitive layer is five files, **858** lines, in
`frontend/src/components/ui/v2/`: `dialog.tsx`, `dropdown-menu.tsx`, `select.tsx`,
`controls.tsx` (popover, switch, checkbox, radio group, toggle group, accordion,
label, separator, visually hidden) and `field.tsx` (the field contract).

The rows above that are **not** in the list — Combobox, Scroll area, Slider,
Progress, Avatar and Toast — are **not installed**. Nothing in V2-1 imports them,
and a dependency no file imports is weight, not inventory. Each lands with the
surface that needs it (Combobox with V2-3a's pickers, Toast with V2-2's toaster).

### 3.3 The product-level primitives (built on Radix)

Radix is not a design system. These are ours, and they are the ones a product actually needs:

| Primitive | Contract |
|---|---|
| `Page` | the scroll-safe scaffold — keep `mode="scroll" \| "fill"`, `width` |
| `PageHeader` | icon plate, title, description, actions slot — keep the shape, re-skin |
| `SectionPanel` | the one titled block (icon plate + title + status + body) — keep |
| `DataTable<T>` | **new.** columns, sort, keyboard row nav, row density, empty/loading/error, sticky header, optional selection. The seven native `<table>`s become one primitive |
| `Field` | **new.** label + control + description + error + required, one layout, one a11y contract. Every one of the 108 inputs uses it |
| `Form` | **new.** submit/reset, dirty state, field-level errors, `aria-invalid` wiring |
| `Toolbar` | **new.** the filter/sort/action row every list surface invents |
| `EmptyState` / `ErrorState` / `LoadingState` | **new, uniform.** one empty, one error, one loading — the same in all 36 views |
| `MetricWidget` | keep, re-skin; one compact stat tile |
| `CommandPalette` | **rebuilt** on Radix Dialog + a **new entity search**: views, actions, **runs, agents, channels, workflows, settings** (fixes D4) |
| `Toaster` | Radix Toast, one live region for the whole app |
| `Confirm` / `Prompt` | Radix Dialog-based, replacing `feedback.tsx`'s promise-based pair |

---

## 4. The information architecture — the blank sheet

**The law is unchanged: a section is a job, a row is a noun, a tab is a facet.** V2 changes *what
the rows are*, not the law.

### 4.1 The eight jobs, re-derived from what the operator actually does

| # | Section | Job | Rows (V2) | Views |
|---|---|---|---|---|
| 1 | **Talk** | say something to the agent | Jarvis · Chat · Voice | `jarvis` `chat` `voice` |
| 2 | **Observe** | see what is happening | Monitor · Runs · Timeline | `mission` `feed` `runs` `timeline` **(new)** |
| 3 | **Automate** | make it happen without me | Workflows · Triggers · Autonomy | `workflows` `schedules` `standing` `autonomy` |
| 4 | **Govern** | control what it may do | Approvals · Policy · Oversight | `approvals` `policy` `overseer` `council` |
| 5 | **Fleet** | who is working | Agents · Roster · Skills · Capabilities · Sandbox | `agents` `roster` `skills` `market` `execution-profiles` `sandbox` |
| 6 | **Knowledge** | what it knows | Memory · World · Data · Thinking Partners | `memory` `world` `data` `artifacts` `research` `analyst` `reflect` |
| 7 | **Connect** | what it can reach | Providers · Routing · Channels · Integrations | `models` `chains` `channels` `mcp` `acp` `connections` |
| 8 | **Admin** | how the install is set up | Setup · Config · Backups | `setup` `configcenter` `backup` |

**All 36 existing view ids are preserved, and ONE is added (`timeline`).** Every deep
link, bookmark, help topic, ⌘K entry and the E2E audit keeps working without a
redirect. That is the single most important constraint in this document.

### 4.2 The four IA changes, and why each is worth it

**C1 — `timeline` (new view, Observe › Timeline).** Today the operator who asks *"what did it just
do?"* has three answers in three places: the Live Stream (a raw SSE firehose), Runs (a list), and
Mission Control (aggregates). **A timeline is the missing third view**: one chronological spine,
grouped into runs by the `correlation_id` — the console's own join key — where every event says
what it MEANS (its phase, its tone, one line of summary) instead of only naming itself. Filtering
is by phase; focusing a run reads that run's full arc from the journal, so a run from an hour ago
is still readable. It is the one view the product's own vocabulary makes obvious and the console
never had.

**C2 — Chat becomes one surface (fixes D5, D6).** Today `chat` is a nav row *and* `MiniChat` is a
floating overlay *and* `voice` is a third entry point that Chat itself links to. V2 makes **Chat the
only chat**: the nav row opens it full-page; the floating launcher becomes a **peek** — the same
component, a narrower viewport, docked bottom-right. The Voice surface is folded into Chat as a
**mode switch** (it already is one, at `Chat.tsx:302` — "Hands-free Voice mode" → `#voice`), so
`#voice` stays resolvable through `VIEW_ALIASES` but stops being a separate destination. **One
capability, one surface, one entry point — with a shortcut, not a rival.**

**C3 — Fleet's two agent rows merge into one noun.** `agents` and `roster` are two nav rows over
the same `/api/agents` collection; `Roster.tsx` (1,462 L) is a superset of what `Agents.tsx` (841 L)
shows. V2 keeps **both ids** (the hash contract) but makes them **two tabs of one row** — *Fleet*:
tabs **Directory** (`agents`) and **Roster** (`roster`). The same trick already used for
`market`/`execution-profiles` (Capabilities) and `research`/`analyst`/`reflect` (Thinking Partners).
A row with two tabs is a noun with two facets; two rows for one noun is an index.

**C4 — `Agents`/`Fleet` naming.** The section is currently labelled **"Agents"** and contains a row
also called **"Agents"** — the section and a row inside it share a name, and the row's tab is
*Directory* while the section is *Fleet*. V2 renames the **section** to **Fleet** (it holds agents,
skills, capabilities and the sandbox — it is the fleet) and keeps the **row** as *Fleet* with tabs
*Directory* · *Roster*. The `agents` view id does not change; only the label does.

**C5 — a run gets an address, and the Runs row becomes a table.** The legacy Runs view is a list of
**expandable rows**: clicking a row opens the entire run detail — 878 lines of it — *under* the row.
That shape has three costs. The list stops being a list (a row that grows to 800 pixels loses the
operator's place, and there is no "back to the list" except collapsing it again). Only one run is
inspectable at a time, so comparing the run that failed with the run that worked means holding one
of them in your head. And the detail has **no address**: it is a row state, so *"the run that failed
at 14:02"* cannot be bookmarked, shared or linked from the Timeline.

V2 splits it in two. The **Runs row becomes a table** — one row per run, with the columns an
operator scans (status, intent, live phase, duration, when) — and the run's detail becomes **its own
page**, addressed at `#runs/<correlation_id>`. The address is the console's own join key, the same one
the daemon journals, the approvals carry and the Timeline groups by.

The detail is a **page, not a row state**, so the list stays a list behind it and a colleague can be
sent a link to the exact run that went sideways. The page reads the run's arc from the **journal**,
not from the browser's event buffer (300 events — a window, not a history), and folds the live events
on top, so a run that finished an hour ago still reads in full.

**The nav surface count does not move.** `#runs/<id>` is a hash **prefix**, not a view id: the Runs
row keeps its single `runs` view, exactly as an agent's identity page sits under the Agents row
(`#agent/<slug>`) and an incident's under Autonomy (`#incident/<id>`). A run is a **thing** the
operator looks at, not a destination they navigate to — so the ⌘K palette does not grow an entry that
needs a run id to mean anything, and the sidebar does not grow a row per run.

**C6 — the Schedules row becomes a table, and its derivations move UP to `lib/`.** The legacy
Schedules view is 1,462 lines of **cards**, and each card carries twelve badges of its own: the
cadence, the source, the target, the agent, the workflow, the tool, the model, the assure count, the
last status, the frequency warning, the target health, the countdown. A card that carries twelve
badges is not a row — it is a paragraph with a border around it, and comparing two schedules means
reading both of them end to end. "Which one fires soonest? Which two are blocked? Which ones did the
agent arm for itself?" are questions a **column** answers.

So the **Schedules row becomes a table** (status · schedule · cadence · target · next fire · last ·
actions), the **counts move onto the filter chips** — "Attention 3" is visible before the operator
opens the bucket — and the **create/edit form is its own slice** (V2-3c-2): a form is not a field on
a list, and the legacy 596-line form with its hand-rolled dialog is not something to smuggle into a
table. The actions that need no form — run now, pause/resume, remove — land with the list. The
form lands in **C7**: written once, on the V2 primitives, and opened by the legacy page too.

The derivations themselves — the counts, the labels, the health passports, the attention reasons —
**moved out of `features/` and into `lib/schedules.ts`**. The V2 layer may not import a feature
(R2, `src/boundaries.test.ts`): a V2 surface that reached back into `features/schedules/lib/` for
its arithmetic would not have MOVED, it would only look like it had. In `lib/` there is exactly **one**
copy of each derivation, and the legacy view keeps using it — so the two surfaces cannot drift apart.
The wire types went with them, now **narrowings of the generated daemon catalog** rather than
hand-written copies of it, so a renamed daemon field is a compile error instead of a column that
silently goes blank.

**C7 — the schedule form is written ONCE, and the legacy console opens it too.** The V2
Schedules row (V2-3c-1) landed with no way to create a schedule, and the legacy page
carried a **596-line form** inside a 30-line hand-rolled `role="dialog"` modal, with
five custom choice-picker groups, a hand-rolled unit picker and a hand-rolled "when"
strip. Copying that form into the V2 layer would leave **two implementations of the same
rules** — the same payload contract, the same refusals, the same "an edit does not
rewrite the cadence unless the timing controls were touched" — and two implementations
drift. So the form **MOVED** to `components/v2/automate/schedule-form.tsx`, written on the
V2 primitives: a Radix `Dialog`, a Radix `Select` for the pickers, a Radix `ToggleGroup`
for the target and the cadence, and a `Field` for every input. The **legacy page opens
that same form** — one implementation, two surfaces.

The legacy page is **not** deleted. It is a *surface*, and the legacy console still has
its own Schedules row; the strangler retires a surface when every surface that uses it
has migrated (V2-4). What disappears with the form is the **hand-rolled dialog**: the
`ds.v2.test.ts` ledger entry for `features/schedules/components/page.tsx` drops in this
slice, because the page no longer hand-rolls a `role="dialog"`.

The form's derivations — the intent hint, the payload contract, the cadence phrase, the
time conversions — moved **UP** into `lib/schedules.ts` with the rest, because a feature
and a V2 surface must both reach them without importing each other (R2).

**C8 — the Standing orders row becomes a table, and its form is written ONCE too.** The
legacy Standing view is **1,030 lines** of cards, and each card carried eight badges of
its own: the state, the initiative mode, the assure count, the cooldown, the frequency
warning, one chip per wake rule, the bound agent and its readiness. A card that carries
eight badges is not a row — it is a paragraph with a border around it, and comparing two
wake rules means reading both of them end to end. "Which one is blocked? Which two fire
every minute? Which one runs as an agent that no longer exists?" are questions a
**column** answers. So the **Standing orders row becomes a table** (status · order · wake
rule · autonomy · runs as · attention · actions), the counts move onto the **filter
chips**, and the order's life story and its stored fields live under **one row
expansion** — the card's single escape hatch, now a single expansion.

The legacy page carried **two** forms for one order (`NewOrderForm` and `EditOrderForm`,
posting **different bodies to different endpoints**) inside a hand-rolled
`role="dialog"` modal. Two forms for one order is two places for the rules to drift, so
the form **MOVED** to `components/v2/automate/standing-form.tsx`, written on the V2
primitives: a Radix `Dialog`, Radix `ToggleGroup`s for the trigger kind and the autonomy
mode, a Radix `Select` for the roster agent, and a `Field` for every input. The **legacy
page opens that same form** — one implementation, two surfaces, the same discipline as
C7.

The **derivations moved UP** into `lib/standing.ts` with the rest (R2): the resume
refusal, the attention reasons, the frequency guard, the counts, the import normaliser.
There is exactly one copy of each, and the legacy view keeps using it.

Two things the port did **not** change, because a migration that changes rules is a
different slice:

- a managed sub-agent can still be **bound** to an order. The legacy form allowed it and
  the order then says why it cannot fire. The V2 form **warns** in the field and lets the
  operator decide — it does not refuse.
- the wake rule is still **not editable** in an edit. The V2 form shows it, read-only,
  and says so.

**C9 — the Autonomy row becomes a table, and the pulse console is written ONCE.** The
legacy Autonomy view was **833 lines** in one file, and it held two different things: the
feed (a stack of glass **cards**, one per self-directed event, each with its own icon, its
own badge and its own inline detail line) and the **pulse console** (the dial, the cadence,
the observer set, the three forms — a disk watch, a command probe, quiet hours — and a
hand-rolled `role="dialog"` modal around each form).

A card per event is fine when there are three events a day. It stops being fine when a
batch of sixteen skills is promoted at boot: the wall of identical cards buries the one
singleton event the operator actually wanted. So the **Autonomy row becomes a table**
(category · event · detail · when · lineage · actions), the counts move onto the **filter
chips**, and the legacy **burst folding** is kept exactly — a run of identical consecutive
events is one row with a ×N badge.

The pulse console **MOVED** to `components/v2/automate/pulse.tsx`, written on the V2
primitives: three Radix `Dialog`s for the forms, Radix `ToggleGroup`s for the dial and the
cadence (real radiogroups, not rows of pressed buttons), and a `Field` for every input. The
**legacy page renders that same console** — one implementation, two surfaces, the same
discipline as C7 and C8 — so the hand-rolled modal is gone from the tree and the `ds.v2`
ledger entry for the legacy Autonomy page dropped with it.

The **derivations moved UP** into `lib/autonomy.ts` with the rest (R2): the category icons
and tones, the counts, the dial's fallback, the cadence label, the quiet window, the
observer verdicts. A tone is a **key**, not a colour — the legacy flat tokens and the V2
semantic scale are two vocabularies for the same key, and a category that reads "warn" in
one console must read "warn" in the other.

What did **not** change: the daemon bodies and the endpoints, the clamps (a watch needs a
path, a probe needs a name and a command, quiet hours need a window), the runtime-only
nature of the cadence and the dial, and the fact that "Beat now" works even while the pulse
is paused.

**C10 — the Workflows LIST becomes a table, and the canvas gets an ADDRESS.** The legacy
Workflows view was **1,471 lines** in one page, and it held two different things: the
**LIST** (a stack of glass **cards**, one per workflow, each carrying its own row of six
badges — the name, the enabled badge, the chain-kind chip, the trigger, the node count, the
last run and two action buttons) and the **React Flow canvas** (the graph editor, the node
panel, the copilot, the run drawer).

A card that carries six badges is not a row: it is a paragraph with a border around it, and
the operator cannot compare two graphs without reading both of them end to end. "Which one
is armed? Which one fires on a cron? Which one failed last night?" are questions a
**column** answers. So the Workflows list becomes a **table** (status · workflow · trigger ·
size · last run · actions), the counts move onto the **filter chips** (all · draft · scheduled
· reactive · on demand), and the chain kinds keep their one word.

The **canvas** is V2-3c-6 — it is the most interactive surface in the section, so it rides
last. The hand-off from the table to the canvas is therefore an **address**, not a call:
`#workflows/<name>` opens a graph and `#workflows/_new` asks for the create flow. An address
is the one hand-off both directions can make, because the V2 layer may not import a feature
(R2) — and it buys something the legacy view never had: **the graph you were editing
yesterday has a URL**. It can be bookmarked, shared, and linked. A workflow is not a
destination the operator navigates *to*; it is a thing they look *at* — so the Workflows row
stays one row with one view (`workflows`), exactly like a run under the Runs row. The
**legacy canvas reads the same address**, so both consoles open the same graph, and leaving
the canvas lands on `#workflows` (the list's own address) rather than on an empty hash,
which would resolve to the console's fallback view.

The **derivations moved UP** into `lib/workflows.ts` with the rest (R2): the wire types, the
chain kinds, the counts and the name rule. One copy of each derivation, read by both
consoles.

What did **not** change: the daemon bodies and the endpoints, the name rule, and the list's
**"Run now" semantics** — the V2 table has **no** row-level "Run now". The legacy console
runs a workflow from its **canvas** (the run saves the canvas first and then runs it); a
row-level button would have to mean "run the SAVED graph" — a different thing, silently — or
"save the canvas and run it", which is a side effect a list row must not have. So the row
offers **Open**, and the canvas owns running, as it does today.

**C11 — the canvas PANELS move to the V2 layer, and the node rainbow becomes four TONES.**
The legacy canvas held the **graph** (the React Flow host, the node view, the palette) and the
**panels** (the node configuration form, the copilot, the run history, the create flow) in one
file. The panels were the debt: a hand-rolled `WorkflowModal` (a `fixed inset-0` overlay with
its own Escape and focus behaviour, and no `role="dialog"` — so it announced nothing), a
hand-rolled `role="group"` + `aria-pressed` button row for the fields with a fixed set of
choices, and bare `<input>`/`<textarea>` elements whose labels were not wired to them.

So the **panels MOVED** to `components/v2/automate/workflow-*.tsx`, written on the V2
primitives: a Radix `Dialog` for the copilot and the create flow, a Radix `Select` (a real
listbox) for a field with a fixed set of choices, a Radix `Switch` for a boolean, a Radix
`Accordion` for the last-run card, and a `Field` for every input — label, description and error
wired with `aria-describedby`. The **legacy console renders those same panels**, so there is
one implementation of each, not two that could drift (the C7/C8/C9 discipline).

The **derivations moved UP** into `lib/workflowcanvas.ts` with the rest (R2): the per-node-type
field table, the reliability rules, the node summary and the run fold. One copy of each, read
by both consoles.

The **node palette** moved with them, and it is where the slice paid the last raw colour
literals in the Automate section. The canvas used to give fourteen node types fourteen
different hues — six of them written as raw `#a78bfa`-style literals, twice each, and none of
them a colour a theme could change or a contrast gate could measure. The V2 catalogue gives
each node type a **TONE** instead, and a tone is a meaning the whole console already shares:

| Tone | What it means | Node types |
|---|---|---|
| `good` | the graph starts here, and the graph ends well | trigger |
| `accent` | this node **does** something | tool, llm, transform, map, filter, sub-workflow |
| `info` | this node talks outward or waits | http, code, delay |
| `warn` | this node **branches** or waits for a human | condition, switch, merge, approval |

Four tones carry the information fourteen hues pretended to; the icon and the label still tell
the types apart. The raw-literal ledger entry for the legacy Workflows page went from **12 to
zero** in this slice.

What did **not** change: the daemon's contract. Every field key, every label, every
placeholder, every refusal ("not a number", "invalid JSON") and every endpoint is the one the
legacy canvas had — a node's configuration is a contract with the daemon, and a form that
"improved" the wording of a key would silently change what the daemon stores. The copilot
still returns an **unsaved** graph. The **graph** (the React Flow host, the node view, the
palette) moved in **V2-3c-6b** — see C12.

**C12 — the canvas GRAPH moves to the V2 layer, and the ADDRESS becomes the hand-off.**
V2-3c-6a moved the panels and left the graph — the **React Flow host**, the **node view**,
the **palette** — and the editor state around it (the live SSE subscription, the save and
run paths, the toolbar) in the feature's page file. The graph is the last piece of the
Automate section, and it is the one surface where a mistake is *visible*: a node that
cannot be dragged is a node the operator cannot wire.

So the graph moved to `components/v2/automate/workflow-graph.tsx` and the canvas around it
to `components/v2/automate/workflow-canvas.tsx`, written on the V2 tokens and the V2
**tones** the catalogue gave the node types in C11.

The **helpers split by what they speak**. `toFlow` and `fromFlow` are React Flow's shapes
— a node is a `Node`, an edge is an `Edge`, the arrowhead is React Flow's own
`MarkerType` — so they live with the graph, not in the shared `lib/`. The one piece of the
graph that is **not** React Flow's — the ports a node declares (`out`, `error`, a
condition's `true`/`false`, a switch's own cases) — moved **up** into
`lib/workflowcanvas.ts` as `workflowNodePorts`, next to the field table and the node
summary, because both the node card and the node form read it. The **new workflow's
starting graph** became `workflowDraft` in the same shared layer: a template's graph under
a new name, UNSAVED — so both consoles build "a new workflow" the same way instead of each
answering it differently.

**There is now ONE canvas, and the address is the hand-off.** The legacy console page
renders the V2 canvas; the V2 table **reads the address itself** and switches between
three states — `#workflows` is the table, `#workflows/<name>` is the canvas, and
`#workflows/_new` is the table with the create flow open. The `App` no longer keeps a
workflow address of its own: it renders the Workflows row, and the row decides what the
address means. That is the C7/C8/C9 discipline one level up — **one implementation, two
surfaces** — and it is what makes a bookmark open the same graph in either console.

What did **not** change: the daemon's contract (the same endpoints — `/show`, `/save`,
`/run`, `/test_node`, `/draft`, `/refine`, `/runs` — the same wire shape, the same
refusals), the copilot's promise (its answer is still **unsaved**), the address's meaning,
and the feature's public surface (`toFlow`, `fromFlow`, `portsForNode` are still exported
from the feature, under the same names, from their new homes).

**C13 — the Approvals queue becomes two TABLES, and the bell becomes ONE implementation that both
shells render.** The legacy Approvals page was 183 lines of two card stacks, and it showed **four**
of the nineteen fields the daemon sends for a waiting request: the capability, the tool, the
reason and the id. It hid who asked, which run it belonged to, what the action would change,
which resources it touches, how it could be undone, how confident the agent is in its own
prediction, how ambiguous the request was, the most plausible **costly** misreading, the question
the daemon wants answered, and the verbatim input the model passed to the tool. That is the whole
decision — and an operator asked to grant `file.delete` on a capability name and a one-line
reason is not deciding, they are guessing.

So the queue is a **table** (`components/v2/govern/approvals.tsx`) — request · who · run · effect ·
asked · expires · actions — with **one row expansion** carrying the rest of the decision context,
and a second table for what was already decided. Two things the legacy history got wrong are
fixed with it. The log is **paged**: the daemon's default page is 20 rows
(`kernel/app/approvals/history.go`) and the legacy page asked for no limit and ignored
`next_cursor`, so *"no granted decisions on record"* could be true while a hundred sat one page
away. And a **timed-out** decision is **visible**: the daemon journals `granted`, `denied` **and**
`timeout`, and the legacy filter had no timeout bucket — so a request nobody answered was
invisible in history and, when it did render, was drawn as a denial the operator never made.

The **bell** was a hand-positioned panel (`absolute right-0 z-50 mt-2 w-80`) with its own
outside-click listener, no `aria-haspopup`, no `aria-expanded`, no Escape and no focus restore —
one of the console's 32 hand-positioned dropdowns. It is a Radix `Popover` now, and because it is
a widget **both** shells render (`components/AppNav.tsx` and `components/v2/shell.tsx`) it is
written **once** in `components/v2/govern/approvals-bell.tsx` and both shells import it: a second
bell would be a second implementation of the decision rules. The old
`components/ApprovalsBell.tsx` is deleted with the slice, and `ds.v2.test.ts` holds the law —
*exactly one approvals bell, and both shells render it*.

The **rules moved up**. `approvalLabel`, `approvalToolLine`, `approvalHistoryLabel`, the status
and effect tones, the bucket counts, the seconds→milliseconds clock and the queue reader itself
(`useApprovalsQueue` — the 15 s poll plus the `approval.*` refetch, which the page and the bell
each carried a copy of) all live in `lib/approvals.ts`, because the V2 layer may not import a
feature (R2). The legacy page used to reach **into the bell** for `approvalLabel` and the
`PendingApproval` type — a feature importing a shared component for its vocabulary — so the move
is what made a V2 approvals surface possible at all. The wire types are **narrowings** of the
generated daemon catalogue, so a renamed daemon field is a compile error instead of a column that
silently goes blank.

What did **not** change: the daemon's contract (the same `/api/approvals`, `/api/approvals_log`
and `/api/decide`, the same `{id, decision}` payload), the refusal to call an **unread** queue an
empty one, and the rule that a decision which did not land is **not** a decision — the row stays
and the buttons come back.

**C14 — the Policy row leads with a POSTURE, the hard-deny list becomes a table that says WHY,
and the five forms become ONE implementation.** The legacy Policy page was **766** nonblank lines
(777 with its shim) and it owned the trust ladder, the ask mode, the hard-deny list, the decision
verdict, the redaction verdict and the decision log in **one** component — exactly the shape the V2
layer cannot migrate, because the V2 layer may not import a feature at all (R2). A V2 policy
surface could not have reused a single one of those rules, so the rules moved **up** first.

Three things were wrong rather than merely ugly. A deny rule the console **may not** remove — the
daemon ships rules as the safety floor and only `runtime<N>` rules are removable — drew a **silent
gap** where a control should be and said nothing about why. The decision log asked
`/api/policy_log` for 40 rows and **ignored `next_cursor`**, so a busy daemon's history was cut off
with no way to see more. And every row carried a `correlation_id` and **no way to use it**: a
decision is one run, and the row could not open it.

So the row opens with a **posture sentence** — `policyPosture` computes the dominant level, the
exceptions that break it and the folded majority in **one** function, so the sentence and the rows
cannot disagree — the hard-deny list is a **table** whose cell says `shipped by the daemon` where
the button is missing, and the log is **paged** on the daemon's cursor with every row opening its
run.

The **five forms** were five modals behind one hand-rolled `PolicyModal` — a div with
`role="dialog"`, its own Escape listener and its own backdrop click, the file's whole entry on the
`ds.v2` ledger. They are written **once** in `components/v2/govern/policy-dialogs.tsx` on Radix
`Dialog` and opened by **both** the V2 surface and the legacy page, so the legacy page no longer
hand-rolls a dialog and its ledger entry dropped with the slice.

One rule changed **on purpose**: `policyModeTone` reads an ask mode it does not know as
**neutral**, never green, and `policyModeLabel("")` is `unknown`. The legacy page called an
unrecognised mode "good", so a policy the console had not read yet looked like an autonomous one.
That is a behaviour change, and it is the point.

What did **not** change: the daemon's contract — the same `/api/edict_show`,
`/api/edict/{set_mode,set_level,deny_add,deny_rm,test}`, `/api/redact/test`, `/api/policy` and
`/api/policy_log`, the same payloads — and the refusal to call an **unread** policy an empty one.

**C15 — the Overseer row becomes four TABLES, the graveyard is counted BESIDE the live roster, and
every rule it draws moves up.** The legacy Overseer page was **533** nonblank lines and it owned
every rule it drew — which events are worth a refetch, what one event is called, which runs count
as active, how the roster adds up, and the words a retirement is confirmed with — in **one**
component, which is exactly the shape the V2 layer cannot migrate (R2). A V2 oversight surface
could not have reused a single one of them, so the rules moved **up** first, into
`lib/oversight.ts`.

Three things were wrong rather than merely ugly. The two panels that carry the page's only
mutations — the agent fleet and its pause/retire/revive controls — sat inside `<Advanced>`
disclosures, so an operator who wanted to know who is on the roster had to open a fold to find
out. The fleet's counters **excluded** retired agents, so "3 / 3" said nothing about the five in
the graveyard. And a read that failed rendered as an **empty list**, which is how a dead
`/api/board/help` read as "nobody needs help".

So the row is four tables — the calls for help nobody has answered, the runs in flight, the roster
with the quick actions this console offers, and the recent activity — with the graveyard counted
**beside** the live roster, a retired agent carrying the daemon's own reason, a control this
console will not offer saying why instead of drawing a silent gap, and each section reporting its
own failure.

One rule changed **on purpose**: `oversightReviveReport` reads the daemon's own
`profile.enabled` and says *"the agent is paused; resume it when it should run again"* when the
revival left the agent paused — which the daemon's store always does (`Store.SetRetired`:
"reviving leaves it paused for the operator to explicitly resume", and a retired profile cannot
be re-enabled while it is in the graveyard). The first version of the sentence said "nothing is
left paused" over an agent that was sitting disabled.

What did **not** change: the daemon's contract — the same `/api/runs`, `/api/agents`,
`/api/board/help` and `/api/agents/{enable,retire,revive}`, the same payloads — the refusal to
retire the identity the others report to, and the legacy page's own layout, which stays until V2-4.

**C16 — the Council row becomes ONE question, a table of seats and a journal, and the rules AND
the store move up.** The legacy Council page was **545** nonblank lines, and the rules it drew
(198) and the store it kept (111) lived under `features/council/lib/` — which the V2 layer may
not import (R2), so a V2 council surface could not have reused the fold, the selectors or the
round counts. They moved **up** first, into `lib/council.ts` and `lib/councilStore.ts`, and the
`payloadtypes` `@pin` path moved with them.

Two things were wrong rather than merely ugly. The console offered a **`0` round count the
daemon rewrites to one**, so a control asked for one thing and ran another. And a seat's
monogram was painted with a hue computed from its **index in the panel** — fourteen raw
`oklch()` hues that said nothing about the seat's state.

So the row is one question and its round count, the seats at the table with the shared seat
editor, the live deliberation and the past convenings replayed on click. The **seat editor and
the deliberation are written once** and drawn by both surfaces, the round counts are **one
rule** (`COUNCIL_ROUND_CHOICES`), and the monogram's colour became a tone that says what the
seat's state is. The model picker the Talk composer drew was extracted into
`components/v2/model-picker.tsx`, so a second picker was never written.

One rule changed **on purpose**: `isCouncilEvent` is now the single test for "this firehose
event belongs to a council", drawn by the live ingest, the replay and the fold. The reducer
ignores a foreign event anyway, so the three copies it replaced were never about the answer —
they were about never handing the firehose's noise to the reducer, which is now pinned by a
test instead of by a comment.

What did **not** change: the daemon's contract — the same `/api/council/members`,
`/api/council/set`, `/api/council/ask`, `/api/journal` and `/api/catalog`, the same payloads —
the app-level wiring of the store, and the legacy page's own layout, which stays until V2-4.

### 4.3 What is retired, and what happens to the id
Nothing is deleted. The **25** `REMOVED_VIEW_IDS` and **3** `VIEW_ALIASES` stay exactly as they
are — they are the bookmark-compatibility layer and they work. V2 adds one alias
(`voice` → `chat`) and changes **no** existing id.

---

## 5. The gates that hold V2 (and catch the drift)

The console is already guarded by tests; V2 replaces the *guards* it invalidates and adds the ones
it needs. Every gate below is a **ratchet with two teeth**: a violation not on the list fails, and
a listed item that no longer happens also fails (a stale allowance is a lie about the code).

| Gate | File | What it holds |
|---|---|---|
| **G1 — boundaries** | `src/boundaries.test.ts` | keep as-is (feature↛feature, shared↛feature, empty ledger) **+ a new rule: a `features/` module may not import another module's private files** |
| **G2 — primitive discipline** | `src/ds.v2.test.ts` *(new, V2-1b)* | a component may not hand-roll a `role="dialog"`; it must use the primitive. A `role="dialog"` outside `components/ui/` **fails**. The native `<select>` count is capped at its measured 7. **Ships in two parts:** the `role="menu"` / `role="listbox"` / `role="switch"` teeth come with V2-3, when the surfaces that own them migrate — a tooth that fires on 30 files is a tooth that fires every day, and a gate must be able to be quiet |
| **G3 — token discipline** | `src/tokens.v2.test.ts` *(new, V2-1b)* | every semantic token exists in **both** themes under the same name; every colour token is mapped in `@theme inline`; the V2 layer names no legacy flat colour; no raw `oklch()`/`#hex` outside `index.css` (ledger: **18 + 2 literals in 2 files** — the Workflows canvas's twelve went to zero in V2-3c-6a). **Ships with G4 in one file** — a token's existence and a token's legibility are one question |
| **G4 — contrast** | `src/tokens.v2.test.ts` *(new, V2-1b)* | every `--ink-*` and `--status-*` on every `--surface-*` pairing clears WCAG AA 4.5:1 in **both** themes; `--line-control` and `--line-strong` clear 3:1, and `--line-subtle`/`--line-default` stay recessive. The test computes it from the token file with the CSS Color 4 gamut mapping already written in `.temp_files/console_contrast.py` — **86 measured pairs** |
| **G5 — form discipline** | `src/forms.v2.test.ts` *(new)* | every `<input>`/`<select>`/`<textarea>` in a `features/` file is inside a `<Field>` and has a paired label |
| **G6 — table discipline** | `src/tables.v2.test.ts` *(new)* | no native `<table>` outside `components/ui/DataTable.tsx` |
| **G7 — nav law** | `src/nav.test.ts` | keep: 8 sections in order, ≤6 rows per section, every view assigned exactly once |
| **G8 — view ids** | `src/nav.v2.test.ts` *(new)* | the 36 ids exist; `timeline` exists; `voice` aliases to `chat`; every retired id still resolves to a live surface |
| **G9 — design system** | `src/designsystem.test.ts` | **replaced** by G2–G6 (it greps for the *old* primitives, which V2 deletes) |
| **G10 — e2e** | `e2e/nav-audit.spec.ts` | keep, extended with the `timeline` triple; all 37 mount against a live daemon with no console errors |
| **G11 — data contract** | the 4 `*.ratchet.test.ts` | keep untouched — V2 does not change the data layer, so these must not change |
| **G12 — bundle** | CI `frontend-dist-in-sync` | the committed `kernel/webui/dist` matches a fresh build — unchanged, and it is what proves D7 is handled |

**A gate that cannot fire is a gate that lies.** G2–G6 are written so that they *can* fire: each
starts by failing against the V2-1 tree (which is the proof they are real, and the measurement that
goes in the evidence document).

---

## 6. The slice order, with the risk named

| Slice | Content | Risk | Reversible by |
|---|---|---|---|
| **V2-0** | this plan + the shell skeleton + the primitive contract (a document and a skeleton, no behaviour change) | none | delete the branch |
| **V2-1** | the token scale + the primitive layer. **Additive only** — every new primitive is added beside the old one; 0 views change. **SHIPPED** (V2-1a: the contrast fix; V2-1b: the token scale + the primitive layer + gates G2/G3/G4) | none | delete the added files |
| **V2-2** | the new shell behind a flag (`?v2=1`); the old shell still serves by default. **SHIPPED** — the AppShell, the Radix navigation, the Radix command palette, the Radix tab strip and the page/empty/loading/error primitives | low | drop the flag |
| **V2-3a** | **Talk** — Chat (peek + full), Jarvis, Voice mode | medium — the busiest surface | flag off | **SHIPPED** — the Chat page, the docked peek, Jarvis and the Voice mode, on the V2 tokens and the V2 primitives (the Combobox, the Select, the ToggleGroup, the docked Dialog) |
| **V2-3b** | **Observe** — Monitor, Runs, **Timeline** | medium — the live data path | flag off | **SHIPPED in two parts** — V2-3b moved the **Monitor row** (the Mission Control cockpit and the Live Stream, on the V2 tokens and primitives) and added the **Timeline** row; V2-3b2 moved the **Runs row** (a table) and gave every run an **address** (`#runs/<correlation_id>`) with its own page — the detail, the steer controls and the rollback (the `RunDetail.tsx` rewrite was its own slice — 878 lines, the largest single surface in this section) |
| **V2-3c** | **Automate** — Workflows, Triggers, Autonomy | medium — 1,471-line, 1,462-line, 1,030-line and 833-line pages | flag off | **SHIPPED — six slices.** The legacy Automate section is ~5,960 lines, which is more than one reviewable PR; it is cut by surface, and the biggest risk rides last. **V2-3c-1 SHIPPED: the Schedules row is a table** (`components/v2/automate/schedules.tsx`) — the counts on the filter chips, the attention reasons in words, and the shared derivations moved up to `lib/schedules.ts` so the V2 layer can reach them without importing a feature. **V2-3c-2 SHIPPED: the Schedules form** (`components/v2/automate/schedule-form.tsx`) — one form on the V2 primitives (Radix `Dialog`, `Select`, `ToggleGroup`, `Field`), opened by the V2 table AND by the legacy console page, which is why the hand-rolled dialog is gone and the `ds.v2` ledger entry for the legacy page dropped. **V2-3c-3 SHIPPED: the Standing orders row is a table** (`components/v2/automate/standing.tsx`) with **one form** (`components/v2/automate/standing-form.tsx`) that the legacy console page opens too — the two legacy forms became one, the derivations moved up to `lib/standing.ts`, and the ledger entry for the legacy Standing page dropped with the hand-rolled modal. **V2-3c-4 SHIPPED: the Autonomy row is a table** (`components/v2/automate/autonomy.tsx`) above a **shared pulse console** (`components/v2/automate/pulse.tsx`) — three Radix dialogs for the disk watch, the command probe and quiet hours, real radio groups for the dial and the cadence, and the legacy console page renders THAT console, so the hand-rolled `role="dialog"` modal is gone from the tree and the ledger entry for the legacy Autonomy page dropped with it. The Workflows list is **V2-3c-5** and the **React Flow canvas is V2-3c-6** — last, because it is the most interactive surface in the section. **V2-3c-5 SHIPPED: the Workflows LIST is a table** (`components/v2/automate/workflows.tsx`) — status, workflow, trigger, size, last run, actions — with the counts on the filter chips, the derivations moved up to `lib/workflows.ts`, and a **new address** `#workflows/<name>` (and `#workflows/_new` for the create flow) that both consoles read: the graph you were editing yesterday finally has a URL. **V2-3c-6a SHIPPED: the canvas PANELS are on the V2 primitives** — the node configuration form, the copilot, the run history and the create flow moved to `components/v2/automate/workflow-*.tsx` (a Radix `Dialog` for the copilot and the create flow, a real listbox for a field with a fixed set of choices, a switch for a boolean, a `Field` for every input), the derivations moved up to `lib/workflowcanvas.ts`, and the legacy console page renders THOSE panels — so the hand-rolled modal is gone and there is one implementation of each. The node palette moved with them and the canvas's **last twelve raw colour literals went to zero**: fourteen node hues became four **tones** (`good` · `accent` · `info` · `warn`). **V2-3c-6b SHIPPED: the canvas GRAPH** — the React Flow host, the node view and the palette moved to `components/v2/automate/workflow-graph.tsx`, and the editor around them (the live arc, the save and run paths, the toolbar) to `components/v2/automate/workflow-canvas.tsx`; `toFlow`/`fromFlow` moved with the graph (they speak React Flow's shapes), while the one piece of it that is **not** React Flow's — the ports a node declares — moved up to `lib/workflowcanvas.ts` as `workflowNodePorts`, next to the new workflow's starting graph, `workflowDraft`. **There is now ONE canvas**: the legacy console page renders it, and the V2 table **reads the address itself** (`#workflows` → the table, `#workflows/<name>` → the canvas, `#workflows/_new` → the create flow), so the `App` no longer keeps a workflow address of its own and a bookmark opens the same graph in either console. **The Automate section is done** — Workflows, Triggers and Autonomy are all V2 |
| **V2-3d** | **Govern** — Approvals, Policy, Overseer, Council | low | flag off | **SHIPPED — four slices.** The legacy Govern section is **2,488** nonblank lines (Policy 777 · Council 545 · Overseer 533 · the council store 309 · Approvals 183 · ApprovalsBell 141), which is more than one reviewable PR, so it is cut **by surface** (O10): Approvals, Policy, Overseer, Council. **V2-3d-1 SHIPPED: the Approvals row is two tables** (`components/v2/govern/approvals.tsx`) — the waiting queue and the decisions on record — with the **whole** decision context under one row expansion, the history **paged** and a **timed-out** verdict given a bucket of its own; the derivations moved up to `lib/approvals.ts`; and the bell (`components/v2/govern/approvals-bell.tsx`) rewritten **once** on a Radix `Popover` and rendered by **both** shells, so the old `components/ApprovalsBell.tsx` is gone from the tree. **V2-3d-2 SHIPPED: the Policy row leads with a POSTURE** (`components/v2/govern/policy.tsx`) — the level most capabilities sit at, and the ones that break it, computed by one `policyPosture` so the sentence and the rows cannot disagree — over a table of the exceptions and a fold of the majority; the hard-deny list is a **table** whose cell says `shipped by the daemon` where a rule the console may not remove would have its button (the legacy list drew a silent gap and said nothing); and the decision log is **paged** on the daemon's `next_cursor` (the legacy page asked for 40 rows and ignored it) with every row opening the run it came from. The **five forms** moved to `components/v2/govern/policy-dialogs.tsx` on Radix `Dialog` and are opened by BOTH the V2 surface and the legacy page, so the legacy page's hand-rolled `role="dialog"` modal is gone and its `ds.v2` ledger entry dropped; the rules moved up to `lib/policy.ts` (R2). **V2-3d-3 SHIPPED: the Overseer row is four TABLES** (`components/v2/govern/oversight.tsx`) — the calls for help nobody has answered, the runs in flight, the roster with the quick actions this console offers, and the recent activity — with the graveyard counted BESIDE the live roster (the legacy counters excluded it, so "3 / 3" said nothing about the five in the graveyard), a retired agent carrying the daemon's own `retired_reason`, a control this console will not offer saying why instead of drawing a silent gap, and each read reporting its own failure instead of rendering an empty list; the fleet's mutations are no longer behind a fold. The rules moved up to `lib/oversight.ts` (R2) and the legacy page reads the same copy, so the two surfaces send the SAME retirement confirmation and print the SAME event line. **V2-3d-4 SHIPPED: the Council row is one question, one table of seats and a journal** (`components/v2/govern/council.tsx`) — the question and its round count, the seats at the table with the shared editor (`components/v2/govern/council-seats.tsx`), the live deliberation (`components/v2/govern/council-live.tsx`) and the past convenings replayed on click. The rules moved up to `lib/council.ts` and the store to `lib/councilStore.ts` (R2), the `@pin` path moved with them, and **both** surfaces draw the same seat editor, the same live view and the same round counts (`COUNCIL_ROUND_CHOICES` — the daemon rewrites a `0`, so the console no longer offers one); the legacy page keeps its own chrome and nothing else, and its `ds.v2` and `tokens.v2` ledger entries dropped with it. The model picker the V2 Talk composer drew became the shared `components/v2/model-picker.tsx`, drawn by the composer and by the council seat editor (the legacy `components/AgentPicker` is untouched — V2-4's business). |
| **V2-3e** | **Fleet** — Agents·Roster (one row, two tabs), Skills, Capabilities, Sandbox | high — `Roster.tsx` is 1,462 L and is the largest surface | flag off | **V2-3e-1 SHIPPED: the Sandbox row is a census, a table and a file browser** (`components/v2/fleet/sandbox.tsx`) — four tiles (projects · authored · generated · on disk) above a project table (project · authored · generated · size · modified · actions), a project's files in their own browser section (a filter, a switch that says how many generated files it reveals, a row that opens the file's content and downloads it), and both journals (sandbox executions · blocked egress) **each reporting its own failed read** — the legacy panel drew an empty log when a read failed. The rules moved up to `lib/sandbox.ts` (R2) and the legacy page reads the same copy, so the two surfaces fold the same files, window the same lists and ask the same delete question — and the bundle carries **one** copy of the rules, imported by both chunks. An exit code the daemon never recorded no longer reads as a clean run on either surface. The remaining Fleet surfaces — Capabilities, Skills, the rules under `roster/`, Agents, Roster, AgentDetail — ride in that order, biggest last; the open IA question (two nav rows or two tabs, and what the rail calls the section) is untouched by this slice. **V2-3e-2a SHIPPED: the Marketplace row is a census over a table of packs, and its two dialogs are written once** (`components/v2/fleet/market.tsx`) — four tiles (packs · installed · signed · updates waiting) above a pack table (pack · category · contents · installs · actions) with a filter row (search, a Radix `Select` that says what it orders by, category chips, an installed-only switch), a 60-row window with a real *Load 60 more packs*, and streamed install/uninstall progress under the row it belongs to. The rules moved up to `lib/market.ts` (R2) and `features/market/lib/` is gone; the legacy page reads the same copy. **The ledger entry for the legacy Market page dropped in this slice**: `MarketModal` and `PackDetailModal` were deleted and BOTH surfaces now render the two shared Radix dialogs in `components/v2/fleet/market-dialogs.tsx` — the pack page (security review, contents, README) and the sources panel. Two defects the migration exposed are fixed with it: `streamMarket` dropped the terminal `done` frame of a stream that closed without its blank line, so an install could report nothing at all; and the V2 dialog skin had lost `aria-modal` on the way from the hand-rolled `Modal.tsx` to Radix (Radix 1.3.1 writes only `aria-hidden` on the rest of the page), so the skin now sets it. Execution profiles is **V2-3e-2b** (O11), and it has landed: **V2-3e-2b SHIPPED: the Execution Profiles row is a census over a table of profiles, and its two forms are written once** (`components/v2/fleet/execution-profiles.tsx`) — six tiles (profiles · routed · selectable · supported · warnings · failures) above a profile table (profile · status · isolation · routing · checks) whose row opens its own details and its own checks, and a health section that leads with the problems and folds everything that passed behind one line. The 37-field backend form and the run policy are **two shared Radix dialogs** (`components/v2/fleet/execution-profile-dialogs.tsx`) that BOTH shells open, so the legacy page no longer carries a form at all; the rules and the types moved up to `lib/executionprofiles.ts` (R2), `features/execution-profiles/components/types.ts` is gone, and the two `@pin` lines in `payloadtypes.ratchet.test.ts` moved with them in the same slice. The reading, the drafts, the poll and the two saves are **one data machine** (`components/v2/fleet/use-execution-profile-config.ts`) both shells read through — the previous slice declined a shared hook and named the decision; this one takes the opposite decision because the duplicated `reload()` carried the same defect twice: the refs were written before the state updaters ran, so every draft read as touched and none ever refreshed. A fresh read now merges **per field**, so a Save only ever offers to write what the operator actually changed. The native `<select>` ceiling in `ds.v2.test.ts` drops from 7 to 6. The remaining Fleet surfaces — Skills, the rules under `roster/`, Agents, Roster, AgentDetail — ride in that order, biggest last; the open IA question (two nav rows or two tabs, and what the rail calls the section) is untouched by this slice. **V2-3e-3 SHIPPED: the Skills row is a census over a table of skills, and its author form is one dialog** (`components/v2/fleet/skills.tsx`) — six tiles (skills · active · shadow · draft · quarantined · idle) above a skill table (skill · status · owner · triggers · usage · risk) whose row opens its own details, the scanner's findings, the diff against the parent, the procedure body and the six actions; the Forge Workshop queue and the idle list are sections of their own above the table, and every window that truncates **says what it hid**. A skill the daemon sent without a status is no longer counted as a draft, and a status this console does not know is **named** rather than dropped, so the legacy bar's segments still add up. The author/revise form is ONE Radix dialog both shells open — the four folds inside a dialog that was already the fold are gone, which paid the page's `ds.v2` ledger entry. The rules and the types moved up to `lib/skills.ts` (R2), and the reading, the writes, the busy set and the per-library scan/diff memo are ONE data machine (`components/v2/fleet/use-skills.ts`) both shells read through. The remaining Fleet surfaces — the rules under `roster/`, Agents, Roster, AgentDetail — ride in that order, biggest last; the open IA question is untouched by this slice. **V2-3e-4 SHIPPED: the Fleet rules move up.** Six pure modules moved out of `features/agents` into `lib/` — `rosterfilters.ts`, `rosterguardians.ts`, `rosterpassports.ts` and `rosterremoval.ts` (from `components/roster/`), and `agentlive.ts` and `agentactivity.ts` (from `features/agents/lib/`, which is now gone) — because `components/` and `lib/` may not import a feature (R2) and a V2 Fleet surface could not have reached a single one of them where they lived. `Roster.tsx` keeps its barrel, so its sixteen consumers were not touched; only the source paths behind the re-exports changed. Three duplicated rules collapsed to one copy each: `agentNeedsRepair` (now in `lib/fleet.ts`, which the roster filter imports — the other direction would have built the cycle `fleet → rosterfilters → rosterguardians → fleet`), the removal plan (`lib/rosterremoval.ts` owns the named `AgentRemovalPlan`; `agentdetail/lifecycle.tsx`'s sixty-line second copy is deleted and replaced by a field-name adapter that repeats no rule) and the comma reader (`splitCsv` in `lib/agentshared.ts`; `capability.tsx`'s copy and `roster/form.tsx`'s `csvList` are deleted). A new two-toothed gate, `src/rosterrules.test.ts`, holds the three homes and forbids the two deleted names. Every pair that carries a behaviour difference was left exactly as it was and is listed, with line-level evidence, in the evidence document. **V2-3e-5 SHIPPED: the Agents row becomes the Directory, one table over the rules in `lib/`** (`components/v2/fleet/directory.tsx` + `components/v2/fleet/use-directory.ts`) — six tiles (everything · roster · running · armed · needs repair · inactive) above ONE table of every entity (agent/automation · state · triggers · model · next/last · issues · actions), with the entity's own details in the expanding row and its own quick actions inside them, a 60-row window that says how many rows it hid, and a roster pager that reports a page that failed. Two defects in the legacy **reading** stop here: a failed catalogue read drew a fleet with no workflows in it — indistinguishable from a fleet that has none — and a failed roster read drew "No agents yet" instead of an error; every read now carries its own failure, and the census is not drawn until the catalogue read has answered, because `buildFleet` always adds the three system engines and "is the fleet empty?" was never the right thing to gate a loading state on. The rules (`FLEET_RUN_LIMIT`, `FLEET_ROW_WINDOW`, `FLEET_ROSTER_PAGE_SIZE`, `FLEET_KIND_LABEL`, `FLEET_STATE_LABEL`, `FLEET_FILTER_LABELS`, `fleetEntityCanAct`, `wakeStateDescriptor`, the three ops passports) moved up to `lib/fleet.ts` (R2) and the legacy card imports the same copy, so `Fleet.tsx` lost 116 nonblank lines and `Fleet.test.tsx` is deleted — its three describes live beside the rules they hold. **The Live tab is not moved** (the Runs row already answers "what is executing now") and `nav.tsx` is untouched, so the open IA question is untouched too. 120 mutations over 3 files, asked of the same 8 gates, all caught with the expected assertion and run twice with byte-identical reports; lines 3,595 → 5,683 nonblank (+2,088), of which production code is **+975**. **V2-3e-6a SHIPPED: the Roster row is one TABLE and its two confirmations are ONE pair of dialogs** (`components/v2/fleet/roster.tsx` + `use-roster.ts` + the shared `roster-dialogs.tsx`) — the durable identities (identity · state · bound to · needs attention · actions) with the buckets as the filter row, the identity's own configuration and its soul in the expanding row, the guardian-noise roll-up and the graveyard band above it, and the nine writes; the retire and remove confirmations are one Radix implementation BOTH shells open, so the legacy page's two hand-rolled `role="dialog"` panels are gone and its `ds.v2` ledger entry dropped. Two defects in the legacy reading stop here: a failed `/api/skills`, `/api/board` or `/api/schedules` was answered with an empty list, and those three reads had no client-side cap at all while sharing one signal the next poll aborted — every read now carries its own failure AND its own timeout, and a failed read leaves the number it fed alone. The rules that were still inside the feature moved up to `lib/roster*.ts` (R2) — the row window, the bucket counts, the two shared-guardian roll-ups, the graveyard band, and the removal plan's input, default cascade and toggle items — and the legacy page reads the same copy. **The create/edit form is V2-3e-6b**, so the V2 row has no "New agent" and no "Edit"; the inline activity panel is not moved either (a row opens the identity page), and `nav.tsx` is untouched. 78 mutations over 8 files, asked of the same 7 gates, all caught and run twice with byte-identical reports; lines 5,264 → 7,954 nonblank (+2,690), of which production code is **+1,688**. The remaining Fleet surface — AgentDetail — rides last; the open IA question is untouched by this slice. **V2-3e-6b SHIPPED: the Roster form is ONE Radix dialog both shells open** (`components/v2/fleet/roster-form.tsx`) — "New agent" and an "Edit" on every V2 row, and the legacy page opens the same dialog, so `features/agents/components/roster/form.tsx` is deleted: the two legacy components that built the same thirty-field payload argument twice, the three derivations computed once for the preview and once again for the payload, and the hand-rolled `RosterModal` overlay with no focus trap, no Escape and no scroll lock. The rules live in `lib/rosterform.ts` (R2) — `rosterFormInput` is the one draft → argument mapping both shells save through, and the lifecycle answer is the daemon's own `AgentLifecycle` rather than a second shape. The task contract the operator is about to agree to is drawn outside every fold (the legacy form hid it inside "Tools, tasks & overrides"), only the two genuinely optional policy groups fold, and a closed fold is not in the DOM at all. The shared model picker takes an **additive** `allowChains`, off by default, so a `@chain` model can be chosen here without changing the composer or the Council's seat editor, and a chain hides the per-agent fallback field the daemon would ignore. 49 mutations over 5 files, asked of the same 10 gates, all caught and run three times with byte-identical reports; lines 6,122 → 7,491 nonblank (+1,369), of which production code is **+639** **V2-3e-7a SHIPPED: the AgentDetail surface RULES move up out of `features/`, and no UI changes** (`lib/agentdetailshared.ts` · `lib/agentdetailcapability.ts` · `lib/agentdetailcomms.ts` · `lib/agentdetaillifecycle.ts`) — the four pure-rule files a V2 surface may not reach through a feature (R2). `agentdetail/lifecycle.tsx` moved WHOLE and is deleted, because it imported no feature and no React to begin with; the other three were split, so `WorkflowToolAccessCard`, `CommsTab` and the eleven components plus the icon table stay where they are, and the `@pin`/`@own` paths and the `viewrows` ledger moved with the rules. A 44-rule one-home ledger holds the move (`agentdetailrules.test.ts`), 14 unit tests moved with their rules bodies unchanged, and `AgentDetail.test.tsx` went 66 → 52. 58 mutations over 4 files, asked of the same 13 gates: run A was a discovery run and is not the measurement (36 UNKNOWN, because the table named rules instead of test names, and 22 ESCAPED — twenty of them rules nothing held and two EQUIVALENT mutations the code cannot be broken by), 23 witnesses were written because of it, one unreachable guard was deleted so a refusal could be broken at all, and runs B and C caught all 58 with byte-identical reports. Lines 9,869 → 10,447 nonblank (+578, production **+103**); bundle 155 → 155 files, −50 B, reproduced byte for byte. The shell, the six tabs and the `#agent/<slug>` address were **V2-3e-7b**. **V2-3e-7b SHIPPED: the AgentDetail SHELL moves up** into `components/v2/fleet/agent-detail.tsx` + `use-agent-detail.ts`, and `features/agents/components/AgentDetail.tsx` becomes an **adapter** (965 → 217 nonblank) that fills the shell's six `renderPanel` slots — R2 forbids the V2 layer from importing a feature, so the six panels move one per slice (**7c … 7h**) and the adapter goes when the last slot closes. The shell owns the data: every panel is drawn from it and the tab badges fold from it, because a split where each panel read its own feed would be six shells that disagree about the counts. The strip is a Radix `Tabs` root, which pays the accessibility debt 7a filed — six `role="tab"` triggers, a `role="tabpanel"` per tab, `aria-controls`/`aria-labelledby`, arrow keys, Home/End, roving focus, and a panel that is not open is not in the DOM. `#agent/<slug>` needed no change: `App.tsx` renders `AgentPage` for both consoles. 76 mutations over 4 files, asked of the same 10 gates: run A was a discovery run and is not the measurement (44 CAUGHT, 6 UNKNOWN, 25 ESCAPED — one of them an EQUIVALENT mutation the code cannot be broken by), 25 witnesses were written because of it, and **the first comparable pair was wrong and is recorded**: the two reports disagreed on the ORDER of the failing tests, and a RED gate sat in the `Hits` column of all 76 rows of both, because the shell's own test had declared a hand-written copy of the daemon's journal row and `viewrows.ratchet.test.ts` is one of the ten gates. Both were fixed, the sort was probed — and the probe's first run caught a harness crash — and runs B and C caught all 76 twice with byte-identical reports. Lines 8,297 → 9,498 nonblank (+1,201, production **+389**); bundle 155 → 155 files, +3,142 B, reproduced byte for byte. The open IA question is untouched. **V2-3e-7c SHIPPED: the Model panel moves up and becomes READ-ONLY** (`components/v2/fleet/agent-model-panel.tsx`) — it explains the route (the primary model or `(daemon default)`, what a named chain expands to from the daemon's registry, the per-agent fallbacks in order and not under a chain, the task type, the global task chain) and the routing (the pressure badge, the hop count, the hops capped at thirty with each reason clipped at eighty characters and the full text in `title`), and hands off to `chains` / `routing`. The editor is **deleted because there were two of them**: 7b's header card and this panel both wrote `/api/agents/edit`, and the panel cleared the per-agent fallbacks when the model became a named chain while the shell's `saveModel` kept them — so the rule moved to the ONE writer, and the capability the panel alone had (reset to the daemon default) moved to the header card through an **additive** `allowDefault` on the shared V2 `ModelPicker`, off by default so the composer and the seat editor do not change. `OpenPanelTab = Exclude<DetailTab, "model">` makes the closed slot the compiler's answer, and `DetailRow` is the new V2 primitive the remaining five panels will use. 55 mutations over 5 files, asked of the same 13 gates: runs B and C caught all 55 with byte-identical reports (SHA-256 `E6CC81…7793`), and three residue scans found no residue. Lines 10,594 → 11,078 nonblank (+484, production **+31**); bundle 155 → 155 files, −317 B, reproduced byte for byte. The one local e2e failure (`v2-council.spec.ts:199`, the seat editor's picker not closing on Escape, filed in 7b) was chased as a regression and **shown to be a flake**: the same binary passed and failed. **V2-3e-7d SHIPPED: the Overview panel moves up and the nested-control debt is PAID** (`components/v2/fleet/agent-overview-panel.tsx`) — the graveyard band, the failure/unhealthy headline with its two hand-offs (the run's row on `activity`, the tab), the trigger band, the two budget meters, the two attention strips (escalation → the latest incident's ROOT, repair → `diag`), the operational queue in the shared tone, the identity card (`DetailRow`), `Advanced → Lifecycle intervention` as a borrowed slot (`AgentDetailPanelSlots.lifecycle`) and the roster hand-off. The debt 7a FILED — a `role="button"` span inside a `<button>`, twice — is paid by SIBLINGS: both strips are containers with real buttons, so `ds.v2.test.ts`'s interactive-role rule could finally name `button`, and a `<button>`-inside-`<button>` is never rendered to begin with. `BudgetBar` and `OperationalTaskList` are DELETED rather than moved (their only caller was this panel: the rule follows the caller up, the widget belongs to it) and `TaskGroup`'s `compact` prop with them; `TriggerChip` moves the other way, WHOLE with `TRIGGER_ICON`, to `components/ui/v2/trigger-chip.tsx` (three importers, one gate). The one behaviour change is a fix: `taskGroupSummary` trimmed the status and `taskStatusTone` did not, so a task stored as `" blocked "` was counted as blocked and painted as a plain todo; both fold through one `taskStatusWord`, the tone is a NAME now, and the legacy board maps it through its own `LEGACY_TASK_TONE`. 56 mutations over 6 files, asked of the same 14 gates: runs B and C are byte-identical (SHA-256 `EA2EFA5A2687ABC125C0D560761795610D855961DAE494246E779CD45011B6C2`, 20,202 bytes, **0 of 56 lines differing**), and three residue scans found no residue. Lines 6,450 → 7,319 nonblank over the thirty-four files measured (+869, of which production code is **+266**); bundle 155 → 155 files, 2,944,049 → 2,944,378 bytes (+329), and a second build reproduces all 155 byte for byte. **V2-3e-7e SHIPPED: the Mind panel moves up and the native `<select>` debt is PAID** (`components/v2/fleet/agent-mind-panel.tsx`) — four facets as ONE Radix root (`soul · memory · skills · files`), the soul block with its twelve-line fold, the standing instructions, the durable board split by scope (every-cycle / total, the retired row not drawn, the shared summary and the shared tone NAME), the composer, `LifecycleContract` — a profile EDIT through `/api/agents/edit`, with no confirmation and no impact refetch, which is why it rides this slice and the intervention stays borrowed — the execution-isolation picker, the two tool policy lists, the applied overrides with their verdict, the fact rows and five hand-offs (roster · memory · skills · promote · share). The debt: the tab drew a native `<select>` for the isolation profile (7a filed it; `ds.v2.test.ts` counted 6), and it is the shared Radix `Select` now, so the count is **5** — the daemon's `""` travels as `__tool-defaults` and maps back, and the `aria-label` and the four option words are unchanged. The four widgets whose ONLY caller was this tab moved up as its private components (`MindTaskList`, `MindPolicy`, `LifecycleContract`, `MindOverrides`) rather than to a shared home, and `agentdetail/tasks.tsx` is deleted with them; `Row` lost its last caller to the move and `knip` caught it. The three lists are files of their own over one shared `MindLoadMore`, the opposite rule and for the same reason: a rule with two callers gets a home. The one behaviour change is a fix: the skills list coloured a status with the RUN-status rule, so `quarantined` and `active` were the same grey word; it reads `skillStatusTone` from `lib/skills.ts` now. 60 mutations over 6 files, asked of the same 14 gates: runs B and C are byte-identical (SHA-256 `E3411FAD5D170931DFBFB244DA2F44431A196737052C13A7012E732A2757CF14`, 17,552 bytes, **0 of 60 lines differing**), and two residue scans found no residue. Lines 5,620 → 6,749 nonblank over the twenty-one files touched (+1,129, of which production code is **+178**), and the eleven files this slice did not touch are 4,706 → 4,706; bundle 155 → 156 files, 2,944,378 → 2,947,644 bytes (+3,266), and a second build reproduces all 156 byte for byte. **V2-3e-7f SHIPPED: the Wiring tab moves up — TWO files' worth of surface in one slice** (`components/v2/fleet/agent-wiring-panel.tsx`, `agent-wiring-comms.tsx`, `agent-wiring-probes.tsx`): the trigger band, the three mailbox wake subjects with the daemon's two refusals, the schedule bindings with their dry-run forecast, the standing orders with their firing history, and the mailbox with its four counts, both composers, priority band, 60-row window, reply/ack pair and causality lineage. `agentdetail/TriggersTab.tsx` and `agentdetail/comms.tsx` are deleted and `OpenPanelTab` is down to two (`activity · diag`). The two reads the tab made became probes in one file, and a failed forecast says there is nothing to show rather than turning an armed binding red. 69 mutations over 4 files, asked of the same 15 gates: runs B and C are byte-identical (SHA-256 `F1A6F887FD845D07CDBF6FEF720420F0AC2288184F0839538D37957372048880`, 19,146 bytes, 0 of 69 lines differing), and two residue scans found no residue. Lines 1,768 → 1,894 nonblank production (+126) and 1,256 → 1,833 tests (+577) over the eleven files touched, with the eleven untouched files at 3,760 → 3,760; bundle 156 → 156 files, 2,947,644 → 2,949,821 bytes (+2,177), and a second build reproduces all 156 byte for byte. **V2-3e-7g SHIPPED: the Diagnostics tab moves up — one tab, FOUR files' worth of surface in one slice** (`components/v2/fleet/agent-diag-panel.tsx`, `agent-diag-capability.tsx`): the calm health line, the three folds as one Radix `Accordion` (a closed fold is not in the DOM any more), the repair command centre with its governed repair request, the posture tiles, the runtime-policy overlay, the last failed run, the three evidence lists and the self-repair workbench; and the capability control with its policy form, four presets, effective tool-access table and config-center access table. `agentdetail/DiagTab.tsx`, `CapabilityPanel.tsx`, `capability.tsx` and `shared.tsx` are deleted and `OpenPanelTab` is down to one (`activity`). `AgentRepair` stays in `components/` — the incident page renders it too — and the four `shared.tsx` helpers are re-drawn on the V2 primitives. 116 mutations over 3 files, asked of the same 7 gates: runs B and C are byte-identical (SHA-256 `C89072FC7F0291D3597A16C482E568CC9D6BA2B72E542757DA244D70E4BBF265`, 45,362 bytes, 0 of 116 lines differing), and two residue scans found no residue. Lines 2,188 → 2,193 nonblank production (+5) and 3,267 → 4,742 tests (+1,475) over the twelve files touched, with the eleven untouched files at 3,482 → 3,482; bundle 156 → 156 files, 2,949,821 → 2,947,098 bytes (−2,723), and a second build reproduces all 156 byte for byte. **V2-3e-7h SHIPPED: the Activity tab moves up — the sixth and LAST panel, and the shell now draws all six** (`components/v2/fleet/agent-activity-panel.tsx`): the summary band, three views as one Radix `ViewTabs` root, the focused-run panel and the inline run detail, the live log tail. `features/agents/components/AgentActivity.tsx` and its test are deleted, `OpenPanelTab` and the `renderPanel` slot are gone, the feed is borrowed from `useEvents` rather than moved, the hand-rolled strip is a Radix `ViewTabs` root and a clickable row is a real `<button aria-expanded>`. 120 mutations over 4 files, asked of the same 7 gates: runs B and C are byte-identical (SHA-256 `E7C6FD37AD5A7538DCD0C716E533A1591497AF9C0B2F538E8822A57B30A857F6`, 63,841 bytes, 0 of 120 lines differing), and two residue scans found no residue. Lines 3,083 → 3,175 nonblank production (+92) and 995 → 1,696 tests (+701) over the nine files touched, with the fifteen untouched files at 5,492 → 5,492; bundle 156 → 156 files, 2,947,098 → 2,947,220 bytes (+122), and a second build reproduces all 156 byte for byte. The next slice is not another panel: V2-3e has no panel left, and the next surface is **V2-3f**. |
| **V2-3f** | **Knowledge** — Memory, World, Data, Thinking Partners | medium | flag off | **V2-3f-1 SHIPPED: the Thinking Partners** (`components/v2/knowledge/{research,analyst,reflect}.tsx`) — the first slice of the section. Research, Analyst and Reflect are on the V2 layer behind the flag: `Page` + the "Thinking partner" badge, `boundedCount` on the research counts, a Radix `Select` for the journal kind, `LoadingState`/`EmptyState`/`ErrorState` with retries, and Reflect reporting each failed read on its own state (the legacy one was dead). The rules and the daemon-row views moved UP to `lib/knowledge.ts` (R2) so BOTH shells read the same copy, the legacy pages stay for the legacy console, and the three `payloadtypes` pins became two. 197 mutations over 8 files, asked of the same 9 gates: runs B and C are byte-identical (SHA-256 `544E3CFDEAB8919EFF11EE621414617FB7406DD22F018AFF0992C08F36D9CB68`, 80,474 bytes, 0 of 197 lines differing), and two residue scans found no residue. Lines 1,814 → 2,939 nonblank production (+1,125) and 1,212 → 2,305 tests (+1,093) over the twelve files touched, with the five untouched files at 1,294 → 1,294; bundle 156 → 160 files, 2,947,220 → 2,969,260 bytes (+22,040), and a second build reproduces all 160 byte for byte. **V2-3f-2 SHIPPED: World** (`components/v2/knowledge/world.tsx`, `world-dialogs.tsx`) — the world model on the V2 layer behind the flag: entity and relation `Table`s with captions, a kind `Breakdown` as FilterChips, a search over four-plus entities with a shown/total count, a 60-row window with Load-more, the operations log on the real daemon fields over the cursor pager, and `LoadingState` / `ErrorState` + retry for the read. The three write forms (`WorldAddDialog`, `WorldRelateDialog`, `WorldEditDialog`) are written ONCE as Radix dialogs and opened by BOTH the V2 surface and the legacy page; the legacy `WorldModal` / `WorldChipPicker` and `components/types.ts` are gone. The rules and the wire views moved up to `lib/world.ts` (R2). 243 mutations over 5 files, asked of the same 8 gates: runs B and C are byte-identical (SHA-256 `2762BFD2B8851FB6AA63D152BDABAE8AD20299A98F363BE0D0DE3EAC9871503F`, 127,306 bytes, 0 of 243 lines differing), and two residue scans found no residue. Lines 1,788 → 2,703 nonblank production (+915) and 725 → 2,144 tests (+1,419) over the eleven files touched, with the three untouched files at 1,658 → 1,658; bundle 160 → 162 files, 2,969,260 → 2,982,196 bytes (+12,936), and a second build reproduces all 162 byte for byte. **V2-3f-3 SHIPPED: Data** (`components/v2/knowledge/data.tsx`, `data-dialogs.tsx`) — the Data Lake on the V2 layer behind the flag: a collection rail of real buttons, a records `Table` with a caption and real headers, the seven bespoke views (expense, tasks, calendar, habits, notes, bookmarks, contacts), a debounced search, the writer `FilterChips`, a 60-row window with Load-more, and `LoadingState` / `EmptyState` / `ErrorState` + retry for both reads. The record editor is written ONCE as a Radix dialog and opened by BOTH the V2 surface and the legacy page; the legacy hand-rolled `role="dialog"` `RecordEditor` is gone and the page's `ds.v2` ledger entry dropped with it. The rules and the wire views moved up to `lib/data.ts` (R2) and the date keys to `lib/datalakedate.ts` (moved out of the feature; `features/data/lib/` is gone). 230 mutations over 6 files, asked of the same 9 gates: runs B and C are byte-identical (SHA-256 2836E8BA1C85DCD527B19C73368416F1CA40F73BDB9EED721B7095E435E8A1A9, 140,547 bytes, 0 of 230 lines differing), and two residue scans found no residue. Lines 1,952 → 3,038 nonblank production (+1,086) and 1,768 → 3,115 tests (+1,347) over the thirteen files touched, with the two untouched files at 1,060 → 1,060; bundle 162 → 164 files, 2,982,196 → 3,001,182 bytes (+18,986), and a second build reproduces all 164 byte for byte. **V2-3f-4 SHIPPED: Artifacts** (`components/v2/knowledge/artifacts.tsx`, `artifacts-viewer.tsx`, `artifacts-workspace.tsx`) — the artifact gallery on the V2 layer behind the flag: a two-mode `ToggleGroup` (gallery / file manager), a `FilterChips` row with live counts, a search over name/caption/source/sender, the run-outputs toggle, a 60-card window with Load-more, and `LoadingState` / `EmptyState` / `ErrorState` + retry; the preview dialog and the 3-pane file manager are written ONCE as shared V2 pieces and opened by BOTH shells, and the rules moved up to `lib/artifacts.ts` (R2). 267 mutations over 6 files, asked of the same 10 gates: runs B and C are byte-identical (SHA-256 FE208F5B44D5FAB8795E5CFDDABEDF1C98F316F1D5D1DC3C1D2821CF9A39E845, 153,045 bytes, 0 of 267 lines differing), and two residue scans found no residue. Lines 2,349 → 2,885 nonblank production (+536) and 83 → 1,450 tests (+1,367) over the ten files touched, with the five untouched files at 1,892 → 1,892; bundle 164 → 165 files, 3,001,182 → 3,009,147 bytes (+7,965), and a second build reproduces all 165 byte for byte. **V2-3f-5 SHIPPED: Memory** (`components/v2/knowledge/memory.tsx`, `memory-dialogs.tsx`) — the memory browser on the V2 layer behind the flag: the cursor pager's pages with a search and scope `FilterChips` over what is loaded, the Operator Profile card with Rebuild, the four Hygiene `StatTile`s, the type breakdown, select-all and the bulk-forget toolbar, per-record promote/revise/forget, the write history on V2 primitives, and `LoadingState` / `EmptyState` / `ErrorState` + retry; the teach and revise dialogs are written ONCE as shared V2 Radix dialogs and opened by BOTH shells, the legacy `MemoryModal` is gone and the `ds.v2` ledger entry is paid, and the rules moved up to `lib/memory.ts` (R2). 270 mutations over 5 files, asked of the same 10 gates: runs B and C are byte-identical (SHA-256 8904BC5178D51EE5EA0E28EB28F0B569091A36A6FE03B13400222CE52353FDB5, 102,333 bytes, 0 of 270 lines differing), and two residue scans found no residue. Lines 2,069 → 3,352 nonblank production (+1,283) and 1,212 → 2,506 tests (+1,294) over the ten files this slice touched, with the two untouched files at 1,118 → 1,118; bundle 165 → 167 files, 3,009,147 → 3,027,534 bytes (+18,387), and a second build reproduces all 167 byte for byte. |
| **V2-3g** | **Connect** — Providers, Routing, Channels, Integrations | low | flag off | **V2-3g-1 SHIPPED: Models & Keys** (`components/v2/connect/models.tsx`, `models-dialogs.tsx`) — the first slice of the section: the catalog as a provider Table (keyed first, key badge, model count) whose row expands into the keyring (`KeyListItem`, add / activate / remove through the shared hook) and a nested model Table (context, price per Mtok, tools / reasoning badges), a search over model names that forces matching providers open, the shared ChatGPT sign-in card, and the Add-key form written once as a Radix dialog in `components/v2/connect/models-dialogs.tsx` and opened by BOTH shells; the legacy `ModelsModal` is gone, and the rules moved up to `lib/models.ts` (R2). 126 mutations over 5 files, asked of the same 10 gates: runs B and C are byte-identical (SHA-256 `2146F5CA9D24A1775313246488C3B928796AA7558AD08A56202EE7C83CB56046`, 51,314 bytes, **0 of 126 lines differing**), and two residue scans found no residue. Lines 1,861 → 2,605 nonblank production (+744) and 1,565 → 2,555 tests (+990) over the eleven files this slice touched, with the three untouched files at 1,018 → 1,018; bundle 167 → 170 files, 3,027,534 → 3,038,225 bytes (+10,691), and a second build reproduces all 170 byte for byte. **V2-3g-2 SHIPPED: Routing (Fallback Chains)** (`components/v2/connect/chains.tsx`, `chains-dialogs.tsx`) — the second slice of the section: every chain as a section (default badge, model count, agent/task usage badges), the ladder as a Table (primary first, health badges, move/remove), the empty-chain and health warnings, the dangling-reference notice, the shared V2 ModelPicker (runnable models only, no chain-of-chains), the three states with a retry, Save/Reload, and the rename/delete asks written once as Radix dialogs in `components/v2/connect/chains-dialogs.tsx` and opened by BOTH shells (the legacy `prompt()`/`confirm()` pair is gone); the rules moved up to `lib/chains.ts` (R2). 167 mutations over 5 files, asked of the same 10 gates: runs B and C are byte-identical (SHA-256 `C69E2E62CC73D1BE8B944C26BB161C3D605D6A7E681114863B8C33739E9BEAB5`, 75,544 bytes, **0 of 167 lines differing**), and two residue scans found no residue. Lines 1,509 → 2,445 nonblank production (+936) and 1,297 → 2,411 tests (+1,114) over the ten files this slice touched, with the five untouched files at 2,061 → 2,061; bundle 170 → 172 files, 3,038,225 → 3,050,401 bytes (+12,176), and a second build reproduces all 172 byte for byte. **V2-3g-3 SHIPPED: Channels** (`components/v2/connect/channels.tsx`, `channels-dialogs.tsx`) — the third slice of the section: the census as the page subtitle, the start-here chips for the five popular channels on a fresh install, the grid as a list of sections ordered live → configured → popular → alphabetical (status and roundtrip badges, account count, description, transport, direction, media chips, docs link, Manage/Connect), the inline account manager (edit, remove with confirm, test send, Add account), the connect form written once as the shared Radix dialog in `components/v2/connect/channels-dialogs.tsx` (fields, slug validation, setup steps, OAuth panel with its poll, gateway QR/probe panel) and opened by BOTH shells (the legacy hand-rolled `ChannelModal` is gone), the three states with a retry, and the delivery log section with its pager, Load 50 more, end marker and more-error line; the rules moved up to `lib/channels.ts` (R2) and `features/channels/components/types.ts` is gone. 216 mutations over 5 files, asked of the same 10 gates: runs B and C are byte-identical (SHA-256 `87AE4F1A1E7057E6928BF18CF680359908B5D9DEEFC862C2FED6DC6D366F56A8`, 123,429 bytes, **0 of 216 lines differing**), and two residue scans found no residue. Lines 1,832 → 2,978 nonblank production (+1,146) and 2,394 → 4,386 tests (+1,992) over the 14 files this slice touched, with the 4 untouched files at 1,871 → 1,871; bundle 172 → 174 files, 3,050,401 → 3,062,491 bytes (+12,090), and a second build reproduces all 174 byte for byte. **V2-3g-4 SHIPPED: Integrations** (`components/v2/connect/mcp.tsx`, `mcp-dialogs.tsx`, `acp.tsx`, `connections.tsx`) — the last slice of the section, moving three rows in one PR: MCP is a server table (state badges, transport badge, launch line, expanding details row, attach/detach/enable/remove with confirms and toasts) beside the preset catalogue (category chips, search, added/remote badges, Use prefill) with the register form written once as the shared Radix dialog `mcp-dialogs.tsx` and opened by BOTH shells (the legacy hand-rolled `McpModal` and inline `NewServerForm` are gone); ACP is the read-only inventory with three stat tiles, agent cards (default star, state badge, version, copyable launch/install command, usage line, docs link) and the host disclosure; Connections is a two-tab surface (Status over the four reads with an ErrorState and a retry, Provider Keys with the keyless connect, the keyed rows using the V2 Combobox and Checkbox and the custom-provider card); all three draw LoadingState / EmptyState / ErrorState with a retry; the rules moved up to `lib/mcp.ts` and `lib/connections.ts` and into `lib/acp.ts` (R2), `features/mcp/components/types.ts` is deleted, no native `<select>` was added. 190 mutations over 11 files, asked of the same 14 gates: runs B and C are byte-identical (SHA-256 `EE68C254492DFEDFAE4E0A9DE08436F77BBEDFF6B810333630025532EF1BE671`, 78,391 bytes, **0 of 190 lines differing**), and two residue scans found no residue. Lines production 2,836 → 5,278 nonblank (+2,442) and 1,626 → 3,798 tests (+2,172) over the 21 files this slice touched, with the 4 untouched files at 2,294 → 2,294; bundle 174 → 181 files, 3,062,491 → 3,096,302 bytes (+33,811), and a second build reproduces all 181 byte for byte. |
| **V2-3h** | **Admin** — Setup, Config, Backups | low | flag off **V2-3h SHIPPED: Admin** (`components/v2/admin/setup.tsx`, `configcenter.tsx`, `configcenter-field.tsx`, `configcenter-dialogs.tsx`, `backup.tsx`, `backup-dialogs.tsx`) — the last slice of the console, moving three rows in one PR: Setup is the six-step wizard (Catalog, Access, Provider, Model, Routing, Telegram) with Back, Skip in overlay mode and the closing card, the ranked provider list with keyed/local badges and search, Sync when the catalog is empty, the optional console password with its pair check, the key screen (Use blocked by the blank-key check, a stored credential reused without asking again, a keyless/local provider finished without claiming a key was saved), the primary model, the routing modes with task chips and fallback ladder and the two Telegram account bodies; Config Center is the grouped, searchable schema editor with reload boundaries, the provenance badge, the quick deck, the field row and both dialogs written once as shared Radix dialogs and opened by BOTH shells, the Agent Runtime Config panel and the effective-configuration accordion; Backups is the checkpoint table with the Run ID filter, the Kind Select, the already-restored guard and the restore dialog written once as a shared Radix dialog; all three draw LoadingState / ErrorState with a retry and EmptyState where a list can be empty; the rules moved up to `lib/setup.ts`, `lib/configcenter.ts` and `lib/backup.ts` (R2), `features/setup/lib/setup.ts` and `components/configcenter/types.ts` are deleted, the Config Center ledger entry is paid and components/v2/admin/ joins the MIGRATED list. 204 mutations over 13 files, asked of the same 13 gates: runs B and C are byte-identical (SHA-256 `9100BA2EE53928E6D13262D8BB98B3BF4490A627D7181A592E91FF790E63EEF4`, 72,300 bytes, **0 of 204 lines differing**), and two residue scans found no residue. Lines production 3,466 → 6,177 nonblank (+2,711) and 2,028 → 4,877 tests (+2,849) over the 26 files this slice touched, with the 3 untouched files at 1,811 → 1,811; bundle 181 → 186 files, 3,096,302 → 3,139,247 bytes (+42,945), and a second build reproduces all 186 byte for byte. |
| **V2-4** | **the cut** — delete the old `components/ui/`, the old shell, the dead views. One bundle rebuild. | high — irreversible | **git revert** (the old tree is in history) **V2-4 SHIPPED: the cut** — the legacy console is deleted (158 files: 99 production, 59 tests: the old `components/ui/` primitives, the old shell, the legacy views and their tests), the `?v2=1` flag is gone, and `src/App.tsx` is the single shell dispatching every view straight to its V2 surface. `src/nav.tsx` is data only (8 sections, 28 rows, 37 views; the Voice row folds into Chat where `#voice` opens Chat in voice mode); `components/feedback.tsx` holds the Radix Dialog provider, `components/ui/` holds only `ui/v2/` (17 primitives; `Disclosure` and `Input` added, `Table` gained a positioned horizontal scroll frame), and the ds.v2/tokens.v2 ledgers are empty. 31 mutations over 14 files, asked of the same 20 gates: runs B and C are byte-identical (SHA-256 `8CDEDD768E3F3161FB3CB918CDA24141BC6E3BC2473258F8704C60E6AB9614E6`, 7,083 bytes, **0 of 31 lines differing**), and two residue scans found no residue. Lines: production 104,621 → 82,518 nonblank (**−22,103**) and tests 62,941 → 52,147 (**−10,794**) over the whole `frontend/src` tree — 158 files deleted (99 production, 59 tests), 136 modified, 7 added. Bundle: 186 → 108 files, 3,139,247 → 2,615,072 bytes (−524,175), the largest additions assets/rosterremoval.js +18,279, assets/fleet.js +14,323, assets/configcenter-field.js +12,072 and the largest shrinks assets/AgentDetail.js −141,079, assets/roster-form.js −54,607, assets/Chat.js −46,610, assets/Roster.js −33,798, assets/Agents.js −31,819, assets/workflow-create.js −30,990, assets/schedule-form.js −28,115, assets/mcp-dialogs.js −20,670; a second build reproduces all 108 byte for byte. |

**The order is chosen by blast radius, not by importance.** The busy, live, data-carrying surfaces
(Talk, Observe, Automate) go first, while the flag makes every one of them revertible. The **cut**
is last and alone, because it is the only irreversible step.

**V2-4 was approved explicitly and has shipped** — it deleted the legacy console
(158 files: 99 production, 59 tests: 22,103 production and 10,794 test nonblank
lines). V2-3a..h showed what the new code cost; the V2 console is the one console.

---

## 7. The open decisions (not settled by this document)

| # | Decision | Recommendation | Decided when |
|---|---|---|---|
| **O1** | Does the shell ship **dark-first** or **light-first**? | **DECIDED: dark-first** (today's default) — the cockpit is the product's face. Both themes are held to the same gate either way | V2-1 ✅ |
| **O2** | Does the **command palette search entities** (runs, agents, channels) or only views and actions? | **DECIDED: entities.** The console already answers with entity groups — "Open agent" (every roster agent, M967) and "Open run" (the eight most recent runs) — and the V2 palette keeps and extends them. Channels and workflows join when their surfaces migrate (V2-3g, V2-3c) | V2-2 ✅ |
| **O3** | Is the **floating chat peek** a docked bottom-right panel or a centred overlay? | **DECIDED: docked** — as a COLUMN, not a floating box: the peek sits beside the content and the content NARROWS when it opens, so it never covers what the operator is reading. The panel is a non-modal Radix Dialog (`modal={false}`), so Escape, the focus restore and the dialog semantics still come from the primitive — but it does not trap the focus and does not dim the console | V2-3a ✅ |
| **O4** | Does the **Timeline** view replace the Live Stream, or sit beside it? | **DECIDED: beside it** — the Live Stream is the raw diagnostic and stays raw (it keeps its own row, its own `feed` id and every event with its payload). The Timeline is a SECOND reading of the same events: grouped into runs, named after what each run was for, and read in the order they happened. The Live Stream is the answer to "what raw thing did the daemon just do"; the Timeline is the answer to "what happened to that run". | V2-3b ✅ |
| **O5** | Is the **`timeline` view id** a good permanent address, or should it be `activity`? (`activity` was retired in 2026-10-01 and is aliased to `runs`) | **DECIDED: `timeline`** — a fresh id for a fresh surface, so the retired `activity` keeps its meaning (it stays an alias for `runs`). The id is permanent, bookmarkable and deep-linkable from day one. | V2-3b ✅ |
| **O6** | Do the **7 native `<select>`s** become Radix Select, or a `Field`-wrapped native select? | **DECIDED: Radix Select** — a native select cannot show a validation message next to it. `components/ui/v2/select.tsx` ships it; the 7 call sites migrate in V2-3 | V2-1 ✅ |
| **O7** | Is the bundle still **committed to git**? | **yes** — `go:embed` needs it and CI proves it in sync. D7 is a cost, not a defect to fix | never (unless the deploy pipeline changes) |
| **O8** | Is a run's detail a **new view id**, or a **hash prefix** under the Runs row? | **DECIDED: a hash prefix** — `#runs/<correlation_id>`, the same shape as `#agent/<slug>` and `#incident/<id>`. A run is a **thing** the operator looks at, not a destination they navigate to: the Runs row keeps one view (`runs`), the nav surface count does not move, and the ⌘K palette does not grow an entry that needs a run id to mean anything. The address space gains exactly one new shape — the runs row's own detail address | V2-3b2 ✅ |
| **O9** | How is the **Automate** section cut into slices — and what happens to the **Workflows canvas**? | **DECIDED: six slices, and the canvas goes last.** The section is ~5,960 lines (Workflows 1,471 · Schedules 1,462 · Standing 1,030 · Autonomy 833), which is more than one reviewable PR, so it is cut **by surface**: the Schedules list, the Schedules form, Standing, Autonomy, the Workflows list, and the Workflows canvas. The **canvas rides last** — it is the most interactive surface in the section (the node editor's `toFlow`/`fromFlow` round trip, drag and connect, and the node panel), and a mistake in it should not land in the same PR as a mistake in a list. A canvas failure and a list failure are different failures, and a slice that carries both cannot be reviewed for either. The **Schedules list and its form are separate slices** because a form is not a field on a list | V2-3c ✅ |
| **O10** | How is the **Govern** section cut into slices — and where does the **approvals bell** go? | **DECIDED: four slices, by surface, and the bell rides with Approvals.** The section is **2,488** nonblank lines (Policy 777 · Council 545 · Overseer 533 · the council store 309 · Approvals 183 · ApprovalsBell 141), which is more than one reviewable PR, and its four surfaces fail in four different ways: **Approvals** is a *decision* surface (a wrong row grants a real action), **Policy** is a *form* surface (an edict level or a deny rule written wrongly is a permission written wrongly), **Overseer** is a *read* surface whose only writes retire and revive durable agents, and **Council** is *app state* (the council store is a live store that the `payloadtypes` ratchet pins by path). A slice that carries a decision and a store cannot be reviewed for either, and Council rides last for that reason. The **bell rides with Approvals** rather than with the shell: it is the only approvals surface visible from every view, so migrating the page and leaving the bell would leave the section half-migrated — and the bell is a widget **both** shells render, so it is the one place where "one implementation, two surfaces" is a law and not a preference | V2-3d ✅ |
| **O11** | How is the **Capabilities** part of Fleet cut — `market` and `execution-profiles` together, or apart? | **DECIDED: two slices — V2-3e-2a Market and V2-3e-2b Execution profiles.** The two rows are 896 and 1,177 nonblank lines, so together they are more than one reviewable PR (the O9/O10 rule). They also fail in different ways: **Market** is a *catalogue* surface whose writes install and uninstall capability packs on the daemon (a wrong row installs the wrong pack), and it carries the section's only **hand-rolled-dialog ledger debt** — two dialogs that both shells must end up rendering; **Execution profiles** is a *form* surface whose writes decide which profile an agent runs under, and it carries two `payloadtypes` ratchet pins that move when its types move up to `lib/`. A slice that carries a catalogue and a form cannot be reviewed for either | V2-3e-2 ✅ |
| **O12** | How is the **Knowledge** section cut into slices — and which surface rides last? | **DECIDED: five slices, by surface, and Memory rides last.** **V2-3f-1** moved the **Thinking Partners** first (`research`, `analyst`, `reflect`): three small read/ask surfaces over `/api/journal`, `/api/memory/audit` and `/api/research/ask`, with no writes, so the shared rule layer (`lib/knowledge.ts`) and the V2 state primitives could settle before any write surface opened; it is the only part of the section whose rules three legacy pages had already duplicated. **V2-3f-2 World**, **V2-3f-3 Data**, **V2-3f-4 Artifacts** and **V2-3f-5 Memory** follow in that order — Memory rides last because it is the only surface that writes (teach/revise/forget/prune/tidy/clean/promote/supersede/bulk_forget) and carries the cursor pager, so a wrong slice there mutates durable memory | V2-3f-5 ✅ |

---

## 8. What "V2 is done" looks like — measurable

| Metric | Today (measured) | V2 target | Gate |
|---|---|---|---|
| Radix primitives in use | **2** | **≥ 20** | G2 |
| Hand-written `role="dialog"` outside `components/ui/` | **26** | **0** | G2 |
| Hand-positioned dropdown panels | **32** | **0** | G2 |
| Native `<select>` | **7** | **0** | G6 |
| `<input>` without a `<Field>` | (no field primitive to measure) | **0** of 108+ | G5 |
| Native `<table>` outside `DataTable` | **7** | **0** | G6 |
| Raw `oklch()`/hex in a `.tsx` | **28** (16 `oklch()` + 12 `#hex`, in 3 files) | **0** | G3 |
| Token tiers | 1 (flat) | 3 | G3 |
| Contrast failures, light + dark | **9 of 26 pairs** (7 light · 2 dark) | **0** | G4 |
| Views | **36** | **37** (`timeline` added) | G8 |
| Sections / rows | 8 / 27 | 8 / **26** (Fleet merges two rows into one) | G7 |
| View ids broken | — | **0** | G8, G10 |
| View ids that resolve to a live surface | 36 + 25 retired + 3 aliases | **all of them** | G8 |
| E2E views mounting against a live daemon | **36** | **37**, no console errors | G10 |
| Old `components/ui/` files remaining | 15 | **0** | the cut (V2-4) |
| Bundle in sync | ✅ | ✅ | G12 |

**Measured on the V2-4 tree (2026-11-29):** hand-written `role="dialog"` outside
`components/ui/` = **0**; native `<select>` = **0**; raw `oklch()`/hex in a
production `.tsx` = **0**; old `components/ui/` files = **0** (the directory holds
only `ui/v2/`); 37 views over 8 sections / 28 rows; `ds.v2`'s ledger and
`tokens.v2`'s ledger are both empty; the bundle is in sync. Evidence:
[../architecture/412-v2-4-the-cut-evidence.md](../architecture/412-v2-4-the-cut-evidence.md).

**Measured on the V2-5a tree (2026-12-22):** the retained surfaces and
`lib/tone.ts` speak the V2 vocabulary — 508 legacy literals over 29 files
(501 utility tokens, 3 dead classes, 4 `var(--…)`) → **0**, and the gate
walks the 29 retired surfaces. Still ahead: 222 legacy utilities in five
`features/` files (V2-5b) and the nine flat token declarations in `index.css`
(V2-5c). Evidence:
[../architecture/413-v2-5a-the-shared-vocabulary-evidence.md](../architecture/413-v2-5a-the-shared-vocabulary-evidence.md).

---

## 9. How to re-measure this document

| Number | Command |
|---|---|
| files / lines | `Get-ChildItem frontend/src -Recurse -Include *.tsx,*.ts` → count; `Get-Content … .Count` summed |
| nav surface | `frontend/src/nav.tsx` → `NAV_GROUPS`; asserted by `frontend/src/nav.test.ts` |
| Radix adoption | `grep '@radix-ui/' frontend/src` → 2 hits today |
| hand-rolled dialogs | production `.tsx` → count of `role="dialog"` |
| dropdown panels | production `.tsx` → count of `absolute top-/left-/right-/bottom-` |
| native select / table | production `.tsx` → `<select` / `<table` |
| inputs / labels / buttons | production `.tsx` → `<input` / `<label` / `<button` |
| API call sites | production `.tsx` → `getJSON|postJSON|postAction` |
| typed-union coverage | the literal paths in `frontend/src/app/api/client.ts` vs. every call site — **0 outside** |
| god files | production `.tsx` → sorted by line count |
| bundle | `git ls-files kernel/webui/dist` → 103 files; `Get-ChildItem … | Measure-Object Length -Sum` |

Every number in §0 was produced by these commands against `main` at `3131e36e`. The two marked
"not measured" in §8 are the ones **V2-0 must measure** before it changes anything.

### 9.1 The contrast measurement, in full

`.temp_files/console_contrast.py` converts each token's OKLCH to sRGB and applies the WCAG 2.x
relative-luminance formula. The **light** theme's seven failures:

| Pair | Measured | Needed | Verdict |
|---|---|---|---|
| `accent` on `background` | 4.07:1 | 4.5 | ❌ |
| `accent` on `card` | 4.33:1 | 4.5 | ❌ |
| `good` on `background` | 3.20:1 | 4.5 | ❌ |
| `warn` on `background` | **2.55:1** | 4.5 | ❌ |
| `bad` on `background` | 4.11:1 | 4.5 | ❌ |
| `border` on `background` | 1.17:1 | 3.0 | ❌ |
| `border` on `card` | 1.25:1 | 3.0 | ❌ |

The **dark** theme's two failures are both `border` (1.25:1 and 1.13:1) — its text pairs all pass
(`accent` 7.25:1, `good` 8.35:1, `warn` 9.56:1, `bad` 6.15:1).

**What this means for V2, precisely.** The `border` failures are *not* defects: a 1.2:1 border is
the intended "recede, don't compete" behaviour the current design documents ("borders recede; depth
comes from elevation + glass"). WCAG 1.4.11 applies to borders that carry **meaning** (an input's
boundary), not to decorative separators. **V2 therefore splits the token**: `--border-subtle` (decorative,
no floor) and `--border-default` (meaningful, ≥3:1) — and the audit script measures the second one
against the 3:1 floor. The **status-colour failures are real defects** and are fixed by darkening the
light theme's `good`/`warn`/`bad`/`accent` to clear 4.5:1, which is a token change, not a layout
change.

**The script becomes a gate.** `console_contrast.py` moves into `frontend/src/` as
`contrast.v2.test.ts` (G4) and runs in CI against the token file, in both themes, on every PR that
touches the palette.
