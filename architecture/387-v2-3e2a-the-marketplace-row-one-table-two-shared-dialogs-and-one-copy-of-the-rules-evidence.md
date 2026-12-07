# V2-3e-2a — Fleet, part two: the Marketplace row — one table, two shared dialogs, and one copy of the rules

> The **second slice of the Fleet section**, and the **first half of Capabilities**.
> It is also the first Fleet slice that **carries ledger debt**: the legacy
> marketplace page hand-rolled its own modal, and that entry is **paid in this
> slice** rather than deferred — `MarketModal` is deleted and both dialogs are
> drawn on the V2 Radix skin, which is what took
> `features/market/components/page.tsx` off the ledger in `src/ds.v2.test.ts`.
>
> Capabilities is **cut in two** (new decision **O11**): `market` (896 nonblank
> lines) and `execution-profiles` (1,177) are each a reviewable PR, and they share
> no rule. This slice is `market`; `execution-profiles` is V2-3e-2b.
>
> What it carries is the thing the whole section is built on: **the rules move up
> first**. The legacy page owned the filter, the order, the census, the trust
> sentence, the vet tone, every toast, both confirmation sentences and the
> window — none of which the V2 layer could reach (`src/boundaries.test.ts`, R2).
> They are now in `src/lib/market.ts`, and **the bundle proves there is one
> copy**: the legacy page's chunk and the V2 row's chunk both import the same
> `market-dialogs-*.js`.
>
> Evidence for [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md) §6 (the
> V2-3e row), §4.2 (R2) and the new O11. Predecessor:
> [386-v2-3e1-…](386-v2-3e1-the-sandbox-row-one-table-one-file-browser-two-journals-and-one-copy-of-the-rules-evidence.md).

---

## 1. What was there

| Piece | Nonblank lines (before) |
|---|---|
| `features/market/components/page.tsx` | 896 |
| `features/market/components/Market.test.tsx` | 176 |
| `features/market/lib/market.ts` | 96 |
| `features/market/lib/market.test.ts` | 16 |

The page owned **every rule it drew**, and its sibling `features/market/lib/market.ts`
owned the transport:

| Piece | What it was |
|---|---|
| the filter + the order | which packs a query, a category and the installed-only switch leave, and in what order |
| the census | how many packs, how many installed, how many signed, how many with an update |
| `marketTrustTitle` / the vet tone | what a signing posture is called, and how a pre-install verdict reads |
| the five toast builders | what an install, an uninstall, a source add, a source remove and a sync say |
| the two confirmation sentences | what an uninstall destroys, and what a source removal drops |
| `MARKET_PACK_WINDOW` / `MARKET_FEATURED_WINDOW` | `60` pack rows, `6` front-strip picks |
| `fetchPackDetails` / `streamMarket` / `stepFromFrame` | the pack read and the install/uninstall SSE stream |

**One thing was debt rather than merely ugly.** `features/market/components/page.tsx`
was on the hand-rolled-dialog ledger with **1** entry: a `MarketModal` — a `div`
with `role="dialog"` and `aria-modal`, an overlay that closed on click, and no
focus trap, no Escape handling and no focus restore — **drawn twice**, once as
the sources panel and once as the pack page (behind its own wrapper,
`PackDetailModal`). The ledger counted **1** because the attribute literal
appears once in the file; the debt was two dialogs. A V2 row that rendered its
own copy of that modal would have made it three.

**Four things were wrong.**

**A stream that closed without its final separator dropped the frame the caller
reads its result from.** `streamMarket` handed its buffer to `parseSSEChunk` and
kept the remainder, but never flushed it when the reader reported `done`. The
terminal `done` frame carries the install's result, so an install could complete
on the daemon and report nothing on the console.

**Only one install could look busy.** `busy` was a single pack name. Starting a
second install cleared the first's spinner, and the first's finish cleared the
second's — so a pack that was still installing could look idle, and a pack that
had finished could keep spinning.

**A pack's cached contents survived its own install.** `details` is keyed by pack
name and filled lazily; installing or uninstalling a pack changes its skills on
disk, and the cache was never invalidated — so the pack page that just installed
a pack showed the contents it had **before** it installed it.

