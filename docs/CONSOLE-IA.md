# Console Information Architecture

> Status: **implemented** (Phases A, B and C, 2026-09-04). This document is
> both the record of what was wrong and the law the console is now held to by
> `frontend/src/nav.test.ts` and `frontend/src/consoledoc.test.ts`.
>
> Written 2026-09-04 after a sweep of
> `frontend/src` (the nav as it stood before the Day-23/28 cleanup) and the
> control-plane surface behind it (298 `/api/*` routes, ~53k LOC in
> `kernel/controlplane`). The pre-cleanup shape is preserved in §1 for
> comparison; **§3.1 is the authoritative current-state map.**
>
> **The next IA is [CONSOLE-V2-PLAN.md](CONSOLE-V2-PLAN.md)** — a measured
> blank-slate plan for the console redesign (token scale, Radix primitive
> inventory, the new section/row/view map, the slice order). It does not
> change this document's law; it *extends* it, and every one of the 38 view ids
> it plans around survives unchanged.
>
> It answers "what is where, and why couldn't I find it?" — sections 1 and 2
> describe the console as it was, section 3 the shape it now has.

## 1. What the console was

```
frontend/src
├── nav.tsx            8 sections → 67 nav items → 67 lazy views   ← the entire IA
├── App.tsx            shell: hash router, ⌘K palette, help drawer, inspector
├── views/             67 views + 2 non-nav (Login, VoiceSetup) + Chat/ roster/ schedules/
├── components/        82 shared components (+ ui/ design system, agentdetail/)
└── lib/               140 modules: one per domain (api, events, chatStore, fleet, …)
```

Routing was — and still is — hash-based and flat: `#<viewId>`, plus two
full-page detail routes (`#agent/<slug>` → `AgentPage`, `#incident/<id>` →
`IncidentPage`).

Every view was reachable; there were **no orphans**. The problem was not
missing structure, it was *too many equally-weighted destinations*.

### Section sizes before

| Section | Items |
|---|---|
| Talk | 5 |
| Observe | 10 |
| Automate | 8 |
| Govern | 6 |
| Knowledge | 9 |
| Connect | 9 |
| Build | 10 |
| Admin | 10 |

Eight sections, none of which fit in one glance, several of which mixed
"watch this" with "change this".

## 2. Root causes of "I can't find anything"

### 2.1 The nav mirrors the backend op namespace, not operator jobs

`kernel/controlplane` exposes ~298 flat protocol ops through a single dispatch
registry. Historically every new kernel package earned a nav item of the same
name, so the console reads as a *package index* rather than a set of jobs.
`kernel/modules/extensions/toolbox`, `kernel/modules/extensions/toolforge`, `kernel/contract/toolregapi`, `kernel/market` and
`kernel/skill` are five packages — and five nav items — for what the operator
experiences as one question: "what can my agents do?"

### 2.2 Twelve views answer "how is it going?"

`Overview`, `Mission Control`, `Health`, `System`, `Activity`, `Insights`,
`Analyst`, `Runs`, `Budget`, `Cache`, `Tools`, `Providers` are all read-only
telemetry, split across three different sections. The overlap is measurable —
these views hit the same endpoints:

| Endpoint | Views hitting it |
|---|---|
| `/api/runs` | AgentPage, Agents, Analyst, Dashboard, Insights, Mission, Overseer, Replay, Runs |
| `/api/agents` | AgentPage, Board, Dashboard, IncidentPage, Overseer, Roster, Schedules, Standing, Voice |
| `/api/journal` | Alerts, Council, Dashboard, IncidentPage, Jarvis, Replay |
| `/api/catalog` | Chains, Connections, Models, Routing, Setup |
| `/api/config/set` | ConfigCenter, ExecutionProfiles, Setup, VoiceSetup |
| `/api/artifacts` | Artifacts, ChannelSessions, Files, Inbox |

### 2.3 Monitor and manager shared a label — under the wrong one

The single biggest findability trap in the console:

| Nav label | What it actually is | Where the *management* lives |
|---|---|---|
| **Providers** | a routing/fallback **telemetry log** | Models (keys), Connections (Provider Keys tab), Setup |
| **Tools** | a tool-call **usage monitor** | Catalog, Toolbox, Tool Forge, Marketplace |
| **Catalog** | the tool **registry + trust levels** | — (but named like a model catalog) |
| **Models** | model catalog **and** provider API keys | — (keys are not discoverable from the label) |

