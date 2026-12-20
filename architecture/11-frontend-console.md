# 11 — Frontend console (`frontend/`)

**Scope:** `frontend/` — the React single-page web console ("Agezt · Console"): `package.json`, Vite/Vitest/Playwright/knip/tsconfig configs, `scripts/*.cjs`, `e2e/*.spec.ts`, and all of `src/**` (265 non-test `.ts/.tsx` files + `index.css` + one README, 166 test files). `node_modules/` and `test-results/` ignored. The Go side that serves the bundle and proxies `/api/*` (`kernel/webui`) is documented in [03-control-plane-and-http.md](03-control-plane-and-http.md); build/CI tooling outside `frontend/` in [01-daemon-boot-cmd-agezt.md](01-daemon-boot-cmd-agezt.md).

All facts below were read from the working tree on 2026-10-02.

> **The console's next generation is planned in [../docs/CONSOLE-V2-PLAN.md](../docs/CONSOLE-V2-PLAN.md)** —
> a measured blank-slate redesign (2026-11-29): a three-tier token scale, the Radix primitive
> inventory that replaces the hand-rolled ones, the new information architecture, and the slice
> order. It replaces the browser's substrate, **not** this document's subject: the daemon, the
> contract, the typed client and the 36 view ids all stay.
>
> **Its first slice has landed** — V2-1 (the token scale and the primitive layer, both
> **additive**): 27 semantic tokens in both themes, the Radix primitives under
> `frontend/src/components/ui/v2/`, and the two gates that hold them,
> `src/ds.v2.test.ts` and `src/tokens.v2.test.ts`. **0 views changed and 0 shell
> changed**; the surfaces migrate one at a time (V2-3a..h). Evidence:
> [370-v2-1b-…-evidence.md](370-v2-1b-the-token-scale-and-the-primitive-layer-evidence.md).
>
> **V2-2 has landed too — the shell, behind `?v2=1`.** `frontend/src/components/v2/`
> holds the new frame: `shell.tsx` (the AppShell), `nav.tsx` (the section rail and
> the item list) and `command-palette.tsx` (a Radix Dialog over the console's own
> ranking). The mobile drawer is a Radix dialog instead of a hand-rolled modal, the
> tab strip is Radix Tabs, and the navigation marks the current row with
> `aria-current` instead of a tint. **Without the flag the console is byte-for-byte
> the old shell**, and 0 views changed. Evidence:
> [371-v2-2-…-evidence.md](371-v2-2-the-v2-shell-behind-a-flag-evidence.md).
>
> **V2-3a has landed too — Talk.** `frontend/src/components/v2/talk/` holds the
> Chat page, the **docked** chat peek (O3: a column beside the content, so
> opening it narrows the page instead of covering it) and Jarvis, all on the
> V2 tokens. Voice stopped being a rival destination and became a **mode** of
> Chat: the Talk section has two rows (Jarvis · Chat) and `#voice` still
> resolves — to Chat, in voice mode. The pickers are real primitives now (a
> searchable Combobox, a Select, a ToggleGroup). **Without the flag the
> console is byte-for-byte the old shell**, and the legacy Talk surfaces keep
> serving. Evidence:
> [372-v2-3a-…-evidence.md](372-v2-3a-talk-chat-peek-jarvis-and-the-voice-mode-evidence.md).
>
> **V2-3b has landed too — Observe, part one.** `frontend/src/components/v2/observe/`
> holds the V2 **Mission Control** cockpit, the V2 **Live Stream** and the new
> **Timeline** surface, plus the event taxonomy they share
> (`kinds.ts`: a phase, a tone and a one-line summary for every journal event).
> The Timeline groups the events into runs by the `correlation_id`, names each
> run after what it was for, and reads a focused run's full arc from the
> journal — so a run from an hour ago is still readable. Two decisions came
> with it: **O4** (the Timeline sits BESIDE the Live Stream; the raw
> diagnostic stays raw) and **O5** (the new surface's permanent address is
> `timeline`). The Timeline row is **V2-only**: the legacy console has no
> surface for it, so it does not offer the row and a legacy `#timeline` lands
> on Mission Control. Evidence:
> [373-v2-3b-…-evidence.md](373-v2-3b-observe-the-cockpit-the-live-stream-and-the-timeline-evidence.md).
>
> **V2-3b2 has landed too — Observe, part two: the Runs row.** The legacy Runs
> view was a list of **expandable rows** — clicking a row opened the whole 878-line
> detail *under* it, so the list stopped being a list, only one run was
> inspectable at a time, and the detail had **no address**. It is now a **table**
> (`components/v2/observe/runs.tsx`) and every run has a permanent address of its
> own: `#runs/<correlation_id>` (`lib/runnav.ts`), opening the run's own page
> (`components/v2/observe/run-detail.tsx`) with the summary, the phases, the tool
> calls and their policy verdicts, the steer controls and the rollback. The
> address is a hash **prefix**, not a view id — the Runs row keeps its single
> `runs` view, exactly as `#agent/<slug>` and `#incident/<id>` sit under their
> rows, so the nav surface count does not move (**O8**). Evidence:
> [374-v2-3b2-…-evidence.md](374-v2-3b2-the-runs-table-and-the-run-s-own-address-evidence.md).

---

## Responsibilities at a glance

- **Operator cockpit** for the `agezt` daemon: chat with agents, watch runs/events live, manage agents/roster/skills, automation (workflows, schedules, standing orders, pulse/autonomy), governance (approvals, Edict policy, overseer, council), knowledge (memory, world model, data lake, artifacts), connections (providers/keys, fallback chains, channels, MCP, ACP), admin (setup wizard, Config Center, rollback backups).
- **Holds no authoritative state.** Every datum comes from the daemon over `/api/*` (JSON, proxied by `kernel/webui` to the control plane) or the single SSE stream `/events`. Only per-device preferences and chat transcripts live in `localStorage`.
- **Ships inside the daemon binary.** `vite build` writes to `../kernel/webui/dist`, which is committed and `//go:embed all:dist`-ed (`kernel/webui/embed.go`). No Node toolchain is needed to `go build`.
- **Runs under a strict CSP** (`script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:` — `kernel/webui/webui_security_auth.go`): no inline scripts, no inline assets, self-hosted fonts, a dependency-free Markdown renderer with no raw-HTML path.
- **Navigation is data**: `src/nav.tsx` is the entire information architecture (8 sections → 28 rows → 37 views), and five guard tests pin it to docs, help topics and the e2e specs.

---

## 1. Stack and build pipeline

### 1.1 Stack (`frontend/package.json`, name `agezt-webui` v1.1.0, ESM)

| Layer | Packages |
|---|---|
| Runtime | `react` / `react-dom` ^19.2, `@radix-ui/react-tabs`, `@radix-ui/react-tooltip`, `lucide-react` (icons), `@xyflow/react` ^12 (React Flow — workflow canvas, world graph, delegation graph), `@monaco-editor/react` (code viewer; editor bundle fetched from CDN, see Gotchas), `class-variance-authority` + `clsx` + `tailwind-merge` (shadcn-style `cn()`), `@fontsource-variable/{inter,jetbrains-mono,space-grotesk}` |
| Build | `vite` ^8 (rolldown), `@vitejs/plugin-react`, `tailwindcss` ^4 + `@tailwindcss/vite`, `typescript` ^7 (`tsc --noEmit` only) |
| Test | `vitest` ^4 (+ `@vitest/coverage-v8`), `jsdom`, `@testing-library/react`/`dom`, `@playwright/test` ^1.62 |
| Hygiene | `knip` 6.34 (dead exports/deps) |
| `overrides` | `dompurify` 3.4.16, `undici` 8.11.2 (transitive pins) |

No router library, no state library, no chart library, no data-fetching library: routing is a hash router in `App.tsx`, state is React state + a few module-level stores (`useSyncExternalStore`), charts are hand-written SVG (`Sparkline`, `Widgets`).

### 1.2 npm scripts

| Script | Command | Purpose |
|---|---|---|
| `dev` | `vite` | Dev server; proxies `/api` and `/events` to `http://127.0.0.1:8787` (`vite.config.ts`). |
| `build` | `tsc --noEmit && vite build` | Typecheck then emit to `../kernel/webui/dist`. |
| `typecheck` | `tsc --noEmit` | `tsconfig.json` includes `src`, `e2e` and `vite.config.ts` (e2e included deliberately after a syntax error in a spec shipped green). |
| `test` | `vitest run` | Unit + component tests (`src/**/*.test.{ts,tsx}`); node env by default, jsdom per-file via `// @vitest-environment jsdom`. |
| `test:coverage:voice` | `vitest run --coverage --config vitest.voice-coverage.config.ts` | 100% statement/branch/function/line ratchet over 8 Voice/Jarvis source files. |
| `test:e2e` | `playwright test` | Drives the real embedded SPA; needs `AGEZT_WEBUI_URL` (with `?token=`) from the harness. |
| `deadcode` | `knip --reporter json` | Unused files/exports/deps; `knip.json` lists `main.tsx` + every nav view module as entries. Currently clean. |
| `nav:shape` / `nav:coverage` / `nav:audit` | `node scripts/*.cjs` | Static nav audits (see §8.3). |

### 1.3 Build → embed → serve

```
frontend/src/**  --tsc --noEmit-->  OK
     |
     v  vite build (rolldown, plugin-react, @tailwindcss/vite)
kernel/webui/dist/index.html + dist/assets/*.{js,css,woff2}   (~102 hashed assets, ~2.5 MB, committed)
     |   emptyOutDir:true (embed.go lives outside dist, never wiped)
     |   sourcemap:false, assetsInlineLimit:0 (no data: inlining -> CSP-safe)
     |   codeSplitting groups: react-vendor(40) > ui-vendor(30: radix/lucide/cva/clsx/twmerge)
     |                         > flow-vendor(20: @xyflow) > vendor(10); minSize 8 KiB
     v
kernel/webui/embed.go   //go:embed all:dist  -> var distFS embed.FS
     v
agezt daemon (kernel/webui) serves SPA shell + assets, sets CSP, proxies /api/* to control plane,
serves /events SSE                      -> see 03-control-plane-and-http.md
```

- **`Makefile`**: `frontend-build` (`cd frontend && npm run build`), `frontend-test`, `frontend-deadcode`, `webui-e2e` (`scripts/webui-e2e.sh`), `webui-e2e-ps` (`scripts/webui-e2e.ps1`).
- **CI (`.github/workflows/ci.yml`)**: `frontend-dist-in-sync` (`npm ci --ignore-scripts && npm run build`, then `git diff --exit-code -- kernel/webui/dist/` — fails a PR whose committed dist drifts from sources), `frontend-dist-rebuild` (rebuilds and commits dist when needed), `frontend-test` (`deadcode` + `test` + `test:coverage:voice`), `webui-e2e` (Playwright against the shipped dist — deliberately no `npm run build` there: "we drive what actually ships").
- **Fonts**: `main.tsx` imports the three `@fontsource-variable` packages for their `@font-face` side effects; Vite emits same-origin hashed woff2 (`font-src 'self'`). `src/@types/fontsource.d.ts` declares the modules. Repo `.gitattributes` must mark `*.woff2 binary` for the committed dist.
- **Stale-build trap**: because the UI is embedded at build time, "the new UI feature isn't there" almost always means the running daemon was built from a checkout whose `dist` predates the change. The sidebar footer shows `/api/version` (`version`, `revision`, `built`, `build_modified` → a trailing `+`) to make this visible.

---

## 2. Boot sequence and provider tree (`src/main.tsx`)

1. Before first paint (no flash): `applyTheme()` (`lib/theme`), `applyAccentHue(loadAccentHue())` (`lib/accent`), `applyConsoleTitle(loadConsoleName())` (`lib/brand`), `applyAdvanced()` (`lib/advanced`).
2. Module load of `app/api/transport.ts` runs `readAndScrubToken()`: reads `?token=` from `location.search`, removes it with `history.replaceState` (so the credential never stays in history/title/bookmarks/Referer) and keeps it **in memory only** as `TOKEN`.
3. Render tree:

```
<StrictMode>
  <UIProvider>                 components/ui/feedback.tsx   toast / confirm / prompt modals
    <AuthGate>                 features/auth/components/Login.tsx   GET /api/authmeta
      <EventsProvider>         app/events/events.tsx        the ONE EventSource (/events?st=…)
        <GlobalActivityProvider>  lib/globalActivity.tsx    in-flight runs: /api/runs seed + SSE fold
          <ChatProvider>       lib/chatStore.tsx            chat engine (survives navigation)
            <App/>             App.tsx                      shell + hash router
```

`AuthGate` renders a probe screen, then either the `Login` lock screen (password required and not authed) or its children — so **no data provider (and no `EventSource`) starts before login**.

---

## 3. App shell (`src/App.tsx`, `src/components/AppNav.tsx`, `src/nav.tsx`)

### 3.1 Layout

```
┌ CommandPalette (⌘K overlay) · HelpDrawer (right sheet) · Setup overlay (first run) · MiniChat (floating) ┐
│ Header: ☰(mobile) ConsoleName ConnectionChip ActivityChip … Chat NotifyToggle ApprovalsBellV2 AlertBell  │
│         ⌘K Help Halt Resume Inspector(🐞 + live LLM count) AccentPicker AdvancedToggle ThemeToggle       │
│ Vitals strip (running · spend today · schedules · skills · approvals · halted) — polls /api/status 5 s   │
│ FleetNowBar (live runs ticker + activity sparkline, from SSE + GlobalActivity)                            │
├──────────────┬───────────────────────────────────────────────────────────────────────────────────────┤
│ SectionNav   │ <main overflow-auto>                                                                    │
│  rail (8 big │   ViewTabs (row facets, only if row has >1 view)                                        │
│  icons) +    │   <div data-view-root data-view=… key=hash class="view-enter">                         │
│  row list    │      <Suspense> IncidentPage | AgentPage | NAV view </Suspense>                         │
│  + build ftr │                                                                                         │
├──────────────┴───────────────────────────────────────────────────────────────────────────────────────┤
│ Inspector (Ctrl+Shift+I) / InspectorClosedBar — bottom dock: LLM calls, tool traces, raw events        │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Below `lg` the sidebar is hidden; the hamburger opens a real modal drawer (focus moved in, Tab trapped, body scroll locked, Esc closes, focus restored).
- Each section has a fixed OKLCH hue in `AppNav.tsx` `SECTION_HUE` (talk 255, observe 150, automate 55, govern 25, fleet 290, knowledge 195, connect 215, admin 230) used for rail tint, active row and tab underline.
- Rail badges: Observe shows `unseenAlerts`; Govern shows `activeRunCount`; the "Oversight" row shows the active run count.

### 3.2 Routing — hash router, view id is the permanent address

| Hash | Resolution | Renders |
|---|---|---|
| `#<viewId>` (optionally `?query`) | `viewFromHash()` in `nav.tsx`: strips `#`/`#/`, drops `?…`, exact match in `NAV` | that view's `render` |
| `#<retiredId>` | `VIEW_ALIASES[id]` | the absorbing view (e.g. `#files`→`artifacts`, `#config`→`configcenter`, `#dashboard`/`#overview`→`mission`, `#health`/`#alerts`/`#activity`/`#replay`→`runs`, `#search`/`#taste`→`memory`, `#inbox`/`#messages`→`channels`, `#wizards`→`setup`, `#storage`→`artifacts`, `#prompts`→`skills`) |
| `#<v2OnlyId>` | `isV2OnlyView(id)` in `nav.tsx` (the set is `timeline`) | in the V2 console, that view; in the **legacy** console, `"mission"` (Mission Control) — the id keeps the address and the legacy console has no surface for it, so it lands on the closest real thing instead of on nothing |
| unknown / empty | fallback | `"mission"` (Mission Control) |
| `#agent/<slug>` | `agentSlugFromHash` (`features/agents/lib/agentnav.ts`, prefix `AGENT_HASH_PREFIX="agent/"`, URI-decoded) | full-page `AgentPage`; nav highlights `agents` |
| `#incident/<id>` | `incidentIdFromHash` (`features/incidents/lib/incidentnav.ts`, prefix `incident/`) | full-page `IncidentPage`; nav highlights `autonomy` |
| `#runs/<correlation_id>` | `runIdFromHash` (`lib/runnav.ts`, prefix `RUN_HASH_PREFIX="runs/"`, URI-decoded) | in the **V2** console, the run's own page (`components/v2/observe/run-detail.tsx`); in the **legacy** console, the Runs list — the legacy console has no such page, so the row stays the destination. Either way the nav highlights `runs` |

- **Navigate verb:** `setActive(id)` in App resolves aliases *before* storing (so an in-app link to a retired id never flashes the fallback view), clears agent/incident routes, and calls `goToView` (`lib/nav.ts`), which normalises to a single leading `#` and no-ops when the hash is already current. External hash changes (`hashchange`: back/forward, `openAgent`, `openIncident`, manual edits) re-run `viewFromHash`.
- **Remount per navigation:** the view wrapper is keyed by `incident/<id>` | `agent/<slug>` | full hash, so every navigation re-mounts and replays the `.view-enter` animation; query-string changes on the same view also remount.
- **Lazy loading:** every view is `React.lazy` (`lazyNamed(loader, exportName)` for named exports; `lazy()` for `Chat`, `Jarvis`, `MissionControl`, `Approvals` which default-export); `RouteLoading` is the Suspense fallback.
- **Cross-component deep links**: `focusRun(corr)` (`features/runs/lib/runfocus.ts`, module-level store) + `setActive("runs")` opens a run row; in the **V2** console the same ⌘K command calls `openRun(corr)` (`lib/runnav.ts`) instead, which addresses the run's own page `#runs/<correlation_id>`. Artifacts reads `#files?path=…` to open its file-manager mode.

### 3.3 Navigation IA (verified against `nav.tsx` and `docs/CONSOLE-IA.md` §3)

Law (nav.tsx comments + CONSOLE-IA §3): **a section is a job, a row is a noun, a tab is a facet**. `NavGroup{id,label,icon,rows}` → `NavRow{id,label,icon,views}` → `NavItem{id,label,icon,render,keywords}`. A row with one view navigates straight there; a row with several renders `ViewTabs` (each tab sets its own view hash, so folding costs no deep link). Derived maps: `ROWS`, `NAV` (flat views in sidebar order), `rowForView`, `groupForView` (view→section id), `sectionForView` (view→section label). Measured surface: **8 sections, 27 rows, 36 views** — matches CONSOLE-IA §3.1 "27 destinations, 36 views".

`REMOVED_VIEW` placeholder + `REMOVED_VIEW_IDS` (board, messages, inbox, health, alerts, overview, insights, cache, tools, providers, budget, flow, workboard, okr, wizards, seats, conductor, search, taste, storage, persona, routing, catalog, toolbox, toolforge) document retired ids; **no live nav entry renders `REMOVED_VIEW`** (asserted by `nav.test.ts`).

### 3.4 Complete view table

Endpoints are the literal paths each view module and its in-feature sub-components call (`getJSON`/`postJSON`/`postAction`/`fetch`/`usePanel`/pagers). SSE = subscribes to the global `/events` stream via `useEvents()`.

