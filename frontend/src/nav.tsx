import {
  MessageSquare,
  Activity as ActivityIcon,
  Clapperboard,
  Waypoints,
  Scale,
  Users,
  Eye,
  Radar,
  Waves,
  Workflow,
  LayoutDashboard,
  BarChart3,
  ListTree,
  Radio,
  BookOpen,
  Archive,
  Bell,
  HeartPulse,
  Settings,
  Database,
  Cpu,
  Store,
  Shield,
  CalendarClock,
  Network,
  Sparkles,
  Mic,
  Blocks,
  Anchor,
  Brain,
  CheckSquare,
  FlaskConical,
  GitFork,
  Hammer,
  Plug,
  SlidersHorizontal,
  Layers,
  Route as RouteIcon,
  Link2,
  Bot,
  MessageSquarePlus,
  Wand2,
  Shapes,
  Terminal,
  History,
  type LucideIcon,
} from "lucide-react";

import { agentSlugFromHash } from "@/lib/agentnav";
import { incidentIdFromHash } from "@/lib/incidentnav";
import { runIdFromHash } from "@/lib/runnav";
import { workflowNameFromHash } from "@/lib/workflownav";

/**
 * View ids that were retired from NAV but stay documented so the alias table
 * and the help topics keep resolving the old bookmarks. No view in NAV renders
 * a placeholder — see nav.test.ts; if you add a new id here, also document why
 * it has no replacement.
 *
 * Each entry groups under its nav row (Talk / Observe / Automate / Govern /
 * Agents / Knowledge / Connect / Admin) so the operator who lands on the
 * placeholder can see at a glance which row the retired slot used to live in.
 */
export const REMOVED_VIEW_IDS: ReadonlySet<string> = new Set([
  // (Day 25 brought Mission Control back as features/observe/components/MissionControl,
  //  and Approvals back as features/govern/components/Approvals.)
  // ── Talk ───────────────────────────────────────────────────────────────
  // (Chat and Jarvis came back in Day 25 as features/chat/components/Chat
  // and features/jarvis/components/Jarvis; both render real surfaces now.)
  // Talk › Messages had an Agent Board tab (multi-agent messaging). Day 28
  // dropped the Messages row entirely; "messages" and "inbox" are bookmark
  // fallbacks, "board" stays here as a no-equivalent id.
  "board",
  "messages",
  "inbox",
  // ── Observe ────────────────────────────────────────────────────────────
  // Day 28 IA pass: the "Health" and "Alerts" rows lived as aliases to the
  // Standing component — clicking either tab stood up "Standing orders",
  // with no health metrics / no flagged-alerts surface of its own. Dropped
  // both rows. Both are real pages again, tabs of Monitor. The Monitor row also
  // dropped its alias "Overview" tab (was the same Standing alias); "overview"
  // stays as a no-equivalent id pointing at Monitor's first tab via the
  // VIEW_ALIASES table.
  "overview",
  // Observe › Runs › Insights — merged into the main Runs view (Insights
  // showed run analytics; the Runs page already shows them).
  "insights",
  // Observe › Health used to host a "Prompt cache" panel ("cache"), a "Tool
  // usage" stats panel ("tools") and a "Routing log" panel ("providers").
  // Standing covers health telemetry, MCP covers server config — neither is
  // the same content, so all three stay removed.
  "cache",
  "tools",
  "providers",
  // Observe › Budget (spend-tracking tab) had no live equivalent.
  "budget",
  // ── Automate ───────────────────────────────────────────────────────────
  // Automate › Workflows › Flow Studio — visual canvas retired; Workflows
  // list view is the live surface.
  "flow",
  // Automate › Work › Workboard + OKR — never re-implemented after Day 1-18.
  "workboard",
  "okr",
  // Day 28: "Wizards" row aliased to Schedules — same component, different
  // label, no distinct content. Dropped the row, "wizards" stays as a
  // bookmark fallback.
  "wizards",
  // ── Govern ─────────────────────────────────────────────────────────────
  // Govern › Seats (user/seat management) — Standing is related but is a
  // different surface (recurring tasks, not users).
  "seats",
  // Govern › Oversight › Conductor — Council is related (multi-model
  // deliberation) but renders a different shape.
  "conductor",
  // ── Knowledge ──────────────────────────────────────────────────────────
  // (Day 26 brought Thinking Partners back as features/knowledge/components:
  // Research, Analyst, Reflect — three real "thinking partner" surfaces.)
  // Day 28 dropped the "Search" row (alias to Data Lake) and the "Taste" tab
  // (verbatim Memory dup) and the "Storage" tab (alias to Data Lake). Their
  // ids land on the closest live surface via VIEW_ALIASES but stay retired
  // from NAV here so the rows don't grow back accidentally.
  "search",
  "taste",
  "storage",
  // ── Admin ──────────────────────────────────────────────────────────────
  // Admin › Identity › Persona (operator identity settings). Prompts is
  // re-linked to Skills; Persona has no equivalent.
  "persona",
  // (Day 26 brought Backups back as features/admin/components/Backups —
  // surfaces the daemon's rollback checkpoints.)
  // Connect › Routing — Chains is workflow-chains, not routing decisions.
  "routing",
  // ── Agents › Capabilities ──────────────────────────────────────────────
  // Capabilities used to host Catalog (tool registry), Toolbox (tool mgmt)
  // and Toolforge (tool authoring). The live Marketplace is a browse
  // surface, MCP is server config — neither matches what these used to be.
  "catalog",
  "toolbox",
  "toolforge",
]);



