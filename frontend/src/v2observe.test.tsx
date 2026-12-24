// @vitest-environment jsdom
//
// The V2 Observe surfaces' contract.
//
// WHY THIS FILE EXISTS
//
// V2-3b moves the Observe section: the Mission Control cockpit and the Live
// Stream are drawn by the V2 layer, and the TIMELINE is a new surface with a
// new permanent id (`timeline`).
//
// Four promises are held here:
//
//   1. THE TAXONOMY: an event is read as a PHASE (wake / plan / act / guard /
//      outcome), a TONE and a SUMMARY — so a row says what happened, not only
//      what the event is called. The legacy prefix categorisation cannot tell
//      `approval.requested` (a gate) from `approval.granted` (an outcome);
//      this one can.
//   2. THE STORY: the Timeline groups the events into RUNS, in the order they
//      happened, and names each run after what it was for.
//   3. THE ROW: the Timeline is a row of its own beside the Live Stream, and
//      the cut (V2-4) makes it a normal view of the one console — dispatched
//      to the Timeline surface by the App.
//   4. THE HONESTY: a read that fails keeps its last value and says so. A
//      cockpit that shows zeroes after a blip looks healthy when it is not.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { NAV, NAV_GROUPS } from "@/nav";
import type { AgentEvent } from "@/app/events";

// The daemon reads. Every surface in this file reads through `@/app/api`, so
// one mock serves all of them.
const RUNS = {
  count: 2,
  next_cursor: "",
  runs: [
    {
      correlation_id: "run-a",
      status: "completed",
      intent: "summarise the release notes",
      duration_ms: 1200,
      started_unix_ms: 1_700_000_000_000,
      completed_unix_ms: 1_700_000_001_200,
      agent: "",
      answer_preview: "",
      iters: 1,
      model: "",
      parent_correlation: "",
      reason: "",
      spent_mc: 0,
    },
    {
      correlation_id: "run-b",
      status: "running",
      intent: "delete the temp files",
      duration_ms: 0,
      started_unix_ms: 1_700_000_002_000,
      completed_unix_ms: 0,
      agent: "",
      answer_preview: "",
      iters: 0,
      model: "",
      parent_correlation: "",
      reason: "",
      spent_mc: 0,
    },
  ],
};

/** The live events the surfaces read. */
const EVENTS: AgentEvent[] = [
  {
    seq: 10,
    id: "e10",
    ts_unix_ms: 1_700_000_000_100,
    kind: "task.received",
    subject: "task.received",
    actor: "operator",
    correlation_id: "run-a",
    payload: { intent: "summarise the release notes" },
  },
  {
    seq: 11,
    id: "e11",
    ts_unix_ms: 1_700_000_000_500,
    kind: "tool.invoked",
    subject: "tool.invoked",
    actor: "agent",
    correlation_id: "run-a",
    payload: { tool: "shell", call_id: "c1" },
  },
  {
    seq: 12,
    id: "e12",
    ts_unix_ms: 1_700_000_001_200,
    kind: "task.completed",
    subject: "task.completed",
    actor: "agent",
    correlation_id: "run-a",
    payload: { answer: "done" },
  },
  {
    seq: 13,
    id: "e13",
    ts_unix_ms: 1_700_000_002_100,
    kind: "task.received",
    subject: "task.received",
    actor: "operator",
    correlation_id: "run-b",
    payload: { intent: "delete the temp files" },
  },
  {
    seq: 14,
    id: "e14",
    ts_unix_ms: 1_700_000_002_500,
    kind: "approval.requested",
    subject: "approval.request",
    actor: "agent",
    correlation_id: "run-b",
    payload: { capability: "file.write", reason: "outside the workspace" },
  },
  {
    seq: 15,
    id: "e15",
    ts_unix_ms: 1_700_000_002_900,
    kind: "pulse.tick",
    subject: "pulse.tick",
    actor: "daemon",
    payload: {},
  },
];

// $16.50 of a $20 limit.
const BUDGET = {
  utc_date: "2026-05-29",
  spent_mc: 16_500_000_000,
  ceiling_mc: 20_000_000_000,
  per_task: [],
  strict_pricing: false,
};
let budgetFails = false;
const postAction = vi.fn(async (_path: string, _params?: Record<string, string>) => ({ ...BUDGET }));

