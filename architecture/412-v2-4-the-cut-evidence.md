# V2-4 — the cut: one shell, the V2 console

V2-4 is **the cut**: the one irreversible slice of the console redesign. It
deletes the legacy console — the `?v2=1` flag, the legacy App path, the old
`components/ui/` primitives, the old shell (`AppNav`, `CommandPalette`,
`MiniChat`, `Vitals`, `FleetNowBar`), the dead legacy views and their tests —
and leaves the V2 surfaces drawn by V2-3a..h as the only rendering.

It is **158 files**: 99 production and 59 tests. The tree after the cut is
278 production files / 82,518 nonblank lines and
185 test files / 52,147 nonblank lines — production
changed by **−22,103** and tests by **−10,794** (measured against the
merge commit `b24e5a9d3adffa47e21a90d65b6347be76538de3`; §5.5).

Three production files are new under `components/` and `components/ui/v2/`
(`feedback.tsx` moved out of `ui/`, `disclosure.tsx` and `input.tsx` added:
421 nonblank lines of new production code); the rest of the cut is
rewiring and deletion. The files that carry the shape of the cut:

| path | nonblank | what it is |
|---|---|---|
| `frontend/src/components/feedback.tsx` | 280 | the feedback provider (`UIProvider`, `useUI`) **moved** from `components/ui/feedback.tsx` and rewritten on the Radix `Dialog`; `toast`, `confirm`, `prompt` keep their signatures |
| `frontend/src/components/ui/v2/disclosure.tsx` | 111 | **new** V2 primitive: `Disclosure` + `Advanced` (grid-rows animation, `aria-expanded`/`aria-controls`, children stay mounted while collapsed) |
| `frontend/src/components/ui/v2/input.tsx` | 30 | **new** V2 primitive: `Input` (`forwardRef`, props forwarded, caller `className` extends its own) |
| `frontend/src/components/ui/v2/table.tsx` | 156 | `Table` now wraps its `<table>` in a positioned `overflow-x-auto` frame and takes `caption`/`scope="col"` (§2 D4) |
| `frontend/src/components/ui/v2/button.tsx` | 145 | `size="icon"` added for the icon-only controls that moved to `Button` |
| `frontend/src/App.tsx` | 845 | the **single** shell: every view dispatches to its V2 surface, lazily; the flag and the legacy path are gone |
| `frontend/src/nav.tsx` | 627 | **data only**: no `render`, no lazy view bindings; `v2RowsFor` folds Voice out of the rail, `v2ViewFor` folds `#voice` into Chat |
| `frontend/src/components/v2/talk/routing.ts` | 45 | `V2_FOLDED_ROWS`, `v2ViewFor`, `v2TalkMode`, `v2RowsFor` — the Talk fold the single shell reads |

The new and hand-edited test files are `components/feedback.test.tsx`
(new home, 7 tests), `components/ui/v2/disclosure.test.tsx` (5), `input.test.tsx` (3),
`table.test.tsx` (2, new), `components/HelpDrawer.test.tsx` (the closed-state
assertion strengthened in §2 D4), and the gate files the cut rewrote
(`ds.v2.test.ts`, `tokens.v2.test.ts`, `nav.test.ts`, `v2shell.test.tsx`,
`v2observe.test.tsx`, `app/api/{payloadtypes,viewtypes}.ratchet.test.ts`);
the 59 deleted test files tested the deleted views and the legacy shell; the 54
modified tests are the mixed tests whose legacy halves were cut away.

## 1. What was there

Four facts decided the shape of the cut:

1. **Two consoles shared one bundle.** `src/App.tsx` chose between the legacy
   shell and the V2 shell on `?v2=1` (`lib/v2flag.ts`), and `src/nav.tsx`
   carried a `render` for every view plus `lazyNamed` bindings to the legacy
   feature pages. Every V2 slice since V2-3a added a V2 surface beside a
   legacy one; by V2-3h every one of the 37 views had a V2 drawing, so the
   legacy path was reachable only by omitting the flag — and still shipped in
   the bundle.
2. **The old primitives still answered.** `components/ui/` held 17 legacy
   primitives (`Modal`, `badge`, `button`, `card`, `disclosure`, `empty`,
   `input`, `load-more-footer`, `metric-widget`, `page`, `page-header`,
   `section-panel`, `segmented`, `skeleton`, `tab-nav`, `tooltip`, `workspace`)
   plus the `feedback.tsx` provider. Keeping them kept the old look alive for
   any component that had not moved, and `ds.v2.test.ts`'s
   `LEGACY_PRIMITIVE_ALLOWANCE` still had to list `components/ui/feedback`.
3. **The rules had already moved up.** V2-3a..h moved the derivations into
   `src/lib/**` (R2: the shared layer may not import a feature). The legacy
   pages were by then thin wrappers that imported the same rules and drew them
   with the legacy primitives — deleting them deleted no rule.
