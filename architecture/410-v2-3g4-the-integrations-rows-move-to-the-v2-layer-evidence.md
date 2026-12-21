# V2-3g-4 — Connect, part four: the Integrations rows move to the V2 layer

V2-3g is the **Connect** section. This slice is **V2-3g-4: Integrations**
(`mcp` · `acp` · `connections`) — the integration rows of the section, the last
surface of Connect, and the only slice that moves three rows in one PR.

This slice moves **Connect › Integrations** behind the flag, writes the MCP
register form **ONCE** as a shared Radix dialog for both shells, and moves the
surfaces' **rules UP** to `src/lib/mcp.ts` (new), `src/lib/connections.ts`
(new) and `src/lib/acp.ts` (extended).

They arrive as the three legacy views, the MCP barrel and the types file this
slice absorbs:

| legacy file | nonblank | legacy primitives it borrowed | the rules / surfaces it owned |
|---|---|---|---|
| `features/mcp/components/page.tsx` | 767 | legacy `Page` / `Card` / `Button` / `Input` / `Badge` / `Modal`, the hand-rolled `McpModal` and the inline `NewServerForm`, a local `CATALOG`, the validators and parsers (`serverNameOk`, `urlOk`, `splitArgs`, `parseEnv`, `parseHeaders`), a local `census` | the MCP Servers page: fetch, census subtitle, server rows and their state badges, the action buttons (attach, detach, enable, remove), the details row, the preset catalogue (category chips, search, added badge, Use prefill), the register form |
| `features/mcp/components/Mcp.tsx` | 24 | — | the barrel: re-exports `Mcp` from `./page` |
| `features/mcp/components/types.ts` | 47 *(deleted)* | — | the view types (`MCPServer`, `CatalogCategory`, `CatalogEntry`) — deleted here; they live in `lib/mcp.ts` now |
| `features/agents/components/ACPAgents.tsx` | 184 | legacy `Page` / `BigStat` / `Badge` / `Button` / `EmptyState` / `SkeletonList` / `ErrorText` / `Disclosure`, inline copy and an inline census | the ACP Agents page: fetch, the three stat cards, the agent cards (default star, state badge, version, copyable command / install hint, usage line, docs link), the host disclosure, refresh |
| `features/connections/components/page.tsx` | 691 | legacy `Page` / glass cards / `Badge` / `Button`, a local `CATALOG` copy and local split rules | the Connections page: four reads (`/api/catalog`, `/api/channels`, `/api/mcp`, `/api/nodes`), the Status cards and their actions, the Provider Keys tab (keyless and keyed splits, the key form), the custom-provider card |
| `lib/mcp.ts` | *(new)* | — | the pure rules module this slice creates (R2): the view types, the preset catalogue, the copy and every rule the MCP surface carries |
| `lib/connections.ts` | *(new)* | — | the pure rules module this slice creates (R2): the provider / section view types, the copy, the filters, the splits, the key form and payloads, the custom-card rules |
| `lib/acp.ts` | 47 → 95 | — | extended with the ACP display rules the V2 surface reads: the copy, `acpCensus`, `acpCopiedToast`, `acpHostSummary`, the tones, the usage hint |

**The legacy pages stay.** `nav.tsx` lazy-imports the legacy features for the
legacy console (no `?v2=1`) and the e2e markers point at them, so the V2
surfaces are new files under the flag, not deletions — the same call the
earlier slices made. What left the legacy pages is the hand-rolled `McpModal`
and inline `NewServerForm`, the local rule copies and the local view types;
their chrome and their markup stay.

The legacy tests (`features/mcp/components/Mcp.test.tsx`
279 → 126 nonblank, `ACPAgents.test.tsx`
99 → 109 nonblank) are updated to pin the
assertions the discovery run found missing (§2 D4) and are green. The MCP
legacy test's 21 tests become 7: its 11 rule tests moved up to
`lib/mcp.test.ts` with the rules, its three register-form tests moved to
`v2integrations.test.tsx` with the shared dialog, and its listing test now
asserts the census subtitle. The test files this slice touches are
`lib/mcp.test.ts` (new, 464 nonblank / 34
tests), `lib/acp.test.ts` (22 → 106 /
7 tests), `lib/connections.test.ts` (new,
478 nonblank / 21 tests),
`v2integrations.test.tsx` (new, 1,284 nonblank / 54
tests), `ds.v2.test.ts` (440 → 444) and
`app/api/payloadtypes.ratchet.test.ts` (786 → 787).

## 1. What was there

Three facts decided the shape of this slice:

1. **The rules were behind the R2 wall.** `boundaries.test.ts` forbids shared →
   feature (`components/` and `lib/` may not import `features/`, and `ALLOWED`
   is empty). A V2 surface in `components/v2/connect/` therefore could not read
   a single rule the legacy pages carried — the MCP validators, parsers,
   catalogue filter, census and action wording, the Connections status sections,
   item visibility, key form and payloads, the ACP census and display rules.
   They move UP to `src/lib/mcp.ts`, `src/lib/connections.ts` and
   `src/lib/acp.ts`, and BOTH shells read the one copy. The three MCP view types
   also leave `features/mcp/components/types.ts`, which is deleted.
2. **The MCP register form lived in the old provider.** The legacy page carried
   a hand-rolled `McpModal` (`role="dialog"` through the legacy `Modal`) wrapping
   the inline `NewServerForm` — the old provider's overlay, and the one
   `role="dialog"` debt the `ds.v2` ledger still listed for this feature.
   Writing the form **once** as a Radix `Dialog` on the V2 skin lets both shells
   open the same copy and pays that debt.
3. **Three rows, one contract.** MCP is a table over `/api/mcp` with a preset
   catalogue and a register dialog; ACP is a read-only inventory over
   `/api/acp/agents` with three stat tiles, agent cards and a host disclosure;
   Connections is a two-tab surface (Status over four reads, Provider Keys over
   the catalog) where the native `<select>` of the legacy form is replaced by
   the V2 `Combobox` and `Checkbox`. Each V2 surface draws the same states —
   `LoadingState` on the first load, `ErrorState` with a retry, `EmptyState`
   when there is nothing to list — on the V2 primitives.

## 2. The decisions this slice carried

### D1 — the rules move UP; both shells read one copy

`src/lib/mcp.ts` (new, 468 nonblank) holds:

