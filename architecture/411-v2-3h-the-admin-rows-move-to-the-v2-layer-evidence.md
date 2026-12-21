# V2-3h — Admin: the Admin rows move to the V2 layer

V2-3h is the **Admin** section: `setup`, `configcenter` and `backup` — the last
three rows of the console that still ran the legacy provider, and the only
slice that moves the whole Admin group in one PR.

This slice moves **Admin › Setup**, **Admin › Config Center** and **Admin ›
Backups** behind the flag, writes the Config Center field row (`FieldRow` and
its edit dialog) and three dialogs (`QuickConfigDialog`, `AgentRuntimeKeyDialog`
and `BackupRestoreDialog`) **ONCE** as shared Radix dialogs for both shells, and
moves the surfaces' **rules UP** to `src/lib/setup.ts` (new), `src/lib/configcenter.ts`
(new) and `src/lib/backup.ts` (new).

They arrive as the legacy views, the barrels and the types file this slice
absorbs:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/setup/components/page.tsx` | 866 | legacy `Button` / `Badge` / `useUI`, inline copy, inline step arithmetic and step cards | the Setup wizard: fetch the catalog, the six steps (Catalog, Access, Provider, Model, Routing, Telegram), the closing card, the provider search, the key screen, the routing modes and the payloads it posted |
| `features/setup/components/Setup.tsx` | 23 | — | the barrel: re-exports `Setup` from `./page` and the helpers / types from `./lib/setup` |
| `features/setup/lib/setup.ts` | 130 *(deleted)* | — | the setup helpers and types (`providerKeyEnv`, `anyCredentialed`, `rankProviders`, `setupModelChain`, `setupFallbackCandidates`, `defaultSetupFallbacks`, `uniqueSetupChainName`, `setupTaskSelection`, `mergeSetupTaskRouting`) — deleted here; they live in `lib/setup.ts` now |
| `components/configcenter/page.tsx` | 1,007 | legacy `Button` / `Input` / `Page` / `Disclosure` / `EmptyState` / `SkeletonList` / `Badge` / `SectionPanel` / `useUI`, the hand-rolled `ConfigModal` and inline `AgentConfigRatingPicker`, local rule copies | the Config Center view: fetch the schema and values, the grouped searchable sections, the reload boundaries, the quick-config deck, the field rows, the Agent Runtime Config panel and the effective inventory |
| `components/configcenter/ConfigCenter.tsx` | 19 | — | the barrel: re-exports `ConfigCenter` from `./page` and the types from `./types` |
| `components/configcenter/types.ts` | 35 *(deleted)* | — | the view types (`Field`, `ValueEntry`, `FieldType`, `ApplyMode`) — deleted here; they live in `lib/configcenter.ts` now |
| `features/admin/components/Backups.tsx` | 289 | legacy `Button` / `useUI`, the hand-rolled `Confirm`, inline copy and row derivations | the Backups view: fetch the checkpoints, the kind filter, the row derivations and the restore confirmation |
| `lib/setup.ts` | *(new)* | — | the pure rules module this slice creates (R2): the view types, the copy, the six steps, the step arithmetic, the input checks, the submit payloads and the routing plan |
| `lib/configcenter.ts` | *(new)* | — | the pure rules module this slice creates (R2): the view types, the copy, the provenance and grouping rules, the reload boundaries, the search, the quick deck, the field derivations and the agent runtime config store |
| `lib/backup.ts` | *(new)* | — | the pure rules module this slice creates (R2): the `BackupCheckpoint` view type, the copy, the row derivations, the query, the filter and the restore ask |

**The legacy pages stay.** `nav.tsx` lazy-imports the legacy features for the
legacy console (no `?v2=1`) and the e2e markers point at them, so the V2
surfaces are new files under the flag, not deletions — the same call the
earlier slices made. What left the legacy pages is the hand-rolled
`ConfigModal`, the inline `AgentConfigRatingPicker` and `Confirm`, the local
rule copies and the local view types; their chrome and their markup stay.

The legacy tests are updated where the shared dialog moved the markup
(`components/configcenter/ConfigCenter.test.tsx` 299 →
302 nonblank: the secret input is now queried on the document
because the edit form is a Radix dialog that portals to `document.body`, and
the Cancel path waits for the dialog to close) and where the discovery run
came back (`features/setup/components/Setup.test.tsx` 314 →
317 nonblank: the stored-credential test also asserts the
"paste the API key first" copy is absent, a correction from §2 D4);
`features/admin/components/Backups.test.tsx` is unchanged and green. The test
files this slice touches are `lib/setup.test.ts` (new, 398
nonblank / 23 tests), `lib/configcenter.test.ts` (new,
606 nonblank / 30 tests), `lib/backup.test.ts`
(new, 157 nonblank / 10 tests),
`v2admin.test.tsx` (new, 1,673 nonblank / 49 tests),
`ds.v2.test.ts` (444 → 453),
`app/api/payloadtypes.ratchet.test.ts` (787 → 787)
and `app/api/viewtypes.ratchet.test.ts` (184 →
184).

## 1. What was there

Three facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/admin/` therefore could not read
   a single rule the legacy pages carried — the setup steps, step arithmetic,
   input checks and payload builders, the Config Center categories, reload
   boundaries, search, quick deck, field derivations and the agent runtime
   config store, the Backups row derivations, filter and restore ask. They move
   UP to `src/lib/setup.ts`, `src/lib/configcenter.ts` and `src/lib/backup.ts`,
   and BOTH shells read the one copy. `features/setup/lib/setup.ts` and
   `components/configcenter/types.ts` are deleted.
2. **The Config Center and Backups dialogs lived in the old provider.** The
   legacy Config Center carried a hand-rolled `ConfigModal` (`role="dialog"`
   through a local panel) wrapping the quick-config card and the agent runtime
   key form, and the Backups page carried a local `Confirm` — the old
   provider's overlays, and the one `role="dialog"` debt the `ds.v2` ledger
   still listed for `components/configcenter/page.tsx`. Writing the field row
   and the dialogs **once** as Radix `Dialog`s on the V2 skin lets both shells
   open the same copy and pays that debt.
