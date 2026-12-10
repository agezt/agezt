// @vitest-environment jsdom
// The V2 Directory row.
//
// WHAT THIS FILE IS
//
// V2-3e-5 writes three things: the rules the row draws with (`lib/fleet.ts`,
// tested in `src/lib/fleet.test.ts`), the data machine
// (`components/v2/fleet/use-directory.ts`) and this row. This file pins the
// ROW's own behaviour — the census in tiles, the table of the fleet, the
// expanding detail row, the filter buckets, the search, the two windows that
// say what they hid, and the two writes — plus the defects the slice fixes:
//
//   1. a failed catalogue read used to render "none of those": the legacy page
//      read the four endpoints through one `Promise.allSettled` and assigned
//      only the fulfilled ones, so a daemon that could not answer
//      `/api/workflows` drew a fleet with no workflows in it;
//   2. a failed roster read used to render "No agents yet": `useAgentsPager`
//      returns an `error` and the legacy page never destructured it;
//   3. the census used to be drawn BEFORE the catalogue read had answered, so
//      the first paint was a half-read census (roster 0, workflows 0) that
//      looked like the daemon's own answer.
//
// The rules themselves are NOT re-tested here: a second copy of those
// assertions would be a second opinion about one rule.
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

vi.mock("@/components/ui/feedback", () => ({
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

const tile = (hint: string) => within(screen.getByTitle(hint));

async function renderRow() {
  render(<FleetDirectoryV2 />);
  await waitFor(() => expect(screen.getByRole("table")).toBeTruthy());
}

const TABLE = "Every agent and automation in the fleet, with how each one gets triggered";

/** The `<tr>` that carries an entity's own name button. */
function rowFor(name: string): HTMLElement {
  return screen.getByRole("button", { name }).closest("tr") as HTMLElement;
}

/** The table's body rows, in order — the header row excluded. */
function bodyRows(): HTMLElement[] {
  return within(screen.getByRole("table", { name: TABLE }))
    .getAllByRole("row")
    .filter((r) => within(r).queryAllByRole("columnheader").length === 0);
}

describe("the V2 Directory row", () => {
  it("leads with the census in tiles, so the totals are read before the rows", async () => {
    await renderRow();
    // 6 roster + 2 standing + 3 schedules + 1 workflow + the 3 system engines.
    expect(tile("Every entity in the census").getByText("15")).toBeTruthy();
    expect(tile("Persistent identities — woken by delegation, a standing order or a schedule").getByText("6")).toBeTruthy();
    // The run in flight, the Pulse heartbeat and the always-on Overseer.
    expect(tile("Entities with a run in flight right now").getByText("3")).toBeTruthy();
    // Both standing orders, all three schedules, the webhook workflow, Pulse and Reaper.
    expect(tile("Enabled, with an automatic trigger — they fire on their own").getByText("8")).toBeTruthy();
    expect(tile("Roster identities whose daemon status asks for repair").getByText("1")).toBeTruthy();
    expect(tile("Retired identities — inspectable, asleep").getByText("1")).toBeTruthy();
  });

  it("prints the fleet as a table whose columns say what they count", async () => {
    await renderRow();
    const table = screen.getByRole("table", { name: TABLE });
    for (const column of ["Agent / automation", "State", "Triggers", "Model", "Next / last", "Issues", "Actions"]) {
      expect(within(table).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    // Every entity is a row: the census total and the row count are the same
    // number, which is the property a summary band above a table can break.
    expect(bodyRows()).toHaveLength(15);

    const researcher = rowFor("Researcher");
    expect(within(researcher).getByText("Roster agent")).toBeTruthy();
    expect(within(researcher).getByText("running")).toBeTruthy();
    expect(within(researcher).getByText("gpt-5")).toBeTruthy();
    expect(within(researcher).getByText("awake now")).toBeTruthy();
    // The guardian badge is the only thing that says what "system" means here.
    expect(within(rowFor("Guardian · Health")).getByText("guardian")).toBeTruthy();
    // A degraded identity's issues are counted, not hidden in a tooltip alone.
    expect(within(rowFor("Broken")).getByText("1 issue")).toBeTruthy();
    // An identity the daemon has nothing to say about draws no issue badge.
    expect(within(rowFor("Helper")).queryByText(/^\d+ issues?$/)).toBeNull();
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
    await waitFor(() => expect(screen.getByText("Loading the fleet…")).toBeTruthy());
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByTitle("Every entity in the census")).toBeNull();

    release({ workflows: WORKFLOWS });
    await waitFor(() => expect(screen.getByRole("table")).toBeTruthy());
    expect(screen.queryByText("Loading the fleet…")).toBeNull();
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

    expect(screen.getByText("The census is incomplete")).toBeTruthy();
    // Two reads failed, and the row says BOTH — a census that named one of them
    // would be a census that guessed about the other.
    expect(screen.getByText("2 reads failed")).toBeTruthy();
    expect(screen.getByText("workflows")).toBeTruthy();
    expect(screen.getByText("the Pulse engine")).toBeTruthy();
    expect(screen.getByText(/could not be read: workflows unavailable/)).toBeTruthy();
    expect(screen.getByText(/could not be read: pulse unavailable/)).toBeTruthy();
    // The rest of the census is still the daemon's own answer — one failed
    // read does not blank the page.
    expect(rowFor("Morning digest")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "triage" })).toBeNull();
    // A failed Pulse read does not delete the engine: the three system engines
    // are always in the census, with or without the daemon's answer about them.
    expect(rowFor("Pulse")).toBeTruthy();
    // And the tile does not print a total that silently lost a kind.
    expect(tile("Every entity in the census").getByText("14")).toBeTruthy();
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

    expect(screen.getByText("The census is incomplete")).toBeTruthy();
    expect(screen.getByText("2 reads failed")).toBeTruthy();
    expect(screen.getByText("standing orders")).toBeTruthy();
    expect(screen.getByText("schedules")).toBeTruthy();
    expect(screen.getByText(/could not be read: standing unavailable/)).toBeTruthy();
    expect(screen.getByText(/could not be read: schedules unavailable/)).toBeTruthy();
    // The reads that answered still draw their own rows.
    expect(rowFor("triage")).toBeTruthy();
    expect(rowFor("Pulse")).toBeTruthy();
  });

  it("reports a failed roster read instead of drawing an empty census", async () => {
    // THE DEFECT: `useAgentsPager` returns an `error` and the legacy page never
    // destructured it, so a failing /api/agents drew "No agents yet".
    pager.error = "agents endpoint down";
    render(<FleetDirectoryV2 />);
    await waitFor(() => expect(screen.getByText("The roster could not be read")).toBeTruthy());
    expect(screen.getByText(/agents endpoint down/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("prints a question mark rather than a zero when the runs read failed", async () => {
    getJSON.mockImplementation(daemon({ "/api/runs": () => Promise.reject(new Error("runs unavailable")) }));
    await renderRow();
    // A zero here would say "nothing is executing", which is a different claim
    // from "this console could not read what is executing".
    expect(tile("Entities with a run in flight right now").getByText("?")).toBeTruthy();
    expect(screen.getByText(/the census above is still the daemon's own answer/)).toBeTruthy();
    // The rows are still drawn from what did answer.
    expect(rowFor("Researcher")).toBeTruthy();
  });

  it("counts every filter bucket, and a bucket filters the table", async () => {
    await renderRow();
    const chips = within(screen.getByRole("group", { name: "Filter the fleet" }));
    const counts: Record<string, string> = {
      All: "15",
      Guardians: "1",
      Direct: "4",
      "Sub-agents": "1",
      Repair: "1",
      Inactive: "1",
      Roster: "6",
      Standing: "2",
      Schedules: "3",
      Workflows: "1",
      System: "3",
      Running: "3",
    };
    for (const [label, count] of Object.entries(counts)) {
      // The chip's accessible name is its label and its count, so one query
      // pins both: a bucket that says "Running" without saying "3" is a bucket
      // the operator has to open to understand.
      expect(chips.getByRole("button", { name: `${label}${count}` })).toBeTruthy();
    }

    fireEvent.click(chips.getByRole("button", { name: "Running3" }));
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    expect(chips.getByRole("button", { name: "Running3" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "Morning digest" })).toBeNull();

    fireEvent.click(chips.getByRole("button", { name: "All15" }));
    await waitFor(() => expect(bodyRows()).toHaveLength(15));
  });

  it("searches names, descriptions, models and triggers, and says how many matched", async () => {
    await renderRow();
    const input = screen.getByLabelText("Search the fleet");
    expect(screen.queryByText("1/15")).toBeNull();

    // A description: the standing order's plan.
    fireEvent.change(input, { target: { value: "summarize what changed" } });
    await waitFor(() => expect(screen.getByText("1/15")).toBeTruthy());
    expect(bodyRows()).toHaveLength(1);

    // A model: no name carries it.
    fireEvent.change(input, { target: { value: "gpt-5" } });
    await waitFor(() => expect(screen.getByText("1/15")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Researcher" })).toBeTruthy();

    // A trigger's words: two entities carry this event — the standing order
    // that listens for it and the identity it wakes — and neither name has it.
    fireEvent.change(input, { target: { value: "task.failed" } });
    await waitFor(() => expect(screen.getByText("2/15")).toBeTruthy());
    expect(bodyRows()).toHaveLength(2);

    fireEvent.change(input, { target: { value: "zzz" } });
    await waitFor(() => expect(screen.getByText('Nothing matches "zzz"')).toBeTruthy());
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says how many triggers a row hid instead of silently drawing three", async () => {
    await renderRow();
    const scribe = rowFor("Scribe");
    expect(within(scribe).getByText("cron · 0 7 * * *")).toBeTruthy();
    expect(within(scribe).getByText("event · on task.failed")).toBeTruthy();
    expect(within(scribe).getByText("cadence · every 30m")).toBeTruthy();
    expect(within(scribe).queryByText("continuous · every 2h")).toBeNull();
    expect(within(scribe).getByText("+1 more")).toBeTruthy();
  });

  it("opens an entity's own details, and closes them again", async () => {
    await renderRow();
    const toggle = screen.getByRole("button", { name: "Researcher" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // The soul is not in the row.
    expect(screen.queryByText("You are the researcher.")).toBeNull();

    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText("How does this run?")).toBeTruthy());
    expect(screen.getByText("You are the researcher.")).toBeTruthy();
    expect(screen.getByText("/work/research")).toBeTruthy();
    // Opening one row does not open another.
    expect(screen.queryByText("You are retired.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Open identity" }));
    expect(openAgent).toHaveBeenCalledWith("researcher");

    fireEvent.click(screen.getByRole("button", { name: "Researcher" }));
    await waitFor(() => expect(screen.queryByText("You are the researcher.")).toBeNull());
  });

  it("offers the same quick actions inside an entity's own details", async () => {
    await renderRow();
    // The expanded panel carries its OWN copy of the quick actions, and the copy
    // follows the same rule the row's does: only a live roster identity gets them.
    fireEvent.click(screen.getByRole("button", { name: "Researcher" }));
    await waitFor(() => expect(screen.getByText("How does this run?")).toBeTruthy());
    const live = rowFor("Researcher").nextElementSibling as HTMLElement;
    expect(within(live).getByRole("button", { name: "Wake" })).toBeTruthy();
    expect(within(live).getByRole("button", { name: "Pause" })).toBeTruthy();

    fireEvent.click(within(live).getByRole("button", { name: "Wake" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", {
        ref: "researcher",
        reason: "manual operator wake",
      }),
    );

    // A disabled identity says Resume there, not Pause, and resumes for real.
    fireEvent.click(screen.getByRole("button", { name: "Scribe" }));
    const paused = rowFor("Scribe").nextElementSibling as HTMLElement;
    expect(within(paused).getByRole("button", { name: "Resume" })).toBeTruthy();
    expect(within(paused).queryByRole("button", { name: "Pause" })).toBeNull();

    fireEvent.click(within(paused).getByRole("button", { name: "Resume" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "scribe", enabled: "true" }),
    );

    // A retired identity has nothing to wake or pause inside its details either.
    fireEvent.click(screen.getByRole("button", { name: "Ghost" }));
    const retired = rowFor("Ghost").nextElementSibling as HTMLElement;
    expect(within(retired).queryByRole("button", { name: "Wake" })).toBeNull();
    expect(within(retired).queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("shows every trigger of an entity whose row hid one", async () => {
    await renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Scribe" }));
    await waitFor(() => expect(screen.getByText("continuous")).toBeTruthy());
    expect(
      screen.getByText("Loops continuously — re-runs a cooldown after each completion."),
    ).toBeTruthy();
  });

  it("offers the quick actions to a live roster identity and to nothing else", async () => {
    await renderRow();
    // A live roster identity can be woken and paused.
    expect(within(rowFor("Researcher")).getByRole("button", { name: "Wake" })).toBeTruthy();
    expect(within(rowFor("Researcher")).getByRole("button", { name: "Pause" })).toBeTruthy();
    // A disabled one offers Resume rather than Pause.
    expect(within(rowFor("Scribe")).getByRole("button", { name: "Resume" })).toBeTruthy();
    // A retired identity has nothing to wake.
    expect(within(rowFor("Ghost")).queryByRole("button", { name: "Wake" })).toBeNull();
    // A standing order, a schedule, a workflow and a system engine are managed
    // on their own pages.
    for (const name of ["Morning digest", "Run workflow triage", "triage", "Reaper"]) {
      expect(within(rowFor(name)).queryByRole("button", { name: "Wake" })).toBeNull();
    }
  });

  it("wakes and pauses through the daemon, and says what it did", async () => {
    await renderRow();
    fireEvent.click(within(rowFor("Researcher")).getByRole("button", { name: "Wake" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", {
        ref: "researcher",
        reason: "manual operator wake",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Researcher wake queued", "success"));

    fireEvent.click(within(rowFor("Scribe")).getByRole("button", { name: "Resume" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "scribe", enabled: "true" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Scribe resumed", "success"));
  });

  it("keeps two rows busy at once, so a second action does not clear the first's spinner", async () => {
    const releases: Array<() => void> = [];
    postJSON.mockImplementation(() => new Promise<void>((resolve) => releases.push(() => resolve())));
    postAction.mockImplementation(() => new Promise<void>((resolve) => releases.push(() => resolve())));
    await renderRow();

    fireEvent.click(within(rowFor("Researcher")).getByRole("button", { name: "Wake" }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    fireEvent.click(within(rowFor("Scribe")).getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledTimes(1));

    // Both are in flight, and BOTH controls say so.
    expect((within(rowFor("Researcher")).getByRole("button", { name: "Wake" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((within(rowFor("Scribe")).getByRole("button", { name: "Resume" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    // A third row is not busy just because two others are.
    expect((within(rowFor("Helper")).getByRole("button", { name: "Wake" }) as HTMLButtonElement).disabled).toBe(false);

    releases.forEach((release) => release());
    await waitFor(() =>
      expect((within(rowFor("Researcher")).getByRole("button", { name: "Wake" }) as HTMLButtonElement).disabled).toBe(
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
    expect(screen.getByRole("button", { name: "Show more rows (25 hidden)" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Show more rows/ }));
    await waitFor(() => expect(bodyRows()).toHaveLength(85));
    expect(screen.queryByRole("button", { name: /Show more rows/ })).toBeNull();

    // A filter change starts from the top of the NEW result set: a window the
    // operator grew for one query does not carry into the next one.
    const chips = within(screen.getByRole("group", { name: "Filter the fleet" }));
    fireEvent.click(chips.getByRole("button", { name: "Running3" }));
    await waitFor(() => expect(bodyRows()).toHaveLength(3));
    fireEvent.click(chips.getByRole("button", { name: "All85" }));
    await waitFor(() => expect(bodyRows()).toHaveLength(60));
  });

  it("reads on the legacy page's cadences, and debounces the catalogue reload", async () => {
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
    await waitFor(() => expect(screen.getByRole("table")).toBeTruthy());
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

    fireEvent.click(screen.getByRole("button", { name: "Load more roster agents" }));
    await waitFor(() => expect(pager.loadMore).toHaveBeenCalledTimes(1));
  });
});
