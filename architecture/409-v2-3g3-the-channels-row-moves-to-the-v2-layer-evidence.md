# V2-3g-3 — Connect, part three: the Channels row moves to the V2 layer

V2-3g is the **Connect** section. This slice is **V2-3g-3: Channels**
(`channels`) — the communication hub with its multi-account connect forms, the
third surface of the section.

This slice moves **Connect › Channels** (`channels`) behind the flag, writes its
**connect dialog ONCE** as a shared Radix dialog for both shells, and moves the
surface's **rules UP** to `src/lib/channels.ts`.

They arrive as **one legacy view**, its barrel and the types file this slice
absorbs:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/channels/components/page.tsx` | 693 | glass cards, legacy `Page` / `Card` / `Button` / `Input` / `Badge` / `SkeletonList`, `LogHistoryPanel`, the hand-rolled `ChannelModal` (`role="dialog"`, manual Escape listener, overlay) and the inline `ConnectForm`, a local `POPULAR_CHANNELS`, the slug regex and local rule copies | the Channels page: channels fetch, census and grid order, the start-here hero, channel cards (status, roundtrip, transport, direction, media chips, docs link), the account manager (edit, remove, test, add), the connect form (setup steps, account name, fields, OAuth panel, gateway QR/probe), the delivery log |
| `features/channels/components/Channels.tsx` | 17 | — | the barrel: re-exports `Channels`, `POPULAR_CHANNELS` and the view types |
| `features/channels/components/types.ts` | 57 *(deleted)* | — | the view types (`ChannelField`, `MediaCaps`, `ChannelProbe`, `ChannelAccount`, `ChannelRow`) — deleted here; they live in `lib/channels.ts` now |
| `lib/channels.ts` | *(new)* | — | the pure rules module this slice creates (R2): the view types, `POPULAR_CHANNELS`, the copy and every rule the surface carries |

**The legacy page stays.** `nav.tsx` lazy-imports
`features/channels/components/Channels` for the legacy console (no `?v2=1`) and
the e2e markers point at it, so the V2 surface is a new file under the flag, not
a deletion — the same call the earlier slices made. What left the legacy page is
its hand-rolled `ChannelModal`, its inline `ConnectForm` and every local rule
copy; its chrome and its markup stay.

The legacy test (`features/channels/components/Channels.test.tsx`
198 → 200 nonblank / 7
tests — the same seven tests) is updated to pin the wire path and the hero gate
and is green. The test files this slice touches are `lib/channels.test.ts` (new,
607 nonblank / 34 tests), `v2channels.test.tsx` (new,
1,378 nonblank / 48 tests), `ds.v2.test.ts`
(436 → 440), `v2chains.test.tsx` (791 →
791), `app/api/payloadtypes.ratchet.test.ts`
(785 → 786) and `app/api/viewtypes.ratchet.test.ts`
(184 → 184).

## 1. What was there

Three facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/connect/` therefore could not read
   a single rule the legacy page carried — the row and account view types, the
   account normaliser, the status and roundtrip verdicts, the grid ordering, the
   counts and the census, the media views and direction wording, the account
   seed and slug rule, the field-write builder, the save / test / remove / OAuth
   / gateway / QR wording and payloads, and the delivery-log row. They move UP
   to `src/lib/channels.ts` and BOTH shells read the one copy. The five view
   types also leave `features/channels/components/types.ts`, which is deleted.
2. **The connect form lived in the old provider.** The legacy page carried a
   hand-rolled `ChannelModal` (`role="dialog"`, manual Escape listener, overlay)
   wrapping the inline `ConnectForm` — the old provider's hand-rolled overlay,
   with no Radix contract of its own, and the one `role="dialog"` debt the
   `ds.v2` ledger still listed for this feature. Writing the form **once** as a
   Radix `Dialog` on the V2 skin lets both shells open the same copy and pays
   that debt.
