// @vitest-environment jsdom
//
// The V2 Runs row and the run's own page (V2-3b2).
//
// WHY THIS FILE EXISTS
//
// The legacy Runs view was a list of EXPANDABLE ROWS: clicking a row opened
// the whole run detail — 878 lines of it — UNDER the row. Three promises are
// held here instead:
//
//   1. THE ADDRESS: a run has ONE permanent address, `#runs/<correlation_id>`
//      (`lib/runnav.ts`), and in the table it is a LINK — not a row state.
//      A link can be copied, bookmarked and sent to a colleague; a row state
//      cannot.
//   2. THE ROW DOES NOT MOVE: the Runs row stays one row with one view id
//      (`runs`), so the nav surface count does not change, the ⌘K palette does
//      not grow an entry that needs a run id to mean anything, and a legacy
//      `#runs/<id>` still lands on the Runs row.
//   3. THE DETAIL IS A PAGE, AND IT READS THE JOURNAL: the browser keeps 300
//      events — a window, not a history — so a run that finished an hour ago
//      is gone from it. The run's own page reads the journal and folds the
//      live events on top, so the arc reads in full either way.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { NAV, NAV_GROUPS } from "@/nav";
import { viewFromHash } from "@/nav";
import { runIdFromHash, openRun, RUN_HASH_PREFIX } from "@/lib/runnav";
import type { AgentEvent } from "@/app/events";

// ── the daemon's answers ─────────────────────────────────────────────────────

const RUN_ROWS = [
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
    phase: "",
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
    phase: "",
    reason: "",
    spent_mc: 0,
  },
];

const RUNS = { count: 2, next_cursor: "", runs: RUN_ROWS };

/** Run A's whole arc — the story the journal holds and the buffer does not. */
const ARC_A: AgentEvent[] = [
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
    kind: "llm.request",
    subject: "llm.request",
    actor: "agent",
    correlation_id: "run-a",
    payload: { iter: 0, model: "test-model" },
  },
  {
    seq: 12,
    id: "e12",
    ts_unix_ms: 1_700_000_000_700,
    kind: "tool.invoked",
    subject: "tool.invoked",
    actor: "agent",
    correlation_id: "run-a",
    payload: { tool: "shell", call_id: "c1", input: { cmd: "ls" } },
  },
  {
    seq: 13,
    id: "e13",
    ts_unix_ms: 1_700_000_000_800,
    kind: "policy.decision",
    subject: "policy.decision",
    actor: "daemon",
    correlation_id: "run-a",
    payload: { call_id: "c1", tool: "shell", capability: "shell.exec", allow: true },
  },
  {
    seq: 14,
    id: "e14",
    ts_unix_ms: 1_700_000_001_000,
    kind: "tool.result",
    subject: "tool.result",
    actor: "agent",
    correlation_id: "run-a",
    payload: { tool: "shell", call_id: "c1", output: "README.md" },
  },
  {
    seq: 15,
    id: "e15",
    ts_unix_ms: 1_700_000_001_200,
    kind: "task.completed",
    subject: "task.completed",
    actor: "agent",
    correlation_id: "run-a",
    payload: { answer: "the notes are summarised" },
  },
  {
    // A call the policy REFUSED — the verdict is the point of the section.
    seq: 16,
    id: "e16",
    ts_unix_ms: 1_700_000_001_400,
    kind: "policy.decision",
    subject: "policy.decision",
    actor: "daemon",
    correlation_id: "run-a",
    payload: {
      call_id: "c2",
      tool: "write",
      capability: "file.write",
      allow: false,
      hard_denied: true,
    },
  },
];