**The pack page read a stale row.** The dialog was handed the `Pack` snapshot
captured when it was opened, so installing from inside the dialog left the
dialog's own Install button in place of Uninstall, on a pack that was now
installed.

**One thing was right and had to stay right:** the legacy gallery is a *featured
front strip above a card grid*. That is a layout, and this slice does not take
layouts away from the legacy shell — it takes **rules**.

## 2. The decisions this slice carried

### R2 — the rules move up, the row is built around them, and both surfaces read one copy

`components/` and `lib/` may not import a feature. A V2 Marketplace row therefore
could not have reused a single rule from `features/market/`: not the filter, not
the census, not a toast. So `src/lib/market.ts` is written **first** — it also
absorbs the old `features/market/lib/market.ts`, whose `features/market` home
the V2 layer could not reach at all — and the V2 row is built on it; the legacy
page is then pointed at the same file and loses its copies.

The rule is not only "move it" but "**move it and hold it**": every rule that
moved up has a test that fails when it is broken, and the mutation harness in
§5.1 is what asks whether those tests bite.

### C19 — a ledger entry is paid by deleting the hand-rolled modal, never by exempting it

`MarketModal` is gone, and so is its wrapper `PackDetailModal`. The two dialogs
live in `src/components/v2/fleet/market-dialogs.tsx`, on the V2 Radix skin, and
**both shells render them**: the V2 row and the legacy page. The operator sees
the same dialog either way, so a fix to one is a fix to both and there is no
second modal left to drift. `src/ds.v2.test.ts` loses the ledger entry in the
same slice — the entry went to zero and left, with a comment saying what used to
be there and why it is not.

The shared file also carries `MarketProgressList`, the streamed install/uninstall
steps. That is not a dialog, but it is the same kind of thing: one rendering both
shells draw, so a step that shows a red shield in one surface cannot show a green
tick in the other.

### C20 — the front strip's exclusion is a LAYOUT rule of the surface that draws the strip

`marketVisiblePacks(packs, filters)` answers "which packs match, in what order",
and it does **not** remove the front strip's picks. The legacy gallery draws its
six editor's picks above the grid and must not print them twice, so *that*
exclusion is the legacy page's own — `visible.filter(p => !featuredNames.has(p.name))`,
written where the strip is drawn. A surface with no strip (the V2 table) shows
every match.

This is the one place where a rule deliberately stayed behind. Putting the
exclusion in the shared rule would have made the V2 table silently lose the
packs the strip had shown, which is a layout decision wearing a rule's clothes.

### C21 — a modal dialog says it is modal

Radix 1.3.1 does not emit `aria-modal`. It hides the rest of the document
(`aria-hidden` on siblings) and it sets `role="dialog"`, but the attribute that
tells assistive technology *this is a modal* is simply not in its output. The
legacy `components/ui/Modal.tsx` did emit it, so the V2 migration had **silently
dropped an accessibility contract**: every V2 dialog in the console looked modal
and did not claim to be.

The browser found it, not the unit tests — jsdom will happily accept a dialog
that never says it is modal. `components/ui/v2/dialog.tsx` now sets
`aria-modal="true"` on the **modal** `DialogContent`, and a unit test asserts it:
*"opens the pack's page as a MODAL dialog, and Escape closes it"*.

**`DockedDialogContent` is deliberately untouched.** A docked panel beside the
content is not modal, and `v2talk.test.tsx` asserts the attribute's **absence**
there; that test still passes.

This fix reaches the dialogs of the slices already merged (approvals, policy,
overseer, council, sandbox, schedules, standing). It is additive, one attribute
and one comment line, and it is **flagged here rather than buried**: the change
is in a shared skin, not in this slice's own files.

### C22 — two installs can be in flight at once

`busy` is a `Set<string>` on **both** surfaces, and the test that holds it is
named for the behaviour: *"keeps BOTH installs busy at once"*.

### C23 — a stream that closes without its final separator still delivers its last frame