3. **A channel is a kind with accounts.** The daemon reports one row per channel
   kind (`fields`, `accounts`, `probe`, `media`, `connect_method`,
   `setup_steps`); the gateway pair needs a probe → QR roundtrip, OAuth channels
   need a start → poll loop, and the delivery log is a cursor-paged webhook log
   beside the grid. The V2 surface had to draw all of that on the V2 layer
   without inventing a second copy of the rules.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/channels.ts` (new, 529 nonblank) holds:

- the row and account view types narrowed from the generated set: `ChannelField`,
  `MediaCaps`, `ChannelProbe`, `ChannelAccount` and `ChannelRow` (moved here
  from `features/channels/components/types.ts`, which is gone);
- the copy: `POPULAR_CHANNELS` (`telegram`, `email`, `slack`, `discord`,
  `whatsapp`), `CHANNELS_START_HERE`, `CHANNELS_EMPTY_TITLE` /
  `CHANNELS_EMPTY_HINT`, `CHANNEL_ACCOUNT_SLUG_ERROR`,
  `CHANNEL_ACCOUNT_NAME_PLACEHOLDER`, `CHANNEL_SAVE_HINT`, `CHANNEL_NO_FIELDS`,
  `CHANNEL_STEPS_TITLE`, `CHANNEL_TEST_LABEL`, `CHANNEL_TEST_TEXT`,
  `CHANNEL_TEST_NOT_LIVE_TOAST`, `CHANNEL_ACCOUNT_REMOVED_TOAST`,
  `CHANNEL_REMOVE_ACCOUNT_TITLE`, `CHANNEL_REMOVE_MESSAGE`, the QR and gateway
  sentences (`CHANNEL_QR_ALT`, `CHANNEL_QR_CAPTION`, `CHANNEL_QR_NO_IMAGE`,
  `CHANNEL_GATEWAY_PROBE_FAILED`), the OAuth sentences
  (`CHANNEL_OAUTH_CLIENT_MISSING`, `CHANNEL_OAUTH_INSTANCE_MISSING`,
  `CHANNEL_OAUTH_OPENING`, `CHANNEL_OAUTH_WAITING`, `CHANNEL_OAUTH_CONNECTED`,
  `CHANNEL_OAUTH_START_FAILED`, `CHANNEL_OAUTH_AUTHORIZE_FAILED`,
  `CHANNEL_OAUTH_TIMED_OUT`) and the delivery-log sentences
  (`CHANNELS_DELIVERY_TITLE`, `CHANNELS_DELIVERY_PAGE`, the loading / empty /
  filtered-empty / end lines);
- the status rules: `channelInstanceKey` (bare kind for the default account, `#`
  for a named one), `channelAccounts` (a null list reads as an account of its
  own), `ChannelStatusView` / `channelStatus` (`live` > `configured·restart` >
  `needs setup`), `ChannelRoundtripView` / `channelRoundtrip`;
- the grid and the census: `channelGridOrder` (live, configured, popular, then
  alphabetically), `ChannelCounts` / `channelCounts` (all five counts),
  `channelCensus`, `channelCarriesMedia`, `ChannelMediaView` /
  `channelMediaViews` (with the hover sentences), `channelDirectionLabel`,
  `channelAccountCountLabel`;
- the connect form's rules: `channelNewAccount`, `channelDraftSeed` (non-secret
  values only), `channelAccountNameError` (blank = default; else the slug rule),
  `ChannelFieldWrite` / `channelFieldWrites` (pinned, untouched and empty-secret
  fields skipped), `ChannelToast` / `channelSaveToast`, `channelAccountTitle`,
  `channelShowSteps`, `channelRemovePayload` / `ChannelRemoveConfirm` /
  `channelRemoveConfirm`, `channelTestPayload` / `channelTestSentToast` /
  `channelTestFailedToast` / `channelTestButtonTitle`;
- the OAuth rules: `channelIsQR`, `channelIsOAuth`, `channelOAuthInstanceField`,
  `channelOAuthInstance`, `channelOAuthRedirectURI`, `channelOAuthProblem`,
  `ChannelOAuthStartBody` / `channelOAuthStartPayload` /
  `channelOAuthStatusPayload`, `channelOAuthConnectedToast`;
- the gateway and QR rules: `ChannelGatewayArgs` / `channelGatewayArgs`,
  `ChannelGatewayResult` / `channelGatewayResult`, `ChannelGatewayVerdict` /
  `channelGatewayVerdict`, `ChannelQrImage` / `channelQrResult`,
  `channelQrVisible`;
- the delivery-log row: `ChannelDeliveryRow` / `channelDeliveryRow`,
  `channelDeliveryLoadMoreLabel`, `channelDeliveryMoreError`.

The legacy page now imports `@/lib/channels` and keeps its own chrome; the V2
surface and its shared dialog import the same copy; the barrel re-exports
`POPULAR_CHANNELS` and the view types from the lib.

### D2 — one implementation, two shells: the connect dialog is a shared Radix dialog

`components/v2/connect/channels-dialogs.tsx` (new, 492 nonblank)
holds `ChannelConnectDialog` **once**:

- a Radix `Dialog` (`open` / `onOpenChange`, size `md`) with the title from
  `channelAccountTitle(row.display, isNew, account.label)` (`Add X` / `Edit X ·
  label`) and the `CHANNEL_SAVE_HINT` description;
- the state is re-seeded whenever the dialog is (re)opened for an account: the
  label draft, the field draft from `channelDraftSeed(account)`, the setup-steps
  disclosure from `channelShowSteps(row, isNew)` and the OAuth instance from
  `channelOAuthInstance(account, row.kind)`;