3. **Three rows, one contract.** Setup is the six-step wizard over
   `/api/catalog`, `/api/config/set`, `/api/provider/keys/add`,
   `/api/provider/reload`, `/api/chains/set`, `/api/routing/set` and
   `/api/channel/account/set`; Config Center is the schema-driven editor over
   `/api/config/schema`, `/api/config/values`, `/api/config/set`,
   `/api/configcenter/{list,set,delete}` and `/api/config`; Backups is the
   checkpoint table over `/api/rollback/checkpoints` and `/api/rollback/apply`.
   Each V2 surface draws the same states — `LoadingState` on the first load,
   `ErrorState` with a retry, `EmptyState` when there is nothing to list — on
   the V2 primitives.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/setup.ts` (new, 321 nonblank) holds:

- the view types: `SetupProvider`, `SetupModel`, `SetupCatalog`,
  `SetupFallbackCandidate`, `SetupStep` (the last the wizard's step union);
- the copy: `SETUP_TITLE`, `SETUP_OVERLAY_HEADING`, `SETUP_OVERLAY_DETAIL`,
  `DEFAULT_WEB_PASSWORD`, `SETUP_READY_TEXT`, `SETUP_CHATGPT_READY_TEXT`,
  `SETUP_STORED_READY_TEXT`, `SETUP_KEY_SAVED_READY_TEXT` and
  `SETUP_KEYLESS_READY_TEXT` — the ready lines stay distinct so the closing
  card never claims a key was saved for a keyless provider;
- the six steps in a fixed order: `SETUP_STEPS` (Catalog · Access · Provider ·
  Model · Routing · Telegram, each with its label, detail and icon),
  `SETUP_STEP_COUNT` (6) and `SETUP_STEP_ORDER` (the six plus `done`);
- `setupProviderBadge` (keyed when a credential is stored, local when keyless,
  null otherwise);
- the step arithmetic: `setupStepIndex`, `setupStepNumber` (the closing card is
  the last of the six, never a seventh), `setupStepTitle`, `setupStepDetail`,
  `setupStepProgress` (in sixths, capped at 100%) and `setupPreviousStep`
  (walks back one step and stops at the first);
- the input checks: `setupKeyProblem`, `setupPasswordProblem` (presence first,
  then the match), `setupTelegramProblem` (both or neither) and
  `setupRoutingProblem` (only the task mode with no task types);
- the submit payloads: `setupProviderConfigBody`, `setupModelConfigBody`,
  `setupPasswordConfigBody`, `setupKeyAddBody` (an active `default` label),
  `setupTelegramAccountBodies` (token then chat id) and `setupRoutingPlan`
  (names a fresh chain, keeps the existing chains and tasks, points the
  selected tasks at `@<chain>` in task mode or the default chain at it in
  default mode and writes no routing there);
- the moved helpers: `providerKeyEnv` (prefers a `*_API_KEY` / `*_KEY` /
  `*_TOKEN` name), `anyCredentialed`, `rankProviders` (credentialed, then
  keyed, then local; the query filters), `setupModelChain`,
  `setupFallbackCandidates`, `defaultSetupFallbacks`, `uniqueSetupChainName`,
  `setupTaskSelection` and `mergeSetupTaskRouting`.

`src/lib/configcenter.ts` (new, 466 nonblank) holds:

- the view types moved out of `components/configcenter/types.ts`: `Field`,
  `ValueEntry`, `FieldType`, `ApplyMode`; and `Section`, `AgentConfigEntry`
  and `QuickConfigAction` with them (the quick deck's card carries the
  browser's own icon, counters and tone, marked `@own` in the payload ratchet);
- the copy: `CONFIG_TITLE`, `CONFIG_SEARCH_LABEL`, `CONFIG_SEARCH_PLACEHOLDER`,
  `CONFIG_REFRESH_LABEL`, `CONFIG_EMPTY_TITLE`, `CONFIG_BOUNDARIES_TITLE`,
  `CONFIG_EFFECTIVE_SUMMARY`, the `CONFIG_AGENT_*` constants
  (`CONFIG_AGENT_PANEL_TITLE`, `CONFIG_AGENT_ADD_LABEL`,
  `CONFIG_AGENT_DIALOG_TITLE`, `CONFIG_AGENT_ALL_ELIGIBLE`,
  `CONFIG_AGENT_MASKED`, `CONFIG_AGENT_SAVED_TOAST`,
  `CONFIG_AGENT_DELETED_TOAST`, `CONFIG_AGENT_EMPTY`, `CONFIG_AGENT_LOADING`,
  `CONFIG_AGENT_LOADING_SUMMARY`, `CONFIG_AGENT_NONE_SUMMARY`), the rating
  list `AGENT_CONFIG_RATINGS`, `CATEGORY_ORDER` and `SECTION_ICONS`;
- the provenance and grouping rules: `isRegistered`, `categoryOf`,
  `iconFor`, `sectionDomID`, `configGroupSections`;
- the reload boundaries: `reloadBoundariesFromSections` (groups the env names
  by apply mode, sorts, dedupes, drops empty groups),
  `summarizeReloadBoundaries` and `envPreview` (at most eight env names, then
  a `+N more` suffix);
- the search and counts: `configFilterSections` (env or label,
  case-insensitively, dropping empty sections), `configSetCount`,
  `configSectionSetCount`, `configEmptyHint`;
- the quick deck: `buildQuickConfigActions` (one card per populated area with
  its configured / total counts and tone; nothing when no section contributes);
- the field derivations: `configFieldManaged`, `configFieldLocked`,
  `configFieldOriginal` (a secret has no original draft), `configFieldDirty`
  (a plain field on any change, a secret only when typed into),
  `configFieldShortEnv` (drops the `AGEZT_` prefix), `configFieldStatusText`,
  `configSaveBody`, `configSaveToast` and `configClearedToast`;
- the agent runtime config store: `splitCSV`, `agentConfigScopeLabel`
  (identity-bound, shared with denylist, agent namespace or shared),
  `summarizeAgentConfigEntries`, `agentConfigRuntimeSummary` (the calm
  one-line panel summary), `agentConfigSaveReady`, `agentConfigFormBody`,
  `agentConfigDeleteAsk`, `agentConfigRatingTone`, `agentConfigAccessLines`
  and `configAgentLoadFailed`.

`src/lib/backup.ts` (new, 106 nonblank) holds:

- the `BackupCheckpoint` view type (the daemon's rollback row, narrowed);
- the copy: `BACKUP_TITLE`, `BACKUP_BADGE`, `BACKUP_DESCRIPTION`,
  `BACKUP_RUN_FILTER_LABEL`, `BACKUP_RUN_FILTER_PLACEHOLDER`,
  `BACKUP_KIND_LABEL`, `BACKUP_ALL_KINDS`, `BACKUP_REFRESH_LABEL`,
  `BACKUP_REFRESHING_LABEL`, `BACKUP_LOADING`, `BACKUP_EMPTY_TITLE`,
  `BACKUP_EMPTY_HINT`, `BACKUP_LIST_LABEL`, `BACKUP_RESTORED_BADGE`,
  `BACKUP_RESTORE_TITLE`, `BACKUP_RESTORE_CONFIRM`, `BACKUP_RESTORING`,
  `BACKUP_IRREVERSIBLE` and `BACKUP_ALREADY_RESTORED_TITLE`;
- the row derivations: `backupRestoredPath` (only from a non-empty string
  `abs_path`), `backupSubjectLabel` (name, then id, then action, then an em
  dash), `backupAlreadyApplied` (a positive `applied_ms`);
- `backupRunQuery` (the trimmed run id as a query, or nothing when blank);
- the filter: `backupKinds` (counts per kind, most frequent first, skipping
  empty kinds) and `backupFilter` (by kind, everything for the `all`
  sentinel);
- the restore ask: `backupRestoreTarget` (the restored file when present, the
  checkpoint id otherwise), `backupRestoreAsk` (title, message with the target,
  the time and the irreversible warning, the confirm label and `danger: true`)
  and `backupRestoredToast`.

The legacy pages now import the lib files and keep their own chrome; the V2
surfaces and the shared field row and dialogs import the same copy; the
barrels re-export from the lib files.

### D2 — one implementation, two shells: the field row and the dialogs

`components/v2/admin/configcenter-field.tsx` (new, 323 nonblank)
holds `FieldRow` and the file-local `FieldEditDialog`:

- **`FieldRow`** draws one schema field as a read-only row: its label and
  short env, the managed badge (`pinned ? "external" : "read-only"` from
  `configFieldManaged`), a `locked` badge when the field is locked and not
  managed, the status text from `configFieldStatusText`, a presence line for
  a secret (never its value), and the actions the field allows — Edit for an
  editable field, Clear for a set secret that is not locked;
- the **`FieldEditDialog`** is a Radix `Dialog` on the V2 skin: the input
  typed by the field (`password` for a secret, `number` for a number, text
  otherwise — the secret never shown), Cancel which closes without posting,
  Save which posts `postJSON("/api/config/set", configSaveBody(field.env,
  value))`, awaits `onSaved()` and toasts `configSaveToast(field.label, r)`;
  Clear posts `configSaveBody(field.env, "")` and toasts
  `configClearedToast(label)`.

`components/v2/admin/configcenter-dialogs.tsx` (new, 250 nonblank)
holds both Config Center dialogs **once**:

- **`QuickConfigDialog`** — a Radix `Dialog` titled by the action
  (`action.title`, its `description` under it), rendering one `FieldRow` per
  env in `action.fields` with the current values, `onClose` on the footer's
  Close button and on Escape (through `onOpenChange`);
- **`AgentRuntimeKeyDialog`** — a Radix `Dialog` titled
  `CONFIG_AGENT_DIALOG_TITLE` (the add form for a runtime key): the key,
  value, an optional description, the rating held across a save, the allow /
  deny agent lists, Save disabled while busy or `!agentConfigSaveReady(key,
  value)`, posting `/api/configcenter/set` with `agentConfigFormBody(key,
  value, rating, description, allow, deny)`, closing and resetting the fields
  on success, toasting the failure and keeping the form open on an error, and
  Cancel which closes without touching the store.

`components/v2/admin/backup-dialogs.tsx` (new, 86 nonblank)
holds **`BackupRestoreDialog`** once:

- a Radix `Dialog` whose `DialogTitle` is `ask.title` and whose body is
  `ask.message` (built by `backupRestoreAsk`), with both actions disabled
  while `busy` and Escape ignored while busy, the confirm button reading
  `BACKUP_RESTORING` while the post is in flight and `ask.confirmLabel`
  otherwise, and `onClose` ignored while busy.

**The legacy pages open the same components.** `components/configcenter/page.tsx`
imports `FieldRow` from `configcenter-field` and both dialogs from
`configcenter-dialogs`; its `ConfigModal`, `AgentConfigRatingPicker`, local
`splitCSV` and `./types` import are gone. `features/admin/components/Backups.tsx`
imports `BackupRestoreDialog` from `backup-dialogs` and keeps its own chrome.

### D3 — the V2 surfaces

`components/v2/admin/setup.tsx` (new, 1,001 nonblank) draws `SetupV2`:

- the **`Page`** — literal title `Setup` (the design-system guard reads
  literal `<Page title="…">` and matches it to the nav label), the props the
  App passes (`overlay`, `onDone`), the overlay heading (`SETUP_OVERLAY_HEADING`
  / `SETUP_OVERLAY_DETAIL`) and its Skip button (`onSkip`, labelled `Skip
  setup`), Back (`goBack` through `setupPreviousStep`), the step number, title
  and detail (`setupStepNumber` / `setupStepTitle` / `setupStepDetail`) and
  the progress bar filled by `setupStepProgress(step)`;
- the **Catalog step** — reads `/api/catalog` (and `/api/routing`,
  `/api/chains` for the routing step), the ranked provider list
  (`rankProviders`) with `setupProviderBadge` badges and a search box (an
  empty match says `No providers match this search.`), the Sync button when
  the catalog is empty (posts `/api/catalog/sync`, `aria-label="Sync catalog"`)
  and the daemon's message toasted when the catalog read fails;
- the **Access step** — the optional custom console password pair (checked by
  `setupPasswordProblem`, posted by `setupPasswordConfigBody`) beside Keep
  default password;
- the **Provider step** — the key screen: `API key`, `Use <provider>` blocked
  by `setupKeyProblem` (toasting the problem) while the key-backed provider
  has no pasted key; a stored credential is reused without asking again
  (`SETUP_STORED_READY_TEXT`); a keyless / local provider finishes with
  `SETUP_KEYLESS_READY_TEXT` and never claims a key was saved; the
  key-backed path posts `setupKeyAddBody` to `/api/provider/keys/add`, the
  provider body to `/api/config/set` and `/api/provider/reload`;
- the **Model step** — one button per catalog model (`Use model <id>`), posting
  `setupModelConfigBody(modelId)`;
- the **Routing step** — the default / tasks modes (the default-chain and the
  task-chip buttons), the task chips (toggle, not checkboxes), the suggested
  fallback ladder (add / remove a fallback, `N models in ladder`), Save
  routing through `setupRoutingPlan` (posts `/api/chains/set` and, only when
  the plan has one, `/api/routing/set`) and stays on routing with a toast when
  the chain write fails;
- the **Telegram step** — both fields or neither (`setupTelegramProblem`),
  posting the two account bodies from `setupTelegramAccountBodies` to
  `/api/channel/account/set`;
- the **closing card** — `You're ready`, the provider readiness line and
  Start chatting (`onDone`); `LoadingState` and `ErrorState` with a retry.