/**
 * NavItem is one VIEW — the addressable unit. Its `id` is the URL hash
 * (`#runs`), the help-topic key, and the command-palette target, and none of
 * those ever change when the console is reorganised.
 *
 * `keywords` is what the operator actually types into ⌘K. The palette searches
 * `label + group + keywords`, so a view without keywords is only findable by a
 * word already printed on the screen — which is useless when the question is
 * "where do I put my API key?". Every view carries the vocabulary that leads
 * to it, including the near-miss names it does NOT use.
 */

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords?: string;
}

/**
 * NavRow is one nav DESTINATION — a row in the sidebar. A row holds one or
 * more views: with a single view it navigates straight there, with several it
 * renders a tab strip and the views become facets of one place.
 *
 * Rows exist because 67 equally-weighted sidebar entries are not an
 * information architecture, they are a package index (see docs/CONSOLE-IA.md).
 * Tabs navigate by setting the view's own hash, so folding views into a row
 * costs no deep link, bookmark, help topic or ⌘K entry.
 */
export interface NavRow {
  id: string;
  label: string;
  icon: LucideIcon;
  views: NavItem[];
}

export interface NavGroup {
  id: string;
  label: string;
  icon: LucideIcon; // section icon for the two-level nav rail (M974)
  rows: NavRow[];
}

const row = (id: string, label: string, icon: LucideIcon, views: NavItem[]): NavRow => ({ id, label, icon, views });