- the **setup steps** disclosure (when the row has steps): a real button with
  `aria-expanded`, the ordered list when open and the `docs` link;
- the **account name** field only while adding: `Account name (optional)`
  label, placeholder, `aria-label="Account name"`;
- the **OAuth panel** when `channelIsOAuth(row)`: the instance URL input only
  for kinds with an instance field (`aria-label="Server instance URL"`), the
  client id / secret inputs, the redirect URL, `Connect with X`, the status line,
  the inline `role="alert"` error, and the check → start → poll loop (75 polls,
  2 s apart) that toasts the connected message, calls `onSaved` and closes;
- the **fields**: a `Label htmlFor` per field, the required marker (`*` plus an
  sr-only `required`), `(set in environment)` and the disabled input for pinned
  fields, a password input with the stored placeholder for a set secret, the
  help text, and the draft seeded from `channelDraftSeed`;
- the **gateway QR / probe panel** when `channelIsQR(row)`: Check connection
  (disabled while probing or without the gateway URL), the verdict sentence,
  Show QR once `channelQrVisible`, the QR image with its alt and caption, and the
  failure sentence;
- the **footer**: Cancel (closes without saving) and Save — `channelAccountNameError`
  blocks with an error toast, `channelFieldWrites` builds the `/api/channel/account/set`
  posts, `channelSaveToast` toasts the result (or "No changes to save"), and a
  failed post toasts as an error and keeps the dialog open.

**The legacy page opens the same dialog.** Its `ChannelModal` and inline
`ConnectForm` are gone; `page.tsx` keeps its own chrome, its legacy glass cards,
`SkeletonList` and `LogHistoryPanel`, and renders the shared dialog exactly as
the V2 surface does.

### D3 — the V2 Channels surface

`components/v2/connect/channels.tsx` (new, 522 nonblank) draws the same
contract on the V2 layer:

- the **`Page`** — icon `Radio`, literal title `Channels` (the design-system
  guard reads literal `<Page title="…">` and matches it to the nav label),
  description from `channelCensus(rows)` once loaded, width wide, and a `Refresh`
  action (disabled while loading or before the first answer);
- the **states**: `ErrorState` with a retry that reloads; the shared
  `LoadingState` labelled `Channels` until the list arrives; the shared
  `EmptyState` with `CHANNELS_EMPTY_TITLE` / `CHANNELS_EMPTY_HINT`;
- the **start-here hero** when `counts.configured === 0`: `CHANNELS_START_HERE`
  and a chip per popular channel that is in the list, opening that channel's
  card;
- the **grid** — a `ul aria-label="Channels"` of sections in `channelGridOrder`
  order, each `section aria-label={row.display}` with the `h2` display, the
  status `Badge` (a live pulse dot when live), the roundtrip `Badge`, the account
  count label when there is more than one account, the description, the
  transport `Badge`, the direction icon and label, the media chips (image / mic
  icon with the direction arrows and the hover title), the docs link, and the
  `Manage` / `Connect` button that opens the account manager;
- the **account manager** — one row per account (label or `default`, status and
  roundtrip badges, `Edit`, and a `Trash2` remove for a labelled account only
  that asks `channelRemoveConfirm` first, posts `channelRemovePayload` and toasts
  `CHANNEL_ACCOUNT_REMOVED_TOAST`), the test row (`CHANNEL_TEST_LABEL`, a
  recipient input for duplex channels, `Send test` disabled unless the account is
  live, titled with `channelTestButtonTitle`, posting `channelTestPayload` and
  toasting the sent / failed sentence) and `Add account`;
- the **delivery log** section (`aria-label={CHANNELS_DELIVERY_TITLE}`) backed by
  `useWebhookLogPager(CHANNELS_DELIVERY_PAGE)`: the loading, plain-empty and
  filtered-empty sentences, one row per entry from `channelDeliveryRow` (channel,
  event, the 2xx / non-2xx verdict badge, the time), `Load 50 more`, the end
  marker and the more-error `role="alert"` line;
- the **shared dialog** — `ChannelConnectDialog` keyed by the instance key (and
  `#new` while adding), rendered only while a form is open, reloading the list
  after a save.

Every sentence comes from `lib/channels.ts`. The legacy page keeps the legacy
primitives while the V2 surface draws on the V2 layer.

### D4 — the discovery run and the corrections

Run A (216 rows, 2154 s) was the discovery run: **210 CAUGHT, 5 ESCAPED**
**(m141, m142, m147, m185, m198) and 1 UNKNOWN (m209)** and no other class.
Three escapes were equivalent mutants, two were real gaps, and the UNKNOWN was
a mislabeled `own` rather than a miss:

- **m141** replaced the dialog's `useState` initializer
  (`() => channelDraftSeed(account)`) with `({})`. The dialog's `useEffect`
  re-seeds the draft on mount (`setDraft(channelDraftSeed(account))`), so the
  initializer is overwritten before any assertion — an equivalent mutant. It now
  targets the effect's line (`setDraft({})`), and the row is **CAUGHT by *"posts
  the seeded non-secret fields when saving an edit"***.
- **m142** replaced the steps initializer (`() => channelShowSteps(row, isNew)`)
  with `false` — overwritten by the effect the same way. It now targets the
  effect's line (`setShowSteps(false)`), and the row is **CAUGHT by *"opens the
  setup steps for a new account and toggles them; edit starts collapsed"***.
- **m147** passed `label` instead of the trimmed `lbl` to
  `channelOAuthStartPayload`. The lib trims the label itself
  (`label: label.trim()`), so both arguments produce the same body — an
  equivalent mutant. It now targets the validation input
  (`channelOAuthProblem(row.kind, "ok", oauth)`), and the row is **CAUGHT by
  *"checks the Mastodon instance URL and the account slug before starting"***.
- **m185** replaced the field input's fallback (`draft[f.env] ?? (f.secret ? ""
  : f.value || "")`) with `""`. `channelDraftSeed` already seeds every
  non-secret value and secrets fall back to `""` on both sides, so the arm is
  unreachable — an equivalent mutant. It now targets the masked type
  (`type={f.secret ? "password" : "text"}` → `type="text"`), and the row is
  **CAUGHT by *"labels each field, seeds non-secret values, masks stored secrets
  and marks pinned/required"***.
- **m198** replaced the legacy page's `getJSON("/api/channels")` with
  `"/api/channels/v1"`. The legacy test mocked `getJSON` without asserting the
  path, so the wrong endpoint went unnoticed. The listing test now asserts
  `expect(getJSON).toHaveBeenCalledWith("/api/channels")`, and the row is
  **CAUGHT by *"lists channels with connected / needs-setup state"***.
- **m209** replaced the legacy page's `channelCounts(rows || [])` with a literal
  all-zero count. It was caught, just not by the test its `own` named: the zero
  count forces the start-here hero on a configured channel, duplicating the
  channel name, which fails the listing test while the OAuth test (whose fixture
  is unconfigured and expects the hero) still passes. The `own` string now names
  **"lists channels with connected / needs-setup state"**, and that test also
  asserts the hero is absent on a configured channel; the row is **CAUGHT**.

The six rows were probed together (`-Ids m141,m142,m147,m185,m198,m209`, report
`v2_3g3_report_probe.tsv`): **6 CAUGHT of 6**, exit 0, 55 s. The product source
did not change — only `features/channels/components/Channels.test.tsx` (two
assertions in the listing test) and the generator (the four equivalent rows
retargeted, two `own` strings). The generator re-ran (216 mutations, no NOT
FOUND, the three known MULTIs carry `nth=1`; the dry run applied 216 of 216), the
baseline was re-captured on the final tree (5 files, the 14-line frontend file
set), the residue-scan probe passed, and the fresh pair B and C ran on the tree
carrying the final mutated files — §5.2.

## 3. What this slice built

### 3.1 `lib/channels.ts` (new, 529 nonblank)

A pure module: no React, no fetch, no render. The view types, the popular list,
the copy and every rule — §D1. Read by BOTH the V2 surface, the shared dialog
and the legacy page.

### 3.2 `components/v2/connect/channels.tsx` (new, 522 nonblank)

`ChannelsV2`, `ChannelCard`, `AccountManager` and `DirArrows` — §D3.

### 3.3 `components/v2/connect/channels-dialogs.tsx` (new, 492 nonblank)

`ChannelConnectDialog` — §D2.

### 3.4 the wiring, the legacy page and the gates

- `App.tsx` — 1,065 → 1,076 (+11): the lazy
  `ChannelsV2` import and the `v2 && active === "channels"` branch of
  `v2ConnectView`, between the chains branch and `null`.
- `features/channels/components/page.tsx` — 693 →
  346 (−347): `ChannelModal`, the inline `ConnectForm`,
  `accountsOf`, `instanceKey`, the local `POPULAR_CHANNELS`, the slug regex and
  every local rule copy are gone; it imports `@/lib/channels` and opens the
  shared dialog, and keeps its own chrome, its legacy primitives and its own
  markup.
- `features/channels/components/Channels.tsx` — 17 →
  13 (−4): the barrel re-exports `Channels` from
  `./page`, `POPULAR_CHANNELS` and the view types from `@/lib/channels`; the
  `ConnectForm` re-export is gone.
- `features/channels/components/types.ts` — deleted (57 → 0).
- `ds.v2.test.ts` — 436 → 440 (4): the
  `features/channels/components/page.tsx: 1` ledger line (the hand-rolled
  `role="dialog"` debt) is removed — paid — and the note records it.
- `v2chains.test.tsx` — 791 → 791
  (0): its App-dispatch pin changes from `… : null;` to `… :`
  because the Connect dispatch now continues into the channels branch (the same
  shape the other V2 dispatch tests already used); no test was added or removed.
- `app/api/payloadtypes.ratchet.test.ts` — 785 →
  786 (+1): the `ChannelRow` import and its `@pin`
  comment move to `lib/channels.ts` (the file the type now lives in);
  `ChannelCounts` is marked `// @own lib/channels.ts:ChannelCounts` (the
  browser's own census counts, not a daemon row).