| Section › Row | View id | Component file | What it shows | Backend endpoints |
|---|---|---|---|---|
| Talk › Jarvis | `jarvis` | `features/jarvis/components/Jarvis.tsx` (default export) | Presence/companion page (headerless): who is online (roster readiness), what is running, recent runs, voice readiness; not a chat surface. Polls 10 s/30 s. | `/api/agents`, `/api/runs`, `/api/voice/status` |
| Talk › Chat | `chat` | `features/chat/components/Chat.tsx` (re-export shim) → `features/chat/impl/Chat.tsx` | Full chat: conversation sidebar (pin/rename/filter, channel sessions), streamed answers with tool chips/timeline, model/agent/execution-profile/persona pickers, steer/BTW/queue while running, edit-and-resend, regenerate/continue, context gauge + summary fold, attachments, mic + auto-speak. | `/api/run` (POST, streamed SSE via `lib/chat.streamRun`), `/api/run/steer`, `/api/cancel_run`, `/api/chat/summarize`, `/api/config`, `/api/memory/forget`, `/api/catalog`, `/api/prompts`, `/api/suggestions`, `/api/routing`, `/api/execution_profile_check`, `/api/inbox` + `/api/artifacts` + `/api/send` (ChannelSessions), `/api/skills` + `/api/memory` + `/api/runs` (AttachPicker), `/api/transcribe`, `/api/tts`; SSE |
| Talk › Voice | `voice` | `features/voice/components/Voice.tsx` (+ `VoiceSetup.tsx`) | Hands-free voice mode: orb state machine (wake word → listen/VAD → transcribe → run → streaming TTS, barge-in), agent picker, inline STT/TTS provider setup (7 `AGEZT_STT_*`/`AGEZT_TTS_*` fields). | `/api/agents`, `/api/voice/status`, `/api/transcribe`, `/api/tts`, `/api/run`, `/api/config/values`, `/api/config/schema`, `/api/config/set` |
| Observe › Monitor | `mission` | `features/observe/components/MissionControl.tsx` (default export) — **V2: `components/v2/observe/monitor.tsx`** | "System right now": live event tail, events/sec + token throughput, spend today, attention items, recent runs. | `/api/runs`, `/api/agents`, `/api/approvals`, `/api/status`, `/api/spend/today`, `/api/attention`; SSE |
| Observe › Monitor | `feed` | `components/EventFeed.tsx` — **V2: `components/v2/observe/live-stream.tsx`** | Live Stream: the journal firehose colour-coded by category (`lib/eventmeta`), filter by category/text/correlation, pause, expand payload. | SSE only |
| Observe › Timeline | `timeline` | `components/v2/observe/timeline.tsx` (**V2-only**, new in V2-3b) | The same events read as a story: grouped into runs by `correlation_id`, each run named after its intent, every event summarised ("completed — done", "file.write needs approval"). Filtering by phase; focusing a run reads that run's full arc from the journal. | `/api/runs` (the run names), `/api/journal` (the focused run's arc); SSE |
| Observe › Runs | `runs` | `features/runs/components/Runs.tsx` (+ `components/RunDetail.tsx`, `FlightRecorder`, `DelegationGraph`) — **V2: `components/v2/observe/runs.tsx` + `components/v2/observe/run-detail.tsx`** | Cursor-paged run history with bucket filters, live phase per running run, expandable run detail (tool calls with policy verdicts, steer/pause/step/resume, rollback drawer, replay). Polls 10 s. **V2**: a TABLE (status, intent, live phase, duration, when) whose rows LINK to `#runs/<correlation_id>` — a page with the summary, the phases, the tool calls and their verdicts, the steer controls and the rollback, read from the journal and folded with the live events. | `/api/runs` (`useRunsPager` / `useCursorPager`, page size 50), `/api/cancel_run`, `/api/run/steer`, `/api/run/resume`, `/api/run/pause`, `/api/run/step`, `/api/rollback/checkpoints`, `/api/rollback/apply`, `/api/journal`; SSE |
| Automate › Workflows | `workflows` | `features/workflows/components/Workflows.tsx` → `page.tsx` (+ `lib/workflows.ts`, `lib/workflownav.ts`) — **V2 list: `components/v2/automate/workflows.tsx`** | Workflow list + React Flow DAG editor (node panels, per-node test, retry/timeout settings, templates), AI copilot draft/refine, runs drawer, enable/run/remove. **V2 (V2-3c-5)**: the LIST is a TABLE (status, workflow, trigger, size, last run, actions) with the counts on the filter chips (all · draft · scheduled · reactive · on demand); the shared derivations (the wire types, the chain kinds, the counts, the name rule) live in `lib/workflows.ts` so the V2 layer can reach them without importing a feature (R2). The table hands off to the still-legacy **graph** by ADDRESS — `#workflows/<name>` opens a graph, `#workflows/_new` asks for the create flow — so the graph has a URL, and the legacy canvas reads that same address. **V2 (V2-3c-6a)**: the panels AROUND the graph — the node configuration form, the copilot, the run history, the create flow — are written ONCE on the V2 primitives (`components/v2/automate/workflow-node-panel.tsx`, `workflow-copilot.tsx`, `workflow-runs.tsx`, `workflow-create.tsx`; Radix `Dialog` for the copilot and the create flow, Radix `Select` for a choice, Radix `Switch` for a boolean, Radix `Accordion` for the last-run card, a `Field` for every input) and rendered by the legacy page — so the hand-rolled `WorkflowModal` and the `role="group"` + `aria-pressed` option row are gone from the tree. The node catalogue moved with them (`components/v2/automate/workflow-nodes.tsx`) and gave the node types four **tones** instead of fourteen raw hues, which paid the last twelve raw colour literals of the feature. The shared derivations (the field table, the reliability rules, the node summary, the run fold) live in `lib/workflowcanvas.ts` (R2). **V2 (V2-3c-6b)**: the **graph** moved with them — the React Flow host, the node view and the palette are in `components/v2/automate/workflow-graph.tsx`, and the editor around them (the live arc, the save and run paths, the toolbar) in `components/v2/automate/workflow-canvas.tsx`. `toFlow`/`fromFlow` moved with the graph (they speak React Flow's shapes); the one piece of it that is **not** React Flow's — the ports a node declares — moved up to `lib/workflowcanvas.ts` as `workflowNodePorts`, next to `workflowDraft` (the new workflow's starting graph). **There is now ONE canvas**: the legacy page renders it, and the V2 table reads the address itself (`#workflows` → the table, `#workflows/<name>` → the canvas, `#workflows/_new` → the create flow), so the `App` keeps no workflow address of its own. | `/api/workflows`, `/api/workflows/show`, `/api/workflows/save`, `/api/workflows/run`, `/api/workflows/runs`, `/api/workflows/test_node`, `/api/workflows/enable`, `/api/workflows/remove`, `/api/workflows/templates`, `/api/workflows/draft`, `/api/workflows/refine` |
| Automate › Triggers | `schedules` | `features/schedules/components/Schedules.tsx` → `page.tsx` (+ `lib/schedules.ts`) — **V2: `components/v2/automate/schedules.tsx` + `components/v2/automate/schedule-form.tsx`** | Typed cron jobs (interval/daily/once/window/continuous) with next fire, targets (agent/workflow/tool/system task), attention reasons, dry-run forecast, fire history. **V2**: a TABLE (status, schedule, cadence, target, next fire, last, actions) with the counts on the filter chips and the attention reasons in words. The create/edit **form** (V2-3c-2) is written ONCE on the V2 primitives (Radix `Dialog`, `Select`, `ToggleGroup`, `Field`) and opened by BOTH the V2 table and the legacy page — the legacy page keeps its own list and no longer hand-rolls a dialog, which is what paid its `ds.v2` ledger entry. The shared derivations live in `lib/schedules.ts` (V2-3c-1) so the V2 layer can reach them without importing a feature (R2). | `/api/schedules`, `/api/schedule/add`, `/api/schedule/edit`, `/api/schedule/enable`, `/api/schedule/run`, `/api/schedule/remove`, `/api/schedule/test`, `/api/schedule/system_tasks`, `/api/schedule/fires` (pager), `/api/agents`, `/api/workflows`, `/api/tools_catalog` |
| Automate › Triggers | `standing` | `features/standing/components/Standing.tsx` → `page.tsx` (+ `lib/standing.ts`) — **V2: `components/v2/automate/standing.tsx` + `components/v2/automate/standing-form.tsx`** | Standing orders (cron or journal-subject wake rules): create/edit/enable/fire/remove, "why did it fire", attention/resume issues. **V2**: a TABLE (status, order, wake rule, autonomy, runs as, attention, actions) with the counts on the filter chips; the order's life story and its stored fields live under ONE row expansion. The create/edit **form** (V2-3c-3) is written ONCE on the V2 primitives (Radix `Dialog`, `Select`, `ToggleGroup`, `Field`) and opened by BOTH the V2 table and the legacy page — the two legacy forms became one, the legacy page no longer hand-rolls a dialog (which paid its `ds.v2` ledger entry), and the shared derivations live in `lib/standing.ts` so the V2 layer can reach them without importing a feature (R2). | `/api/standing`, `/api/standing/add`, `/api/standing/edit`, `/api/standing/enable`, `/api/standing/fire`, `/api/standing/remove`, `/api/standing/why`, `/api/agents` |
| Automate › Autonomy | `autonomy` | `features/autonomy/components/Autonomy.tsx` (+ `lib/autonomy.ts`, `components/DoctorIncidentTrees.tsx`) — **V2: `components/v2/automate/autonomy.tsx` + `components/v2/automate/pulse.tsx`** | Timeline of everything the daemon did on its own (bursts folded), Pulse control (beat now, cadence, proactivity dial, quiet hours, watch/unwatch, probe, pause/resume, flush), doctor incident trees → `#incident/<id>`. **V2**: a TABLE (category, event, detail, when, lineage, actions) with the counts on the filter chips and the legacy burst folding kept exactly. The **pulse console** (V2-3c-4) is written ONCE on the V2 primitives (three Radix `Dialog`s for the disk watch, the command probe and quiet hours; Radix `ToggleGroup`s for the dial and the cadence; a `Field` for every input) and rendered by BOTH the V2 surface and the legacy page — so the legacy page no longer hand-rolls a dialog (which paid its `ds.v2` ledger entry), and the shared derivations (the category icons and tones, the counts, the dial's fallback, the cadence label, the quiet window) live in `lib/autonomy.ts` so the V2 layer can reach them without importing a feature (R2). | `/api/autonomy`, `/api/pulse`, `/api/pulse/{resume,pause,beat,cadence,dial,flush,watch,unwatch,probe,quiet}`; SSE |
| Govern › Approvals | `approvals` | `features/govern/components/Approvals.tsx` (default export) — **V2: `components/v2/govern/approvals.tsx`** | Full-page HITL queue (long form of the header bell) with filters/history; approve/deny. Polls 15 s. **V2 (V2-3d-1)**: TWO TABLES — what is waiting (request · who · run · effect · asked · expires · actions) with the **whole** decision context under ONE row expansion (the confirmation prompt, confidence, ambiguity, regret axes, canonical intent, the costly reading, predicted effects, affected resources, rollback notes, verbatim input — the legacy page showed four of the nineteen fields the daemon sends), and what was already decided. The history is **paged** (`useCursorPager`, 50 rows — the daemon's default page is 20 and the legacy page asked for no limit and ignored `next_cursor`) and a **timed-out** verdict has a bucket of its own (the daemon journals `granted`, `denied` **and** `timeout`; the legacy filter had none, so a request nobody answered was invisible and, when drawn, read as a denial). The shared derivations (`approvalLabel`, `approvalToolLine`, `approvalHistoryLabel`, the tones, the counts, the seconds→milliseconds clock) and the queue reader (`useApprovalsQueue`) live in `src/lib/approvals.ts` so the V2 layer can reach them without importing a feature (R2). | `/api/approvals`, `/api/approvals_log` (`limit` + `cursor`), `/api/decide`; SSE |
| Govern › Policy | `policy` | `features/policy/components/Policy.tsx` → `page.tsx` — **V2: `components/v2/govern/policy.tsx` + `components/v2/govern/policy-dialogs.tsx`** | "Capability policy": per-capability Edict trust level (allow/ask/deny), mode, hard-deny rules, test-a-decision form, secret-redaction tester, policy decision log. **V2 (V2-3d-2)**: the row opens with a **posture sentence** — the level most capabilities sit at, and the ones that break it — over a table of the exceptions and a fold of the majority; the hard-deny list is a **table** whose remove control is drawn only for a rule this console added, and a rule it may not remove says **why** (`shipped by the daemon`) in the cell where the button would be, instead of drawing a silent gap; and the decision log is **paged** on `/api/policy_log`'s `next_cursor` (the legacy page asked for 40 rows and ignored the cursor) with every row opening the run it came from through its `correlation_id`. The five forms — ask mode, a capability's trust level, a new deny rule, a dry-run decision and the redaction probe — are written **once** in `components/v2/govern/policy-dialogs.tsx` on Radix `Dialog` and opened by BOTH the V2 surface and the legacy page, so the legacy page's hand-rolled `role="dialog"` modal is gone and its `ds.v2` ledger entry dropped. The rules (the trust ladder, the ask modes, `policyPosture`, the three verdicts, the deny-rule spec and the shared `usePolicyShow` reader) live in `src/lib/policy.ts` so the V2 layer can reach them without importing a feature (R2). | `/api/policy`, `/api/edict_show`, `/api/edict/set_mode`, `/api/edict/set_level`, `/api/edict/deny_add`, `/api/edict/deny_rm`, `/api/edict/test`, `/api/redact/test`, `/api/policy_log` (`limit` + `cursor`) |
| Govern › Oversight | `overseer` | `features/overseer/components/Overseer.tsx` — **V2: `components/v2/govern/oversight.tsx`** | Supervisory dashboard: what is running (live run context), roster fleet (windowed 60), who needs help (board help requests); retire/revive/enable. Polls 15 s. **V2 (V2-3d-3)**: FOUR TABLES — the calls for help nobody has answered (from · to · topic · what they need · waiting, with a broadcast call read as `everyone`), the runs in flight (run · agent · doing · tool · model · when, each row opening its run and marking a sub-agent), the roster (agent · model · task type · state · actions) with the counts on the filter chips, and the recent activity. Three things the legacy panels got wrong are fixed with it: the fleet counters **excluded** retired agents, so "3 / 3" said nothing about the graveyard — the V2 tiles count the graveyard **beside** the live roster, and a retired agent carries the daemon's own `retired_reason`; the retire control was **disabled** for one agent with no explanation — the cell where the button would be now says what is true (`the roster root`, with the reason in its title); and a read that failed rendered as an **empty list** — each section reports its own failure and offers the retry, so a dead `/api/board/help` can no longer read as "nobody needs help". The roster is still read in one bounded page, and a roster bigger than that page is now **said** rather than silently truncated. The rules (`overseerShouldRefresh`, `useOverseerReload`, `oversightEventLine`, `oversightActiveRuns`, `oversightAgentState`, `oversightRoster`, `oversightRecentEvents`, `oversightRetirable`, `oversightRetireConfirm`, `oversightRetireReport`, `oversightReviveReport`, `oversightRunView`) live in `src/lib/oversight.ts` so the V2 layer can reach them without importing a feature (R2) — and the legacy page reads the same copy, so the two surfaces send the SAME retirement confirmation and print the SAME event line. | `/api/runs`, `/api/agents`, `/api/board/help`, `/api/agents/enable`, `/api/agents/retire`, `/api/agents/revive`; SSE |
| Govern › Oversight | `council` | `features/council/components/Council.tsx` — **V2: `components/v2/govern/council.tsx` + `council-seats.tsx` + `council-live.tsx`** (+ `src/lib/council.ts`, `src/lib/councilStore.ts`) | Council of Elders: members, ask a question, watch opinions per round + chair consensus live (store survives navigation). **V2 (V2-3d-4)**: the question and its round count, the seats at the table with the shared seat editor (a Radix dialog), the live deliberation — each seat's state in the round it is in, the research brief the panel was grounded in, the verdict and the dissent — and the past convenings replayed on click; a read that failed says so instead of drawing an empty table. The rules and the store moved UP to `src/lib/council.ts` / `src/lib/councilStore.ts` (R2, and the `@pin` path moved with them), so the legacy page draws the SAME editor and the SAME deliberation and offers the SAME round counts. | `/api/council/members`, `/api/council/set`, `/api/council/ask`, `/api/journal`; SSE (`council.*` folded at App level) |
| Agents › Agents | `agents` | `features/agents/components/Agents.tsx` (+ `components/Fleet.tsx`, `lib/fleet.ts`) — **V2: `components/v2/fleet/directory.tsx` + `components/v2/fleet/use-directory.ts`** | Unified census of every durable agent/automation (roster, standing, schedules, workflows, system engines) as FleetCards with trigger chips; Live tab = run monitor. Polls 6 s. **V2 (V2-3e-5)**: six tiles (everything · roster · running · armed · needs repair · inactive) above ONE TABLE of every entity (agent/automation · state · triggers · model · next/last · issues · actions), with the entity's own details in the expanding row and its own quick actions inside them, a 60-row window that says how many rows it hid, and a roster pager that reports a page that failed. Two defects in the legacy reading stop here: a failed catalogue read drew a fleet with no workflows in it — indistinguishable from a fleet that has none — and a failed roster read drew "No agents yet" instead of an error; every read now carries its own failure and the census is not drawn until the catalogue read has answered, because `buildFleet` always adds the three system engines and "is the fleet empty?" was never the right thing to gate a loading state on. The rules (`FLEET_RUN_LIMIT`, `FLEET_ROW_WINDOW`, `FLEET_ROSTER_PAGE_SIZE`, `FLEET_KIND_LABEL`, `FLEET_STATE_LABEL`, `FLEET_FILTER_LABELS`, `fleetEntityCanAct`, `wakeStateDescriptor`, the three ops passports) live in `src/lib/fleet.ts` so the V2 layer can reach them without importing a feature (R2), and the legacy card imports the same copy. The **Live tab is not moved** — the Runs row already answers "what is executing now" — and `nav.tsx` is untouched, so `agents` and `roster` stay two nav rows. | `/api/agents` (`useAgentsPager`), `/api/runs`, `/api/standing`, `/api/schedules`, `/api/workflows`, `/api/pulse`, `/api/agents/wake`, `/api/agents/enable`; SSE |
| Agents › Roster | `roster` | `features/agents/components/Roster.tsx` (+ `roster/*`) — **V2: `components/v2/fleet/roster.tsx` + `components/v2/fleet/use-roster.ts` + the shared `components/v2/fleet/roster-dialogs.tsx` + the shared `components/v2/fleet/roster-form.tsx`** | Agent identities: create/edit (soul, model/@chain, fallbacks, budget, trust), guardians + noise policy, graveyard, retire/revive/remove with cascade impact preview, wake/repair. Polls 8 s with AbortController. **V2 (V2-3e-6a)**: the identities as ONE TABLE (identity · state · bound to · needs attention · actions) with the buckets as the filter row, the identity's own configuration and its soul in the expanding row, the guardian-noise roll-up and the graveyard band above it, and the nine writes. The two confirmations — retire, and remove with its cascade — are ONE Radix implementation **both shells open**, so the legacy page's hand-rolled `role="dialog"` panels are gone and its `ds.v2` ledger entry dropped. Two defects in the legacy reading stop here: a failed `/api/skills`, `/api/board` or `/api/schedules` was answered with an empty list, so a daemon that could not answer the board drew a roster with an empty inbox, and those three reads had no client-side cap at all while sharing one signal the next poll aborted — so a read that never answered cancelled itself every eight seconds and the page never painted; every read now carries its own failure **and** its own timeout, and a failed read leaves the number it fed alone. **V2-3e-6b moves the create/edit form**: `components/v2/fleet/roster-form.tsx` is ONE Radix `Dialog` on the V2 primitives that BOTH shells open, so the V2 row has "New agent" and an "Edit" on every row and `features/agents/components/roster/form.tsx` is deleted — the two legacy components that built the same thirty-field payload argument twice, the three derivations computed once for the preview and once again for the payload, and the hand-rolled `RosterModal` overlay (no `role="dialog"`, so no focus trap, no Escape, no scroll lock, no focus restore, no portal). The rules live in `src/lib/rosterform.ts` (R2): `rosterFormInput` is the one draft → argument mapping both shells save through, and the lifecycle answer is named as the daemon's own `AgentLifecycle`. The task contract the operator is about to agree to is drawn OUTSIDE every fold — the legacy form hid it inside "Tools, tasks & overrides", behind a disclosure the operator had no reason to open — and only the two genuinely optional policy groups fold, with a closed fold not in the DOM at all. The shared model picker takes an ADDITIVE `allowChains`, off by default, so a `@chain` model can be chosen here while neither the composer nor the Council's seat editor changes; a chain carries its own ladder, so the per-agent fallback field is hidden rather than offering a value the daemon ignores. The inline activity panel is still not moved (a row opens the identity page). The rules (`ROSTER_ROW_WINDOW`, `rosterFilterBuckets`, `filterAgentRoster`, `sharedGuardianNoise`, `sharedSystemPolicy`, `rosterGraveyardAgents`, `agentImpactInput`, `agentRemovalDefaultCascade`, `agentRemovalToggleItems`) live in `src/lib/roster*.ts` so the V2 layer can reach them without importing a feature (R2), and the legacy page reads the same copy; the FORM's rules (`profileFields`, `agentFormDraft`, `rosterFormInput`, `rosterDraftLifecycle`, `rosterDraftTasklist`, `rosterFormCounts`) live in `src/lib/rosterform.ts` and are one copy for both shells. | `/api/agents`, `/api/agents/add`, `/api/agents/edit`, `/api/agents/impact`, `/api/agents/retire`, `/api/agents/revive`, `/api/agents/enable`, `/api/agents/wake`, `/api/agents/repair`, `/api/agents/remove`, `/api/agents/capabilities`, `/api/skills`, `/api/board`, `/api/schedules`, `/api/schedule/enable`, `/api/catalog` + `/api/chains` (the form's model picker, read when it opens) |
| Agents › Skills | `skills` | `features/skills/components/Skills.tsx` → `page.tsx` — **V2: `components/v2/fleet/skills.tsx` + the shared `components/v2/fleet/skills-dialogs.tsx` + the shared `components/v2/fleet/use-skills.ts`** | Learned procedures/bundles: hygiene, quarantine/promote/archive/share/revert, import, author form, diff vs parent. **V2 (V2-3e-3)**: a census in six tiles (skills · active · shadow · draft · quarantined · idle) above a TABLE of the skills (skill · status · owner · triggers · usage · risk) whose row opens its own details — the stored fields, the scanner's findings, the diff against the parent, the procedure body and the six actions. The Forge Workshop queue and the idle list are sections of their own above the table, and every window that truncates **says what it hid** (proposals, finding codes, triggers, diff lines). A skill the daemon sent without a status is no longer counted as a draft, and a status this console does not know is **named** rather than dropped, so the legacy bar's segments still add up. The author/revise form is ONE Radix dialog both shells open — the four folds inside a dialog that was already the fold are gone, which paid the page's `ds.v2` ledger entry. The rules and the types moved UP to `lib/skills.ts` (R2), and the reading, the writes, the busy set and the per-library scan/diff memo are ONE data machine both shells read through. | `/api/skills`, `/api/skills/hygiene`, `/api/skill/{quarantine,promote,archive,share,revert,import}` |
| Agents › Capabilities | `market` | `features/market/components/Market.tsx` → `page.tsx` — **V2: `components/v2/fleet/market.tsx` + the shared `components/v2/fleet/market-dialogs.tsx`** | Capability packs: browse, sources add/remove, sync, pre-install vet report, streamed install/uninstall. **V2 (V2-3e-2a)**: a census in four tiles (packs · installed · signed · updates waiting) above a TABLE of the packs (pack · category · contents · installs · actions), one filter row (search, a Radix `Select` for the order, category chips, an installed-only switch), a 60-row window with a real *Load 60 more packs*, and the streamed progress under the row it belongs to. The rules (the filters, the three orders, the trust sentence, the vet tone, the README, every toast and both confirmations) moved UP to `lib/market.ts` (R2) and `features/market/lib/` is deleted, so the V2 layer reaches them without importing a feature. The legacy page's hand-rolled `MarketModal` and `PackDetailModal` are deleted: BOTH surfaces now render the same two Radix dialogs, which is what paid the page's `ds.v2` ledger entry. | `/api/market`, `/api/market/show`, `/api/market/sources`, `/api/market/source/add`, `/api/market/source/remove`, `/api/market/sync`, `/api/market/install`, `/api/market/uninstall` |
| Agents › Capabilities | `execution-profiles` | `features/execution-profiles/components/ExecutionProfiles.tsx` → `page.tsx` — **V2: `components/v2/fleet/execution-profiles.tsx` + the shared `components/v2/fleet/execution-profile-dialogs.tsx` + the shared `components/v2/fleet/use-execution-profile-config.ts`** | Shell/interpreter execution profiles: inventory, health checks, policy/back-end config values. Polls 10 s. **V2 (V2-3e-2b)**: a census in six tiles (profiles · routed · selectable · supported · warnings · failures) above a TABLE of the profiles (profile · status · isolation · routing · checks) whose row opens its own details and its own checks, and a health section that leads with the problems and folds everything that passed behind one line. The run policy and the 37-field backend configuration are **two shared Radix dialogs** that BOTH surfaces open, so the legacy page no longer carries a form at all; the rules and the types moved UP to `lib/executionprofiles.ts` (R2) and `features/execution-profiles/components/types.ts` is deleted, with the two `@pin` lines in `payloadtypes.ratchet.test.ts` moved in the same slice. The reading, the drafts, the poll and the two saves are ONE data machine both shells read through, and a fresh read merges **per field** — a Save only ever offers to write what the operator changed. | `/api/execution_profiles`, `/api/execution_profile_check`, `/api/config/values`, `/api/config/set` |
| Agents › Sandbox | `sandbox` | `features/sandbox/components/Sandbox.tsx` | Code-exec projects agents built (windowed 60), file previews, delete; warden execution log + netguard block log. Polls 8 s. | `/api/sandbox`, `/api/sandbox/delete`, `/api/sandbox_file`, `/api/warden_log` + `/api/netguard_log` (pagers) |
| Knowledge › Memory | `memory` | `features/memory/components/Memory.tsx` → `page.tsx` (+ `lib/memory.ts`, shared `components/v2/knowledge/memory-dialogs.tsx`) — **V2: `components/v2/knowledge/memory.tsx`** | Memory records (cursor-paged, multi-select bulk forget), teach/revise facts, prune/tidy/clean, promote to shared, supersede, audit, operator profile rebuild, memory op log. **V2 (V2-3f-5)**: the same contract on the V2 layer — the cursor pager's pages with a search and scope `FilterChips` over what is loaded, the Operator Profile card with Rebuild, the four Hygiene `StatTile`s (hidden for a brand-new brain), a type breakdown, select-all and the bulk-forget toolbar, per-record promote/revise/forget actions with the shared confirm/toast sentences, the write history on V2 primitives (the `/api/memory_log` cursor pager), `LoadingState` / `EmptyState` / `ErrorState` with a retry, and the teach/revise dialogs written ONCE as Radix dialogs in `components/v2/knowledge/memory-dialogs.tsx` and opened by BOTH shells. The rules moved UP to `src/lib/memory.ts` (R2) and the legacy page reads the same copy. | `/api/memory` (`useMemoryPager`), `/api/memory/{add,audit,forget,prune,tidy,clean,promote,bulk_forget,supersede}`, `/api/profile/rebuild`, `/api/memory_log` (pager) |
| Knowledge › World | `world` | `features/world/components/World.tsx` → `page.tsx` (+ `components/WorldGraph.tsx`) — **V2: `components/v2/knowledge/world.tsx`** | World-model entities and relations (table + React Flow graph), add/edit/relate/forget, world op log. **V2 (V2-3f-2)**: the same contract on the V2 layer — a `Page` with the entity and relation `Table`s (captions and real headers), a kind `Breakdown` as FilterChips (only when more than one kind is present), a search box past four entities with a shown/total count, a 60-row window with Load-more, the operations log on the **real** daemon fields (`op` / `what` / `label` / `ts_unix_ms`) over the cursor pager, `LoadingState` and `ErrorState` with a retry for the `/api/world` read, and the three write forms (`WorldAddDialog`, `WorldRelateDialog`, `WorldEditDialog`) written ONCE as Radix dialogs in `components/v2/knowledge/world-dialogs.tsx` and opened by BOTH shells. The rules and the wire views moved UP to `src/lib/world.ts` (R2); the legacy `WorldModal` and `WorldChipPicker` are gone and the legacy page reads the same copy. | `/api/world`, `/api/world/{add,relate,forget,edit}`, `/api/world_log` (pager) |
| Knowledge › Data & Files | `data` | `features/data/components/Data.tsx` → `page.tsx` — **V2: `components/v2/knowledge/data.tsx` + the shared `components/v2/knowledge/data-dialogs.tsx`** | Data Lake collections and records (windowed 60), insert/update/delete, per-agent attribution filter. **V2 (V2-3f-3)**: the same contract on the V2 layer — a `Page` with a collection rail of real buttons (the active one marked with `aria-current`), a records `Table` with a caption and real headers for the default view, the seven bespoke views (expense · tasks · calendar · habits · notes · bookmarks · contacts) on V2 primitives, a debounced search, the writer `FilterChips` over per-agent attribution, a 60-row window with *Load N more records* / *— end of records —*, `LoadingState` / `EmptyState` / `ErrorState` with a retry for both reads (a failed refresh reported beside the loaded collections), and the record editor written ONCE as a Radix dialog in `components/v2/knowledge/data-dialogs.tsx` and opened by BOTH shells. The rules and the wire views moved UP to `src/lib/data.ts` (R2), the date keys to `src/lib/datalakedate.ts` (moved out of `features/data/lib/`, which is gone), and the legacy hand-rolled `role="dialog"` `RecordEditor` is gone. | `/api/data/collections`, `/api/data/records`, `/api/data/insert`, `/api/data/update`, `/api/data/delete` |
| Knowledge › Data & Files | `artifacts` | `features/artifacts/components/Artifacts.tsx` → `page.tsx` (+ `lib/artifacts.ts`, `components/FileManagerWorkspace.tsx` barrel) — **V2: `components/v2/knowledge/artifacts.tsx` + the shared `artifacts-viewer.tsx` and `artifacts-workspace.tsx`** | Artifact gallery by category (images/svg/html/markdown/json/code/pdf/text/other) with previews, download, delete, collect (disk reclaim); "workspace" mode = 3-pane file manager (`#files?path=` alias). **V2 (V2-3f-4)**: the same contract on the V2 layer — a `Page` with a `ToggleGroup` for the two modes (gallery / file manager), a `FilterChips` row with live counts, a search over name/caption/source/sender, the run-outputs toggle naming the hidden count (`Show/Hide run outputs (N)`), a 60-card window with *Load N more artifacts* / *— end of artifacts —*, `LoadingState` / `EmptyState` (both only-run-outputs variants included) / `ErrorState` with a retry, and the Collect flow (dry run → shared confirm → reap → toast → reload). The preview dialog is written ONCE as a Radix dialog in `components/v2/knowledge/artifacts-viewer.tsx` (metadata column, fullscreen, download, delete, sandboxed HTML iframe, pretty JSON, Markdown, Monaco, image/svg/pdf, the 2 MiB preview cap, the "open in file manager" jump for path-shaped refs) and the 3-pane file manager is written ONCE as `components/v2/knowledge/artifacts-workspace.tsx` (WAI-ARIA tree with roving tabindex, breadcrumb, scoped filter, detail pane with the pre- and post-flight cap), both opened by BOTH shells. The rules moved UP to `src/lib/artifacts.ts` (R2) — `CATEGORY_META`, `groupByCategory`, `matchesQuery`, `ARTIFACT_CARD_WINDOW`, `windowGroups`, `COLLECT_DAYS`, `fileManagerHash`, `looksLikePath`, `prettyJSON`, `tooLargeReason`, the shared confirm/toast sentences — and the legacy `FileManagerWorkspace.tsx` is now a re-export barrel. | `/api/artifacts`, `/api/artifact/raw`, `/api/artifact/collect`, `/api/artifact/delete`, `/api/files/tree`, `/api/files/raw` |
| Knowledge › Thinking Partners | `research` | `features/knowledge/components/Research.tsx` — **V2: `components/v2/knowledge/research.tsx`** | Single-shot multi-source research: sub-questions, sources, verified claims. **V2 (V2-3f-1)**: the same contract on the V2 layer — a `Page` with the "Thinking partner" badge, a `Form` whose controls are `Field`s (the three counts clamped by the shared `boundedCount`), a Radix `Checkbox` for Verify claims (the legacy native checkbox is gone from the V2 surface), `LoadingState` while the planner is in flight and `EmptyState` before the first answer, the answer drawn as sections with the supported/unsupported claim tint, the transcript disclosure and the last eight questions for replay. The rules and the response view moved UP to `src/lib/knowledge.ts` (R2); the legacy page reads the same copy. | `/api/research/ask` |
| Knowledge › Thinking Partners | `analyst` | `features/knowledge/components/Analyst.tsx` — **V2: `components/v2/knowledge/analyst.tsx`** | Read-only journal analytics: top kinds, actors, distributions. **V2 (V2-3f-1)**: the kind control is a Radix `Select` (the legacy `<select>` stays only on the legacy page, so the native-select count is unchanged), a failed read is the V2 `ErrorState` with a retry instead of a red banner over an empty table, the first load is `LoadingState`, the events are the one V2 `Table` with a caption and real headers, the kind badge speaks the shared `journalKindTone` NAME and the limit clamps through `boundedCount`. The rules moved UP to `src/lib/knowledge.ts` (R2). | `/api/journal?limit=…` |
| Knowledge › Thinking Partners | `reflect` | `features/knowledge/components/Reflect.tsx` — **V2: `components/v2/knowledge/reflect.tsx`** | Agent self-talk: memory writes/supersedes + journal grouped by subject, lessons/corrections highlighted. **V2 (V2-3f-1)**: each read reports its own failure on an `ErrorState` with a retry while the other half still draws (the legacy `error` state was dead — both reads were wrapped in `.catch`es), the four cards take an explicit empty flag instead of sniffing their own children, and the journal badge speaks the shared `journalKindTone` NAME; the rules moved UP to `src/lib/knowledge.ts` (R2) and the legacy page reads the same copy. | `/api/memory/audit?limit=120`, `/api/journal?limit=80` |
| Connect › Providers & Models | `models` | `features/models/components/Models.tsx` → `page.tsx` (+ `features/api-keys/*`) | Models & Keys: catalog per provider (models.dev sync), multi-key keyring per provider env (add/activate/remove, fingerprint only), ChatGPT subscription OAuth card. | `/api/catalog`, `/api/catalog/sync`, `/api/provider/keys`, `/api/provider/keys/{add,activate,remove}`, `/api/provider/oauth/{status,start,import,logout}` |
| Connect › Routing | `chains` | `features/workflows/components/Chains.tsx` (+ `lib/chains.ts`) | Named fallback ladders (`@name`), default chain, usage map (who references each chain, dangling refs), per-model health dots. | `/api/chains`, `/api/chains/set`, `/api/catalog` |
| Connect › Channels | `channels` | `features/channels/components/Channels.tsx` → `page.tsx` | ~27 comm channels with multi-account connect forms (fields/probes), channel OAuth, WhatsApp gateway QR, test send, webhook delivery log. | `/api/channels`, `/api/channel/account/set`, `/api/channel/account/remove`, `/api/channel/oauth/start`, `/api/channel/oauth/status`, `/api/whatsappgw/status`, `/api/whatsappgw/qr`, `/api/send`, `/api/webhook_log` (pager) |
| Connect › Integrations | `mcp` | `features/mcp/components/Mcp.tsx` → `page.tsx` | MCP servers (stdio + remote HTTP), curated preset catalog with categories/search, add/attach/detach/enable/remove. Polls 8 s. | `/api/mcp`, `/api/mcp/{add,attach,detach,enable,remove}` |
| Connect › Integrations | `acp` | `features/agents/components/ACPAgents.tsx` (+ `lib/acp.ts`) | Read-only discovery of installed ACP coding agents usable via the `acp_agent` tool. | `/api/acp/agents` |
| Connect › Integrations | `connections` | `features/connections/components/Connections.tsx` → `page.tsx` | "Am I connected": providers, channels, MCP servers, peer nodes; quick key add + provider connect/reload. | `/api/catalog`, `/api/channels`, `/api/mcp`, `/api/nodes`, `/api/provider/keys/add`, `/api/config/set`, `/api/provider/reload`, `/api/provider/connect` |
| Admin › Setup | `setup` | `features/setup/components/Setup.tsx` → `page.tsx` (+ `lib/setup.ts`) | First-run wizard (also auto-opened as an overlay until a provider is usable): pick provider, key/OAuth, models, fallback chain, task routing, optional channel. | `/api/catalog`, `/api/catalog/sync`, `/api/routing`, `/api/routing/set`, `/api/chains`, `/api/chains/set`, `/api/config/set`, `/api/provider/reload`, `/api/provider/keys/add`, `/api/channel/account/set` |
| Admin › Config Center | `configcenter` | `features/configcenter/components/ConfigCenter.tsx` → `page.tsx` (+ `components/ConfigInventory.tsx`) | Schema-driven grouped config editor with provenance, apply-mode/reload boundaries, per-agent skill config; raw "effective configuration" inventory folded under a Disclosure (`#config` alias). | `/api/config/schema`, `/api/config/values`, `/api/config/set`, `/api/configcenter/list`, `/api/configcenter/set`, `/api/configcenter/delete`, `/api/config` |
| Admin › Backups | `backup` | `features/admin/components/Backups.tsx` | Rollback checkpoints (taken before file-mutating ops), filter by run/kind, confirm-then-apply. | `/api/rollback/checkpoints`, `/api/rollback/apply` |

**Non-nav detail routes**

| Route | Component | Shows | Endpoints |
|---|---|---|---|
| `#agent/<slug>` | `features/agents/components/AgentPage.tsx` → `AgentDetail.tsx` (+ `agentdetail/*`) — **V2: `components/v2/fleet/agent-detail.tsx` + `components/v2/fleet/use-agent-detail.ts`** | Per-agent Command Center: glance MetricWidgets + 6 grouped tabs `overview · activity · wiring · mind · model · diag` (`PRIMARY_TABS` in `lib/agentdetailshared.ts`; Wiring = triggers+comms, Mind = soul+memory+skills+files, Diagnostics = diag+repair incl. Self-Repair/Iterate with Undo). Polls 6 s. **V2 (V2-3e-7b)**: the SHELL moved up to `components/v2/fleet/agent-detail.tsx` + `use-agent-detail.ts` — the identity header and its action rail, the glance layer (now the V2 `StatTile`, keeping the line under the number, the live dot and the sparkline the legacy `MetricWidget` carried), the model card, the Now panel, the six-tab strip, the fifteen reads, the live nudge, every derivation the badges fold from and the nine writes. The strip is a Radix `Tabs` root now, so the accessibility debt V2-3e-7a filed is paid: six `role="tab"` triggers, a `role="tabpanel"` per tab, `aria-controls`/`aria-labelledby` pairing, arrow keys, Home/End and roving focus, and a panel that is not open is not in the DOM. The six PANELS still live in `features/agents/components/agentdetail/` and arrive through a `renderPanel(tab, ctx)` slot — R2 forbids the V2 layer from importing a feature — so each one moves in its own slice (7c…7h). `#agent/<slug>` needed no change: `App.tsx` renders `AgentPage` for both consoles, and the adapter draws this shell, so both see the same one. **V2-3e-7c** closed the first of the six panel slots: the Model tab is `components/v2/fleet/agent-model-panel.tsx` (read-only — it explains the route and the routing and hands off), and the header model card is the one place a model is written. **V2-3e-7d** closed the second: the Overview tab is `components/v2/fleet/agent-overview-panel.tsx`, the chip it shares with the fleet card and the Wiring tab moved up to `components/ui/v2/trigger-chip.tsx`, and the nested-control debt V2-3e-7a filed against `agentdetail/Overview.tsx` — a `role="button"` span inside a `<button>`, twice — is PAID: the escalation and repair strips are containers with sibling controls, so `ds.v2.test.ts`'s interactive-role rule could finally name `button`. **V2-3e-7e** closed the third: the Mind tab is `components/v2/fleet/agent-mind-panel.tsx` with its three list files, the four widgets whose only caller it was moved up as its own components, `agentdetail/MindTab.tsx` · `MemoryTab.tsx` · `SkillsTab.tsx` · `FilesTab.tsx` · `tasks.tsx` are deleted, and the native `<select>` 7a filed against the tab is the shared Radix `Select` — so the app layer's native-select debt is 5, not 6. **V2-3e-7f** closed the fourth: the Wiring tab is `components/v2/fleet/agent-wiring-panel.tsx` + `agent-wiring-comms.tsx` + `agent-wiring-probes.tsx`, `agentdetail/TriggersTab.tsx` and `agentdetail/comms.tsx` are DELETED, and `OpenPanelTab` is down to two (`activity · diag`). **V2-3e-7g** closed the fifth: the Diagnostics tab is `components/v2/fleet/agent-diag-panel.tsx` + `agent-diag-capability.tsx`, `agentdetail/DiagTab.tsx` · `CapabilityPanel.tsx` · `capability.tsx` · `shared.tsx` are DELETED, and `OpenPanelTab` is down to one (`activity`). **V2-3e-7h** closed the sixth and LAST: the Activity tab is `components/v2/fleet/agent-activity-panel.tsx` (the summary band, the three views as one Radix `ViewTabs` root, the focused-run panel and the inline detail, the live log tail), `features/agents/components/AgentActivity.tsx` is DELETED, and `OpenPanelTab` and the shell's `renderPanel` slot are both GONE — all six panels are the shell's own imports — while the legacy adapter is a mount point for the one borrowed fold (`renderLifecycle`). | `/api/agents`, `/api/runs`, `/api/standing`, `/api/schedules`, `/api/workflows`, `/api/pulse`, `/api/memory`, `/api/skills`, `/api/policy`, `/api/policy_log`, `/api/tool_log`, `/api/approvals_log`, `/api/provider_log`, `/api/edict_show`, `/api/tools_catalog`, `/api/agents/{permissions,capabilities,edit,enable,retire,revive,remove,impact,wake,task,repair,repair_status,escalations,activity}`, `/api/board`, `/api/board/send`, `/api/board/ack`, `/api/routing`, `/api/routing/set`, `/api/reaper/scan`, `/api/standing/{add,fire,enable,remove,why}`, `/api/schedule/{run,enable,remove,test}`, `/api/memory/promote`, `/api/skill/files`, `/api/skill/share`, `/api/configcenter/access`, `/api/chains`, `/api/catalog`, `/api/run` (repair runs) |
| `#incident/<id>` | `features/incidents/components/IncidentPage.tsx` | Doctor/escalation incident tree: lineage, phases, resolution history, resolve via delegate or force-chain presets, notes, repair. | `/api/autonomy?limit=250`, `/api/journal?kind=info&limit=800`, `/api/agents`, `/api/agents/{escalations,enable,revive,resolve,retire,repair,wake}`, `/api/board/send`; SSE |

**Shell-level endpoints** (App + header widgets): `/api/version`, `/api/catalog` (first-run check), `/api/runs` + `/api/agents` (⌘K, refreshed on palette open), `/api/halt`, `/api/resume`, `/api/status` + `/api/budget` (Vitals, 5 s), `/api/approvals` + `/api/decide` (ApprovalsBellV2, 15 s), `/api/sse-token`, `/events`, `/api/authmeta`, `/api/login`, `/api/pulse` (JarvisPresenceCard), `/api/suggestions` (SuggestionsBar), `/api/config` (chat default model). ⌘K config export/import: `/api/persona`, `/api/prompts`, `/api/routing` + `/set` variants (`features/configcenter/lib/configbackup.ts`).

### 3.5 Command palette (⌘K / Ctrl+K)

- `components/CommandPalette.tsx` renders; `lib/commands.ts` ranks: exact label substring wins (`-1000 + index`), else subsequence fuzzy score over `label + group + keywords` (gap penalty); empty query returns input order. Grouped display with flat keyboard index (↑/↓/Enter/Esc).
- Items built in `App.tsx`: one per `NAV` view (group = section label, hint = row label when the row has >1 view, keywords = row label + `NavItem.keywords`), fixed actions (New chat, Halt all runs [confirm], Resume, Help for this page, Toggle theme, Toggle Advanced mode, Export/Import appearance, Export/Import configuration), "Open agent" (every roster profile from `/api/agents`, tagged guardian/retired), "Open run" (8 most recent `/api/runs` → `focusRun` + `runs`).
- **Keywords are mandatory**: `nav.test.ts` requires >2 non-label words per view and checks real operator queries ("api key"→models, "cron"→schedules, "deny"→policy, "disk"/"file manager"→artifacts, "webhook"→workflows, "tts"→voice, "guardian"→roster, "raw"→configcenter, "daemon"→runs).
- `?` (outside text inputs) toggles the help drawer; Ctrl+Shift+I toggles the Inspector.

### 3.6 Help drawer

`components/HelpDrawer.tsx` (right sheet; full width on phones, 30rem tablets, 40% desktop) renders `helpTopicFor(viewId)` from `app/help`. `HELP` = spread of six section files (`converse.ts`, `monitor.ts`, `agents.ts`, `automation.ts`, `knowledge.ts`, `system.ts`) of `HelpTopic{title,intro,sections[{heading,paragraphs?,items?[{term,desc}]}],tips?,related?[{id,label}]}`; `related` chips call `onNavigate`. Topic ids = every `NAV` id plus detail routes `agent` and `incident`; unknown ids get `FALLBACK_TOPIC`. App passes `viewId="agent"` while on `#agent/<slug>`.

---

## 4. Data layer

### 4.1 HTTP client (`src/app/api/client.ts` — GENERATED; `src/app/api/transport.ts` — hand-written; barrel `app/api/index.ts`)

**`client.ts` is generated** (`go run ./tools/openapi`) from the daemon's
operation registry and the console's route catalogue
(`kernel/contract/opapi/http.go`). Its path unions ARE the console's HTTP
surface, and the verb carries the route kind in its type, so a path the
console does not answer — or a route called with the wrong verb — does not
compile. `docs/openapi.json` is generated by the same command.

| Export | Behaviour |
|---|---|
| `ReadPath` / `ReadArgsPath` / `WritePath` / `JsonPath` / `StreamPath` | The catalogue's paths, one union per route kind (34 / 43 / 56 / 65 / 5). |
| `NativePath` | The console's own endpoints (login, files, voice, rollback, the event feed) — 15 paths that are not operation bindings. |
| `RuntimePath` | A path that arrives at runtime (a component handed the path as a prop). Branded, so a literal is always checked against the catalogue. |
| `getJSON<T>(path, params?, {signal?, timeoutMs?})` | GET. A parameterless read takes request options; a query route takes a query bag. Composes caller signal + optional timeout via `AbortSignal.any`; abort → `HTTPError(0, url, "request aborted[ (timeout)]")`. |
| `postJSON<T>(path, body, {signal?})` | POST JSON body — a body route. |
| `postAction<T>(path, params?)` | POST with query-string args, no body (the "allowlisted mutating command" shape used by forget/promote/decide/halt…). |
| `RequestOptions` | `{signal?, timeoutMs?}` — the per-call knobs. |

**`transport.ts` is hand-written** and holds only what is not part of the API
contract:

| Export | Behaviour |
|---|---|
| `readAndScrubToken()` | Reads + scrubs `?token=`; module constant `TOKEN` (memory only, never storage). |
| `authHeaders(h?)` | Adds `Authorization: Bearer <TOKEN>` when a token exists. Password-login sessions instead rely on the session cookie minted by `/api/login`. |
| `HTTPError{status,url}` | Thrown on `!res.ok`; message is the server's `{error}` field or `HTTP <status>`. |
| `eventsURLAsync()` | Fetches an ephemeral SSE token from `/api/sse-token` once (cached promise; on failure resets the cache and falls back to `TOKEN`), returns `/events?st=<token>`. EventSource cannot send headers, hence the separate short-lived token. |

Raw `fetch` is used only where streaming/binary is needed: `lib/chat.ts` (`/api/run` stream), `lib/files.ts` (`/api/files/raw` blob), `features/artifacts/*` (raw bytes), `src/lib/market.ts` (streamed install), `features/voice/lib/{voice,tts}.ts` (`/api/transcribe` upload, `/api/tts` audio), `components/FileMention.tsx`, `FileManagerWorkspace.tsx`.

**Auth / 401 handling**: there is **no global 401 interceptor**. `AuthGate` prevents the 401 storm up front by probing `/api/authmeta` (`{password_required, authed}`) and showing `Login` (`POST /api/login {password}` then re-probe; detects "strict mode" where a cookie alone still 401s and tells the user to open the tokened URL). A failing probe falls through to the app (never locks out an otherwise usable console). After that, each view surfaces errors through its own error state/toast; `HTTPError.status` lets callers branch (e.g. `lib/files.ts` treats 404 as "route absent → stub tree").

Query-string args reach the control plane as text; numeric query keys must be registered in `kernel/webui` `numericQueryArgs` (see 03) or the typed accessor 502s.

### 4.2 Live events (`src/app/events/events.tsx`)

- `EventsProvider` owns the **single `EventSource`** for the app (opened after `eventsURLAsync()` resolves; closed on unmount). Each message is JSON `AgentEvent{id?,seq?,ts_unix_ms?,subject?,actor?,kind?,correlation_id?,payload?}`; malformed frames are dropped.
- State: `events` ring buffer newest-first capped at `MAX_FEED = 300`; `connected` (onopen/onerror); `lastEventAt`. Listeners in a ref `Set` → `subscribe(fn)` is referentially stable (safe as an effect dependency) and returns an unsubscribe.
- `connectionState({connected,lastEventAt}, now)` → `live | stale | disconnected` with `STALE_MS = 15_000` ("connected but no event yet" counts as stale). `ConnectionChip` ticks locally so App doesn't re-render every second.
- Consumers: App (LLM-call counter for the Inspector badge, `ingestCouncilEvent`, `ingestConductorEvent`, alert counting), `GlobalActivityProvider`, `ChatProvider`, `AlertBell`, `NotifyToggle` (desktop notifications for approval/failure/halt/budget, live only — no backfill), `Inspector`, `FleetNowBar`, `EventFeed`, MissionControl, Runs, Overseer, Autonomy, Approvals, Agents/AgentDetail (`features/agents/lib/agentlive.ts` patches enabled/retired/status in place and decides when to reload: `doctor.auto_repair`, `roster.created/updated/removed`, `task.received/completed/failed`), IncidentPage, Council.
- The common view recipe is "subscribe → debounce → refetch the list endpoint" — `overseerShouldRefresh` + `useOverseerReload` in `lib/oversight.ts` are that recipe written once for the Overseer (V2-3d-3), and both its surfaces read it — plus an interval poll as a safety net (intervals: Vitals 5 s, Schedules 5 s/8 s, Agents/AgentPage/Autonomy 6 s, Roster/Standing/MCP/Sandbox 8 s, Runs/ExecutionProfiles/MissionControl 10 s, Approvals/ApprovalsBellV2/Overseer 15 s, Jarvis 10 s/30 s).

### 4.3 Global activity (`src/lib/globalActivity.tsx` + `src/lib/activity.ts`)

`GlobalActivityProvider` seeds `ActivityState` from `/api/runs` (`seedFromRuns`) so work that started before the tab opened is visible, then folds every SSE event (`foldActivityEvent`). Revision counters prevent a slow snapshot from clobbering newer live state; it re-seeds after every reconnect (drops runs whose terminal event was missed). `summarize()` → `{running, …}` feeds the header ActivityChip, Govern badge and FleetNowBar.

### 4.4 Chat engine (`src/lib/chatStore.tsx`, `lib/chat.ts`, `lib/conversations.ts`)

- `ChatProvider` lives **above** the router so a streaming reply survives navigation; `useChat()` exposes `ChatEngine` (`send`, `retry`, `continueRun`, `editAndResend`, `stop`, `newChat`, conversation select/remove/rename/pin, model/agent/executionProfile/persona, session-only grants `autoApproveForge` and `trustWebContent`, queue, steer).
- `streamRun(body, onFrame, signal)` POSTs `/api/run` `{intent, model?, history?, system?, agent?, execution_profile?, auto_approve_caps?, prompt_injection_trust?}` and parses the SSE body (`parseSSEChunk`); frames are forwarded agent events plus synthetic `open`/`error`/`done` envelopes, folded by `foldChatFrame` into a `ChatTurn` (timeline, tools, compaction, context).
- Stop = abort the fetch **and** `POST /api/cancel_run`; steer/BTW = `/api/run/steer`; long histories fold via `/api/chat/summarize` (`buildHistoryWithSummary`, `HISTORY_SUMMARY_KEEP`).
- Persistence: `localStorage["agezt.chat.store.v2"]` (migrates legacy `agezt.chat.thread.v1`).
- `MiniChat` (floating overlay, controlled by App) and the Chat view share this engine.

### 4.5 Pagination (`src/app/cursor-pager/cursorPager.ts`, `components/ui/load-more-footer.tsx`)

Owner law: no list fetches/renders unbounded.

- `useCursorPager<T>(path, itemsKey, idKey, limit=50, params?)` → `{paged, error, loading, loadMore, loadingMore, moreError, hasMore, reload}`. First page via `usePanel(path, {limit,…})`; `loadMore` re-requests with `cursor=<next_cursor>`, dedups by `idKey` (rows with a null id are kept, never collapsed — a fixed bug where `String(undefined)` made them duplicates).
- Wrappers: `useAgentsPager` (`/api/agents`, `profiles`, `slug`, 100), `useMemoryPager` (`/api/memory`, `records`, `id`, 100), `useWebhookLogPager` (`deliveries`), `useWardenLogPager` (`executions`), `useNetguardLogPager` (`blocks`), `useWorldLogPager`/`useMemoryLogPager` (`ops`) — all `seq`-keyed; `useScheduleFiresPager` (`/api/schedule/fires`, `fires`, `correlation_id`). Runs has its own `useRunsPager` in `Runs.tsx`.
- `LoadMoreFooter` renders "Load N more" / spinner / non-blocking error / "— end of <label> —". `LogHistoryPanel` standardises header + list + footer for the log pagers (used by Channels, Memory, Sandbox, World).
- **Client windowing** where the API has no cursor: `*_WINDOW = 60` constants (Agents cards, Roster cards, Artifacts, Data records, Market packs, Overseer fleet, Sandbox projects/files, Schedules rows, Skills, Standing, World rows, AgentDetail memory/skills tabs) and `WORKFLOW_WINDOW = 40`; header counts stay computed over the full list. The **V2 Overseer row does not window**: it reads one bounded page (200) and says so when the roster is bigger than the page it read (V2-3d-3).
- `usePanel(path, params)` (`lib/usePanel.ts`) is just mount-fetch + manual `reload` (no polling or auto retry, despite the cursorPager doc comment claiming "polling, auth, error retry, live-event reload").

### 4.6 Browser storage keys (all per-device)

`agezt-theme`, `agezt-accent-hue`, `agezt-console-name`, `agezt-advanced`, `agezt.notify.enabled`, `agezt.chat.store.v2` (+ legacy `agezt.chat.thread.v1`), `agezt.chat.autospeak`, `agezt.voice.wake`, `agezt.voice.agent`, `agezt.setup.skipped`. The console token is **never** stored.

---

## 5. Design system

### 5.1 Tokens (`src/index.css`, Tailwind v4)

- `@import "tailwindcss"` + React Flow CSS; `@source not` excludes tests and `e2e/` from class scanning; `@custom-variant dark (&:is(.dark *))` (dark = `.dark` class on `<html>`; `index.html` ships `class="dark"`).
- `:root` (light) and `.dark` define OKLCH tokens: `--background --foreground --card --panel --muted --border --accent(oklch(L C var(--accent-hue,255))) --accent-2(hue 305) --good(150) --warn(80) --bad(25)` and elevation `--elev-1/2/3`. Only the accent **hue** is user-tunable (`lib/accent.ts` writes `--accent-hue`); lightness/chroma stay per theme.
- `@theme inline` maps them to utilities: `bg-background … text-accent bg-accent2 text-good/warn/bad`, `shadow-e1/e2/e3`, `font-sans` (Inter Variable), `font-mono` (JetBrains Mono Variable), `font-display` (Space Grotesk Variable — all `h1–h6`), and a deliberately tight radius scale (2–4 px for every `rounded-*`).
- Utility classes: `.glass` (theme-aware translucent card), `.text-gradient`, `.glow-accent`, `.accent-rule`, `.gradient-rule`, `.card-lift`, `.focus-glow`, `.pill-soft`, `.skeleton` shimmer, motion keyframes (`view-enter`, `stagger-in`, `msg-in`, `work-pulse`, `toast-in`, `modal-in`, `help-drawer-in`, `nav-drawer-in`, `breathe`, `think-dot`, `now-in`) — all disabled under `prefers-reduced-motion`. Dark body gets an aurora `::before` backdrop.
- **Tone language** (`lib/tone.ts`): `Tone = good | warn | bad | accent | muted` (a meaning, not a colour) → `toneText/toneChip/toneBg/tonePlate/toneSurface/toneBorder/toneBar`, `toneForRate`, `toneForStatus`. Opacity scale: borders /30 /40 /60, tints /5 /10 /15 /20.

### 5.2 Theming and appearance

`lib/theme.ts` — module-level `current` + listener set + `useSyncExternalStore` so header toggle and ⌘K never desync; first run follows `prefers-color-scheme` (default dark), explicit toggles persist. Same pattern for `lib/advanced.ts` (`.advanced` class on `<html>`, calm by default), `lib/accent.ts` (`ACCENTS` presets), `lib/brand.ts` (console name → `document.title`). `lib/appearance.ts` bundles theme+accent+name for ⌘K export/import.

### 5.3 `components/ui/` primitives

| File | Exports | Contract |
|---|---|---|
| `page.tsx` | `Page`, `PageWidth`, `PageMode` | The scroll-safe scaffold: `mode="scroll"` (`min-h-full`, the app's single `<main overflow-auto>` scrolls) or `"fill"` (`h-full min-h-0`, inner panes scroll); `width` `readable`(max-w-5xl) / `wide`(110rem) / `full`; header drawn from `icon/title/description/actions` via `PageHeader`. |
| `page-header.tsx` | `PageHeader` | Gradient-ringed icon, display title, one-line description, actions slot. |
| `section-panel.tsx` | `SectionPanel` | One titled block: tone-tinted icon plate, title, one-line `status`, `actions`, body. Replaced 21 page-local `*Panel`s. |
| `disclosure.tsx` | `Disclosure`, `Advanced` | Progressive disclosure (grid 0fr↔1fr animation, aria-expanded/controls, children stay mounted). Its `Advanced` is a collapsed "Advanced" Disclosure preset. |
| `advanced.tsx` | `Advanced`, `Calm` | **Different** `Advanced`: renders children only when global Advanced mode is on (`Calm` = inverse). Only referenced by tests today. |
| `metric-widget.tsx` | `MetricWidget`, `MetricGrid`, `StatTile` | KPI tile (number, label, icon, pulse, sparkline) and the one compact stat tile. |
| `segmented.tsx` | `Segmented`, `ToggleChip`, `FilterToken` | Exclusive-choice pill row with radiogroup semantics + keyboard; toggle chip; filter token. |
| `tab-nav.tsx` | `TabNav`, `TabDef` | Radix Tabs with icon/label/count — switches **panels** (must be controlled; an uncontrolled version once rendered blank panels). |
| `load-more-footer.tsx` | `LoadMoreFooter` | See §4.5. |
| `feedback.tsx` | `UIProvider`, `useUI`, `ConfirmOptions`, `PromptOptions` | `toast(text, kind)`, `confirm(opts) → Promise<boolean>`, `prompt(opts) → Promise<string|null>`; replaces every `alert/confirm/prompt`. |
| `Modal.tsx` | `Modal`, `ModalProps` | Accessible modal: Esc, backdrop click, focus trap, restore focus. |
| `skeleton.tsx` | `Skeleton`, `SkeletonCard`, `SkeletonList`, `SkeletonGrid` | Content-shaped loading placeholders. |
| `empty.tsx` | `EmptyState` | Dashed friendly empty panel with hint/action. |
| `workspace.tsx` | `Workspace`, `WorkspaceColumn` | 3-pane shell (240/320/420 widths) for fill-mode management pages. |
| `card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardBody` | Lifted surface; `glass`, `interactive` variants. |
| `button.tsx` | `Button` (cva variants; `accent` = brand gradient) | |
| `badge.tsx` | `Badge`, `statusVariant` | Soft tinted status chip. |
| `input.tsx` | `Input` | Styled text input. |
| `tooltip.tsx` | `TooltipProvider` | Radix tooltip provider (App wraps once). |

Shared non-ui helpers views must reuse: `bytes()` / `money()` (microcents ÷ 1e9) / `pct()` / `fmtCount()` (`app/format`), `cn/clip/prettyJSON/fmtTime/fmtDateTime/fmtWhen/fmtAgo/fmtDue` (`app/utils`), `lib/tone`.

---

## 6. File-by-file reference (every non-test source file)

### 6.1 Root of `src/` and config

| File | What it does |
|---|---|
| `main.tsx` | Entry: imports fonts + `index.css`, applies theme/accent/title/advanced pre-paint, mounts the provider tree (§2). |
| `App.tsx` | App shell: hash router state (`active`, `agentSlug`, `incidentId`, `hashKey`), alias-resolving `setActive`, keyboard shortcuts (⌘K, `?`, Ctrl+Shift+I), ⌘K command list, first-run Setup overlay (`/api/catalog` + `anyCredentialed`, `agezt.setup.skipped`), alert/LLM counters, layout (§3.1), mobile drawer with focus trap, appearance/config import inputs. |
| `nav.tsx` | The IA: `NAV_GROUPS`, `ROWS`, `NAV`, `rowForView`, `groupForView`, `sectionForView`, `VIEW_ALIASES`, `viewFromHash`, `REMOVED_VIEW`, `REMOVED_VIEW_IDS`, lazy view bindings, exported lazy `Setup`/`AgentPage`/`IncidentPage`. |
| `index.css` | Tailwind v4 entry, design tokens, utilities, animations (§5.1). |
| `vite-env.d.ts` | Vite client types + `@fontsource-variable/inter` module declaration. |
| `@types/fontsource.d.ts` | Module declarations for the JetBrains Mono / Space Grotesk font packages. |
| `../index.html` | SPA shell (`<html class="dark">`, `#root`, module script). |
| `../vite.config.ts` | Plugins, `@` alias, dev proxy, build to `../kernel/webui/dist`, chunk groups. |
| `../vitest.config.ts` | Node env, `@` alias, `src/**/*.test.{ts,tsx}`. |
| `../vitest.voice-coverage.config.ts` | 100% coverage ratchet for voice/Jarvis (paths re-mapped after the feature-slice move; comment explains it silently enforced nothing before). |
| `../playwright.config.ts` | `testDir ./e2e`, 1 worker, chromium, retries 2 on CI, trace on first retry. |
| `../knip.json` | Entry list (main + every lazily imported view module). |
| `../tsconfig.json` | Strict, bundler resolution, `@/*` paths, includes `e2e`. |

### 6.2 `src/app/` — cross-cutting core (each subfolder has an `index.ts` barrel `export *`)

| File | What it does |
|---|---|
| `api/client.ts` | GENERATED HTTP client: the console's path surface and the verb each route takes (`go run ./tools/openapi`). |
| `api/transport.ts` | Token scrubbing, auth headers, `HTTPError`, SSE token (§4.1). |
| `api/index.ts` | Barrel. |
| `events/events.tsx` | `EventsProvider`, `useEvents`, `AgentEvent`, `connectionState`, `STALE_MS` (§4.2). |
| `events/index.ts` | Barrel. |
| `cursor-pager/cursorPager.ts` | `useCursorPager` + endpoint wrappers (§4.5). |
| `cursor-pager/index.ts` | Barrel. |
| `export/export.ts` | `conversationToMarkdown`, `slugify`, `downloadText` (Blob + object URL download). |
| `export/index.ts` | Barrel. |
| `format/format.ts` | `money`, `pct`, `fmtCount`, `byDescValue`, `bytes` (undefined → "—", 0 → "0 B"). |
| `format/index.ts` | Barrel. |
| `utils/utils.ts` | `cn`, `clip`, memoised `prettyJSON`, time formatters `fmtTime/fmtDateTime/fmtWhen/fmtAgo/fmtDue`. |
| `utils/index.ts` | Barrel. |
| `help/help.ts` | `HELP` aggregate, `FALLBACK_TOPIC`, `helpTopicFor`. |
| `help/types.ts` | `HelpTopic` (+ private `HelpItem`, `HelpSection`). |
| `help/converse.ts` | Topics: voice, jarvis, chat, artifacts, data. |
| `help/monitor.ts` | Topics: mission, autonomy, feed, runs. |
| `help/agents.ts` | Topics: agents, agent, roster, overseer, council, mcp, acp, sandbox. |
| `help/automation.ts` | Topics: workflows, schedules, standing. |
| `help/knowledge.ts` | Topics: memory, world, skills, research, analyst, reflect. |
| `help/system.ts` | Topics: setup, channels, market, skills (duplicate key — `System` spreads last and overrides `knowledge.ts`'s `skills`), backup, configcenter, connections, models, chains, approvals, policy, execution-profiles, incident. |
| `help/index.ts` | Barrel. |

### 6.3 `src/components/` — shared shell + cross-view components

| File | What it does |
|---|---|
| `AppNav.tsx` | `SectionNav` (rail + row list + build footer), `ViewTabs` (row facets as tablist), `Header` (header bar, halt/resume via `postAction`). |
| `CommandPalette.tsx` | ⌘K overlay UI (§3.5). |
| `HelpDrawer.tsx` | Page-aware help sheet (§3.6). |
| `Inspector.tsx` | Bottom debug dock: folds `llm.request/response/token`, `tool.invoked/result` and raw events into LLM-call, tool-trace and event tabs; `InspectorClosedBar`. |
| `MiniChat.tsx` | Floating chat panel bound to `ChatProvider`; controlled/uncontrolled modes. |
| `Vitals.tsx` | Monitoring strip polling `/api/status` + `/api/budget` every 5 s; chips deep-link (running→`activity` alias, schedules, skills, approvals). |
| `FleetNowBar.tsx` | Live-runs ticker: `liveRunsFromEvents`, `mergeLiveRunsWithActivity`, `fleetNowSummary`, activity sparkline buckets. |
| `ActivityChip.tsx` | Header "something is working" spinner + count → Overseer. |
| `ConnectionChip.tsx` | live/stale/disconnected chip with its own 1 s tick. |
| `AlertBell.tsx` | Counts warning/critical alerts (`lib/alerts.classifyAlert`) from SSE; click resets and sets `#alerts` (alias → runs). |
| `v2/govern/approvals-bell.tsx` | **V2-3d-1** — the pending-approval bell, on a Radix `Popover`; it replaced the hand-positioned `components/ApprovalsBell.tsx` (own outside-click listener, no `aria-haspopup`/`aria-expanded`, no Escape, no focus restore), which is **deleted** with the slice. Polls `/api/approvals` 15 s through the shared `useApprovalsQueue`, decides inline via `/api/decide`, opens on an EMPTY queue too (the legacy bell navigated instead of answering), and prints its failures instead of swallowing them. Rendered by **both** shells (`AppNav.tsx` and `v2/shell.tsx`) — one implementation, held by `ds.v2.test.ts`. `PendingApproval`/`approvalLabel` moved up to `src/lib/approvals.ts`. |
| `NotifyToggle.tsx` | Opt-in desktop notifications (`lib/notify`), `useDesktopNotifications`. |
| `ConsoleName.tsx` | Inline-renamable header title (`lib/brand`). |
| `ThemeToggle.tsx` / `AdvancedToggle.tsx` / `AccentPicker.tsx` | Appearance controls bound to `lib/theme` / `lib/advanced` / `lib/accent`. |
| `AgentAvatar.tsx` | Deterministic-hue monogram with live status halo. |
| `AgentPicker.tsx` | Chat's roster-agent selector (`/api/agents`); `agentDirectCallable`. |
| `ModelPicker.tsx` | Grouped/searchable model picker with pinned routing chain first and `@chain` options (`/api/chains`, `/api/catalog`). |
| `ModelChip.tsx` | `ModelChip` (model id or `@chain` with expanded tooltip), `HealthDot`. |
| `AttachPicker.tsx` | Composer paperclip modal: attach a skill/memory/run as context (`lib/attach`). |
| `SuggestionsBar.tsx` | Backend-provided prompt suggestions (`/api/suggestions`) with icon map. |
| `MicButton.tsx` | Record → `/api/transcribe` → composer text; graceful degradation. |
| `Markdown.tsx` | Renders `lib/markdown` AST as escaped React; file-mention chips; code via `MonacoView`. |
| `MonacoView.tsx` | Lazy `@monaco-editor/react` wrapper with eager `<pre data-testid="monaco-fallback">` until mount. |
| `DataView.tsx` | Shape-driven renderer for JSON/widget blocks (table/kv/list, raw fallback); `ToolOutput`. |
| `JsonView.tsx` | `JsonView`, `KeyValue`, `Muted`, `ErrorText`. |
| `Panel.tsx` | Fetch-and-render-prop shell (`Panel`, `Stats`, `Row`, `Count`); with `icon` it uses `Page`. |
| `ActionButton.tsx` | POST an allowlisted command then reload, with optional confirm and toasts. |
| `LogDetail.tsx` | Lazy "click for log" drill-down for `*_log` routes. |
| `LogHistoryPanel.tsx` | Cursor-paged log list + `LoadMoreFooter`. |
| `RunDetail.tsx` | Run detail cards: phase steps, `ToolCallRow` with policy verdict, `SteerControls` (steer/pause/step/resume/cancel), `RunRollbackDrawer`, `RunDetailLoader` (journal fetch + `lib/rundetail.deriveDetail`), `remoteArtifactsFromArc`. |
| `DelegationGraph.tsx` | React Flow tidy tree of a run's sub-agent delegation (`lib/delegation`). |
| `DoctorIncidentTrees.tsx` | Renders doctor incident trees (from `lib/autonomy`) with badges; opens incidents. |
| `EventFeed.tsx` | Live Stream view (§3.4). |
| `FileMention.tsx` | Chat file chip + `FileDetail` modal reading file bytes. |
| `ConfigInventory.tsx` | Read-only effective `AGEZT_*` values by area (`/api/config`), folded into Config Center. |
| `Sparkline.tsx` | Pure-SVG smoothed area/line (`sparkPaths`). |
| `AnimatedNumber.tsx` | Eased count-up (reduced-motion aware; initial render = target, rAF-driven afterwards — does not settle under jsdom). |
| `Widgets.tsx` | `BreakdownBar` SVG/CSS widget. |
| `WorldGraph.tsx` | Circle-layout React Flow graph of world entities/relations. |
| `ui/*` | See §5.3 (18 files: `Modal, badge, button, card, disclosure, empty, feedback, input, load-more-footer, metric-widget, page, page-header, section-panel, segmented, skeleton, tab-nav, tooltip, workspace`). |
| `AgentRepair.tsx` | Self-Repair/Iterate ×N (moved here from `features/agents`). |
| `IncidentBadges.tsx` | Incident-family badge primitives (moved here from `features/incidents`). |
| `ChannelSessions.tsx` | Live channel sessions (moved here from `features/channels`). |
| `BlobArtifact.tsx` | Blob rendering for an artifact entry — the JSX half of `lib/artifacts.ts`. |
| `apikeys/` | The shared key-entry primitives (moved here from the retired `features/api-keys`): `ApiKeyField`, `ChatGPTSignInCard`, `KeyListItem`, `useApiKeySubmit`, the `index.ts` barrel, `README.md`. |
| `configcenter/` | The Config Center view (moved here from the retired `features/configcenter`): `ConfigCenter.tsx` (re-export), `page.tsx`, `types.ts`. |

### 6.4 `src/lib/` — pure logic + small stores (mostly unit-tested, no JSX)

| File | What it does |
|---|---|
| `accent.ts` | Accent hue presets, load/apply/save, `useAccent`. |
| `agent.ts` | Agent hue + initials (moved here from `features/agents`). |
| `acp.ts` | ACP inventory types, `acpCensus`, `acpUsageHint`. |
| `agentdetail.ts` | Deep-panel helpers for the agent Command Center (moved here from `features/agents`). |
| `agentdetailcapability.ts` | **V2-3e-7a** — the AgentDetail surface's capability rules, moved UP out of `features/agents/components/agentdetail/capability.tsx` (R2): `effectiveToolPermissions` (the agent's own denylist and allowlist folded with global Edict L0/L1–L3 into one row per tool, sorted by name), `permissionRowFromSnapshot`, `summarizeWakeAccess`, `agentManagedSubagent`, `workflowToolAccessSummary`, `configAccessLabel`/`configAccessDetail`, `normalizeNoiseToolPolicy`, `HIGH_IMPACT_LOCKDOWN_TOOLS`, the microcent↔dollar pair (`mcToUsdInput`/`usdToMcInput`), `toolPolicyOverlap`, the CSV/list editors and the config-override text round trip. **V2-3e-7g**: `WorkflowToolAccessCard` moved up with its only caller as a private card inside `components/v2/fleet/agent-diag-capability.tsx`, so every rule above has a caller in the V2 layer. |
| `agentdetailcomms.ts` | **V2-3e-7a** — the Comms tab's rules, moved UP out of `agentdetail/comms.tsx` (R2): `agentMailboxSubjects`, `mailboxSubjectBinding` (only an EVENT trigger arms a mailbox wake), `mailboxWakeArmIssue`, `operatorWakeIssue`, `agentBoardMessages`, `messageAckedBy`, `messageAckedByLabel`, `waitingForAgent` and `agentInboxPrioritySummary`. **V2-3e-7f**: nothing of that tab stays in the feature — it moved up as `components/v2/fleet/agent-wiring-comms.tsx` (`WiringComms` + `CommsCausalityLineage`), so every rule above has a caller in the V2 layer. |
| `agentdetaillifecycle.ts` | **V2-3e-7a** — `features/agents/components/agentdetail/lifecycle.tsx` moved WHOLE, because it imported no feature and no React to begin with (R2): the detail removal-cascade preset, `agentRemovalRiskLabel`, the retire/revive/remove sentences, `agentLifecycleDecisionLedger`, `agentScheduleBindingTitle`, `agentRemovalPlanFromImpact` (the field-name adapter onto `lib/rosterremoval`'s ONE plan rule), `agentLifecycleDetail`, `agentRetryPolicyDetail`, `agentRepairCommandSummary`, `agentRepairOperationsSummary` and `agentRepairDecisionSummary`. The feature file is deleted. |
| `agentdetailshared.ts` | **V2-3e-7a** — the surface's shared vocabulary, moved UP out of `agentdetail/shared.tsx` (R2): the fifteen daemon-row mirrors (each still an access into the generated catalog, so a renamed daemon field is a compile error in the browser), `EMPTY_BOARD_MESSAGES`, `DetailTab` + `PRIMARY_TABS`, `editableAgentProfile` (the ONE `/api/agents/edit` payload this surface writes) and `tabCount`. The eleven components and the `TABS` label/icon table stayed in the feature — a table of icon components is presentation, not a rule. **V2-3e-7b** then took four of them with the shell (`StatePill`, `AgentNowPanel`, `AgentDetailTabButton` and the `TABS` table, now private to `components/v2/fleet/agent-detail.tsx`) and dropped the dead `AgentWakeResult` type. |
| `agentdetailtasks.ts` | **V2-3e-7d** — the operational queue's rules, moved UP out of `agentdetail/tasks.tsx` (R2): `taskGroupSummary` (the four counted statuses, in a fixed order) and `taskStatusTone`, which returns a NAME (`neutral` / `accent` / `good` / `bad`) rather than the legacy colour string, so the V2 badge and the legacy mind board each speak their own vocabulary (`LEGACY_TASK_TONE` beside the board's markup). Both normalise through one private `taskStatusWord`, which is the slice's one behaviour change: a status stored as `" blocked "` was COUNTED as blocked and PAINTED as a plain todo before, and is both now — pinned by `lib/agentdetailtasks.test.ts`. |
| `activity.ts` | Live run fold: `seedFromRuns`, `foldActivityEvent`, `summarize`, `buildTree` (parent/sub-agent). |
| `agentnav.ts` | `#agent/<slug>` addressing (moved here from `features/agents`). |
| `advanced.ts` | Global Advanced mode store (`.advanced` class), `useAdvanced`. |
| `agentrepair.ts` | Repair brief builder + proposal parser/applier (moved here from `features/agents`). |
| `alerts.ts` | Proactive-signal classifier (`classifyAlert`, `isAlert`, `LEVEL_ORDER`), `daemonHalted`, `recentAttentionAlerts`, `attentionAlertCount`. |
| `agentshared.ts` | The agents' shared wire types and vocabulary (moved here from `features/agents/components/roster/shared.ts`). **V2-3e-4** also gave it `splitCsv`, the ONE reader of a comma-or-newline list — the copies in `agentdetail/capability.tsx` and `roster/form.tsx` (`csvList`) are deleted, and both call sites import this one. |
| `appearance.ts` | Appearance bundle export/parse/apply. |
| `artifacts.ts` | Artifact domain logic: classification `categoryOf/isImage/isPdf/textKind/isRunInternal`, `rawURL`, `downloadArtifact` — the JSX half is `components/BlobArtifact.tsx`. **V2-3f-4** moved the gallery's rules UP here out of the feature (R2) and both shells read this one copy: `CATEGORY_META` (the nine buckets in display order), `groupByCategory`, `matchesQuery`, `ARTIFACT_CARD_WINDOW` (60) and `windowGroups`, `COLLECT_DAYS` (30), `fileManagerHash` (the `#files?path=` deep link), `looksLikePath`, `prettyJSON`, `previewMaxBytes` (2 MiB) and `tooLargeReason` (the `too_large:<n>` sentinel shared by the viewer and the file manager), the shared confirm/toast sentences (`artifactDeleteConfirm`, `artifactCollectConfirm`, `artifactCollectNothingToast`, `artifactCollectDoneToast`) and the `humanSize` re-export. |
| `attach.ts` | `AttachRef` mappers (`skillToRef`, `memoryToRef`, `runToRef`) and context preamble (`buildContext`, `withContext`). |
| `autonomy.ts` | Timeline grouping `groupConsecutive`, doctor incident grouping/trees/phase/source labels (moved here from `features/autonomy`). |
| `brand.ts` | Console name store → `document.title`. |
| `chains.ts` | Pure chain reducers: `isChainRef`, `chainRef`, `validateChainName`, rename/delete/move (moved here from `features/workflows`). |
| `chat.ts` | Chat frame model + fold, token estimate (`CHARS_PER_TOKEN`), SSE chunk parser, history/summary builders, `streamRun`. |
| `channelSessions.ts` | Channel session wire helpers (moved here from `features/channels`). |
| `chatStore.tsx` | `ChatProvider`, `useChat`, `ChatEngine`, `collectLearned` (§4.4). |
| `configbackup.ts` | Config backup/restore helpers (moved here from `features/configcenter`). |
| `commands.ts` | `CommandItem`, `filterCommands` fuzzy ranker. |
| `incidentevents.ts` | Incident-family event folding + badge metadata (moved here from `features/incidents`). |
| `council.ts` | **V2-3d-4** — the council's rules, moved UP out of `features/council/lib`: `isCouncilEvent` (the ONE rule for "this firehose event belongs to a council" — the live ingest, the replay and the fold all draw it), `newCouncilRun`, `foldCouncilEvent` (convened · brief · member.started · opinion · consensus; unknown kinds ignored), the selectors (`seatStatus`, `currentRound`, `opinionsByRound`, `roundLabel`, `progressLabel`, `lastOpinionFor` — a seat's LATEST opinion, which is what its state is read from) and the rules both surfaces draw (`councilSeatTone`, `councilMonogram`, `councilSeatsValid`, `councilPastRow`, `councilRoundsSentence`, `COUNCIL_ROUND_CHOICES` — the daemon rewrites a `0`, so the console offers none). Read by BOTH the V2 row and the legacy page. |
| `councilStore.ts` | **V2-3d-4** — the module-level council run store, moved UP out of `features/council/lib` so the V2 layer can reach it without importing a feature (R2): `startCouncilRun` (seeds the run the instant Convene is pressed), `ingestCouncilEvent` (called by App for the whole firehose — the `council.` prefix and the correlation id are guards about COST, not about the answer), `applyCouncilResult` (the blocking POST's un-clipped opinions upgrade the event-clipped ones), `hydrateCouncilRun` (replays a journaled convening oldest-first and finishes it), `useCouncilStore`, `genCouncilCorr`. |
| `conductor.ts` | Fold of `conductor.*` events into `ConductorRun` (thinker/worker/verifier). |
| `incidentnav.ts` | `#incident/<id>` addressing (moved here from `features/incidents`). |
| `conductorStore.ts` | Module-level conductor run store; only `ingestConductorEvent` (called by App) and `conductorRunsSnapshot` remain — the Conductor view is retired, so this is write-only in production. |
| `incidents.ts` | Incident wire model + folding (moved here from `features/incidents`). |
| `conversations.ts` | Conversation `Store` model, persistence (`agezt.chat.store.v2`), per-thread persona/model/agent/profile/summary/queue accessors, rename/pin/filter/sort/start/delete. |
| `models.ts` | Model catalog: flatten/filter/group-by-provider, pinned options, context formatting (moved here from `features/models`). |
| `delegation.ts` | Tidy-tree layout of runs by `parent_correlation`. |
| `rundetail.ts` | Run detail assembly: tool calls across `policy.decision`/`tool.invoked`/`tool.result` by `call_id`, `mergeEvents`, `deriveDetail` (moved here from `features/runs`). |
| `eventmeta.ts` | Event kind → category + hue (`CATEGORIES`, `categoryOf`, `isErrorKind`). |
| `runfocus.ts` | Cross-view "open this run" signal (moved here from `features/runs`). |
| `runnav.ts` | `#runs/<correlation_id>` addressing — the run's own address (V2-3b2). |
| `sandbox.ts` | **V2-3e-1** — the sandbox's rules, moved UP out of `features/sandbox` (R2): `isBuildNoise` (a directory segment **equal to or ending with** a noise word, or a file whose own extension is build output), `sandboxFileCounts`, `sandboxVisibleFiles` (the fold and the filter), `sandboxFileIsCode`, `sandboxProjectSentence` / `sandboxFileSentence`, `sandboxFilesEmptyReason` (empty project vs filter matched nothing vs all-noise), `sandboxCensus`, `sandboxExitOk` (an exit code the daemon never recorded is NOT a clean run), `sandboxDeleteConfirm` (ONE confirmation object, both surfaces), `downloadText`, and the one pair of window sizes `SANDBOX_PROJECT_WINDOW` / `SANDBOX_FILE_WINDOW`. Read by BOTH the V2 row and the legacy page. |
| `market.ts` | **V2-3e-2a** — the marketplace's rules, moved UP out of `features/market/lib` (R2, which is deleted): the wire shapes (`Pack`, `MarketSource`, `VetReport`, `PackDetails`, `MarketStep`) narrowed from the generated catalogue, `MARKET_PACK_WINDOW` and `MARKET_SORTS`, `compactCount`, `marketPackContents`, `marketCensus` (computed over the FULL catalogue, never the render window), `marketCatalogueSentence` / `marketSourceSentence`, `marketCategories`, `marketFilterActive`, `marketFeatured` (the front strip owns six picks), `marketVisiblePacks` (the filters and the three orders — it does NOT remove the strip's picks, because the strip is a layout decision of the surface that draws it), `marketTrustTitle`, `marketVetTone` (an unknown verdict is unreviewed, never clean), `marketFindingTitle` / `marketFindingTone`, `marketReadme`, every toast builder, BOTH confirmations (`marketUninstallConfirm`, `marketRemoveSourceConfirm`), `fetchPackDetails`, `streamMarket` (which flushes the tail of a stream that closed without its final blank line) and `stepFromFrame`. Read by BOTH the V2 row and the legacy page. |
| `executionprofiles.ts` | **V2-3e-2b** — the execution profiles' rules AND types, moved UP out of `features/execution-profiles/components/` (R2; `types.ts` is deleted): the wire shapes (`ExecutionProfile`, `ExecutionProfileInventory`, `ExecutionProfileCheck`, `ExecutionProfileHealthReport`, `ConfigValueEntry`) narrowed from the generated rows, `EXECUTION_BACKEND_SECTIONS` (**the** backend form — 37 fields, 7 folds, from which the parser, the payload, the zero value and the form are all derived), `backendFieldCount`, `profileStatusTone` (a planned or unclassified profile is `muted`, never a tone the console lacks), `checkStatusTone`, `checksByProfileID`, `executionProfileRollup` (the daemon's own counts first, the rows as the fallback), `executionProfileHost`, `executionProfileHealthBadge`, `executionProfileSelectableSentence`, `executionProfileCheckSplit` (problems first), `executionProfileIsolationChanged`, `executionProfilePolicyFromConfigValues` / `executionProfileBackendFromConfigValues`, `executionProfileEmptyBackend`, `executionProfilePolicyLocked`, `executionProfilePolicyWrites` / `executionProfileBackendWrites` (compared on the PAYLOAD, so trailing whitespace is not a change), `executionProfilePolicyMerge` / `executionProfileBackendMerge` (a fresh read replaces only the fields the operator has not touched, so a Save never offers to write a value nobody edited) and `executionProfileBackendBadges`. Read by BOTH the V2 row and the legacy page. |
| `skills.ts` | **V2-3e-3** — the Skills surface's rules AND types, moved UP out of `features/skills/components/page.tsx` (R2): the wire shapes (`Skill`, `SkillScanFinding`, `SkillScanReport`, `SkillDiffLine`, `SkillDiffReport`, `SkillConfirm`) narrowed from the generated row, `SkillDraft` (the browser's own form shape, on the payload ledger as `@own`), `SKILL_STATUS_ORDER` / `skillStatusTone` (an unknown status is `muted`, never good), `skillStatusCensus` (a skill with NO status is not a draft, and an unknown status is kept and named through `skillUnknownStatusSentence`), `skillMatches` / `skillFilterOffered` (one threshold, both shells), `skillProposals` / `skillProposalWindow`, `scanSkill` (nine heuristics, one finding per code by construction) / `skillScanTone` / `skillScanLabel` / `skillScanFindingWindow`, `diffSkillAgainstParent` (the parent is the LAST lineage entry) / `skillDiffWindow` (centred on the first change), `shortRef`, `skillTriggerWindow`, `skillUsageSentence` / `skillIdleUses`, `SKILL_ACTIONS` / `skillActionConfirm` (`promote` asks nothing; `share` is not a danger action), `skillEmptyDraft` / `skillDraftFrom` / `skillImportValid` / `skillImportPayload` (an empty optional field is OMITTED) / `skillDraftMatched`, `skillRowKeys` (a key from the row's own identity, disambiguated) and `SKILL_CARD_WINDOW`. Read by BOTH the V2 row and the legacy page. |
| `knowledge.ts` | **V2-3f-1** — the Thinking Partners' rules AND wire views, moved UP out of the three legacy pages (R2, so the V2 layer can reach them without importing a feature): the daemon-row views (`JournalEvent`, `MemoryEvent`, `ResearchResult` — each narrowed from the generated catalogue so a renamed field is a compile error), the bounds and windows (`DEFAULT_RESEARCH_RESULT`, `RESEARCH_HISTORY_SIZE`, `RESEARCH_SUB_QUESTIONS`, `RESEARCH_SOURCES`, `RESEARCH_CLAIMS`, `RESEARCH_DEFAULTS`, `JOURNAL_LIMIT`, `JOURNAL_TOP_ACTORS`, `REFLECT_JOURNAL_LIMIT`, `REFLECT_TOP_SUBJECTS`, `REFLECT_JOURNAL_ENTRIES`, `REFLECTIVE_KINDS`), `journalKindTone` (a tone NAME, not a colour — the V2 badge and the legacy pill each speak their own vocabulary), `boundedCount`, `journalKinds` / `journalActors` / `journalFilter`, `researchHasResult`, `memoryAuditList` / `journalList` and the reflection rules (`reflectLessons`, `reflectCorrections`, `reflectSupersedes`, `reflectSubjects`, `reflectJournal`). Read by BOTH the three V2 surfaces and the three legacy pages. |
| `world.ts` | **V2-3f-2** — the World surface's rules AND wire views, moved UP out of `features/world/components/page.tsx` (R2): the row views (`WorldEntity`, `WorldEdge`, `WorldLogOp`), the windows and vocabularies (`WORLD_ROW_WINDOW` 60, `WORLD_KINDS` 9, `WORLD_VERBS` 7), `kindBreakdown`, `entityMatches` / `filterEntities`, `parseWorldJSON` / `worldExportJSON`, `worldEntityNames`, `worldRelationCount`, `worldEmptyMatch`, `worldAliases` / `worldAttrs` / `worldFactCount`, `worldRelateValid` / `worldRelateLabel`, `worldForgetEntityConfirm` / `worldForgetRelationConfirm`, `WorldImportResult` / `importWorldText` / `worldImportSummary` / `worldImportTone` and `worldLogOp`. Read by BOTH the V2 surface and the legacy page. |
| `data.ts` | **V2-3f-3** — the Data Lake's rules AND wire views, moved UP out of `features/data/components/page.tsx` (R2): the row views (`FieldDef`, `Collection`, `DataRecord` — each indexed on the generated catalogue so a rename is a compile error), the window (`DATA_RECORD_WINDOW` 60, `windowSplit`), the cell formatters (`fmtCell`, `str`, `truthy`, `num`, `fmtMoney`, `tagList`), the provenance rules (`dataRecordWriter`, `dataLakeActorAgent`, `dataRecordAttribution`, `dataLakeAgents`, `filterDataRecordsByAgent`, `dataRecordEditTitle`), the field and form rules (`fieldDefsFor`, `recordFieldDefs`, `recordFormValues`, `coerceField`, `dataRecordDialogTitle`, `dataDeleteConfirm`) and the bespoke-view rules (`expenseSummary`, `tasksSplit`, `calendarAgenda`, `habitRows`, `contactRows`). Read by BOTH the V2 surface and the legacy page. |
| `datalakedate.ts` | **V2-3f-3** — the datalake date keys, moved UP out of `features/data/lib/` (R2, and that directory is gone): `dayKey` / `monthKey` / `localDayKey` / `localMonthKey` (lenient read keys because the lake stores fields verbatim) and `canonicalDate` (the strict write key, mirrored by the Go side's `datewrite_test.go` table). Read by `lib/data.ts` and the legacy page. |
| `memory.ts` | **V2-3f-5** — the Memory surface's rules AND wire views, moved UP out of `features/memory/components/page.tsx` (R2): the row views (`MemRecord`, `MemoryAudit`, `MemoryWriteRow` — indexed on the generated catalogue so a rename is a compile error), the constants (`PROFILE_PREFIX` "operator profile: ", `MEM_PAGE_SIZE` 100, `MEM_LOG_PAGE_SIZE` 50, `MEMORY_EXPORT_LIMIT` "1000", `MEMORY_EXPORT_FILE` "agezt-memory.json", `PRUNE_DAYS` 30, `MEM_TYPES` / `MEM_TYPE_META`), `parseMemoryJSON` / `memoryExportJSON`, `memoryRecordScope`, `memorySearchHaystack` (only DEFINED fields, so a subject-less record no longer matches "undefined") / `memoryMatchesQuery`, `memoryProfile`, `memoryVisibleRecords`, `memoryByType`, `memoryScopes`, the scope-chip translation (`memoryScopeChipId` / `memoryScopeFilterId` / `memoryScopeFromChipId`), `memoryBrandNew`, the payload builders (`memoryTeachPayload`, `memorySupersedePayload`), the dialog headings (`MEMORY_TEACH_TITLE`, `memoryReviseTitle`, `memoryReviseHeading`), `memoryWriteRow`, every confirm (`memoryForgetConfirm`, `memoryPromoteConfirm`, `memoryBulkForgetConfirm`, `memoryPruneConfirm`, `memoryTidyConfirm`, `memoryCleanConfirm`) and every toast (`memoryPruneNothingToast` / `memoryTidyNothingToast` / `memoryCleanNothingToast`, the done toasts, `memoryImportToast`, `memoryProfileRebuiltToast`, `memoryLearnedToast`, `memoryOpFailedToast`, `MEMORY_FORGOTTEN_TOAST` / `MEMORY_REVISED_TOAST` / `MEMORY_PROMOTED_TOAST`). Read by BOTH the V2 surface, the shared dialogs and the legacy page. |
| `rosterfilters.ts` | **V2-3e-4** — the roster's filter rules, moved UP out of `features/agents/components/roster/filters.ts` (R2): `sortAgentRoster` (active identities first, the graveyard last), `RosterFilter`, `agentNeedsAttention` (mailbox · guardian review · schedule pressure) and `filterAgentRoster` (the eight buckets). `agentNeedsRepair` no longer lives here — it has ONE home, in `lib/fleet.ts`, and this module imports it. |
| `rosterguardians.ts` | **V2-3e-4** — the system-guardian rules, moved UP out of `features/agents/components/roster/guardians.ts` (R2): `agentNoisePolicySummary`, `systemGuardianSafetySummary`, `systemGuardianSafetyIssues`, `systemGuardianNoiseContract`, `systemGuardianRiskSummary`, `agentNoiseBudgetPassport`, `agentSchedulePressurePassport`, `noisySystemGuardians`, `guardianQuietPolicyPayload` and `guardianQuietingSummary`. |
| `rosterpassports.ts` | **V2-3e-4** — the roster's passports, moved UP out of `features/agents/components/roster/passports.ts` (R2): `agentLifecycleSummary`, `agentGraveyardStats`, `agentGraveyardCleanupPassport`, `agentTaskProgressSummary`, `agentTaskContractSummary`, `agentHierarchySummary`, `rosterWakeIssue`, `rosterRepairIssue`, `agentHealthIssueSummary` and `rosterWaitingMailboxCounts`. |
| `rosterremoval.ts` | **V2-3e-4** — the removal plan, moved UP out of `features/agents/components/roster/removal.ts` (R2): `AgentRemovalPlanInput`, `agentRemovalCascadePreset`, `AgentRemovalPlan` (the named plan the whole family returns), `agentRemovalPlan`, `agentRemovalImpactSummary`, `AgentRemovalDecisionSummary` and `agentRemovalDecisionSummary`. The second copy that lived in `agentdetail/lifecycle.tsx` is **deleted**; that panel reads this one through a field-name adapter, which **V2-3e-7a** carried with it into `lib/agentdetaillifecycle.ts` (`agentRemovalPlanFromImpact`). |
| `agentlive.ts` | **V2-3e-4** — the live catalog patches, moved UP out of `features/agents/lib/` (R2, and that directory is gone): `AgentLivePatch`, `AgentLivePatchMap`, `AgentLiveTarget`, `shouldReloadAgentCatalog`, `reduceAgentLivePatchMap` and `applyAgentLivePatches`. |
| `agentactivity.ts` | **V2-3e-4** — the activity fold, moved UP out of `features/agents/lib/` (R2): `AgentRunRef`, `AgentActivityPulse`, `AgentActivityOperationalState`, `agentRunCorrelations`, `agentActivityEventMatches`, `filterAgentLogEvents`, `agentActivityPulse` and `agentActivityOperationalState`. |
| `files.ts` | File-tree hook (`useFileTree` with cache), path helpers (`isPathSafe`, `joinPath`, …), `rawFileURL`, `fetchFileBlob`; 404 → deterministic stub tree. |
| `speech.ts` | Browser SpeechSynthesis wrapper (moved here from `features/voice`). |
| `fleet.ts` | Unified agent census (`buildFleet`, `fleetCensus`, `filterFleetEntities`, trigger derivation, identity/authority/resilience labels, `statusKind`). **V2-3e-4** made it the ONE home of `agentNeedsRepair` — the roster filter's copy is deleted, `fleetEntityNeedsRepair` calls it, and `lib/rosterfilters.ts` imports it. The direction is deliberate: `fleet.ts` importing a roster module would have built the cycle `fleet → rosterfilters → rosterguardians → fleet`. |
| `tts.ts` | `/api/tts` with SpeechSynthesis fallback, stoppable `Utterance` for barge-in (moved here from `features/voice`). |
| `globalActivity.tsx` | `GlobalActivityProvider`, `useGlobalActivity` (§4.3). |
| `voice.ts` | `transcribeAudio` → `/api/transcribe` (moved here from `features/voice`: `components/MicButton.tsx` needs it, and the shared layer may not reach up into a feature). |
| `intent.ts` | `humanizeIntent`: extracts the real ask from transcript/composed intents for list titles. |
| `language.ts` | Extension/language tables (`CODE_EXTS`, `TEXT_EXTS`, `MENTION_EXTS`), `fileMentionRegex`, `languageFor`. |
| `liveruncontext.ts` | Per-correlation live phase/tool/model/wake context (`buildLiveRunContexts`, `liveWakeLabel`) shared by Overseer and Runs. |
| `markdown.ts` | Tiny dependency-free Markdown → AST (`parseMarkdown`, `parseInline`, `safeHref`). |
| `monaco.ts` | `PINNED_MONACO_VERSION`, `MONACO_CDN_BASE` (jsdelivr), `ensureLoader()` (runs on import). |
| `nav.ts` | `normaliseHash`, `goToHash`, `goToView`. |
| `notify.ts` | Desktop-notification preference + `notifyEventClassify`. |
| `oversight.ts` | **V2-3d-3** — the supervisory dashboard's rules, moved UP out of `features/overseer`: `overseerShouldRefresh` (the event kinds worth a refetch, plus the incident family by SUBJECT), `useOverseerReload` (the one debounced refetch + fallback poll), `oversightEventLine` (the one sentence an event prints as, with its tone and icon FAMILY), `oversightActiveRuns`, `oversightAgentState`, `oversightRoster` (the live roster, with the graveyard beside it), `oversightRecentEvents`, `oversightRetirable`, `oversightRetireConfirm`, `oversightRetireReport`, `oversightReviveReport` (which reads the daemon's own `profile.enabled` rather than assuming a revival resumes anything) and `oversightRunView` (the live stream, falling back to the run's own row). Read by BOTH the V2 surface and the legacy page. |
| `queue.ts` | Pure chat queue ops (`addQueued`, `removeQueued`, `moveQueued`, `dequeueFront`). |
| `theme.ts` | Theme store (§5.2). |
| `tone.ts` | Tone → class maps (§5.1). |
| `usePanel.ts` | Mount-fetch hook with `reload`. |

### 6.5 `src/features/` — one folder per domain (`components/` = UI, `lib/` = pure logic)

Pattern from the "Day 23 god-file split": a feature's nav entry is a small `<Name>.tsx` re-export shim; the implementation is `page.tsx` (still 400–1500 lines with inline sub-components); exported interfaces live in `types.ts`.

**admin**

| File | What it does |
|---|---|
| `admin/components/Backups.tsx` | Rollback checkpoint list/filter/apply (`/api/rollback/*`). |

**agents** (largest feature, ~14k lines)

| File | What it does |
|---|---|
| `components/Agents.tsx` | Agents view: fleet census + Live tab; `summarizeRoots`, `filterRoots`, re-exports run-status helpers from `lib/fleet`. |
| `components/Roster.tsx` | Roster view (1.5k lines): list/filter/sort, create/edit modals, guardian noise roll-up, graveyard, lifecycle actions, polling with abort. |
| `components/AgentPage.tsx` | `#agent/<slug>` page: loads profile + census, renders `AgentDetail` in page mode. |
| `components/AgentDetail.tsx` | **V2-3e-7b** — the ADAPTER: it renders the V2 shell (`components/v2/fleet/agent-detail.tsx`) and fills its six `renderPanel` slots with the panels that still live under `agentdetail/`. It no longer owns the reads, the strip or the header — those moved up — and it goes when the last slot closes (V2-4). **V2-3e-7c** closed the first slot: the `model` case is gone, and `renderPanel` takes `OpenPanelTab = Exclude<DetailTab, "model">`, so the shell draws that panel itself. **V2-3e-7d** closed the second: the `overview` case is gone too, `OpenPanelTab = Exclude<DetailTab, "model" | "overview">` (four tabs left). **V2-3e-7e** closed the third: the `mind` case is gone, `OpenPanelTab = Exclude<DetailTab, "model" | "overview" | "mind">` (three tabs left), and the `MindTab` import went with it, and the adapter gained one `renderLifecycle` — the shell hands the panel the one fold the caller still owns (`LifecycleInterventionPanel`), through `AgentDetailPanelSlots.lifecycle`. **V2-3e-7f** closed the fourth: the `wiring` case is gone, `OpenPanelTab = Exclude<DetailTab, "model" | "overview" | "mind" | "wiring">` (two tabs left, `activity · diag`), and BOTH of that case's imports went with it (`agentdetail/TriggersTab` and `agentdetail/comms`). **V2-3e-7g** closed the fifth: the `diag` case is gone, `OpenPanelTab = Exclude<DetailTab, "model" | "overview" | "mind" | "wiring" | "diag">` (one tab left, `activity`), and BOTH of that case's imports went with it (`agentdetail/DiagTab` and `AgentRepair` — the workbench now renders from the V2 panel, where it is still shared with the incident page). **V2-3e-7h** closed the sixth and last: the `activity` case is gone, the `AgentActivity` import went with it, and `OpenPanelTab` and the `renderPanel` prop are deleted — the shell draws all six panels from its own `MOVED_PANELS: Record<DetailTab, …>` table, and this adapter is a mount point for the one fold it still borrows (`renderLifecycle` → `LifecycleInterventionPanel`). |
| `components/AgentActivity.tsx` | Agent's own runs + spend/last-active + filtered live log (`/api/agents/activity`, `/api/runs`). **DELETED in V2-3e-7h** — the panel is `components/v2/fleet/agent-activity-panel.tsx`, drawn by the shell and imported by the legacy Roster page; `OpenPanelTab` no longer has an `activity` case, and the live feed is borrowed from `useEvents` rather than moved. |
| `components/AgentRepair.tsx` | Self-Repair/Iterate ×N: runs the agent on its own failure brief, auto-applies proposed soul/model/fallback changes with Undo; `repairReadinessPassport`, `stripForEdit`. |
| `components/ACPAgents.tsx` | ACP agents view. |
| `components/agentdetail/MindTab.tsx` | Soul, standing instructions, tasklist, owned memory/skills/files (inner tab row). **DELETED in V2-3e-7e** — the tab is `components/v2/fleet/agent-mind-panel.tsx`, drawn by the shell, and `OpenPanelTab` no longer has a `mind` case. |
| `components/v2/fleet/agent-model-panel.tsx` | **V2-3e-7c** — the Model panel, now **READ-ONLY**: the route (the primary model or `(daemon default)`, what a named chain expands to from the daemon's registry, the per-agent fallbacks in order and not under a chain, the task type, the global task chain) and the routing (the pressure badge, the hop count, the hops capped at thirty, each reason clipped at eighty characters with the full text in `title`), with two hand-offs to `chains` / `routing`. The editor lives in the header model card — one writer for `/api/agents/edit`, whose `saveModel` clears the per-agent fallbacks when the model becomes a named chain. `agentdetail/ModelTab.tsx` is deleted with the slice. |
| `components/v2/fleet/agent-overview-panel.tsx` | **V2-3e-7d** — the Overview panel, moved UP out of `agentdetail/Overview.tsx` (R2): the graveyard band (retired at, plus the reason), the failure/unhealthy headline with its two hand-offs (the run's row on `activity`, the tab with it), the trigger band (seven modes, each with its reason), the two budget meters (a ceiling of zero or none is uncapped, the bar clamped at 100%, over the ceiling the fill and the number go red), the two attention strips (escalation → the latest incident's ROOT, repair → `diag`), the operational queue in the shared tone, the identity card (`DetailRow`), and two hand-offs — `Advanced → Lifecycle intervention` (the borrowed slot) and Manage in Roster. Its `BudgetMeter` and `TaskQueue` are LOCAL by design: `BudgetBar` and `OperationalTaskList` each had this panel as their only caller, so the rule followed the caller up and the widget belongs to it — both, and `TaskGroup`'s `compact` prop, are deleted with the slice. The strips are containers with SIBLING buttons, so the `role="button"`-inside-a-`<button>` debt is paid and Space/Enter are the browser's job. |
| `components/v2/fleet/agent-mind-panel.tsx` | **V2-3e-7e** — the Mind tab, moved UP out of `agentdetail/MindTab.tsx` (R2): four facets as ONE Radix root (`soul · memory · skills · files`, and a facet that is not open is not in the DOM), the soul block with its twelve-line fold, the standing instructions, the durable board split by scope (every-cycle / total, the retired row not drawn, the shared summary line and the shared tone NAME), the composer, `LifecycleContract` — a profile EDIT through `/api/agents/edit` and not an intervention, so it carries no confirmation and no impact refetch — the execution-isolation picker, which is the shared Radix `Select` where the tab used to draw a native `<select>` (the daemon's `""` travels as `__tool-defaults`), the two tool policy lists, the applied overrides with their verdict, the fact rows (`DetailRow`) and five hand-offs (roster · memory · skills · promote · share). Its four widgets are LOCAL by design: `AgentTaskList`, `ToolPolicyBox`, `LifecycleConfigEditor` and `ConfigOverrideBox` each had this tab as their only caller, so they followed it up as `MindTaskList`, `MindPolicy`, `LifecycleContract` and `MindOverrides` — and `agentdetail/tasks.tsx` is deleted with the slice. The three lists live beside the panel (`agent-mind-memory.tsx` · `agent-mind-skills.tsx` · `agent-mind-files.tsx`) over one shared `agent-mind-loadmore.tsx`. |
| `components/v2/fleet/agent-wiring-panel.tsx` | **V2-3e-7f** — the Wiring tab, moved UP out of `agentdetail/TriggersTab.tsx` (R2): the trigger band (the shared `TriggerChip`, or the sentence that says nothing triggers it), the three mailbox wake subjects with their binding state (`armed` · `idle`) and the daemon's two refusals (paused / managed sub-agent) with the owner link, the schedule bindings with run · pause · remove and the dry-run forecast, the standing orders that fire this agent with fire · pause · remove, their own triggers and their firing history, and three hand-offs (Standing · Board · Activity). Every write is the shell's `onAction`, so the row that fired and the toast that reports it cannot disagree; the two reads are PROBES. Text, payloads, `aria-label`s and both confirmations are the legacy ones verbatim. |
| `components/v2/fleet/agent-wiring-comms.tsx` | **V2-3e-7f** — the mailbox half, moved UP out of `agentdetail/comms.tsx`: the four counts (waiting · received · sent · seen), the operator composer and the "send as this agent" composer, the inbox priority band, the 60-row window with each row's direction badge (`sent` / `received` / `broadcast`), who saw it, `help`, `woke`, the causality lineage (the wake run → the Activity tab, and root/parent/current incident → the Incident page), the reply/ack pair and two Board hand-offs. The four writes carry what only this panel knows (`reply_to`, the typed topic, `by`) and then ask the shell to refresh. |
| `components/v2/fleet/agent-wiring-probes.tsx` | **V2-3e-7f** — the tab's two on-demand reads, once each: `WhyHistory` (`/api/standing/why`, the `standing.` prefix stripped, and a failed read is an `ErrorState`) and `ScheduleForecast` (`/api/schedule/test` as a dry run, falling back to the schedule's own `next_run_unix` — unix SECONDS, which `lib/fleet.ts` is what multiplies by 1000 — and a failed forecast is NOT an error: the row already says the binding is armed). Two callers, one shape, which is why they are a file. |
| `components/v2/fleet/agent-diag-panel.tsx` | **V2-3e-7g** — the Diagnostics tab, moved UP out of `agentdetail/DiagTab.tsx` (R2): the calm health line, the three folds (wake policy, health, repair) as ONE Radix `Accordion` — a closed fold is not in the DOM any more — the repair command centre with its four cells and its governed `POST /api/agents/repair` (managed sub-agents and retired agents are refused, naming the owner path), the posture tiles, the runtime-policy overlay, the last failed run, the three evidence lists (denials · approvals · tool errors, forty rows each) and the self-repair workbench stacked under them — `AgentRepair` imported from its shared home in `components/AgentRepair.tsx`, because the incident page renders it too. It reads nothing of its own: every fold arrives from the shell (7b). |
| `components/v2/fleet/agent-diag-capability.tsx` | **V2-3e-7g** — the capability control, moved UP out of `agentdetail/CapabilityPanel.tsx`, the panel's own file because the tab was its only caller: the policy form (trust ceiling, allow/deny lists, config overrides, memory scope, workdir, the two budgets, the two noise switches), the four presets (quiet system · restricted worker · high-impact lockdown · open lab), the effective tool-access table with its row actions and the config-center access table (`/api/agents/capabilities`, `/api/configcenter/access`). The option grid is the Radix `ToggleGroup`, the toggles are the Radix `Switch`, the tables are the shared `Table`, and the legacy `capability.tsx` card is a private `WorkflowToolAccessCard` inside this file. Payloads, presets and toasts are the legacy ones verbatim. |
| `components/v2/fleet/agent-activity-panel.tsx` | **V2-3e-7h** — the Activity tab, the sixth and LAST panel, moved UP out of `features/agents/components/AgentActivity.tsx` (R2): the summary band (operational state and live pulse badges with the detail in `title`, this agent's run count and spend, last activity), three views as ONE Radix `ViewTabs` root (Activity timeline · Runs · Logs) with positive-count badges and an inactive view out of the DOM, a focused run in ONE top panel (`RunDetailLoader`, `status="running"`) closed by its own control, inline detail under a correlated row (`RunDetailLoader`, the runs view passing the row's own status), the live raw-log tail filtered by `filterAgentLogEvents` with `IncidentBadges`, and the 700 ms debounce over `useEvents` (borrowed, not moved). A clickable row is a real `<button aria-expanded>`; the two endpoints and every sentence are the legacy ones verbatim. Two callers, one implementation: the shell and the legacy Roster page. |
| `components/agentdetail/TriggersTab.tsx` | Schedules/standing orders bound to the agent with forecast (`/api/schedule/test`), fire/enable/remove, "why". **DELETED in V2-3e-7f** — the tab is `components/v2/fleet/agent-wiring-panel.tsx`, drawn by the shell, and `OpenPanelTab` no longer has a `wiring` case. Its two `getJSON` reads survive as probes in `agent-wiring-probes.tsx`. |
| `components/agentdetail/comms.tsx` | `CommsTab` — the mailbox tab (board send/ack) and its causality lineage. The mailbox wake/priority helpers moved up to `lib/agentdetailcomms.ts` in **V2-3e-7a**. **DELETED in V2-3e-7f** — the mailbox is `components/v2/fleet/agent-wiring-comms.tsx`, and its causality lineage is `CommsCausalityLineage` there. |
| `components/agentdetail/MemoryTab.tsx` | Agent memory (window 60), promote to shared. **DELETED in V2-3e-7e** — `components/v2/fleet/agent-mind-memory.tsx`. |
| `components/agentdetail/SkillsTab.tsx` | Private skills (window 60), share. **DELETED in V2-3e-7e** — `components/v2/fleet/agent-mind-skills.tsx`, which colours a status with `skillStatusTone` rather than with the RUN-status rule the deleted file borrowed, so `quarantined` and `active` are no longer the same grey word. |
| `components/agentdetail/FilesTab.tsx` | Skill/workdir files (`/api/skill/files`). **DELETED in V2-3e-7e** — `components/v2/fleet/agent-mind-files.tsx`, which keeps the one read the tab makes itself: it fires per bundle, on expand, and never at mount. |
| `components/agentdetail/DiagTab.tsx` | Diagnostics escape hatch: posture, permissions, denials, approvals, tool errors, health, overrides, repair (`/api/agents/repair`). **DELETED in V2-3e-7g** — the tab is `components/v2/fleet/agent-diag-panel.tsx`, drawn by the shell, and `OpenPanelTab` no longer has a `diag` case. `AgentRepair` stays in `components/AgentRepair.tsx`, where the incident page renders it too. |
| `components/agentdetail/CapabilityPanel.tsx` | `CapabilityControlPanel`: per-agent tool allow/deny, high-impact lockdown, config access (`/api/agents/capabilities`, `/api/configcenter/access`). **DELETED in V2-3e-7g** — the capability control is `components/v2/fleet/agent-diag-capability.tsx`, the Diagnostics panel's own file. |
| `components/agentdetail/LifecyclePanel.tsx` | `LifecycleInterventionPanel`: retire/revive/remove with cascade presets and impact (`/api/agents/impact`). |
| `components/agentdetail/capability.tsx` | `WorkflowToolAccessCard` only — a card is presentation. The pure capability/permission helpers (effective permissions, CSV list ops, USD↔microcents, config override text) moved up to `lib/agentdetailcapability.ts` in **V2-3e-7a**. **DELETED in V2-3e-7g** — the card moved up as a private component inside `components/v2/fleet/agent-diag-capability.tsx`, its only caller. |
| `components/agentdetail/tasks.tsx` | **DELETED in V2-3e-7e**: `AgentTaskList` and `ToolPolicyBox` moved up into the Mind panel as `MindTaskList` and `MindPolicy` (their only caller), and the file had nothing else in it. `OperationalTaskList` was deleted in **V2-3e-7d** — its only caller was the Overview panel, which draws its own queue — along with `TaskGroup`'s `compact` prop; the summary and the tone come from `lib/agentdetailtasks.ts`, and the board maps the tone NAME through its own `LEGACY_TASK_TONE`. |
| `components/agentdetail/shared.tsx` | The small widgets the panels still share: `DetailOptionPicker`, `MiniPolicy`, `RepairCommandCell`, `Stat`. `Row`, `LifecycleConfigEditor` and `ConfigOverrideBox` left in **V2-3e-7e** — the first lost its last caller and was deleted (`knip` found it), and the other two followed their only caller up into the Mind panel. The row mirrors, `DetailTab`/`PRIMARY_TABS`, `editableAgentProfile` and `tabCount` are in `lib/agentdetailshared.ts` (**V2-3e-7a**); `StatePill`, `AgentNowPanel`, `AgentDetailTabButton` and the `TABS` label/icon table moved up into the shell, `components/v2/fleet/agent-detail.tsx` (**V2-3e-7b**). `BudgetBar` was deleted in **V2-3e-7d**: its only caller was the Overview panel, which carries the rule as a local `BudgetMeter`. **DELETED in V2-3e-7g** — the last importer of all four helpers was the Diagnostics tab (through the capability panel), so the file is retired: `DetailOptionPicker` became the Radix `ToggleGroup` (`DiagChoice`), `MiniPolicy` and `RepairCommandCell` are private in `agent-diag-panel.tsx`, and `Stat` became the shared `StatTile`. |
| `components/roster/form.tsx` | `RosterModal`, `NewAgentForm`, `EditAgentForm`, `profileFields` (model/`@chain` mapping). |
| `components/roster/cards.tsx` | `ImpactList`, `CascadeOption`, `AgentKindBadge`, `IdentityPill`. |
| `components/roster/filters.ts` | Roster sort/filter, needs-repair/attention predicates. |
| `components/roster/guardians.ts` | Guardian safety/noise contract + quieting payloads. |
| `components/roster/passports.ts` | Lifecycle/graveyard/task/hierarchy/wake/repair summaries. |
| `components/roster/removal.ts` | Removal cascade presets, plan, impact, decision summaries. |
| `components/roster/shared.ts` | Roster wire types, action result toasts, `slugOk` (mirrors kernel slug rule ≤64), `trustRank`, `usdToMc`. |
| `lib/agent.ts` | `agentHue`, `initials`. |
| `lib/agentactivity.ts` | Agent run correlations, event matching, activity pulse/operational state. |
| `lib/agentdetail.ts` | 2k lines of pure deep-panel helpers (scope/correlation filters, `summarizeAgent`, repair/escalation/provider-routing summaries, runtime status). |
| `lib/agentlive.ts` | SSE → in-place agent patches + reload trigger. |
| `lib/agentnav.ts` | `#agent/<slug>` addressing. |
| `lib/agentrepair.ts` | Repair brief builder + proposal parser/applier. |

**api-keys** (shared key-entry primitives; import via barrel)

| File | What it does |
|---|---|
| `components/ApiKeyField.tsx` | The one password-style key input (reveal, set/pinned badges, "Get one" link, Enter-to-save). |
| `components/ChatGPTSignInCard.tsx` | ChatGPT-subscription OAuth flow (`/api/provider/oauth/{status,start,import,logout}`), polling, cancel, disconnect. |
| `components/KeyListItem.tsx` | One keyring entry (label, fingerprint, activate, delete). |
| `hooks/useApiKeySubmit.ts` | `/api/provider/keys/{add,activate,remove}` + toast/refresh/busy. |
| `index.ts` | Barrel. |
| `README.md` | Usage law: every key/OAuth entry goes through this module. |

**artifacts**: `components/Artifacts.tsx` (barrel re-export of the moved rules and `Artifacts`) · `components/page.tsx` (the legacy gallery + workspace mode, now reading the shared rules and opening the shared preview dialog) · `components/FileManagerWorkspace.tsx` (re-export barrel of the shared V2 workspace and `tooLargeReason`) · `lib/artifacts.ts` (artifact domain: classification `categoryOf/isImage/isPdf/textKind/isRunInternal`, `rawURL`, `downloadArtifact`, and the gallery's rules moved UP in **V2-3f-4**: `CATEGORY_META`, `groupByCategory`, `matchesQuery`, `ARTIFACT_CARD_WINDOW`/`windowGroups`, `COLLECT_DAYS`, `fileManagerHash`, `looksLikePath`, `prettyJSON`, `tooLargeReason` and the confirm/toast sentences; its JSX half is `src/components/BlobArtifact.tsx`) · the V2 surface is `src/components/v2/knowledge/artifacts.tsx` with the shared preview dialog in `artifacts-viewer.tsx` and the shared 3-pane file manager in `artifacts-workspace.tsx` (**V2-3f-4**).

**auth**: `components/Login.tsx` (`AuthGate`, `Login`, probe screen).

**autonomy**: `components/Autonomy.tsx` (view + `PulseControl`, `cadenceLabel`) · `lib/autonomy.ts` (moved to `src/lib/autonomy.ts`: timeline grouping `groupConsecutive`, doctor incident grouping/trees/phase/source labels).

**channels**: `components/Channels.tsx` (shim) · `components/page.tsx` (`Channels`, `ConnectForm`, `POPULAR_CHANNELS`) · `components/types.ts` (`ChannelField`, `MediaCaps`, `ChannelProbe`, `ChannelAccount`, `ChannelRow`) · `lib/channelSessions.ts` (merge `/api/inbox` threads by channel_kind+channel_id+sender → `src/lib/channelSessions.ts`). The live sessions panel moved to `src/components/ChannelSessions.tsx`.

**chat**: `components/Chat.tsx` (shim; explains `impl/` was renamed from `legacy/` because a dead-code report mistook it for a duplicate) · `impl/Chat.tsx` (the chat surface) · `impl/message.tsx` (`MessageRow`, `UserBubble` with edit, `AssistantBubble`) · `impl/conversation.tsx` (`ConversationItem`, `EmptyState`, `QueuePanel`, `lastAssistantTools`) · `impl/context.tsx` (context gauge chip/modal, `CompactionNote`, cached catalog) · `impl/pickers.tsx` (`ExecutionProfilePicker`, `ConversationPersona`, `PromptLauncher`, `FallbackNote`, `SteerNote`, `TurnMeta`, `SummaryDivider`) · `impl/useChatSession.ts` · `impl/useComposer.ts` (draft + staged attachments) · `impl/useContextWindow.ts` (scroll pinning) · `impl/useConversationControls.ts` (sidebar filter) · `impl/useConversationRouting.ts` (pinned routing chain from `/api/routing`) · `impl/useSteering.ts` (steer/note) · `impl/useVoice.ts` (auto-speak via server TTS with browser fallback).

**configcenter**: the feature folder is gone — the view moved to `src/components/configcenter/` (`ConfigCenter.tsx` re-export, `page.tsx` with `ConfigCenter`/`FieldRow`/reload-boundary summaries/agent-config scope labels, `types.ts` with `FieldType`/`ApplyMode`/`Field`/`ValueEntry`), and `lib/configbackup.ts` (persona+prompts+routing bundle for ⌘K export/import) moved to `src/lib/configbackup.ts`.

**connections**: `components/Connections.tsx` (shim) · `components/page.tsx` (`Connections`, `ConnectivityStrip`).

**council**: `components/Council.tsx` · `lib/council.ts` (pure `council.*` fold: seats, rounds, opinions, progress) · `lib/councilStore.ts` (module-level store: `startCouncilRun`, `ingestCouncilEvent`, `applyCouncilResult`, `hydrateCouncilRun`, `useCouncilStore`, `genCouncilCorr`).

**data**: `components/Data.tsx` (barrel re-export) · `components/page.tsx` (the legacy view, now reading the shared rules and opening the shared record dialog) · `src/lib/data.ts` (the rules and the wire views, **V2-3f-3**) · `src/lib/datalakedate.ts` (lenient date keys because the lake stores fields verbatim) · the V2 surface is `src/components/v2/knowledge/data.tsx` with the shared record dialog in `data-dialogs.tsx`; `features/data/lib/` is gone (**V2-3f-3**).

**execution-profiles**: `components/ExecutionProfiles.tsx` (shim) · `components/page.tsx` (the legacy view — its own two-column layout, no form: it opens the two shared dialogs) · `src/lib/executionprofiles.ts` (V2-3e-2b moved the rules AND the types UP out of the feature; `components/types.ts` is deleted).

**govern**: `components/Approvals.tsx` (the legacy card page — it keeps its own layout until V2-4, but it no longer owns the rules) · `src/lib/approvals.ts` (V2-3d-1 moved the derivations UP out of the feature: `PendingApproval`, `ApprovalHistoryRow`, `approvalLabel`, `approvalToolLine`, `approvalHistoryLabel`, `approvalStatusTone`, `approvalEffectTone`, `approvalEventMatches`, `approvalHistoryRows`, `approvalHistoryCounts`, the seconds→milliseconds clocks, the confidence/ambiguity labels, the badge cap, the unread-queue label and the shared `useApprovalsQueue` reader) · `src/components/v2/govern/approvals.tsx` (the V2 two-table row) · `src/components/v2/govern/approvals-bell.tsx` (the one bell both shells render).

**incidents**: `components/IncidentPage.tsx` · `lib/incidents.ts` (incident meta from events/autonomy items, resolution presets/history, delegate/force-chain drafts and validation → `src/lib/incidents.ts`) · `lib/incidentevents.ts` (`isIncidentFamilyEvent`, badge items, summaries → `src/lib/incidentevents.ts`) · `lib/incidentnav.ts` (`#incident/<id>` → `src/lib/incidentnav.ts`). The badge primitives (`IncidentBadges`, `incidentPhaseBadgeClass`) moved to `src/components/IncidentBadges.tsx`.

**jarvis**: `components/Jarvis.tsx`.

**knowledge**: `components/Research.tsx`, `components/Analyst.tsx`, `components/Reflect.tsx` (the legacy pages keep their own chrome for the legacy shell and read their rules from `src/lib/knowledge.ts`; the V2 surfaces live in `src/components/v2/knowledge/research.tsx`, `analyst.tsx`, `reflect.tsx` and are wired into the App's V2 dispatch — **V2-3f-1**).

**market**: `components/Market.tsx` (shim) · `components/page.tsx` (view) · `src/lib/market.ts` (V2-3e-2a moved the whole module UP; `features/market/lib/` is deleted).

**mcp**: `components/Mcp.tsx` (shim) · `components/page.tsx` (view, `CATALOG` presets, `NewServerForm`, validators `serverNameOk/urlOk`, parsers `splitArgs/parseEnv/parseHeaders`) · `components/types.ts` (`MCPServer`, `CatalogCategory`, `CatalogEntry`).

**memory**: `components/Memory.tsx` (barrel: `Memory` from `./page`, the shared rules from `@/lib/memory`, `TeachFactForm` / `ReviseFactForm` from the shared V2 dialogs) · `components/page.tsx` (the legacy view, now reading the shared rules and opening the shared dialogs) · `lib/memory.ts` (the rules moved UP in **V2-3f-5**) · V2 surface: `src/components/v2/knowledge/memory.tsx` with the shared teach/revise dialogs in `components/v2/knowledge/memory-dialogs.tsx` (**V2-3f-5**).

**models**: `components/Models.tsx` (shim) · `components/page.tsx` (Models & Keys view) · `lib/models.ts` (catalog flatten/filter/group, `pinnedOptions`, `findModelContext`, `modelHealth`, `fmtContext` → `src/lib/models.ts`).

**observe**: `components/MissionControl.tsx`.

**overseer**: `components/Overseer.tsx` — the legacy panel page keeps its own layout (and its `Advanced` folds) until V2-4, but it no longer owns the rules: `overseerShouldRefresh` and every other derivation moved UP to `src/lib/oversight.ts` in V2-3d-3 (see §6.4) · `src/components/v2/govern/oversight.tsx` (the V2 four-table row).

**policy**: `components/Policy.tsx` (shim) · `components/page.tsx` (`Policy`, and the three forms re-exported from their new home) — the legacy card page keeps its own layout until V2-4, but it no longer owns the rules or the modals · `src/lib/policy.ts` (V2-3d-2 moved the derivations UP out of the feature: the trust ladder `POLICY_LEVELS`/`policyLevelTone`/`policyLevelLabel`/`policyLevelShort`, the ask modes `POLICY_MODES`/`policyModeTone`/`policyModeLabel`, `policyLevelRows`, `policyPosture`, `policyCapabilityNames`, the deny-rule spec `policyDenyRuleValid`/`policyDenyRuleSpec`/`policyDenyRemovable`, the three verdicts `policyDecisionOutcome`/`policyRedactOutcome`/`policyLogVerdict`, `policyDeniedByCapability` and the shared `usePolicyShow` reader) · `src/components/v2/govern/policy.tsx` (the V2 row) · `src/components/v2/govern/policy-dialogs.tsx` (the five forms and their five Radix dialogs, opened by both surfaces).

**runs**: `components/Runs.tsx` (view, `useRunsPager`, `runBucket/runCounts/runMatches`, `RUN_PAGE_SIZE`) · `lib/rundetail.ts` (assemble tool calls across `policy.decision`/`tool.invoked`/`tool.result` by `call_id`, `mergeEvents`, `deriveDetail` → `src/lib/rundetail.ts`) · `lib/runfocus.ts` (cross-view "open this run" signal → `src/lib/runfocus.ts`) · `lib/runnav.ts` (`#runs/<correlation_id>` addressing → `src/lib/runnav.ts`).

**sandbox**: `components/Sandbox.tsx` — its rules (`isBuildNoise`, the fold, the filter, both window sizes, `downloadText` and the delete confirmation) moved up to `lib/sandbox.ts` in V2-3e-1; the page keeps its own chrome and reads them.

**schedules**: `components/Schedules.tsx` (shim) · `components/page.tsx` (view — the card list; the create/edit **form** moved to `components/v2/automate/schedule-form.tsx` in V2-3c-2, and this page opens that form) · the wire types, counts, attention reasons, health passports, system-task presets/fallbacks, `SCHEDULE_ROW_WINDOW` **and the form's derivations** (intent hint, payload contract, cadence phrase, time conversions) live in `src/lib/schedules.ts` (V2-3c-1 moved them up out of `features/`; the form's joined them in V2-3c-2). `components/types.ts` is gone — `ScheduleTarget` moved to `src/lib/schedules.ts` with the rest.

**setup**: `components/Setup.tsx` (shim; overlay + page modes) · `components/page.tsx` (wizard) · `lib/setup.ts` (`providerKeyEnv`, `anyCredentialed`, `rankProviders`, chain/fallback/task-routing helpers).

**skills**: `components/Skills.tsx` (shim) · `components/page.tsx` (the legacy view — its own cards, stacked lifecycle bar and two panels; it draws no form and owns no rule) · `src/lib/skills.ts` (V2-3e-3 moved the rules UP out of the feature: the census, the tones, the filter, the workshop queue, `scanSkill`, `lineDiff` / `diffSkillAgainstParent`, every window, the usage sentences, `SKILL_ACTIONS` / `skillActionConfirm`, the import payload and `skillRowKeys`) · `src/components/v2/fleet/skills-dialogs.tsx` (the one author/revise dialog both shells open) · `src/components/v2/fleet/use-skills.ts` (the data machine and the per-library scan/diff memo).

**standing**: `components/Standing.tsx` (shim) · `components/page.tsx` (view, `NewOrderForm`, `EditOrderForm`, attention/frequency/resume issue helpers, `initiativeEnforcement`).

**voice**: `components/Voice.tsx` · `components/VoiceSetup.tsx` · `lib/voiceSession.ts` (hands-free state machine with injected `VoiceIO`; `createBrowserVoiceIO` = MediaRecorder/AudioContext/VAD/wake word) · `lib/sentenceChunker.ts` (streaming text → speakable sentences, skips code fences) · `lib/voiceStatus.ts` (`getVoiceReadiness` via `/api/voice/status`, browser capabilities; browser SpeechRecognition is only for wake word, never an STT fallback) · `lib/voiceCatalog.ts` (curated OpenAI-audio-compatible STT/TTS providers and voices). The feature's barrel is gone: `transcribeAudio`, `lib/tts.ts` and `lib/speech.ts` moved to the shared layer (`src/lib/voice.ts`, `src/lib/tts.ts`, `src/lib/speech.ts`) because `components/MicButton.tsx` needs them and the shared layer may not reach up into a feature.

**workflows**: `components/Workflows.tsx` (shim re-exporting page helpers) · `components/page.tsx` (the LIST only — the node configuration form, the copilot, the run history and the create flow moved to `components/v2/automate/workflow-{node-panel,copilot,runs,create}.tsx` in V2-3c-6a, and the React Flow graph and the editor around it moved to `components/v2/automate/workflow-{graph,canvas}.tsx` in V2-3c-6b; this page renders the V2 canvas and re-exports `toFlow`/`fromFlow`/`portsForNode` from their new homes) · `components/types.ts` (`Wf`, `WfNode`, `WfEdge`, `WfSettings`, `WfTemplate`, `WfRun`…) · `components/Chains.tsx` (Fallback Chains view, `ChainUsage`) · `lib/chains.ts` (pure chain reducers: `isChainRef`, `chainRef`, `validateChainName`, rename/delete/move → `src/lib/chains.ts`) · `src/lib/workflows.ts` (the wire types, the chain kinds, the counts, the name rule) · `src/lib/workflownav.ts` (the `#workflows/<name>` address) · `src/lib/workflowcanvas.ts` (the field table, the reliability rules, the node summary, the run fold, the node ports, the new workflow's starting graph) · `src/components/v2/automate/workflow-nodes.tsx` (the node-type catalogue: label, icon, tone) · `src/components/v2/automate/workflow-graph.tsx` (the React Flow host, the node view, the palette, `toFlow`/`fromFlow`) · `src/components/v2/automate/workflow-canvas.tsx` (the editor: the live arc, the save and run paths, the toolbar).

**world**: `components/World.tsx` (barrel re-export) · `components/page.tsx` (the legacy view, now reading the shared rules and opening the shared dialogs; `components/types.ts` is gone — the type lives in `src/lib/world.ts`) · the V2 surface is `src/components/v2/knowledge/world.tsx` with the three shared dialogs in `world-dialogs.tsx` and the rules in `src/lib/world.ts` (**V2-3f-2**).

### 6.6 Tests (189 files, grouped)

- `src/lib/*.test.ts`, `src/app/**/*.test.ts`, `features/*/lib/*.test.ts` — pure-logic unit tests (node env).
- `src/components/**/*.test.tsx`, `features/*/components/*.test.tsx` — jsdom component tests via Testing Library (one per view; `Runs.pager.test.tsx`, `chatStore.cancel.test.tsx`, `RunDetail.steer.test.tsx`, `files.treecache.test.ts`, `conductorStore.retention.test.ts` cover specific regressions).
- `components/missing-smoke.test.tsx` — smoke for AdvancedToggle, ModelChip, Panel skeleton, Markdown XSS escaping.
- Voice: `voiceSession.browser.test.ts` etc., all under the 100% coverage ratchet.
- Guard tests at `src/` root: see §8.

---

## 7. Key flows

### 7.1 Page load

1. Daemon prints `http://host:port/?token=…`; browser loads `index.html` + hashed assets (CSP `'self'`).
2. `api.ts` scrubs the token from the URL into memory.
3. `AuthGate` → `GET /api/authmeta` → lock screen or app.
4. `EventsProvider` → `GET /api/sse-token` → `new EventSource("/events?st=…")`.
5. `GlobalActivityProvider` → `GET /api/runs` seed; `ChatProvider` loads conversations from localStorage + `GET /api/config`.
6. App → `GET /api/version`, `GET /api/catalog` (setup needed?), resolves `location.hash` → lazy view chunk → view fetches its endpoints.

### 7.2 Chat turn

1. `send(intent)` → append user `Msg` + empty `ChatTurn`; `streamRun` `POST /api/run` with history (summary-folded).
2. Response is `text/event-stream`; each `data:` frame → `foldChatFrame` → re-render the assistant bubble (timeline, tool chips, model, fallback notes).
3. Concurrently the same run's events arrive on `/events` → GlobalActivity/ActivityChip/FleetNowBar/Inspector update.
4. `done` frame finalizes; queued messages auto-send (`dequeueFront`); auto-speak via `/api/tts` if enabled. Stop → abort + `/api/cancel_run`.

### 7.3 Navigation

`click row` → `onSelect(row.views[0].id)` → `setActive` (alias-resolve) → `goToView` sets hash → `hashchange` → `viewFromHash` → keyed remount → `Suspense` → view. ⌘K/`openAgent`/`openIncident`/help chips all reduce to setting the hash.

---

## 8. Guard tests and e2e

### 8.1 Vitest guards (all 43 assertions pass on the current tree)

| Test | Enforces |
|---|---|
| `src/nav.test.ts` | 8 section labels in fixed order (Talk, Observe, Automate, Govern, Agents, Knowledge, Connect, Admin); view ids unique and NAV = flattened groups; **≤ 6 rows per section**; unique non-empty rows; `rowForView` consistent; representative view→section mappings; Agents and Roster stay separate rows; labels operators know; a multi-view row's label must match its first tab's render; every `VIEW_ALIASES` source is not live and its target is live; every view has >2 keyword synonyms beyond its label; real ⌘K queries resolve (§3.5); no live entry renders `REMOVED_VIEW`; `REMOVED_VIEW_IDS` non-empty; **no component rendered by two nav entries** (the rule that retired activity/replay/prompts). |
| `src/nav-docs.test.ts` | Every "N sections / rows / destinations / sidebar entries / views / nav items" number in prose of `README.md`, `docs/CONSOLE-IA.md`, `docs/CONSOLE.md` equals what `nav.tsx` measures (8 / 27 / 36); fenced code blocks are exempt ("prose is normative, fences are illustrative"); asserts non-empty extraction first. Its header still says "currently RED by design" — stale; it is green. |
| `src/consoledoc.test.ts` | `docs/CONSOLE.md` "The views, at a glance" section names every section (bold), every row and every view label, and no stale section names (Converse, Monitor, Automation, Observe, Build — unless live). |
| `src/designsystem.test.ts` | Over `src/components/**` **and `src/features/**`**: one titled-section primitive (no hand-rolled `grid size-8 … rounded-lg border` icon plate outside `ui/section-panel`); no private `*ToneCls = {` maps outside `lib/tone`; no local `Metric/Tile/Stat/StatCard` functions outside `ui/metric-widget`; no `humanSize/fmtBytes/formatBytes`; no hand-rolled pill toggle buttons outside `ui/segmented`; no stat tiles repeating ≥2 filter-chip labels; `<Page title>` must relate to the nav label; tone opacities snap to border 30/40/60 and bg 5/10/15/20; no `content: null` TabNav-as-filter; no own `text-gradient` `<h2>` inside `<Page>`. |
| `src/boundaries.test.ts` | The module boundaries: **R1** a feature does not import another feature (`features/X` → `features/Y`); **R2** the shared layer (`components/`, `lib/`) does not import `features/`. The `ALLOWED` list is the debt ledger and it is **empty** — an unlisted crossing fails, and so does a listed crossing that no longer happens. |
| `src/e2enav.test.ts` | Parses `e2e/webui.spec.ts` `openView(section, item[, row])` calls and checks each names a real section/row/facet; the section lists pinned in `views.spec.ts` (`const GROUPS = [...] as const`) and `webui.spec.ts` (`for (const job of [...])`) equal `NAV_GROUPS` labels in order. |
| `src/app/help/help.test.ts` | Help topic for every NAV id + `agent` + `incident`; no orphan topics; each topic substantial (intro >40 chars, sections with body, item desc >20 chars); `related` ids resolve; unknown id → `FALLBACK_TOPIC`. |
| `vitest.voice-coverage.config.ts` | 100% coverage on Voice/Jarvis sources. |
| `knip` (`npm run deadcode`) | No unused files/exports/deps (test imports count as usage). |

### 8.2 Playwright e2e (`frontend/e2e/`, against a real keyless daemon booted by `scripts/webui-e2e.{sh,ps1}` with `AGEZT_DEMO_ECHO=1`, isolated `AGEZT_HOME`, Web UI on :18787)

| Spec | Covers |
|---|---|
| `webui.spec.ts` | Deep: truthful Jarvis/Voice readiness without speech providers; shell + live SSE indicator; all 8 sections reachable; Chat; Standing orders; Runs run detail ("Final answer", `[echo] hello e2e`); World; Autonomy (Beat now, cadence, dial); Schedules (daemon cron presets); Policy (Test decision, Secret redaction); Agents (Presence/Next wake/Spend today/"How does this run?"); zero console errors under CSP. |
| `views.spec.ts` | Wide: walks every section → row → tab read from the DOM; asserts `[data-view-root]` is non-empty and no console errors; ≥35 views visited (`SKIP` = "Flow Studio", now a non-existent label). Exists because an uncontrolled `TabNav` once blanked Dashboard/Runs/Status while all unit tests passed. |
| `nav-audit.spec.ts` | Every nav view renders real content (no "This view was retired" placeholder, no stuck "Loading…"); retired ids resolve to their alias targets. |
| `nav-screenshots.spec.ts` | Saves `.tmp/nav-screenshots/<id>.png` per view for eyeball review (`scripts/nav-screenshots.ps1`, :18800). |
| `api-keys.spec.ts` | Models & Keys, Connections, Channels, Voice, Setup mount cleanly with the shared api-keys primitives (`scripts/webui-smoke.ps1`, :18789). |

### 8.3 Static scripts (`frontend/scripts/`)

| Script | What it does |
|---|---|
| `dump-nav.cjs` | Parses `nav.tsx` bindings, resolves each render target to a source file and prints PASS/FAIL per row. |
| `audit-nav-shape.cjs` | Per-section/row view-count report from `nav.tsx` text. |
| `audit-help-coverage.cjs` | Regex cross-check of NAV ids vs help topic keys (superseded by `help.test.ts`; its `SKIP_KEYS` includes real-looking ids like `agent`, `alerts`). |

---

## 9. Extension points

- **Add a view**: create `features/<area>/components/<Name>.tsx` (use `Page`, `SectionPanel`, `StatTile`, `Segmented`, `Disclosure`, `lib/tone`, `app/format`); add a `lazyNamed` binding and a `NavItem{id,label,icon,render,keywords}` in an existing row (or a new row; keep ≤6 rows per section) in `nav.tsx`; add the module to `knip.json` `entry`; add a `HelpTopic` under the matching `app/help/<section>.ts`; update the counts/maps in `README.md`, `docs/CONSOLE.md` ("The views, at a glance") and `docs/CONSOLE-IA.md` (nav-docs/consoledoc fail otherwise); keywords need >2 non-label words. e2e picks it up from the DOM automatically. Rebuild and commit `kernel/webui/dist`.
- **Retire / rename a view**: remove it from `NAV_GROUPS`, add `VIEW_ALIASES[old] = target` (and optionally `REMOVED_VIEW_IDS`), delete or move its help topic (orphan check), update docs counts and `e2e/nav-audit.spec.ts` / `nav-screenshots.spec.ts` lists.
- **New paginated list**: add a wrapper next to `useAgentsPager` in `app/cursor-pager/cursorPager.ts` (pick `itemsKey` + `idKey`), render `LoadMoreFooter`; without server cursors use a `*_WINDOW = 60` client window.
- **New live reaction**: `const { subscribe } = useEvents(); useEffect(() => subscribe(fn), [subscribe])`; filter by `kind`/`subject`, debounce, refetch. For state that must outlive the view, use a module-level store above the router (pattern: `councilStore`, `chatStore`, `runfocus`) and ingest from `App.tsx`.
- **New API-key / OAuth entry**: use `@/components/apikeys` (`ApiKeyField`, `KeyListItem`, `useApiKeySubmit`, `ChatGPTSignInCard`).
- **New ⌘K action**: append to `actions` in `App.tsx` `commands` with `group: "Action"` and keywords.
- **New appearance pref**: mirror `lib/theme.ts` (module state + listeners + `useSyncExternalStore` + pre-paint apply in `main.tsx`), add it to `lib/appearance.ts`.

---

## 10. Gotchas / invariants

- **The view id is the permanent address.** Hash, help-topic key and ⌘K id never change on reorganisation; rows/tabs are presentation only. A retired id must alias, never fall through (the fallback looks like "the app lost the page").
- **Fallback view is `mission`, not chat.** `viewFromHash` comments still say "falling back to chat", and App comments call `NAV[0]` "Chat"; `NAV[0]` is actually `jarvis`. Code is authoritative.
- **Unseen-alert badge cannot be acknowledged.** `App.tsx` resets `seenAlerts` only when `active === "alerts"`, but `alerts` is now an alias to `runs`, so `active` never equals `"alerts"`; the Observe rail badge (`unseenAlerts`) only ever grows within a session. `SectionNav`'s per-row badge keyed on row id `"alerts"` is dead (no such row). `AlertBell` keeps its own counter and resets on click, so the header bell is fine.
- **Two different `Advanced` components**: `ui/disclosure.tsx` `Advanced` (collapsible fold, used by views) vs `ui/advanced.tsx` `Advanced` (renders only in global Advanced mode; production-unused). Import the right one.
- **The shared layer may not reach up into a feature.** `components/` and `lib/` sit below `features/`, so a shared component that needs a feature's helper needs that helper in `lib/`. `src/boundaries.test.ts` enforces this (R2) and the feature-to-feature rule (R1); both ledgers are empty.
- **`designsystem.test.ts` scans `src/components/` and `src/features/`** (W5.3 widened it). Turning it on over the views found two real copies — a local `Metric` in `features/observe/components/MissionControl.tsx` and a local `Stat` in `features/jarvis/components/Jarvis.tsx` — both now use the shared `<StatTile>`.
- **Not every view uses `Page`.** Chat and Jarvis (intentionally headerless), plus MissionControl, EventFeed, Approvals, Research, Analyst, Reflect, Backups and the Setup page render their own shells — the "every nav view sits on Page" claim from the responsive overhaul no longer holds after the Day 25/26 re-adds.
- **Monaco vs CSP.** `lib/monaco.ts` points the loader at `cdn.jsdelivr.net`, while the daemon CSP is `script-src 'self'; connect-src 'self'`. Under the embedded daemon the editor bundle cannot load, so operators see `MonacoView`'s `<pre>` fallback; the real editor only appears under `vite dev` (no CSP). Self-hosting `monaco-editor/min/vs` is the documented fix.
- **`lib/files.ts` stub fallback** (pre-"Slice 5") still returns a deterministic fake tree on 404 even though `kernel/webui/files_route*.go` now exists — a misconfigured route would show fake files instead of an error.
- **Token handling**: never put the console token in storage or URLs; SSE uses the ephemeral `/api/sse-token` value (`st=`). Password-only sessions rely on the cookie; "strict mode" needs both.
- **No global 401 interceptor**; `AuthGate` is the only gate. A session that expires mid-use surfaces as per-view errors, not a redirect to Login.
- **Events buffer is 300 newest.** Anything needing history must fetch `/api/journal` or a list endpoint; the buffer is for live UI only. `NotifyToggle` deliberately ignores backfill.
- **`useCursorPager` dedup**: rows without an id are always kept; ids are compared as strings.
- **`AnimatedNumber` under jsdom** only settles on the initial render (rAF does not fire) — do not wrap shared metric widgets in it or count-based view tests break.
- **Dist must be rebuilt and committed** with every frontend change (CI `frontend-dist-in-sync`); rebase conflicts in `kernel/webui/dist` are resolved by `npm run build` + `git add dist`, never by hand-merging hashed files.
- **Voice coverage config is path-pinned**; moving a voice/Jarvis file requires updating `vitest.voice-coverage.config.ts` or the 100% ratchet silently covers nothing (it already happened once).
- **`help/system.ts` and `help/knowledge.ts` both define `skills`**; the spread order in `help.ts` makes `system.ts` win.
- **Stale comments to distrust**: `cursorPager.ts` says `usePanel` polls/retries (it does not); `AgentPage.tsx` lists 11 tabs (there are 6 grouped tabs); `Workflows.tsx` mentions `features/workflows/index.ts` (does not exist); `views.spec.ts` skips "Flow Studio" (no such view since Day 23); `nav-docs.test.ts` says it is RED (it is green); `FileManagerWorkspace.tsx` says it is reached from `Files.tsx` (now Artifacts' workspace mode).

---

## 11. Dependencies and layering

- Intended layering: `app/*` (core) ← `lib/*` + `components/*` (shared) ← `features/*` (domains) ← `nav.tsx` / `App.tsx`.
- **Actual inversions**: none — W5.3 paid all 67 (35 feature → feature, 32 shared layer → feature) by moving the shared pieces down into `src/lib/` and `src/components/`. `src/boundaries.test.ts` keeps it that way.
- **Feature cycles**: none — the two that existed (`agents ↔ incidents`, `autonomy ↔ incidents`) came from the shared helpers both sides needed, and those helpers now live in `src/lib/`. What remains between features is a one-way edge at most.
- **Production-unreferenced modules** (imported only by their own tests; knip treats tests as usage so it stays green): none — W5.3 deleted the nine that were here (`lib/{catalog,insights,routingSuggest,snapshot,telemetry,toolbox}.ts`, `components/{FlightRecorder,JarvisPresenceCard}.tsx`, `components/ui/advanced.tsx`) and the chain that fell with them (`lib/replay.ts` + its test, whose only consumer was `FlightRecorder`). `lib/conductor.ts` + `lib/conductorStore.ts` are reached only through App's write-only `ingestConductorEvent` (the Conductor view is retired). These are leftovers of retired views (Catalog, Insights, Routing, Backup snapshot, Toolbox, Conductor, Dashboard), not guards.
- Backend coupling: every path in §3.4 is served by `kernel/webui` (direct routes: files, artifacts, rollback, transcribe, tts, voice status, session/login, OAuth) or proxied to `kernel/controlplane` — see [03-control-plane-and-http.md](03-control-plane-and-http.md). Domain semantics: runs/agent loop [04](04-agent-runtime.md); policy/routing/keys/config [05](05-governance-routing-security.md); memory/world/datalake/board/artifacts [06](06-data-memory-state.md); schedules/standing/pulse/market/MCP/ACP/workflows/channels/voice [07](07-autonomy-and-extensibility.md); providers [08](08-providers.md); channels [09](09-channels.md); tools [10](10-tools.md).