// NAV_GROUPS organizes the console by operator job, not by backend package.
// A section is a job, a row is a noun, a tab is a facet of that noun. Stable
// view ids preserve hashes, deep links, help topics and command-palette
// actions while the eight sections answer "what am I here to do?" in at most
// six rows each.
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "talk",
    label: "Talk",
    icon: MessageSquare,
    rows: [
      row("jarvis", "Jarvis", Sparkles, [
        {
          id: "jarvis",
          label: "Jarvis",
          icon: Sparkles,
          keywords: "presence companion assistant pillars hears acts knows profile",
        },
      ]),
      row("chat", "Chat", MessageSquare, [
        {
          id: "chat",
          label: "Chat",
          icon: MessageSquare,
          keywords: "conversation talk ask prompt sohbet message thread regenerate steer",
        },
      ]),
      row("voice", "Voice", Mic, [
        {
          id: "voice",
          label: "Voice",
          icon: Mic,
          keywords: "speak listen speech tts stt microphone hands-free wake word ses",
        },
      ]),
    ],
  },
  {
    id: "observe",
    label: "Observe",
    icon: Eye,
    rows: [
      // Day 28 IA pass: the legacy "Overview" tab pointed at Standing orders,
      // so the row was renamed to "Monitor" and the misleading alias tab was
      // dropped. The two surviving tabs are the real-time surfaces:
      // MissionControl (throughput / tokens / attention) and EventFeed
      // (live SSE firehose).
      row("overview", "Monitor", LayoutDashboard, [
        {
          id: "mission",
          label: "Mission Control",
          icon: Radar,
          keywords: "mission control realtime throughput events per second tokens spend sparkline attention budget daily limit ceiling cost money",
        },
        {
          id: "alerts",
          label: "Alerts",
          icon: Bell,
          keywords: "warning critical problem error failed wrong notification bell attention uyarı hata sorun",
        },
        {
          id: "health",
          label: "Health",
          icon: HeartPulse,
          keywords: "doctor check diagnose is it working daemon disk journal broken status warning sağlık kontrol",
        },
        {
          id: "feed",
          label: "Live Stream",
          icon: Radio,
          keywords: "live stream firehose events sse tail log raw",
        },
      ]),
      // The Timeline (V2-3b, O4/O5): the NARRATIVE beside the raw firehose.
      // The Live Stream shows every event; the Timeline shows the same events
      // as a story — grouped into runs, named after what each run was for,
      // and read in the order they happened. It does not replace the Live
      // Stream: the diagnostic stays raw.
      row("timeline", "Timeline", History, [
        {
          id: "timeline",
          label: "Timeline",
          icon: History,
          keywords:
            "story narrative what happened when order sequence thread trace run arc phases wake plan act guard outcome",
        },
      ]),
      row("runs", "Runs", ListTree, [
        // Day 28→2026-10-01: this row carried three tabs — Runs, Activity and
        // Replay — and all three rendered this one component. App renders the
        // active view with no props, so the
        // component cannot tell which tab it is being shown as, and clicking
        // Activity or Replay produced a byte-identical screen. Two tabs that
        // are decoration is the same defect as a row that aliases another
        // component, which Day 28 already resolved by dropping the row; the ids
        // stay addressable through VIEW_ALIASES below.
        {
          id: "runs",
          label: "Runs",
          icon: ListTree,
          keywords:
            "history executions correlation cancel stop trace transcript koşu daemon recent activity log",
        },
      ]),
    ],
  },
  {
    id: "automate",
    label: "Automate",
    icon: Workflow,
    rows: [
      row("workflows", "Workflows", GitFork, [
        {
          id: "workflows",
          label: "Workflows",
          icon: GitFork,
          keywords: "automation nodes pipeline webhook trigger n8n retry test node dag",
        },
      ]),
      row("triggers", "Triggers", CalendarClock, [
        {
          id: "schedules",
          label: "Schedules",
          icon: CalendarClock,
          keywords: "cron timer recurring every day periodic job system tasks zamanlama",
        },
        {
          id: "standing",
          label: "Standing orders",
          icon: Anchor,
          keywords: "rules always when this happens do that reactive orders why fire",
        },
      ]),
      row("autonomy", "Autonomy", Waves, [
        {
          id: "autonomy",
          label: "Autonomy",
          icon: Waves,
          keywords: "pulse heartbeat proactive initiative cadence dial quiet chatty pause beat observers",
        },
      ]),
    ],
  },
  {
    id: "govern",
    label: "Govern",
    icon: Shield,
    rows: [
      row("approvals", "Approvals", CheckSquare, [
        {
          id: "approvals",
          label: "Approvals",
          icon: CheckSquare,
          keywords: "human in the loop ask permission grant deny pending decision onay",
        },
      ]),
      row("policy", "Policy", Shield, [
        {
          id: "policy",
          label: "Policy",
          icon: Shield,
          keywords: "edict capability trust level allow ask deny hard deny rules redaction secrets test decision izin",
        },
      ]),
      row("oversight", "Oversight", Eye, [
        {
          id: "overseer",
          label: "Overseer",
          icon: Eye,
          keywords: "supervision what is running who needs help live watch retire revive",
        },
        {
          id: "council",
          label: "Council",
          icon: Scale,
          keywords: "deliberation debate multiple models vote second opinion members",
        },
      ]),
    ],
  },
  {
    id: "fleet",
    label: "Agents",
    icon: Users,
    rows: [
      // Agents and Roster stay SEPARATE rows. Folding them into one destination
      // was over-consolidation: seeing everything that runs and managing agent
      // identities are different jobs, and both words are how the operator
      // actually navigates — burying either one behind a tab loses it.
      row("agents", "Agents", Waypoints, [
        {
          id: "agents",
          label: "Agents",
          icon: Waypoints,
          keywords: "everything that runs triggers automations census fleet multi agent overview ajanlar",
        },
      ]),
      row("roster", "Roster", Users, [
        {
          id: "roster",
          label: "Roster",
          icon: Users,
          keywords: "create agent identity persona guardian system agents retire graveyard passport ajan kadro",
        },
      ]),
      row("skills", "Skills", Sparkles, [
        {
          id: "skills",
          label: "Skills",
          icon: Sparkles,
          keywords: "learned procedures bundles promote quarantine revert triggers hygiene yetenek",
        },
      ]),
      row("capabilities", "Capabilities", Hammer, [
        {
          id: "market",
          label: "Marketplace",
          icon: Store,
          keywords: "install packs bundles browse download capability store publish sign sources mağaza",
        },
        {
          id: "execution-profiles",
          label: "Execution Profiles",
          icon: Terminal,
          keywords: "shell interpreter runtime environment command profile python node docker",
        },
      ]),
      row("sandbox", "Sandbox", FlaskConical, [
        {
          id: "sandbox",
          label: "Sandbox",
          icon: FlaskConical,
          keywords: "code exec projects what agents built files scratch workspace",
        },
      ]),
    ],
  },
  {
    id: "knowledge",
    label: "Knowledge",
    icon: Brain,
    rows: [
      row("memory", "Memory", Brain, [
        {
          id: "memory",
          label: "Memory",
          icon: Brain,
          keywords: "facts remember forget distill prune promote shared brain profile hafıza",
        },
      ]),
      row("world", "World", Network, [
        {
          id: "world",
          label: "World",
          icon: Network,
          keywords: "entities relations graph knowledge model people places things dünya",
        },
      ]),
      row("data", "Data & Files", Database, [
        {
          id: "data",
          label: "Data Lake",
          icon: Database,
          keywords: "collections records tables rows insert query structured store veri",
        },
        {
          id: "artifacts",
          label: "Artifacts & Files",
          icon: Shapes,
          keywords:
            "outputs images html markdown pdf generated gallery preview çıktı file manager browse download delete attachments uploads tree dosya collect disk usage reclaim",
        },
      ]),
      row("thinking", "Thinking Partners", Sparkles, [
        {
          id: "research",
          label: "Research",
          icon: BookOpen,
          keywords:
            "research plan sub-question source citation verify claim grounded multi-hop answer think partner araştır kaynak doğrula",
        },
        {
          id: "analyst",
          label: "Analyst",
          icon: BarChart3,
          keywords:
            "analyst journal audit log breakdown distribution pattern frequency actor kind count top entries analiz ne kadar kim ne yapmış",
        },
        {
          id: "reflect",
          label: "Reflect",
          icon: Brain,
          keywords:
            "reflect self-talk lesson correction supersede journal memory audit agent reflection düşün öğren kendini düzelt",
        },
      ]),
    ],
  },
  {
    id: "connect",
    label: "Connect",
    icon: Plug,
    rows: [
      row("providers-models", "Providers & Models", Cpu, [
        {
          id: "models",
          label: "Models & Keys",
          icon: Layers,
          keywords: "api key token credential keyring secret models.dev catalog sync oauth sign in llm anahtar",
        },
      ]),
      row("routing", "Routing", RouteIcon, [
        {
          id: "chains",
          label: "Fallback Chains",
          icon: Link2,
          keywords: "fallback ladder retry another model chain health dots @name",
        },
      ]),
      row("channels", "Channels", Radio, [
        {
          id: "channels",
          label: "Channels",
          icon: Radio,
          keywords: "telegram slack discord email imap whatsapp sms irc accounts oauth qr connect kanal",
        },
      ]),
      row("integrations", "Integrations", Plug, [
        {
          id: "mcp",
          label: "MCP Servers",
          icon: Plug,
          keywords: "model context protocol server stdio remote http attach catalog presets",
        },
        {
          id: "acp",
          label: "ACP Agents",
          icon: Blocks,
          keywords: "agent client protocol external agents peers",
        },
        {
          id: "connections",
          label: "Connections",
          icon: Network,
          keywords: "connected am i connected status wired up providers channels mcp nodes health check bağlantı",
        },
      ]),
    ],
  },
  {
    id: "admin",
    label: "Admin",
    icon: Settings,
    rows: [
      row("setup", "Setup", Wand2, [
        {
          id: "setup",
          label: "Setup",
          icon: Wand2,
          keywords: "first run onboarding wizard get started install configure kurulum",
        },
      ]),
      row("configcenter", "Config Center", SlidersHorizontal, [
        {
          id: "configcenter",
          label: "Config Center",
          icon: SlidersHorizontal,
          keywords:
            "settings env vars options toggles password tunnel external access schema ayarlar raw dump effective configuration debug values",
        },
      ]),
      row("backups", "Backups", Archive, [
        {
          id: "backup",
          label: "Backups",
          icon: Archive,
          keywords:
            "rollback restore checkpoint snapshot revert undo file mutation backup yedek geri al",
        },
      ]),
    ],
  },
];