/** Run B is still in flight — no terminal event. */
const ARC_B: AgentEvent[] = [
  {
    seq: 20,
    id: "e20",
    ts_unix_ms: 1_700_000_002_100,
    kind: "task.received",
    subject: "task.received",
    actor: "operator",
    correlation_id: "run-b",
    payload: { intent: "delete the temp files" },
  },
  {
    seq: 21,
    id: "e21",
    ts_unix_ms: 1_700_000_002_500,
    kind: "tool.invoked",
    subject: "tool.invoked",
    actor: "agent",
    correlation_id: "run-b",
    payload: { tool: "rm", call_id: "c2" },
  },
];

// The live buffer: what this browser has seen. Run A is long gone from it —
// which is exactly why the detail page reads the JOURNAL.
const EVENTS: AgentEvent[] = ARC_B;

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

/** Every action the surfaces posted, so a test can read what was sent. */
const POSTED: { path: string; body: unknown }[] = [];

vi.mock("@/app/api", () => ({
  getJSON: async (path: string, params?: Record<string, string>) => {
    if (path === "/api/runs") return RUNS;
    if (path === "/api/journal") {
      const arc = params?.correlation_id === "run-a" ? ARC_A : ARC_B;
      return { count: arc.length, head: 30, events: arc };
    }
    if (path === "/api/rollback/checkpoints") {
      return {
        checkpoints: [
          {
            id: "cp-1",
            kind: "file.snapshot",
            action: "created",
            subject_name: "notes.md",
            subject_id: "f-1",
            created_ms: 1_700_000_000_900,
          },
        ],
      };
    }
    return {};
  },
  postAction: async (path: string, body?: unknown) => {
    POSTED.push({ path, body });
    return {};
  },
  postJSON: async (path: string, body?: unknown) => {
    POSTED.push({ path, body });
    return {};
  },
}));

import { RunsV2 } from "@/components/v2/observe/runs";
import { RunDetailV2, runIsLive, runPaused, runSteps } from "@/components/v2/observe/run-detail";
import { UIProvider } from "@/components/ui/feedback";

function withUI(node: ReactNode) {
  return <UIProvider>{node}</UIProvider>;
}

afterEach(cleanup);
beforeEach(() => {
  POSTED.length = 0;
  location.hash = "";
});

// ── the address ─────────────────────────────────────────────────────────────

describe("the run's address", () => {
  it("reads the correlation id out of the hash", () => {
    expect(runIdFromHash("#runs/run-a")).toBe("run-a");
    // The router strips the slash too, so both spellings must resolve.
    expect(runIdFromHash("#/runs/run-a")).toBe("run-a");
    expect(runIdFromHash("runs/run-a")).toBe("run-a");
  });

  it("is not the Runs VIEW — the list keeps its own address", () => {
    // `#runs` is the list; `#runs/` names no run.
    expect(runIdFromHash("#runs")).toBeNull();
    expect(runIdFromHash("#runs/")).toBeNull();
    // And an ordinary view is never a run.
    expect(runIdFromHash("#mission")).toBeNull();
    expect(runIdFromHash("")).toBeNull();
  });

  it("round-trips an id that needs escaping", () => {
    const id = "run/with space+plus";
    expect(runIdFromHash(`#runs/${encodeURIComponent(id)}`)).toBe(id);
  });

  it("names a run rather than crashing on a malformed escape", () => {
    // A broken %-escape must not take the console down with it.
    expect(() => runIdFromHash("#runs/%E0%A4%A")).not.toThrow();
    expect(runIdFromHash("#runs/%E0%A4%A")).toBeTruthy();
  });

  it("writes the hash it reads back", () => {
    openRun("run-a");
    expect(location.hash).toBe(`#${RUN_HASH_PREFIX}run-a`);
    expect(runIdFromHash(location.hash)).toBe("run-a");
  });
});

