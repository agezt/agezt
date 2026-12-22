# V2-5a — the shared vocabulary: the retained surfaces speak V2

V2-5a is the first of the **three V2-5 slices** — 5a the shared vocabulary,
5b the surfaces and the gates close, 5c the flat tokens retire. V2-4 left
**one console**, but not one vocabulary: beside the V2 surfaces that spoke
`text-ink-muted` / `bg-surface-sunken` / `border-line-default` /
`text-status-good`, the shared tone maps (`lib/tone.ts`) and the 28 retained
components — the inspector, the run detail, the markdown view, the feedback
provider, the API-key fields, the attachments — still spoke the legacy flat
colours (`text-muted`, `bg-panel`, `border-border`, `text-good`, …).

V2-5a moves those **29 files** onto the V2 semantic tokens and widens the
`tokens.v2` gate so the 29 can never speak the flat vocabulary again.

At the V2-4 merge (`6e9529fe01f9bc20b882dbae229ce435536dba52`) the legacy flat
vocabulary lived in 34 production files / 733 literals (723 utility tokens,
3 dead classes, 7 `var(--…)` references). This slice owns the 29:
**501** legacy utility tokens, **3** dead classes that named an
undeclared variable (`text-accent-foreground`, `text-muted-foreground`), and
**4** `var(--…)` references — **508 literals in 29 files, taken to
0** (the per-file table is §2). What remains is V2-5b (the five feature files:
222 utility tokens (most in `agentdetail/LifecyclePanel.tsx`, 81), plus 3 `var(--…)` references in `Voice.tsx`) and V2-5c (`index.css`'s nine flat declarations and its 16
in-rule `var(--…)` references).

## 1. What was there, and the mapping

The nine flat tokens are the V2-1 scale's predecessors. Where a semantic token
holds the same value the swap is value-preserving; the two light-theme
surfaces that differ by a hair are the deliberate twins (dark agrees 9 of 9,
light 7 of 9 — `card` oklch(1 0 0) → `surface-raised` oklch(0.995 0.002 260),
`panel` oklch(0.962 0.004 260) → `surface-sunken` oklch(0.955 0.005 260)).

| legacy | V2 token | what it means |
|---|---|---|
| `background` | `surface-canvas` | the page canvas |
| `card` | `surface-raised` | the raised surface (cards, dialogs) |
| `panel` | `surface-sunken` | the recessed surface (wells, strips) |
| `foreground` | `ink-primary` | primary text |
| `muted` | `ink-muted` | secondary text |
| `border` | `line-default` | the decorative hairline (control frames — `line-control` — are a different decision, out of scope) |
| `good` | `status-good` | "this is working" |
| `warn` | `status-warn` | "look at this" |
| `bad` | `status-bad` | "this is broken" |
| `text-accent-foreground` *(dead — no such token)* | `text-ink-inverted` | text on a filled accent |
| `text-muted-foreground` *(dead — no such token)* | `text-ink-muted` | muted ink |

The utility spellings by prefix (exact tokens, HEAD, code only):

| prefix | occurrences |
|---|---:|
| `text` | 260 |
| `bg` | 127 |
| `border` | 105 |
| `ring` | 3 |
| `divide` | 3 |
| `ring-offset` | 1 |
| `via` | 1 |
| `to` | 1 |

Opacity is carried by the token, not dropped: `bg-panel/40` became
`bg-surface-sunken/40`, `border-border/60` became `border-line-default/60`.

### The three decisions this slice carried

- **D1 — value-preserving mapping.** The nine legacy tokens map onto the
  semantic twins whose values agree (dark 9 of 9, light 7 of 9); the two
  that differ by a hair (`card` → `surface-raised`, `panel` → `surface-sunken`)
  are the twins the scale names, and the contrast gate and the e2e run hold
  them. Control frames — a border that carries meaning (`line-control`) — are
  a different decision and out of scope: `border` becomes the decorative
  `line-default`, so no control silently changes weight.
