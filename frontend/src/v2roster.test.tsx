// @vitest-environment jsdom
// The V2 Roster row, and the rules both shells read.
//
// WHAT THIS FILE IS
//
// V2-3e-6a writes four things: the rules the row draws with
// (`lib/roster{filters,guardians,passports,removal}.ts`), the data machine
// (`components/v2/fleet/use-roster.ts`), the two confirmations
// (`components/v2/fleet/roster-dialogs.tsx`) and this row. This file pins the
// ROW's own behaviour — the table, the buckets, the expanding detail, the nine
// writes and the two dialogs — plus the defects the slice fixes:
//
//   1. three failed catalogue reads used to render "none of those": the legacy
//      reload caught `/api/skills`, `/api/board` and `/api/schedules` and
//      answered with empty lists, so a daemon that could not answer the board
//      drew a roster with an empty inbox;
//   2. those three reads had NO client-side cap at all, and the one signal they
//      shared was aborted by the next poll — so a read that never answered
//      cancelled itself every eight seconds and the page never painted;
//   3. a chip's count could promise a row its bucket did not contain: the
//      legacy page counted "paused" as `!p.enabled` while the filter asked
//      `enabled === false`;
//   4. the two confirmations were hand-rolled panels in the page flow — no focus
//      trap, no Escape, no portal — and the retirement one drew all nineteen
//      impact groups whenever any single one was non-empty.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { getJSON, postJSON, postAction, toast, confirm, openAgent, openIncident } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  openAgent: vi.fn(),
  openIncident: vi.fn(),
}));

// The live feed. `subscribe` keeps ONE identity, as the real hook's does — a
// subscribe that changed on every render would re-run the machine's effect and
// cancel the debounce timer it is about to schedule.
const live = vi.hoisted(() => ({
  listener: null as null | ((ev: { kind?: string; subject?: string }) => void),
  subscribe: (fn: (ev: { kind?: string; subject?: string }) => void) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (live as any).listener = fn;
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (live as any).listener = null;
    };
  },
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  authHeaders: (h?: HeadersInit) => new Headers(h),
}));

vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: [], connected: true, subscribe: live.subscribe }),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: (...a: unknown[]) => confirm(...a) }),
}));

vi.mock("@/lib/agentnav", () => ({ openAgent: (...a: unknown[]) => openAgent(...a) }));
vi.mock("@/lib/incidentnav", () => ({ openIncident: (...a: unknown[]) => openIncident(...a) }));

import { RosterV2 } from "@/components/v2/fleet/roster";
import { filterAgentRoster, rosterFilterBuckets, type RosterFilter } from "@/lib/rosterfilters";
import { sharedGuardianNoise, sharedSystemPolicy } from "@/lib/rosterguardians";
import { rosterGraveyardAgents } from "@/lib/rosterpassports";
import {
  agentImpactInput,
  agentRemovalDefaultCascade,
  agentRemovalToggleItems,
} from "@/lib/rosterremoval";

// ───────────────────────────── the fixtures ─────────────────────────────
//
// Six identities, chosen for the RULE rather than for realism: one direct
// identity with a cycle contract and a private skill, one noisy system
// guardian, one paused identity, one retired identity with a reason, one whose
// daemon status asks for repair, and one managed sub-agent.

const PROFILES = [
  {
    id: "a1",
    slug: "researcher",
    name: "Researcher",
    model: "gpt-5",
    enabled: true,
    kind: "custom",
    description: "reads things and reports back",
    soul: "You are the researcher.",
    memory_scope: "project",
    workdir: "/work/research",
    max_cost_mc: 250_000,
    max_daily_mc: 500_000,
    tool_allow: ["shell", "file"],
    trust_ceiling: "L3",
    lifecycle: { mode: "cycle", max_cycles: 3, completed_cycles: 1 },
  },
  { id: "a2", slug: "guardian-health", name: "Guardian · Health", enabled: true, system: true, kind: "system" },
  { id: "a3", slug: "scribe", name: "Scribe", enabled: false, kind: "custom" },
  {
    id: "a4",
    slug: "ghost",
    name: "Ghost",
    enabled: true,
    retired: true,
    retired_ms: 1_700_000_000_000,
    retired_reason: "superseded by researcher",
    kind: "custom",
  },
  {
    id: "a5",
    slug: "broken",
    name: "Broken",
    enabled: true,
    kind: "custom",
    status: { health_state: "degraded" },
  },
  { id: "a6", slug: "helper", name: "Helper", enabled: true, kind: "subagent", managed: true, parent_agent: "researcher" },
];

