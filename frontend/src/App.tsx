import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Bot, X, RefreshCw } from "lucide-react";
import { postAction, getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { ingestCouncilEvent } from "@/lib/councilStore";
import { ingestConductorEvent } from "@/lib/conductorStore";
import { attentionAlertCount } from "@/lib/alerts";
import { useGlobalActivity } from "@/lib/globalActivity";
import { CommandPalette } from "@/components/CommandPalette";
import { HelpDrawer } from "@/components/HelpDrawer";
import { Inspector, InspectorClosedBar } from "@/components/Inspector";
import { MiniChat } from "@/components/MiniChat";
import { Vitals } from "@/components/Vitals";
import { FleetNowBar } from "@/components/FleetNowBar";
import { useUI } from "@/components/ui/feedback";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CommandItem } from "@/lib/commands";
import { toggleTheme } from "@/lib/theme";
import { toggleAdvanced } from "@/lib/advanced";
import { useChat } from "@/lib/chatStore";
import { focusRun } from "@/lib/runfocus";
import { agentSlugFromHash, openAgent } from "@/lib/agentnav";
import { incidentIdFromHash } from "@/lib/incidentnav";
import { runIdFromHash, openRun } from "@/lib/runnav";
import { goToView } from "@/lib/nav";
import { exportAppearance, parseAppearanceJSON, applyAppearanceBundle } from "@/lib/appearance";
import { parseConfigBundle, fetchConfigBundle, applyConfigBundle } from "@/lib/configbackup";
import { downloadText } from "@/app/export";
import { ConsoleName } from "@/components/ConsoleName";
import { anyCredentialed, type SetupCatalog } from "@/lib/setup";
import { SectionNav, Header, ViewTabs } from "@/components/AppNav";
// The V2 shell — the redesigned frame, behind the `?v2=1` flag. The old shell
// below keeps serving by default; the flag is the only difference between
// them (docs/CONSOLE-V2-PLAN.md §6).
import { v2Enabled } from "@/lib/v2flag";
import { AppShell } from "@/components/v2/shell";
import { CommandPalette as CommandPaletteV2 } from "@/components/v2/command-palette";
import { LoadingState } from "@/components/ui/v2/page";
// The V2 Talk surface — the Chat page, the docked chat peek and Jarvis. Voice
// is a MODE of Chat in V2 (docs/CONSOLE-V2-PLAN.md §4.2, C2), so `voice`
// resolves to Chat rather than to a destination of its own.
import { v2TalkMode, v2ViewFor } from "@/components/v2/talk/routing";
import { useChatSession } from "@/features/chat/impl/useChatSession";

// The Voice cockpit is a LAZY chunk: the nav loads it on demand today, and a
// static import here would pull the whole voice feature (the session, the
// catalogue, the chunker) into the initial bundle for every operator — a
// regression the legacy console does not have.
const Voice = lazy(() =>
  import("@/features/voice/components/Voice").then((m) => ({ default: m.Voice })),
);

