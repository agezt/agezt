// @vitest-environment jsdom
// The team page (view `roster`), its two confirmations, its form, and the rules behind it.
//
// Beside the page's own shape this holds four promises: a read that failed is named and
// what it fed before stays; a read that never answers does not stop the page; a filter's
// count is the number of agents it shows; retiring and removing ask first, in a dialog.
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

vi.mock("@/components/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: (...a: unknown[]) => confirm(...a) }),
}));

vi.mock("@/lib/agentnav", () => ({ openAgent: (...a: unknown[]) => openAgent(...a) }));
vi.mock("@/lib/incidentnav", () => ({ openIncident: (...a: unknown[]) => openIncident(...a) }));

import { RosterV2 } from "@/components/v2/fleet/roster";
import { AgentFormDialog } from "@/components/v2/fleet/roster-form";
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

/** Render the page and wait for the first read to answer. */
async function open() {
  render(<RosterV2 />);
  await screen.findByRole("group", { name: "Filter the roster" });
}

/** Every agent's card, in the order it is drawn. */
function cards(): HTMLElement[] {
  return screen.getAllByRole("listitem").filter((li) => within(li).queryByRole("button", { name: /^Actions for/ }));
}

function card(name: string): HTMLElement {
  return screen.getByRole("button", { name }).closest("li") as HTMLElement;
}