vi.mock("@/app/events", () => ({
  useEvents: () => ({
    events: EVENTS,
    connected: true,
    lastEventAt: Date.now(),
    subscribe: () => () => {},
  }),
  connectionState: (snapshot: { connected: boolean; lastEventAt: number | null }) =>
    snapshot.connected
      ? { state: "live", ageMs: 0, label: "live" }
      : { state: "disconnected", ageMs: null, label: "disconnected" },
}));

vi.mock("@/app/api", () => ({
  getJSON: async (path: string, params?: Record<string, string>) => {
    if (path === "/api/runs") return RUNS;
    if (path === "/api/agents") return { profiles: [], count: 0, total: 0, enabled_count: 0 };
    if (path === "/api/approvals") return { pending: [], count: 0 };
    if (path === "/api/version") return { agezt: "1.2.3", revision: "abcdef1234", built: "", protocol_version: 1, build_modified: false };
    if (path === "/api/budget") {
      if (budgetFails) throw new Error("down");
      return BUDGET;
    }
    if (path === "/api/attention") return { items: [], count: 0 };
    if (path === "/api/journal") {
      // The focused run's arc from the journal — one event that scrolled out
      // of the browser's live buffer.
      if (params?.correlation_id === "run-a") {
        return {
          count: 1,
          head: 15,
          events: [
            {
              seq: 9,
              id: "e9",
              ts_unix_ms: 1_700_000_000_050,
              kind: "schedule.fired",
              subject: "schedule.fired",
              actor: "daemon",
              correlation_id: "run-a",
              payload: { schedule_id: "nightly" },
            },
          ],
        };
      }
      return { count: 0, head: 15, events: [] };
    }
    return {};
  },
  postAction: (path: string, params?: Record<string, string>) => postAction(path, params),
}));

import { MonitorV2 } from "@/components/v2/observe/monitor";
import { spendSub, spendTone } from "@/components/v2/observe/spending-limit";
import { UIProvider } from "@/components/feedback";
import { LiveStreamV2 } from "@/components/v2/observe/live-stream";
import { TimelineV2 } from "@/components/v2/observe/timeline";
import { LANES, laneCounts, laneOf, shortRunId, summarize, toneOf } from "@/components/v2/observe/kinds";
import { groupByRun } from "@/components/v2/observe/groups";
import { filterEvents, matchesFilters, NO_FILTERS } from "@/components/v2/observe/filters";

afterEach(cleanup);