`streamMarket` decodes the tail, and if anything is left in the buffer it parses
it with a terminating blank line appended. The comment says why: the parser only
hands back a frame once it has seen the separator that ends it, and the terminal
`done` frame is the one the caller reads the install's result out of.

### C24 — a pack's cached contents die with the install, and the pack page reads the live row

Both surfaces call `dropDetails(p.name)` after a successful install **and** after
a successful uninstall, and both resolve the open pack against the current
catalogue (`packs.find(p => p.name === detailPack.name) ?? detailPack`) so a
dialog opened before an install shows the row as it is now.

## 3. What this slice built

### 3.1 The shared rules — `src/lib/market.ts` (**440 nb**, new)

It replaces `features/market/lib/market.ts` (96 nb), which is deleted along with
its 16-line test.

| Export | What it owns |
|---|---|
| `Pack`, `MarketSource`, `VetReport`, `PackDetails`, `MarketStep`, `MarketFilters`, `SortKey`, `MarketToast` | the wire shapes the surfaces read, indexed from the generated rows |
| `MARKET_PACK_WINDOW` | `60` — one number, both surfaces |
| `MARKET_SORTS` | the three orders, in the order the picker lists them |
| `compactCount(n)` | `1_200` → `1.2k`, and the decade boundary where the decimal drops |
| `marketPackContents(p)` | the three numbers every surface prints |
| `marketCensus(packs)` | packs · installed · signed · updates — **over the whole catalogue, never over the render window** |
| `marketCatalogueSentence`, `marketSourceSentence` | the two lead sentences, pluralised in the operator's own words (`1 pack`, not `1 packs`) |
| `marketCategories(packs)` | `"all"` plus every category the catalogue actually has |
| `marketFilterActive(query, category, installedOnly)` | whether any filter is on — the strip only fronts the unfiltered gallery |
| `marketFeatured(packs)` | the editor's picks, capped at the module-private `MARKET_FEATURED_WINDOW` (`6`) |
| `marketVisiblePacks(packs, filters)` | the filter and the order — §2 C20 |
| `marketTrustTitle(signed)` | `Signed — publisher-attested bytes` / `Unsigned — installable, but no publisher signature` |
| `marketVetTone(verdict)` | tone, label **and icon** for a pre-install verdict; an unknown verdict is *unreviewed*, never clean |
| `marketFindingTitle(n)`, `marketFindingTone(severity)` | the findings tooltip, and how one finding's severity reads |
| `marketReadme(details)` | the first skill's `SKILL.md` that actually has a body, frontmatter stripped |
| `marketInstallToasts`, `marketUninstallToasts`, `marketSourceAddedToasts`, `marketSourceRemovedToasts`, `marketSyncToasts` | the five messages, as data |
| `marketUninstallConfirm(name)`, `marketRemoveSourceConfirm(name)` | one object each — `title`, `message`, `confirmLabel`, `danger` — both surfaces |
| `fetchPackDetails`, `streamMarket`, `stepFromFrame` | the pack read and the install/uninstall stream — §2 C23 |

`MARKET_FEATURED_WINDOW` stays **module-private**: no surface reads it, so no
surface can disagree about it. The legacy page reads the picks, and
`marketFeatured` is what says how many there are.

`marketVetTone` returns its **icon** from the lib, which departs from the
discovery note that icons belong to the surface. The reason is the same as the
rest: a verdict that paints a green tick in one surface and a red shield in the
other is two different promises about one fact.

### 3.2 The shared dialogs — `src/components/v2/fleet/market-dialogs.tsx` (**451 nb**, new)

- **`MarketSourcesDialog`** — the remote marketplaces panel: what is wired, what
  a sync reports, the pinned-signer indicator, and the add form. The form's
  fields are the **dialog's own state**, and `onAdd` resolves `true` only when
  the daemon accepted the source, so a rejected URL keeps what the operator
  typed instead of wiping it.
- **`MarketPackDialog`** — the pack's own page: the security review in full with
  each finding's severity, the three contents columns, and the README rendered.
  It is a dialog rather than a route because a pack is not an address — the
  operator opens it from a row, reads it, and returns to the same row.