"Where do I add an API key?" had no obviously right answer: it was in Models,
Quick Connect and Setup — and *not* in Providers. (Quick Connect was
subsequently removed: the curated preset list drifted from models.dev env
names and the catalog-aware `/api/provider/connect` orphan bug surfaced.
Add-key is now the **Connections → Provider Keys** tab.)

### 2.4 Near-duplicate view pairs

| Pair | Overlap |
|---|---|
| `Files` (M823 file manager) vs `Artifacts` (M931 gallery) | same `/api/artifacts` data, two presentations |
| `Config` vs `Config Center` | Config is a raw `/api/config` dump; Config Center is the schema-driven editor |
| `Health` vs `System` (Status) | two vitals dashboards, in two different sections |
| `Agents` vs `Roster` vs `Overseer` | census vs identity CRUD vs live supervision, all agent-shaped |
| `Setup` vs `Models` (and the Connections → Provider Keys tab) | guided first-run vs catalog-driven add-key — different jobs, no longer overlapping with the removed Quick Connect gallery |
| `Inbox` vs `Agent Board` | human threads vs agent threads, presented identically |
| `Workflows` vs `Flow Studio` | saved-workflow CRUD vs the generate/refine canvas |
| `Tool registry` vs `Tool usage` | both drew the whole tool catalogue — name, capability, description — one under call-volume charts |

### 2.5 ⌘K could not find anything by its real-world name

`App.tsx` built view commands with **no `keywords`**:

```ts
const views: CommandItem[] = NAV.map((n) => ({
  id: `view:${n.id}`, label: n.label, group: sectionForView[n.id] || "Go to", run: …
}));
```

`filterCommands` searches `label + group + keywords`. With keywords empty the
palette only matches the label. So "api key", "token", "cron", "webhook",
"deny", "quota", "guardian", "tts" — the words an operator actually types —
return **no matches**, even though every one of them has a home.

Actions and agents carried keywords. Views, the largest group, did not.

### 2.6 The written map was stale

`docs/CONSOLE.md` still documented the pre-M974 six sections
(*Converse / Monitor / Agents / Automation / Knowledge / System*) long after the
code had eight. The only prose map of the console was wrong, and nothing in the
build noticed.

## 3. The architecture

Three principles:

1. **A section is a job, an item is a noun, a tab is a facet.** If two views
   answer the same operator question with different framing, they are tabs of
   one destination — not two nav rows.
2. **Monitor lives with its manager.** Telemetry is a tab on the thing it
   measures, never a separate top-level peer with a colliding name.
3. **No id is ever lost.** Every view id stays a working deep link, a help
   topic and a ⌘K target. Consolidation changes *where a view renders*, never
   *how it is addressed* — and a view that is genuinely merged away keeps its
   hash through `VIEW_ALIASES`.

### 3.1 The nav as shipped (28 destinations, 38 views, 0 lost addresses)

Measured from `NAV_GROUPS` in `frontend/src/nav.tsx`. This table is the
canonical current-state map; `frontend/src/nav-docs.test.ts` fails the build
if it stops matching the code, so do not hand-edit the counts above.