`components/v2/admin/configcenter.tsx` (new, 615 nonblank) draws
`ConfigCenterV2`:

- the **`Page`** — literal title `Config Center`, the Refresh action
  (disabled while loading), the search box (`CONFIG_SEARCH_LABEL`,
  `CONFIG_SEARCH_PLACEHOLDER`), the empty state (`CONFIG_EMPTY_TITLE`,
  `configEmptyHint(query)`) when nothing matches, `LoadingState` while the
  schema is pending and `ErrorState` with a retry when it fails;
- the **grouped sections** — `configFilterSections` and `configGroupSections`,
  the reload-boundaries summary on the page (`summary.live` live and the
  restart count), each section with its heading and a provenance line for a
  registered section, one `FieldRow` per field;
- the **quick-config deck** — `buildQuickConfigActions` cards, each opening
  `QuickConfigDialog` with the current values and closing through `onSaved`;
- the **Agent Runtime Config panel** — a V2 `Accordion` (collapsed by
  default) whose trigger carries `agentConfigRuntimeSummary(loaded, summary)`,
  the table captioned `Agent runtime config` (key, rating badge, scope, masked
  secret `CONFIG_AGENT_MASKED`, access lines from `agentConfigAccessLines`),
  Refresh and Add runtime key (`setAgentOpen(true)` → `AgentRuntimeKeyDialog`),
  the delete confirmation from `agentConfigDeleteAsk` posting
  `/api/configcenter/delete`, the load-failure toast `configAgentLoadFailed`
  and the empty sentence `CONFIG_AGENT_EMPTY`;