// ROWS is the flat list of nav destinations (sidebar rows) across all sections.
export const ROWS: NavRow[] = NAV_GROUPS.flatMap((g) => g.rows);

// NAV is the flat list of every VIEW, for view lookup, deep-link resolution and
// the command palette. Order follows the sidebar.
export const NAV: NavItem[] = ROWS.flatMap((r) => r.views);

// rowForView maps a view id to the nav row that renders it, so a deep link like
// `#models` highlights "Providers & Models" and opens on the Models tab.
export const rowForView: Record<string, NavRow> = Object.fromEntries(
  ROWS.flatMap((r) => r.views.map((v) => [v.id, r])),
);

// groupForView maps a view id to its containing group id (to auto-expand it).
export const groupForView: Record<string, string> = Object.fromEntries(
  NAV_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.views.map((v) => [v.id, g.id]))),
);

// sectionForView maps a view id to its section LABEL, so the command palette
// groups views by the same sections as the sidebar.
export const sectionForView: Record<string, string> = Object.fromEntries(
  NAV_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.views.map((v) => [v.id, g.label]))),
);

/**
 * VIEW_ALIASES keeps a retired view id addressable. When two views merge, the
 * loser's hash must not 404 into the fallback view — bookmarks, help `related`
 * chips, ⌘K history and other views' links all still carry it. The alias sends
 * it to the surface that absorbed it; the target view reads the original hash if
 * it needs to (Artifacts opens its file-manager mode for `#files`).
 */
