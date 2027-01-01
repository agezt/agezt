import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { Bot } from "lucide-react";
import { postAction, getJSON } from "@/app/api";
import { useEvents } from "@/app/events";
import { useCaughtUp } from "@/app/events/caught-up";
import { ingestCouncilEvent } from "@/lib/councilStore";
import { ingestConductorEvent } from "@/lib/conductorStore";
import { useAlertFeed } from "@/app/alerts";
import { useAgents } from "@/components/v2/observe/people";
import { useGlobalActivity } from "@/lib/globalActivity";
import { HelpDrawer } from "@/components/HelpDrawer";
import { useUI } from "@/components/feedback";
import type { CommandItem } from "@/lib/commands";
import { toggleTheme } from "@/lib/theme";
import { toggleAdvanced } from "@/lib/advanced";
import { useChat } from "@/lib/chatStore";
import { agentSlugFromHash, openAgent } from "@/lib/agentnav";
import { incidentIdFromHash } from "@/lib/incidentnav";
import { runIdFromHash, openRun } from "@/lib/runnav";
import { goToView } from "@/lib/nav";
import { exportAppearance, parseAppearanceJSON, applyAppearanceBundle } from "@/lib/appearance";
import { parseConfigBundle, fetchConfigBundle, applyConfigBundle } from "@/lib/configbackup";
import { downloadText } from "@/app/export";
import { anyCredentialed } from "@/lib/setup";
import { AppShell } from "@/components/v2/shell";
import { CommandPalette as CommandPaletteV2 } from "@/components/v2/command-palette";
import { LoadingState } from "@/components/ui/v2/page";
import { PageGuard } from "@/components/v2/page-guard";
// The V2 Talk surface — the Chat page, the docked chat peek and Jarvis. Voice
// is a MODE of Chat (docs/CONSOLE-V2-PLAN.md §4.2, C2), so `voice` resolves
// to Chat rather than to a destination of its own.
import { v2TalkMode, v2ViewFor } from "@/components/v2/talk/routing";
import { useChatSession } from "@/features/chat/impl/useChatSession";