const SKILLS = [{ id: "s1", name: "deploy", agent: "researcher" }];

const MESSAGES = [{ id: "m1", to: "researcher", from: "lead" }];

const SCHEDULES = [
  { id: "sc-1", agent: "guardian-health", enabled: true, interval_sec: 1800, mode: "interval" },
  { id: "sc-2", agent: "researcher", enabled: true, interval_sec: 3600, mode: "interval" },
];

/** What the daemon answers about one identity's bindings. */
const IMPACT: Record<string, unknown> = {
  researcher: {
    standing_orders: ["so-1"],
    schedules: ["sc-2"],
    memories: ["mem-1"],
    skills: ["s1"],
    configs: ["cfg-1"],
    workspaces: ["/work/research"],
    workflow_refs: ["wf-1"],
    mailbox_messages: ["m1"],
  },
  helper: {
    subagents: ["grandchild"],
    subagent_standing_orders: ["so-9"],
  },
  scribe: {
    standing_orders: ["so-2"],
    memories: ["mem-2"],
  },
};

const TABLE = "Every identity in the roster, with what it is bound to and what needs attention";

/** The daemon answering every read the machine makes. */
function daemon(overrides: Record<string, () => Promise<unknown>> = {}) {
  return (path: string, params?: Record<string, string>) => {
    const override = overrides[path];
    if (override) return override();
    if (path === "/api/agents") return Promise.resolve({ profiles: PROFILES });
    if (path === "/api/skills") return Promise.resolve({ skills: SKILLS });
    if (path === "/api/board") return Promise.resolve({ messages: MESSAGES });
    if (path === "/api/schedules") return Promise.resolve({ schedules: SCHEDULES });
    if (path === "/api/agents/impact") return Promise.resolve(IMPACT[params?.ref || ""] || {});
    return Promise.reject(new Error(`unexpected read ${path}`));
  };
}

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  openAgent.mockReset();
  openIncident.mockReset();
  getJSON.mockImplementation(daemon());
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  confirm.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
});

/** Render the row and wait for the first read to answer. */
async function open() {
  render(<RosterV2 />);
  await screen.findByRole("table", { name: TABLE });
}

function rowFor(slug: string) {
  const table = screen.getByRole("table", { name: TABLE });
  return within(table)
    .getAllByRole("row")
    .find((r) => within(r).queryByText(slug, { exact: true }));
}

// ─────────────────────────── the rules, once ───────────────────────────