export const VIEW_ALIASES: Record<string, string> = {
  files: "artifacts", // 2026-09: the file manager became a mode of Artifacts
  config: "configcenter", // 2026-09: the raw inventory became a fold in Config Center
  // Renames are aliases too: a bookmark to the old name must not fall through
  // to the chat fallback, which looks exactly like the app losing the page.
  dashboard: "mission", // 2026-09: "Dashboard" was renamed to "Overview"; 2026-09 (Day 28):
                       // "Overview" was rolled into the Monitor row whose first tab is
                       // Mission Control — old Dashboard bookmarks land there.
  // Day 28: the eight legacy ids whose rows had a misleading label are gone from
  // NAV entirely. Each alias sends bookmarks / help-chips / ⌘K history to the
  // closest live surface so the operator doesn't end up on a misleading page.
  budget: "mission", // Mission Control shows today's spend and changes the daily limit
  search: "memory", // was Knowledge › Search (alias to Data Lake); Memory shows the journal search substitute
  inbox: "channels", // was Talk › Messages → Inbox (alias to World graph); Channels owns message routing
  messages: "channels", // was Talk › Messages row label
  wizards: "setup", // was Automate › Wizards (alias to Schedules); Setup is the guided-flow home
  overview: "mission", // was Observe › Overview's first tab (alias to Standing orders); Monitor › Mission Control
  taste: "memory", // was Knowledge › Memory › Taste (verbatim Memory dup); Memory's the home
  storage: "artifacts", // was Knowledge › Data & Files › Storage (alias to Data Lake); Artifacts owns file usage
  // 2026-10-01: the three ids whose nav entries rendered a component another
  // entry already rendered. Same class as the Day 28 retirements above — a row
  // or tab that opens something already one click away — so they are retired
  // rather than re-labelled.
  activity: "runs", // was Observe › Runs › Activity; same component as Runs
  replay: "runs", // was Observe › Runs › Replay; same component as Runs
  prompts: "skills", // was Admin › Identity; rendered the Skills page verbatim
};

// viewFromHash reads a valid view id from the URL hash (#agents → "agents"),
// falling back to chat so a stale/empty hash never blanks the app. The
// `#agent/<slug>` detail route (M960) isn't a nav view of its own — it renders
// the full-page AgentPage — so it resolves to "agents" here, keeping that nav
// item highlighted while you're on one of its agents.
//
// The `#runs/<correlation_id>` route (V2-3b2) is the same shape: a RUN is a
// thing the operator looks at, not a destination they navigate to, so it
// resolves to the "runs" view and keeps the Runs row highlighted while the
// run's own page is open.
//
// The `#workflows/<name>` route (V2-3c-5) is that shape once more: a WORKFLOW
// is a thing the operator looks at, so the address resolves to the "workflows"
// view and keeps the Workflows row highlighted while the canvas is open.
export function viewFromHash(): string {
  if (agentSlugFromHash(location.hash)) return "agents";
  if (incidentIdFromHash(location.hash)) return "autonomy";
  if (runIdFromHash(location.hash)) return "runs";
  if (workflowNameFromHash(location.hash)) return "workflows";
  const id = location.hash.replace(/^#\/?/, "").split("?")[0];
  if (NAV.some((n) => n.id === id)) return id;
  return VIEW_ALIASES[id] || "mission";
}