// The Voice cockpit is a LAZY chunk: a static import here would pull the whole
// voice feature (the session, the catalogue, the chunker) into the initial
// bundle for every operator.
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
// surfaces are: no view belongs in the initial bundle.
const Home = lazy(() =>
  import("@/components/v2/home/home").then((m) => ({ default: m.Home })),
);
const AlertsV2 = lazy(() =>
  import("@/components/v2/observe/alerts").then((m) => ({ default: m.AlertsV2 })),
);
const HealthV2 = lazy(() =>
  import("@/components/v2/observe/health").then((m) => ({ default: m.HealthV2 })),
);
const LiveStreamV2 = lazy(() =>
  import("@/components/v2/observe/live-stream").then((m) => ({ default: m.LiveStreamV2 })),
);
// The Timeline (V2-3b, O4/O5): the NARRATIVE beside the raw firehose. It is a
// view of its own (`timeline`) and sits BESIDE the Live Stream, not instead of
// it: the Live Stream stays the raw diagnostic.
const TimelineV2 = lazy(() =>
  import("@/components/v2/observe/timeline").then((m) => ({ default: m.TimelineV2 })),
);
// The V2 Runs row and the run's own page (V2-3b2). Two lazy chunks: the
// table and the detail are separate surfaces with separate addresses.
const RunsV2 = lazy(() =>
  import("@/components/v2/observe/runs").then((m) => ({ default: m.RunsV2 })),
);
const RunDetailV2 = lazy(() =>
  import("@/components/v2/observe/run-detail").then((m) => ({ default: m.RunDetailV2 })),
);
// The V2 Schedules row (V2-3c-1): the trigger fleet as a TABLE.
const SchedulesV2 = lazy(() =>
  import("@/components/v2/automate/schedules").then((m) => ({ default: m.SchedulesV2 })),
);
// The V2 Standing orders row (V2-3c-3): the durable wake rules as a TABLE,
// with the create/edit form the create flow opens.
const StandingV2 = lazy(() =>
  import("@/components/v2/automate/standing").then((m) => ({ default: m.StandingV2 })),
);
// The V2 Autonomy row (V2-3c-4): the daemon's own diary as a TABLE, above the
// pulse console.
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
// what is waiting plus one of what was already decided.
const ApprovalsV2 = lazy(() =>
  import("@/components/v2/govern/approvals").then((m) => ({ default: m.ApprovalsV2 })),
);
// The V2 Policy row (V2-3d-2): the trust ladder as a posture sentence plus the
// exceptions that break it, the hard-deny floor as a table, and the decision
// log as a paged table whose rows open the run they came from.
const PolicyV2 = lazy(() =>
  import("@/components/v2/govern/policy").then((m) => ({ default: m.PolicyV2 })),
);
// The V2 Overseer row (V2-3d-3): the supervisory dashboard as tables — what is
// running, who is asking for help, and the roster with the quick actions.
const OverseerV2 = lazy(() =>
  import("@/components/v2/govern/oversight").then((m) => ({ default: m.OverseerV2 })),
);
// The V2 Council row (V2-3d-4): the seats as a table, a question box that says
// what its round count means, and the deliberation.
const CouncilV2 = lazy(() =>
  import("@/components/v2/govern/council").then((m) => ({ default: m.CouncilV2 })),
);
// The V2 Sandbox row (V2-3e-1): what the agents built as a TABLE of projects,
// with the census in tiles above it and one project's files below it.
const SandboxV2 = lazy(() =>
  import("@/components/v2/fleet/sandbox").then((m) => ({ default: m.SandboxV2 })),
);
// The V2 Marketplace row (V2-3e-2a): the catalogue as a TABLE, with the census
// in tiles above it and the pack's own page in the shared dialog.
const MarketV2 = lazy(() =>
  import("@/components/v2/fleet/market").then((m) => ({ default: m.MarketV2 })),
);
// The V2 Execution Profiles row (V2-3e-2b): the profiles as a TABLE, the census
// in tiles above it, the health checks in a section of their own, and the two
// configuration forms in the shared dialogs.
const ExecutionProfilesV2 = lazy(() =>
  import("@/components/v2/fleet/execution-profiles").then((m) => ({
    default: m.ExecutionProfilesV2,
  })),
);
// The V2 Skills row (V2-3e-3): the library as a TABLE, the census in tiles above
// it, the workshop queue and the idle list as sections of their own, and the
// author form in the shared dialog.
const SkillsV2 = lazy(() =>
  import("@/components/v2/fleet/skills").then((m) => ({ default: m.SkillsV2 })),
);
// The V2 Directory row (V2-3e-5): every agent and automation the console knows
// about as one TABLE, with the census in tiles above it and the entity's own
// details in the expanding row.
const FleetDirectoryV2 = lazy(() =>
  import("@/components/v2/fleet/directory").then((m) => ({ default: m.FleetDirectoryV2 })),
);
// The V2 Roster row (V2-3e-6a): the identities as one TABLE, the buckets as the
// filter row, and the two confirmations in the shared dialogs.
const RosterV2 = lazy(() =>
  import("@/components/v2/fleet/roster").then((m) => ({ default: m.RosterV2 })),
);
// The V2 Thinking Partners (V2-3f-1): Research asks the planner, Analyst reads
// the journal and Reflect reads the memory audit with the journal — three small
// views over the rules in `lib/knowledge.ts`.
const ResearchV2 = lazy(() =>
  import("@/components/v2/knowledge/research").then((m) => ({ default: m.ResearchV2 })),
);
const AnalystV2 = lazy(() =>
  import("@/components/v2/knowledge/analyst").then((m) => ({ default: m.AnalystV2 })),
);
const ReflectV2 = lazy(() =>
  import("@/components/v2/knowledge/reflect").then((m) => ({ default: m.ReflectV2 })),
);
// The V2 World row (V2-3f-2): the entities, relations and operations log, with
// the three shared write dialogs (`components/v2/knowledge/world-dialogs`).
const WorldV2 = lazy(() =>
  import("@/components/v2/knowledge/world").then((m) => ({ default: m.WorldV2 })),
);
// The V2 Data Lake row (V2-3f-3): the collections and their records, with the
// shared record editor (`components/v2/knowledge/data-dialogs`).
const DataV2 = lazy(() =>
  import("@/components/v2/knowledge/data").then((m) => ({ default: m.DataV2 })),
);
// The V2 Artifacts row (V2-3f-4): the artifact gallery by category and its
// 3-pane workspace mode, with the shared preview dialog
// (`components/v2/knowledge/artifacts-viewer`).
const ArtifactsV2 = lazy(() =>
  import("@/components/v2/knowledge/artifacts").then((m) => ({ default: m.ArtifactsV2 })),
);
// The V2 Memory row (V2-3f-5): the record list, the operator profile, the
// hygiene tiles and the write history, with the shared teach/revise dialogs
// (`components/v2/knowledge/memory-dialogs`).
const MemoryV2 = lazy(() =>
  import("@/components/v2/knowledge/memory").then((m) => ({ default: m.MemoryV2 })),
);
// The V2 Models & Keys row (V2-3g-1): the provider catalog as a TABLE (keyed
// first), each row expanding its own keyring and model table, with the shared
// add-key dialog (`components/v2/connect/models-dialogs`).
const ModelsV2 = lazy(() =>
  import("@/components/v2/connect/models").then((m) => ({ default: m.ModelsV2 })),
);
// The V2 Routing row (V2-3g-2): the named fallback chains as sections — each
// ladder a table, the default star, the usage badges, and the shared rename
// and delete dialogs (`components/v2/connect/chains-dialogs`).
const ChainsV2 = lazy(() =>
  import("@/components/v2/connect/chains").then((m) => ({ default: m.ChainsV2 })),
);
// The V2 Channels row (V2-3g-3): the communication channels as a grid of
// sections — status/roundtrip badges, transport/direction/media, the account
// manager, the shared connect dialog (`components/v2/connect/channels-dialogs`),
// and the delivery log.
const ChannelsV2 = lazy(() =>
  import("@/components/v2/connect/channels").then((m) => ({ default: m.ChannelsV2 })),
);
// The V2 Integrations rows (V2-3g-4): MCP Servers (the server table, the preset
// catalogue and the shared register dialog), ACP Agents (the inventory cards
// and host disclosure), and Connections (the Status/Provider Keys cockpit).
const McpV2 = lazy(() =>
  import("@/components/v2/connect/mcp").then((m) => ({ default: m.McpV2 })),
);
const BrowserSessionsV2 = lazy(() =>
  import("@/components/v2/connect/browser-sessions").then((m) => ({ default: m.BrowserSessionsV2 })),
);
const AcpV2 = lazy(() =>
  import("@/components/v2/connect/acp").then((m) => ({ default: m.AcpV2 })),
);
const ConnectionsV2 = lazy(() =>
  import("@/components/v2/connect/connections").then((m) => ({
    default: m.ConnectionsV2,
  })),
);
// The V2 Admin rows (V2-3h): Setup (the first-run wizard, also the overlay when
// no provider is credentialed), Config Center (the schema-driven settings, the
// quick deck and the agent runtime config) and Backups (the rollback
// checkpoints and the shared restore dialog).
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
// The two detail routes: `#agent/<slug>` renders the full-page AgentPage and
// `#incident/<id>` the IncidentPage. Both stay lazy — neither is a nav view.
const AgentPage = lazy(() =>
  import("@/features/agents/components/AgentPage").then((m) => ({ default: m.AgentPage })),
);
const IncidentPage = lazy(() =>
  import("@/features/incidents/components/IncidentPage").then((m) => ({ default: m.IncidentPage })),
);
import {
  NAV,
  NAV_GROUPS,
  VIEW_ALIASES,
  groupForView,
  rowForView,
  sectionForView,
  viewFromHash,
} from "@/nav";