- **`MarketProgressList`** — the streamed install/uninstall steps as they land.

Every sentence, tone and threshold these dialogs draw with comes from
`lib/market.ts`; the file is presentation only.

### 3.3 The V2 row — `src/components/v2/fleet/market.tsx` (**611 nb**, new)

Built on the V2 primitives only (`Page`, `StatGrid`/`StatTile`, `Table`, `Field`,
`Select`, `Switch`/`Label`, `FilterChips`, `Button`, `Badge`):

- **four tiles above the table** — Packs · Installed · Signed · Updates waiting —
  so the census is read before the rows, and computed over the full catalogue so
  pressing *load more* cannot move a number;
- **a pack table** — Pack · Category · Contents · Installs · Actions — where the
  pack name is the control that opens the pack's own page, and a busy pack's
  streamed progress renders as a full-width row beneath it;
- **one filter row** — search, the order picker, the installed-only switch (only
  offered when something is installed) and the category chips (only offered when
  the catalogue has more than one category);
- a **60-row window** with a real *Load N more packs*, reset on every filter
  change so a new result set starts at the top;
- **its own states** — a failed read is reported with a real retry, an empty
  catalogue says how to fill it, and a filter that matched nothing says so;
- the **Sources** action and a reload button in the page header.

### 3.4 The legacy page — 896 → **619 nonblank lines** (−277)

Its filter, its order, its census, its trust sentence, its vet tone, all five
toast builders, both confirmation sentences, both window constants and the whole
of `features/market/lib/market.ts` are **gone**; it imports them from
`src/lib/market.ts`. `MarketModal` is gone; it renders the two shared dialogs
and the shared progress list. It keeps its featured strip, its card grid, its
native `<select>` and its legacy primitives — and it inherits every correction
in §2, because it reads the same rules.

### 3.5 The routing

`src/App.tsx` gains a lazy `MarketV2` chunk and one more `v2FleetView` branch
(`v2 && active === "market"`). `src/ds.v2.test.ts` loses its market ledger entry
and gains a comment recording what used to be there (+4 nonblank lines net).

## 4. The gates

| Gate | Count |
|---|---|
| `src/lib/market.test.ts` | **69 tests** |
| `src/v2market.test.tsx` | **25 tests** (22 on the V2 row, 3 on the legacy page) |
| `features/market/components/Market.test.tsx` | **8 tests** |
| `frontend/e2e/v2-market.spec.ts` | **7 tests** |

The 102 unit tests are counted two ways: vitest reports **3 files / 102 tests**,
and the files hold 69 + 25 + 8 = 102 `it(` blocks. The full gate set the mutation
harness runs is **6 files / 124 tests** — the same 102 plus `ds.v2.test.ts` (9),
`boundaries.test.ts` (2) and `tokens.v2.test.ts` (11).

The browser spec covers: the row mounting with its census and its pack table; the
search, the category chip and the installed-only switch; the pack page being a
real dialog that Escape closes; a catalogue read that failed being reported with
a real retry; uninstalling naming its blast radius, a decline changing nothing,
and a confirmation streaming to the end; one test with **no route in the way**
that reads the real daemon's own sources; and the legacy page opening the **same**
pack page, where Escape also closes it.

Gates that already held and still hold: `boundaries.test.ts` (R2),
`tokens.v2.test.ts` (no raw colour literal, no legacy flat colour),
`ds.v2.test.ts` (no hand-rolled role, no legacy primitive in the V2 layer),
`payloadtypes.ratchet.test.ts`, `knip` (`npm run deadcode` → `{"issues":[]}`).

### 4.1 The browser spec was wrong twice, and the app was not

The market spec needed three runs to reach 7/7, and both failures were the
**spec's**, which is worth saying plainly because a green third run otherwise
looks like luck:

1. Run 1 — 5/7. The pack page had no `aria-modal` (that was the real defect of
   §2 C21, and it was fixed in the skin), and the legacy assertion
   `getByText("Featured")` hit **two** elements: the native `<select>`'s option
   and the strip's own label. Fixed by scoping to the section.
