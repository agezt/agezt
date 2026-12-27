// @vitest-environment jsdom
//
// The Live Stream and the Timeline: the same events, once raw and once as a story for
// each run. The taxonomy behind both reads an event by what it means, not by its prefix.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

/** The end of the journal, as the daemon would answer it; null when it cannot. */
let journalTail: AgentEvent[] | null = [];

vi.mock("@/app/api", () => ({
  getJSON: async (path: string, params?: Record<string, string>) => {
    if (path === "/api/runs") return RUNS;
    if (path === "/api/agents") return { profiles: [], count: 0, total: 0, enabled_count: 0 };
    if (path === "/api/approvals") return { pending: [], count: 0 };
    if (path === "/api/version") return { agezt: "1.2.3", revision: "abcdef1234", built: "", protocol_version: 1, build_modified: false };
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
      if (!journalTail) throw new Error("journal down");
      return { count: journalTail.length, head: 15, events: journalTail };
    }
    return {};
  },
  postAction: async () => ({}),
}));

import { LiveStreamV2 } from "@/components/v2/observe/live-stream";
import { TimelineV2 } from "@/components/v2/observe/timeline";
import { LANES, laneCounts, laneOf, shortRunId, summarize, toneOf } from "@/components/v2/observe/kinds";
import { groupByRun } from "@/components/v2/observe/groups";
import { filterEvents, matchesFilters, NO_FILTERS } from "@/components/v2/observe/filters";

afterEach(() => {
  cleanup();
  journalTail = [];
});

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
    expect(summarize(EVENTS[2])).toBe("completed: done");
    expect(
      summarize({
        kind: "approval.requested",
        payload: { capability: "file.write", reason: "outside the workspace" },
      }),
    ).toBe("file.write needs approval: outside the workspace");
    expect(summarize({ kind: "task.failed", payload: { error: "boom" } })).toBe("failed: boom");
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

  it("keeps a run together when another one came in between", () => {
    const again: AgentEvent = { seq: 16, id: "e16", kind: "tool.invoked", correlation_id: "run-a", payload: {} };
    const groups = groupByRun([...EVENTS, again]);
    expect(groups.map((g) => g.runId)).toEqual(["run-a", "run-b", ""]);
    expect(groups[0].events.map((e) => e.seq)).toEqual([10, 11, 12, 16]);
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

describe("the Timeline in the nav", () => {
  it("opens the History row of the Work section, with a real address", () => {
    const work = NAV_GROUPS.find((g) => g.id === "work");
    const row = work?.rows.find((r) => r.id === "history");
    expect(row).toBeDefined();
    expect(row!.views.map((v) => v.id)).toEqual(["timeline", "feed", "analyst", "reflect"]);
    expect(NAV.some((n) => n.id === "timeline")).toBe(true);
    // A fresh id for a fresh surface: the retired `activity` keeps its own
    // meaning (it is still an alias for Runs).
    expect(NAV.find((n) => n.id === "timeline")?.id).toBe("timeline");
  });

  it("is a normal view of the one console, dispatched to the Timeline surface", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toMatch(/active === "timeline" \? \(\s*<TimelineV2 \/>\s*\) :/);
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
    const guard = screen.getByRole("button", { name: /^Checks/ });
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

  it("calls an event it has no words for by its kind, not by a code", async () => {
    render(<LiveStreamV2 />);
    expect(await screen.findByText("Pulse tick")).toBeTruthy();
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

describe("the Timeline", () => {
  const stories = async () => within(await screen.findByRole("list", { name: "Stories" }));

  it("tells one story for each run, the latest first, under what was asked", async () => {
    render(<TimelineV2 />);
    const names = (await stories()).getAllByRole("heading").map((h) => h.textContent);
    await waitFor(async () =>
      expect((await stories()).getAllByRole("heading").map((h) => h.textContent)).toEqual([
        "delete the temp files",
        "summarise the release notes",
      ]),
    );
    expect(names).toHaveLength(2);
    expect((await stories()).getByRole("link", { name: "summarise the release notes" }).getAttribute("href")).toBe("#runs/run-a");
    // What belongs to no run is there too, apart.
    expect(screen.getByRole("button", { name: "Not part of any run (1 event)" })).toBeTruthy();
  });

  it("says what each step means", async () => {
    render(<TimelineV2 />);
    await stories();
    expect(screen.getByText("Used shell")).toBeTruthy();
    expect(screen.getByText("Finished")).toBeTruthy();
    expect(screen.getByText("Asked for a yes to use file.write")).toBeTruthy();
  });

  it("knows what happened before the console was opened", async () => {
    journalTail = [
      { seq: 2, id: "e2", ts_unix_ms: 1_700_000_000_000, kind: "task.received", correlation_id: "run-old", payload: { intent: "count the sheep" } },
    ];
    render(<TimelineV2 />);
    expect(await screen.findByRole("heading", { name: "count the sheep" })).toBeTruthy();
  });

  it("makes no story of a look of the heartbeat, though it has an ID", async () => {
    journalTail = [
      { seq: 1, id: "p1", ts_unix_ms: 1_700_000_000_000, kind: "pulse.tick", correlation_id: "pulse-1", payload: {} },
      { seq: 2, id: "e2", ts_unix_ms: 1_700_000_000_000, kind: "task.received", correlation_id: "run-old", payload: { intent: "count the sheep" } },
    ];
    render(<TimelineV2 />);
    await screen.findByRole("heading", { name: "count the sheep" });
    expect(screen.queryByText("A run without a description")).toBeNull();
    // It is not lost either: the one of the browser and this one are kept apart below.
    expect(screen.getByRole("button", { name: "Not part of any run (2 events)" })).toBeTruthy();
  });

  it("reads the whole story of one run from the journal", async () => {
    render(<TimelineV2 />);
    // The journal holds an event that the live buffer does not: what woke run-a.
    const story = await screen.findByRole("link", { name: "summarise the release notes" });
    expect(screen.queryByText("Its schedule was due")).toBeNull();
    fireEvent.click(within(story.closest("li")!).getByRole("button", { name: /^Read the whole story/ }));
    expect(await screen.findByText("Its schedule was due")).toBeTruthy();
    expect(screen.getByText("Used shell")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "delete the temp files" })).toBeNull();
  });

  it("filters by the part of a run", async () => {
    render(<TimelineV2 />);
    await stories();
    fireEvent.click(screen.getByRole("button", { name: /^Start/ }));
    expect(screen.queryByText("Used shell")).toBeNull();
    expect(await screen.findByRole("link", { name: "summarise the release notes" })).toBeTruthy();
  });

  it("says when the past could not be read", async () => {
    journalTail = null;
    render(<TimelineV2 />);
    expect((await screen.findByRole("alert")).textContent).toContain("journal down");
    expect(screen.getByText("Used shell")).toBeTruthy();
  });
});