4. **A single shell must keep every address.** The nav is the address space:
   `nav.test.ts` pins 8 sections, 28 rows and 37 views, `VIEW_ALIASES` keeps
   every retired id resolving, and the detail routes (`#agent/<slug>`,
   `#incident/<id>`, `#runs/<correlation_id>`, `#workflows/<name>`) are hash
   prefixes. The cut had to leave the data and the routing intact and move the
   dispatch — not the map — into `App.tsx`.

## 2. The decisions this slice carried

### D1 — one shell: delete the flag and the legacy path, keep the dispatch explicit

`src/App.tsx` is now the application layer and the single shell's owner:
router state (`active` resolved through `v2ViewFor`, `agentSlug`, `incidentId`,
`runId`, `hashKey`), alias-resolving `setActive`, the ⌘K command list, the
first-run Setup overlay (`SetupV2`), the docked `ChatPeek`, `HelpDrawer`, the
live counters, the appearance/config import inputs — and the dispatch. The
dispatch is a tree of `active === "…" ? <Surface /> : …` arms grouped by
section (`talkView`, `observeView`, `runView`, `automateView`, `governView`,
`fleetView`, `connectView`, `adminView`, `knowledgeView`), every surface a
`React.lazy` chunk, ending in a visible fallback (`No surface is wired for
“{active}”.`) instead of `null`. `data-view` is `incident`, `agent`, `run` (when
`#runs/<id>` addresses a run) or the active view id. `lib/v2flag.ts` is deleted.

The contract of this dispatch is pinned by tests rather than by inspection:
`nav.test.ts` carries **“dispatches every nav view to a surface in the App”**,
which scans `src/App.tsx` and requires an arm for every id in `NAV`, and
**“folds voice into chat, the one id with no arm of its own”** — `voice` is
resolved through `v2ViewFor` before dispatch because it is a MODE of Chat
(`#voice` opens Chat in voice mode, `v2TalkMode` reads the hash).

### D2 — the nav is data only; the fold stays in the Talk routing

`src/nav.tsx` lost `render`, `lazyNamed` and the `REMOVED_VIEW` placeholder; it
now exports `NAV_GROUPS`, `ROWS`, `NAV`, `rowForView`, `groupForView`,
`sectionForView`, `VIEW_ALIASES`, `REMOVED_VIEW_IDS`, `viewFromHash` and the
types. `NavItem` is `{id, label, icon, keywords}`.

The Voice row stays in the data (the table measures 8 sections / 28 rows / 37
views, and `nav-docs.test.ts` holds README, CONSOLE-IA and CONSOLE to those
numbers) but the shell folds it out: `v2RowsFor(group)` (in
`components/v2/talk/routing.ts`) drops the row whose id is in
`V2_FOLDED_ROWS`, so the sidebar shows one row fewer over the same 37 view ids.
`#voice` is a real address: `viewFromHash` returns `voice`, `setActive` keeps
the hash as asked, `v2ViewFor("voice")` returns `"chat"` for dispatch, and
`v2TalkMode` returns `"voice"`. The legacy-only `isV2OnlyView` row is gone
from §3.2 of `architecture/11-frontend-console.md` because there is no second
console to fall back to.

### D3 — the feedback provider and the two new primitives

`components/feedback.tsx` is the moved provider. Its API is unchanged
(`UIProvider`, `useUI` → `toast(text, kind)`, `confirm(opts) → Promise<boolean>`,
`prompt(opts) → Promise<string|null>`), but the surfaces are Radix `Dialog`s on
the V2 tokens now, and its 7 tests moved with it. `components/ui/feedback.tsx`
is deleted.

`components/ui/v2/disclosure.tsx` shipped `Disclosure` and `Advanced` — the
progressive-disclosure primitive the surviving components (ConfigInventory,
AgentPage, RunDetail) share. It is controlled or uncontrolled (`open` /
`defaultOpen`), reports the next value through `onOpenChange`, wires
`aria-expanded` + `aria-controls` on the trigger, and keeps its children
mounted while collapsed (a closed fold is queryable; the grid rows animate
0fr↔1fr). `components/ui/v2/input.tsx` shipped `Input`, a `forwardRef` text
control that forwards its props and lets a caller's `className` extend the
primitive's own classes.

### D4 — the discovery run and the corrections

Run A found two things the tree had to answer before it could be evidence:

1. **`webui.spec.ts` at 390 px** failed its horizontal-overflow guard
   (`scrollWidth - clientWidth = 311`). A probe (`v24_overflow_probe.mjs`,
   headless Chromium against a real daemon) attributed it to the Standing
   orders table's last cell: an `<span className="sr-only">Actions</span>`
   with `position: absolute` had no positioned ancestor, escaped the card's
   `overflow-hidden` and widened the document to 701 px. **The fix is in the
   V2 `Table` primitive**: `Table` returns
   `<div className="relative min-w-0 overflow-x-auto"><table …>…</table></div>`
   — the frame is both the positioned ancestor (so the `sr-only` label is
   clipped) and the horizontal scroll container (so a wide table scrolls
   inside its card on a phone). After the fix the document is 390 = 390 px.
   `table.test.tsx` was added (2 tests: caption + `scope="col"`; positioned
   scroll frame).
