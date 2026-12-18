# V2-3f-4 — Knowledge, part four: the Artifacts row moves to the V2 layer

V2-3f is the **Knowledge** section. **O12** cut it into **five slices by
surface**: **V2-3f-1** (the Thinking Partners) landed first, **V2-3f-2**
(World) second, **V2-3f-3** (Data) third, and this slice is **V2-3f-4:
Artifacts** — **V2-3f-5** Memory stays last, because Memory is the section's
only write surface and carries the cursor pager.

This slice moves **Knowledge › Data & Files › Artifacts & Files**
(`artifacts`) behind the flag, and writes its **preview dialog** and its
**3-pane file manager** once for both shells.

They arrive as **three legacy files**, the shared rules module they read, and
the legacy tests:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/artifacts/components/page.tsx` | 591 | hand-styled cards, a hand-rolled `Modal` viewer, a legacy `Segmented` mode switch, `SkeletonGrid` / `ErrorText`, `LoadMoreFooter`, `ToggleChip` | the gallery rules: `CATEGORY_META`, `groupByCategory`, `matchesQuery`, `ARTIFACT_CARD_WINDOW` / `windowGroups`, `COLLECT_DAYS`, `fileManagerHash`, `looksLikePath`, `prettyJSON`, `tooLargeReason`, the confirm/toast sentences |
| `features/artifacts/components/FileManagerWorkspace.tsx` | 607 | the legacy `Workspace` primitive, legacy `Badge` / `EmptyState` / `ErrorText`, flat colours, a local preview-cap copy | the 3-pane file manager (tree, list, detail) and its cap sentinel |
| `features/artifacts/components/Artifacts.tsx` | 13 | a shim re-exporting `Artifacts` and the gallery helpers from `page.tsx` | — |
| `lib/artifacts.ts` | 119 | — | the artifact domain: `categoryOf` / `isImage` / `isPdf` / `textKind` / `isRunInternal`, `rawURL`, `fetchRawBlob`, `downloadArtifact` |

**The legacy page stays.** `nav.tsx` lazy-imports `features/artifacts/components/Artifacts`
for the legacy console (no `?v2=1`) and the e2e markers point at it, so the V2
surface is a new file under the flag, not a deletion — the same call V2-3f-1,
V2-3f-2 and V2-3f-3 made.

The legacy tests (`Artifacts.test.tsx` 122 nonblank / 10 tests,
`FileManagerWorkspace.test.tsx` 152 / 13, `Artifacts.lookslikepath.test.ts` 33
/ 5) are **untouched** and all green: the barrels keep every export they had.

## 1. What was there

Two facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/knowledge/` therefore could not
   read a single rule the legacy page carried — the nine-bucket category
   table, the bucket fold, the search match, the 60-card window, the 30-day
   collect cutoff, the `#files?path=` deep link, the path heuristic, the
   JSON pretty-printer, the 2 MiB preview cap and its sentinel, and the
   confirm/toast sentences. They move UP to `src/lib/artifacts.ts` and BOTH
   shells read the one copy.
2. **The viewer and the file manager were two surfaces the V2 layer needed.**
   The preview dialog (`Modal` viewer) and the 3-pane file manager lived in
   the feature on legacy primitives the V2 layer may not borrow
   (`ds.v2.test.ts`). Writing each **once** in the V2 layer — a Radix `Dialog`
   and a WAI-ARIA tree on V2 primitives — lets both shells open the same
   copy, and leaves the legacy `FileManagerWorkspace.tsx` as a re-export
   barrel.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/artifacts.ts` (modified, 119 → 267 nonblank) now also holds:

- `CATEGORY_META` — the nine buckets in display order (image, svg, html,
  markdown, json, code, pdf, text, other), labels and icons;
- `groupByCategory` — buckets in `CATEGORY_META` order, keeps entry order,
  drops empty buckets;
- `matchesQuery` — case-insensitive match over name, caption, source, sender;
- `ARTIFACT_CARD_WINDOW` (60) and `windowGroups` — one render budget across
  groups, group order kept, group totals kept for the headers;
- `COLLECT_DAYS` (30) — the stale cutoff the Collect action reaps at;
- `fileManagerHash` — the `#files[?path=…]` deep link;
- `looksLikePath` — the path-shaped-ref heuristic (rejects empty refs,
  absolute paths, drive letters, NUL bytes and content-addressed refs;
  accepts a relative path or a bare known filename);
- `prettyJSON` — two-space indent, unparseable body unchanged;
- `previewMaxBytes` (2 MiB) and `tooLargeReason` — the `too_large:<n>`
  sentinel, preferring the observed body bytes over the Content-Length header;