- **D2 — two dead classes fixed where they stood.** `text-accent-foreground`
  (1) and `text-muted-foreground` (2) named variables no stylesheet declares;
  they rendered as inherited colour. They map to `text-ink-inverted` and
  `text-ink-muted`. (They are also why the `\b` spelling counts
  `text-muted-foreground` as `text-muted` — the codemod rewrites them
  explicitly ahead of the utility pass.)
- **D3 — the gate grows with the rewrite, not after it.** The 29 files join
  the walk through a census list; while a census exists it is pinned (29),
  held by a stale tooth, and the rule reads the two prefixes and the
  `var(--…)` form the rewrite produced. V2-5b deletes the list and walks the
  whole production tree.

## 2. The rewrite — 29 files, one pass, zero left

A codemod rewrote the literals inside string literals only (comments are left
as written); `var(--…)` references were rewritten in the same pass. The
per-file measurement (HEAD vs working tree; utility tokens, dead classes,
`var(--…)`):

| file | utilities | dead classes | `var(--…)` | literals after |
|---|---:|---:|---:|---:|
| `components/AccentPicker.tsx` | 2 | 0 | 0 | 0 |
| `components/AgentAvatar.tsx` | 6 | 0 | 0 | 0 |
| `components/AgentRepair.tsx` | 49 | 0 | 0 | 0 |
| `components/AlertBell.tsx` | 9 | 0 | 0 | 0 |
| `components/AttachPicker.tsx` | 12 | 0 | 0 | 0 |
| `components/BlobArtifact.tsx` | 2 | 0 | 0 | 0 |
| `components/ChannelSessions.tsx` | 30 | 1 | 0 | 0 |
| `components/ConfigInventory.tsx` | 20 | 0 | 0 | 0 |
| `components/ConnectionChip.tsx` | 15 | 0 | 0 | 0 |
| `components/ConsoleName.tsx` | 1 | 0 | 0 | 0 |
| `components/DataView.tsx` | 18 | 0 | 0 | 0 |
| `components/DoctorIncidentTrees.tsx` | 14 | 0 | 0 | 0 |
| `components/FileMention.tsx` | 17 | 0 | 0 | 0 |
| `components/HelpDrawer.tsx` | 26 | 0 | 0 | 0 |
| `components/IncidentBadges.tsx` | 10 | 0 | 0 | 0 |
| `components/Inspector.tsx` | 62 | 0 | 0 | 0 |
| `components/JsonView.tsx` | 5 | 0 | 0 | 0 |
| `components/Markdown.tsx` | 15 | 0 | 0 | 0 |
| `components/ModelChip.tsx` | 6 | 0 | 0 | 0 |
| `components/MonacoView.tsx` | 19 | 0 | 0 | 0 |
| `components/NotifyToggle.tsx` | 5 | 0 | 0 | 0 |
| `components/RunDetail.tsx` | 61 | 0 | 0 | 0 |
| `components/SuggestionsBar.tsx` | 1 | 2 | 0 | 0 |
| `components/WorldGraph.tsx` | 1 | 0 | 4 | 0 |
| `components/apikeys/ApiKeyField.tsx` | 9 | 0 | 0 | 0 |
| `components/apikeys/ChatGPTSignInCard.tsx` | 2 | 0 | 0 | 0 |
| `components/apikeys/KeyListItem.tsx` | 9 | 0 | 0 | 0 |
| `components/feedback.tsx` | 31 | 0 | 0 | 0 |
| `lib/tone.ts` | 44 | 0 | 0 | 0 |
| **total** | **501** | **3** | **4** | **0** |

Two tests pinned the old vocabulary and moved with it:
`components/AgentAvatar.test.tsx` (`.bg-muted` → `.bg-ink-muted`,
`.bg-warn` → `.bg-status-warn`) and `components/JsonView.test.tsx`
(`text-muted` → `text-ink-muted`, `text-bad` → `text-status-bad`).