2. **`webui.spec.ts` "Open identity"** clicked a button inside the agent's
   table row, but FleetDirectoryV2 puts the row's details in a sibling `<tr>`.
   The spec now clicks `page.getByRole("button", { name: "Open identity" })`
   at page level.

Then the mutation run found a third: on the first Run A, **m018 escaped**.
`HelpDrawer`'s test “renders nothing while closed” asserted
`container.innerHTML === ""`, but a Radix `Dialog` portals into
`document.body` — a drawer that renders while closed still leaves the container
empty. The test now also asserts `screen.queryByRole("dialog")` is `null`, the
mutation is caught, the baseline was captured again **after** the edit, the
probe re-run, and the recorded A/B/C runs were re-run.

3. **The Go openapi gate found the generated client edited.** `go test ./tools/openapi/`
   reported `frontend/src/app/api/client.ts` stale: an earlier pass had
trimmed five generator-emitted declarations (`StreamPath`, `NativePath`,
`ApiPath`, `postJSONAt`, `postActionAt`) out of it as unused after the
legacy views went. The generator is the source of truth — `go run
./tools/openapi` restored `client.ts` and `types.generated.ts` **byte-identically
to HEAD** (both left the diff), and `knip.json` adds
`src/app/api/client.ts` as an entry beside `src/app/api/types.generated.ts`
so the generated client's public surface is not judged dead code, and drops
the 35 entries that named deleted modules (51 entries → 16). Because a
frontend source file came back out of the diff, the baseline was captured again,
the probe re-run, and **A, B and C all re-ran on the final tree**; the bundle
was rebuilt and is byte-identical to the one the e2e gate ran on.

4. **`go test ./...` found the cut's broken audit evidence.** `cmd/agt/compare_data.go`
   records, per capability, the repository paths `compare audit` cites as evidence.
   Seven rows named legacy views the cut deleted (`features/channels/Channels.tsx`,
   `features/agents/Roster.tsx`, `features/skills/Skills.tsx`,
   `features/market/Market.tsx`, `features/execution-profiles/ExecutionProfiles.tsx`
   and its `.test.tsx`, `features/setup/Setup.tsx`,
   `components/configcenter/ConfigCenter.tsx`). `TestCompareAudit_EvidenceMissingIsZero`
   and `TestCmdCompareAudit_JSONHermesEvidence` both require every recorded path to
   exist, so `go test ./cmd/agt` failed. The evidence now names the V2 surface each
   capability lives on (`components/v2/connect/channels.tsx`,
   `components/v2/fleet/roster.tsx`, `components/v2/fleet/skills.tsx`,
   `components/v2/fleet/market.tsx`,
   `components/v2/fleet/execution-profiles.tsx` and
   `v2executionprofiles.test.tsx`, `components/v2/admin/setup.tsx`,
   `components/v2/admin/configcenter.tsx`). No Go logic changed; the 14 Go gates
   and `go test ./...` were re-run on the final tree.

## 3. What this slice built

### 3.1 `src/App.tsx` (845 nonblank)

- one shell (`AppShell` from `components/v2/shell.tsx`) and nothing else: the
  `?v2=1` check, the legacy layout, `AppNav`, `CommandPalette`, `MiniChat`,
  `Vitals` and `FleetNowBar` are gone;
- the dispatch above, every surface `React.lazy` (TalkSurface, ChatPeek,
  JarvisV2, MonitorV2, LiveStreamV2, TimelineV2, RunsV2, RunDetailV2,
  SchedulesV2, StandingV2, AutonomyV2, WorkflowsV2, ApprovalsV2, PolicyV2,
  OverseerV2, CouncilV2, SandboxV2, MarketV2, ExecutionProfilesV2, SkillsV2,
  FleetDirectoryV2, RosterV2, ResearchV2, AnalystV2, ReflectV2, WorldV2,
  DataV2, ArtifactsV2, MemoryV2, ModelsV2, ChainsV2, ChannelsV2, McpV2, AcpV2,
  ConnectionsV2, SetupV2, ConfigCenterV2, BackupsV2, Voice);
- the voice fold (`v2ViewFor`, `v2TalkMode`, `Voice` as the Talk surface's
  voice pane) and `#voice` kept as a real address;
- the run address: `runId` state, `RunDetailV2` as the `runs` surface when a
  run id is present, `openRun` in the ⌘K commands, `data-view="run"`.

### 3.2 `src/nav.tsx` (627 nonblank)

Data-only (D2). The aliases, the retired-id set, `viewFromHash`'s detail-route
resolution (`#agent/`, `#incident/`, `#runs/`, `#workflows/`) and every
keyword are unchanged.

### 3.3 `src/components/v2/talk/routing.ts` (45 nonblank)

`V2_FOLDED_ROWS = { voice: "chat" }`, `v2ViewFor`, `v2TalkMode` (`"voice"` iff
the hash is `#voice`) and `v2RowsFor` (filters folded rows out of a group's
rows). The header comment no longer says “the fold is V2-only / behind the
flag” — the fold is the console's.

### 3.4 The new and moved primitives

- `components/feedback.tsx` (moved, Radix Dialogs; 7 tests in
  `components/feedback.test.tsx`);