2. Run 2 — 5/7. `getByText("risky")` matched **three** things (`skill:risky`,
   `risky does things`, and the badge `Risky`), and the legacy strip's card is a
   `<div onClick>` with no role, so `getByRole("button", { name: … })` waited
   five minutes and retried three times. Fixed by naming the exact strings and
   clicking the pack's name inside the strip.
3. Run 3 — **7/7**, `V2-3E2A E2E PASS`.

## 5. The proof

### 5.1 The mutation harness — 90 mutations, all caught, run three times

`.temp_files/v2_3e2a_mutate.ps1` breaks every rule this slice added or moved and
asks the gates to notice. The gate set is **the same six files for every
mutation**: `src/lib/market.test.ts`, `src/v2market.test.tsx`,
`src/features/market/components/Market.test.tsx`, `src/ds.v2.test.ts`,
`src/boundaries.test.ts`, `src/tokens.v2.test.ts`. Outcomes are classified
`CAUGHT` / `ESCAPED` / `BUILDERR` / `NO-TESTS` / `BAD-COMMAND` / `UNKNOWN`, and a
`CAUGHT` must be **the test that owns the rule** — its name carries the expected
text — so a crash or a neighbour's failure is never counted as a catch.

| Target | Mutations |
|---|---|
| `src/lib/market.ts` | 55 (01–54, 89) |
| `src/components/v2/fleet/market.tsx` | 24 (55–73, 83–87) |
| `src/features/market/components/page.tsx` | 6 (78–82, 90) |
| `src/components/v2/fleet/market-dialogs.tsx` | 4 (74–76, 88) |
| `src/components/ui/v2/dialog.tsx` | 1 (77) |

The last eight are not rule mutations but **gate** mutations: a hand-rolled
`role="listbox"` and a native `<select>` in the V2 row, a legacy primitive in the
V2 row, a raw colour literal, a legacy flat colour, a hand-rolled dialog in the
shared file, and a feature import in each of the shared layer and the legacy
page. Each must be caught by the gate that exists to catch it.

**Runs 2 and 3 agree line for line.** Both reports are 277 lines; every line is
identical except the elapsed time (498 s and 521 s). Both end
`EVERY MUTATION WAS CAUGHT`, exit 0.

#### 5.1.1 The first run let one mutation through, and it was the harness lying to itself

Mutation 77 removes `aria-modal="true"` from the V2 dialog skin. It
**ESCAPED** — and the reason is that the mutation had already removed the
attribute **from the comment above the JSX**, where the literal appeared first.
The regex `\s+aria-modal="true"` matched prose, deleted prose, and left the
attribute on the element. A mutation that reports `APPLIED` while changing
nothing the gate can see is the harness's own bug, and the correct response is to
fix the harness, never to accept the escape.

Two changes: the comment no longer contains the attribute's literal text (it
says what the attribute is *for* instead), and the regex requires the leading
whitespace that only the JSX attribute has. Runs 2 and 3 then caught mutation 77
by name — `page as a MODAL dialog, and Escape closes it`.

### 5.2 The residue scan — byte-exact, and shown to bite

The harness restores the tree in `finally`. That is the harness's word about
itself, so the residue scan asks the **tree**: it compares the five files this
slice's mutations touch **byte for byte** against a baseline copy taken before
the run, and then re-runs the six gates and a whole-frontend typecheck.

The baseline-copy design is deliberate. The previous slice's scan counted
markers and had to be tightened twice because a mutation's text also existed
**legitimately** in the file; a question of the form "how many times does this
line appear?" can only ever be answered by someone who already knows the answer.
Comparing against a copy asks a question with no prior knowledge in it.

A scan that was just made to pass proves nothing unless it is shown to fail on
what it is meant to catch, so `.temp_files/v2_3e2a_residue_probe.ps1` rebuilds a
leftover — mutation 50's text restored into `src/lib/market.ts` — and asks the
same questions of the mutated tree:

```
A (pristine) exit=0
B (mutation 50 left behind) exit=1
  caught on src/lib/market.ts, as it should be

THE SCAN BITES: a pristine tree passes, a one-line leftover is rejected on the right file
```