// The V2 Talk surfaces are lazy chunks too — see the note where they are used.
const TalkSurface = lazy(() =>
  import("@/components/v2/talk/surface").then((m) => ({ default: m.TalkSurface })),
);
const ChatPeek = lazy(() =>
  import("@/components/v2/talk/peek").then((m) => ({ default: m.ChatPeek })),
);
const JarvisV2 = lazy(() =>
  import("@/components/v2/talk/jarvis").then((m) => ({ default: m.JarvisV2 })),
);
// The V2 Observe surfaces (V2-3b): the Mission Control cockpit, the Live
// Stream and the Timeline. They are lazy chunks for the same reason the Talk
// surfaces are: the legacy console still serves the old ones, so these must
// not sit in the initial bundle.
const MonitorV2 = lazy(() =>
  import("@/components/v2/observe/monitor").then((m) => ({ default: m.MonitorV2 })),
);
const LiveStreamV2 = lazy(() =>
  import("@/components/v2/observe/live-stream").then((m) => ({ default: m.LiveStreamV2 })),
);
// The V2 Runs row and the run's own page (V2-3b2). Two lazy chunks: the
// table and the detail are separate surfaces with separate addresses, and
// neither belongs in the initial bundle while the legacy console still
// serves the old Runs view.
const RunsV2 = lazy(() =>
  import("@/components/v2/observe/runs").then((m) => ({ default: m.RunsV2 })),
);
const RunDetailV2 = lazy(() =>
  import("@/components/v2/observe/run-detail").then((m) => ({ default: m.RunDetailV2 })),
);
// The V2 Schedules row (V2-3c-1): the trigger fleet as a TABLE. A lazy chunk,
// for the same reason as the Runs row — the legacy console still serves the
// old Schedules view.
const SchedulesV2 = lazy(() =>
  import("@/components/v2/automate/schedules").then((m) => ({ default: m.SchedulesV2 })),
);
// The V2 Standing orders row (V2-3c-3): the durable wake rules as a TABLE,
// with the create/edit form the legacy console page also opens.
const StandingV2 = lazy(() =>
  import("@/components/v2/automate/standing").then((m) => ({ default: m.StandingV2 })),
);
// The V2 Autonomy row (V2-3c-4): the daemon's own diary as a TABLE, above the
// pulse console — the one the legacy console page renders too.
const AutonomyV2 = lazy(() =>
  import("@/components/v2/automate/autonomy").then((m) => ({ default: m.AutonomyV2 })),
);
// The V2 Workflows row (V2-3c-5): the graphs as a TABLE. The canvas behind it
// is reached by ADDRESS, not by a component-to-component call. Its PANELS are
// the V2 ones (V2-3c-6a — the node form, the copilot, the run history and the
// create flow) and so is its GRAPH (V2-3c-6b — the React Flow host, the node
// view and the palette). The table reads the address itself, so it is the
// table, the canvas or the create flow depending on what the address says.
const WorkflowsV2 = lazy(() =>
  import("@/components/v2/automate/workflows").then((m) => ({ default: m.WorkflowsV2 })),
);
// The V2 Approvals row (V2-3d-1): the human-in-the-loop queue as a TABLE of
// what is waiting plus one of what was already decided, with the decision
// context the legacy cards never showed. A lazy chunk, for the same reason as
// the Automate rows — the legacy console still serves its own Approvals page.
const ApprovalsV2 = lazy(() =>
  import("@/components/v2/govern/approvals").then((m) => ({ default: m.ApprovalsV2 })),
);
// The V2 Policy row (V2-3d-2): the trust ladder as a posture sentence plus the
// exceptions that break it, the hard-deny floor as a table that says why a rule
// cannot be removed, and the decision log as a paged table whose rows open the
// run they came from. A lazy chunk for the same reason as the rows above.
const PolicyV2 = lazy(() =>
  import("@/components/v2/govern/policy").then((m) => ({ default: m.PolicyV2 })),
);
// The V2 Overseer row (V2-3d-3): the supervisory dashboard as tables — what is
// running, who is asking for help, and the roster with the quick actions the
// legacy page buried in a fold. A lazy chunk for the same reason as the rows
// above.
const OverseerV2 = lazy(() =>
  import("@/components/v2/govern/oversight").then((m) => ({ default: m.OverseerV2 })),
);
// The V2 Council row (V2-3d-4): the seats as a table, a question box that says
// what its round count means, and the deliberation the legacy page also renders
// (one implementation, two shells). A lazy chunk for the same reason as the rows
// above.
const CouncilV2 = lazy(() =>
  import("@/components/v2/govern/council").then((m) => ({ default: m.CouncilV2 })),
);
// The V2 Sandbox row (V2-3e-1): what the agents built as a TABLE of projects,
// with the census in tiles above it and one project's files below it. A lazy
// chunk for the same reason as the rows above.
const SandboxV2 = lazy(() =>
  import("@/components/v2/fleet/sandbox").then((m) => ({ default: m.SandboxV2 })),
);
// The V2 Marketplace row (V2-3e-2a): the catalogue as a TABLE, with the census
// in tiles above it and the pack's own page in the shared dialog. A lazy chunk
// for the same reason as the rows above.
const MarketV2 = lazy(() =>
  import("@/components/v2/fleet/market").then((m) => ({ default: m.MarketV2 })),
);
// The V2 Execution Profiles row (V2-3e-2b): the profiles as a TABLE, the census
// in tiles above it, the health checks in a section of their own, and the two
// configuration forms in the shared dialogs. A lazy chunk for the same reason
// as the rows above.
const ExecutionProfilesV2 = lazy(() =>
  import("@/components/v2/fleet/execution-profiles").then((m) => ({
    default: m.ExecutionProfilesV2,
  })),
);
// The V2 Skills row (V2-3e-3): the library as a TABLE, the census in tiles above
// it, the workshop queue and the idle list as sections of their own, and the
// author form in the shared dialog. A lazy chunk for the same reason as the rows
// above.
const SkillsV2 = lazy(() =>
  import("@/components/v2/fleet/skills").then((m) => ({ default: m.SkillsV2 })),
);
// The V2 Directory row (V2-3e-5): every agent and automation the console knows
// about as one TABLE, with the census in tiles above it and the entity's own
// details in the expanding row. A lazy chunk for the same reason as the rows
// above.
const FleetDirectoryV2 = lazy(() =>
  import("@/components/v2/fleet/directory").then((m) => ({ default: m.FleetDirectoryV2 })),
);
// The V2 Roster row (V2-3e-6a): the identities as one TABLE, the buckets as the
// filter row, and the two confirmations in the shared dialogs. The create/edit
// FORM is V2-3e-6b, so this row has no "New agent" and no "Edit" — the legacy
// shell still carries them. A lazy chunk for the same reason as the rows above.
const RosterV2 = lazy(() =>
  import("@/components/v2/fleet/roster").then((m) => ({ default: m.RosterV2 })),
);
// The V2 Thinking Partners (V2-3f-1): the first slice of the Knowledge
// section. Research asks the planner, Analyst reads the journal and Reflect
// reads the memory audit with the journal — three small views over the rules
// in `lib/knowledge.ts`, which the legacy pages read too (R2).
const ResearchV2 = lazy(() =>
  import("@/components/v2/knowledge/research").then((m) => ({ default: m.ResearchV2 })),
);
const AnalystV2 = lazy(() =>
  import("@/components/v2/knowledge/analyst").then((m) => ({ default: m.AnalystV2 })),
);
const ReflectV2 = lazy(() =>
  import("@/components/v2/knowledge/reflect").then((m) => ({ default: m.ReflectV2 })),
);
// The V2 World row (V2-3f-2): the second slice of the Knowledge section —
// the entities, relations and operations log, with the three shared write
// dialogs the legacy page opens too (`components/v2/knowledge/world-dialogs`).
const WorldV2 = lazy(() =>
  import("@/components/v2/knowledge/world").then((m) => ({ default: m.WorldV2 })),
);
// The V2 Data Lake row (V2-3f-3): the third slice of the Knowledge section —
// the collections and their records, with the shared record editor the legacy
// page opens too (`components/v2/knowledge/data-dialogs`).
const DataV2 = lazy(() =>
  import("@/components/v2/knowledge/data").then((m) => ({ default: m.DataV2 })),
);
// The V2 Artifacts row (V2-3f-4): the fourth slice of the Knowledge section —
// the artifact gallery by category and its 3-pane workspace mode, with the
// shared preview dialog the legacy page opens too
// (`components/v2/knowledge/artifacts-viewer`).
const ArtifactsV2 = lazy(() =>
  import("@/components/v2/knowledge/artifacts").then((m) => ({ default: m.ArtifactsV2 })),
);
// The V2 Memory row (V2-3f-5): the fifth and last slice of the Knowledge
// section — the record list, the operator profile, the hygiene tiles and the
// write history, with the shared teach/revise dialogs the legacy page opens
// too (`components/v2/knowledge/memory-dialogs`).
const MemoryV2 = lazy(() =>
  import("@/components/v2/knowledge/memory").then((m) => ({ default: m.MemoryV2 })),
);
// The V2 Models & Keys row (V2-3g-1): the first slice of the Connect section —
// the provider catalog as a TABLE (keyed first), each row expanding its own
// keyring and model table, with the shared add-key dialog the legacy page
// opens too (`components/v2/connect/models-dialogs`).
const ModelsV2 = lazy(() =>
  import("@/components/v2/connect/models").then((m) => ({ default: m.ModelsV2 })),
);
// The V2 Routing row (V2-3g-2): the named fallback chains as sections — each
// ladder a table, the default star, the usage badges, and the shared rename
// and delete dialogs the legacy page opens too
// (`components/v2/connect/chains-dialogs`).
const ChainsV2 = lazy(() =>
  import("@/components/v2/connect/chains").then((m) => ({ default: m.ChainsV2 })),
);
// The V2 Channels row (V2-3g-3): the communication channels as a grid of
// sections — status/roundtrip badges, transport/direction/media, the account
// manager, the shared connect dialog the legacy page opens too
// (`components/v2/connect/channels-dialogs`), and the delivery log.
const ChannelsV2 = lazy(() =>
  import("@/components/v2/connect/channels").then((m) => ({ default: m.ChannelsV2 })),
);
// The V2 Integrations rows (V2-3g-4): the last surface of the Connect
// section — MCP Servers (the server table, the preset catalogue and the shared
// register dialog the legacy page opens too), ACP Agents (the inventory cards
// and host disclosure), and Connections (the Status/Provider Keys cockpit).
const McpV2 = lazy(() =>
  import("@/components/v2/connect/mcp").then((m) => ({ default: m.McpV2 })),
);
const AcpV2 = lazy(() =>
  import("@/components/v2/connect/acp").then((m) => ({ default: m.AcpV2 })),
);
const ConnectionsV2 = lazy(() =>
  import("@/components/v2/connect/connections").then((m) => ({
    default: m.ConnectionsV2,
  })),
);
// The V2 Admin rows (V2-3h): the last section before the cut — Setup (the
// first-run wizard, also the overlay when the flag is on), Config Center (the
// schema-driven settings, the quick deck and the agent runtime config) and
// Backups (the rollback checkpoints and the shared restore dialog the legacy
// page opens too).
const SetupV2 = lazy(() =>
  import("@/components/v2/admin/setup").then((m) => ({ default: m.SetupV2 })),
);
const ConfigCenterV2 = lazy(() =>
  import("@/components/v2/admin/configcenter").then((m) => ({
    default: m.ConfigCenterV2,
  })),
);
const BackupsV2 = lazy(() =>
  import("@/components/v2/admin/backup").then((m) => ({ default: m.BackupsV2 })),
);
import {
  NAV,
  NAV_GROUPS,
  VIEW_ALIASES,
  groupForView,
  isV2OnlyView,
  rowForView,
  sectionForView,
  viewFromHash,
  Setup,
  AgentPage,
  IncidentPage,
} from "@/nav";