describe("the roster rules both shells read", () => {
  it("counts every bucket with the filter's own answer, so a chip can never promise a row its bucket lacks", () => {
    const buckets = rosterFilterBuckets(PROFILES as never, { researcher: 1 }, {});
    for (const bucket of buckets) {
      expect(bucket.count, bucket.id).toBe(
        filterAgentRoster(PROFILES as never, bucket.id, { researcher: 1 }, {}).length,
      );
    }
    // A profile whose `enabled` is simply absent is not "paused" — the legacy
    // page counted it as one (`!p.enabled`), so the chip promised a row the
    // bucket did not contain. The bucket is the filter's own answer now.
    const noEnabled = [{ slug: "x", kind: "custom" }] as never;
    const ids = rosterFilterBuckets(noEnabled).map((b) => b.id);
    expect(ids).not.toContain("paused");
    expect(ids).toEqual(["all", "direct"]);
  });

  it("offers only the buckets that are not empty, and always offers All", () => {
    const ids = rosterFilterBuckets(PROFILES as never, { researcher: 1 }, {}).map((b) => b.id);
    expect(ids[0]).toBe("all");
    expect(ids).toContain("attention");
    expect(ids).toContain("graveyard");
    // Nobody is a sub-agent in this fixture? One is: `helper`.
    expect(ids).toContain("subagents");
    expect(rosterFilterBuckets([] as never).map((b) => b.id)).toEqual(["all"]);
  });

  it("says what every guardian shares, and nothing when they do not agree", () => {
    const two = [
      { slug: "g1", system: true, enabled: true, kind: "system" },
      { slug: "g2", system: true, enabled: true, kind: "system" },
    ] as never;
    expect(sharedGuardianNoise(two)).toBeTruthy();
    // One guardian that is quiet while the other is not: nothing is shared.
    const mixed = [
      { slug: "g1", system: true, enabled: true, kind: "system" },
      {
        slug: "g2",
        system: true,
        enabled: true,
        kind: "system",
        noise_policy: {
          silent_on_success: true,
          disable_memory_writes: true,
          min_notify_severity: "warning",
          min_notify_interval_sec: 8 * 3600,
        },
        tool_deny: ["memory"],
        max_daily_mc: 1_000,
        max_cost_mc: 1_000,
        memory_scope: "system/g2",
        trust_ceiling: "L2",
      },
    ] as never;
    expect(sharedGuardianNoise(mixed)).toBeNull();
    // A single guardian has nothing to share with.
    expect(sharedGuardianNoise([two[0]] as never)).toBeNull();
  });

  it("says which guardian policies are identical across the fleet, and only then", () => {
    const shared = sharedSystemPolicy([
      { slug: "g1", system: true, enabled: true, kind: "system", trust_ceiling: "L2" },
      { slug: "g2", system: true, enabled: true, kind: "system", trust_ceiling: "L2" },
    ] as never);
    expect(shared.ceiling).toBe("L2");
    const apart = sharedSystemPolicy([
      { slug: "g1", system: true, enabled: true, kind: "system", trust_ceiling: "L2" },
      { slug: "g2", system: true, enabled: true, kind: "system", trust_ceiling: "L4" },
    ] as never);
    expect(apart.ceiling).toBeNull();
    expect(sharedSystemPolicy([{ slug: "g1", system: true, enabled: true, kind: "system" }] as never)).toEqual({
      noise: null,
      safety: null,
      ceiling: null,
    });
  });

  it("orders the graveyard newest first, breaks ties by slug, and caps the band", () => {
    const retired = [
      { slug: "b", retired: true, retired_ms: 10 },
      { slug: "a", retired: true, retired_ms: 10 },
      { slug: "c", retired: true, retired_ms: 30 },
      { slug: "d", retired: true, retired_ms: 20 },
      { slug: "live", retired: false, retired_ms: 99 },
    ] as never;
    expect(rosterGraveyardAgents(retired).map((p) => p.slug)).toEqual(["c", "d", "a", "b"]);
    expect(rosterGraveyardAgents(retired, 2).map((p) => p.slug)).toEqual(["c", "d"]);
  });

  it("turns an impact read with holes in it into empty lists, never undefined", () => {
    const input = agentImpactInput({ standing_orders: ["so-1"] });
    expect(input.standing).toEqual(["so-1"]);
    expect(input.subagentSkills).toEqual([]);
    expect(input.workspaces).toEqual([]);
    expect(Object.values(input).every((v) => Array.isArray(v))).toBe(true);
  });

  it("starts a removal cleaning what the identity owns, and never the shared memory it authored", () => {
    const input = agentImpactInput({
      standing_orders: ["so-1"],
      memories: ["m"],
      authored_shared_memories: ["shared"],
      skills: ["s"],
      subagents: ["child"],
      subagent_memories: ["child-mem"],
    });
    const cascade = agentRemovalDefaultCascade(input);
    expect(cascade).toEqual({
      standing: true,
      schedules: false,
      memory: true,
      authored_memory: false,
      skills: true,
      config: false,
      workspace: false,
      subagents: true,
    });
  });

  it("counts the sub-agent tree in a toggle's items only when the tree is included", () => {
    const input = agentImpactInput({ standing_orders: ["own"], subagent_standing_orders: ["child"] });
    expect(agentRemovalToggleItems(input, false).standing).toEqual(["own"]);
    expect(agentRemovalToggleItems(input, true).standing).toEqual(["own", "child"]);
  });
});