The scan then ran against the real tree:

```
compared 5 file(s) against the baseline

NO RESIDUE — the tree is the tree the gates were asked about
```

exit 0.

### 5.3 The bundle — and a second witness for the restore

`kernel/webui/dist` is committed and CI rebuilds it on Linux and diffs it, so the
bundle is measured, not assumed:

| | base `dcf87c3f` | this slice | delta |
|---|---|---|---|
| files | 145 | 147 | +2 |
| total bytes | 2,858,011 | 2,872,489 | +14,478 |
| `index-*.js` raw / gzip | 217,381 / 68,379 | 217,678 / 68,444 | +297 / +65 |
| `index-*.css` raw / gzip | 138,154 / 21,376 | 138,569 / 21,398 | +415 / +22 |
| legacy `Market-*.js` | 22,801 (gzip 6,519) | 12,726 (gzip 3,984) | −10,075 (−2,535) |
| new `market-D_nhGspq.js` (the V2 row) | — | 10,234 (gzip 3,514) | new |
| new `market-dialogs-DrVHdoPs.js` (the shared dialogs + the rules) | — | 13,607 (gzip 4,388) | new |

The legacy page's chunk loses **10,075 B raw / 2,535 B gzip** because it no
longer carries the rules, the modal and the transport; the two new chunks cost
23,841 B raw / 7,902 B gzip together. Raw bytes are not the argument here — one
copy of the rules in a chunk both surfaces load is.

**One copy, proven in the bundle.** `Market-Zr0ZMk3c.js` (the legacy page) and
`market-D_nhGspq.js` (the V2 row) **both** import `market-dialogs-DrVHdoPs.js`.
The claim is checked the other way round too: the strings `Most installed`,
`Its skills are quarantined`, `Its cached catalogue is dropped`,
`publisher-attested bytes`, `No risky patterns found` and `Source added` each
appear in **exactly one** chunk — the shared one.

**The restore is confirmed by the bundle too.** The dist was rebuilt after the
mutation runs and its SHA-256 manifest compared with the build taken before
them: 147 files, **byte-identical**. A restore that had silently lost a line
would have moved the bundle.

### 5.4 The lines (nonblank, both sides measured the same way)