/**
 * The view a hash resolves to.
 *
 * In V2 a folded id resolves to the view that owns it — `voice` is a MODE of
 * Chat, not a destination of its own (§4.2, C2). A V2-ONLY view (the
 * Timeline, V2-3b) has no surface in the legacy console, so without the flag
 * it lands on Mission Control: an address that lands on the closest real
 * thing beats an address that lands on nothing.
 */
function resolveActiveView(raw: string, v2: boolean): string {
  const resolved = v2 ? v2ViewFor(raw) : raw;
  return !v2 && isV2OnlyView(resolved) ? "mission" : resolved;
}

export default function App() {
  // The V2 shell is opt-in through `?v2=1`. The flag is a QUERY parameter, not
  // a hash: the hash is the address of a view and must keep meaning the same
  // thing in both shells.
  const [v2] = useState(() => v2Enabled(location.search));
  // The active view. In V2, a folded id resolves to the view that owns it —
  // `voice` is a MODE of Chat, not a destination of its own (§4.2, C2).
  const [active, setActiveRaw] = useState(() => {
    const raw = viewFromHash();
    return resolveActiveView(raw, v2Enabled(location.search));
  });
  const [hashKey, setHashKey] = useState(() => location.hash);
  // The agent currently addressed by `#agent/<slug>` (M960), or null on a normal
  // view. When set, the main area renders the full-page AgentPage instead of the
  // active nav view.
  const [agentSlug, setAgentSlug] = useState<string | null>(() => agentSlugFromHash(location.hash));
  const [incidentId, setIncidentId] = useState<string | null>(() => incidentIdFromHash(location.hash));
  // The run currently addressed by `#runs/<correlation_id>` (V2-3b2), or null
  // on a normal view. When set, the main area renders the run's own page
  // instead of the Runs table — the same shape as the agent and incident
  // detail routes above.
  const [runId, setRunId] = useState<string | null>(() => runIdFromHash(location.hash));
  const { newChat } = useChat();
  const [paletteOpen, setPaletteOpen] = useState(false);
  // MiniChat is now a floating panel that opens on demand from the header,
  // the Cmd+K "New chat" action, or the first-run setup wizard. It used to be
  // tied to a "chat" nav view that has since been retired (Day 25 cleanup) —
  // `setActive("chat")` would leave the operator on a wrong page. The new
  // contract: MiniChat is an overlay, owned by this state, and the main view
  // doesn't move when it opens.
  //
  // In V2 this state drives the DOCKED peek instead (O3): the same chat, in a
  // column beside the content rather than a panel over it.
  const [miniChatOpen, setMiniChatOpen] = useState(false);
  // Page-aware help drawer (M920): one global toggle, content follows `active`.
  const [helpOpen, setHelpOpen] = useState(false);
  // Collapsible debug inspector (Ctrl+Shift+I) — LLM calls, tool traces, live events.
  const [inspectorOpen, setInspectorOpen] = useState(false);
  // Recent runs offered as ⌘K "Open run" commands (fulfils the palette's promise).
  // Refreshed whenever the palette opens so the list is current without polling.
  const [recentRuns, setRecentRuns] = useState<{ correlation_id?: string; intent?: string; status?: string }[]>([]);
  // Build provenance (M971): the daemon's semver + git revision, shown in the
  // sidebar footer so it's unambiguous which build is actually running (the
  // semver alone can't distinguish two dev builds).
  const [build, setBuild] = useState<{ version?: string; revision?: string; built?: string; build_modified?: boolean } | null>(null);
  // Every roster agent offered as a ⌘K "Open agent" command, so any created
  // agent's identity page is one keystroke away from anywhere (M967).
  const [paletteAgents, setPaletteAgents] = useState<{ slug: string; name?: string; system?: boolean; retired?: boolean }[]>([]);
  // Two-level nav (M974): the section whose items the secondary list shows. It
  // follows the active view's section, but a rail click can browse another
  // section without navigating yet.
  const [navSection, setNavSection] = useState<string>(() => groupForView[viewFromHash()] || NAV_GROUPS[0].id);
  // Mobile nav drawer (below lg, where the two-level sidebar is hidden).
  const [navDrawerOpen, setNavDrawerOpen] = useState(false);
  const navDrawerRef = useRef<HTMLDivElement>(null);
  // Make the drawer a real modal (it claims aria-modal): move focus in, trap Tab,
  // lock background scroll, and restore focus to the opener on close.
  //
  // This is the OLD shell's drawer. The V2 shell draws its drawer with Radix,
  // which ships the focus trap, the scroll lock and the focus restore — so
  // this hand-rolled modal is not run when the V2 shell is on.
  useEffect(() => {
    if (!navDrawerOpen || v2) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusables = () =>
      navDrawerRef.current
        ? Array.from(
            navDrawerRef.current.querySelectorAll<HTMLElement>(
              'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null)
        : [];
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setNavDrawerOpen(false);
        return;
      }
      if (e.key === "Tab") {
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      prevFocused?.focus?.();
    };
  }, [navDrawerOpen]);
  const { connected, events, subscribe } = useEvents();
  const { state: activityState, summary: activitySummary } = useGlobalActivity();
  const ui = useUI();

  // Live LLM call counter for the inspector badge.
  const [activeLlmCount, setActiveLlmCount] = useState(0);
  useEffect(() => {
    return subscribe((ev) => {
      const k = ev.kind;
      if (k === "llm.request") setActiveLlmCount((c) => c + 1);
      else if (k === "llm.response") setActiveLlmCount((c) => Math.max(0, c - 1));
    });
  }, [subscribe]);

  // Feed council.* events into the module-level council store (M987) from the app
  // level, so a deliberation keeps assembling even when the Council view isn't
  // mounted — letting the operator navigate away and return mid-run.
  useEffect(() => subscribe(ingestCouncilEvent), [subscribe]);
  useEffect(() => subscribe(ingestConductorEvent), [subscribe]);

  // Keyboard shortcut: Ctrl+Shift+I toggles the debug inspector.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "I" && e.ctrlKey && e.shiftKey) {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Fetch the daemon's build provenance once for the sidebar footer (M971).
  useEffect(() => {
    getJSON("/api/version")
      .then(setBuild)
      .catch(() => {});
  }, []);

  // Keep the secondary nav list pointed at the active view's section (M974), so
  // navigating (incl. via ⌘K or a deep link) reveals the right item list.
  const activeGroupId = groupForView[active] || NAV_GROUPS[0].id;
  useEffect(() => {
    setNavSection(activeGroupId);
  }, [activeGroupId]);
  const shownGroup = NAV_GROUPS.find((g) => g.id === navSection) || NAV_GROUPS[0];

  // Unseen-alert badge on the Alerts nav item (M779): count the critical/warning alerts
  // in the live buffer so the cockpit flags "something needs attention" from anywhere —
  // not only when you happen to open the Alerts tab. Opening that tab marks them seen.
  const liveAlertCount = useMemo(() => attentionAlertCount(events, { nowMs: Date.now() }), [events]);
  const [seenAlerts, setSeenAlerts] = useState(0);
  useEffect(() => {
    if (active === "alerts") setSeenAlerts(liveAlertCount);
  }, [active, liveAlertCount]);
  const unseenAlerts = Math.max(0, liveAlertCount - seenAlerts);

  // The global badge is seeded from the daemon before SSE folding, so work that
  // began before this browser opened is still visible from every view.
  const activeRunCount = activitySummary.running;

  const current = NAV.find((n) => n.id === active) || NAV[0];
  const View = current.render;

  // First-run setup (M816): auto-open the full-screen wizard until the catalog
  // reports at least one usable provider. API-key providers become usable when a
  // key exists; keyless/local providers become usable when they are runnable.
  // Once dismissed for this install, it stays quiet until opened from nav.
  const [needsSetup, setNeedsSetup] = useState(false);
  useEffect(() => {
    if (localStorage.getItem("agezt.setup.skipped") === "1") return;
    getJSON("/api/catalog")
      .then((c) => setNeedsSetup(!anyCredentialed(c)))
      .catch(() => {});
  }, []);
  // Hidden inputs behind the ⌘K "Import appearance" / "Import configuration" commands.
  const appearanceFileRef = useRef<HTMLInputElement>(null);
  const configFileRef = useRef<HTMLInputElement>(null);

  async function importAppearanceFile(file: File) {
    try {
      const bundle = parseAppearanceJSON(await file.text());
      applyAppearanceBundle(bundle);
      ui.toast(`Appearance imported (${Object.keys(bundle).join(", ")})`, "success");
    } catch (e) {
      ui.toast(`Import failed: ${(e as Error).message}`, "error");
    }
  }

  // Export the daemon-side config (default identity + prompt templates + routing) as one bundle.
  async function exportConfig() {
    try {
      const bundle = await fetchConfigBundle();
      downloadText("agezt-config.json", JSON.stringify(bundle, null, 2), "application/json");
    } catch (e) {
      ui.toast(`Export failed: ${(e as Error).message}`, "error");
    }
  }

  // Restore a daemon-config bundle: apply each section it carries to the daemon.
  async function importConfigFile(file: File) {
    try {
      const applied = await applyConfigBundle(parseConfigBundle(await file.text()));
      ui.toast(`Config imported: ${applied.join(", ")}`, "success");
    } catch (e) {
      ui.toast(`Import failed: ${(e as Error).message}`, "error");
    }
  }

  // Deep-linkable views: setActive also reflects into the URL hash, so views are
  // bookmarkable and the browser back/forward buttons move between them.
  //
  // VIEW_ALIASES is resolved HERE as well as in viewFromHash. Without it, an
  // in-app navigation into a retired id (a help chip, a vital, a Vitals row)
  // stores an id that NAV cannot resolve, so App renders `NAV[0]` — Chat — until
  // the hash round-trip corrects it a tick later. That is the failure the
  // VIEW_ALIASES comment warns about: a link that "looks exactly like the app
  // losing the page".
  const setActive = (id: string) => {
    const target = NAV.some((n) => n.id === id) ? id : VIEW_ALIASES[id] || id;
    // In V2 a folded id resolves to the view that owns it (`voice` → Chat),
    // but the HASH keeps the id the operator asked for — `#voice` stays a real
    // address, and the mode switch reads it.
    setActiveRaw(resolveActiveView(target, v2));
    setAgentSlug(null); // leaving any agent detail route for a normal nav view
    setIncidentId(null); // leaving any incident detail route for a normal nav view
    setRunId(null); // leaving the run's own page for a normal nav view
    // goToView is a no-op when the destination already matches the current
    // hash (and that includes the strip-`#` normalisation this branch used
    // to do inline) — so dropping the manual equality check is safe.
    goToView(target);
  };
  // Sync when the hash changes externally (back/forward, manual edit, openAgent).
  useEffect(() => {
    function onHash() {
      const raw = viewFromHash();
      setActiveRaw(resolveActiveView(raw, v2));
      setAgentSlug(agentSlugFromHash(location.hash));
      setIncidentId(incidentIdFromHash(location.hash));
      setRunId(runIdFromHash(location.hash));
      setHashKey(location.hash);
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [v2]);

  // ⌘K / Ctrl+K opens the command palette from anywhere; "?" toggles the help
  // drawer — but never while the operator is typing in a field.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const t = e.target as HTMLElement | null;
        const typing =
          t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || !!t?.isContentEditable;
        if (!typing) {
          e.preventDefault();
          setHelpOpen((o) => !o);
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Refresh the recent-runs list each time the palette opens, so "Open run …"
  // commands reflect what just happened. Best-effort — a fetch failure just leaves
  // the previous list (or none).
  useEffect(() => {
    if (!paletteOpen) return;
    let live = true;
    getJSON("/api/runs")
      .then((d) => {
        if (live) setRecentRuns((d.runs || []).filter((r) => r.correlation_id).slice(0, 8));
      })
      .catch(() => {});
    getJSON("/api/agents")
      .then((d) => {
        if (live) setPaletteAgents((d.profiles || []).filter((p) => p.slug));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [paletteOpen]);

  const commands = useMemo<CommandItem[]>(() => {
    // Views carry their nav-row label plus hand-written synonyms (nav.tsx) as
    // keywords, so ⌘K answers the question the operator actually types ("api
    // key", "cron", "deny") rather than only echoing words already on screen.
    //
    // A V2-ONLY view (the Timeline) is not offered in the LEGACY palette: the
    // legacy console has no surface for it, and a command that opens a
    // different page than its name is a worse lie than a missing command.
    const paletteNav = v2 ? NAV : NAV.filter((n) => !n.v2Only);
    const views: CommandItem[] = paletteNav.map((n) => ({
      id: `view-${n.id}`,
      label: n.label,
      group: sectionForView[n.id] || "Go to",
      hint: rowForView[n.id] && rowForView[n.id].views.length > 1 ? rowForView[n.id].label : undefined,
      keywords: `${rowForView[n.id]?.label || ""} ${n.keywords || ""}`,
      run: () => setActive(n.id),
    }));
    const actions: CommandItem[] = [
      {
        id: "act-new-chat",
        label: "New chat",
        group: "Action",
        keywords: "conversation thread compose ask message",
        run: () => {
          newChat();
          setMiniChatOpen(true);
        },
      },
      {
        id: "act-halt",
        label: "Halt all runs",
        group: "Action",
        keywords: "freeze stop emergency",
        run: async () => {
          const ok = await ui.confirm({
            title: "Freeze all in-flight runs?",
            message: "Every running and queued run is paused until you resume.",
            confirmLabel: "Halt",
            danger: true,
          });
          if (ok) {
            try {
              await postAction("/api/halt");
              ui.toast("All runs halted", "success");
            } catch (e) {
              ui.toast((e as Error).message, "error");
            }
          }
        },
      },
      {
        id: "act-resume",
        label: "Resume",
        group: "Action",
        keywords: "unpause continue",
        run: () =>
          postAction("/api/resume")
            .then(() => ui.toast("Resumed", "success"))
            .catch((e) => ui.toast((e as Error).message, "error")),
      },
      {
        id: "act-help",
        label: "Help for this page",
        group: "Action",
        keywords: "guide manual docs documentation how to explain",
        run: () => setHelpOpen(true),
      },
      {
        id: "act-theme",
        label: "Toggle theme",
        group: "Action",
        keywords: "dark light appearance",
        run: () => toggleTheme(),
      },
      {
        id: "act-advanced",
        label: "Toggle Advanced mode",
        group: "Action",
        keywords: "calm detail diagnostics expert verbose simple",
        run: () => toggleAdvanced(),
      },
      {
        id: "act-appearance-export",
        label: "Export appearance settings",
        group: "Action",
        keywords: "backup theme accent console name download settings",
        run: () => downloadText("agezt-appearance.json", JSON.stringify(exportAppearance(), null, 2), "application/json"),
      },
      {
        id: "act-appearance-import",
        label: "Import appearance settings",
        group: "Action",
        keywords: "restore theme accent console name upload settings",
        run: () => appearanceFileRef.current?.click(),
      },
      {
        id: "act-config-export",
        label: "Export configuration (default identity, prompt templates, routing)",
        group: "Action",
        keywords: "backup config identity prompt templates routing download daemon profile",
        run: () => void exportConfig(),
      },
      {
        id: "act-config-import",
        label: "Import configuration (default identity, prompt templates, routing)",
        group: "Action",
        keywords: "restore config identity prompt templates routing upload daemon profile",
        run: () => configFileRef.current?.click(),
      },
    ];
    // Recent runs → "Open run …" — jump straight to a run's detail from ⌘K.
    const runCmds: CommandItem[] = recentRuns.map((r) => ({
      id: `run-${r.correlation_id}`,
      label: r.intent?.trim() || r.correlation_id || "run",
      group: "Open run",
      keywords: `run ${r.status || ""} ${r.correlation_id || ""}`,
      run: () => {
        // V2 has a run's own ADDRESS (`#runs/<correlation_id>`), so ⌘K opens
        // that page. The legacy console has no such page — its run detail is
        // an expanded row — so it keeps the expand-and-scroll signal.
        if (v2) {
          openRun(r.correlation_id!);
          return;
        }
        focusRun(r.correlation_id!);
        setActive("runs");
      },
    }));
    // Roster agents → "Open agent …" — jump straight to any agent's identity
    // page from ⌘K (M967). Guardians and graveyard agents are tagged in keywords
    // so they're searchable too.
    const agentCmds: CommandItem[] = paletteAgents.map((a) => ({
      id: `agent-${a.slug}`,
      label: a.name && a.name !== a.slug ? `${a.name} (${a.slug})` : a.slug,
      group: "Open agent",
      keywords: `agent ${a.slug} ${a.name || ""} ${a.system ? "guardian system" : ""} ${a.retired ? "retired graveyard" : ""}`,
      run: () => openAgent(a.slug),
    }));
    return [...views, ...actions, ...agentCmds, ...runCmds];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui, newChat, recentRuns, paletteAgents, v2]);

  // The Talk session: the chat engine the V2 Talk surface draws. It is created
  // HERE — the application layer — because the shared V2 layer may not import
  // a feature (src/boundaries.test.ts, R2). One session, so the full page and
  // the docked peek are two windows onto the SAME conversation.
  const chatSession = useChatSession();

  // The Talk mode the hash addresses: `#voice` is Chat in voice mode (§4.2,
  // C2 — one capability, one surface, one entry point).
  const talkMode = v2TalkMode(hashKey.replace(/^#\/?/, "").split("?")[0]);

  // The V2 Talk surfaces. Chat and Jarvis are drawn by the V2 layer; every
  // other view keeps its legacy implementation until it migrates (V2-3b..h).
  //
  // They are LAZY chunks: the Talk surface sits behind a flag and the peek is
  // closed by default, so neither belongs in the initial bundle. (The legacy
  // chat is lazy for the same reason — the nav loads it on demand.)
  const v2TalkView =
    v2 && active === "chat" ? (
      <TalkSurface
        session={chatSession}
        variant="page"
        mode={talkMode}
        onModeChange={(m) => goToView(m === "voice" ? "voice" : "chat")}
        voicePane={
          <Suspense fallback={<LoadingState label="Voice" />}>
            <Voice />
          </Suspense>
        }
      />
    ) : v2 && active === "jarvis" ? (
      <JarvisV2 />
    ) : null;

  // The V2 Observe surfaces (V2-3b). Mission Control and the Live Stream are
  // drawn by the V2 layer; the Runs row keeps its legacy implementation until
  // V2-3b2 migrates it.
  //
  // The TIMELINE is not here: it is a NEW view with its own nav row, and its
  // render comes from `nav.tsx` — so it renders through `<View />` like any
  // other view, and the legacy console never reaches it (a V2-only id lands
  // on Mission Control there).
  const v2ObserveView =
    v2 && active === "mission" ? (
      <MonitorV2 />
    ) : v2 && active === "feed" ? (
      <LiveStreamV2 />
    ) : null;

  // The V2 Runs row (V2-3b2): a TABLE of runs, and — when the hash addresses
  // one run — that run's own page. The two are separate surfaces with separate
  // addresses: the list stays a list, and the run has an address of its own
  // (`#runs/<correlation_id>`, see `lib/runnav.ts`).
  const v2RunView =
    v2 && active === "runs" ? (runId ? <RunDetailV2 runId={runId} /> : <RunsV2 />) : null;

  // The V2 Automate surfaces (V2-3c). The Schedules row is a TABLE of the
  // trigger fleet (V2-3c-1) with its create/edit form (V2-3c-2), the
  // Standing orders row is a TABLE of the durable wake rules with the same
  // one-form discipline (V2-3c-3), and the Autonomy row is a TABLE of the
  // daemon's own diary above the shared pulse console (V2-3c-4).
  //
  // The Workflows row (V2-3c-5) is a TABLE of the graphs, and it hands off to
  // the canvas through an ADDRESS (`#workflows/<name>`). V2-3c-6b moved the
  // GRAPH itself to the V2 layer, so the table now reads the address itself
  // and switches between the table, the canvas and the create flow — the
  // App no longer keeps a workflow address of its own.
  const v2AutomateView =
    v2 && active === "schedules" ? (
      <SchedulesV2 />
    ) : v2 && active === "standing" ? (
      <StandingV2 />
    ) : v2 && active === "autonomy" ? (
      <AutonomyV2 />
    ) : v2 && active === "workflows" ? (
      <WorkflowsV2 />
    ) : null;

  // The V2 Govern surfaces (V2-3d). The Approvals row is a TABLE of the
  // requests waiting for a decision and one of the decisions already made
  // (V2-3d-1); the Policy row is the trust ladder, the hard-deny floor and the
  // decision log (V2-3d-2); the Overseer row is what is running, who is asking
  // for help and the roster's quick actions (V2-3d-3); the Council row is the
  // seats, the question and the deliberation (V2-3d-4). The approvals BELL is
  // shared by both shells.
  const v2GovernView =
    v2 && active === "approvals" ? (
      <ApprovalsV2 />
    ) : v2 && active === "policy" ? (
      <PolicyV2 />
    ) : v2 && active === "overseer" ? (
      <OverseerV2 />
    ) : v2 && active === "council" ? (
      <CouncilV2 />
    ) : null;

  // The V2 Fleet surfaces (V2-3e). The Sandbox row is a TABLE of the projects the
  // agents built (V2-3e-1), the Marketplace row is a TABLE of the packs they
  // can be given (V2-3e-2a), the Execution Profiles row is a TABLE of what
  // they can run under (V2-3e-2b), the Skills row is a TABLE of what they
  // have learned (V2-3e-3), the Agents row is the Directory — one TABLE of
  // every agent and automation (V2-3e-5) — and the Roster row is the durable
  // identities as one TABLE with the two confirmations in the shared dialogs
  // (V2-3e-6a; the create/edit form is V2-3e-6b); the rest of the section keeps
  // its legacy implementation until its own slice moves it.
  //
  // The legacy Agents page carries a second tab (Live: the run gallery and the
  // delegation graph) that this slice does NOT move, so under `?v2=1` the Agents
  // row is the Directory alone — the Runs row already answers "what is executing
  // now". The legacy shell is untouched and still has both tabs.
  const v2FleetView =
    v2 && active === "sandbox" ? (
      <SandboxV2 />
    ) : v2 && active === "market" ? (
      <MarketV2 />
    ) : v2 && active === "execution-profiles" ? (
      <ExecutionProfilesV2 />
    ) : v2 && active === "skills" ? (
      <SkillsV2 />
    ) : v2 && active === "agents" ? (
      <FleetDirectoryV2 />
    ) : v2 && active === "roster" ? (
      <RosterV2 />
    ) : null;

  // The V2 Knowledge surfaces (V2-3f-1, V2-3f-2, V2-3f-3, V2-3f-4 and
  // V2-3f-5): the three Thinking Partners, the World row, the Data Lake row,
  // the Artifacts row (its gallery and its file-manager mode) and the Memory
  // row — the last surface of the section, so no Knowledge row is left on the
  // legacy implementation while the V2 flag is on.
  const v2KnowledgeView =
    v2 && active === "memory" ? (
      <MemoryV2 />
    ) : v2 && active === "world" ? (
      <WorldV2 />
    ) : v2 && active === "data" ? (
      <DataV2 />
    ) : v2 && active === "artifacts" ? (
      <ArtifactsV2 />
    ) : v2 && active === "research" ? (
      <ResearchV2 />
    ) : v2 && active === "analyst" ? (
      <AnalystV2 />
    ) : v2 && active === "reflect" ? (
      <ReflectV2 />
    ) : null;

  // The V2 Connect surfaces (V2-3g-1, V2-3g-2, V2-3g-3, V2-3g-4). Models & Keys
  // is the provider catalog, its keyring and its models; Routing is the
  // fallback chains, whose rename and delete dialogs are shared with the legacy
  // page; Channels is the channel grid, whose connect dialog is shared with the
  // legacy page; Integrations is MCP Servers, ACP Agents and Connections — the
  // last surface of the section, which closes Connect.
  const v2ConnectView =
    v2 && active === "models" ? (
      <ModelsV2 />
    ) : v2 && active === "chains" ? (
      <ChainsV2 />
    ) : v2 && active === "channels" ? (
      <ChannelsV2 />
    ) : v2 && active === "mcp" ? (
      <McpV2 />
    ) : v2 && active === "acp" ? (
      <AcpV2 />
    ) : v2 && active === "connections" ? (
      <ConnectionsV2 />
    ) : null;

  // The V2 Admin surfaces (V2-3h): Setup (the wizard view and the first-run
  // overlay), Config Center and Backups — the last section of the slice walk,
  // so no Admin row is left on the legacy implementation while the V2 flag is
  // on.
  const v2AdminView =
    v2 && active === "setup" ? (
      <SetupV2 />
    ) : v2 && active === "configcenter" ? (
      <ConfigCenterV2 />
    ) : v2 && active === "backup" ? (
      <BackupsV2 />
    ) : null;

  // The view body — the shell owns the frame, the app owns the view. It is the
  // same element in both shells, so the `data-view-root` marker the e2e suite
  // asserts against means the same thing in either.
  //
  // The keyed remount makes each view fade + rise in on navigation, and the
  // `#agent/<slug>` detail route (M960) takes over the main area.
  const viewBody = (
    <div
      key={incidentId ? `incident/${incidentId}` : agentSlug ? `agent/${agentSlug}` : hashKey || active}
      data-view-root
      data-view={incidentId ? "incident" : agentSlug ? "agent" : v2 && runId ? "run" : active}
      className="view-enter min-h-0 flex-1"
    >
      <Suspense
        fallback={
          v2 ? (
            <LoadingState label={incidentId ? "Incident" : agentSlug ? "Agent" : current.label} />
          ) : (
            <RouteLoading label={incidentId ? "Incident" : agentSlug ? "Agent" : current.label} />
          )
        }
      >
        {incidentId ? (
          <IncidentPage incidentId={incidentId} onNavigate={setActive} />
        ) : agentSlug ? (
          <AgentPage slug={agentSlug} onNavigate={setActive} />
        ) : v2TalkView ? (
          v2TalkView
        ) : v2ObserveView ? (
          v2ObserveView
        ) : v2RunView ? (
          v2RunView
        ) : v2AutomateView ? (
          v2AutomateView
        ) : v2GovernView ? (
          v2GovernView
        ) : v2FleetView ? (
          v2FleetView
        ) : v2ConnectView ? (
          v2ConnectView
        ) : v2AdminView ? (
          v2AdminView
        ) : v2KnowledgeView ? (
          v2KnowledgeView
        ) : (
          <View />
        )}
      </Suspense>
    </div>
  );

  return (
    <TooltipProvider delayDuration={200}>
    <div className="flex h-full flex-col relative">
      {v2 ? (
        <CommandPaletteV2 open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commands} />
      ) : (
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commands} />
      )}
      <HelpDrawer
        open={helpOpen}
        viewId={agentSlug ? "agent" : active}
        title={agentSlug ? undefined : current.label}
        group={
          agentSlug
            ? "Agents"
            : rowForView[active] && rowForView[active].views.length > 1
              ? `${sectionForView[active]} · ${rowForView[active].label}`
              : sectionForView[active]
        }
        icon={agentSlug ? Bot : current.icon}
        onClose={() => setHelpOpen(false)}
        onNavigate={setActive}
      />
      {needsSetup && (
        <Suspense fallback={<RouteLoading label="Setup" />}>
          {v2 ? (
            <SetupV2
              overlay
              onDone={() => {
                setNeedsSetup(false);
                setMiniChatOpen(true);
              }}
              onSkip={() => {
                localStorage.setItem("agezt.setup.skipped", "1");
                setNeedsSetup(false);
              }}
            />
          ) : (
            <Setup
              overlay
              onDone={() => {
                setNeedsSetup(false);
                setMiniChatOpen(true);
              }}
              onSkip={() => {
                localStorage.setItem("agezt.setup.skipped", "1");
                setNeedsSetup(false);
              }}
            />
          )}
        </Suspense>
      )}
      <input
        ref={appearanceFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importAppearanceFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={configFileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importConfigFile(f);
          e.target.value = "";
        }}
      />
      {!v2 && (
        <MiniChat
          controlledOpen={miniChatOpen}
          onOpenChange={setMiniChatOpen}
        />
      )}
      {v2 ? (
        <AppShell
          active={active}
          onSelect={setActive}
          navSection={navSection}
          onNavSectionChange={setNavSection}
          connected={connected}
          chatActive={miniChatOpen}
          activeRunCount={activeRunCount}
          unseenAlerts={unseenAlerts}
          inspectorOpen={inspectorOpen}
          activeLlmCount={activeLlmCount}
          build={build}
          onOpenChat={() => setMiniChatOpen((v) => !v)}
          onOpenPalette={() => setPaletteOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          peek={
            <Suspense fallback={null}>
              <ChatPeek
                open={miniChatOpen}
                onOpenChange={setMiniChatOpen}
                session={chatSession}
                mode={talkMode}
                onModeChange={(m) => goToView(m === "voice" ? "voice" : "chat")}
              />
            </Suspense>
          }
        >
          {viewBody}
        </AppShell>
      ) : (
        <>
      <Header
        connected={connected}
        chatActive={miniChatOpen}
        activeRunCount={activeRunCount}
        inspectorOpen={inspectorOpen}
        activeLlmCount={activeLlmCount}
        onNavigate={setActive}
        onOpenNav={() => setNavDrawerOpen(true)}
        onOpenChat={() => setMiniChatOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onToggleInspector={() => setInspectorOpen((v) => !v)}
      />
      <Vitals onNavigate={setActive} />
      <FleetNowBar onNavigate={setActive} activityState={activityState} />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Two-level nav (M974): a big-icon section RAIL then a secondary LIST
            of that section's views. On lg+ it is a fixed sidebar; below lg it is
            hidden and reached through the hamburger → drawer (M1002). */}
        <nav className="hidden shrink-0 lg:flex lg:border-r lg:border-border">
          <SectionNav
            navSection={navSection}
            setNavSection={setNavSection}
            activeGroupId={activeGroupId}
            shownGroup={shownGroup}
            active={active}
            onSelect={setActive}
            unseenAlerts={unseenAlerts}
            activeRunCount={activeRunCount}
            build={build}
          />
        </nav>
        <main className="flex min-h-0 flex-1 flex-col overflow-auto p-3 pb-7 sm:p-4 sm:pb-7">
          {/* Row tabs (2026-09 IA): sibling views folded into one destination.
              Rendered outside the keyed container so switching facets doesn't
              re-animate the strip itself. */}
          {!incidentId && !agentSlug && <ViewTabs active={active} onSelect={setActive} />}
          {viewBody}
        </main>
      </div>
        </>
      )}
    </div>
    {/* Mobile nav drawer (below lg): slides in from the left over a fading
        overlay; tapping a view navigates and closes it. The V2 shell draws its
        own drawer with Radix, so this one belongs to the old shell only. */}
    {!v2 && navDrawerOpen && (
      <div className="fixed inset-0 z-[120] lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
        <div className="modal-overlay absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => setNavDrawerOpen(false)} />
        <div ref={navDrawerRef} className="nav-drawer-in absolute inset-y-0 left-0 flex max-w-[85vw] flex-col border-r border-border bg-background shadow-2xl shadow-black/40">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <ConsoleName />
            <button
              onClick={() => setNavDrawerOpen(false)}
              className="inline-flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel hover:text-foreground"
              aria-label="Close navigation menu"
            >
              <X className="size-5" />
            </button>
          </div>
          <SectionNav
            navSection={navSection}
            setNavSection={setNavSection}
            activeGroupId={activeGroupId}
            shownGroup={shownGroup}
            active={active}
            onSelect={(id) => {
              setActive(id);
              setNavDrawerOpen(false);
            }}
            unseenAlerts={unseenAlerts}
            activeRunCount={activeRunCount}
            build={build}
          />
        </div>
      </div>
    )}
    {!v2 && (inspectorOpen ? (
      <div className="absolute bottom-0 left-0 right-0 z-40 flex flex-col">
        <Inspector open onClose={() => setInspectorOpen(false)} />
      </div>
    ) : (
      <div className="absolute bottom-0 left-0 right-0 z-40">
        <InspectorClosedBar onOpen={() => setInspectorOpen(true)} activeLlmCount={activeLlmCount} />
      </div>
    ))}
    </TooltipProvider>
  );
}

function RouteLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full min-h-[240px] items-center justify-center">
      <div className="inline-flex items-center gap-2 rounded-lg bg-card px-3 py-2 text-sm text-muted shadow-e1">
        <RefreshCw className="size-4 animate-spin" />
        Loading {label}...
      </div>
    </div>
  );
}