describe("the event taxonomy", () => {
  it("reads a run's phases, not the event's namespace", () => {
    // The wake.
    expect(laneOf({ kind: "task.received" })).toBe("wake");
    expect(laneOf({ kind: "schedule.fired" })).toBe("wake");
    expect(laneOf({ kind: "standing.fired" })).toBe("wake");
    // The plan.
    expect(laneOf({ kind: "intent.interpreted" })).toBe("plan");
    expect(laneOf({ kind: "plan.started" })).toBe("plan");
    // The act.
    expect(laneOf({ kind: "tool.invoked" })).toBe("act");
    expect(laneOf({ kind: "llm.request" })).toBe("act");
    expect(laneOf({ kind: "subagent.spawned" })).toBe("act");
    // The guard.
    expect(laneOf({ kind: "policy.decision" })).toBe("guard");
    expect(laneOf({ kind: "budget.exceeded" })).toBe("guard");
    // The outcome.
    expect(laneOf({ kind: "task.completed" })).toBe("outcome");
    expect(laneOf({ kind: "task.failed" })).toBe("outcome");
  });

  it("tells an approval request from an approval decision", () => {
    // The legacy prefix categorisation cannot: both are `approval.`.
    expect(laneOf({ kind: "approval.requested" })).toBe("guard");
    expect(laneOf({ kind: "approval.granted" })).toBe("outcome");
    expect(laneOf({ kind: "approval.denied" })).toBe("outcome");
  });

  it("puts a kind it has no name for in the OTHER lane, never nowhere", () => {
    expect(laneOf({ kind: "pulse.tick" })).toBe("other");
    expect(laneOf({ kind: "" })).toBe("other");
    expect(laneOf({})).toBe("other");
    // And the lanes are the six the console prints.
    expect(LANES.map((l) => l.id)).toEqual(["wake", "plan", "act", "guard", "outcome", "other"]);
  });

  it("reads a wake-only subject as a wake", () => {
    // There is no `wake.*` KIND — the wake is a subject and a payload.
    expect(laneOf({ subject: "agent.wake" })).toBe("wake");
    expect(laneOf({ subject: "doctor.auto_repair" })).toBe("outcome");
  });

  it("tones an event by what it means", () => {
    expect(toneOf("task.failed")).toBe("bad");
    expect(toneOf("approval.denied")).toBe("bad");
    expect(toneOf("budget.exceeded")).toBe("bad");
    expect(toneOf("approval.requested")).toBe("warn");
    expect(toneOf("agent.retry")).toBe("warn");
    expect(toneOf("task.completed")).toBe("good");
    expect(toneOf("tool.invoked")).toBe("accent");
    expect(toneOf("pulse.tick")).toBe("muted");
  });

  it("summarises an event from what it carries", () => {
    expect(summarize(EVENTS[0])).toBe("summarise the release notes");
    expect(summarize(EVENTS[1])).toBe("called shell");
    expect(summarize(EVENTS[2])).toBe("completed — done");
    expect(
      summarize({
        kind: "approval.requested",
        payload: { capability: "file.write", reason: "outside the workspace" },
      }),
    ).toBe("file.write needs approval — outside the workspace");
    expect(summarize({ kind: "task.failed", payload: { error: "boom" } })).toBe("failed — boom");
    // With nothing to say, it falls back to the subject — never to nothing.
    expect(summarize({ kind: "", subject: "board.release" })).toBe("board.release");
    expect(summarize({ kind: "pulse.tick" })).toBe("pulse.tick");
  });

  it("counts the lanes over the WHOLE stream", () => {
    const counts = laneCounts(EVENTS);
    expect(counts.wake).toBe(2);
    expect(counts.act).toBe(1);
    expect(counts.guard).toBe(1);
    expect(counts.outcome).toBe(1);
    expect(counts.other).toBe(1);
  });

  it("shortens a run id for reading", () => {
    expect(shortRunId("run-abcdef")).toBe("abcdef");
    expect(shortRunId("abc")).toBe("abc");
  });
});

describe("the timeline's grouping", () => {
  it("groups the events into runs, in the order they happened", () => {
    const groups = groupByRun(EVENTS);
    // run-a (three events), run-b (two events), then the daemon's own event.
    expect(groups.map((g) => g.runId)).toEqual(["run-a", "run-b", ""]);
    expect(groups[0].events).toHaveLength(3);
    expect(groups[0].lanes).toEqual(["wake", "act", "outcome"]);
    expect(groups[0].startedAt).toBe(1_700_000_000_100);
    expect(groups[0].endedAt).toBe(1_700_000_001_200);
  });

  it("sorts by journal sequence, so a timeline never runs backwards", () => {
    const backwards = [...EVENTS].reverse();
    const groups = groupByRun(backwards);
    expect(groups[0].events[0].seq).toBe(10);
    expect(groups[0].events[0].kind).toBe("task.received");
  });
});

describe("the shared filters", () => {
  it("filters by lane, by run and by text", () => {
    expect(matchesFilters(EVENTS[0], { ...NO_FILTERS, lanes: ["wake"] })).toBe(true);
    expect(matchesFilters(EVENTS[1], { ...NO_FILTERS, lanes: ["wake"] })).toBe(false);
    expect(matchesFilters(EVENTS[1], { ...NO_FILTERS, correlation: "run-a" })).toBe(true);
    expect(matchesFilters(EVENTS[3], { ...NO_FILTERS, correlation: "run-a" })).toBe(false);
  });

  it("searches the SUMMARY, so payload content is findable", () => {
    // "outside the workspace" is in the payload, not in the kind or subject.
    const hits = filterEvents(EVENTS, { ...NO_FILTERS, query: "outside the workspace" });
    expect(hits.map((e) => e.kind)).toEqual(["approval.requested"]);
  });

  it("keeps everything when nothing is selected", () => {
    expect(filterEvents(EVENTS, NO_FILTERS)).toHaveLength(EVENTS.length);
  });
});