- `components/ui/v2/disclosure.tsx` (new; 5 tests);
- `components/ui/v2/input.tsx` (new; 3 tests);
- `components/ui/v2/table.tsx` (positioned scroll frame + `caption` +
  `scope="col"`; 2 tests in the new `table.test.tsx`);
- `components/ui/v2/button.tsx` (`size="icon"`).

### 3.5 The surviving components migrated onto the V2 primitives

`FileMention` (Radix `Dialog` + `Field`), `AdvancedToggle` (`Button`),
`AgentRepair`, `ChannelSessions`, `RunDetail`, `ThemeToggle`, `apikeys/**`,
`AgentPage`, `AgentDetail`, `LifecyclePanel`, `Login` (`Field` /
`components/feedback`), `Voice` / `VoiceSetup` (`FieldRow` from
`@/components/v2/admin/configcenter-field`), `IncidentPage`, `ConfigInventory`
(`Disclosure`), `AccentPicker`, `AttachPicker` (Radix `Dialog`), `HelpDrawer`
(Radix `Dialog`), and `Feedback`. The hand-written `role="dialog"` count
outside `components/ui/` is **0** after the cut; the native `<select>` count
is **0**; raw colour literals in production `.tsx` is **0**.

### 3.6 The deleted tree

158 files removed with `git rm` — 99 production, 59 tests, 0 other. By area:

| area | production | tests |
|---|---:|---:|
| `components/ui/` (the legacy primitives, incl. the moved `feedback.tsx`) | 18 | 10 |
| `components/` (the old shell and its parts) | 17 | 9 |
| `components/configcenter/` | 2 | 1 |
| `lib/` (`v2flag.ts`, `runfocus.ts`, `delegation.ts`, `eventmeta.ts`) | 4 | 3 |
| `features/**` (the legacy views and their tests) | 58 | 36 |
| **total** | **99** | **59** |

Paths relative to `frontend/src`, in the order of the cut:

```
components/ActionButton.tsx
components/AgentPicker.test.tsx
components/AgentPicker.tsx
components/AnimatedNumber.test.tsx
components/AnimatedNumber.tsx
components/AppNav.test.tsx
components/AppNav.tsx
components/CommandPalette.tsx
components/DelegationGraph.tsx
components/EventFeed.test.tsx
components/EventFeed.tsx
components/FleetNowBar.test.tsx
components/FleetNowBar.tsx
components/LogDetail.tsx
components/LogHistoryPanel.tsx
components/MicButton.test.tsx
components/MicButton.tsx
components/MiniChat.tsx
components/ModelPicker.test.tsx
components/ModelPicker.tsx
components/Panel.tsx
components/Sparkline.test.ts
components/Sparkline.tsx
components/Vitals.test.tsx
components/Vitals.tsx
components/Widgets.tsx
components/configcenter/ConfigCenter.test.tsx
components/configcenter/ConfigCenter.tsx
components/configcenter/page.tsx
components/ui/Modal.test.tsx
components/ui/Modal.tsx
components/ui/badge.test.tsx
components/ui/badge.tsx
components/ui/button.tsx
components/ui/card.tsx
components/ui/disclosure.test.tsx
components/ui/disclosure.tsx
components/ui/empty.test.tsx
components/ui/empty.tsx
components/ui/feedback.test.tsx
components/ui/feedback.tsx
components/ui/input.tsx
components/ui/load-more-footer.test.tsx
components/ui/load-more-footer.tsx
components/ui/metric-widget.test.tsx
components/ui/metric-widget.tsx
components/ui/page-header.tsx
components/ui/page.test.tsx
components/ui/page.tsx
components/ui/section-panel.tsx
components/ui/segmented.tsx
components/ui/skeleton.test.tsx
components/ui/skeleton.tsx
components/ui/tab-nav.tsx
components/ui/tooltip.tsx
components/ui/workspace.test.tsx
components/ui/workspace.tsx
features/admin/components/Backups.test.tsx
features/admin/components/Backups.tsx
features/agents/components/ACPAgents.test.tsx
features/agents/components/ACPAgents.tsx
features/agents/components/Agents.test.tsx
features/agents/components/Agents.tsx
features/agents/components/Fleet.tsx
features/agents/components/Roster.test.tsx
features/agents/components/Roster.tsx
features/agents/components/roster/cards.tsx
features/artifacts/components/Artifacts.lookslikepath.test.ts
features/artifacts/components/Artifacts.test.tsx
features/artifacts/components/Artifacts.tsx
features/artifacts/components/FileManagerWorkspace.test.tsx
features/artifacts/components/FileManagerWorkspace.tsx
features/artifacts/components/page.tsx
features/autonomy/components/Autonomy.test.tsx
features/autonomy/components/Autonomy.tsx
features/channels/components/Channels.test.tsx
features/channels/components/Channels.tsx
features/channels/components/page.tsx
features/chat/components/Chat.test.tsx
features/chat/components/Chat.tsx
features/chat/impl/Chat.tsx
features/chat/impl/context.tsx
features/chat/impl/conversation.tsx
features/chat/impl/message.tsx
features/chat/impl/pickers.tsx
features/connections/components/Connections.test.tsx
features/connections/components/Connections.tsx
features/connections/components/page.tsx
features/council/components/Council.test.tsx
features/council/components/Council.tsx
features/data/components/Data.test.tsx
features/data/components/Data.tsx
features/data/components/page.tsx
features/execution-profiles/components/ExecutionProfiles.test.tsx
features/execution-profiles/components/ExecutionProfiles.tsx
features/execution-profiles/components/page.tsx
features/govern/components/Approvals.test.tsx
features/govern/components/Approvals.tsx
features/jarvis/components/Jarvis.test.tsx
features/jarvis/components/Jarvis.tsx
features/knowledge/components/Analyst.test.tsx
features/knowledge/components/Analyst.tsx
features/knowledge/components/Reflect.test.tsx
features/knowledge/components/Reflect.tsx
features/knowledge/components/Research.test.tsx
features/knowledge/components/Research.tsx
features/market/components/Market.test.tsx
features/market/components/Market.tsx
features/market/components/page.tsx
features/mcp/components/Mcp.test.tsx
features/mcp/components/Mcp.tsx
features/mcp/components/page.tsx
features/memory/components/Memory.test.tsx
features/memory/components/Memory.tsx
features/memory/components/page.tsx
features/models/components/Models.test.tsx
features/models/components/Models.tsx
features/models/components/page.tsx
features/observe/components/MissionControl.test.tsx
features/observe/components/MissionControl.tsx
features/overseer/components/Overseer.test.tsx
features/overseer/components/Overseer.tsx
features/policy/components/Policy.test.tsx
features/policy/components/Policy.tsx
features/policy/components/page.tsx
features/runs/components/Runs.pager.test.tsx
features/runs/components/Runs.test.tsx
features/runs/components/Runs.tsx
features/sandbox/components/Sandbox.test.tsx
features/sandbox/components/Sandbox.tsx
features/schedules/components/Schedules.test.tsx
features/schedules/components/Schedules.tsx
features/schedules/components/page.tsx
features/setup/components/Setup.test.tsx
features/setup/components/Setup.tsx
features/setup/components/page.tsx
features/skills/components/Skills.test.tsx
features/skills/components/Skills.tsx
features/skills/components/page.tsx
features/standing/components/Standing.test.tsx
features/standing/components/Standing.tsx
features/standing/components/page.tsx
features/workflows/components/Chains.test.tsx
features/workflows/components/Chains.tsx
features/workflows/components/Workflows.test.tsx
features/workflows/components/Workflows.tsx
features/workflows/components/page.tsx
features/workflows/components/types.ts
features/world/components/World.test.tsx
features/world/components/World.tsx
features/world/components/page.tsx
lib/delegation.test.ts
lib/delegation.ts
lib/eventmeta.test.ts
lib/eventmeta.ts
lib/runfocus.test.ts
lib/runfocus.ts
lib/v2flag.ts
```