| File | Before | After | Delta |
|---|---|---|---|
| legacy Market page | 896 | 619 | −277 |
| legacy Market test | 176 | 196 | +20 |
| `lib/market.ts` (the rules, moved) | 96 | 440 | +344 |
| `lib/market.test.ts` (the rules' test, moved) | 16 | 583 | +567 |
| the V2 Marketplace row (new) | 0 | 611 | +611 |
| the shared dialogs (new) | 0 | 451 | +451 |
| `v2market.test.tsx` (new) | 0 | 520 | +520 |
| `e2e/v2-market.spec.ts` (new) | 0 | 375 | +375 |
| the V2 dialog skin | 201 | 215 | +14 |
| `App.tsx` | 917 | 929 | +12 |
| the `ds.v2` ledger | 363 | 367 | +4 |
| **total** | **2,665** | **5,306** | **+2,641** |

Both sides were produced by the same script and then re-measured by a second,
independent one; the two agree exactly. The base column is the committed tree at
`dcf87c3f`, not a recollection.

The number is not small, and it should not be read as a regression: the slice
adds a second surface **and** 1,478 nonblank lines of new tests for it (583 +
520 + 375), while the legacy page loses 277. The rules themselves grew from 96 to
440 lines because the old `features/market/lib/market.ts` held only the
transport — every sentence, tone and threshold was inline in the page.

### 5.5 The tree

| Gate | Result |
|---|---|
| `npm run typecheck` (src + e2e) | clean |
| the six gate files | **6 files / 124 tests passed** |
| full vitest (from `frontend/`) | **190 files / 2,018 tests passed** |
| `npm run deadcode` (knip) | `{"issues":[]}`, exit 0 |
| `npm run test:coverage:voice` | 7 files / 77 tests, 100% statements · branches · functions · lines |
| `e2e/v2-market.spec.ts` | 7 / 7 |
| full Playwright suite | **93 passed, 1 skipped, 0 failed**, exit 0 |
| `go test ./tools/openapi/` | ok |
| `staticcheck ./...` | clean (with `GOTOOLCHAIN=go1.27.1`) |
| `go run ./tools/docsindex` | OK |
| `go run ./tools/structure-md -check` | clean |
| `gitleaks` — whole history | 3,051 commits, no leaks |
| `gitleaks` — working tree `frontend/`, `architecture/`, `docs/` | no leaks |

## 6. What did not change

- **The legacy Marketplace page is not deleted.** It keeps its featured strip,
  its card grid and its legacy primitives, and it reads the rules and the
  dialogs. It goes in V2-4 with the rest of the legacy shell.
- **The strip exclusion stays in the legacy page** (§2 C20) — a layout decision
  belongs to the surface that draws the layout.
- **No `useMarket` hook.** The orchestration — load, sync, add/remove a source,
  run a stream, drop the caches — is ~180 lines and is written **twice**, once
  per surface, on purpose. A shared hook would have been a scope expansion into a
  refactor the plan does not ask for, and the mutation harness shows the
  duplication costs nothing in correctness. It is named here so the next slice
  can decide deliberately rather than discover it.
- **No CHANGELOG entry** — V2 slices have none in the current practice.
- **The IA question is still open**: whether `agents` and `roster` stay two nav
  rows or become two tabs of one, and what the rail calls the section. This slice
  does not touch `nav.tsx`.

### Flagged, out of scope, not changed

- **The legacy featured strip's card is a `<div onClick>`** — no `role`, no
  `tabIndex`, no keyboard path. The V2 row's pack name **is** a real `<button>`,
  and the strip goes away with the legacy shell, so this was left alone rather
  than half-fixed in a slice whose point is elsewhere. The e2e spec clicks the
  pack's name inside the strip.
- **`src/components/ui/v2/dialog.tsx`** now carries `aria-modal="true"` on the
  modal content — which changes the accessibility contract of **every** V2 dialog
  already merged, not only this slice's (§2 C21).
- **A failed `fetchPackDetails` stays failed for the session.** The catch stores
  an empty `PackDetails`, and the key now exists, so `ensureDetails` will not
  retry. The pack page shows an empty contents panel with no explanation. This is
  inherited from the legacy page and was not changed.
- **The native `<select>` count stays at 7.** The legacy page keeps its own
  order picker; the V2 row uses the Radix `Select`. The `ds.v2.test.ts` ceiling
  is unchanged because the V2 layer added none.
- **`pubkey` is not sent when adding a source**, and **an install does not send
  `version`.** Both are pre-existing, and both are daemon-contract questions
  rather than console ones.
- **`frontend/src/features/market/components/Market.tsx`** carries a comment
  naming `features/market/index.ts`, which does not exist. The file is CRLF and
  was not touched.
- **`frontend/e2e/v2-council.spec.ts`** — the stacked-dialog Escape race noted in
  the previous slice's evidence is still **unmeasured**; the full run in §5.5
  passed, which is one observation, not a measurement.
- **`architecture/11-frontend-console.md` §6.4** — the `src/lib/` table still
  misses `approvals.ts`, `policy.ts`, `schedules.ts` and `standing.ts`. This
  slice added only its own entry (`market.ts`).

## 7. What comes next

The Fleet section continues by surface:

1. **V2-3e-2b Execution profiles** (1,177) — `types.ts` moves to `lib/`, and the
   two `@pin` lines in `payloadtypes.ratchet.test.ts` (`:301`, `:311`) move with
   it in the same slice
2. **V2-3e-3 Skills** (992)
3. **V2-3e-4 the Fleet rules move up** — `roster/*`, `agentlive`, `agentactivity`
   into `lib/` (ten copy-pairs)
4. **V2-3e-5 Agents (Directory) + `Fleet.tsx`**
5. **V2-3e-6 Roster** — the two ledger dialogs close
6. **V2-3e-7 AgentDetail / AgentPage**