// ─────────────────────────────── the row ───────────────────────────────

describe("the V2 Roster row", () => {
  it("mounts one row per identity, with the buckets that count them", async () => {
    await open();
    const table = screen.getByRole("table", { name: TABLE });
    // Six identities and the header row.
    expect(within(table).getAllByRole("row")).toHaveLength(7);

    const chips = screen.getByRole("group", { name: "Filter the roster" });
    const all = within(chips).getByRole("button", { name: /^All\s*6$/ });
    expect(all.getAttribute("aria-pressed")).toBe("true");
    // Three live custom identities: the retired one is the graveyard's, not a
    // direct one.
    expect(within(chips).getByRole("button", { name: /^Direct\s*3$/ })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /^System\s*1$/ })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /^Graveyard\s*1$/ })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /^Inbox\s*1$/ })).toBeTruthy();

    const researcher = rowFor("researcher")!;
    expect(within(researcher).getByText("custom")).toBeTruthy();
    expect(within(researcher).getByText("enabled")).toBeTruthy();
    expect(within(researcher).getByText("1 skill")).toBeTruthy();
    expect(within(researcher).getByText("inbox 1")).toBeTruthy();
    expect(within(researcher).getByText("cycle 1/3")).toBeTruthy();

    const helper = rowFor("helper")!;
    expect(within(helper).getByText("managed sub-agent")).toBeTruthy();
    const ghost = rowFor("ghost")!;
    expect(within(ghost).getByText("graveyard")).toBeTruthy();
  });

  it("filters the table by a bucket, and the chip's count is the number of rows it shows", async () => {
    await open();
    const chips = screen.getByRole("group", { name: "Filter the roster" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Graveyard\s*1$/ }));
    const table = screen.getByRole("table", { name: TABLE });
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getByText("ghost")).toBeTruthy();
  });

  it("names a catalogue read that failed instead of dropping it from the roster", async () => {
    getJSON.mockImplementation(daemon({ "/api/board": () => Promise.reject(new Error("board unavailable")) }));
    render(<RosterV2 />);
    await screen.findByRole("table", { name: TABLE });

    expect(screen.getByText("The roster is incomplete")).toBeTruthy();
    expect(screen.getByText("1 read failed")).toBeTruthy();
    expect(screen.getByText(/board unavailable/)).toBeTruthy();
    // The rest of the roster is still the daemon's own answer.
    expect(rowFor("researcher")).toBeTruthy();
  });

  it("does not wipe the inbox count when a later board read fails", async () => {
    await open();
    expect(within(rowFor("researcher")!).getByText("inbox 1")).toBeTruthy();

    getJSON.mockImplementation(daemon({ "/api/board": () => Promise.reject(new Error("board unavailable")) }));
    fireEvent.click(screen.getByTitle("Reload"));
    await screen.findByText("The roster is incomplete");
    // Still the number the console last had — an empty list would have meant
    // "no messages", which a failed read does not.
    expect(within(rowFor("researcher")!).getByText("inbox 1")).toBeTruthy();
  });

  it("reports a failed roster read instead of drawing an empty roster", async () => {
    getJSON.mockImplementation(daemon({ "/api/agents": () => Promise.reject(new Error("agents endpoint down")) }));
    render(<RosterV2 />);

    await screen.findByText("The roster could not be read");
    expect(screen.getByText(/agents endpoint down/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("No agents yet")).toBeNull();
  });

  it("opens a row's own configuration and its soul", async () => {
    await open();
    const researcher = rowFor("researcher")!;
    // The slug itself is the disclosure; every other control in the row names
    // its own verb.
    fireEvent.click(within(researcher).getByRole("button", { name: "researcher" }));

    expect(screen.getByText("You are the researcher.")).toBeTruthy();
    expect(screen.getByText("/work/research")).toBeTruthy();
    expect(screen.getByText("2 allow")).toBeTruthy();
    expect(screen.getByText("L3")).toBeTruthy();
  });

  it("wakes, pauses and repairs through the daemon", async () => {
    await open();
    const researcher = rowFor("researcher")!;

    fireEvent.click(within(researcher).getByRole("button", { name: "Wake researcher" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", {
        ref: "researcher",
        reason: "manual operator wake",
      }),
    );

    fireEvent.click(within(researcher).getByRole("button", { name: "Pause researcher" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "researcher", enabled: "false" }),
    );

    fireEvent.click(within(researcher).getByRole("button", { name: "Repair researcher" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/repair", {
        ref: "researcher",
        reason: "operator requested repair from researcher roster card",
      }),
    );
  });

  it("disables wake and repair for a managed sub-agent, and says why", async () => {
    await open();
    const helper = rowFor("helper")!;
    const wake = within(helper).getByRole("button", { name: "Wake helper" }) as HTMLButtonElement;
    const repair = within(helper).getByRole("button", { name: "Repair helper" }) as HTMLButtonElement;
    expect(wake.disabled).toBe(true);
    expect(repair.disabled).toBe(true);
    expect(wake.getAttribute("title")).toBe("managed sub-agent; wake researcher instead");
    expect(repair.getAttribute("title")).toBe("managed sub-agent; request repair through researcher");
  });

  it("retires an identity with the reason the operator typed, drawing only the groups it has", async () => {
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Retire researcher" }));

    const dialog = await screen.findByRole("dialog");
    // The impact had six groups; the other thirteen are not drawn.
    expect(within(dialog).getByText("Standing orders")).toBeTruthy();
    expect(within(dialog).getByText("Private skills")).toBeTruthy();
    expect(within(dialog).queryByText("Sub-agent workspace")).toBeNull();
    expect(within(dialog).queryByText("Authored shared memory")).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Retirement reason"), {
      target: { value: "  superseded  " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Retire" }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/retire", {
        ref: "researcher",
        reason: "superseded",
      }),
    );
    // The dialog closes when the write has ANSWERED, not before.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the retirement dialog open when the write fails", async () => {
    postAction.mockRejectedValue(new Error("retire refused"));
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Retire researcher" }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Retire" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("retire refused", "error"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("removes an identity with the cascade the dialog built", async () => {
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Remove researcher" }));

    const dialog = await screen.findByRole("dialog");
    // The draft opens cleaning every group this identity owns, and says which
    // two outlive it: the workflow reference and the mailbox/audit trail.
    expect(within(dialog).getByText("remove with retained resources")).toBeTruthy();
    expect(
      within(dialog).getByText("delete identity · clean 7 groups · keep 1 workflow reference, 1 mailbox/audit messages"),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/remove", {
        ref: "researcher",
        cascade: {
          standing: true,
          schedules: true,
          memory: true,
          authored_memory: false,
          skills: true,
          config: true,
          workspace: true,
          subagents: false,
        },
      }),
    );
  });

  it("is blocked by a dependent sub-agent tree until the tree is included", async () => {
    await open();
    fireEvent.click(within(rowFor("helper")!).getByRole("button", { name: "Remove helper" }));

    const dialog = await screen.findByRole("dialog");
    // The default cascade follows the tree, so the removal starts unblocked.
    const remove = within(dialog).getByRole("button", { name: "Remove" }) as HTMLButtonElement;
    expect(remove.disabled).toBe(false);

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Dependent sub-agent tree" }));
    await waitFor(() => expect(remove.disabled).toBe(true));
    expect(
      within(dialog).getByText("Dependent sub-agent tree must be retired with this removal before the identity can be deleted."),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Dependent sub-agent tree" }));
    await waitFor(() => expect(remove.disabled).toBe(false));
  });

  it("says what the impact read could not answer, rather than drawing an empty impact", async () => {
    getJSON.mockImplementation(
      daemon({ "/api/agents/impact": () => Promise.reject(new Error("impact unavailable")) }),
    );
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Retire researcher" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/impact unavailable/)).toBeTruthy();
  });

  it("draws the graveyard band newest first, with the cleanup passport", async () => {
    await open();
    expect(screen.getByText("Agent graveyard")).toBeTruthy();
    expect(screen.getByText("1 retired identity")).toBeTruthy();
    expect(screen.getByText(/superseded by researcher/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revive from graveyard ghost" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove from graveyard ghost" })).toBeTruthy();
  });

  it("quiets a noisy guardian and pauses the frequent schedules behind it", async () => {
    await open();
    expect(screen.getByText("Guardian noise")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Quiet noisy guardians" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/capabilities", expect.any(Object)));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/schedule/enable", { id: "sc-1", enabled: "false" }),
    );
  });

  it("pauses one identity's frequent schedules after the operator confirms", async () => {
    await open();
    fireEvent.click(
      within(rowFor("guardian-health")!).getByRole("button", { name: "Pause frequent schedules for guardian-health" }),
    );
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/schedule/enable", { id: "sc-1", enabled: "false" }),
    );
  });

  it("draws eight names and says how many it hid", async () => {
    const many = Array.from({ length: 11 }, (_, i) => `standing-${i}`);
    getJSON.mockImplementation(
      daemon({ "/api/agents/impact": () => Promise.resolve({ standing_orders: many }) }),
    );
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Retire researcher" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("standing-0")).toBeTruthy();
    expect(within(dialog).getByText("standing-7")).toBeTruthy();
    expect(within(dialog).queryByText("standing-8")).toBeNull();
    expect(within(dialog).getByText("3 more")).toBeTruthy();
  });

  it("says how many rows the window is hiding, and draws more on request", async () => {
    const crowd = Array.from({ length: 70 }, (_, i) => ({ id: `c${i}`, slug: `agent-${i}`, enabled: true, kind: "custom" }));
    getJSON.mockImplementation(daemon({ "/api/agents": () => Promise.resolve({ profiles: crowd }) }));
    render(<RosterV2 />);
    await screen.findByRole("table", { name: TABLE });

    const table = screen.getByRole("table", { name: TABLE });
    // The window is 60, plus the header row.
    expect(within(table).getAllByRole("row")).toHaveLength(61);
    const more = screen.getByRole("button", { name: "Show more rows (10 hidden)" });
    fireEvent.click(more);
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(71));
  });

  it("opens the identity page rather than an inline activity panel", async () => {
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Identity page for researcher" }));
    expect(openAgent).toHaveBeenCalledWith("researcher");
  });
});