### 3.7 The gates the cut rewrote

- **`ds.v2.test.ts`** — `LEDGER = {}` (no hand-rolled dialog left),
  `LEGACY_PRIMITIVE_ALLOWANCE = {}` (the provider moved), the native
  `<select>` assertion is `toBe(0)`, and `MIGRATED` lists the V2 surfaces that
  now exist (Voice excluded — its one `role="switch"` stays outside the count,
  by decision).
- **`tokens.v2.test.ts`** — `LEDGER = {}`; the last entry (the old AppNav's 14
  raw section hues) went with the file.
- **`nav.test.ts`** — the dispatch tests above; `REMOVED_VIEW` no longer
  exists, `REMOVED_VIEW_IDS` stays non-empty and disjoint from live views.
- **`v2shell.test.tsx` / `v2observe.test.tsx`** — the shell renders `AppShell`
  with the V2 nav; Observe dispatches `timeline`.
- **`app/api/payloadtypes.ratchet.test.ts` / `viewtypes.ratchet.test.ts`** —
  the pins dropped for the deleted views.
- **e2e** (`webui.spec.ts`, `views.spec.ts`, `nav-audit.spec.ts`,
  `api-keys.spec.ts`, `v2-*.spec.ts`) — the `v2Url`/`openV2` helpers became
  `consoleUrl`/`openConsole`, the legacy blocks were deleted, headings and
  routes match the single shell.

### 3.8 The tests

Four new test files (`components/feedback.test.tsx` 7, `ui/v2/disclosure.test.tsx`
5, `ui/v2/input.test.tsx` 3, `ui/v2/table.test.tsx` 2) and 54 modified test
files (the legacy halves of mixed tests removed, the mixed V2 halves kept; the
whole-suite total is 185 files / 2,869 tests). The 20-file
gate set the mutations were asked of is 150 tests:

`components/ui/v2/disclosure.test.tsx` · `components/ui/v2/input.test.tsx` ·
`components/ui/v2/table.test.tsx` · `components/feedback.test.tsx` ·
`components/HelpDrawer.test.tsx` · `components/FileMention.test.tsx` ·
`components/AccentPicker.test.tsx` · `src/v2talk.test.tsx` · `src/nav.test.ts` ·
`src/v2shell.test.tsx` · `features/auth/components/Login.test.tsx` ·
`features/agents/components/AgentPage.test.tsx` ·
`features/voice/components/Voice.test.tsx` ·
`features/voice/components/VoiceSetup.test.tsx` · `src/ds.v2.test.ts` ·
`src/tokens.v2.test.ts` · `src/designsystem.test.ts` ·
`src/app/api/payloadtypes.ratchet.test.ts` ·
`src/app/api/viewtypes.ratchet.test.ts` · `src/boundaries.test.ts`.

## 4. The gates

| gate | result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `knip --reporter json` | `{"issues":[]}` (run with `KNIP_DISABLE_RAW_TRANSFER=1`: the host's commit headroom could not back the oxc-parser raw-transfer buffer, and knip's own switch selects the plain path) |
| the whole vitest suite | **185 files / 2,869 tests passed** |
| the 20-file gate set (the one every mutation was asked of) | green (20 files / 150 tests) |
| the 14 Go gates (`v2_3e7b_go_gates.ps1`) | 0 findings on every one: gofmt · vet · build · test openapi · staticcheck · structure-md · archcheck · bodydoor · deadcodecheck · depscheck · sdkgen · changelog-lint · docclaimscheck · docsindex |
| `go test -count=1 ./...` | exit 0 |
| gitleaks, frontend (`--no-git`) | `no leaks found` (482ms), exit 0 |
| gitleaks, repo with baseline | `no leaks found` (3105 commits, ~498,487,634 bytes, in 1m14.5s), exit 0 |
| `npm run build` + a second build | 108 files, 0 byte-differing on rebuild |
| `webui-e2e.ps1` | **114 passed, 0 skipped**, `WEBUI-E2E PASS`, exit 0 |

**The local set is not a subset of what CI runs.** CI runs the whole suite, the
Go gates and the bundle check on Linux; the local set here is a superset of the
files this slice touches, and the whole suite ran too.

## 5. The proof

### 5.1 The mutation table

**31 mutations over 14 files**, asked of the **same 20 gates for every
mutation** — narrowing the set per mutation would let a mutation "pass" by
being run against the wrong tests. Classes are separated because a harness that
cannot tell its own failure from a catch reports a green run over a red tree:
`CAUGHT` (an assertion failed **and** the failing test is the one whose name
carries this rule), `ESCAPED`, `BUILDERR`, `NO-TESTS`, `BAD-COMMAND`,
`UNKNOWN`. A crash is never a catch.

| range | file | what it breaks |
|---|---|---|
| m001–m002 | `App.tsx` | the Timeline dispatch arm; the `v2TalkMode` hash read (the voice fold) |
| m003–m004 | `nav.tsx` | the `files → artifacts` alias; the `schedules` keywords |
| m005–m007 | `components/v2/talk/routing.ts` | `v2ViewFor("voice")`; `v2TalkMode`; `v2RowsFor`'s fold filter |
| m008–m010 | `components/feedback.tsx` | toast dismiss; confirm resolve-true; confirm Escape resolve-false |
| m011–m013 | `components/ui/v2/disclosure.tsx` | `defaultOpen`; controlled `onOpenChange`; `aria-expanded` |
| m014–m015 | `components/ui/v2/input.tsx` | the ref forward; caller `className` |
| m016–m017 | `components/ui/v2/table.tsx` | the positioned scroll frame; `scope="col"` |
| m018–m019 | `components/HelpDrawer.tsx` | the closed-state null return; the Radix close handler |
| m020–m021 | `components/FileMention.tsx` | the unsafe-path guard; the file detail dialog mount |
| m022–m023 | `components/AccentPicker.tsx` | the hue click; `aria-pressed` |
| m024–m025 | `features/auth/components/Login.tsx` | the session probe screen; the login hand-off |
| m026–m027 | `features/agents/components/AgentPage.tsx` | the profile lookup memo; the missing-agent empty state |
| m028–m029 | `features/voice/components/Voice.tsx` | `session.start()`; the start label |
| m030–m031 | `features/voice/components/VoiceSetup.tsx` | keeping the pasted key on a failed save; the ready count |

**No literal occurred more than once** — every one of the 31 rows applied at
`occ=1 nth=1`, the generator reported no NOT FOUND and no MULTI, and the dry
run applied **31 of 31**.

### 5.2 Runs A, B and C

**31 mutations, all caught with the expected assertion, run twice, and the two
reports are byte-identical** — SHA-256 `8CDEDD768E3F3161FB3CB918CDA24141BC6E3BC2473258F8704C60E6AB9614E6`, **7,083 bytes
each, 0 lines differing of 31**. Both reports carry `CAUGHT=31` and no other
class, and all 31 ids appear exactly once. Run B took 380 s and run C
405 s.

**Run A is the discovery run.** Its first pass on the tree before the
`HelpDrawer` test fix had **30 CAUGHT and 1 ESCAPED (m018)** — the test's
`container.innerHTML` could not see a Radix portal. Then the assertion was
strengthened and — after the openapi correction of §2 D4 — the baseline was
captured again, the probe re-run, and Run A on the final tree read **31 CAUGHT,
0 of any other class** (528 s). The recorded pair is the fresh B and C
on the final tree carrying the final mutated files and the final test files.