- `app/api/viewtypes.ratchet.test.ts` — 184 →
  184 (0): the `ChannelRow` import moves to
  `@/lib/channels`.
- The untouched four (`components/v2/connect/chains.tsx`,
  `components/ui/v2/dialog.tsx`, `components/ui/v2/controls.tsx`, `nav.tsx`) —
  carried as a measured zero in §5.5.

### 3.5 The tests

- `lib/channels.test.ts` (new, 607 nonblank): **34 tests** across eight describes —
  `the shared copy` (2: every sentence both shells show; the popular list),
  `accounts and their status` (6: the instance key, the account normaliser,
  the status verdict, the roundtrip verdict, the direction wording, the
  account count label), `the grid order and the census` (4: the order, the
  five counts, the census sentence, media presence), `media views` (1: each
  modality with its direction and hover sentence), `the connect form's rules`
  (9: the new-account seed, the draft seed, the slug rule, the field writes,
  the save toast, the dialog title, the steps gate, the remove payload and
  confirm, the test payload / toasts / title), `OAuth connect` (5: the QR and
  OAuth flags, the instance field and seed, the redirect URI, the problem
  order, the start / status payloads and the connected toast), `the gateway QR
  and connection probe` (5: the gateway args, the result reader, the verdict,
  the QR result and visibility), `the delivery log` (2: the row reader, the
  load-more label and the more-error sentence).