- `artifactDeleteConfirm`, `artifactCollectConfirm`,
  `artifactCollectNothingToast`, `artifactCollectDoneToast` — the shared
  sentences;
- `humanSize` is re-exported from this module as the artifact domain's byte
  formatter.

The legacy page now imports `@/lib/artifacts` and keeps its own chrome; the V2
surface and its two shared pieces import the same copy;
`features/artifacts/components/Artifacts.tsx` re-exports the moved rules from
`@/lib/artifacts` and `Artifacts` from `./page` (13 → 16).

### D2 — one implementation, two shells: the preview dialog is a shared Radix dialog

`components/v2/knowledge/artifacts-viewer.tsx` (new, 288 nonblank) holds the
one preview **once**:

- `ArtifactViewerDialog` — a Radix `Dialog` whose `DialogContent` is `lg`
  (`max-w-4xl`) or `full` (`max-w-none`), `hideClose`, a screen-reader
  `DialogTitle` (`Artifact preview: {name || id}`) and `DialogDescription`
  (`{category} artifact · {size}`);
- the header row — a `Badge tone="accent"` carrying the category, the
  name/id, the **file manager** button (only when `looksLikePath(entry.ref)`
  returns a path, its tooltip naming it), the fullscreen toggle
  (`Fullscreen` / `Exit fullscreen`), Download, Delete, and the `DialogClose`
  (`Close viewer`);
- the **persistent metadata column** — name, ref (mono), mime (mono), kind
  (not `file`), source, from, corr (mono), size, created, caption; under `md`
  the column collapses and a footer row prints the same facts;
- `ArtifactPreviewBody`, by category — image / svg as pictures
  (`BlobArtifact kind="image"`), pdf in the sandboxed `BlobArtifact kind="pdf"`,
  html in an `<iframe srcDoc sandbox="">` with
  `referrerPolicy="no-referrer"` (NO token: no `allow-scripts`, no
  `allow-same-origin`), markdown through `Markdown`, json (through
  `prettyJSON`) / code / text through `MonacoView readOnly`, anything else
  *"No inline preview for this file type — use Download."*; a text artifact
  past `previewMaxBytes` is refused without a fetch
  (*"File is too large to preview inline (…)"*); loading line; HTTP error.

**The legacy page opens the same dialog.** Its hand-rolled `Modal` viewer is
deleted from `page.tsx` (591 → 298); the page keeps its own chrome, its legacy
cards, `Segmented`, `LoadMoreFooter`, `SkeletonGrid` / `ErrorText`.

### D3 — the 3-pane file manager is written ONCE in the V2 layer

`components/v2/knowledge/artifacts-workspace.tsx` (new, 616 nonblank) moves
the file manager out of the feature as one V2 surface:

- `ArtifactsWorkspace({ initialPath })` — three panes: Folders, the current
  folder's list (with a breadcrumb title and a scoped filter) and Preview;
  `initialPath` opens directly on a file (it derives the folder and selects
  the file);
- the **tree** — `role="tree"` *Workspace folders*, a synthetic
  *workspace root* treeitem at `aria-level={1}` with `aria-selected` /
  roving tabindex, then folder-only `TreeRow`s; WAI-ARIA tree pattern:
  `role="treeitem"`, `aria-level`, `aria-selected`, `aria-expanded`,
  **roving tabindex** (`tabIndex={on ? 0 : -1}`), `ArrowDown` / `ArrowUp` /
  `Home` / `End` / `ArrowRight` / `ArrowLeft` / `Enter` / `Space`; an
  expanded folder renders a `role="group"` at `level + 1` with a loading line,
  an error line + retry, an *empty* note, and its child folders; the header
  carries a Reload button;
- the **tree error** — `role="alert"` above the tree; the **list error**
  surfaces as the alert and an *Empty folder* / *loading…* line;
- the **list** — files are real `<button>`s (name, `humanSize`, `fmtTime`,
  selected styling), folders are non-buttons; the filter is case-insensitive
  and scoped to `cwd`; a query that matches nothing explains why
  (`role="status" aria-live="polite"`, naming the query and the folder, or
  *in the workspace root*); a `Breadcrumb` (`~` + each segment) jumps;