**The failure mode 7b found is absent here, and it was looked for.** The `Hits`
column was read across all 31 rows: **44 hit entries,
38 distinct failing tests, the most frequent appearing in
2 rows, none in all 31**, and **no row with an empty `Hits`
column** (0 rows with no hits). A green verdict over a set that
contains a permanently red gate would have shown up as one test in every row.

### 5.3 The residue scans

The harness restores the tree in `finally`, which is the harness's word about
itself and not evidence, so the **tree** is asked: the 14 mutated files
compared **byte for byte** against a baseline captured **before** the pair, the
file set under `frontend` compared against the set captured at the same moment,
the 20 gates, and the whole frontend typecheck.

Two scans ran on the tree the mutations were recorded on — **after run B** and
**after run C** — and both printed `compared 14 file(s) against the baseline`,
the frontend file set before and after, `NO RESIDUE — the tree is the tree the
gates were asked about`, and exited 0. A third scan was run by hand after the
documentation edits (which touch no frontend file) and printed the same lines,
exit 0.

**The scan was probed, not assumed.** The probe points the same comparison at
three scratch trees under `.temp_files` (the repository is never touched): a
pristine copy exits 0; the same copy carrying `  voice: "chat",` →
`  voice: "jarvis",` in `src/components/v2/talk/routing.ts` is rejected **on
`src/components/v2/talk/routing.ts`**; and a copy carrying
`  files: "artifacts",` → `  files: "mission",` in `src/nav.tsx` is rejected
**on `src/nav.tsx`** — `THE SCAN BITES: a pristine tree passes, a one-line
leftover is rejected on the right file`, exit 0.

### 5.4 The bundle

`kernel/webui/dist` is committed and CI rebuilds it on Linux and requires the
tree to be unchanged, so the bundle is measured on the tree this slice commits.

`kernel/webui/dist` at the V2-3h base (`b24e5a9d`) is **186 files / 3,139,247 bytes**; on this tree it is **108 files / 2,615,072 bytes** (−524,175).

| prefix | before | after | delta |
|---|---:|---:|---:|
| `assets/AgentPage.js` | 2,477 | 172,089 | +169,612 |
| `assets/AgentDetail.js` | 141,079 | — | −141,079 |
| `assets/roster-form.js` | 54,607 | — | −54,607 |
| `assets/Chat.js` | 46,610 | — | −46,610 |
| `assets/index.js` | 230,557 | 191,399 | −39,158 |
| `assets/roster.js` | 25,026 | 60,430 | +35,404 |
| `assets/Roster.js` | 33,798 | — | −33,798 |
| `assets/Agents.js` | 31,819 | — | −31,819 |
| `assets/workflow-create.js` | 30,990 | — | −30,990 |
| `assets/workflows.js` | 6,090 | 36,606 | +30,516 |
| `assets/schedule-form.js` | 28,115 | — | −28,115 |
| `assets/index.css` | 139,183 | 112,336 | −26,847 |
| `assets/schedules.js` | 12,143 | 37,694 | +25,551 |
| `assets/mcp-dialogs.js` | 20,670 | — | −20,670 |
| `assets/Setup.js` | 19,964 | — | −19,964 |
| `assets/configcenter-dialogs.js` | 19,824 | — | −19,824 |

The file count fell from 186 to 108 and the total moved by −524,175 bytes. The prefixes that appear are `assets/rosterremoval.js` +18,279, `assets/fleet.js` +14,323, `assets/configcenter-field.js` +12,072, `assets/controls.js` +4,534, `assets/AgentAvatar.js` +1,201, `assets/format.js` +460; the largest shrinks are `assets/AgentDetail.js` −141,079, `assets/roster-form.js` −54,607, `assets/Chat.js` −46,610, `assets/Roster.js` −33,798, `assets/Agents.js` −31,819, `assets/workflow-create.js` −30,990, `assets/schedule-form.js` −28,115, `assets/mcp-dialogs.js` −20,670. The new `feedback` (`components/feedback.tsx`) and `input` (`components/ui/v2/input.tsx`) modules did not stay chunks of their own — the prefix table shows `feedback.js` 6,090 → 0 and `input.js` 466 → 0 — while `disclosure.js` grew 1,492 → 1,582.

**The rebuild reproduces the bundle byte for byte**: a second `npm run build`
produced **108 files, 0 byte-differing, 0 disappeared**.

### 5.5 The lines

Nonblank lines, counted the same way on both sides, the base side read out of
the git object at `HEAD` (`b24e5a9d3adffa47e21a90d65b6347be76538de3`) and never
from a remembered number — a file that does not exist there counts 0 (which is
how the new production files and the new test files report), and a file
deleted here counts 0 after (which is how the 158 deleted files report). Two
independent implementations — PowerShell with .NET file IO, and Node with
`git show` + `fs` — agree on **every row and both totals** (normalized: 9 lines each, 0 differing).

