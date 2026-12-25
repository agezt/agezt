// @vitest-environment jsdom
// The census (view `agents`): everything that runs by itself, in groups.
//
// The promises held here: a read that failed is named and never looks like "none"; no
// census is drawn from half the reads; every filter is reachable with its count.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";

const { getJSON, postJSON, postAction, toast, openAgent } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  openAgent: vi.fn(),
}));

// The live feed. `subscribe` keeps ONE identity, as the real hook's does — a
// subscribe that changed on every render would re-run the machine's effect and
// cancel the debounce timer it is about to schedule.
const live = vi.hoisted(() => ({
  events: [] as {
    id?: string;
    kind?: string;
    subject?: string;
    payload?: Record<string, unknown>;
    actor?: string;
    ts_unix_ms?: number;
  }[],
  listener: null as null | ((ev: {
    kind?: string;
    subject?: string;
    payload?: Record<string, unknown>;
    actor?: string;
  }) => void),
  subscribe: (fn: (ev: {
    kind?: string;
    subject?: string;
    payload?: Record<string, unknown>;
    actor?: string;
  }) => void) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (live as any).listener = fn;
    return () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (live as any).listener = null;
    };
  },
}));

// The roster pager is mocked whole: the row reads `paged`, `error`, `hasMore`
// and `moreError` from it, and the transport behind it is not this file's
// subject. `error` is the field the legacy page threw away.
const pager = vi.hoisted(() => ({
  paged: [] as unknown[],
  error: null as string | null,
  loading: false,
  loadMore: vi.fn(async () => {}),
  loadingMore: false,
  moreError: null as string | null,
  hasMore: false,
  reload: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  authHeaders: (h?: HeadersInit) => new Headers(h),
}));

vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: live.events, connected: true, subscribe: live.subscribe }),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: vi.fn() }),
}));

vi.mock("@/app/cursor-pager", () => ({ useAgentsPager: () => pager }));

vi.mock("@/lib/agentnav", () => ({ openAgent: (...a: unknown[]) => openAgent(...a) }));

import { FleetDirectoryV2 } from "@/components/v2/fleet/directory";
import { useFleetDirectory } from "@/components/v2/fleet/use-directory";

// ───────────────────────────── the fixtures ─────────────────────────────
//
// Six roster identities, two standing orders, three schedules, one workflow,
// one run in flight and a running Pulse. The census numbers below are DERIVED
// from the rules, not from the row: every one of them is a count this file
// checks against a fixture it can count by hand.

const PROFILES = [
  {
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
  },
  { slug: "guardian-health", name: "Guardian · Health", enabled: true, system: true, kind: "system" },
  { slug: "scribe", name: "Scribe", enabled: false, kind: "custom" },
  { slug: "ghost", name: "Ghost", enabled: true, retired: true, kind: "custom", soul: "You are retired." },
  {
    slug: "broken",
    name: "Broken",
    enabled: true,
    kind: "custom",
    status: { health_state: "degraded" },
  },
  { slug: "helper", name: "Helper", enabled: true, kind: "subagent", managed: true, parent_agent: "researcher" },
];

const ORDERS = [
  {
    id: "so-1",
    name: "Morning digest",
    enabled: true,
    agent: "researcher",
    plan: "summarize what changed",
    triggers: [{ type: "cron", schedule: "0 9 * * *" }],
  },
  {
    id: "so-2",
    name: "Scribe digest",
    enabled: true,
    agent: "scribe",
    triggers: [
      { type: "cron", schedule: "0 7 * * *" },
      { type: "event", subject: "task.failed" },
    ],
  },
];

const SCHEDULES = [
  {
    id: "sc-1",
    target: "workflow",
    workflow: "triage",
    enabled: true,
    cadence: "every 1h",
    mode: "interval",
    next_run_unix: 1_800_000_000,
    fires: 12,
  },
  { id: "sc-2", agent: "scribe", intent: "sweep", enabled: true, cadence: "every 30m", mode: "interval" },
  { id: "sc-3", agent: "scribe", intent: "watch", enabled: true, cadence: "every 2h", mode: "continuous" },
];

const WORKFLOWS = [
  { id: "wf-1", name: "triage", description: "triage a bug", enabled: true, trigger_kind: "webhook", node_count: 4 },
];

const RUNS = [
  { correlation_id: "r1", status: "running", agent: "researcher", started_unix_ms: 1_700_000_000_000 },
];

const PULSE = { running: true, cadence_ms: 60_000 };