- the **detail pane** (`Preview`) — *Select a file* `EmptyState` until a file
  is chosen; `FileDetail` previews markdown / json / code / text via
  `MonacoView`; an unsafe path is rejected with *"Unsafe path"* without a
  fetch; the `tooLargeReason` sentinel refuses an over-cap file on the
  Content-Length **pre-flight** (before `r.text()`) and again on the observed
  **post-body** bytes; binaries and over-cap files show the *Binary file*
  `EmptyState` with **Download** (the size sentence past the cap, else *"No
  inline preview for this file type — use Download."*); a fetch error is the
  HTTP status; Download fetches `fetchFileBlob(path)`, clicks an anchor named
  `basename(path)` and revokes the object URL; a download failure lands in
  the pane.

`features/artifacts/components/FileManagerWorkspace.tsx` becomes a re-export
barrel (607 → 10): `ArtifactsWorkspace as FileManagerWorkspace` from the V2
surface and `tooLargeReason` from `@/lib/artifacts`; the legacy page and its
untouched tests keep importing the same names.

### D4 — one discovery run, one corrected row, a probe, a fresh pair (and a crashed attempt, restored)

Run A (267 rows, 2,559 s) was the discovery run: **266 CAUGHT, 1 ESCAPED**
(m137) and no other class. The row was wrong in the test, not the code:

- **m137** (ESCAPED) — the V2 gallery's `onOpenInFileManager` had its
  `setViewing(null)` deleted (→ `void 0;`). The test did not notice because
  switching `mode` to `"workspace"` unmounts the gallery (and its dialog)
  anyway — the stale state only shows when the operator returns to the
  gallery, where the old preview dialog would reopen. The test *"offers the
  file manager button only for path-shaped refs and opens the workspace on
  that path"* now returns through the mode toggle and asserts both:

  ```ts
  // The jump clears the viewer as well as switching mode: returning to the
  // gallery must not reopen the stale preview dialog.
  fireEvent.click(screen.getByRole("radio", { name: "gallery" }));
  expect(await screen.findByText("9 produced")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  ```

The corrected row was probed alone: **1/1 CAUGHT in 16 s**, by that rule
test. Because a test file changed (`v2artifacts.test.tsx`), the whole suite
re-ran (**227 files / 2,912 tests**), the residue baseline was captured
again, and a **fresh pair B and C** ran on the final tree — that pair is §5.2.

**Run B's first attempt crashed and was discarded.** PowerShell exited with
`3221225725` (`0xC00000FD`, stack overflow) at 243/267 and wrote no report,
leaving `artifacts-workspace.tsx` at m243 (25,441 bytes vs the baseline's
25,474). The residue scan caught it — which is exactly what the scan exists
for — the file was restored byte-for-byte from the baseline
(`Copy-Item -Force`), the scan re-ran and printed `NO RESIDUE`, and the
restored tree passed the 10 gates and the full `tsc --noEmit`. That run is
not a report: the pair below is the fresh B and C.

## 3. What this slice built

### 3.1 `lib/artifacts.ts` (modified, 119 → 267 nonblank)

A pure module: no React, no fetch, no render. The domain helpers it already
had (`categoryOf` / `isImage` / `isPdf` / `textKind` / `isRunInternal`,
`rawURL`, `fetchRawBlob`, `downloadArtifact`) plus the moved rules above.
Read by BOTH the V2 surface (and its two shared pieces) and the legacy page.

### 3.2 `components/v2/knowledge/artifacts.tsx` (new, 361 nonblank)

`ArtifactsV2` and the local `ArtifactCard`. State: `data`, `error`,
`loading`, `cat`, `query`, `showRuns`, `viewing`, `win`, `mode`, `wsPath`; one
mount effect reads `/api/artifacts`, one effect resets the 60-card window on
`cat` / `query` / `showRuns`. The `Page` (icon `Shapes`, title *Artifacts &
Files*, description `${entries.length} produced` or *browse by path*) carries
the two-mode `ToggleGroup` (gallery / file manager), the search input, the
run-outputs toggle naming the count, Collect and Reload. The gallery draws the
live-count `FilterChips`, the states (`LoadingState` / `EmptyState` with the
only-run-outputs variant / `ErrorState` with retry), the category sections,
the 60-card window footer (`Load N more artifacts` / `— end of artifacts —`),
*"Nothing matches the search."* and the `ArtifactViewerDialog`; the workspace
mode renders the keyed `ArtifactsWorkspace`. The exact sentences are §D2/D3's.

### 3.3 `components/v2/knowledge/artifacts-viewer.tsx` (new, 288 nonblank)

`ArtifactViewerDialog`, `MetaField`, `ArtifactPreviewBody` — §D2.

### 3.4 `components/v2/knowledge/artifacts-workspace.tsx` (new, 616 nonblank)

`ArtifactsWorkspace`, `PaneColumn`, `TreeRow`, `Breadcrumb`, `FileDetail` — §D3.

### 3.5 the wiring, the legacy page and the gates

- `App.tsx` — 1,019 → 1,029 (+10): the lazy `ArtifactsV2` import (with the
  comment naming the shared preview dialog) and the
  `v2 && active === "artifacts"` branch in the V2 dispatch, placed after Data
  and before the Thinking Partners so the dispatch's tail is unchanged.
- `features/artifacts/components/page.tsx` — 591 → 298 (−293): its
  hand-rolled `Modal` viewer and every local rule copy are gone; it imports
  `@/lib/artifacts` and opens the shared `ArtifactViewerDialog`, keeps its own
  chrome and its own markup.
- `features/artifacts/components/Artifacts.tsx` — 13 → 16 (+3): barrel
  re-export of the moved rules (`CATEGORY_META`, `fileManagerHash`,
  `groupByCategory`, `looksLikePath`, `matchesQuery`) and `Artifacts`.
- `features/artifacts/components/FileManagerWorkspace.tsx` — 607 → 10 (−597):
  re-export barrel of the shared workspace and `tooLargeReason`.
- The untouched five (`Artifacts.test.tsx`, `FileManagerWorkspace.test.tsx`,
  `Artifacts.lookslikepath.test.ts`, `nav.tsx`,
  `app/api/payloadtypes.ratchet.test.ts`) — 1,892 → 1,892 (0).

### 3.6 The tests

- `lib/artifacts.test.tsx` (modified, 83 → 336 nonblank): **6 → 29 tests**
  across thirteen describes — the pure helpers (5, unchanged), the sandboxed
  BlobArtifact pdf frame (1, unchanged), `CATEGORY_META` (1), `categoryOf`
  (1), `groupByCategory` (2), `matchesQuery` (2), `windowGroups` (3,
  including the three constants and the zero/under-budget edges),
  `fileManagerHash` (2), `looksLikePath` (2), `prettyJSON` (2),
  `tooLargeReason` (2, including the body-over-header preference), the shared
  confirm and toast sentences (4, including the `humanSize` re-export),
  `fetchRawBlob` / `downloadArtifact` (2, moved here with the rules).
- `v2artifacts.test.tsx` (new, 1,114 nonblank): **62 tests** across six
  describes — the gallery (16: page/chips/sections/tiles, run outputs hidden
  and the toggle, both only-run-outputs empty sentences, the empty store,
  loading + disabled controls, error + retry, the category chips and back to
  All, search over name/caption/source/sender and its count, *Nothing matches
  the search.*, the five Collect paths and the mode switch), the 60-card
  window (3: window + load more + end marker, search reset, no footer at
  exactly 60), the shared preview dialog (20: badge/title/metadata, fullscreen
  both ways, close, download and its logged failure, sandboxed HTML iframe
  with no-referrer, pretty JSON, Markdown, code, plain text, svg, image, PDF
  frame, unknown binary, the 2 MiB refusal, the HTTP error, confirm → delete →
  toast → close, declined delete, failed delete keeps it open, the
  file-manager jump — the m137 rule), the `#files?path=` deep link (1), the
  shared 3-pane file manager (17: tree roles/levels/roving tabindex, files as
  buttons and folders not, navigate from the tree and the breadcrumb, the
  folder alert + empty folder, the scoped filter and its no-match sentence,
  empty folder + tree alert + loading line, reload, text preview, the Binary
  fallback, HTTP error, the Content-Length pre-flight refusal, the post-body
  refusal, *Unsafe path* without a fetch, download + revoke, the download
  failure) and the wiring (5: the V2 surface and its two shared pieces read
  `lib/artifacts` and never a feature, `lib/artifacts.ts` imports no feature
  or component, the legacy page reads the shared rules and opens the shared
  dialog, the legacy barrels re-export the moved rules and the shared
  workspace, and the App dispatch names the surface).
- The legacy three — **10 + 13 + 5 tests**, untouched, all green.
- The 10-file gate set: `lib/artifacts.test.tsx` (29) +
  `features/artifacts/components/Artifacts.test.tsx` (10) +
  `FileManagerWorkspace.test.tsx` (13) + `Artifacts.lookslikepath.test.ts` (5)
  + `v2artifacts.test.tsx` (62) + `payloadtypes.ratchet.test.ts` (3) +
  `viewrows.ratchet.test.ts` (2) + `boundaries.test.ts` (2) +
  `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11) = **147 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` |
| the whole vitest suite | **227 files / 2,912 tests passed** |
| the 10-file gate set (the one every mutation was asked of) | green (10 files / 147 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (7.98 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (486.47 MB / 3,091 commits, 43.1s), exit 0 |
| `npm run build` + a second build | 165 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 (second run; see §5.6) |

The 10 gates are `lib/artifacts.test.tsx` · `Artifacts.test.tsx` ·
`FileManagerWorkspace.test.tsx` · `Artifacts.lookslikepath.test.ts` ·
`v2artifacts.test.tsx` · `payloadtypes.ratchet.test.ts` ·
`viewrows.ratchet.test.ts` · `boundaries.test.ts` · `ds.v2.test.ts` ·
`tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**267 mutations over 6 files**, asked of the **same 10 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m060 | `lib/artifacts.ts` | the classification helpers (`isImage`'s mime branch, `isRunInternal`'s or/and, `isPdf`'s extension half, `textKind`'s markdown / extension / code / fallback branches, `categoryOf`'s json / svg / html / pdf / other buckets), the three constants (`previewMaxBytes`, `ARTIFACT_CARD_WINDOW`, `COLLECT_DAYS`), `rawURL`'s mime and download params, `fetchRawBlob`'s HTTP status, `downloadArtifact`'s auth header, download flag, filename, click and revoke, and every moved rule: `CATEGORY_META`'s order, label and `other` row; `groupByCategory`'s empty-bucket drop, entry order and bucket seeding; `matchesQuery`'s empty query, case folding, `every` and the sender field; `windowGroups`'s zero budget, take, budget decrement, total and slice; `fileManagerHash`'s alias, leading-slash strip and path query; `looksLikePath`'s empty ref, drive letter, NUL byte and extension list (both branches); `prettyJSON`'s indent and catch; `tooLargeReason`'s null probe, boundary, sentinel bytes and body-over-header preference; the three confirm objects (`message` fallback, `confirmLabel`, `danger`, `title` plural, `message` cutoff); and both collect toasts' plural and cutoff |
| m061–m144 | `components/v2/knowledge/artifacts.tsx` | the read and its URL, the error and loading stores, the mount effect, the window-reset effect (all three deps and the reset value), the `runCount` and `entries` memos (hidden by default, the `showRuns` branch), the `searched` / `groups` / `shownGroups` memos and the chip counts, the category-filter label, the whole Collect flow (dry-run flag, zero branch, nothing toast's level, confirm args, decline, reap flag, done toast's args and level, reload, error toast's level), the whole delete flow (confirm, endpoint id, deleted toast, viewer clear, reload, failure toast's level), the Page description and mode description, the `ToggleGroup` value and change gate, the search handler, the run-outputs toggle (press, label, gate, `aria-pressed`), Collect's title / press / disabled, Reload's press / disabled / label, the workspace render gate, the three deep-link reads (mode, `wsPath`, hash, `initialPath`), the `FilterChips` gate, the error state's gate / title / retry, the loading gate and label, the empty gates / titles / descriptions, the section header and its category lookup, the footer (gate, total, remaining, load step, label, end marker), *Nothing matches the search.*'s gate and sentence, the viewer gate and its three callbacks (open, close, delete), the file-manager jump (`setWsPath`, `setMode`, `setViewing` — the m137 rule) and `ArtifactCard` |
| m145–m190 | `components/v2/knowledge/artifacts-viewer.tsx` | the dialog title and description, the badge category, the name fallback, the file-manager button's gate / press / tooltip, the fullscreen toggle (label, aria-label, size), download, delete, close, every metadata field (name, ref, mime, kind, source, from, corr, size, created, caption) and the collapsed footer row, the preview branch order (image/svg, pdf, `!fetchText` fallback, error, loading, html, markdown, monaco), the fetch effect (cap sentence, URL and headers, ok check, HTTP status, JSON pretty-print, cancellation), the iframe's `sandbox=""` / `referrerPolicy` / `srcDoc`, the Markdown source and the Monaco path / height / `readOnly` |
| m191–m251 | `components/v2/knowledge/artifacts-workspace.tsx` | the initial `cwd` and `selected`, the tree read, the crumbs memo, the filter (gate, lowercasing, `includes`), the selection-reset effect, the root treeitem (level, selected, tabIndex, click, keydown), the folder filter and the `TreeRow` props, the `TreeRow` (keydown keys, role, level, selected, tabIndex, focus class, `aria-expanded`), the pane headers (*Folders* reload press / label, *Preview*) and `PaneColumn`, the empty folder / loading line, the no-match block (status, sentence, query, cwd words), the list (file-vs-dir branch, button focus ring), the selected gate and `FileDetail`, the *Select a file* title, `FileDetail` (`textKind`, unsafe-path gate and sentence, `TEXT_LANGS` gate, fetch URL and headers, HTTP status, pre-flight cap, post-flight cap, error messages, content, cancellation, download's `fetchFileBlob` / filename / revoke / error text), the `too_large:` sentinel gate, the *Binary file* `EmptyState` (title, cap-size branch, download actions) |
| m252–m263 | legacy `features/artifacts/components/page.tsx` | the `allEntries` memo, the run-outputs hide, the mode description, the title count, the `Segmented` change, the workspace gate, the card open, the viewer gate, the window budget, the `groups` memo, the `showRuns` toggle, `ArtifactCard`'s press |
| m264–m267 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "artifacts"` dispatch branch and the dispatch's JSX child (the wiring test scans the source) |

**All 267 rows are single-occurrence with `nth=1`**: every mutated literal is
unique in its file (the generator reported no NOT FOUND / MULTI at
production, and the dry run applied 267 of 267).

### 5.2 Runs B and C

**267 mutations, all caught with the expected assertion, run twice, and the
two reports are byte-identical** — SHA-256
`FE208F5B44D5FAB8795E5CFDDABEDF1C98F316F1D5D1DC3C1D2821CF9A39E845`, **153,045 bytes each, 0 lines differing of 267**. Both
reports carry `CAUGHT=267` and no other class, and all 267 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 2,145 s and run C
2,045 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof (one escaped row). The recorded pair is the fresh B and C on the final
tree, after the test tightening and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 267 rows:
**913 hit entries, 108 distinct failing tests, the
most frequent appearing in 33 rows, none in all 267**, and **no row
with an empty `Hits` column**. A green verdict over a set that contains a
permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the six mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 10 gates, and the whole frontend typecheck.

Two scans ran on the reported tree — **after run B** and **after run C** — and
both printed `compared 6 file(s) against the baseline`,
`frontend file set: 10 line(s) before, 10 now`, `NO RESIDUE —
the tree is the tree the gates were asked about`, and exited 0. A third ran by
hand on the finished tree, after the documentation edits and before the
commit, with the same output.

The 10 lines in the file set are exactly this slice's, so no file
appeared or vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m031 (a leftover
`ARTIFACT_CARD_WINDOW = 59`) is rejected **on `src/lib/artifacts.ts`**; and a
copy carrying a mutated gallery description (`${entries.length} artifacts`) is
rejected **on `src/components/v2/knowledge/artifacts.tsx`** —
`THE SCAN BITES: a pristine tree passes, a one-line leftover is rejected on
the right file`, exit 0.

**The scan also bit during the slice.** Run B's first attempt crashed at
m243 (see §D4) and left `artifacts-workspace.tsx` dirty; the scan reported
`residue in src/components/v2/knowledge/artifacts-workspace.tsx` against the
baseline (25,441 vs 25,474 bytes), the file was restored from the baseline,
and the scan then printed `NO RESIDUE`.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**164 → 165 files, 3,001,182 → 3,009,147 bytes (+7,965).** Two files appeared (`artifacts-*.js`, `artifacts-workspace-*.js`) and one vanished (`controls-*.js`); chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **163 prefixes, 121 identical in size, 42 changed, 92 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/Artifacts.js` | 24,456 | 6,452 | **−18,004** |
| `assets/artifacts-workspace.js` *(new)* | 0 | 17,106 | **+17,106** |
| `assets/artifacts.js` *(new)* | 0 | 7,086 | **+7,086** |
| `assets/controls.js` *(gone)* | 4,538 | 0 | **−4,538** |
| `assets/index.js` | 220,502 | 225,007 | **+4,505** |
| `assets/BlobArtifact.js` | 2,669 | 4,632 | **+1,963** |
| `assets/index.css` | 138,429 | 138,992 | **+563** |
| `index.html` | 1,597 | 1,518 | **−79** |
| `assets/schedule-form.js` | 28,164 | 28,115 | **−49** |
| `assets/AgentDetail.js` | 141,132 | 141,089 | **−43** |
| `assets/council.js` | 8,009 | 7,970 | **−39** |
| `assets/workflow-create.js` | 31,027 | 30,990 | **−37** |
| `assets/council-seats.js` | 7,642 | 7,606 | **−36** |
| `assets/execution-profiles.js` | 9,102 | 9,066 | **−36** |
| `assets/policy.js` | 12,829 | 12,793 | **−36** |
| `assets/research.js` | 8,128 | 8,092 | **−36** |
| `assets/market.js` | 10,234 | 10,199 | **−35** |
| `assets/oversight.js` | 16,502 | 16,467 | **−35** |
| `assets/sandbox.js` | 13,049 | 13,014 | **−35** |
| `assets/use-execution-profile-config.js` | 16,597 | 16,562 | **−35** |
| `assets/policy-dialogs.js` | 12,539 | 12,505 | **−34** |
| `assets/pulse.js` | 12,476 | 12,442 | **−34** |
| `assets/standing-form.js` | 11,294 | 11,260 | **−34** |
| `assets/surface.js` | 29,735 | 29,701 | **−34** |
| `assets/roster-form.js` | 54,640 | 54,607 | **−33** |
| `assets/Setup.js` | 21,023 | 21,032 | **+9** |
| `assets/Markdown.js` | 15,072 | 15,065 | **−7** |
| `assets/Data.js` | 17,691 | 17,696 | **+5** |
| `assets/data-dialogs.js` | 6,559 | 6,554 | **−5** |
| `assets/Voice.js` | 31,554 | 31,549 | **−5** |
| `assets/workflows.js` | 6,095 | 6,090 | **−5** |
| `assets/Workflows.js` | 5,284 | 5,279 | **−5** |
| `assets/Memory.js` | 24,795 | 24,791 | **−4** |
| `assets/field.js` | 1,216 | 1,213 | **−3** |
| `assets/Chat.js` | 46,609 | 46,611 | **+2** |
| `assets/Roster.js` | 33,798 | 33,796 | **−2** |
| `assets/directory.js` | 17,531 | 17,530 | **−1** |
| `assets/Schedules.js` | 16,447 | 16,448 | **+1** |
| `assets/Standing.js` | 13,015 | 13,016 | **+1** |
| `assets/standing.js` | 12,871 | 12,872 | **+1** |
| `assets/World.js` | 7,627 | 7,628 | **+1** |
| `assets/world.js` | 11,224 | 11,225 | **+1** |

The two new prefixes are the V2 gallery's own lazy chunk (`artifacts.js`, 7,086) and the shared chunk (`artifacts-workspace.js`, 17,106) that carries the preview dialog and the 3-pane file manager — BOTH shells import it; `Artifacts.js` (the legacy page's chunk) shrinks from 24,456 to 6,452 because the viewer and the file manager left it for that shared chunk. `BlobArtifact.js` grows (+1,963) and the shell's entry chunks move (`index.js` +4,505, `index.css` +563, `index.html` −79); `controls.js` no longer appears as its own prefix (−4,538), and the other 34 prefixes move by at most 49 bytes.

Three prefixes carry more than one chunk before and after: `assets/oversight.js` (2 files → 2) 16,502 → 16,467, `assets/sandbox.js` (2 → 2) 13,049 → 13,014 and `assets/skills.js` (2 → 2) 23,589 → 23,589.

The slice's own words resolve in one file, which is the measurement that says this bundle is this slice: `Search artifacts` and `— end of artifacts —` each appear in **exactly one** file under `dist/assets` — `artifacts-DEn4u3-Q.js` — and `Workspace folders` and `Artifact preview:` each in **exactly one** — `artifacts-workspace-fIgaEwxp.js`, the new shared chunk.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **165 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`8277ffc3`) and never from a remembered number — a
file that does not exist there counts 0 (which is how the three new production
files and the one new test file report) and a moved file reads its BEFORE from
the old path so a move would be measured as a move. Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs`
— agree on **every row, all three subtotals and the total** (15 lines each,
normalized: 0 differing).

**Group 1, the 10 files this slice touched: 2,349 → 2,885 production (+536)
and 83 → 1,450 tests (+1,367). Group 2, the five files it did not: 1,892 →
1,892 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/artifacts.ts` | 119 | 267 | +148 |
| `components/v2/knowledge/artifacts.tsx` *(new)* | 0 | 361 | +361 |
| `components/v2/knowledge/artifacts-viewer.tsx` *(new)* | 0 | 288 | +288 |
| `components/v2/knowledge/artifacts-workspace.tsx` *(new)* | 0 | 616 | +616 |
| `App.tsx` | 1,019 | 1,029 | +10 |
| `features/…/page.tsx` | 591 | 298 | **−293** |
| `features/…/Artifacts.tsx` | 13 | 16 | +3 |
| `features/…/FileManagerWorkspace.tsx` | 607 | 10 | **−597** |
| **group 1, production (8 files)** | **2,349** | **2,885** | **+536** |
| `lib/artifacts.test.tsx` | 83 | 336 | +253 |
| `src/v2artifacts.test.tsx` *(new)* | 0 | 1,114 | +1,114 |
| **group 1, tests (2 files)** | **83** | **1,450** | **+1,367** |
| `features/…/Artifacts.test.tsx` and `FileManagerWorkspace.test.tsx` and `Artifacts.lookslikepath.test.ts`, `nav.tsx`, `app/api/payloadtypes.ratchet.test.ts` (5 files) | 1,892 | 1,892 | **0** |
| **TOTAL over the 15 measured files** | **4,324** | **6,227** | **+1,903** |

**Split by what it is: production +536, tests +1,367.** Production is the
three new files (361 + 288 + 616 = 1,265) and the moved rules (+148), `App.tsx`
(+10) and `Artifacts.tsx` (+3) against the legacy page (−293) and the file
manager's move out of the feature (−597): 1,265 + 148 + 10 + 3 − 293 − 597 =
536. Tests are the new `v2artifacts.test.tsx` (+1,114) and the extended
`lib/artifacts.test.tsx` (+253): 1,114 + 253 = 1,367.

**The 15-file window is this slice's own, so its TOTAL is not a trend line
against 3f-3's 15-file window (7,213)** — the two windows do not contain the
same files.

**The five untouched files are a measured zero**, which is what "the legacy
tests, the legacy console's lazy import and the payload-types ratchet did not
move in this slice" means as a number rather than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium — 24 specs, 134 `test()` calls.

**Second local run: `134 passed` (1.9 m), `WEBUI-E2E PASS`, exit 0.** The
first local run failed one spec — `v2-council.spec.ts:199` ("the shared seat
editor round-trips a membership…"), where Escape did not close the shared
model picker nested in the seat editor (1 failed, 1 conditionally skipped —
`v2-policy.spec.ts:119`'s demo-daemon capability skip — 132 passed) — and
passed on the re-run; the spec and the shared dialog / picker it drives are
untouched by this slice, and its failure is the known nested-Dialog layer race
documented in `components/ui/v2/dialog.tsx`'s `isTopmostModal` comment (the
opposite half of the same window: the outer layer had not yet yielded its
Escape listener to the picker's layer). Both runs are reported here; CI, on
Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains
the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus one new surface and two shared V2 pieces.
- **The legacy surface's behaviour.** `page.tsx` keeps its chrome, its markup
  and its legacy cards; the shared dialog replaces the hand-rolled `Modal`
  viewer with the same metadata, previews, sandbox, fullscreen, download and
  delete, and the shared workspace is the same file manager the barrel
  exported.
- **The legacy tests.** `Artifacts.test.tsx` (10), `FileManagerWorkspace.test.tsx`
  (13) and `Artifacts.lookslikepath.test.ts` (5) are untouched and green.
- **`nav.tsx` and `app/api/payloadtypes.ratchet.test.ts`.** Untouched (measured
  zero, 1,892 → 1,892 with the three legacy tests): the legacy console keeps
  its lazy import, and the payload-types ratchet has no artifacts row to move.
- **The two R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts` is untouched and green — its legacy-primitive allowance is
  still the single `components/ui/feedback` entry, its dialog ledger is
  unchanged (the artifacts page never carried a hand-rolled `role="dialog"`,
  its viewer was the exempt shared `Modal`, and the V2 viewer is a Radix
  `Dialog`), and the native `<select>` count is still five, Artifacts carrying
  none.
- **`tokens.v2.test.ts`.** Untouched and green over the three new surfaces.
- **The wire.** `/api/artifacts`, `/api/artifact/raw` (`ref`, `mime`,
  `download=1`), `/api/artifact/collect` (`older_than_days: "30"`, `dry_run`),
  `/api/artifact/delete` (`id`), `/api/files/tree` and `/api/files/raw` keep
  their parameters, bounds, sentences and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Data & Files `artifacts` row gains the V2 surface and what it is; the `artifacts.ts` lib row names the moved rules; the `artifacts` feature line names the barrels, the legacy page and the shared V2 pieces |
| `architecture/NEXT.md` | the landed V2-3f-4 block (§5's numbers and no others), the shared dialog and workspace, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3f row (V2-3f-4 SHIPPED) and the O12 marker |
| `docs/CONSOLE-IA.md` | the Data & Files row says what the V2 artifacts surface is and where the rules live |

## 7. What comes next

**The rest of V2-3f, in O12's order:**

- **V2-3f-5 Memory** (`memory`) — last, because it is the section's only write
  surface (teach / revise / forget / prune / tidy / clean / promote / supersede
  / bulk_forget) and carries the cursor pager; a wrong slice there mutates
  durable memory.

The open IA question in `nav.tsx` is still open and is not a panel's.