describe("the Timeline row in the nav", () => {
  it("is a real row in the Observe section, with a real address", () => {
    const observe = NAV_GROUPS.find((g) => g.id === "observe");
    const row = observe?.rows.find((r) => r.id === "timeline");
    expect(row).toBeDefined();
    expect(row!.views.map((v) => v.id)).toEqual(["timeline"]);
    expect(NAV.some((n) => n.id === "timeline")).toBe(true);
    // A fresh id for a fresh surface: the retired `activity` keeps its own
    // meaning (it is still an alias for Runs).
    expect(NAV.find((n) => n.id === "timeline")?.id).toBe("timeline");
  });

  it("is a normal view of the one console, dispatched to the Timeline surface", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toMatch(/active === "timeline" \? \(\s*<TimelineV2 \/>\s*\) :/);
  });

  it("sits beside the Live Stream, not instead of it (O4)", () => {
    const observe = NAV_GROUPS.find((g) => g.id === "observe")!;
    const monitor = observe.rows.find((r) => r.id === "overview")!;
    expect(monitor.views.map((v) => v.id)).toEqual(["mission", "alerts", "health", "feed"]);
    // The Live Stream keeps its own id and its own row.
    expect(observe.rows.map((r) => r.id)).toContain("timeline");
    expect(observe.rows.map((r) => r.id)).toContain("overview");
  });
});

function monitor() {
  render(
    <UIProvider>
      <MonitorV2 />
    </UIProvider>,
  );
}

describe("the V2 Monitor", () => {
  it("answers the four questions the cockpit asks", async () => {
    monitor();
    expect(await screen.findByText("Mission Control")).toBeTruthy();
    expect(screen.getByText("Events/sec")).toBeTruthy();
    expect(screen.getByText("Runs in flight")).toBeTruthy();
    expect(screen.getByText("Awaiting you")).toBeTruthy();
    expect(screen.getByText("Spend today")).toBeTruthy();
    // One run is running.
    const inFlight = screen.getByText("Runs in flight").parentElement?.parentElement;
    expect(inFlight?.textContent).toContain("1");
    // The spend tile reads in dollars, not microcents.
    expect(screen.getByText("$16.50")).toBeTruthy();
    expect(screen.getByText(/^of \$20 · starts over at /)).toBeTruthy();
  });

  it("does not call unread spend zero", async () => {
    budgetFails = true;
    try {
      monitor();
      expect((await screen.findByRole("alert")).textContent).toContain("today's spend");
      expect(screen.queryByText("$0.0000")).toBeNull();
    } finally {
      budgetFails = false;
    }
  });

  it("changes the daily limit, and never lifts it by accident", async () => {
    postAction.mockClear();
    monitor();
    const field = (await screen.findByLabelText("New limit per day, in dollars")) as HTMLInputElement;
    for (const typed of ["", "0", "-5", "ten"]) {
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.click(screen.getByRole("button", { name: "Save limit" }));
      expect(screen.getByText(/Enter an amount above 0/)).toBeTruthy();
    }
    expect(postAction).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: "$7.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limit" }));
    expect(postAction).toHaveBeenCalledWith("/api/budget/set", { ceiling_mc: "7500000000" });
    expect(await screen.findByText("The daily limit is $7.50.")).toBeTruthy();

    postAction.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Remove limit" }));
    const dialog = await screen.findByRole("dialog");
    expect(postAction).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove limit" }));
    await vi.waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/budget/set", { ceiling_mc: "0" }));
  });

  it("warns where the daemon warns", () => {
    const at = (spent_mc: number, ceiling_mc = 20e9) => spendTone({ ...BUDGET, spent_mc, ceiling_mc });
    expect([at(15e9), at(16e9), at(20e9), at(99e9, 0)]).toEqual(["muted", "warn", "bad", "muted"]);
    expect(spendSub({ ...BUDGET, ceiling_mc: 0 })).toBe("no daily limit");
    expect(spendSub({ ...BUDGET, spent_mc: 21e9 })).toContain("limit reached");
  });

  it("names the run that is in flight", async () => {
    monitor();
    expect(await screen.findByText("delete the temp files")).toBeTruthy();
  });

  it("says where to look next", async () => {
    monitor();
    await screen.findByText("Mission Control");
    expect(screen.getByRole("link", { name: /Timeline/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Runs/ })).toBeTruthy();
  });
});