describe("the nav keeps the Runs row", () => {
  it("resolves a run's address to the Runs view, so the row stays highlighted", () => {
    location.hash = "#runs/run-a";
    expect(viewFromHash()).toBe("runs");
  });

  it("does not grow a new view id — a run is a thing, not a destination", () => {
    // The address space gains one shape; the nav surface count does not move.
    expect(NAV.some((n) => n.id === "run")).toBe(false);
    expect(NAV.filter((n) => n.id === "runs")).toHaveLength(1);
    const observe = NAV_GROUPS.find((g) => g.id === "observe")!;
    expect(observe.rows.find((r) => r.id === "runs")!.views.map((v) => v.id)).toEqual(["runs"]);
  });
});

// ── the table ───────────────────────────────────────────────────────────────

describe("the Runs table", () => {
  it("is a real table, with a caption and column headers", async () => {
    render(withUI(<RunsV2 />));
    await screen.findByRole("table");

    const table = screen.getByRole("table");
    // The caption is the table's NAME — a table without one is a grid of
    // numbers with no idea what it is.
    expect(table.querySelector("caption")?.textContent).toBeTruthy();
    const status = within(table).getByRole("columnheader", { name: /Status/ });
    expect(status).toBeTruthy();
    // `scope="col"` is what makes it a column header rather than a floating
    // word — the header's scope is part of the contract, not a detail.
    expect(status.getAttribute("scope")).toBe("col");
    expect(within(table).getByRole("columnheader", { name: /Intent/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Phase/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Duration/ })).toBeTruthy();
  });

  it("gives every run a LINK to its own address", async () => {
    render(withUI(<RunsV2 />));
    const link = await screen.findByRole("link", { name: "summarise the release notes" });
    expect(link.getAttribute("href")).toBe("#runs/run-a");
  });

  it("counts the outcomes on the filter chips", async () => {
    render(withUI(<RunsV2 />));
    await screen.findByRole("table");

    // The counts are on the chips — not on a second row of tiles.
    const all = screen.getByRole("button", { name: /All/ });
    expect(all.textContent).toContain("2");
    expect(screen.getByRole("button", { name: /Running/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Completed/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Failed/ }).textContent).toContain("0");
  });

  it("filters by outcome, and says so when a bucket is empty", async () => {
    render(withUI(<RunsV2 />));
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: /Running/ }));
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "summarise the release notes" })).toBeNull();
    });
    expect(screen.getByRole("link", { name: "delete the temp files" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Failed/ }));
    expect(await screen.findByText("No runs in this bucket")).toBeTruthy();
  });

  it("searches the intent, the status and the run id", async () => {
    render(withUI(<RunsV2 />));
    await screen.findByRole("table");

    const box = screen.getByLabelText("Search the run history");
    fireEvent.change(box, { target: { value: "temp" } });
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "summarise the release notes" })).toBeNull();
    });
    expect(screen.getByRole("link", { name: "delete the temp files" })).toBeTruthy();

    fireEvent.change(box, { target: { value: "run-a" } });
    await waitFor(() => {
      expect(screen.getByRole("link", { name: "summarise the release notes" })).toBeTruthy();
    });
  });

  it("shows the LIVE phase of a run that is still going", async () => {
    render(withUI(<RunsV2 />));
    await screen.findByRole("table");
    // run-b is in the live buffer, and its latest phase is "using tool".
    expect(await screen.findByText(/using tool/)).toBeTruthy();
  });

  it("stops a run only after it is confirmed", async () => {
    render(withUI(<RunsV2 />));
    await screen.findByRole("table");

    const stop = screen.getByRole("button", { name: /Stop this run/ });
    fireEvent.click(stop);

    // A run that is doing real work is not stopped by a stray click.
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Stop this run?")).toBeTruthy();
    expect(POSTED).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Stop run" }));
    await waitFor(() => {
      expect(POSTED.some((p) => p.path === "/api/cancel_run")).toBe(true);
    });
  });
});

// ── the run's own page ──────────────────────────────────────────────────────