## 3. The gate — the 29 files join the rule

`src/tokens.v2.test.ts` used to walk only `components/ui/v2/` and
`components/v2/` (the two V2 layers). V2-5a adds **`RETIRED_SURFACES`** — the
29 files this slice rewrote — to the walk (`walkGuarded()`), and three teeth
hold the list itself:

- **the stale tooth** (`lists retired surfaces that exist`) — a listed file
  that no longer exists, or a duplicated entry, fails;
- **the census tooth** (`pins the census size`) — the list is pinned at 29,
  so an entry cannot be dropped quietly;
- **the rule widened in two directions**: the utility regex now also reads
  `divide-` and `ring-offset-` (`divide-border/20`, `ring-offset-card` were
  two of the rewrites a prefix-blind rule could not see), and the rule reads
  `var(--<token>)` beside the utility class — `components/WorldGraph.tsx`'s
  four references are held by it.

`src/lib/tone.test.ts` gains `speaks the V2 vocabulary in every slot`: every
map (`toneText`, `toneChip`, `toneBg`, `tonePlate`, `toneSurface`, `toneBorder`,
`toneBar`) × every tone names no legacy flat colour — a revert in the shared
maps would otherwise put the old vocabulary back on every page that reads a
tone at once.

V2-5b deletes the census list and widens the walk to every production file
under `src/`, so the whole tree — not a hand-maintained list — is what the
rule covers.

## 4. What remains (measured at the V2-4 merge, not touched by this slice)

| file | utilities | dead classes | `var(--…)` | total |
|---|---:|---:|---:|---:|
| `features/agents/components/agentdetail/LifecyclePanel.tsx` | 81 | 0 | 0 | 81 |
| `features/incidents/components/IncidentPage.tsx` | 62 | 0 | 0 | 62 |
| `features/voice/components/VoiceSetup.tsx` | 35 | 0 | 0 | 35 |
| `features/voice/components/Voice.tsx` | 25 | 0 | 3 | 28 |
| `features/auth/components/Login.tsx` | 19 | 0 | 0 | 19 |
| **total** | **222** | **0** | **3** | **225** |

## 5. The proof

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| gate set (the 21 files the mutations were asked of) | 107 tests passed |
| full vitest | 185 files / 2,872 tests passed |
| `knip` (`npm run deadcode`) | `{"issues":[]}` |
| build (`npm run build`) | exit 0 |
| dist rebuild | 108 files rebuilt, 0 byte-differing, 0 disappeared — byte-identical |
| Playwright e2e | 114 passed, 0 skipped (2.0m) |
| Go gates (14) | 14/14 gates PASS (0 FAIL) |
| `go test ./...` | `go test -count=1 -p 1 ./...` — 331 packages ok, 0 FAIL, exit 0 |
| gitleaks (frontend tree + repository) | frontend tree: no leaks (568ms); repository: no leaks (3107 commits scanned, ~500,399,992 bytes in 2m38s) |

### 5.1 The mutation run

35 mutations over 30 files, asked of the same 21 gates: runs B and C are byte-identical (SHA-256 `F5B89C6FF5AC494BA729058B10FC194BE799E6DA4BD7F22A351DF78BDC8F0D92`, 7,777 bytes, **0 of 35 lines differing**), and two residue scans found no residue.

- Run A (discovery): 842 s — {"CAUGHT":35}
- Run B: 654 s; Run C: 745 s — B and C are byte-identical
  (SHA-256 `F5B89C6FF5AC494BA729058B10FC194BE799E6DA4BD7F22A351DF78BDC8F0D92`, 7,777 bytes, **0 of 35 lines differing**);
  every row CAUGHT; 4 distinct failing tests across the
  run, the most frequent hitting 33 rows, rows with no hits:
  0.