- `v2channels.test.tsx` (new, 1378 nonblank): **48 tests** across seven describes —
  the page and the grid (8: heading, description, the grid order, cards and
  their badges, media chips, the hero gate and its chips, loading, error +
  retry, the empty state and Refresh), the account manager (8: expand /
  collapse, the account rows, remove confirm / decline / failure, test send /
  failure / non-live / non-duplex, Add / Edit), the shared connect dialog
  (10: Add / Edit naming, steps, no fields, labels / seeding / pinned /
  required / placeholder / help, slug, save success / trim / no-changes /
  failure, Cancel, seeded non-secret save), the OAuth connect panel (5: Slack
  validation and start failure, Mastodon instance / slug / seeding, the full
  poll flow, the status error), the gateway QR and probe (6: disable / hide,
  the seeded probe, verdict fallbacks, the inflight disable, the QR image and
  caption, the QR failure), the delivery log (5: page size, loading / empty /
  filtered-empty, Load more / the more-error, rows with badge / time / end),
  and the wiring / one-copy tests (6: App dispatch, the lib exports, the V2
  imports, the one-dialog pair and the legacy page's shared calls with no
  modal, the legacy page's rule reads, the `ds.v2` entry and the ledger).
- `features/channels/components/Channels.test.tsx` (200 nonblank): **7 tests**, the same seven —
  the listing test now also asserts the `/api/channels` endpoint and that the
  start-here hero is absent on a configured channel (the two assertions D4
  added); the view still drives the shared dialog in every flow.
- `ds.v2.test.ts` (440 nonblank): **10 tests**, no test added or removed —
  the `features/channels/components/page.tsx: 1` ledger line is removed (debt
  paid) and the note records it; `v2chains.test.tsx` (37 tests) relaxes one
  dispatch pin (no test added or removed); `payloadtypes` (3 tests) moves the
  `ChannelRow` import and pin to `lib/channels.ts` and marks `ChannelCounts`
  `@own`; `viewtypes` (1 test) moves the import.
- The 10-file gate set: `lib/channels.test.ts` (34) +
  `features/channels/components/Channels.test.tsx` (7) + `v2channels.test.tsx`
  (48) + `payloadtypes.ratchet.test.ts` (3) + `viewrows.ratchet.test.ts` (2) +
  `requestrows.ratchet.test.ts` (2) + `viewtypes.ratchet.test.ts` (1) +
  `boundaries.test.ts` (2) + `ds.v2.test.ts` (10) + `tokens.v2.test.ts` (11) =
  **120 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` (run with `KNIP_DISABLE_RAW_TRANSFER=1`: the host's commit headroom could not back oxc-parser's 6 GiB raw-transfer buffer, and knip's own switch selects the plain AST path) |
| the whole vitest suite | **233 files / 3,210 tests passed** |
| the 10-file gate set (the one every mutation was asked of) | green (10 files / 120 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (8.38 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (492.95 MB), exit 0 |
| `npm run build` + a second build | 174 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **134 passed**, `WEBUI-E2E PASS`, exit 0 |

The 10 gates are `lib/channels.test.ts` · `Channels.test.tsx` ·
`v2channels.test.tsx` · `payloadtypes.ratchet.test.ts` ·
`viewrows.ratchet.test.ts` · `requestrows.ratchet.test.ts` ·
`viewtypes.ratchet.test.ts` · `boundaries.test.ts` · `ds.v2.test.ts` ·
`tokens.v2.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**216 mutations over 5 files**, asked of the **same 10 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m078 | `lib/channels.ts` | the copy (start-here, empty title / hint, the form / test / remove / OAuth / QR / gateway / delivery sentences); `channelInstanceKey` (the bare default, the `#` join); `channelAccounts` (the null list, the single account); `channelStatus` (`live`, `configured·restart`, `needs setup`, the tones); `channelRoundtrip` (ready / needs-setup / null); `channelGridOrder` (live, configured, popular, alphabetical); `channelCarriesMedia` (any single modality); `channelCounts` (all five counts); `channelCensus` (the whole sentence); `channelMediaViews` (each modality, its direction and hover sentence); `channelDirectionLabel`; `channelAccountCountLabel`; `channelNewAccount` (label and cleared fields); `channelDraftSeed` (non-secret only); `channelAccountNameError` (blank, the slug rule); `channelFieldWrites` (pinned, untouched, empty secret, the payload shape); `channelSaveToast` (the count, the singular, the info kind); `channelAccountTitle`; `channelShowSteps` (new only, steps only); `channelRemovePayload` / `channelRemoveConfirm` (the label, the message, the danger flag); `channelTestPayload` / `channelTestSentToast` / `channelTestFailedToast` / `channelTestButtonTitle` (live and not); `channelIsQR` / `channelIsOAuth`; `channelOAuthInstanceField` / `channelOAuthInstance` / `channelOAuthRedirectURI` / `channelOAuthProblem` (credentials, instance, slug) / `channelOAuthStartPayload` (each field trimmed) / `channelOAuthStatusPayload` / `channelOAuthConnectedToast`; `channelGatewayArgs` (the four fields) / `channelGatewayResult` / `channelGatewayVerdict` (ok, not-connected, error, fallback) / `channelQrResult` / `channelQrVisible` (each gate); `channelDeliveryRow` (the ok verdict, the status code, the time) / `channelDeliveryLoadMoreLabel` / `channelDeliveryMoreError` |
| m079–m140 | `components/v2/connect/channels.tsx` | the fetch and every loaded state (rows, error, loading); the page title and description; Refresh disabled / its handler / its label; the census; the grid order; the hero gate and its chips; Error / Loading / Empty states and their copies; each card's heading, status badge (the pulse dot, the label), roundtrip badge, account count, description, transport, direction, media chips, docs link, Manage / Connect label, the open toggle and the account manager mount; the account manager's rows (label, badges, Edit, remove gate and confirm / payload / toast / failure, the test row's recipient input, Send test disabled / title / payload / toasts, Add account); the delivery log (section label, loading / empty / filtered-empty, rows, the verdict badge, the time, Load 50 more, the end marker, the more-error alert); the dialog key, the open gate, the auto-close without a next value, the onSaved reload |
| m141–m197 | `components/v2/connect/channels-dialogs.tsx` | the draft / steps re-seed, the OAuth instance seed, the re-seed on open; `isQR` / `isOAuth` / `instanceField` / `redirectURI`; the OAuth problem gate (runs, returns), the start payload, the missing authorize URL error, `window.open`, the waiting status, the status endpoint, the done / error branches, the connected toast, `onSaved`, the poll loop; the gateway call, its result / error fallback, the QR call, its result / error fallback; the save slug gate, the trimmed label, the writes, the endpoint, the toast kinds, `onSaved`, the close, the failure toast; the title and the description; the steps toggle, `aria-expanded`, the docs link; the account-name gate and its aria-label; each OAuth field, the redirect code, the connect button, the error alert; the empty-fields sentence; each field's label, required marker, pinned flag, masked type, stored placeholder, help text; the QR panel gate, Check connection disabled, its handler, the verdict, Show QR gate and handler, the QR image alt and caption; Cancel; Save |
| m198–m212 | legacy `features/channels/components/page.tsx` | the fetch endpoint, the loaded rows, the description; the Manage / Connect label, the account manager mount, the Add / Edit targets; the test payload and Send test; the shared dialog's `open`; `channelStatus` and `channelRoundtrip`; the counts and the hero gate; the grid order; `channelAccounts`; the delivery row |
| m213–m216 | `App.tsx` | the lazy import path, the default-export mapping, the `active === "channels"` dispatch branch and its render guard (the wiring test scans the source) |

**The three MULTI literals (the status badge, the status label and the roundtrip badge occur in both the card header and an account row) carry `nth=1`, which selects the card's; nothing else needed one, and the generator reported no NOT FOUND and no other MULTI.** The dry run applied **216 of 216** and the
generator reported no NOT FOUND and no BAD-COMMAND.

### 5.2 Runs B and C

**216 mutations, all caught with the expected assertion, run twice, and
the two reports are byte-identical** — SHA-256 `87AE4F1A1E7057E6928BF18CF680359908B5D9DEEFC862C2FED6DC6D366F56A8`, **123,429
bytes each, 0 lines differing of 216**. Both reports carry
`CAUGHT=216` and no other class, and all 216 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 2161 s and run C
2209 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof. The recorded pair is the fresh B and C on the tree carrying the final
mutated files, after the row corrections and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 216 rows:
**753 hit entries, 85 distinct failing tests, the
most frequent appearing in 28 rows, none in all 216**, and **no
row with an empty `Hits` column**. A green verdict over a set that contains a
permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the five mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 10 gates, and the whole frontend typecheck.

Two scans ran on the tree the mutations were recorded on — **after run B** and
**after run C** — and both printed `compared 5 file(s) against the baseline`,
`frontend file set: 14 line(s) before, 14 now`, `NO RESIDUE — the tree is the
tree the gates were asked about`, and exited 0. A third scan was run by hand
after the documentation edits (which touch no frontend file) and printed the
same three lines, exit 0.

The 14 lines in the file set are exactly this slice's, so no file appeared or
vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a leftover
`Nothing connected yet:` in `lib/channels.ts`) is rejected **on
`src/lib/channels.ts`**; and a copy carrying a mutated page title
(`title="Channel"` in `channels.tsx`) is rejected **on
`src/components/v2/connect/channels.tsx`** — `THE SCAN BITES: a pristine tree
passes, a one-line leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**172 → 174 files, 3,050,401 → 3,062,491 bytes (+12,090).** chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **169 prefixes, 164 identical in size, 5 changed, 100 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/channels-dialogs.js` *(new)* | 0 | 14,285 | **+14,285** |
| `assets/Channels.js` | 19,141 | 7,706 | **−11,435** |
| `assets/channels.js` *(new)* | 0 | 9,190 | **+9,190** |
| `assets/index.js` | 226,269 | 226,510 | **+241** |
| `assets/index.css` | 139,136 | 138,945 | **−191** |

Two new prefixes appeared — `channels-dialogs.js` (14,285 bytes), the shared
chunk that carries the connect dialog and the moved `lib/channels.ts` rules
(BOTH shells import it), and `channels.js` (9,190 bytes), the V2 surface's own
lazy chunk — and none vanished. The legacy `Channels.js` chunk shrinks from
19,141 to 7,706 (−11,435) because its hand-rolled modal, inline connect form
and local rule copies left it for the shared dialog and the shared lib. The
shell's entry chunks barely move (`index.js` +241, `index.css` −191); the
remaining 164 prefixes are identical in size.

Five prefixes carry more than one chunk before or after, all of them unchanged
collisions: `assets/chains.js` (2 → 2) 11,606, `assets/models.js` (2 → 2)
10,568, `assets/oversight.js` (2 → 2) 16,467, `assets/sandbox.js` (2 → 2)
13,014 and `assets/skills.js` (2 → 2) 23,589.

The slice's own words resolve in one file each, which is the measurement that
says this bundle is this slice: `Delivery log entries` appears in **exactly
one** file under `dist/assets` — `channels-Brke05rN.js`, the V2 surface's
chunk; `Server instance URL` appears in **exactly one** —
`channels-dialogs-npcLbjId.js`, the shared dialog chunk.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **174 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`9a9e4021e8a1`) and never from a remembered number —
a file that does not exist there counts 0 (which is how the three new
production files and the two new test files report), and a file deleted here
counts 0 after (which is how `features/channels/components/types.ts` reports).
Two independent implementations — PowerShell with .NET file IO, and Node with
`git show` + `fs` — agree on **every row, all three subtotals and the total**
(22 lines each, normalized: 0 differing).