/**
 * The view a hash resolves to.
 *
 * A folded id resolves to the view that owns it — `voice` is a MODE of Chat,
 * not a destination of its own (§4.2, C2). The hash itself keeps the id the
 * operator asked for, so `#voice` stays a real address and the mode switch
 * reads it.
 */
function resolveActiveView(raw: string): string {
  return v2ViewFor(raw);
}

export default function App() {
  // The active view. A folded id resolves to the view that owns it — `voice`
  // is a MODE of Chat, not a destination of its own (§4.2, C2).
  const [active, setActiveRaw] = useState(() => resolveActiveView(viewFromHash()));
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
  // The docked chat peek (O3): the same chat session as the Chat page, in a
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
  const [build, setBuild] = useState<{ agezt?: string; revision?: string; built?: string; build_modified?: boolean } | null>(null);
  // Every roster agent offered as a ⌘K "Open agent" command, so any created
  // agent's identity page is one keystroke away from anywhere (M967).
  const [paletteAgents, setPaletteAgents] = useState<{ slug: string; name?: string; system?: boolean; retired?: boolean }[]>([]);
  // Two-level nav (M974): the section whose items the secondary list shows. It
  // follows the active view's section, but a rail click can browse another
  // section without navigating yet.
  const [navSection, setNavSection] = useState<string>(() => groupForView[viewFromHash()] || NAV_GROUPS[0].id);
  const { connected, events, subscribe } = useEvents();
  const { summary: activitySummary } = useGlobalActivity();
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
  // A call that ended while the stream was away would be counted for ever.
  useCaughtUp(() => setActiveLlmCount(0));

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
  // After an update the daemon is new and this page is still the old one.
  const [outdated, setOutdated] = useState(false);
  useCaughtUp(() => {
    getJSON("/api/version")
      .then((now) => setOutdated(!!build && (now.agezt !== build.agezt || now.revision !== build.revision)))
      .catch(() => {});
  });

  // Keep the secondary nav list pointed at the active view's section (M974), so
  // navigating (incl. via ⌘K or a deep link) reveals the right item list.
  const activeGroupId = groupForView[active] || NAV_GROUPS[0].id;
  useEffect(() => {
    setNavSection(activeGroupId);
  }, [activeGroupId]);

  // The alerts not looked at yet, for the bell and the badges of every view.
  const agents = useAgents();
  const alertFeed = useAlertFeed(agents.name);

  // The global badge is seeded from the daemon before SSE folding, so work that
  // began before this browser opened is still visible from every view.
  const activeRunCount = activitySummary.running;

  const current = NAV.find((n) => n.id === active) || NAV[0];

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
    // A folded id resolves to the view that owns it (`voice` → Chat), but the
    // HASH keeps the id the operator asked for — `#voice` stays a real
    // address, and the mode switch reads it.
    setActiveRaw(resolveActiveView(target));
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
      setActiveRaw(resolveActiveView(raw));
      setAgentSlug(agentSlugFromHash(location.hash));
      setIncidentId(incidentIdFromHash(location.hash));
      setRunId(runIdFromHash(location.hash));
      setHashKey(location.hash);
    }
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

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
    const views: CommandItem[] = NAV.map((n) => ({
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
    // Recent runs → "Open run …" — jump straight to a run's own page from ⌘K,
    // using the run's ADDRESS (`#runs/<correlation_id>`).
    const runCmds: CommandItem[] = recentRuns.map((r) => ({
      id: `run-${r.correlation_id}`,
      label: r.intent?.trim() || r.correlation_id || "run",
      group: "Open run",
      keywords: `run ${r.status || ""} ${r.correlation_id || ""}`,
      run: () => openRun(r.correlation_id!),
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
  }, [ui, newChat, recentRuns, paletteAgents]);

  // The Talk session: the chat engine the Talk surface draws. It is created
  // HERE — the application layer — because the shared V2 layer may not import
  // a feature (src/boundaries.test.ts, R2). One session, so the full page and
  // the docked peek are two windows onto the SAME conversation.
  const chatSession = useChatSession();

  // The Talk mode the hash addresses: `#voice` is Chat in voice mode (§4.2,
  // C2 — one capability, one surface, one entry point).
  const talkMode = v2TalkMode(hashKey.replace(/^#\/?/, "").split("?")[0]);

  // The Talk surfaces: Chat (text or voice mode) and Jarvis.
  const talkView =
    active === "chat" ? (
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
    ) : active === "jarvis" ? (
      <JarvisV2 />
    ) : null;

  // The Observe surfaces: Mission Control, Alerts, Health, the Live Stream and the Timeline.
  const observeView =
    active === "mission" ? (
      <Home />
    ) : active === "alerts" ? (
      <AlertsV2 feed={alertFeed} />
    ) : active === "health" ? (
      <HealthV2 />
    ) : active === "feed" ? (
      <LiveStreamV2 />
    ) : active === "timeline" ? (
      <TimelineV2 />
    ) : null;

  // The Runs row: a TABLE of runs, and — when the hash addresses one run — that
  // run's own page. The two are separate surfaces with separate addresses.
  const runView = active === "runs" ? (runId ? <RunDetailV2 runId={runId} /> : <RunsV2 />) : null;

  // The Automate surfaces: Schedules, Standing orders, Autonomy and Workflows.
  const automateView =
    active === "schedules" ? (
      <SchedulesV2 />
    ) : active === "standing" ? (
      <StandingV2 />
    ) : active === "autonomy" ? (
      <AutonomyV2 />
    ) : active === "workflows" ? (
      <WorkflowsV2 />
    ) : null;

  // The Govern surfaces: Approvals, Policy, Overseer and Council.
  const governView =
    active === "approvals" ? (
      <ApprovalsV2 />
    ) : active === "policy" ? (
      <PolicyV2 />
    ) : active === "overseer" ? (
      <OverseerV2 />
    ) : active === "council" ? (
      <CouncilV2 />
    ) : null;

  // The Fleet surfaces: Sandbox, Marketplace, Execution Profiles, Skills, the
  // Agents Directory and the Roster.
  const fleetView =
    active === "sandbox" ? (
      <SandboxV2 />
    ) : active === "market" ? (
      <MarketV2 />
    ) : active === "execution-profiles" ? (
      <ExecutionProfilesV2 />
    ) : active === "skills" ? (
      <SkillsV2 />
    ) : active === "agents" ? (
      <FleetDirectoryV2 />
    ) : active === "roster" ? (
      <RosterV2 />
    ) : null;

  // The Knowledge surfaces: Memory, World, Data Lake, Artifacts and the three
  // Thinking Partners.
  const knowledgeView =
    active === "memory" ? (
      <MemoryV2 />
    ) : active === "world" ? (
      <WorldV2 />
    ) : active === "data" ? (
      <DataV2 />
    ) : active === "artifacts" ? (
      <ArtifactsV2 />
    ) : active === "research" ? (
      <ResearchV2 />
    ) : active === "analyst" ? (
      <AnalystV2 />
    ) : active === "reflect" ? (
      <ReflectV2 />
    ) : null;

  // The Connect surfaces: Models & Keys, Routing, Channels and Integrations
  // (MCP Servers, ACP Agents and Connections).
  const connectView =
    active === "models" ? (
      <ModelsV2 />
    ) : active === "chains" ? (
      <ChainsV2 />
    ) : active === "channels" ? (
      <ChannelsV2 />
    ) : active === "mcp" ? (
      <McpV2 />
    ) : active === "acp" ? (
      <AcpV2 />
    ) : active === "browser-sessions" ? (
      <BrowserSessionsV2 />
    ) : active === "connections" ? (
      <ConnectionsV2 />
    ) : null;

  // The Admin surfaces: Setup, Config Center and Backups.
  const adminView =
    active === "setup" ? (
      <SetupV2 />
    ) : active === "configcenter" ? (
      <ConfigCenterV2 />
    ) : active === "backup" ? (
      <BackupsV2 />
    ) : null;

  // The view body — the shell owns the frame, the app owns the view. The
  // keyed remount makes each view fade + rise in on navigation, and the
  // `#agent/<slug>` and `#incident/<id>` detail routes take over the main area.
  const viewBody = (
    <div
      key={incidentId ? `incident/${incidentId}` : agentSlug ? `agent/${agentSlug}` : hashKey || active}
      data-view-root
      data-view={incidentId ? "incident" : agentSlug ? "agent" : runId ? "run" : active}
      className="view-enter min-h-0 flex-1"
    >
      <PageGuard>
        <Suspense
          fallback={
            <LoadingState label={incidentId ? "Incident" : agentSlug ? "Agent" : current.label} />
          }
        >
          {incidentId ? (
            <IncidentPage incidentId={incidentId} onNavigate={setActive} />
          ) : agentSlug ? (
            <AgentPage slug={agentSlug} onNavigate={setActive} />
          ) : talkView ? (
            talkView
          ) : observeView ? (
            observeView
          ) : runView ? (
            runView
          ) : automateView ? (
            automateView
          ) : governView ? (
            governView
          ) : fleetView ? (
            fleetView
          ) : connectView ? (
            connectView
          ) : adminView ? (
            adminView
          ) : knowledgeView ? (
            knowledgeView
          ) : (
            <div className="p-4 text-sm text-ink-muted">No surface is wired for “{active}”.</div>
          )}
        </Suspense>
      </PageGuard>
    </div>
  );

  return (
    <>
      <CommandPaletteV2 open={paletteOpen} onClose={() => setPaletteOpen(false)} items={commands} />
      <HelpDrawer
        open={helpOpen}
        viewId={agentSlug ? "agent" : active}
        title={agentSlug ? undefined : current.label}
        group={
          agentSlug
            ? "Agents"
            : rowForView[active] && rowForView[active].views.length > 1
              ? `${sectionForView[active]}, ${rowForView[active].label}`
              : sectionForView[active]
        }
        icon={agentSlug ? Bot : current.icon}
        onClose={() => setHelpOpen(false)}
        onNavigate={setActive}
      />
      {needsSetup && (
        <Suspense fallback={<LoadingState label="Setup" />}>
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
      <AppShell
        active={active}
        onSelect={setActive}
        navSection={navSection}
        onNavSectionChange={setNavSection}
        connected={connected}
        chatActive={miniChatOpen}
        activeRunCount={activeRunCount}
        unseenAlerts={alertFeed.unseen}
        inspectorOpen={inspectorOpen}
        activeLlmCount={activeLlmCount}
        build={build}
        outdated={outdated}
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
    </>
  );
}