/** The daemon answering every read the row makes. */
function daemon(overrides: Record<string, () => Promise<unknown>> = {}) {
  return (path: string) => {
    const override = overrides[path];
    if (override) return override();
    if (path === "/api/runs") return Promise.resolve({ runs: RUNS });
    if (path === "/api/standing") return Promise.resolve({ orders: ORDERS });
    if (path === "/api/schedules") return Promise.resolve({ schedules: SCHEDULES });
    if (path === "/api/workflows") return Promise.resolve({ workflows: WORKFLOWS });
    if (path === "/api/pulse") return Promise.resolve(PULSE);
    return Promise.reject(new Error(`unexpected ${path}`));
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
  openAgent.mockReset();
  pager.paged = PROFILES;
  pager.error = null;
  pager.loading = false;
  pager.loadingMore = false;
  pager.moreError = null;
  pager.hasMore = false;
  pager.loadMore.mockReset();
  pager.loadMore.mockResolvedValue(undefined);
  pager.reload.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  live.listener = null;
  live.events = [];
  getJSON.mockImplementation(daemon());
});

afterEach(cleanup);

async function renderRow() {
  render(<FleetDirectoryV2 />);
  await waitFor(() => expect(screen.getByRole("list", { name: "Agents" })).toBeTruthy());
}

/** The row that carries this name. */
function toggle(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}
function rowFor(name: string): HTMLElement {
  return toggle(name).closest("li") as HTMLElement;
}
function openRow(name: string): HTMLElement {
  fireEvent.click(toggle(name));
  return rowFor(name);
}

/** Every row on the page, in order. */
function bodyRows(): HTMLElement[] {
  return screen.getAllByRole("button").filter((b) => b.hasAttribute("aria-labelledby") && b.hasAttribute("aria-expanded"));
}

/** Opens the "Show" list and gives back its options. */
function filters(): HTMLElement[] {
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Show" }), { key: "Enter" });
  return screen.getAllByRole("option");
}
function show(option: string): void {
  fireEvent.keyDown(filters().find((o) => o.textContent === option)!, { key: "Enter" });
}