- the **effective configuration** — the V2 `Accordion` summary
  `CONFIG_EFFECTIVE_SUMMARY` that mounts `ConfigInventory` only when opened.

`components/v2/admin/backup.tsx` (new, 274 nonblank) draws
`BackupsV2`:

- the **`Page`** — literal title `Backups`, the Run ID filter
  (`BACKUP_RUN_FILTER_LABEL`, `BACKUP_RUN_FILTER_PLACEHOLDER`), Refresh
  (its `aria-label` says `BACKUP_REFRESHING_LABEL` while loading), the Kind
  `Select` (the V2 primitive) from `backupKinds` with `BACKUP_ALL_KINDS` and
  one item per kind;
- the **table** — caption `BACKUP_LIST_LABEL`, the columns When (`fmtAgo` +
  `fmtTime`), ID (`cp.id.slice(0, 12)` with the full id as its title), Run,
  Kind (badge), Target (`backupSubjectLabel` plus the restored path when
  `backupRestoredPath` finds one), Before (the `restored` badge when
  `backupAlreadyApplied`, else `before_status`) and Actions (Restore,
  `disabled={applied || applying}`, its title the already-restored sentence,
  opening `BackupRestoreDialog` with the ask from `backupRestoreAsk`);
- the **restore flow** — Refresh reads
  `getJSON("/api/rollback/checkpoints", backupRunQuery(runFilterValue))`, the
  dialog's confirm posts `/api/rollback/apply` with `{ id: cp.id }`, toasts
  `backupRestoredToast(cp.id)` on success and the daemon's message on failure
  (keeping the dialog open), then refreshes;
- the **states** — `LoadingState` on the first read, `EmptyState` (icon
  `Archive`, `BACKUP_EMPTY_TITLE`, `BACKUP_EMPTY_HINT`) when the daemon keeps
  none, and `ErrorState` with a retry when a read fails.

Every sentence comes from the lib files. The legacy pages keep the legacy
primitives while the V2 surfaces draw on the V2 layer.

### D4 — the discovery run and the corrections

Run A (204 rows, 1685 s) was the discovery run: **193 CAUGHT, 5 ESCAPED
(m017, m118, m147, m180, m195) and 6 UNKNOWN (m021, m031, m044, m073, m074,
m121)** and no other class. Ten rows were corrected by strengthening the tests
that own them; one was a mislabeled row and was retargeted in the generator;
the product source did not change for these eleven corrections.

- **m017** compared the password with the raw repeat instead of the trimmed one
  (`pw !== repeat.trim()` → `pw !== repeat`). The test only passed identical
  strings, so the trim went unnoticed. It now asserts
  `setupPasswordProblem("hunter2", " hunter2 ")` is null, and the row is
  **CAUGHT by *"checks presence first and then the match"***.
- **m021** replaced the provider id in the single-setting config body
  (`value: providerID` → `value: "minimax"`). The test built a body whose
  provider id no other assertion pinned. It now asserts
  `setupProviderConfigBody("deepseek")` is `{ name: "AGEZT_PROVIDER", value:
  "deepseek" }`, and the row is **CAUGHT by *"builds the three single-setting
  config bodies"***.
- **m031** replaced the empty env fallback in `providerKeyEnv`
  (`p.env || []` → `p.env || ["X_API_KEY"]`). The test's providers all carried
  an env, so the fallback was never exercised. It now asserts
  `providerKeyEnv(provider({ env: null }))` is null, and the row is
  **CAUGHT by *"the moved rules still read the same providerKeyEnv,
  anyCredentialed and rankProviders"***.
- **m044** dropped the sort of the reload boundaries' env names
  (`.sort()` removed). The fixture's env names already came out sorted, so
  removing the sort was invisible. The fixture order was flipped (`PROVIDER`
  before `MODEL`, `AGEZT_X_WEATHER_UNITS` before `AGEZT_TELEGRAM_TOKEN`), and
  the row is **CAUGHT by *"groups env names by apply mode, sorts them, dedupes
  and drops empty groups"***.
- **m073** and **m074** counted `restricted` and `secret` entries as `public`
  in the agent runtime config store's summary. The fixture had one entry per
  rating, so the counters stayed equal. The fixture now carries six entries
  whose counts are no longer symmetric (2 secret, 2 restricted, 1 internal,
  1 public with a denylist), and both rows
  are **CAUGHT by *"summarizes entries by scope and rating"*** (the legacy
  Config Center summary test and the V2 panel test fail with it too).
- **m118** removed the add arm of the task-chip toggle (`[...base, task]` →
  `base`). The test only switched a chip off, never back on. It now toggles the
  chat chip off → on → off and asserts `aria-pressed` each time, and the row is
  **CAUGHT by *"toggles a task chip, toggles a fallback, and saves the remaining
  task and ladder"***.
- **m121** replaced the `routingMode` argument of `setupRoutingPlan` with the
  literal `"tasks"`. The row was mislabeled: its `own` named the routing-write
  test, which passes in a mode the substitution does not change, and the row
  would have been pruned if retargeted (that test's two slots are already
  taken). It now targets the same call's mode argument with `own` **"points the
  default chain at the new ladder in default mode and writes no routing"**, and
  the row is **CAUGHT by *"points the default chain at the new ladder in default
  mode and writes no routing"***.
- **m147** changed the managed badge's read-only text to `"read only"`. The
  test asserted only that a `read-only` text existed somewhere on the page, and
  the status line still said `read-only`. The System Managed section's badges
  are now pinned (`getAllByText("read-only")` length 3, same for `"external"`),
  and the row is **CAUGHT by *"renders read-only and env-pinned fields
  non-editable and locked secrets without Clear"***.
- **m180** removed the early `return` after reusing a stored credential in the
  legacy Setup page. The provider path then fell through and toasted the
  key-request copy, which the test did not forbid. It now asserts
  `queryByText("paste the API key first")` is null, and the row is **CAUGHT by
  *"uses an already credentialed provider without asking for the key again"***.
- **m195** inverted the legacy Config Center delete guard
  (`if (!(await ui.confirm(...))) return;` → `if (await ui.confirm(...))
  return;`). The Cancel click now started the delete in a microtask, the
  synchronous assertion after it missed that, and the next `waitFor` matched the
  earlier call. The test now waits for the dialog to close after Cancel before
  it exercises the confirm path, and the row is **CAUGHT by *"shows runtime key
  sensitivity and recovery before deletion"***.