- The residue scan (byte-exact baseline of the 30 mutated files) before and
  after the runs: **NO RESIDUE**; the probe showed the scan rejects a
  one-line leftover on the right file and accepts the pristine tree.

| id | file | what the mutation did | caught by |
|---|---|---|---|
| m001 | `tokens.v2.test.ts` | “lists retired surfaces that exist”: renamed a census entry to a file that does not exist (stale tooth) | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary lists retired surfaces that exist |
| m002 | `tokens.v2.test.ts` | “pins the census size”: removed a census entry from the list | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary pins the census size |
| m003 | `tokens.v2.test.ts` | “lists retired surfaces that exist”: duplicated a census entry | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary lists retired surfaces that exist |
| m004 | `lib/tone.ts` | reverted `good: "text-status-good",` → `good: "text-good",` | tone.test.ts :: the scales speaks the V2 vocabulary in every slot |
| m005 | `lib/tone.ts` | reverted `muted: "bg-surface-sunken text-ink-muted",` → `muted: "bg-panel text-muted",` | tone.test.ts :: the scales speaks the V2 vocabulary in every slot |
| m006 | `components/WorldGraph.tsx` | reverted `…ackground: "var(--surface-raised)",` → `…ackground: "var(--card)",` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m007 | `components/WorldGraph.tsx` | reverted `… { stroke: "var(--line-default)" },` → `… { stroke: "var(--border)" },` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m008 | `components/AccentPicker.tsx` | reverted `…set-1 ring-offset-surface-raised transition-trans…` → `…set-1 ring-offset-card transition-trans…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m009 | `components/AgentAvatar.tsx` | reverted `…2 rounded-full bg-status-good ring-2 ring-surface-raised" />` → `…2 rounded-full bg-good ring-2 ring-card" />` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m010 | `components/AgentRepair.tsx` | reverted `c.error ? "bg-status-bad/15 text-status-bad" : c.allow === false ? "bg-status-bad/10 text-statu…` → `c.error ? "bg-bad/15 text-bad" : c.allow === false ? "bg-bad/10 text-bad" : "bg-card text-foreg…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m011 | `components/AlertBell.tsx` | reverted `has ? "border-line-default text-ink-primary hover:border-accent" : "border-line-default text-in…` → `has ? "border-border text-foreground hover:border-accent" : "border-border text-muted hover:tex…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m012 | `components/AttachPicker.tsx` | reverted `…n-colors hover:bg-surface-sunken disabled:opacity-…` → `…n-colors hover:bg-panel disabled:opacity-…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m013 | `components/BlobArtifact.tsx` | reverted `…py-6 text-sm text-ink-muted">` → `…py-6 text-sm text-muted">` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m014 | `components/ChannelSessions.tsx` | reverted `…left hover:border-line-default hover:bg-surface-sunken/60"` → `…left hover:border-border hover:bg-panel/60"` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m015 | `components/ConfigInventory.tsx` | reverted `…ded border border-line-default bg-surface-raised px-1.5 py-0.5 font-mono text-xs text-ink-prim…` → `…ded border border-border bg-card px-1.5 py-0.5 font-mono text-xs text-foreground/80">` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m016 | `components/ConnectionChip.tsx` | reverted `? "bg-status-good shadow-[0_0_4px_currentColor] text-status-good"` → `? "bg-good shadow-[0_0_4px_currentColor] text-good"` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m017 | `components/ConsoleName.tsx` | reverted `…rder-accent/40 bg-surface-sunken px-1 text-sm font…` → `…rder-accent/40 bg-panel px-1 text-sm font…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m018 | `components/DataView.tsx` | reverted `…o border-t border-line-default px-2.5 py-1.5 font-mono text-[11px] leading-snug text-ink-muted…` → `…o border-t border-border px-2.5 py-1.5 font-mono text-[11px] leading-snug text-muted">` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m019 | `components/DoctorIncidentTrees.tsx` | reverted `…3 border-l border-line-default/70 pl-3" : ""}>` → `…3 border-l border-border/70 pl-3" : ""}>` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m020 | `components/FileMention.tsx` | reverted `…ded border border-line-default bg-surface-sunken/60 px-1.5 py-0.5 font-mono text-xs text-accen…` → `…ded border border-border bg-panel/60 px-1.5 py-0.5 font-mono text-xs text-accent transition-co…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m021 | `components/HelpDrawer.tsx` | reverted `…ull border border-line-default px-2.5 py-1 text-xs text-ink-muted transition-…` → `…ull border border-border px-2.5 py-1 text-xs text-muted transition-…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m022 | `components/IncidentBadges.tsx` | reverted `…eturn `rounded bg-status-warn/10 px-1.5 py-0.5 text-xs ${weight} text-status-warn`;` → `…eturn `rounded bg-warn/10 px-1.5 py-0.5 text-xs ${weight} text-warn`;` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m023 | `components/Inspector.tsx` | reverted `…s-center gap-2 bg-surface-sunken/80 px-3 py-0.5 text-[11px] text-ink-muted/70 backdrop-blur-sm…` → `…s-center gap-2 bg-panel/80 px-3 py-0.5 text-[11px] text-muted/70 backdrop-blur-sm transition-c…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m024 | `components/JsonView.tsx` | reverted `…-md border border-line-default bg-surface-sunken p-3 text-xs",` → `…-md border border-border bg-panel p-3 text-xs",` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m025 | `components/Markdown.tsx` | reverted `…ded border border-line-default bg-surface-raised px-1.5 py-0.5 text-[10px] text-ink-muted hove…` → `…ded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted hover:text-foreground"` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m026 | `components/ModelChip.tsx` | reverted `… gap-1 rounded bg-surface-raised px-1.5 py-0.5 fo…` → `… gap-1 rounded bg-card px-1.5 py-0.5 fo…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m027 | `components/MonacoView.tsx` | reverted `…-md border border-line-default bg-surface-raised/40 px-3 py-2 text-xs text-ink-muted", classNa…` → `…-md border border-border bg-card/40 px-3 py-2 text-xs text-muted", className…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m028 | `components/NotifyToggle.tsx` | reverted `: "border-line-default text-ink-muted hover:text-ink-primary hover:border-acce…` → `: "border-border text-muted hover:text-foreground hover:border-acce…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m029 | `components/RunDetail.tsx` | reverted `…-md border border-status-good px-2 text-xs text-status-good transition-colors hover:bg-status-…` → `…-md border border-good px-2 text-xs text-good transition-colors hover:bg-good hover:text-w…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m030 | `components/SuggestionsBar.tsx` | reverted `…py-1 text-xs text-ink-muted hover:text-ink-primary transition-colors…` → `…py-1 text-xs text-muted-foreground hover:text-foreground transition-colors…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m031 | `components/apikeys/ApiKeyField.tsx` | reverted `…der-dashed border-line-default bg-surface-raised/50 px-2.5 py-1.5 text-xs text-ink-muted">` → `…der-dashed border-border bg-card/50 px-2.5 py-1.5 text-xs text-muted">` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m032 | `components/apikeys/ChatGPTSignInCard.tsx` | reverted `… text-[11px] text-ink-muted" aria-live="…` → `… text-[11px] text-muted" aria-live="…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m033 | `components/apikeys/KeyListItem.tsx` | reverted `…ded border border-line-default px-1.5 py-0.5 text-[9px] font-medium text-ink-muted transition-…` → `…ded border border-border px-1.5 py-0.5 text-[9px] font-medium text-muted transition-colors hov…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m034 | `components/feedback.tsx` | reverted `…-md border border-line-default bg-surface-canvas px-3 py-1.5 text-sm text-ink-primary outline-…` → `…-md border border-border bg-background px-3 py-1.5 text-sm text-foreground outline-none tran…` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |
| m035 | `components/Inspector.tsx` | reverted `…="divide-y divide-line-default/20"` → `…="divide-y divide-border/20"` | tokens.v2.test.ts :: the guarded surfaces speak only the new vocabulary names no legacy flat colour |