/** Choose one entry of an agent's menu. */
function menu(name: string): void {
  fireEvent.keyDown(within(card(name)).getByRole("button", { name: `Actions for ${name}` }), { key: "Enter" });
}
function pick(name: string, action: string): void {
  menu(name);
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${action}`) }));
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

describe("the team page", () => {
  it("shows every agent once: its name, what it is for, when it wakes, and what is off", async () => {
    await open();
    expect(cards()).toHaveLength(6);

    const chips = screen.getByRole("group", { name: "Filter the roster" });
    expect(within(chips).getByRole("button", { name: /^All\s*6$/ }).getAttribute("aria-pressed")).toBe("true");
    // Three live agents of the person's own: the retired one counts as retired.
    expect(within(chips).getByRole("button", { name: /^Yours\s*3$/ })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /^Built-in\s*1$/ })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /^Retired\s*1$/ })).toBeTruthy();
    expect(within(chips).getByRole("button", { name: /^Has messages\s*1$/ })).toBeTruthy();

    const researcher = card("Researcher");
    expect(within(researcher).getByText("reads things and reports back")).toBeTruthy();
    expect(within(researcher).getByText("1 message waiting, 1 private skill, 1 of 3 rounds done")).toBeTruthy();
    // Nothing is off, so nothing is said.
    expect(within(researcher).queryByText(/enabled/i)).toBeNull();

    expect(within(card("Helper")).getByText("Wakes when Researcher asks")).toBeTruthy();
    expect(within(card("Scribe")).getByText("Paused")).toBeTruthy();
    expect(within(card("Broken")).getByText("Needs repair")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Retired" })).getByRole("button", { name: "Ghost" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Built-in guardians" })).getByRole("button", { name: "Guardian · Health" })).toBeTruthy();
  });

  it("filters the team, and the chip's count is the number of agents it shows", async () => {
    await open();
    const chips = screen.getByRole("group", { name: "Filter the roster" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Retired\s*1$/ }));
    expect(cards()).toHaveLength(1);
    expect(card("Ghost")).toBeTruthy();
  });

  it("names a read that failed instead of dropping it", async () => {
    getJSON.mockImplementation(daemon({ "/api/board": () => Promise.reject(new Error("board unavailable")) }));
    await open();
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/Could not read their messages/)).toBeTruthy();
    expect(within(alert).getByText(/board unavailable/)).toBeTruthy();
    expect(card("Researcher")).toBeTruthy();
  });

  it("does not wipe the waiting messages when a later board read fails", async () => {
    await open();
    expect(within(card("Researcher")).getByText(/1 message waiting/)).toBeTruthy();

    getJSON.mockImplementation(daemon({ "/api/board": () => Promise.reject(new Error("board unavailable")) }));
    fireEvent.click(screen.getByTitle("Reload"));
    await screen.findByRole("alert");
    // The number it last had: an empty list would have meant "no messages".
    expect(within(card("Researcher")).getByText(/1 message waiting/)).toBeTruthy();
  });

  it("reports a failed roster read instead of drawing an empty team", async () => {
    getJSON.mockImplementation(daemon({ "/api/agents": () => Promise.reject(new Error("agents endpoint down")) }));
    render(<RosterV2 />);

    await screen.findByText("The roster could not be read");
    expect(screen.getByText(/agents endpoint down/)).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.queryByText("No agents yet")).toBeNull();
  });

  it("wakes, pauses and repairs through the daemon", async () => {
    await open();
    pick("Researcher", "Wake now");
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", {
        ref: "researcher",
        reason: "manual operator wake",
      }),
    );

    await waitFor(() => expect(toast).toHaveBeenCalledWith("researcher wake queued", "success"));
    pick("Researcher", "Pause");
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "researcher", enabled: "false" }),
    );

    await waitFor(() => expect(toast).toHaveBeenCalledWith("researcher paused", "success"));
    pick("Researcher", "Repair");
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/repair", {
        ref: "researcher",
        reason: "operator requested repair from researcher roster card",
      }),
    );
  });

  it("does not wake or repair a managed agent, and says why", async () => {
    await open();
    menu("Helper");
    const wake = screen.getByRole("menuitem", { name: /^Wake now/ });
    const repair = screen.getByRole("menuitem", { name: /^Repair/ });
    expect(wake.getAttribute("aria-disabled")).toBe("true");
    expect(repair.getAttribute("aria-disabled")).toBe("true");
    expect(within(wake).getByText("Managed sub-agent; wake researcher instead")).toBeTruthy();
    expect(within(repair).getByText("Managed sub-agent; request repair through researcher")).toBeTruthy();
    fireEvent.click(wake);
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("retires an identity with the reason the operator typed, drawing only the groups it has", async () => {
    await open();
    pick("Researcher", "Retire");

    const dialog = await screen.findByRole("dialog");
    // The impact had six groups; the other thirteen are not drawn.
    expect(within(dialog).getByText("Standing orders")).toBeTruthy();
    expect(within(dialog).getByText("Private skills")).toBeTruthy();
    expect(within(dialog).queryByText("Work folders of its helpers")).toBeNull();
    expect(within(dialog).queryByText("Shared memory it wrote")).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Why"), {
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
    pick("Researcher", "Retire");

    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Retire" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("retire refused", "error"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("removes an identity with the cascade the dialog built", async () => {
    await open();
    pick("Researcher", "Remove");

    const dialog = await screen.findByRole("dialog");
    // The draft opens cleaning every group this identity owns, and says which
    // two outlive it: the workflow reference and the mailbox/audit trail.
    const plan = within(dialog).getByRole("status").textContent!;
    expect(plan).toMatch(/^Deletes the agent and 1 standing order/);
    expect(plan).toContain("Keeps 1 workflow reference, 1 message.");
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
    pick("Helper", "Remove");

    const dialog = await screen.findByRole("dialog");
    // The default cascade follows the tree, so the removal starts unblocked.
    const remove = within(dialog).getByRole("button", { name: "Remove" }) as HTMLButtonElement;
    expect(remove.disabled).toBe(false);

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Its helpers" }));
    await waitFor(() => expect(remove.disabled).toBe(true));
    expect(
      within(dialog).getByText("It still has helpers. Tick “Its helpers” to retire them, or it cannot be removed."),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Its helpers" }));
    await waitFor(() => expect(remove.disabled).toBe(false));
  });

  it("says what the impact read could not answer, rather than drawing an empty impact", async () => {
    getJSON.mockImplementation(
      daemon({ "/api/agents/impact": () => Promise.reject(new Error("impact unavailable")) }),
    );
    await open();
    pick("Researcher", "Retire");

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/impact unavailable/)).toBeTruthy();
  });

  it("keeps every choice of a removal it could not read, and reads it again", async () => {
    let fails = true;
    getJSON.mockImplementation(
      daemon({
        "/api/agents/impact": () =>
          fails ? Promise.reject(new Error("impact unavailable")) : Promise.resolve({ schedules: ["morning"] }),
      }),
    );
    await open();
    pick("Researcher", "Remove");

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText("not known")).toHaveLength(8);
    expect(within(dialog).getByText("Deletes the agent and nothing else.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Schedules" }));
    expect(within(dialog).getByText(/what it has of the things you ticked/)).toBeTruthy();

    fails = false;
    fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(dialog).getAllByRole("checkbox")).toHaveLength(1));
    expect(within(dialog).queryByText("not known")).toBeNull();
  });

  it("keeps a retired agent with its reason, to bring back or remove", async () => {
    await open();
    expect(within(card("Ghost")).getByText(/^Retired .*: superseded by researcher$/)).toBeTruthy();
    menu("Ghost");
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeTruthy();
    // A retired agent has nothing to wake or pause.
    expect(screen.queryByRole("menuitem", { name: /^Wake now/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Pause" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Bring back" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/agents/revive", { ref: "ghost" }));
  });

  it("never offers to remove a built-in guardian", async () => {
    await open();
    menu("Guardian · Health");
    expect(screen.queryByRole("menuitem", { name: "Remove" })).toBeNull();
  });

  it("quiets a noisy guardian and pauses the frequent schedules behind it", async () => {
    await open();
    expect(screen.getByText(/1 guardian can spend, remember or notify you more than needed/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Quiet guardians" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/capabilities", expect.any(Object)));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/schedule/enable", { id: "sc-1", enabled: "false" }),
    );
  });

  it("pauses one agent's frequent schedules after the person confirms", async () => {
    await open();
    pick("Guardian · Health", "Pause frequent schedules");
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
    pick("Researcher", "Retire");

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/^standing-0, .*standing-7 and 3 more$/)).toBeTruthy();
    expect(within(dialog).queryByText(/standing-8/)).toBeNull();
  });

  it("says how many agents are not drawn yet, draws them on request, and finds them by name", async () => {
    const crowd = Array.from({ length: 70 }, (_, i) => ({ id: `c${i}`, slug: `agent-${i}`, enabled: true, kind: "custom" }));
    getJSON.mockImplementation(daemon({ "/api/agents": () => Promise.resolve({ profiles: crowd }) }));
    await open();
    expect(cards()).toHaveLength(60);
    fireEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
    await waitFor(() => expect(cards()).toHaveLength(70));
    fireEvent.change(screen.getByLabelText("Search the team"), { target: { value: "agent-6" } });
    // agent-6 and agent-60 to agent-69.
    await waitFor(() => expect(cards()).toHaveLength(11));
  });

  it("opens the agent's page", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Researcher" }));
    expect(openAgent).toHaveBeenCalledWith("researcher");
  });
});

// ────────────────────────────── the dialogs ─────────────────────────────

describe("the roster dialogs", () => {
  it("rebuilds the removal draft for a new identity", async () => {
    await open();
    pick("Researcher", "Remove");
    let dialog = await screen.findByRole("dialog");
    // "Keep all" leaves nothing selected.
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep all" }));
    await waitFor(() => expect(within(dialog).getByText(/^Deletes the agent and nothing else\./)).toBeTruthy());
    expect(within(dialog).getByRole("checkbox", { name: "Standing orders" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    pick("Scribe", "Remove");
    dialog = await screen.findByRole("dialog");
    // A fresh identity, a fresh draft: the previous "keep all" did not survive.
    expect(within(dialog).getByRole("checkbox", { name: "Standing orders" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(within(dialog).getByRole("checkbox", { name: "Private memory" }).getAttribute("aria-checked")).toBe("true");
  });
});

// ─────────────────────────────── the form ───────────────────────────────
//
// What is asserted is the payload the dialog posts; the pure rules are in
// `src/lib/rosterform.test.ts`.

/** A two- or three-way choice the form draws as a real radiogroup. */
function choose(group: string, name: RegExp | string) {
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name }),
  );
}

describe("the roster form", () => {
  /** Render the dialog the way both shells do, and hand back its callbacks. */
  function renderForm(profile: Parameters<typeof AgentFormDialog>[0]["profile"] = null) {
    const onSaved = vi.fn();
    const onError = vi.fn();
    render(
      <AgentFormDialog open onOpenChange={() => {}} profile={profile} onSaved={onSaved} onError={onError} />,
    );
    return { onSaved, onError };
  }

  /** The profile the dialog posted, once it has posted one. */
  function postedProfile(): Record<string, unknown> {
    const call = postJSON.mock.calls.at(-1);
    if (!call) throw new Error("the form posted nothing");
    return (call[1] as { profile: Record<string, unknown> }).profile;
  }

  it("disables Create until the slug is valid, then posts the profile shape", async () => {
    const { onSaved } = renderForm();
    const create = screen.getByRole("button", { name: /Create agent/ }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Agent slug"), { target: { value: "BAD SLUG" } });
    expect((screen.getByRole("button", { name: /Create agent/ }) as HTMLButtonElement).disabled).toBe(true);
    // The operator is TOLD why, not just shown a disabled button.
    expect(screen.getByText(/Use lower-case letters, digits, dot, dash or underscore/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Agent slug"), { target: { value: "researcher" } });
    fireEvent.change(screen.getByLabelText("Agent soul"), { target: { value: "You dig deep." } });
    // Model is chosen via the V2 picker (a trigger + a dialog), not a text
    // input — the model/fallbacks → wire-shape mapping is covered directly by
    // the `profileFields` witnesses in `src/lib/rosterform.test.ts`.
    fireEvent.change(screen.getByLabelText("Max cost per run"), { target: { value: "0.50" } });
    const btn = screen.getByRole("button", { name: /Create agent/ }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        "/api/agents/add",
        expect.objectContaining({
          profile: expect.objectContaining({
            slug: "researcher",
            soul: "You dig deep.",
            max_cost_mc: 500_000_000,
          }),
        }),
      ),
    );
    expect(onSaved).toHaveBeenCalledWith("researcher", true);
  });

  it("previews the durable task contract while creating an agent", () => {
    renderForm();

    // The preview is NOT behind a fold: it is the sentence the operator is
    // agreeing to, and the legacy form hid it inside "Tools, tasks & overrides".
    expect(screen.getByLabelText("Task contract preview").textContent).toContain(
      "Persistent agent, stays alive after runs, no durable tasks",
    );

    choose("Agent lifecycle", /One-shot/);
    fireEvent.change(screen.getByLabelText("Every-cycle tasks"), { target: { value: "check inbox" } });
    fireEvent.change(screen.getByLabelText("Total tasklist"), { target: { value: "ship migration\nwrite report" } });

    expect(screen.getByLabelText("Task contract preview").textContent).toContain(
      "One-shot agent, retires on completion, 1 cycle / 2 total tasks, 0/2 total done",
    );
  });

  it("treats max cycles as a cycle contract, in the preview and in the payload", async () => {
    renderForm();

    choose("Agent lifecycle", /Persistent/);
    fireEvent.change(screen.getByLabelText("Max cycles"), { target: { value: "3" } });

    expect(screen.getByLabelText("Task contract preview").textContent).toContain(
      "Cycle agent, repeats on each wake, 0/3 cycles, retires at max cycles",
    );

    fireEvent.change(screen.getByLabelText("Agent slug"), { target: { value: "cycler" } });
    fireEvent.click(screen.getByRole("button", { name: /Create agent/ }));

    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    // The preview and the payload are the same rule — the legacy form computed
    // this twice and could have disagreed with itself.
    expect(postedProfile().lifecycle).toEqual({ mode: "cycle", retire_on_complete: false, max_cycles: 3 });
  });

  it("rejects a bad max-cost without posting", async () => {
    const { onError } = renderForm();
    fireEvent.change(screen.getByLabelText("Agent slug"), { target: { value: "ops" } });
    fireEvent.change(screen.getByLabelText("Max cost per run"), { target: { value: "lots" } });
    fireEvent.click(screen.getByRole("button", { name: /Create agent/ }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith("max cost must be a dollar amount like 0.50"));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("sends no policy the operator never chose", async () => {
    // The legacy form's default was blank for `lifecycleMode` and
    // `selfRepairEnabled`, so a new agent that was never given a lifecycle sent
    // none and the daemon applied its own default. A default here would write a
    // lifecycle onto EVERY new agent.
    renderForm();
    fireEvent.change(screen.getByLabelText("Agent slug"), { target: { value: "bare" } });
    fireEvent.click(screen.getByRole("button", { name: /Create agent/ }));

    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    const profile = postedProfile();
    expect(profile.lifecycle).toBeUndefined();
    expect(profile.retry_policy).toBeUndefined();
    expect(profile.health_policy).toBeUndefined();
    expect(profile.self_repair).toBeUndefined();
    expect(profile.tasklist).toBeUndefined();
    // The two fields the payload always carries keep the daemon's own defaults.
    expect(profile.direct_callable).toBe(true);
    expect(profile.trust_ceiling).toBe("L4");
  });

  it("edits an identity through the same dialog, and never offers its slug", async () => {
    const { onSaved } = renderForm(PROFILES[0] as never);

    // The slug is the agent's ADDRESS — shown, never editable.
    expect(screen.queryByLabelText("Agent slug")).toBeNull();
    expect(screen.getByText(/slug is permanent/).parentElement!.textContent).toContain("researcher");
    // And the draft opens showing what the daemon actually stores.
    expect((screen.getByLabelText("Agent soul") as HTMLTextAreaElement).value).toBe("You are the researcher.");
    expect((screen.getByLabelText("Max cost per run") as HTMLInputElement).value).toBe("0.00025");

    fireEvent.change(screen.getByLabelText("Agent name"), { target: { value: "Researcher II" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));

    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", expect.any(Object)));
    expect(postJSON.mock.calls.at(-1)![1]).toMatchObject({
      ref: "researcher",
      profile: expect.objectContaining({ name: "Researcher II" }),
    });
    expect(onSaved).toHaveBeenCalledWith("researcher", false);
  });

  it("hides the fallback field for a chain model, and sends none", async () => {
    // A `@chain` model carries its own fallback ladder, so `profileFields`
    // drops per-agent fallbacks — offering the field would be offering a value
    // the daemon ignores.
    renderForm({ slug: "chained", model: "@fast", fallbacks: ["m2", "m3"] } as never);

    expect(screen.queryByLabelText("Fallback models")).toBeNull();
    expect(screen.getByText("This chain has its own backup models: @fast")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => expect(postJSON).toHaveBeenCalled());
    expect(postedProfile().model).toBe("@fast");
    expect(postedProfile().fallbacks).toBeUndefined();
  });

  it("opens from the row, and closes when the write has answered", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: /New agent/ }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Agent slug"), { target: { value: "scribe-2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Create agent/ }));

    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/add", expect.any(Object)));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast).toHaveBeenCalledWith("agent scribe-2 created", "success");
  });

  it("opens an edit from the row, and rebuilds the draft for a new identity", async () => {
    await open();
    pick("Researcher", "Edit");
    let dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Agent name"), { target: { value: "Typed over" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    pick("Scribe", "Edit");
    dialog = await screen.findByRole("dialog");
    // A fresh identity, a fresh draft: what the operator typed into the previous
    // one did not survive, and neither did the previous identity's soul.
    expect((within(dialog).getByLabelText("Agent name") as HTMLInputElement).value).toBe("Scribe");
    expect((within(dialog).getByLabelText("Agent soul") as HTMLTextAreaElement).value).toBe("");
  });

  it("draws no fold the operator did not open", async () => {
    renderForm();
    // A closed fold is not in the DOM at all: the optional policy detail is not
    // something a screen reader — or a test — should have to walk past, and the
    // legacy form's disclosures kept their children mounted.
    expect(screen.queryByLabelText("Retry attempts")).toBeNull();
    expect(screen.queryByLabelText("Tool allowlist")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "When it fails" }));
    expect(await screen.findByLabelText("Retry attempts")).toBeTruthy();
    // One fold at a time: opening the resilience policy does not open the tool
    // policy with it.
    expect(screen.queryByLabelText("Tool allowlist")).toBeNull();
  });

  it("says which write happened when an edit is saved from the row", async () => {
    await open();
    pick("Researcher", "Edit");
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Agent name"), { target: { value: "Researcher II" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^Save$/ }));

    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", expect.any(Object)));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The sentence says WHICH write happened — a create and an edit are not the
    // same thing, and the operator has no other way to tell them apart.
    expect(toast).toHaveBeenCalledWith("agent researcher updated", "success");
  });
});
