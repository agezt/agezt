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
> change this document's law; it *extends* it, and every one of the 39 view ids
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

1. **A section is a thing you can point at, an item is a noun, a tab is a facet.** If two views
   answer the same operator question with different framing, they are tabs of
   one destination — not two nav rows.
2. **Monitor lives with its manager.** Telemetry is a tab on the thing it
   measures, never a separate top-level peer with a colliding name.
3. **No id is ever lost.** Every view id stays a working deep link, a help
   topic and a ⌘K target. Consolidation changes *where a view renders*, never
   *how it is addressed* — and a view that is genuinely merged away keeps its
   hash through `VIEW_ALIASES`.

### 3.1 The nav as shipped (17 destinations, 39 views, 0 lost addresses)

Measured from `NAV_GROUPS` in `frontend/src/nav.tsx`. This table is the
canonical current-state map; `frontend/src/nav-docs.test.ts` fails the build
if it stops matching the code, so do not hand-edit the counts above.

| Section | Destination | Tabs (view ids) |
|---|---|---|
| **Home** | Home | `mission` (the day: a headline, the 24-hour strip, what waits, what happened, what comes next, and the box that asks for the next thing) |
| **Chat** | Chat | `chat` · `voice` (a mode of Chat: `#voice` opens Chat in voice mode, and there is no tab for it) · `jarvis` |
| | Research | `research` · `council` (one question worked on for longer: checked sources, or several models) |
| **Work** | Needs you | `approvals` · `alerts` |
| | Runs | `runs` (a run's own page: `#runs/<correlation_id>`) |
| | Automations | `workflows` (a workflow's own page: `#workflows/<name>`) · `schedules` · `standing` · `autonomy` |
| | History | `timeline` · `feed` · `analyst` · `reflect` (one journal: as a story, as it arrives, counted, and what was learned from it) |
| **Agents** | Agents | `agents` (an agent's own page: `#agent/<slug>`) · `roster` · `overseer` |
| | Skills | `skills` · `market` |
| **Knowledge** | Memory | `memory` · `world` |
| | Data & Files | `data` · `artifacts` · `sandbox` |
| **Connections** | Providers & Models | `models` · `chains` |
| | Channels | `channels` |
| | Integrations | `mcp` · `acp` · `browser-sessions` (where agents are signed in as you) · `connections` |
| **Settings** | Config Center | `configcenter` · `setup` |
| | Policy | `policy` · `execution-profiles` (what agents may do, and where their commands run) |
| | Health | `health` · `backup` (is it well, and the way back when it is not) |

In 2026-12 the owner asked for a smaller console, and a sidebar almost twice this long
became this one. Only the rows changed: every view kept its id and its name, so nothing a person had learned to
look for was renamed. Agents, Roster and Overseer had been rows of their own because an
earlier fold hid them behind a new name; now the row is Agents and the tabs carry the
three old words.

The seven sections replaced eight job names (Talk, Observe, Automate, Govern, Agents,
Knowledge, Connect, Admin) in 2026-12, with the redesign. Four of those named an
activity of an operator, and "is this Observe or Govern?" had no answer a newcomer
could find. Now a section is a thing you can point at, and what waits for a decision
is one row, whichever part of the daemon it comes from.

No section exceeds four rows — pinned by `nav.test.ts`. The sidebar is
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

Twenty-three destinations were folded away. Their ids stay in
`REMOVED_VIEW_IDS` so old bookmarks and the ⌘K palette still resolve to a
tombstone rather than a dead hash:

`board` · `messages` · `inbox` · `overview` ·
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
through `VIEW_ALIASES` to the closest live surface —
`#search → Memory`, `#inbox → Channels`, `#wizards → Setup`, `#dashboard →
Mission Control`, etc.); `alerts` and `health` came back in 2026-12 as pages of their own. The `Observe › Overview` row was renamed to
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
`render`, no lazy bindings) and measured the same surface as before.
The IA law is unchanged — a section is a job, a row is a noun, a tab is a facet —
and every address still resolves: the retired ids keep their `VIEW_ALIASES`, the
detail routes (`#agent/<slug>`, `#incident/<id>`, `#runs/<correlation_id>`,
`#workflows/<name>`) keep their hash prefixes, and `#voice` opens **Chat in voice
mode** (`v2TalkMode` reads the hash; `v2RowsFor` folds the Voice row out of the
sidebar, so the shell shows one row fewer over the same 39 view ids).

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