describe("the V2 Live Stream", () => {
  it("shows every event the browser has seen", async () => {
    render(<LiveStreamV2 />);
    expect(await screen.findByText("Live Stream")).toBeTruthy();
    // Every event in the buffer is on screen — the Live Stream drops nothing.
    for (const kind of ["task.received", "tool.invoked", "task.completed", "approval.requested", "pulse.tick"]) {
      expect(screen.getAllByText(kind).length, kind).toBeGreaterThan(0);
    }
    // Two events share the `task.received` kind: both are shown.
    expect(screen.getAllByText("task.received")).toHaveLength(2);
  });

  it("filters by lane and by run", async () => {
    render(<LiveStreamV2 />);
    await screen.findByText("Live Stream");

    // The lane chips carry the counts of the WHOLE stream.
    const guard = screen.getByRole("button", { name: /^Guard/ });
    expect(guard.textContent).toContain("1");

    fireEvent.click(guard);
    // Only the guard event survives.
    expect(screen.getByText("approval.requested")).toBeTruthy();
    expect(screen.queryByText("tool.invoked")).toBeNull();

    fireEvent.click(guard);
    expect(screen.getByText("tool.invoked")).toBeTruthy();
  });

  it("finds an event by what it says, not only by what it is called", async () => {
    render(<LiveStreamV2 />);
    await screen.findByText("Live Stream");
    const input = screen.getByLabelText("Search the event stream");
    fireEvent.change(input, { target: { value: "outside the workspace" } });
    expect(screen.getByText("approval.requested")).toBeTruthy();
    expect(screen.queryByText("tool.invoked")).toBeNull();
  });

  it("opens a row to show the payload", async () => {
    render(<LiveStreamV2 />);
    await screen.findByText("Live Stream");
    const row = screen.getByText("tool.invoked").closest("button")!;
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("call_id")).toBeTruthy();
  });
});

describe("the V2 Timeline", () => {
  it("groups the events into runs and names each run", async () => {
    render(<TimelineV2 />);
    expect(await screen.findByText("Timeline")).toBeTruthy();
    // The run's name comes from the runs list, not from the correlation id.
    // The header is found through the run's own control, so the assertion is
    // about the HEADER and not about an event that happens to say the same
    // thing.
    const focusA = await screen.findByRole("button", { name: "focus run-a" });
    expect(focusA.parentElement?.textContent).toContain("summarise the release notes");
    const focusB = screen.getByRole("button", { name: "focus run-b" });
    expect(focusB.parentElement?.textContent).toContain("delete the temp files");
    // And the daemon's own event is its own thread.
    expect(screen.getByText("The daemon itself")).toBeTruthy();
  });

  it("says what each event MEANS", async () => {
    render(<TimelineV2 />);
    await screen.findByText("Timeline");
    expect(screen.getByText("called shell")).toBeTruthy();
    expect(screen.getByText("completed — done")).toBeTruthy();
  });

  it("reads a focused run's full history from the journal", async () => {
    render(<TimelineV2 />);
    await screen.findByText("Timeline");

    // The journal holds an event the live buffer does not: the schedule that
    // woke run-a.
    expect(screen.queryByText("schedule nightly fired")).toBeNull();

    const focus = screen.getByRole("button", { name: "focus run-a" });
    fireEvent.click(focus);

    expect(await screen.findByText("schedule nightly fired")).toBeTruthy();
    // And the focused run's history carries the events the buffer also had.
    expect(screen.getByText("called shell")).toBeTruthy();
  });

  it("filters by lane", async () => {
    render(<TimelineV2 />);
    const wake = screen.getByRole("button", { name: /^Wake/ });
    fireEvent.click(wake);
    expect(screen.queryByText("called shell")).toBeNull();
    const focusA = await screen.findByRole("button", { name: "focus run-a" });
    expect(focusA.parentElement?.textContent).toContain("summarise the release notes");
  });
});