The eleven rows were probed together (`-Ids
m017,m021,m031,m044,m073,m074,m118,m121,m147,m180,m195`, report
`v2_3h_report_fix.tsv`): **11 CAUGHT of 11**, exit 0, 90 s. Only test files
changed (`lib/setup.test.ts`, `lib/configcenter.test.ts`, `v2admin.test.tsx`,
`features/setup/components/Setup.test.tsx`,
`components/configcenter/ConfigCenter.test.tsx`) and the generator (m121). The
generator re-ran (204 mutations, no NOT FOUND, no MULTI; the dry run applied 204
of 204), the baseline was re-captured on the final tree (13 files, the frontend
file set), the residue-scan probe passed, and the fresh pair B and C ran on the
tree carrying the final mutated files — §5.2.

One source correction came after the first full-suite run: `v2knowledge.test.tsx`
pins the knowledge arm as the last branch of the App's V2 dispatch, and the new
`v2AdminView` arm had been placed after it, so the pinned regex failed. The arm
was moved ahead of `v2KnowledgeView` (a four-line move in `App.tsx`; no
mutation literal and no occurrence count changed), and the knowledge and admin
tests and the typecheck went green. Because `App.tsx` is one of the 13 mutated
files, the baseline was re-captured on the final tree, the dry run re-applied
204 of 204, the probe passed again, and the pair B and C was re-run on that
tree — §5.2 and §5.3.

## 3. What this slice built

### 3.1 `lib/setup.ts` (new, 321 nonblank)

A pure module: no React, no fetch, no render. The view types, the copy, the
six steps, the step arithmetic, the input checks, the submit payloads and the
routing plan — §D1. Read by BOTH the V2 wizard and the legacy page.

### 3.2 `lib/configcenter.ts` (new, 466 nonblank)

A pure module: the view types, the copy, the provenance and grouping rules,
the reload boundaries, the search, the quick deck, the field derivations and
the agent runtime config store — §D1.

### 3.3 `lib/backup.ts` (new, 106 nonblank)

A pure module: the `BackupCheckpoint` view type, the copy, the row
derivations, the query, the filter and the restore ask — §D1.

### 3.4 `components/v2/admin/setup.tsx` (new, 1,001 nonblank)

`SetupV2` — §D3.

### 3.5 `components/v2/admin/configcenter.tsx` (new, 615 nonblank)

`ConfigCenterV2` and its section / panel / deck renderers — §D3.

### 3.6 `components/v2/admin/configcenter-field.tsx` (new, 323 nonblank)

`FieldRow` and the file-local `FieldEditDialog` — §D2.

### 3.7 `components/v2/admin/configcenter-dialogs.tsx` (new, 250 nonblank)

`QuickConfigDialog` and `AgentRuntimeKeyDialog` — §D2.

### 3.8 `components/v2/admin/backup.tsx` and `backup-dialogs.tsx`

`BackupsV2` (new, 274 nonblank) and the shared
`BackupRestoreDialog` (new, 86 nonblank) — §D2 and §D3.

### 3.9 the wiring, the legacy pages and the gates

- `App.tsx` — 1,097 → 1,141 (+44): the lazy
  `SetupV2` / `ConfigCenterV2` / `BackupsV2` imports, the three
  `v2 && active === "…"` branches of the V2 dispatch, the overlay branch
  (`v2 ? <SetupV2 overlay …`) and the `v2AdminView` gate.
- `features/setup/components/page.tsx` — 866 →
  869 (+3): the local helper copies are
  gone; it imports `@/lib/setup` (`setupProviderConfigBody`, `setupKeyAddBody`,
  `setupKeyProblem`, `setupModelConfigBody`, `setupPasswordProblem`,
  `setupPasswordConfigBody`, `setupTelegramProblem`,
  `setupTelegramAccountBodies`, `setupRoutingProblem`, `setupRoutingPlan`,
  `setupPreviousStep`) and keeps its own chrome, its legacy primitives and its
  own markup.
- `features/setup/components/Setup.tsx` — 23 →
  21 (−2): the barrel re-exports
  `Setup` from `./page` and the rules / view types from `@/lib/setup` (they
  used to come from `./lib/setup`, which is deleted).
- `features/setup/lib/setup.ts` — deleted (130 → 0).
- `components/configcenter/page.tsx` — 1,007 → 456
  (−551): the local `ConfigModal`, `AgentConfigRatingPicker`,
  `splitCSV`, the local rule copies and `./types` are gone; it imports
  `@/lib/configcenter`, opens the shared `FieldRow`, `QuickConfigDialog` and
  `AgentRuntimeKeyDialog`, and keeps its chrome, its legacy primitives and its
  markup.
- `components/configcenter/ConfigCenter.tsx` — 19 →
  21 (+2): the barrel re-exports
  `ConfigCenter` from `./page`, the rules from `@/lib/configcenter` and
  `FieldRow` from `@/components/v2/admin/configcenter-field` (it no longer
  re-exports `./types`).
- `components/configcenter/types.ts` — deleted (35 → 0).
- `features/admin/components/Backups.tsx` — 289 →
  227 (−62): the local `Confirm`, the local copy
  and the row derivations are gone; it reads `@/lib/backup` (`backupFilter`,
  `backupKinds`, `backupRunQuery`, `backupRestoredToast`) and opens the shared
  `BackupRestoreDialog`, keeping its chrome, its legacy primitives and its
  markup.
- `ds.v2.test.ts` — 444 → 453 (+9): the
  `components/configcenter/page.tsx: 1` ledger line (the hand-rolled
  `role="dialog"` debt) is removed — paid — and the note records it; the
  `components/v2/admin/` prefix joins the `MIGRATED` list.
- `app/api/payloadtypes.ratchet.test.ts` — 787 →
  787 (0): the `Section` pin and the
  `QuickConfigAction` own-entry move from `components/configcenter/page.tsx`
  to `lib/configcenter.ts`.
- `app/api/viewtypes.ratchet.test.ts` — 184 →
  184 (0): the `SetupCatalog` / `SetupModel`
  / `SetupProvider` import moves from `features/setup/lib/setup` to
  `@/lib/setup`.
- The untouched three (`components/v2/connect/mcp.tsx`,
  `components/v2/connect/channels-dialogs.tsx`, `nav.tsx`) — carried as a
  measured zero in §5.5.

### 3.10 The tests

- `lib/setup.test.ts` (new, 398 nonblank):
  **23 tests** across the copy and the six steps, the
  step arithmetic, the input checks, the submit payloads, `setupRoutingPlan`
  and the moved rules.
- `lib/configcenter.test.ts` (new, 606 nonblank):
  **30 tests** across the copy, the provenance and
  grouping, the reload boundaries, the search and counts,
  `buildQuickConfigActions`, the field derivations and the agent runtime
  config store.
- `lib/backup.test.ts` (new, 157 nonblank):
  **10 tests** across the copy, the row derivations,
  the filter and the restore ask.
- `v2admin.test.tsx` (new, 1,673 nonblank):
  **49 tests** across SetupV2 (the six-step walk and routing
  details), ConfigCenterV2 (the page, the shared field row, the quick config
  dialog, the agent runtime config panel and the effective-configuration
  fold), BackupsV2, the three shared dialogs, and the wiring / one-copy
  describe.