**Group 1, the files this slice touched: 104,621 → 82,518
production (**−22,103**, 374 → 278 files)
and 62,941 → 52,147 tests (**−10,794**,
240 → 185 files).**

| bucket | files | before | after | delta |
|---|---:|---:|---:|---:|
| production new | 3 | — | 421 | +421 |
| production modified | 82 | 34,749 | 34,170 | −579 |
| production deleted | 99 | 21,945 | — | −21,945 |
| tests new | 4 | — | 233 | +233 |
| tests modified | 54 | 30,219 | 29,324 | −895 |
| tests deleted | 59 | 10,132 | — | −10,132 |
| **production total** | **374 → 278** | **104,621** | **82,518** | **−22,103** |
| **test total** | **240 → 185** | **62,941** | **52,147** | **−10,794** |

**Split by what it is: production **−22,103**, tests **−10,794**.**
Production is the 3 new files (the moved `feedback.tsx`, `disclosure.tsx`,
`input.tsx`; 421 nonblank), the 83 modified files (including
`App.tsx`, `nav.tsx`, the primitives and the surviving components;
34,749 → 34,170 (−579)) and the 99 deleted files (21,945 nonblank). Tests are the 4
new files (`feedback.test.tsx`, `disclosure.test.tsx`, `input.test.tsx`,
`table.test.tsx`; 233 nonblank), the 54 modified files
(30,219 → 29,324 (−895)) and the 59 deleted files (10,132 nonblank).

**The window is this slice's own, so its TOTAL is not a trend line against
3h's 29-file window** — the two windows do not contain the same files.

### 5.6 The e2e gate

`scripts/webui-e2e.ps1` boots the real daemon with the `go:embed`-ded SPA and
drives it in headless Chromium.

**Local run on the final bundle: `114 passed`, `0
skipped` (1.8m), `WEBUI-E2E PASS`, exit 0.** The 24 spec files include
`webui.spec.ts` (the single shell, the mobile overflow guard at 390 px, the
FleetDirectory "Open identity" flow), `views.spec.ts` (every nav view mounts
against the live daemon, no console errors), `nav-audit.spec.ts` (every view
renders real content), `api-keys.spec.ts` and the twenty `v2-*.spec.ts` specs
for the V2 surfaces.

## 6. What did not change

- **The daemon.** No route, no schema, no payload changed: this is a frontend
  cut plus the moved `feedback.tsx`, the two new V2 primitives, and one Go edit —
  `cmd/agt/compare_data.go`'s audit evidence paths, re-pointed at the V2 surfaces
  the cut leaves (§2 D4).
- **The address space.** 8 sections, 28 rows, 37 views; every retired id still
  resolves through `VIEW_ALIASES`; the four detail-route hash prefixes are
  unchanged; `#voice` is still a real address (Chat in voice mode).
- **The rules.** Every derivation V2-3a..h moved into `src/lib/**` is
  untouched; `boundaries.test.ts`'s `ALLOWED` is still empty.
- **The wire.** No `src/app/api` path changed; the `payloadtypes` and
  `viewtypes` ratchets only lost the pins for deleted views, and
  `frontend/src/app/api/client.ts` / `types.generated.ts` are byte-identical to
  HEAD (`go run ./tools/openapi` reproduces them; the generated client is a
  `knip.json` entry beside `types.generated.ts`).
- **The V2 surfaces.** The 37 views still draw the same surfaces; the cut
  removes the alternative, not the features.
- **No CHANGELOG entry** — V2 slices have none in the current practice.

### Documentation rows corrected here, and why they are in this slice

Four files, each edit asserted to match exactly once (a script that silently
matches nothing reports a documentation update that did not happen), plus the
evidence in the same commit:

| file | what changed |
|---|---|
| `architecture/11-frontend-console.md` | the V2-4 header paragraph; §3 rewritten for the single shell (layout, routing table, IA, REMOVED_VIEW_IDS); §5.3 replaced by the V2 primitives inventory; §6 head note; §6.1 `App.tsx`/`nav.tsx` rows; §6.3 `ui/*` row; 19 rows for deleted files removed; §6.6 test file count; §8.1 guard count and `nav-docs` numbers |
| `architecture/NEXT.md` | the V2-4 landed block (§5's numbers and no others) and the V2 programme complete |
| `docs/CONSOLE-V2-PLAN.md` | the V2-4 row (V2-4 SHIPPED: the cut); the “needs an explicit decision” paragraph in the past tense; the measured-after-V2-4 note under §8 |
| `docs/CONSOLE-IA.md` | the Voice row (a mode of Chat), Timeline and Runs no longer “V2-only”, and a `## V2-4 — the cut` section before the invariants |

## 7. What comes next

**The V2 programme is complete.** Every surface of the console is the V2
console, the legacy tree is gone, both ratchets (`ds.v2`, `tokens.v2`) have
empty ledgers, the old `components/ui/` primitives and the old shell no longer
ship, and the bundle is the single shell's.

The remaining console work is ordinary product work on the V2 surfaces; see
[22-current-state.md](22-current-state.md) for the measured state of the tree.