### 5.2 Lines

Lines: production 82,518 → 82,518 nonblank (**0**) and tests 52,147 → 52,265 (**+118**) over the whole `frontend/src` tree — 33 files modified (29 production, 4 tests), 0 added, 0 deleted.

| bucket | files | before | after | delta |
|---|---:|---:|---:|---:|
| production new | 0 | — | 0 | 0 |
| production modified | 29 | 4,788 | 4,788 | 0 |
| production deleted | 0 | 0 | — | 0 |
| tests new | 0 | — | 0 | 0 |
| tests modified | 4 | 597 | 715 | +118 |
| tests deleted | 0 | 0 | — | 0 |
| **production total** | **278 → 278** | **82,518** | **82,518** | **0** |
| **test total** | **185 → 185** | **52,147** | **52,265** | **+118** |

Measured two independent ways — `v2_5a_lines.mjs` (Node: `git show HEAD:<path>` + readdir) and `v2_5a_lines_ps.ps1` (PowerShell: .NET file IO): **9 lines each, 0 differing**.

### 5.3 Bundle

Bundle: 108 → 108 files, 2,615,072 → 2,617,895 bytes (+2,823), 15 prefix(es) changed size — the largest moves `assets/index.js` +784, `assets/AgentPage.js` +376, `assets/index.css` +337, `assets/AgentRepair.js` +299, `assets/Markdown.js` +266, `assets/surface.js` +212; a second build reproduces all 108 byte for byte.