- `features/setup/components/Setup.test.tsx` (314 →
  317 nonblank): **12 tests** — one assertion
  added to the stored-credential test (the key-request copy is absent), a
  discovery-run correction (§2 D4); the legacy wizard reads the shared rules
  and stays green.
- `components/configcenter/ConfigCenter.test.tsx` (299 →
  302 nonblank): **13 tests**; the secret-input test
  queries the document because the edit form is a Radix dialog portalled to
  `document.body`.
- `features/admin/components/Backups.test.tsx`: **3 tests**,
  unchanged — the legacy list/dialog/guard tests stay green on the shared
  `BackupRestoreDialog`.
- `ds.v2.test.ts` (444 → 453 nonblank): no test added or
  removed — the Config Center ledger line is removed (debt paid) and the note
  records it; `components/v2/admin/` joins `MIGRATED`.
- The 13-file gate set: `lib/setup.test.ts` (23) +
  `lib/configcenter.test.ts` (30) +
  `lib/backup.test.ts` (10) +
  `features/setup/components/Setup.test.tsx` (12) +
  `components/configcenter/ConfigCenter.test.tsx` (13) +
  `features/admin/components/Backups.test.tsx` (3) +
  `v2admin.test.tsx` (49) +
  `payloadtypes.ratchet.test.ts` (3) +
  `viewtypes.ratchet.test.ts` (1) +
  `boundaries.test.ts` (2) + `ds.v2.test.ts`
  (10) + `tokens.v2.test.ts` (11) +
  `designsystem.test.ts` (11) = **178 tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` (run with `KNIP_DISABLE_RAW_TRANSFER=1`: the host's commit headroom could not back the oxc-parser raw-transfer buffer, and knip's own switch selects the plain AST path) |
| the whole vitest suite | **240 files / 3,422 tests passed** |
| the 13-file gate set (the one every mutation was asked of) | green (13 files / 178 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (8.81 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (496.42 MB in 54.2s), exit 0 |
| `npm run build` + a second build | 186 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **133 passed, 1 skipped**, `WEBUI-E2E PASS`, exit 0 |

The 13 gates are `lib/setup.test.ts` · `lib/configcenter.test.ts` ·
`lib/backup.test.ts` · `features/setup/components/Setup.test.tsx` ·
`components/configcenter/ConfigCenter.test.tsx` ·
`features/admin/components/Backups.test.tsx` · `v2admin.test.tsx` ·
`payloadtypes.ratchet.test.ts` · `viewtypes.ratchet.test.ts` ·
`boundaries.test.ts` · `ds.v2.test.ts` · `tokens.v2.test.ts` ·
`designsystem.test.ts`.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**204 mutations over 13 files**, asked of the **same 13 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m034 | `lib/setup.ts` | the copy (`SETUP_TITLE`, the overlay heading, the ready lines), the six steps, `setupProviderBadge`, the step arithmetic (index, number, title, detail, progress, previous), the input checks (key, password, Telegram, routing), the submit payloads (the three single-setting bodies, the keyring body, the Telegram account bodies), `setupRoutingPlan` (chain name, default, routing), and the moved helpers (`providerKeyEnv`, `anyCredentialed`, `rankProviders`, `setupModelChain`, `setupFallbackCandidates`) |
| m035–m085 | `lib/configcenter.ts` | the copy, the provenance and grouping rules (`isRegistered`, `categoryOf`, `iconFor`, `sectionDomID`, `configGroupSections`), the reload boundaries (`reloadBoundariesFromSections`, `summarizeReloadBoundaries`, `envPreview`), the search and counts (`configFilterSections`, `configSetCount`, `configSectionSetCount`), `buildQuickConfigActions`, the field derivations (`configFieldManaged`, `configFieldLocked`, `configFieldOriginal`, `configFieldDirty`, `configFieldShortEnv`, `configFieldStatusText`, `configSaveBody`, `configSaveToast`, `configClearedToast`) and the agent runtime config store (`splitCSV`, `agentConfigScopeLabel`, `summarizeAgentConfigEntries`, `agentConfigRuntimeSummary`, `agentConfigSaveReady`, `agentConfigFormBody`, `agentConfigDeleteAsk`, `agentConfigRatingTone`, `agentConfigAccessLines`) |
| m086–m099 | `lib/backup.ts` | the copy, the row derivations (`backupRestoredPath`, `backupSubjectLabel`, `backupAlreadyApplied`), `backupRunQuery`, the filter (`backupKinds`, `backupFilter`), the restore ask (`backupRestoreTarget`, `backupRestoreAsk`) and `backupRestoredToast` |
| m100–m121 | `components/v2/admin/setup.tsx` | `SetupV2`: the Skip button and the Back control, the password pair check, the keyless / stored-credential / key paths and their ready lines, the key problem block, the provider search empty sentence and reset, the Sync body and its aria label, the catalog failure toast, the saved-key ready line, the Telegram bodies, the task-chip and fallback toggles, the routing-mode buttons, the chain-failure stay and the routing mode passed to `setupRoutingPlan` |
| m122–m141 | `components/v2/admin/configcenter.tsx` | `ConfigCenterV2`: the page title, the live-count chip, the search input, the empty hint, the error states and their retries, the Refresh call and its disabled state, the shared field row props, the quick dialog props and its close, the agent panel heading level, the table caption, the delete ask and its endpoint, the Refresh and Add callbacks, the load-failure toast and the empty reset, and the inventory mount inside the accordion |
| m142–m149 | `components/v2/admin/configcenter-field.tsx` | the shared `FieldRow` / `FieldEditDialog`: the save post and its toast, the Cancel without posting, the input types, the explicit clear write, the managed badge and the locked badge, and the Clear button rule |
| m150–m159 | `components/v2/admin/configcenter-dialogs.tsx` | `QuickConfigDialog`: the Escape / close handler, the footer Cancel, the values passed to each row; `AgentRuntimeKeyDialog`: the save handler (close + reset + onSaved), the reset after save, the Save disabled gate, the set body, the failure toast, and the Cancel without posting |
| m160–m173 | `components/v2/admin/backup.tsx` | `BackupsV2`: the id column, the Restore disabled gate, the Kind `Select` and its All kinds item, the query on Refresh, the Refresh click, the Refresh aria label, the error states and their retries, the empty state, the apply post, the restored toast, the failure toast, and the first-read loading branch |
| m174–m178 | `components/v2/admin/backup-dialogs.tsx` | `BackupRestoreDialog`: the title, the message, the busy Escape guard, the busy confirm label, and the confirm button's disabled gate |
| m179–m188 | legacy `features/setup/components/page.tsx` | the Sync call and button, the stored-credential reuse, the keyring post, the model config post, the keyless finish, the default password, the task-chip toggle, the custom password post, the overlay Skip and the legacy page's shared copy reads |
| m189–m198 | legacy `components/configcenter/page.tsx` | the empty state, the search filter and input, the registered provenance badge, the section aria label, the shared `FieldRow` wiring, the delete ask, the delete endpoint, the total badge, and the access line |
| m199–m202 | legacy `features/admin/components/Backups.tsx` | the heading, the subject label, the Restore click and the already-applied disabled gate |
| m203–m204 | `App.tsx` | the `v2 && active === "configcenter"` and `v2 && active === "backup"` branches of the V2 dispatch (the wiring test scans the source) |

**No literal occurred more than once** — every one of the 204 rows applied at
`occ=1 nth=1`, the generator reported no NOT FOUND and no MULTI, and the dry
run applied **204 of 204**.

### 5.2 Runs B and C

**204 mutations, all caught with the expected assertion, run twice, and
the two reports are byte-identical** — SHA-256 `9100BA2EE53928E6D13262D8BB98B3BF4490A627D7181A592E91FF790E63EEF4`, **72,300
bytes each, 0 lines differing of 204**. Both reports carry
`CAUGHT=204` and no other class, and all 204 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 1721 s and run C
1514 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof. The recorded pair is the fresh B and C on the tree carrying the final
mutated files, after the row corrections and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 204 rows:
**385 hit entries, 132 distinct failing tests, the
most frequent appearing in 14 rows, none in all 204**, and **no
row with an empty `Hits` column** (0 rows with no hits). A green
verdict over a set that contains a permanently red gate would have shown up as
one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the 13 mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 13 gates, and the whole frontend typecheck.

Two scans ran on the tree the mutations were recorded on — **after run B** and
**after run C** — and both printed `compared 13 file(s) against the baseline`,
the frontend file set before and after, `NO RESIDUE — the tree is the tree the
gates were asked about`, and exited 0. A third scan was run by hand after the
documentation edits (which touch no frontend file) and printed the same lines,
exit 0.

The file set is exactly this slice's, so no file appeared or vanished under the
runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (the `SETUP_TITLE`
copy in `lib/setup.ts` changed to `Set up`) is rejected **on `src/lib/setup.ts`**;
and a copy carrying a mutated page title (`title="Configuration"` in
`configcenter.tsx`) is rejected **on `src/components/v2/admin/configcenter.tsx`**
— `THE SCAN BITES: a pristine tree passes, a one-line leftover is rejected on
the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**181 → 186 files, 3,096,302 → 3,139,247 bytes (+42,945).** chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **179 prefixes, 160 identical in size, 19 changed, 110 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/setup.js` *(new)* | 0 | 20,440 | **+20,440** |
| `assets/configcenter-dialogs.js` *(new)* | 0 | 19,824 | **+19,824** |
| `assets/ConfigCenter.js` | 27,453 | 10,187 | **−17,266** |
| `assets/configcenter.js` *(new)* | 0 | 11,927 | **+11,927** |
| `assets/backup.js` *(new)* | 0 | 4,790 | **+4,790** |
| `assets/index.js` | 227,251 | 230,557 | **+3,306** |
| `assets/backup-dialogs.js` *(new)* | 0 | 2,541 | **+2,541** |
| `assets/Backups.js` | 7,086 | 5,182 | **−1,904** |
| `assets/Setup.js` | 21,032 | 19,964 | **−1,068** |
| `assets/index.css` | 138,867 | 139,183 | **+316** |
| `assets/Voice.js` | 31,549 | 31,592 | **+43** |
| `assets/AgentDetail.js` | 141,089 | 141,079 | **−10** |
| `assets/approvals.js` | 10,180 | 10,175 | **−5** |
| `assets/Connections.js` | 14,132 | 14,137 | **+5** |
| `assets/council.js` | 7,970 | 7,975 | **+5** |
| `assets/Roster.js` | 33,796 | 33,798 | **+2** |
| `assets/Chat.js` | 46,611 | 46,610 | **−1** |
| `assets/directory.js` | 17,530 | 17,531 | **+1** |
| `assets/schedules.js` | 12,144 | 12,143 | **−1** |

Five new lazy chunks arrived with their shared companions: `assets/setup.js`
(new, 20,440 bytes) is the V2 Setup wizard (`SetupV2`);
`assets/configcenter.js` (new, 11,927 bytes) is the V2 Config Center
(`ConfigCenterV2`); `assets/configcenter-dialogs.js` (new, 19,824 bytes)
carries the shared `FieldRow`, its edit dialog, `QuickConfigDialog` and
`AgentRuntimeKeyDialog`, plus the `lib/configcenter` rules both shells import;
`assets/backup.js` (new, 4,790 bytes) is the V2 Backups surface; and
`assets/backup-dialogs.js` (new, 2,541 bytes) is the shared restore dialog. The
legacy chunks shrink: `ConfigCenter.js` 27,453 → 10,187 (**−17,266**) because
its hand-rolled `ConfigModal`, inline `AgentConfigRatingPicker` and local rule
copies left it for the shared dialogs and the shared lib, `Backups.js`
7,086 → 5,182 (**−1,904**) and `Setup.js` 21,032 → 19,964 (**−1,068**). The
shell's entry chunks move a little (`index.js` +3,306, `index.css` +316) for
the three lazy imports; the remaining small moves (`Voice.js` +43,
`AgentDetail.js` −10, `approvals.js` −5, `Connections.js` +5, `council.js` +5,
`Roster.js` +2, `Chat.js` −1, `directory.js` +1, `schedules.js` −1) are
chunk-split moves; the remaining 160 prefixes are identical in size.

Seven prefixes carry more than one chunk before and after: `assets/acp.js`
(2 → 2) 6,859, `assets/chains.js` (2 → 2) 11,611, `assets/connections.js`
(2 → 2) 19,113, `assets/models.js` (2 → 2) 10,568, `assets/oversight.js`
(2 → 2) 16,467, `assets/sandbox.js` (2 → 2) 13,014 and `assets/skills.js`
(2 → 2) 23,589 — unchanged collisions.

The slice's own words resolve in one file each, which is the measurement that
says this bundle is this slice: `Agent runtime key` appears in **exactly one**
file under `dist/assets` — `configcenter-dialogs-sv8KxpY7.js`, the shared
dialogs chunk; `Config sections` appears in **exactly one** —
`configcenter-D6kzuXin.js`, the V2 Config Center chunk; `backup-run-filter`
appears in **exactly one** — `backup-BJPYKAA5.js`, the V2 Backups chunk; and
`Restore checkpoint?` appears in **exactly one** — `backup-dialogs-0iEHhWSh.js`,
the shared restore dialog chunk. `SetupV2` appears in exactly two files:
`setup-DU3_YKsB.js` (the wizard chunk) and the entry chunk `index-Bo85g-4o.js`
(its lazy map).

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **186 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`d90300e0a372f10fd4e67944df8e40683863addc`) and never
from a remembered number — a file that does not exist there counts 0 (which is
how the new production files and the new test files report), and a file
deleted here counts 0 after (which is how `features/setup/lib/setup.ts` and
`components/configcenter/types.ts` report). Two independent implementations —
PowerShell with .NET file IO, and Node with `git show` + `fs` — agree on
**every row, all three subtotals and the total** (33 lines each,
normalized: 0 differing).

**Group 1, the 26 files this slice touched:
3,466 → 6,177 production (+2,711) and
2,028 → 4,877 tests (+2,849). Group 2, the
3 files it did not: 1,811 → 1,811 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/setup.ts` *(new)* | 0 | 321 | +321 |
| `lib/configcenter.ts` *(new)* | 0 | 466 | +466 |
| `lib/backup.ts` *(new)* | 0 | 106 | +106 |
| `components/v2/admin/setup.tsx` *(new)* | 0 | 1,001 | +1,001 |
| `components/v2/admin/configcenter.tsx` *(new)* | 0 | 615 | +615 |
| `components/v2/admin/configcenter-field.tsx` *(new)* | 0 | 323 | +323 |
| `components/v2/admin/configcenter-dialogs.tsx` *(new)* | 0 | 250 | +250 |
| `components/v2/admin/backup.tsx` *(new)* | 0 | 274 | +274 |
| `components/v2/admin/backup-dialogs.tsx` *(new)* | 0 | 86 | +86 |
| `features/setup/…/page.tsx` | 866 | 869 | +3 |
| `features/setup/…/Setup.tsx` | 23 | 21 | **−2** |
| `features/setup/…/setup.ts` *(deleted)* | 130 | 0 | **−130** |
| `components/configcenter/page.tsx` | 1,007 | 456 | **−551** |
| `components/configcenter/ConfigCenter.tsx` | 19 | 21 | +2 |
| `components/configcenter/…/types.ts` *(deleted)* | 35 | 0 | **−35** |
| `features/admin/…/Backups.tsx` | 289 | 227 | **−62** |
| `App.tsx` | 1,097 | 1,141 | +44 |
| **group 1, production (17 files)** | **3,466** | **6,177** | **+2,711** |
| `lib/setup.test.ts` *(new)* | 0 | 398 | +398 |
| `lib/configcenter.test.ts` *(new)* | 0 | 606 | +606 |
| `lib/backup.test.ts` *(new)* | 0 | 157 | +157 |
| `src/v2admin.test.tsx` *(new)* | 0 | 1,673 | +1,673 |
| `features/setup/…/Setup.test.tsx` | 314 | 317 | +3 |
| `components/configcenter/…/ConfigCenter.test.tsx` | 299 | 302 | +3 |
| `ds.v2.test.ts` | 444 | 453 | +9 |
| `app/api/payloadtypes.ratchet.test.ts` | 787 | 787 | **0** |
| `app/api/viewtypes.ratchet.test.ts` | 184 | 184 | **0** |
| **group 1, tests (9 files)** | **2,028** | **4,877** | **+2,849** |
| `components/v2/connect/mcp.tsx`, `components/v2/connect/channels-dialogs.tsx`, `nav.tsx` (3 files) | 1,811 | 1,811 | **0** |
| **TOTAL over the 29 measured files** | **7,305** | **12,865** | **+5,560** |