describe("the census", () => {
  it("says how much there is, and how much of it is off", async () => {
    await renderRow();
    // 6 agents + 2 standing orders + 3 schedules + 1 workflow + 3 system parts. Running: the
    // run in flight, the heartbeat and the overseer.
    expect(screen.getByRole("status").textContent).toBe(
      "15 things in all: 3 running now, 8 waiting to wake, 1 needs repair, 1 retired.",
    );
    expect(bodyRows()).toHaveLength(15);
  });

  it("groups what runs, and says in words what wakes each one", async () => {
    await renderRow();
    for (const [group, size] of [["Agents", 6], ["Standing orders", 2], ["Schedules", 3], ["Workflows", 1], ["Parts of the system", 3]] as const) {
      expect(within(screen.getByRole("list", { name: group })).getAllByRole("button")).toHaveLength(size);
    }
    expect(within(rowFor("Researcher")).getByText("Working now")).toBeTruthy();
    expect(within(rowFor("Scribe")).getByText("Paused")).toBeTruthy();
    expect(within(rowFor("Broken")).getByText("Needs repair")).toBeTruthy();
    // Nothing is wrong with it, so it carries no badge.
    expect(rowFor("Helper").textContent).toBe("HelperWakes when Researcher asks");
    expect(within(rowFor("Morning digest")).getByText("Researcher, every day at 09:00")).toBeTruthy();
    expect(within(rowFor("triage")).getByText("When another program calls it")).toBeTruthy();
  });

  it("draws no census until the catalogue read has answered", async () => {
    // THE DEFECT: the row gated its loading state on "is the fleet empty yet?",
    // and the fleet is never empty — the three system engines are always in it.
    // So the first paint was a half-read census: roster 0, workflows 0, drawn
    // as if the daemon had answered.
    let release: (v: unknown) => void = () => {};
    const gate = new Promise((res) => {
      release = res;
    });
    getJSON.mockImplementation(daemon({ "/api/workflows": () => gate }));

    render(<FleetDirectoryV2 />);
    await waitFor(() => expect(screen.getByText("Loading what runs…")).toBeTruthy());
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.queryByRole("status", { name: /things in all/ })).toBeNull();

    release({ workflows: WORKFLOWS });
    await waitFor(() => expect(bodyRows()).toHaveLength(15));
    expect(screen.queryByText("Loading what runs…")).toBeNull();
  });

  it("names a catalogue read that failed instead of dropping it from the census", async () => {
    // THE DEFECT: the legacy page assigned only the FULFILLED reads, so a
    // daemon that could not answer /api/workflows drew a fleet with no
    // workflows in it — indistinguishable from a fleet that has none.
    getJSON.mockImplementation(
      daemon({
        "/api/workflows": () => Promise.reject(new Error("workflows unavailable")),
        "/api/pulse": () => Promise.reject(new Error("pulse unavailable")),
      }),
    );
    await renderRow();

    // Both are named: a census that named one would be guessing about the other.
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/Could not read the workflows, the heartbeat\./)).toBeTruthy();
    expect(within(alert).getByText(/workflows unavailable/)).toBeTruthy();
    expect(within(alert).getByText(/pulse unavailable/)).toBeTruthy();
    // The rest of the census is still the daemon's own answer — one failed
    // read does not blank the page.
    expect(rowFor("Morning digest")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "triage" })).toBeNull();
    // A failed Pulse read does not delete the engine: the three system engines
    // are always in the census, with or without the daemon's answer about them.
    expect(rowFor("Pulse")).toBeTruthy();
    expect(bodyRows()).toHaveLength(14);
  });

  it("names the standing-orders and schedules reads when those are the ones that failed", async () => {
    // The other half of the same rule: every catalogue read carries its OWN
    // failure, so the pair that answered in the test above must be named when it
    // is the pair that did not.
    getJSON.mockImplementation(
      daemon({
        "/api/standing": () => Promise.reject(new Error("standing unavailable")),
        "/api/schedules": () => Promise.reject(new Error("schedules unavailable")),
      }),
    );
    await renderRow();

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/Could not read the standing orders, the schedules\./)).toBeTruthy();
    expect(within(alert).getByText(/standing unavailable/)).toBeTruthy();
    expect(within(alert).getByText(/schedules unavailable/)).toBeTruthy();
    // The reads that answered still draw their own rows.
    expect(rowFor("triage")).toBeTruthy();
    expect(rowFor("Pulse")).toBeTruthy();
  });

  it("reports a failed roster read instead of drawing an empty census", async () => {
    // THE DEFECT: `useAgentsPager` returns an `error` and the legacy page never
    // destructured it, so a failing /api/agents drew "No agents yet".
    pager.error = "agents endpoint down";
    render(<FleetDirectoryV2 />);
    await waitFor(() => expect(screen.getByText("The agents could not be read")).toBeTruthy());
    expect(screen.getByText(/agents endpoint down/)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("does not say a number for what is running when the runs read failed", async () => {
    getJSON.mockImplementation(daemon({ "/api/runs": () => Promise.reject(new Error("runs unavailable")) }));
    await renderRow();
    expect(screen.getByRole("status").textContent).not.toMatch(/running/);
    expect(screen.getByText(/Could not read what is running now/)).toBeTruthy();
    expect(rowFor("Researcher")).toBeTruthy();
  });

  it("offers every filter with its count, and a filter narrows the list", async () => {
    await renderRow();
    expect(filters().map((o) => o.textContent)).toEqual([
      "Everything (15)",
      "Running now (3)",
      "Needs repair (1)",
      "All agents (6)",
      "Your agents (4)",
      "Helpers (1)",
      "Built-in guardians (1)",
      "Retired (1)",
      "Standing orders (2)",
      "Schedules (3)",
      "Workflows (1)",
      "Parts of the system (3)",
    ]);
    fireEvent.keyDown(screen.getAllByRole("option")[1], { key: "Enter" });
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    expect(screen.queryByRole("button", { name: "Morning digest" })).toBeNull();
    show("Everything (15)");
    await waitFor(() => expect(bodyRows()).toHaveLength(15));
  });

  it("searches names, descriptions, models and triggers, and says how many matched", async () => {
    await renderRow();
    const input = screen.getByLabelText("Search what runs");
    // A description: the standing order's plan.
    fireEvent.change(input, { target: { value: "summarize what changed" } });
    await waitFor(() => expect(screen.getByText("1 of 15 shown")).toBeTruthy());
    expect(bodyRows()).toHaveLength(1);
    // A model: no name carries it.
    fireEvent.change(input, { target: { value: "gpt-5" } });
    await waitFor(() => expect(bodyRows()).toHaveLength(1));
    expect(toggle("Researcher")).toBeTruthy();
    // An event: the order that listens for it and the agent it wakes.
    fireEvent.change(input, { target: { value: "task.failed" } });
    await waitFor(() => expect(screen.getByText("2 of 15 shown")).toBeTruthy());
    expect(bodyRows()).toHaveLength(2);
    fireEvent.change(input, { target: { value: "zzz" } });
    await waitFor(() => expect(screen.getByText('Nothing matches "zzz"')).toBeTruthy());
    expect(bodyRows()).toHaveLength(0);
  });

  it("opens an entity's own details, and closes them again", async () => {
    await renderRow();
    expect(toggle("Researcher").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("You are the researcher.")).toBeNull();

    openRow("Researcher");
    expect(screen.getByText("What wakes it")).toBeTruthy();
    expect(screen.getByText("You are the researcher.")).toBeTruthy();
    expect(screen.getByText("/work/research")).toBeTruthy();
    expect(screen.queryByText("You are retired.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open its page" }));
    expect(openAgent).toHaveBeenCalledWith("researcher");

    fireEvent.click(toggle("Researcher"));
    await waitFor(() => expect(screen.queryByText("You are the researcher.")).toBeNull());
  });

  it("wakes and pauses through the daemon, and says what it did", async () => {
    await renderRow();
    fireEvent.click(within(openRow("Researcher")).getByRole("button", { name: "Wake now" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", {
        ref: "researcher",
        reason: "manual operator wake",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Researcher wake queued", "success"));

    const scribe = openRow("Scribe");
    expect(within(scribe).queryByRole("button", { name: "Pause" })).toBeNull();
    fireEvent.click(within(scribe).getByRole("button", { name: "Resume" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "scribe", enabled: "true" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Scribe resumed", "success"));
  });

  it("shows every reason an agent wakes for, also the ones its row left out", async () => {
    await renderRow();
    const scribe = openRow("Scribe");
    expect(within(scribe).getByText("Every day at 07:00")).toBeTruthy();
    expect(within(scribe).getByText("When some work fails")).toBeTruthy();
    expect(within(scribe).getByText("Every 30 minutes")).toBeTruthy();
    expect(within(scribe).getByText("Loops continuously — re-runs a cooldown after each completion.")).toBeTruthy();
  });

  it("offers wake and pause to a live agent and to nothing else", async () => {
    await renderRow();
    expect(within(openRow("Researcher")).getByRole("button", { name: "Wake now" })).toBeTruthy();
    for (const name of ["Ghost", "Morning digest", "Run workflow triage", "triage", "Reaper"]) {
      const row = openRow(name);
      expect(within(row).queryByRole("button", { name: "Wake now" })).toBeNull();
      expect(within(row).queryByRole("button", { name: "Pause" })).toBeNull();
    }
  });

  it("keeps two rows busy at once, so a second action does not clear the first's spinner", async () => {
    const releases: Array<() => void> = [];
    postJSON.mockImplementation(() => new Promise<void>((resolve) => releases.push(() => resolve())));
    postAction.mockImplementation(() => new Promise<void>((resolve) => releases.push(() => resolve())));
    await renderRow();
    for (const name of ["Researcher", "Scribe", "Helper"]) openRow(name);

    fireEvent.click(within(rowFor("Researcher")).getByRole("button", { name: "Wake now" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    fireEvent.click(within(rowFor("Scribe")).getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledTimes(1));

    // Both are in flight, and BOTH controls say so.
    expect((within(rowFor("Researcher")).getByRole("button", { name: "Wake now" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((within(rowFor("Scribe")).getByRole("button", { name: "Resume" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    // A third row is not busy just because two others are.
    expect((within(rowFor("Helper")).getByRole("button", { name: "Wake now" }) as HTMLButtonElement).disabled).toBe(false);

    releases.forEach((release) => release());
    await waitFor(() =>
      expect((within(rowFor("Researcher")).getByRole("button", { name: "Wake now" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
    expect((within(rowFor("Scribe")).getByRole("button", { name: "Resume" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("draws a window of rows and says how many it hid", async () => {
    // 70 extra schedules take the census to 85 rows; the table draws a window of
    // 60 and names the rest rather than drawing 85 rows of scroll.
    const many = Array.from({ length: 70 }, (_, i) => ({
      id: `sc-x${i}`,
      intent: `sweep ${i}`,
      enabled: true,
      cadence: "every 1h",
      mode: "interval",
    }));
    getJSON.mockImplementation(
      daemon({ "/api/schedules": () => Promise.resolve({ schedules: [...SCHEDULES, ...many] }) }),
    );
    await renderRow();
    expect(bodyRows()).toHaveLength(60);
    expect(screen.getByRole("button", { name: "Show 25 more" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Show \d+ more$/ }));
    await waitFor(() => expect(bodyRows()).toHaveLength(85));
    expect(screen.queryByRole("button", { name: /^Show \d+ more$/ })).toBeNull();

    // A filter change starts from the top of the NEW result set: a window the
    // operator grew for one query does not carry into the next one.
    show("Running now (3)");
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    show("Everything (85)");
    await waitFor(() => expect(bodyRows()).toHaveLength(60));
  });

  it("reads the runs every 6 s and the rest every 30 s, and debounces the catalogue reload", async () => {
    const intervals: number[] = [];
    const timeouts: number[] = [];
    const debounceHandles: Array<ReturnType<typeof setTimeout>> = [];
    const cleared: unknown[] = [];
    const realInterval = globalThis.setInterval;
    const realTimeout = globalThis.setTimeout;
    const realClearTimeout = globalThis.clearTimeout;
    const intervalSpy = vi.spyOn(globalThis, "setInterval").mockImplementation(((fn: () => void, ms?: number) => {
      intervals.push(Number(ms));
      return realInterval(fn, ms);
    }) as unknown as typeof globalThis.setInterval);
    const timeoutSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      const id = realTimeout(fn, ms);
      timeouts.push(Number(ms));
      if (Number(ms) === 1200) debounceHandles.push(id);
      return id;
    }) as unknown as typeof globalThis.setTimeout);
    const clearSpy = vi.spyOn(globalThis, "clearTimeout").mockImplementation(((id?: ReturnType<typeof setTimeout>) => {
      cleared.push(id);
      return realClearTimeout(id);
    }) as unknown as typeof globalThis.clearTimeout);

    try {
      await renderRow();
      // The runs read repeats every 6 s — the census needs "is it running now";
      // the catalogue and the roster page repeat every 30 s.
      expect(intervals).toContain(6000);
      expect(intervals).toContain(30000);

      // An event that changes the catalogue reloads it after a 1200 ms debounce,
      // so a burst of events is one read rather than one read per event.
      expect(timeouts).not.toContain(1200);
      live.listener?.({ kind: "roster.created" });
      expect(timeouts).toContain(1200);

      // The second event of a burst CANCELS the read the first one armed. Without
      // the cancel the burst is one read per event, which is the thing the
      // debounce exists to prevent.
      live.listener?.({ kind: "roster.created" });
      expect(debounceHandles.length).toBe(2);
      expect(cleared).toContain(debounceHandles[0]);
    } finally {
      intervalSpy.mockRestore();
      timeoutSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });

  it("re-reads the runs at once when a run lifecycle event arrives", async () => {
    const runsReads = () => getJSON.mock.calls.filter((c) => c[0] === "/api/runs").length;
    const { rerender } = render(<FleetDirectoryV2 />);
    await waitFor(() => expect(bodyRows()).toHaveLength(15));
    const before = runsReads();

    // A run lifecycle event changes what "running" means, so the runs read goes
    // again at once rather than waiting for its 6 s poll.
    live.events = [{ id: "e1", kind: "task.completed" }];
    rerender(<FleetDirectoryV2 />);
    await waitFor(() => expect(runsReads()).toBe(before + 1));
  });

  it("folds a live event into the profiles before the census is built", async () => {
    const { result } = renderHook(() => useFleetDirectory());
    await waitFor(() => expect(result.current.fleet).toHaveLength(15));
    const statusOf = (slug: string) =>
      (result.current.fleet.find((e) => e.slug === slug)?.raw as { status?: { active_run_count?: number } })?.status;
    expect(statusOf("helper")?.active_run_count).toBeUndefined();

    // The event feed is the app's own; this surface folds the patches it can
    // into the profiles, so an event is visible before the next read answers.
    await act(async () => {
      live.listener?.({ kind: "task.received", payload: { agent: "helper" }, actor: "helper" });
    });
    await waitFor(() => expect(statusOf("helper")?.active_run_count).toBe(1));
    // And a patch for one identity leaves every other identity alone.
    expect(statusOf("researcher")?.active_run_count).toBeUndefined();
  });

  it("asks the daemon for the next roster page, and reports a page that failed", async () => {
    pager.hasMore = true;
    pager.moreError = "next page unavailable";
    await renderRow();
    expect(screen.getByText("next page unavailable")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Load more agents" }));
    await waitFor(() => expect(pager.loadMore).toHaveBeenCalledTimes(1));
  });
});