// ────────────────────────────── the dialogs ─────────────────────────────

describe("the roster dialogs are one implementation", () => {
  it("the legacy page's ledger entry is gone: no file hand-rolls a dialog for the roster", async () => {
    // The row above already proves the V2 shell opens Radix dialogs. What this
    // pins is the OTHER shell: the legacy page renders the same two components,
    // so its own `role="dialog"` count is zero.
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/features/agents/components/Roster.tsx", "utf8");
    expect(src).not.toContain('role="dialog"');
    expect(src).toContain("RetireAgentDialog");
    expect(src).toContain("RemoveAgentDialog");
  });

  it("rebuilds the removal draft for a new identity", async () => {
    await open();
    fireEvent.click(within(rowFor("researcher")!).getByRole("button", { name: "Remove researcher" }));
    let dialog = await screen.findByRole("dialog");
    // "Keep all" leaves nothing selected.
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep all" }));
    await waitFor(() => expect(within(dialog).getByText(/clean 0 groups/)).toBeTruthy());
    expect(within(dialog).getByRole("checkbox", { name: "Standing orders" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(within(rowFor("scribe")!).getByRole("button", { name: "Remove scribe" }));
    dialog = await screen.findByRole("dialog");
    // A fresh identity, a fresh draft: the previous "keep all" did not survive.
    expect(within(dialog).getByRole("checkbox", { name: "Standing orders" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(within(dialog).getByRole("checkbox", { name: "Private memory" }).getAttribute("aria-checked")).toBe("true");
  });
});