**Split by what it is: production +2,711, tests +2,849.**
Production is the three new lib modules (`lib/setup.ts`, `lib/configcenter.ts`,
`lib/backup.ts`), the six new V2 files (`setup.tsx`, `configcenter.tsx`,
`configcenter-field.tsx`, `configcenter-dialogs.tsx`, `backup.tsx`,
`backup-dialogs.tsx`), the legacy pages and barrels, the two deleted files
(`features/setup/lib/setup.ts`, `components/configcenter/types.ts`) and
`App.tsx`. Tests are the four new test files (`lib/setup.test.ts`,
`lib/configcenter.test.ts`, `lib/backup.test.ts`, `v2admin.test.tsx`), the
updated Setup and Config Center legacy tests, the `ds.v2`
ledger removal and the two ratchet pins.

**The 29-file window is this slice's own, so its TOTAL is not a trend line
against 3g-4's 25-file window** — the two windows do not contain the same files.

**The three untouched files are a measured zero**, which is what "the previous
slice's Connect surfaces, the shared Channels dialog and the legacy console's
lazy import did not move in this slice" means as a number rather than as a
promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium.

**Local run on the final tree: `133 passed`, `1 skipped` (1.8m), `WEBUI-E2E PASS`, exit 0.** The one skip is the spec's own conditional (`frontend/e2e/v2-policy.spec.ts:119`, message `the demo daemon governs no capability, so there is no level to change`), reported by Playwright as `-` (skipped) rather than as a failure; no policy or e2e file changed in this slice, and the same suite reported 134 passed in the previous slice. No custom e2e spec was added in this slice (the recent V2 slices added none); the existing Playwright suite runs green against the bundle built from this tree. CI, on Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus new V2 surfaces, three shared V2 dialog files, three new
  lib modules and two deleted files.