describe("the run's own page", () => {
  it("reads the run's arc from the JOURNAL, not from the live buffer", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    // Run A is not in the live buffer at all — these phases come from the
    // journal, which keeps the whole arc.
    const phases = (await screen.findByRole("heading", { name: "Phases" })).closest("section")!;
    expect(within(phases).getByText("started")).toBeTruthy();
    expect(within(phases).getByText("using tool")).toBeTruthy();
    expect(within(phases).getByText("completed")).toBeTruthy();
  });

  it("shows what the run cost and what it answered", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    expect(await screen.findByText("the notes are summarised")).toBeTruthy();
    expect(screen.getByText("Tool calls")).toBeTruthy();
    expect(screen.getByText("Iterations")).toBeTruthy();
  });

  it("shows every tool call with the policy's verdict", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    const calls = (await screen.findByRole("heading", { name: /Tool calls/ })).closest("section")!;
    expect(within(calls).getByText("shell")).toBeTruthy();
    // The verdict is the point: a call that was denied reads differently from
    // one that was allowed.
    expect(within(calls).getByText("allowed")).toBeTruthy();
    expect(within(calls).getByText("shell.exec")).toBeTruthy();
    // And a HARD-DENIED call says so — not "allowed", and not "denied".
    expect(within(calls).getByText("hard-denied")).toBeTruthy();
    expect(within(calls).getByText("file.write")).toBeTruthy();
  });

  it("keeps the run's address, and a way back to the list", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    await screen.findByText("started");
    const back = screen.getByRole("link", { name: /All runs/ });
    expect(back.getAttribute("href")).toBe("#runs");
  });

  it("offers the steer controls only while the run is in flight", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    await screen.findByText("started");
    // Run A completed — there is nothing to steer.
    expect(screen.queryByRole("button", { name: /Pause/ })).toBeNull();

    cleanup();
    render(withUI(<RunDetailV2 runId="run-b" />));
    expect(await screen.findByRole("button", { name: /Pause/ })).toBeTruthy();
  });

  it("pauses a run that is in flight", async () => {
    render(withUI(<RunDetailV2 runId="run-b" />));
    const pause = await screen.findByRole("button", { name: /Pause/ });
    fireEvent.click(pause);
    await waitFor(() => {
      expect(POSTED.some((p) => p.path === "/api/run/pause")).toBe(true);
    });
  });

  it("arms the cancel before it cancels — one stray click must not kill a run", async () => {
    render(withUI(<RunDetailV2 runId="run-b" />));
    const cancel = await screen.findByRole("button", { name: /Cancel/ });
    fireEvent.click(cancel);
    expect(POSTED).toHaveLength(0);
    expect(screen.getByRole("button", { name: /Confirm cancel/ })).toBeTruthy();
  });

  it("lists the checkpoints the daemon took, and offers to apply one", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    await screen.findByText("started");
    const toggle = screen.getByRole("button", { name: /Rollback/ });
    fireEvent.click(toggle);
    expect(await screen.findByText("notes.md")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
  });
});

// ── the derived facts ───────────────────────────────────────────────────────

describe("the run's phases", () => {
  it("reads the arc in order, oldest first", () => {
    const steps = runSteps([...ARC_A].reverse());
    expect(steps.map((s) => s.phase)).toEqual([
      "started",
      "thinking",
      "using tool",
      "observed tool",
      "completed",
    ]);
  });

  it("knows whether the run is still going", () => {
    expect(runIsLive(ARC_B)).toBe(true);
    expect(runIsLive(ARC_A)).toBe(false);
  });

  it("reads the pause state from the run's OWN events, not from a local flag", () => {
    expect(runPaused(ARC_A)).toBe(false);
    expect(
      runPaused([
        ...ARC_B,
        {
          seq: 22,
          id: "e22",
          ts_unix_ms: 1_700_000_002_600,
          kind: "run.paused",
          subject: "run.paused",
          actor: "operator",
          correlation_id: "run-b",
          payload: {},
        },
      ]),
    ).toBe(true);
  });
});