`kernel/webui/dist` at the V2-4 merge (`6e9529fe`) is **108 files / 2,615,072 bytes**; on this tree it is **108 files / 2,617,895 bytes** (+2,823); 15 prefixes changed size, the same count of files.

| prefix | before | after | delta |
|---|---:|---:|---:|
| `assets/index.js` | 191,399 | 192,183 | +784 |
| `assets/AgentPage.js` | 172,089 | 172,465 | +376 |
| `assets/index.css` | 112,336 | 112,673 | +337 |
| `assets/AgentRepair.js` | 17,571 | 17,870 | +299 |
| `assets/Markdown.js` | 13,353 | 13,619 | +266 |
| `assets/surface.js` | 41,363 | 41,575 | +212 |
| `assets/configcenter.js` | 20,128 | 20,248 | +120 |
| `assets/DataView.js` | 2,551 | 2,647 | +96 |
| `assets/apikeys.js` | 8,311 | 8,399 | +88 |
| `assets/DoctorIncidentTrees.js` | 2,263 | 2,341 | +78 |
| `assets/IncidentBadges.js` | 7,809 | 7,878 | +69 |
| `assets/AgentAvatar.js` | 1,201 | 1,249 | +48 |
| `assets/world.js` | 23,947 | 23,974 | +27 |
| `assets/JsonView.js` | 538 | 553 | +15 |
| `assets/BlobArtifact.js` | 4,632 | 4,640 | +8 |

## 6. The slice in one paragraph

V2-5a rewrote the legacy flat colour vocabulary to the V2 semantic tokens in
the 29 files that still spoke it — `lib/tone.ts`, the 28 retained components,
and `components/WorldGraph.tsx`'s `var(--…)` references — 508 literals to
0; pinned the rewrite with a widened `tokens.v2` rule (29 retired surfaces,
`divide-`/`ring-offset-` prefixes, `var(--…)`, stale and census teeth) and a
tone-map vocabulary test; moved the two component tests that named the old
classes; and left the remaining 222 feature-file utilities and the flat
token declarations themselves to V2-5b and V2-5c.