- **The legacy surfaces' behaviour.** The three legacy pages keep their chrome,
  their markup and their legacy primitives; the shared field row and the
  shared dialogs replace the hand-rolled `ConfigModal`, the inline
  `AgentConfigRatingPicker` and the local `Confirm` with the same fields,
  checks and payloads, and the shared rules are the same rules the pages
  always carried.
- **`nav.tsx`.** Untouched (measured zero, with the other neighbours): the
  legacy console keeps its lazy imports of the three features.
- **The R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts` adds `components/v2/admin/` to `MIGRATED` and the
  `components/configcenter/page.tsx` ledger line is gone (paid); its
  legacy-primitive allowance is still the single `components/ui/feedback`
  entry, and the native `<select>` count is still five.
- **`tokens.v2.test.ts`.** Untouched and green over the new surfaces.
- **The wire.** `/api/catalog`, `/api/catalog/sync`, `/api/routing`,
  `/api/routing/set`, `/api/chains`, `/api/chains/set`, `/api/config/set`,
  `/api/provider/reload`, `/api/provider/keys/add`,
  `/api/channel/account/set`, `/api/config/schema`, `/api/config/values`,
  `/api/configcenter/list`, `/api/configcenter/set`,
  `/api/configcenter/delete`, `/api/rollback/checkpoints` and
  `/api/rollback/apply` keep their parameters, bounds, sentences and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Admin rows (`setup`, `configcenter`, `backup`) gain their V2 surfaces and what they are; the `setup.ts` / `configcenter.ts` / `backup.ts` lib rows are added; the `configcenter/` and `admin/components/Backups.tsx` rows and the `configcenter` / `setup` feature lines name the deleted files, the shared field row and dialogs and the V2 surfaces |
| `architecture/NEXT.md` | the landed V2-3h block (§5's numbers and no others), the shared field row and dialogs, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3h row (V2-3h SHIPPED) |
| `docs/CONSOLE-IA.md` | the Admin rows say what the V2 surfaces are and where the rules live |

## 7. What comes next

**Admin is done — and with it the console's V2 drawing.** Every surface of the
console now has a V2 drawing behind the flag; the last ledger debt of the
Admin section (the hand-rolled Config Center `ConfigModal`) is paid.

**The next slice is V2-4 (the cut)** — removing the legacy console — which
still needs an explicit decision before it happens.