| Section | Destination | Tabs (existing view ids) |
|---|---|---|
| **Talk** | Jarvis | `jarvis` |
| | Chat | `chat` |
| | Voice | `voice` (a **mode** of Chat in the V2 console: `#voice` opens Chat in voice mode and the shell folds the Voice row out of the sidebar) |
| **Observe** | Monitor | `mission` · `alerts` · `feed` |
| | Timeline | `timeline` |
| | Runs | `runs` (the run's own page: `#runs/<correlation_id>`) |
| **Automate** | Workflows | `workflows` (V2: the list is a table — status, workflow, trigger, size, last run — with the counts on the filter chips; a workflow has an **address** of its own, `#workflows/<name>`, which opens its canvas, and the table reads that address itself: `#workflows` is the table, `#workflows/<name>` is the canvas, `#workflows/_new` is the create flow. The panels **around** the canvas — the node form, the copilot, the run history, the create flow — are written once and rendered by both consoles: a listbox for a choice, a switch for a boolean, a real dialog for the copilot and the create flow, and the name rule's refusal **beside** the name field. The **graph** is written once too: the React Flow host, the node card (its type, its name and its one-line gist, wearing a tone rather than a hue), the palette and the editor around them) |
| | Triggers | `schedules` (V2: a table, with the counts on the filter chips, and one shared create/edit form) · `standing` (V2: a table too — status, order, wake rule, autonomy, runs as, attention — with the life story and the stored fields under one row expansion, and one shared create/edit form that the legacy console page opens too) |
| | Autonomy | `autonomy` (V2: the feed is a table — category, event, detail, when, lineage — with the counts on the filter chips and the bursts folded; the heartbeat console above it is written once and rendered by both consoles) |
| **Govern** | Approvals | `approvals` (V2: two tables — what is waiting, with the whole decision context under one row expansion, and what was already decided, paged, with a timed-out verdict of its own; the header bell is written once on a Radix Popover and rendered by both consoles) |
| | Policy | `policy` (V2: a posture sentence plus the capabilities that break it, a hard-deny table that says why a rule it may not remove has no button, and a paged decision log whose rows open the run they came from; the five forms — ask mode, trust level, a new deny rule, a dry-run decision and the redaction probe — are written once on Radix dialogs and opened by both consoles) |
| | Oversight | `overseer` (V2: four tables — the calls for help nobody has answered, the runs in flight, the roster with the quick actions this console offers, and the recent activity — with the counts on the filter chips, the graveyard counted beside the live roster, a retired agent's own reason, the reason a control is not offered, and each read reporting its own failure) · `council` (V2: one question and its round count, the seats at the table with the shared seat editor, the live deliberation — each seat's state, the research brief the panel was grounded in, the verdict and the dissent — and the past convenings replayed on click; the legacy page draws the SAME editor and the SAME deliberation) |
| **Agents** | Agents | `agents` |
| | Roster | `roster` |
| | Skills | `skills` (V2: the census in six tiles — skills, active, shadow, draft, quarantined, idle — above a table of the skills (skill · status · owner · triggers · usage · risk) whose row opens its own details, the scanner's findings, the diff against the parent, the procedure body and the six actions; the Forge Workshop queue and the idle list are sections of their own above the table, every window that truncates says what it hid, a status this console does not know is named rather than dropped, and the author/revise form is ONE Radix dialog the legacy page opens too) |
| | Capabilities | `market` · `execution-profiles` | (V2: `market` is the census in four tiles — packs, installed, signed, updates waiting — above a table of the packs (pack · category · contents · installs · actions), with one filter row (search, an order picker that says what it orders by, category chips, an installed-only switch) and streamed install/uninstall progress under the row it belongs to; the pack's page and the sources panel are ONE pair of Radix dialogs that the legacy page renders too. V2: `execution-profiles` is the census in six tiles — profiles, routed, selectable, supported, warnings, failures — above a table of the profiles (profile · status · isolation · routing · checks) whose row opens its own details and its own checks, with the health checks in a section of their own that leads with the problems and folds everything that passed behind one line; the run policy and the 37-field backend configuration are ONE pair of Radix dialogs that the legacy page opens too) |
| | Sandbox | `sandbox` (V2: the census in four tiles — projects, authored files, generated files, on disk — above a table of the projects (project · authored · generated · size · modified · actions), with one project's files in their own browser section (a filter, a switch that says how many generated files it reveals, a row that opens the file's content and downloads it), and both journals — sandbox executions and blocked egress — each reporting its own failed read; the delete asks ONE shared confirmation that names the project and the files that die with it, and the legacy page asks the same question) |
| **Knowledge** | Memory | `memory` (V2: the records as a cursor-paged list with a search and scope FilterChips over what is loaded, a type breakdown, select-all + bulk forget, the per-record promote/revise/forget actions, the Operator Profile card with Rebuild, the Hygiene StatTiles, the write history on V2 primitives, and the teach/revise dialogs written once as Radix dialogs and shared with the legacy page; the rules live in `lib/memory.ts`) |
| | World | `world` (V2: the world model as entity and relation Tables with kind FilterChips, a search box, a 60-row window and the operations log on the real daemon fields over the cursor pager; Import/Export, and the three write dialogs — add entity, relate entities, edit entity — written once as Radix dialogs and shared with the legacy page; the rules live in `lib/world.ts`) |
| | Data & Files | `data` (V2: the Data Lake as a collection rail beside a records Table (caption and real headers) or one of the seven bespoke views — expense, tasks, calendar, habits, notes, bookmarks, contacts — with a debounced search, the writer FilterChips over per-agent attribution, a 60-row window with Load-more, and the record editor written once as a Radix dialog the legacy page opens too; the rules live in `lib/data.ts` and the date keys in `lib/datalakedate.ts`) · `artifacts` (V2: the gallery by category with live-count FilterChips, a search over name/caption/source/sender, the run-outputs toggle, a 60-card window with Load-more, and the Collect flow; the preview dialog (metadata, fullscreen, sandboxed HTML, pretty JSON, Markdown, Monaco, image/svg/pdf, the 2 MiB cap, the file-manager jump) and the 3-pane file manager (WAI-ARIA tree, breadcrumb, scoped filter, pre/post cap) are written once in the V2 layer and opened by the legacy page too; the rules live in `lib/artifacts.ts`) |
| | Thinking Partners | `research` · `analyst` · `reflect` (V2: Research asks `/api/research/ask` — the question, three counts bounded by the shared rules, a Verify claims Checkbox and a sectioned answer with supported/unsupported claims and a transcript disclosure; Analyst is the journal as a V2 Table with kind and actor distributions, a Radix Select for the kind, a pattern filter and a clamped limit, and a failed read is an ErrorState with a retry; Reflect turns the memory audit and the journal into lessons, corrections, superseded memories, top subjects and reflective entries, with each failed read reported on its own ErrorState; the rules they share live in `lib/knowledge.ts`) |
| **Connect** | Providers & Models | `models` (V2: the catalog as a provider Table (keyed first, key badge, model count) whose row expands into the keyring and a nested model Table (context, price per Mtok, tools / reasoning badges), a search over model names that forces matching providers open, the shared ChatGPT sign-in card, and the Add-key form written once as a Radix dialog and shared with the legacy page; the rules live in `lib/models.ts`) |
| | Routing | `chains` (V2: the chains as sections with default badge, usage badges and a ladder Table (primary first, health badges, move/remove), empty-chain and health warnings, a dangling-reference notice, the shared runnable-only ModelPicker, the shared rename/delete Radix dialogs opened by the legacy page too; the rules live in `lib/chains.ts`) |
| | Channels | `channels` (V2: the channels as a grid of sections ordered live → configured → popular → alphabetical with status and roundtrip badges, transport, direction and media chips, an inline account manager (edit, remove with confirm, test send, Add) and the connect dialog — fields, slug validation, setup steps, OAuth panel, gateway QR/probe — written once as a Radix dialog and opened by the legacy page too, plus the cursor-paged delivery log; the rules live in `lib/channels.ts`) |
| | Integrations | `mcp` · `acp` · `connections` (V2: MCP as a server table with state and transport badges, the launch line, an expanding details row and a preset catalogue with category chips, search and `Use` prefill, with the register form written once as a Radix dialog shared with the legacy page; ACP as the read-only inventory with three stat tiles, agent cards and the host disclosure; Connections as two tabs — Status over the four reads with an ErrorState and a retry, and Provider Keys with the keyless connect, the keyed rows on the V2 Combobox and Checkbox and the custom-provider card; the rules live in `lib/mcp.ts`, `lib/connections.ts` and `lib/acp.ts`) |
| **Admin** | Setup | `setup` (V2: the six-step wizard — Catalog, Access, Provider, Model, Routing, Telegram — with step number, title, detail and progress bar from `lib/setup.ts`, Back and the overlay Skip, the ranked provider list with keyed/local badges and search, Sync when the catalog is empty, the optional console password with its pair check, the key screen (Use blocked by the blank-key check, a stored credential reused without asking again, a keyless/local provider finished without claiming a key was saved), the primary model, the default / tasks routing modes with task chips and the fallback ladder, the optional Telegram bot token and chat id and the closing card; LoadingState / ErrorState with a retry) |
| | Config Center | `configcenter` (V2: the grouped, searchable schema sections with the reload-boundaries summary and the provenance badge, the quick-config deck opening QuickConfigDialog, the field row and edit dialog written once as shared Radix dialogs and opened by the legacy page too, the Agent Runtime Config panel on the V2 Accordion with its table, masked secrets, access lines, delete confirm and the shared AgentRuntimeKeyDialog, and the effective-configuration accordion that mounts ConfigInventory when opened; the rules live in `lib/configcenter.ts`) |
| | Backups | `backup` (V2: the Run ID filter, the Kind Select from the kind counts, Refresh, the checkpoint table with the restored badge and the already-restored guard, the restore confirmation written once as the shared Radix dialog `backup-dialogs.tsx` and opened by the legacy page too, LoadingState / EmptyState / ErrorState with a retry; the rules live in `lib/backup.ts`) |

No section exceeds six rows — pinned by `nav.test.ts`. The sidebar is
glanceable.

#### Retired 2026-10-01: three entries that opened a page already one click away

A second pass over the nav — this one looking at behaviour rather than at labels —
found three entries whose `render` resolved to a component another entry already
rendered. Nothing was deleted and no kernel surface moved; the operator simply
had one more thing to click that changed nothing.

| Retired id | Was | Now resolves to | Why |
|---|---|---|---|
| `activity` | Observe › Runs › Activity tab | `runs` | Rendered the `Runs` component — as did the Runs tab beside it |
| `replay` | Observe › Runs › Replay tab | `runs` | Same component, same screen |
| `prompts` | Admin › Identity (whole row) | `skills` | Rendered the `Skills` component — as did the Skills row beside it |

The Runs row's three tabs were the sharper case, because a tab strip *promises*
facets. `App` renders the active view as `const View = current.render` with no
props, so a component cannot tell which tab it is being shown as; Activity and
Replay were byte-identical to Runs. A row of one is not a lesser feature than a
row of three — it is a row that tells the truth about where it goes.

This is the same rule Day 28 applied to Health, Alerts, Wizards and Storage: an
entry whose label and whose render resolve to a surface already one click away is
retired, and its id stays addressable through `VIEW_ALIASES` so bookmarks, help
chips and ⌘K history still land somewhere real.

One related defect surfaced while doing it. `viewFromHash` resolved
`VIEW_ALIASES`, but `App`'s `setActive` did not, so an in-app navigation into any
retired id stored an id the nav could not resolve and rendered the first entry —
Chat — until the hash round-trip corrected it a tick later. That is precisely the
"looks exactly like the app losing the page" failure the `VIEW_ALIASES` comment
warns about, and it was already live: the Vitals bar's spend tile linked to
`budget`, retired with no live equivalent. `setActive` now resolves aliases, and
that tile — which had nothing honest to link to — is a readout rather than a
button that promises "Go to today" and delivers Mission Control.

#### Retired during the Day-23/28 IA cleanup

**Decision: the retirement stands (recorded 2026-09-30).** The cleanup removed
twenty-five destinations, their `kernel/webui` route registrations, and their
frontend implementations. The audit that followed found the removal itself
sound — the frontend E2E suite mounts all 39 surviving views against a real
daemon with no console errors — but found the *documentation* still describing
the pre-cleanup console, and a dead-code surface left behind. Both were
settled: the counts in §3.1 and in `README.md` now match `nav.tsx`, and the
orphaned barrels, re-export chains and superseded modules were removed.

The alternative was rejected on evidence, not taste. Restoring would have meant
authoring ~12 UI surfaces whose implementations had been deleted — inventing
product, not recovering it. The capabilities never went away: the kernel
handlers are untouched and the CLI still drives all of them
(`agt workboard`, `agt okr`, `agt taste`, `agt seats`, `agt toolforge`).

**This is reversible.** Nothing was removed from the kernel. Reinstating a
surface is a matter of adding the nav row and its route registrations back;
`git log` carries the original implementations.

Twenty-four destinations were folded away. Their ids stay in
`REMOVED_VIEW_IDS` so old bookmarks and the ⌘K palette still resolve to a
tombstone rather than a dead hash:

`board` · `messages` · `inbox` · `health` · `overview` ·
`insights` · `cache` · `tools` · `providers` · `budget` · `flow` ·
`workboard` · `okr` · `wizards` · `seats` · `conductor` · `search` ·
`taste` · `storage` · `persona` · `routing` · `catalog` · `toolbox` ·
`toolforge`

**This is a console-surface retirement, not a capability removal.** The
kernel handlers are untouched and the features remain reachable from the CLI
(`agt workboard`, `agt okr`, `agt taste`, `agt seats`, `agt toolforge`) and
from the SDK. What was removed is the console route registration in
`kernel/webui/webui_{read,write}_routes.go` alongside the nav row.

### 3.2 Renames that removed collisions

| Was | Is | Why |
|---|---|---|
| Providers | **Routing log** (a Health tab) | it is telemetry, not a manager |
| Tools | **Tool usage** (a Health tab) | same |
| Catalog | **Tool registry** | it registers tools + trust levels, not models |
| Models | **Models & Keys**, under *Providers & Models* | it is where API keys live; say so |
| System | deleted, merged into **Health** | one vitals surface |
| Config | deleted, a fold inside **Config Center** | it is a debug dump, not a destination |
| Files | deleted, a mode of **Artifacts & Files** | one artifact surface, two ways to look at it |

### 3.2b The tool split

`Tool registry` and `Tool usage` both rendered the full catalogue. They are not
the same question, so neither was deleted — the content moved to the page that
owns the question:

| Question | Page | What it holds |
|---|---|---|
| What can this agent do, and under what policy? | **Tool registry** (Agents › Capabilities) | every tool, its description, its Edict capability, its editable trust level — plus the search and capability filter, which used to live on the monitor |
| What is actually being called, how often, how badly? | **Tool usage** (Observe › Health) | error rate, call volume, per-tool bars, the live invocation log — and nothing that has never been called |

`Tool usage` links to the registry when there is nothing to chart.

### 3.3 Mechanics (no router rewrite)

- `ViewTabs` (`components/AppNav.tsx`) renders a row's facets; each tab simply
  navigates to that view's own `#hash`. No `?tab=` parameter, no second source
  of truth — the hash router stays the only one.
- The sidebar highlights a row when `rowForView[active]` matches it, so a deep
  link into any facet (`#models`) lights up its destination.
- Every bookmark, ⌘K entry, help `related` chip and `location.hash = "…"` call
  site keeps working untouched.
- `help.ts` keys stay per-view and the drawer follows the active *tab*, so
  page-aware help got sharper rather than blunter. The drawer titles itself
  from the NAV label, so a renamed view cannot show a stale header.

## 4. What shipped

**Phase A — findability.** Every view carries `keywords` (§2.5), the colliding
names are fixed (§3.2), and `docs/CONSOLE.md`'s map is rewritten and pinned to
`nav.tsx` by `consoledoc.test.ts` (§2.6).

**Phase B — the row/tab IA (§3.1).** `NAV_GROUPS` → `NavRow` → `NavItem`. Rows
are the sidebar; a row with more than one view renders `ViewTabs`, whose tabs
navigate to each view's own `#hash`. The pre-cleanup sidebar collapsed into
folded destinations without changing a single address.

**Phase C — retire the duplicates.** Three merges, each deleting a page rather
than re-parenting it:

| Merged | Into | Mechanism |
|---|---|---|
| `views/Files.tsx` | `views/Artifacts.tsx` | a "file manager" mode beside the gallery |
| `views/Config.tsx` | `views/ConfigCenter.tsx` | `ConfigInventory` folded under a Disclosure |
| `views/Status.tsx` | `views/Health.tsx` | its unique tiles + an Advanced block |

Three things fell out of Phase C that were not on the plan:

- **The artifact domain lived inside a view.** `views/Files.tsx` exported the
  types, classifiers, raw-URL builder and `BlobArtifact` that the Artifacts
  gallery, Inbox, ChannelSessions and the file-manager workspace all imported —
  four modules depending on a *screen*. It is now `lib/artifacts.tsx`, which is
  what made the merge possible at all.
- **A deep link that never worked.** The Artifacts viewer's "file manager"
  button navigated to `#files?path=…`, and `FileManagerWorkspace` read no query
  at all — it always landed on the root. It now takes `initialPath` and opens on
  the file.
- **Two views had no help topic and nothing noticed.** `help.test.ts` checked
  coverage against a hand-kept id list that had drifted, hiding that `workboard`
  and `execution-profiles` (and the `incident` route) were undocumented. The
  guard now derives from `NAV`; the three topics are written.

Retired ids stay addressable through `VIEW_ALIASES` in `nav.tsx` — `#files`
opens the file-manager mode, `#config` the Config Center, `#system` Health.

## Day 28 — IA cleanup pass

The Day-23 cleanup had bolted row labels onto components that happened to be
nearest at hand, so several nav rows promised a surface their render didn't
deliver. Nine aliases were silently lying:

| Row label | Was aliased to | What the operator saw |
|---|---|---|
| **Observe › Health** | `Standing` | Standing orders |
| **Observe › Alerts** | `Standing` | Standing orders |
| **Observe › Overview** (1st tab) | `Standing` (via `Dashboard`) | Standing orders |
| **Knowledge › Search** | `Data` | Data Lake |
| **Knowledge › Storage** (Data & Files tab) | `Data` | Data Lake |
| **Knowledge › Memory › Taste** | `Memory` (verbatim dup) | the same Memory panel |
| **Talk › Messages** (Inbox view) | `World` | the World knowledge-graph |
| **Automate › Wizards** | `Schedules` | the Schedules surface |
| **Talk › Messages → Inbox → Board** | `REMOVED_VIEW` | a placeholder |

Day 28 retired every one of those rows (Aliases collapsed, rows removed from
`NAV_GROUPS`, ids stay in `REMOVED_VIEW_IDS` so legacy bookmarks still resolve
through `VIEW_ALIASES` to the closest live surface — `#health → Runs`,
`#search → Memory`, `#inbox → Channels`, `#wizards → Setup`, `#dashboard →
Mission Control`, etc.); `alerts` came back in 2026-12 as a page of its own. The `Observe › Overview` row was renamed to
**Monitor** to match what its real tabs (Mission Control + Live Stream) have
always been about; the `Taste` tab collapsed into Memory because the alias
was a verbatim duplicate with no distinct surface, and reproducing that alias
would lock in the same misleading-by-design bug.

Two survivor aliases are kept on purpose because the row label and the render
read as the same thing: **Activity / Replay** both alias the same Runs
component (different filters, same shape), and **Prompts** aliases Skills
(both are template libraries). The new test
`drops nav rows whose label doesn't match what their render would title` in
`src/nav.test.ts` snapshots the surviving truth: every multi-tab row must
declare its first facet's title as one of the row label's root words, OR
match the render exactly. Adding back any of the Day-28 retired rows by
accident will fail that guard loudly.

## V2-4 — the cut

The V2 console is **the** console. `?v2=1`, the legacy App path and the legacy
`components/ui/` primitives are deleted (158 files: 99 production, 59 tests), and
the V2 surfaces drawn by V2-3a..h are the only rendering. `src/App.tsx` dispatches
every view straight to its V2 surface; `src/nav.tsx` is **data only** (no
`render`, no lazy bindings) and still measures 8 sections, 28 rows and 38 views.
The IA law is unchanged — a section is a job, a row is a noun, a tab is a facet —
and every address still resolves: the retired ids keep their `VIEW_ALIASES`, the
detail routes (`#agent/<slug>`, `#incident/<id>`, `#runs/<correlation_id>`,
`#workflows/<name>`) keep their hash prefixes, and `#voice` opens **Chat in voice
mode** (`v2TalkMode` reads the hash; `v2RowsFor` folds the Voice row out of the
sidebar, so the shell shows one row fewer over the same 38 view ids).

Two primitives joined the V2 layer in this slice (`components/ui/v2/disclosure.tsx`
and `components/ui/v2/input.tsx`), the feedback provider moved to
`components/feedback.tsx`, and the V2 `Table` wraps itself in a positioned
horizontal scroll frame so a wide table scrolls inside its card instead of
widening the document on a phone. The evidence is
[../architecture/412-v2-4-the-cut-evidence.md](../architecture/412-v2-4-the-cut-evidence.md).

## 5. Invariants to hold

- Every view id in `nav.tsx` keeps a `HELP` topic (`help.test.ts` guards this).
- Every view id remains resolvable from a bare `#id` hash.
- The command palette must find every destination by at least one word that is
  **not** in its label.
- `docs/CONSOLE.md` is guarded against `nav.tsx` so the prose map cannot drift.
- A retired view id gets a `VIEW_ALIASES` entry; it is never simply deleted.
- Domain logic lives in `lib/`. A view is a screen, not a module other screens
  import from.