- the view types narrowed from the generated set: `MCPServer`, `CatalogCategory`
  and `CatalogEntry` (moved here from `features/mcp/components/types.ts`, which
  is gone);
- `CATALOG` — the curated preset library (presets with a kernel-valid name, a
  description, and exactly one transport shape: a URL for http, a command plus
  args for stdio) and `CATEGORY_LABELS`;
- the copy: `MCP_TITLE`, `MCP_DESCRIPTION`, `MCP_LIST_LABEL`,
  `MCP_REFRESH_LABEL`, `MCP_CATALOG_BUTTON`, `MCP_REGISTER_BUTTON`,
  `MCP_HOW_ATTACH_TITLE` / `MCP_HOW_ATTACH`, `MCP_EMPTY_TITLE` /
  `MCP_EMPTY_HINT`, `MCP_CATALOG_HINT` / `MCP_CATALOG_NOTE`,
  `MCP_CATALOG_SEARCH_LABEL` / `MCP_CATALOG_SEARCH_PLACEHOLDER`,
  `MCP_CATALOG_FILTER_LABEL`, `MCP_TRANSPORT_STDIO`, `MCP_CATALOG_REMOTE_BADGE`,
  `MCP_CATALOG_ADDED_BADGE`, `MCP_CATALOG_USE`, `MCP_NEEDS_PREFIX`,
  `MCP_DETAILS_LABEL`, `MCP_BADGE_REGISTERED` / `MCP_BADGE_AUTO_ATTACH` /
  `MCP_BADGE_LAZY` / `MCP_BADGE_LAZY_TITLE`, `MCP_ENV_PREFIX` /
  `MCP_HEADERS_PREFIX` / `MCP_TOOLS_PREFIX` / `MCP_TOOLS_TITLE`, the register
  dialog's `MCP_FORM_*` constants (transport, name, url, command, args,
  description, `MCP_FORM_ADVANCED_LABEL`, headers, env, tool allowlist, lazy,
  `MCP_FORM_CANCEL_LABEL`, `MCP_FORM_DIALOG_DESCRIPTION`,
  `MCP_FORM_DIALOG_FALLBACK_TITLE` and the help / placeholder lines), and the
  action / confirm / toast sentences (`mcpAriaAttach`, `mcpAriaDetach`,
  `mcpAriaRemove`, `mcpAriaEnable`, `mcpEnableTitle`, `mcpAttachConfirm`,
  `mcpDetachConfirm`, `mcpRemoveConfirm`, `mcpAttachToast`, `mcpDetachToast`,
  `mcpRemoveToast`, `mcpEnableToast`, `mcpCreatedToast`);
- the validators and parsers: `serverNameOk` (the kernel mcp name rule —
  lowercase alnum, leading letter, at most 16), `urlOk`, `transportOf`,
  `splitArgs`, `splitTools`, `parseEnv`, `parseHeaders`;
- the catalogue rules: `filterCatalog` (category chip AND case-insensitive
  query over name and description, trimmed), `mcpCatalogCats` (leads with All
  and counts every category), `mcpCatalogEmpty` (names the trimmed query),
  `mcpCatalogPrefill` (the preset → form seed);
- the row views: `mcpCensus` (`N server(s) · M attached`), `mcpAttachedBadge`,
  `mcpCommandLine`;
- the register form's rules: `mcpForm*` (`mcpFormRemote`, `mcpFormLazy`,
  `mcpFormSecretCount`, `mcpFormToolCount`, `mcpFormValid`),
  `mcpAdvancedConfigured`, `mcpAdvancedSummary`, `mcpRegisterPayload` (the
  stdio / http bodies) and `mcpRegisterTitle`.

`src/lib/connections.ts` (new, 479 nonblank) holds:

- the view types narrowed from the generated set: `ConnectionProvider`,
  `ConnectionChannel`, `ConnectionMcp`, `ConnectionNode`, `ConnectionItem`,
  `ConnectionSection`, `ConnectionStripCounts`, `ConnectionKeyFormState`,
  `ConnectionToast` and `ConnectionCustomState` (the last marked `@own` — the
  browser's own form draft, not a daemon row); the item tone, section target
  and family unions stay file-local;
- the copy: `CONNECTIONS_TITLE`, `CONNECTIONS_DESCRIPTION`,
  `CONNECTIONS_TABS_LABEL`, the tab labels (`CONNECTIONS_TAB_STATUS`,
  `CONNECTIONS_TAB_KEYS`), the section titles (`CONNECTIONS_SECTION_PROVIDERS`,
  `CONNECTIONS_SECTION_CHANNELS`, `CONNECTIONS_SECTION_MCP`,
  `CONNECTIONS_SECTION_NODES`) with their labels (`CONNECTIONS_LABEL_KEYED` /
  `CONNECTIONS_LABEL_LIVE` / `CONNECTIONS_LABEL_ATTACHED` /
  `CONNECTIONS_LABEL_REACHABLE`), `CONNECTIONS_KEYS_PREAMBLE`,
  `CONNECTIONS_FILTER_LABEL` / `CONNECTIONS_FILTER_PLACEHOLDER`,
  `CONNECTIONS_REFRESH_LABEL`, `CONNECTIONS_SECTION_KEYLESS`,
  `CONNECTIONS_SECTION_KEYED`, `CONNECTIONS_SECTION_CUSTOM`,
  `CONNECTIONS_RUNTIME_KEYLESS`, `CONNECTIONS_KEYED_BADGE`,
  `CONNECTIONS_API_KEY_PLACEHOLDER`, `CONNECTIONS_KEY_LABEL`,
  `CONNECTIONS_ENV_LABEL`, `CONNECTIONS_DEFAULT_MODEL_LABEL`,
  `CONNECTIONS_MODEL_COUNT_SUFFIX`, `CONNECTIONS_MODEL_PLACEHOLDER`,
  `CONNECTIONS_DEFAULT_BRAIN_LABEL`, `CONNECTIONS_CUSTOM_DEFAULT_BRAIN_ARIA`,
  `CONNECTIONS_KEYLESS_CONNECT` / `CONNECTIONS_KEYLESS_RECONNECT`,
  `CONNECTIONS_KEY_SAVE` / `CONNECTIONS_KEY_REPLACE`, the custom-card labels
  (`CONNECTIONS_CUSTOM_*`) and the toast sentences (`connectionKeyedToast`,
  `connectionConnectedToast`, `connectionErrorToast`);
- the Status rules: `connectionStripCounts` (the four cards' counts),
  `connectionSections` (the four sections with their items, count labels,
  actions and empty hints), `connectionVisibleItems` / `connectionHasMore` /
  `connectionMoreLabel` (eight items, then `+N more`);
- the Provider Keys rules: `connectionFilter` (name or id, case-insensitive),
  `connectionKeylessProviders` / `connectionKeyedProviders`,
  `connectionDefaultForm`, `connectionAttachProblem`,
  `connectionAttachPayload`, `connectionKeylessPayload`;
- the custom-provider card's rules: `connectionCustomSeed`,
  `connectionCustomProblem`, `connectionCustomConnectPayload`,
  `connectionCustomKeyPayload`, the default-writes bodies
  (`connectionDefaultProviderBody`, `connectionDefaultModelBody`).

`src/lib/acp.ts` (extended, 47 → 95 nonblank) gains
the display rules both ACP shells read:

- the copy: `ACP_TITLE`, `ACP_DESCRIPTION`, `ACP_REFRESH_TITLE`,
  `ACP_EMPTY_TITLE` / `ACP_EMPTY_HINT`, `ACP_STAT_CATALOG` /
  `ACP_STAT_INSTALLED` / `ACP_STAT_MISSING`, `ACP_INSTALLED_LABEL` /
  `ACP_MISSING_LABEL`, `ACP_DEFAULT_TITLE`, `ACP_COPY_COMMAND_TITLE` /
  `ACP_COPY_INSTALL_TITLE`, `ACP_DOCS_LABEL` / `ACP_DOCS_TITLE`,
  `ACP_HOST_TITLE`, `ACP_HOST_DEFAULT_PREFIX`, `ACP_HOST_NO_DEFAULT_SUFFIX`,
  `ACP_HOST_NO_DEFAULT_HINT`, `ACP_HOST_HINT`;
- `acpCensus` (total, installed, missing), `acpUsageHint` (active, installed,
  missing), `acpCopiedToast`, `acpHostSummary`, `acpInstalledTone`,
  `acpMissingTone`.

The legacy pages now import the lib files and keep their own chrome; the V2
surfaces and the shared dialog import the same copy; the MCP barrel re-exports
`Mcp` from `./page`.

### D2 — one implementation, two shells: the MCP register dialog is a shared Radix dialog

`components/v2/connect/mcp-dialogs.tsx` (new, 352 nonblank)
holds `McpRegisterDialog` **once**:

- a Radix `Dialog` (`open` / `onOpenChange`, size `lg`) with the title from
  `mcpRegisterTitle(initial)`, the `MCP_FORM_DIALOG_DESCRIPTION` description
  and the form seeded from the `initial` prefill it is opened with (or a blank
  form);
- the **transport group**: a `role="group"` labelled `MCP_FORM_TRANSPORT_LABEL`
  with two `aria-pressed` buttons (stdio / remote) rather than a native select;
- the **fields**: a `Field id label` per input (`mcp-name` with the name help,
  `mcp-url` for remote or `mcp-command` + `mcp-args` for stdio,
  `mcp-description` — each child an `<input>` the label resolves);
- the **advanced** `Accordion` (the headers field for remote, the env field for
  stdio, the tool allowlist and the lazy-dispatcher button) opened by default
  when a prefill already configures one (`mcpAdvancedConfigured`) and collapsed
  otherwise, with the lazy button carrying `aria-pressed` and the trigger
  carrying `mcpAdvancedSummary(state)`;
- the **footer**: Cancel (closes through `onOpenChange(false)`, disabled while
  submitting) and Register (`disabled={!valid || submitting}` —
  `mcpFormValid`), which builds the body with `mcpRegisterPayload(state)`, posts
  `postJSON("/api/mcp/add", …)`, fires `onCreated(name)` on success and
  `onError((e as Error).message)` on a failed post.

**The legacy page opens the same dialog.** Its `McpModal` and inline
`NewServerForm` are gone; `features/mcp/components/page.tsx` keeps its own
chrome and renders `McpRegisterDialog` exactly as the V2 surface does.

### D3 — the V2 surfaces

`components/v2/connect/mcp.tsx` (new, 519 nonblank) draws `McpV2`:

- the **`Page`** — icon `Plug`, literal title `MCP Servers` (the design-system
  guard reads literal `<Page title="…">` and matches it to the nav label),
  description from `mcpCensus(servers)` once loaded, and the actions Refresh /
  `Popular servers` / `Register server`;
- the **table** — the server rows (name, state badges from `mcpAttachedBadge`
  / `mcpBadgeRegistered`, the transport badge, the launch line from
  `mcpCommandLine`, the action buttons with `mcpAria*` labels), the expanding
  details row (env, headers, tools, description), and the four actions —
  attach / detach / enable / remove — each asking its `mcp*Confirm` first,
  posting through `postAction`, toasting its `mcp*Toast` and reloading;
- the **states**: `ErrorState` with a retry, the shared `LoadingState` until the
  list arrives, the shared `EmptyState` when there are no servers;
- the **preset catalogue** — `FilterChips` from `mcpCatalogCats` labelled
  `MCP_CATALOG_FILTER_LABEL`, the search box labelled
  `MCP_CATALOG_SEARCH_LABEL`, `filterCatalog` over the presets, the added badge
  for presets already registered, the remote badge, the `Use` action seeding
  the register form through `mcpCatalogPrefill`, and the `mcpCatalogEmpty`
  sentence when nothing matches;
- the **shared dialog** — `McpRegisterDialog` keyed by the prefill name
  (`key={prefill?.name || "blank"}`), reloading the list and toasting
  `mcpCreatedToast(name)` after a create.

`components/v2/connect/acp.tsx` (new, 257 nonblank) draws `AcpV2`:

- the **`Page`** — icon `Plug`, literal title `ACP Agents`, description
  `ACP_DESCRIPTION`, and the refresh action titled `ACP_REFRESH_TITLE`;
- the **`StatGrid`** — three `StatTile`s (catalog, installed, missing) with the
  tones from `acpInstalledTone` / `acpMissingTone`;
- the **agent list** — `ul aria-label="ACP agents"` of `section aria-label={a.name}`
  cards: the default star when `a.active`, the state `Badge`, the slug, the
  description, the version for installed agents, the copyable launch command or
  install hint (`acpCopiedToast(what)` toast on copy), the usage line
  `acpUsageHint(a)` and the docs link;
- the **host disclosure** — the V2 `Accordion` whose trigger is
  `acpHostSummary(inv)` (naming a missing default) and whose content carries
  the OS, the configured default or the no-default hint, and `ACP_HOST_HINT`;
- the **states**: `ErrorState` with a retry, `LoadingState`, `EmptyState`.

`components/v2/connect/connections.tsx` (new, 745 nonblank) draws
`ConnectionsV2`:

- the **`Page`** — literal title `Connections`, `CONNECTIONS_DESCRIPTION`, and
  the V2 `ViewTabs` (`Status` / `Provider Keys`);
- **StatusTab** — reads the four sources in one `Promise.all`
  (`/api/catalog`, `/api/channels`, `/api/mcp`, `/api/nodes`), and a failed read
  is an `ErrorState` with a retry that re-reads all four (the legacy page
  swallowed it) — outlined as a deliberate difference; the four `StatusCard`s
  from `connectionSections` (counts from `connectionStripCounts`, items folded
  by `connectionVisibleItems` / `connectionMoreLabel`, the empty hints and the
  actions: `Add provider` switches tab without touching the address,
  `Manage channels` → `#channels`, `Manage MCP` → `#mcp`, `Manage nodes` →
  `#config`); `LoadingState` and `Refresh`;
- **ProviderKeysTab** — the preamble, the filter input, Refresh, the keyless
  section (one-click connect with `connectionKeylessPayload`, a credentialed
  runtime labelled `Reconnect` and the no-key note), the keyed section
  (`KeyedRow`: the env `Combobox` when a provider has more than one env, the
  key input, the model `Combobox` when the provider lists models or a free-text
  model input otherwise, the default-brain `Checkbox` disabled until a model is
  set, and the Save button disabled while the save is in flight — Save posts
  `connectionAttachPayload`, writes the default provider / model and reloads when
  `makeDefault` is set, then refreshes), the custom-provider card (the family
  toggle, the env-var slug check, `connectionCustomConnectPayload` +
  `connectionCustomKeyPayload`, the default writes, the reset to
  `connectionCustomSeed()` and the daemon's message toasted on failure), the
  `ErrorState` with a retry for a failed catalog read, `LoadingState`;
- no native `<select>` on this surface: the env and model pickers are the V2
  `Combobox`, the default-brain switch is the V2 `Checkbox`.

Every sentence comes from the lib files. The legacy pages keep the legacy
primitives while the V2 surfaces draw on the V2 layer.

### D4 — the discovery run and the corrections

Run A (190 rows, 1424 s) was the discovery run: **179 CAUGHT,
10 ESCAPED (`m004, m014, m055, m141, m162, m164, m176, m179, m180, m181`) and
1 UNKNOWN (`m142`)** and no other class. Nine were real gaps in the tests, one
was an equivalent mutant and one was an invalid mutation:

- **m004** split the args on `" "` instead of `/\s+/`. The test only fed spaces,
  so both splits agreed; it now feeds a tab-separated pair, and the row is
  **CAUGHT by *"splits the one-line args field on whitespace, dropping blanks"***.
- **m014** dropped the query `trim()` in `filterCatalog`. The test had no padded
  query; it now asks for `"  FIRE  "`, and the row is **CAUGHT by *"narrows by
  category chip and matches name/description case-insensitively"***.
- **m055** computed `missing` as `installed` in `acpCensus`. The fixture had one
  installed and one missing, so both agreed; the test now counts a three-agent
  inventory (1 installed, 2 missing), and the row is **CAUGHT by *"counts
  installed and missing agents"***.
- **m141** inverted the default star (`{a.active && …}` → `{!a.active && …}`).
  The test only asked that *a* star exists; it now asks that the Gemini CLI card
  carries it and the Codex card does not, and the row is **CAUGHT by *"shows
  each agent's metadata, badges, default star, versions, hints and docs link"***.
- **m142** replaced the host disclosure's summary with `ACP_HOST_TITLE` — an
  identifier the file does not import, so the render threw a `ReferenceError`
  (the UNKNOWN: a crash is never a catch). It now passes `acpHostSummary(null)`,
  a valid call that drops the missing-default suffix, and the row is
  **CAUGHT by *"summarises the host disclosure and shows OS + hint once opened"***.
- **m162** added `disabled={false}` to the env button — a no-op on a button
  that was never disabled, an equivalent mutant. It now raises the multi-env
  gate (`envs.length > 1` → `envs.length > 2`), and the row is **CAUGHT by
  *"offers a multi-env provider a combobox and a free-text model input"***.
- **m164** pinned the keyed row's Save button to never disabling. The attach
  test now holds the first `postJSON` in a deferred promise and asserts the
  button is disabled while in flight, and the row is **CAUGHT by *"attaches a
  key to a catalog-known provider with the catalog's env and refreshes"***.
- **m176** replaced the legacy MCP page's `mcpCensus(servers)` with
  `mcpCensus([])`. The legacy test does not read the subtitle; it now asserts
  `2 server(s) · 1 attached`, and the row is **CAUGHT by *"renders servers from
  /api/mcp with attachment status and command line"***.
- **m179** swapped the legacy ACP installed / missing badges. The test counted
  both words anywhere; it now asserts them inside each agent's own header row,
  and the row is **CAUGHT by *"shows each agent with correct name, status badge,
  and metadata"***.
- **m180** changed the legacy launch copy's `what` from `"command"` to
  `"install command"`. The legacy test never clicked; it now clicks and asserts
  the toast reads exactly `command copied` (the substring `command copied` was
  still contained in `install command copied`, so the first strengthening did
  not catch it — the assertion is exact), and the row is **CAUGHT by *"shows
  copyable launch command for installed agents"***.
- **m181** changed the legacy copy toast's kind from `success` to `info`. The
  same test now asserts the status toast's success ring, and the row is
  **CAUGHT by *"shows copyable launch command for installed agents"***.

The eleven rows were probed together (`-Ids m004,m014,m055,m141,m142,m162,m164,m176,m179,m180,m181`, report `v2_3g4_report_fix.tsv`): **10 CAUGHT and m180 ESCAPED** — its `toContain("command copied")` assertion passed inside `install command copied`. The assertion became exact and m180 was re-probed alone (`-Ids m180`, report `v2_3g4_report_fix2.tsv`): **CAUGHT, 1 of 1**, exit 0. The product source did not change — only the test files and the generator (one invalid and one equivalent row retargeted). The generator re-ran (190 mutations, no NOT FOUND, the two intentional MULTIs carrying `nth=1`; the dry run applied 190 of 190), the baseline was re-captured on the final tree (11 files, the 21-line frontend file set), the residue-scan probe passed, and the fresh pair B and C ran on the tree carrying the final mutated files — §5.2.

## 3. What this slice built

### 3.1 `lib/mcp.ts` (new, 468 nonblank)

A pure module: no React, no fetch, no render. The view types, `CATALOG`, the
copy and every rule — §D1. Read by BOTH the V2 surface, the shared dialog and
the legacy page.

### 3.2 `lib/connections.ts` (new, 479 nonblank)

A pure module: the connection view types, the copy, the Status sections, the
eight-item window, the filter, the splits, the key form and payloads, the
custom-card rules — §D1.

### 3.3 `lib/acp.ts` (extended, 47 → 95)

The existing inventory types and census gain the display rules both ACP shells
read — §D1.

### 3.4 `components/v2/connect/mcp-dialogs.tsx` (new, 352 nonblank)

`McpRegisterDialog` — §D2.

### 3.5 `components/v2/connect/mcp.tsx` (new, 519 nonblank)

`McpV2` and its row / catalogue renderers — §D3.

### 3.6 `components/v2/connect/acp.tsx` (new, 257 nonblank)

`AcpV2` and `AgentCard` — §D3.

### 3.7 `components/v2/connect/connections.tsx` (new, 745 nonblank)

`ConnectionsV2`, `StatusTab`, `StatusCard`, `ProviderKeysTab`, `KeyedRow`,
`KeylessRow`, `CustomProviderCard` — §D3.

### 3.8 the wiring, the legacy pages and the gates

- `App.tsx` — 1,076 → 1,097 (+21): the lazy
  `McpV2` / `AcpV2` / `ConnectionsV2` imports and the three
  `v2 && active === "…"` branches of the V2 dispatch.
- `features/mcp/components/page.tsx` — 767 →
  395 (−372): `McpModal`, the inline
  `NewServerForm`, the local `CATALOG`, the validators / parsers and every
  local rule copy are gone; it imports `@/lib/mcp` and opens the shared
  `McpRegisterDialog`, and keeps its own chrome, its legacy primitives and its
  own markup.
- `features/mcp/components/Mcp.tsx` — 24 → 39
  (+15): the barrel re-exports `Mcp` from `./page` and the
  rules and view types from `@/lib/mcp` (they used to be re-exported from
  `./types` and `./page`).
- `features/mcp/components/types.ts` — deleted (47 → 0).
- `features/agents/components/ACPAgents.tsx` — 184 →
  209 (+25): the local copy and inline census
  are gone; it reads `@/lib/acp` and keeps its chrome, its legacy primitives
  and its markup.
- `features/connections/components/page.tsx` — 691 →
  623 (−68): the local split rules and payload
  builders are gone; it reads `@/lib/connections` and keeps its chrome, its
  legacy primitives and its native selects.
- `ds.v2.test.ts` — 440 → 444 (+4): the
  `features/mcp/components/page.tsx: 1` ledger line (the hand-rolled
  `role="dialog"` debt) is removed — paid — and the note records it.
- `app/api/payloadtypes.ratchet.test.ts` — 786 →
  787 (+1): the
  `// @own features/mcp/components/types.ts:CatalogEntry` line moves to
  `// @own lib/mcp.ts:CatalogEntry` (the browser's own preset catalogue, not the
  daemon's server registry), and `// @own lib/connections.ts:ConnectionCustomState`
  is added (the custom-provider form draft, not the daemon's provider catalog
  row).
- The untouched four (`components/v2/connect/chains.tsx`,
  `components/v2/connect/channels.tsx`, `components/v2/connect/channels-dialogs.tsx`,
  `nav.tsx`) — carried as a measured zero in §5.5.

### 3.9 The tests

- `lib/mcp.test.ts` (new, 464 nonblank): **34
  tests** across `serverNameOk`, `splitArgs`, `splitTools`, `parseEnv`,
  `parseHeaders`, `urlOk`, `transportOf`, `CATALOG`, `filterCatalog`,
  `mcpCatalogCats`, `mcpCatalogEmpty`, the copy constants, the census and the
  row views, the action rules and the register form's rules.
- `lib/acp.test.ts` (22 → 106 nonblank):
  **7 tests** across the acp helpers (the census —
  including the three-agent inventory the discovery run added — the usage
  hints), the one-copy words and the display rules.
- `lib/connections.test.ts` (new, 478 nonblank):
  **21 tests** across the copy constants, the section
  predicates, the capped item list, `connectionSections`, the strip counts, the
  key form and payloads, the provider filter and split, and the custom card.
- `v2integrations.test.tsx` (new, 1,284 nonblank):
  **54 tests** across the McpV2 table / actions / catalogue / dialog
  (four describes), AcpV2 (one describe), ConnectionsV2 — the Status tab, the
  Provider Keys tab and the custom provider card (three describes) — and the
  wiring / one-copy describe.
- `features/mcp/components/Mcp.test.tsx` (279 →
  126 nonblank): **7 tests** (was 21) — the 11
  rule tests moved up to `lib/mcp.test.ts`, the three register-form tests moved
  to `v2integrations.test.tsx` with the shared dialog, one test pins the
  shared dialog opening from the Register server button, and the listing test
  now asserts the census subtitle (the assertion the discovery run added).
- `features/agents/components/ACPAgents.test.tsx` (99 →
  109 nonblank): the same tests; the badge test asserts each
  agent's own badge and the copy test clicks the launch command and asserts the
  exact toast and its success kind.
- `ds.v2.test.ts` (440 → 444 nonblank): no test added or
  removed — the MCP ledger line is removed (debt paid) and the note records it.
- The 14-file gate set: `lib/mcp.test.ts` (34) +
  `lib/acp.test.ts` (7) + `lib/connections.test.ts`
  (21) + `features/mcp/components/Mcp.test.tsx` (7) +
  `features/agents/components/ACPAgents.test.tsx` (9) +
  `features/connections/components/Connections.test.tsx`
  (8) + `v2integrations.test.tsx` (54) +
  `payloadtypes.ratchet.test.ts` (3) +
  `viewrows.ratchet.test.ts` (2) +
  `requestrows.ratchet.test.ts` (2) +
  `viewtypes.ratchet.test.ts` (1) +
  `boundaries.test.ts` (2) + `ds.v2.test.ts`
  (10) + `tokens.v2.test.ts` (11) = **171
  tests**.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` (run with `KNIP_DISABLE_RAW_TRANSFER=1`: the host's commit headroom could not back the oxc-parser raw-transfer buffer, and knip's own switch selects the plain AST path) |
| the whole vitest suite | **236 files / 3,310 tests passed** |
| the 14-file gate set (the one every mutation was asked of) | green (14 files / 171 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (8.57 MB), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (494.52 MB), exit 0 |
| `npm run build` + a second build | 181 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **133 passed, 1 skipped**, `WEBUI-E2E PASS`, exit 0 |

The 14 gates are `lib/mcp.test.ts` · `lib/acp.test.ts` ·
`lib/connections.test.ts` · `Mcp.test.tsx` · `ACPAgents.test.tsx` ·
`Connections.test.tsx` · `v2integrations.test.tsx` ·
`payloadtypes.ratchet.test.ts` · `viewrows.ratchet.test.ts` ·
`requestrows.ratchet.test.ts` · `viewtypes.ratchet.test.ts` ·
`boundaries.test.ts` · `ds.v2.test.ts` · `tokens.v2.test.ts`. The
design-system guard (`designsystem.test.ts`) ran in the local gate set too and
is green.

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**190 mutations over 11 files**, asked of the **same 14 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m053 | `lib/mcp.ts` | the copy, the validators (`serverNameOk`, `urlOk`), the parsers (`splitArgs`, `splitTools`, `parseEnv`, `parseHeaders`), `transportOf`, the catalogue (`CATALOG`, `filterCatalog`, `mcpCatalogCats`, `mcpCatalogEmpty`, `mcpCatalogPrefill`), the census and row views (`mcpCensus`, `mcpAttachedBadge`, `mcpCommandLine`), the action rules (the aria labels, the enable title, the three confirms, the toasts), the register form's rules (`mcpForm*`, `mcpAdvanced*`, `mcpRegisterPayload`, `mcpRegisterTitle`) |
| m054–m065 | `lib/acp.ts` | the copy and the display rules: `acpCensus` (installed, missing, tone), `acpUsageHint` (active, installed, missing), `acpCopiedToast`, `acpHostSummary` (the missing-default suffix), the labels and titles |
| m066–m104 | `lib/connections.ts` | the copy and the labels, `connectionStripCounts`, `connectionSections`, `connectionVisibleItems` / `connectionHasMore` / `connectionMoreLabel`, `connectionFilter`, `connectionKeylessProviders` / `connectionKeyedProviders`, the key form rules (`connectionAttachProblem`, `connectionAttachPayload`, `connectionKeylessPayload`, the default-write bodies), the button / toast factories, the custom-card rules (`connectionCustomSeed`, `connectionCustomProblem`, `connectionCustomConnectPayload`, `connectionCustomKeyPayload`) |
| m105–m111 | `components/v2/connect/mcp-dialogs.tsx` | the shared dialog: the seeded / prefilled form state, the transport toggle, the field ids and help, the advanced accordion default, the lazy toggle, the Cancel / Register handlers, the payload post and the created / error callbacks |
| m112–m129 | `components/v2/connect/mcp.tsx` | `McpV2`: the fetch and the three states, the census subtitle, the table rows and badges, the expanding details row, the four actions and their confirms / endpoints / toasts / reload, the preset catalogue (chips, search, added badge, `Use` prefill, the empty sentence), the dialog key and the create callback |
| m130–m144 | `components/v2/connect/acp.tsx` | `AcpV2`: the fetch and the three states, the three stat tiles, the agent cards (star, badges, version, launch / install copy and toasts, usage hint, docs link), the host disclosure trigger and content, the refresh action |
| m145–m172 | `components/v2/connect/connections.tsx` | `ConnectionsV2`: the four Status reads, the error + retry, the cards and their actions, the tabs switch, the Provider Keys preamble / filter / Refresh / error + retry, the keyless connect and its labels, the keyed row (env and model comboboxes, default-brain checkbox, the Save button and its saving gate), the key post and default writes, the custom-provider card (validation, family toggle, payloads, default writes, reset, error toast) |
| m173–m176 | legacy `features/mcp/components/page.tsx` | the census subtitle, the shared dialog wiring and the catalogue filter |
| m177–m182 | legacy `features/agents/components/ACPAgents.tsx` | the stats, the agent badges, the launch copy `what` / toast kind, the host summary |
| m183–m188 | legacy `features/connections/components/page.tsx` | the action targets, the key payloads and the strip counts |
| m189–m190 | `App.tsx` | the lazy import paths and the default-export mappings of `McpV2` / `AcpV2` (the wiring test scans the source) |

**The two MULTI literals** (the second `EmptyState` in `mcp.tsx` and the copy's
second `setErr` in `connections.tsx`) **carry `nth=1`, which selects the first;
nothing else needed one, and the generator reported no NOT FOUND and no other
MULTI.** The dry run applied **190 of 190**.

### 5.2 Runs B and C

**190 mutations, all caught with the expected assertion, run twice, and
the two reports are byte-identical** — SHA-256 `EE68C254492DFEDFAE4E0A9DE08436F77BBEDFF6B810333630025532EF1BE671`, **78,391
bytes each, 0 lines differing of 190**. Both reports carry
`CAUGHT=190` and no other class, and all 190 ids appear exactly
once. The reports carry no timing, so the only thing that may differ between
two identical runs is nothing at all. Run B took 1445 s and run C
1313 s.

Run A is the discovery run described in §2 D4 — it is **not** the reported
proof. The recorded pair is the fresh B and C on the tree carrying the final
mutated files, after the row corrections and the baseline re-capture.

**The failure mode 7b found is absent here, and it was looked for.** In 7b a
gate was RED for the whole run, so its failure appeared in the `Hits` column of
**every** row. Here the `Hits` column was read across all 190 rows:
**444 hit entries, 125 distinct failing tests, the
most frequent appearing in 11 rows, none in all 190**, and **no
row with an empty `Hits` column** (0 rows with no hits). A green
verdict over a set that contains a permanently red gate would have shown up as
one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the 11 mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 14 gates, and the whole frontend typecheck.

Two scans ran on the tree the mutations were recorded on — **after run B** and
**after run C** — and both printed `compared 11 file(s) against the baseline`,
`frontend file set: 21 line(s) before, 21 now`, `NO RESIDUE — the tree is the
tree the gates were asked about`, and exited 0. A third scan was run by hand
after the documentation edits (which touch no frontend file) and printed the
same three lines, exit 0.

The 21 lines in the file set are exactly this slice's, so no file appeared or
vanished under the runs.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying mutation m001 (a narrowed
`serverNameOk` regex in `lib/mcp.ts`) is rejected **on `src/lib/mcp.ts`**; and
a copy carrying a mutated page title (`title="MCP Server"` in `mcp.tsx`) is
rejected **on `src/components/v2/connect/mcp.tsx`** — `THE SCAN BITES: a
pristine tree passes, a one-line leftover is rejected on the right file`,
exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

**174 → 181 files, 3,062,491 → 3,096,302 bytes (+33,811).** chunks are paired by **prefix**, because Vite renames a chunk whose content changed: **174 prefixes, 160 identical in size, 14 changed, 107 paths hash-renamed.**

| prefix | before | after | delta |
|---|---|---|---|
| `assets/mcp-dialogs.js` *(new)* | 0 | 20,670 | **+20,670** |
| `assets/connections.js` *(new)* | 0 | 19,113 | **+19,113** |
| `assets/Mcp.js` | 27,457 | 8,936 | **−18,521** |
| `assets/mcp.js` *(new)* | 0 | 9,168 | **+9,168** |
| `assets/acp.js` *(new)* | 0 | 6,859 | **+6,859** |
| `assets/combobox.js` *(new)* | 0 | 3,622 | **+3,622** |
| `assets/Connections.js` | 17,685 | 14,132 | **−3,553** |
| `assets/model-picker.js` | 5,443 | 2,068 | **−3,375** |
| `assets/ACPAgents.js` | 6,377 | 5,502 | **−875** |
| `assets/index.js` | 226,510 | 227,251 | **+741** |
| `assets/index.css` | 138,945 | 138,867 | **−78** |
| `assets/surface.js` | 29,701 | 29,737 | **+36** |
| `assets/chains.js` | 11,606 | 11,611 | **+5** |
| `assets/AgentDetail.js` | 141,090 | 141,089 | **−1** |

Two new lazy surfaces arrived beside the shared dialog: `assets/mcp-dialogs.js`
(new, 20,670 bytes) carries the shared register dialog and the moved `lib/mcp`
rules both shells import; `assets/mcp.js` (new, 9,168 bytes) is the V2 MCP
surface's own chunk; `assets/acp.js` (new prefix, two chunks, 6,859 bytes)
carries the V2 ACP surface (5,467) and the shared `lib/acp` rules chunk
(1,392); `assets/connections.js` (new prefix, two chunks, 19,113 bytes) carries
the V2 Connections surface (13,508) and the shared `lib/connections` rules
chunk (5,605); and `assets/combobox.js` (new, 3,622 bytes) is the V2 Combobox,
now a shared chunk because the Connections surface draws it. The legacy chunks
shrink: `Mcp.js` 27,457 → 8,936 (**−18,521**) because its hand-rolled modal,
inline form, catalogue and local rule copies left it for the shared dialog and
the shared lib, `Connections.js` 17,685 → 14,132 (**−3,553**), `ACPAgents.js`
6,377 → 5,502 (**−875**); `model-picker.js` 5,443 → 2,068 (**−3,375**),
`AgentDetail.js` 141,090 → 141,089 (−1), `chains.js` +5 and `surface.js` +36
are chunk-split moves. The shell's entry chunks barely move (`index.js` +741,
`index.css` −78); the remaining 160 prefixes are identical in size.

Seven prefixes carry more than one chunk before or after: the five unchanged
collisions — `assets/chains.js` (2 → 2) 11,606 → 11,611, `assets/models.js`
(2 → 2) 10,568, `assets/oversight.js` (2 → 2) 16,467, `assets/sandbox.js`
(2 → 2) 13,014 and `assets/skills.js` (2 → 2) 23,589 — and the two new pairs
`assets/acp.js` (0 → 2) 6,859 and `assets/connections.js` (0 → 2) 19,113, whose
surface chunk and shared rules chunk both carry the prefix.

The slice's own words resolve in one file each, which is the measurement that
says this bundle is this slice: `Lazy dispatcher` appears in **exactly one**
file under `dist/assets` — `mcp-dialogs-DrP1K9qc.js`, the shared dialog chunk;
`Host & usage` appears in **exactly one** — `acp-Dd07r3Ef.js`, the shared ACP
rules chunk; `Connections tabs` and `Set custom provider as default brain`
appear in **exactly one** each — `connections-D8bsTR7K.js`, the shared
Connections rules chunk.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **181 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`c749a59f4b85`) and never from a remembered number —
a file that does not exist there counts 0 (which is how the new production
files and the new test files report), and a file deleted here counts 0 after
(which is how `features/mcp/components/types.ts` reports). Two independent
implementations — PowerShell with .NET file IO, and Node with `git show` + `fs`
— agree on **every row, all three subtotals and the total** (29
lines each, normalized: 0 differing).

**Group 1, the 21 files this slice touched:
2,836 → 5,278 production (+2,442) and
1,626 → 3,798 tests (+2,172). Group 2, the
4 files it did not: 2,294 → 2,294 (0).**

| file | before | after | delta |
|---|---|---|---|
| `lib/mcp.ts` *(new)* | 0 | 468 | +468 |
| `lib/acp.ts` | 47 | 95 | +48 |
| `lib/connections.ts` *(new)* | 0 | 479 | +479 |
| `components/v2/connect/mcp.tsx` *(new)* | 0 | 519 | +519 |
| `components/v2/connect/mcp-dialogs.tsx` *(new)* | 0 | 352 | +352 |
| `components/v2/connect/acp.tsx` *(new)* | 0 | 257 | +257 |
| `components/v2/connect/connections.tsx` *(new)* | 0 | 745 | +745 |
| `features/mcp/…/page.tsx` | 767 | 395 | **−372** |
| `features/mcp/…/Mcp.tsx` | 24 | 39 | +15 |
| `features/mcp/…/types.ts` *(deleted)* | 47 | 0 | **−47** |
| `features/agents/…/ACPAgents.tsx` | 184 | 209 | +25 |
| `features/connections/…/page.tsx` | 691 | 623 | **−68** |
| `App.tsx` | 1,076 | 1,097 | +21 |
| **group 1, production (13 files)** | **2,836** | **5,278** | **+2,442** |
| `lib/mcp.test.ts` *(new)* | 0 | 464 | +464 |
| `lib/acp.test.ts` | 22 | 106 | +84 |
| `lib/connections.test.ts` *(new)* | 0 | 478 | +478 |
| `src/v2integrations.test.tsx` *(new)* | 0 | 1,284 | +1,284 |
| `features/mcp/…/Mcp.test.tsx` | 279 | 126 | **−153** |
| `features/agents/…/ACPAgents.test.tsx` | 99 | 109 | +10 |
| `ds.v2.test.ts` | 440 | 444 | +4 |
| `app/api/payloadtypes.ratchet.test.ts` | 786 | 787 | +1 |
| **group 1, tests (8 files)** | **1,626** | **3,798** | **+2,172** |
| `components/v2/connect/chains.tsx`, `components/v2/connect/channels.tsx`, `components/v2/connect/channels-dialogs.tsx`, `nav.tsx` (4 files) | 2,294 | 2,294 | **0** |
| **TOTAL over the 25 measured files** | **6,756** | **11,370** | **+4,614** |

**Split by what it is: production +2,442, tests +2,172.** Production is
the new lib modules (`lib/mcp.ts` + `lib/connections.ts`), the extended
`lib/acp.ts`, the four new V2 files (`mcp-dialogs.tsx`, `mcp.tsx`, `acp.tsx`,
`connections.tsx`), the legacy pages and barrels, the deleted types file and
`App.tsx`. Tests are the four new test files (`lib/mcp.test.ts`,
`lib/connections.test.ts`, `v2integrations.test.tsx`), the extended
`lib/acp.test.ts`, the two legacy tests' discovery assertions, the `ds.v2`
ledger removal and the `payloadtypes` pin move.

**The 25-file window is this slice's own, so its TOTAL is not a trend line
against 3g-3's 18-file window** — the two windows do not contain the
same files.

**The four untouched files are a measured zero**, which is what "the previous
slice's Connect surfaces, the shared Channels dialog and the legacy console's
lazy import did not move in this slice" means as a number rather than as a
promise.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium.

**Local run on the final tree: `133 passed`, `1 skipped` (1.9m), `WEBUI-E2E PASS`, exit 0.** The one skip is the spec's own conditional (`frontend/e2e/v2-policy.spec.ts:128`, message `the demo daemon governs no capability, so there is no level to change`), reported by Playwright as `-` (skipped) rather than as a failure; no policy or e2e file changed in this slice, and the same suite reported 134 passed in the previous slice. No custom e2e spec was added in this slice (the recent V2 slices added none); the existing Playwright suite runs green against the bundle built from this tree. CI, on Linux with its own retries (`retries: 2` in `playwright.config.ts`), remains the authority for this gate.

## 6. What did not change

- **The daemon.** No Go file, no route, no schema, no payload: this is a
  frontend move plus new V2 surfaces, one shared V2 dialog file, two new lib
  modules, one extended lib module and one deleted types file.
- **The legacy surfaces' behaviour.** The three legacy pages keep their chrome,
  their markup and their legacy primitives; the shared dialog replaces the
  hand-rolled `McpModal` and the inline `NewServerForm` with the same fields,
  transport toggle, advanced section and payload, and the shared rules are the
  same rules the pages always carried. The one deliberate difference is the
  Connections V2 Status tab: a failed one of the four reads is an `ErrorState`
  with a retry instead of four empty cards.
- **`nav.tsx`.** Untouched (measured zero, with the other neighbours): the
  legacy console keeps its lazy imports of the three features.
- **The R2 gates.** `boundaries.test.ts`'s `ALLOWED` is still empty;
  `ds.v2.test.ts` keeps `components/v2/connect/` in `MIGRATED` and the
  `features/mcp/components/page.tsx` ledger line is gone (paid); its
  legacy-primitive allowance is still the single `components/ui/feedback`
  entry, and the native `<select>` count is still five (the V2 Connections
  surface adds none: it uses `Combobox` and `Checkbox`).
- **`tokens.v2.test.ts`.** Untouched and green over the new surfaces.
- **The wire.** `/api/mcp`, `/api/mcp/{add,attach,detach,enable,remove}`,
  `/api/acp/agents`, `/api/catalog`, `/api/channels`, `/api/nodes`,
  `/api/provider/keys/add`, `/api/config/set`, `/api/provider/reload` and
  `/api/provider/connect` keep their parameters, bounds, sentences and toasts.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the Connect › Integrations rows (`mcp`, `acp`, `connections`) gain their V2 surfaces and what they are; the `mcp.ts` / `connections.ts` lib rows are added and the `acp.ts` row names the extended rules; the feature lines name the legacy views, the shared dialog, the V2 surfaces and the deleted types file |
| `architecture/NEXT.md` | the landed V2-3g-4 block (§5's numbers and no others), the shared dialog, and the next slice |
| `docs/CONSOLE-V2-PLAN.md` | the V2-3g row (V2-3g-4 SHIPPED) |
| `docs/CONSOLE-IA.md` | the Connect › Integrations row says what the V2 surfaces are and where the rules live |

## 7. What comes next

**Connect is done.** Every surface of the Connect section — Models & Keys,
Routing, Channels, Integrations — now has a V2 drawing behind the flag, and
the section's last ledger debt (the hand-rolled MCP modal) is paid.

**The next slice is V2-3h — Admin** (`setup` · `configcenter` · `backup`), the
last section before the cut; the IA question in `nav.tsx` is still open and is
not a panel's.

**V2-4 (the cut)** — removing the legacy console — still needs an explicit
decision before it happens.