**Group 1, the 14 files this slice touched: 1,832 → 2,978 production (+1,146)
and 2,394 → 4,386 tests (+1,992). Group 2, the 4 files it did not: 1,871 →
1,871 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/channels.ts` *(new)* | 0 | 529 | +529 |
| `components/v2/connect/channels.tsx` *(new)* | 0 | 522 | +522 |
| `components/v2/connect/channels-dialogs.tsx` *(new)* | 0 | 492 | +492 |
| `features/…/page.tsx` | 693 | 346 | **−347** |
| `features/…/Channels.tsx` | 17 | 13 | **−4** |
| `features/…/types.ts` *(deleted)* | 57 | 0 | **−57** |
| `App.tsx` | 1,065 | 1,076 | +11 |
| **group 1, production (7 files)** | **1,832** | **2,978** | **+1,146** |
| `lib/channels.test.ts` *(new)* | 0 | 607 | +607 |
| `src/v2channels.test.tsx` *(new)* | 0 | 1,378 | +1,378 |
| `features/…/Channels.test.tsx` | 198 | 200 | +2 |
| `ds.v2.test.ts` | 436 | 440 | +4 |
| `v2chains.test.tsx` | 791 | 791 | **0** |
| `app/api/payloadtypes.ratchet.test.ts` | 785 | 786 | +1 |
| `app/api/viewtypes.ratchet.test.ts` | 184 | 184 | **0** |
| **group 1, tests (7 files)** | **2,394** | **4,386** | **+1,992** |
| `components/v2/connect/chains.tsx`, `components/ui/v2/dialog.tsx`, `components/ui/v2/controls.tsx`, `nav.tsx` (4 files) | 1,871 | 1,871 | **0** |
| **TOTAL over the 18 measured files** | **6,097** | **9,235** | **+3,138** |

**Split by what it is: production +1,146, tests +1,992.** Production is the
three new files (529 + 522 + 492 = 1543),
the legacy page (−347), the barrel (−4),
the deleted types file (−57) and `App.tsx` (+11):
529 + 522 + 492 − 347 − 4 − 57 + 11 = 1146.
Tests are the new surface test (1378), the new lib test (607),
the legacy test's two assertions (+2), the `ds.v2` ledger removal (+4),
the `v2chains` dispatch pin (0), the `payloadtypes` pin move (+1)
and the `viewtypes` import move (0):
1378 + 607 + 2 + 4 + 0 + 1 + 0 = 1992.

**The 18-file window is this slice's own, so its TOTAL is not a trend line
against 3g-2's 15-file window (6,917)** — the two windows do not contain the
same files.

**The four untouched files are a measured zero**, which is what "the previous
slice's V2 surface, the shared dialog skin and controls, and the legacy
console's lazy import did not move in this slice" means as a number rather
than as a promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium.

**Local run on the final tree: `134 passed` (1.9m), `WEBUI-E2E PASS`, exit 0.** No custom e2e spec was added in this slice (the recent V2 slices added none); the existing Playwright suite runs green against the bundle built from this tree. CI, on Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus one new surface, one shared V2 dialog file and one deleted
  types file.
- **The legacy surface's behaviour.** `page.tsx` keeps its chrome, its markup
  and its legacy primitives; the shared dialog replaces the hand-rolled
  `ChannelModal` and the inline `ConnectForm` with the same fields, steps,
  OAuth and gateway outcomes, and the shared rules are the same rules the page
  always carried.
- **`nav.tsx`.** Untouched (measured zero, with the other neighbours): the
  legacy console keeps its lazy import of the channels feature.
- **The R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts` keeps `components/v2/connect/` in `MIGRATED` and the
  `features/channels/components/page.tsx` ledger line is gone (paid); its
  legacy-primitive allowance is still the single `components/ui/feedback`
  entry, and the native `<select>` count is still five.
- **`tokens.v2.test.ts`.** Untouched and green over the new surface.
- **The wire.** `/api/channels`, `/api/channel/account/{set,remove}`,
  `/api/channel/oauth/{start,status}`, `/api/whatsappgw/{status,qr}`,
  `/api/send` and `/api/webhook_log` keep their parameters, bounds, sentences
  and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Connect › Channels row gains the V2 surface and what it is; the `channels.ts` lib row names the rules; the channels feature line names the legacy view, the shared dialog, the V2 surface and the deleted types file |
| `architecture/NEXT.md` | the landed V2-3g-3 block (§5's numbers and no others), the shared dialog, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3g row (V2-3g-3 SHIPPED) |
| `docs/CONSOLE-IA.md` | the Connect › Channels row says what the V2 Channels surface is and where the rules live |

## 7. What comes next

**Connect is open.** One Connect surface remains — Integrations (`mcp` · `acp` ·
`connections`) — and it moves to the V2 layer next.

**The next slice is V2-3g-4 — Connect › Integrations** (`mcp` · `acp` ·
`connections`), the last surface of the section.

**V2-4 (the cut)** — removing the legacy console — still needs an explicit
decision before it happens.

The open IA question in `nav.tsx` is still open and is not a panel's.
