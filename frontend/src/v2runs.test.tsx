// @vitest-environment jsdom
//
// Runs: the list, a run's own address, and a run's own page.
//
// A run has one permanent address, `#runs/<id>`, and a row of the list is a link to it.
// Its page reads the journal, because the browser keeps only the last events it received
// itself: a run that ended an hour ago is gone from there.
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
let journalDown = false;
const POSTED: { path: string; body: unknown }[] = [];

vi.mock("@/app/api", () => ({
  getJSON: async (path: string, params?: Record<string, string>) => {
    if (path === "/api/runs") return RUNS;
    if (path === "/api/journal") {
      if (journalDown) throw new Error("journal down");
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
import { RunDetailV2 } from "@/components/v2/observe/run-detail";
import { runIsLive, runPaused, storyOf } from "@/components/v2/observe/story";
import { UIProvider } from "@/components/feedback";

function withUI(node: ReactNode) {
  return <UIProvider>{node}</UIProvider>;
}

afterEach(cleanup);
beforeEach(() => {
  POSTED.length = 0;
  journalDown = false;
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
    const work = NAV_GROUPS.find((g) => g.id === "work")!;
    expect(work.rows.find((r) => r.id === "runs")!.views.map((v) => v.id)).toEqual(["runs"]);
  });
});

// ── the list ────────────────────────────────────────────────────────────────

const theList = () => screen.findByRole("list", { name: "Runs" });

describe("the list of runs", () => {
  it("says of each run what it was, who did it and how it stands", async () => {
    render(withUI(<RunsV2 />));
    const rows = within(await theList()).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("summarise the release notes");
    expect(rows[0].textContent).toContain("took 1.2 s");
    // Done is the normal state and needs no word; running does.
    expect(within(rows[0]).queryByText("Running")).toBeNull();
    expect(within(rows[1]).getByText("Running")).toBeTruthy();
  });

  it("gives every run a LINK to its own address", async () => {
    render(withUI(<RunsV2 />));
    const link = await screen.findByRole("link", { name: "summarise the release notes" });
    expect(link.getAttribute("href")).toBe("#runs/run-a");
  });

  it("counts the outcomes on the filter chips", async () => {
    render(withUI(<RunsV2 />));
    await theList();

    const all = screen.getByRole("button", { name: /All/ });
    expect(all.textContent).toContain("2");
    expect(screen.getByRole("button", { name: /Running/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /^Done/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Failed/ }).textContent).toContain("0");
  });

  it("filters by outcome, and says so when a bucket is empty", async () => {
    render(withUI(<RunsV2 />));
    await theList();

    fireEvent.click(screen.getByRole("button", { name: /Running/ }));
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "summarise the release notes" })).toBeNull();
    });
    expect(screen.getByRole("link", { name: "delete the temp files" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Failed/ }));
    expect(await screen.findByText("No runs of this kind")).toBeTruthy();
  });

  it("searches the intent, the status and the run id", async () => {
    render(withUI(<RunsV2 />));
    await theList();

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
    await theList();
    // run-b is in the live buffer, and it is using a tool.
    expect(await screen.findByText("Using rm")).toBeTruthy();
  });

  it("stops a run only after it is confirmed", async () => {
    render(withUI(<RunsV2 />));
    await theList();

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
  const story = async () => (await screen.findByRole("heading", { name: "How it went" })).closest("section")!;

  it("tells the run from the journal, not from what the browser saw", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    const steps = await story();
    for (const said of ["Started", "Used shell", "ls", "Finished", "Was not allowed to use file.write"]) {
      expect(within(steps).getByText(said), said).toBeTruthy();
    }
  });

  it("puts what was asked and the answer before the way to it", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    expect((await screen.findByRole("heading", { level: 1, name: "summarise the release notes" }))).toBeTruthy();
    const answer = await screen.findByText("the notes are summarised");
    expect(answer.compareDocumentPosition(await story()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The machinery is there, behind a fold.
    fireEvent.click(screen.getByRole("button", { name: "Technical details" }));
    expect(screen.getByText("run-a")).toBeTruthy();
    expect(screen.getByText("test-model")).toBeTruthy();
    expect(screen.getByText("Rounds")).toBeTruthy();
  });

  it("names a run that is too old for the list from its own events", async () => {
    const rows = RUNS.runs;
    RUNS.runs = [];
    try {
      render(withUI(<RunDetailV2 runId="run-a" />));
      expect(await screen.findByRole("heading", { level: 1, name: "summarise the release notes" })).toBeTruthy();
    } finally {
      RUNS.runs = rows;
    }
  });

  it("shows every tool call with the policy's verdict", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    fireEvent.click(await screen.findByRole("button", { name: "Tool calls (2)" }));
    const calls = within(screen.getByRole("list", { name: "Tool calls" })).getAllByRole("listitem");
    expect(calls[0].textContent).toContain("shell");
    expect(calls[0].textContent).toContain("The policy allowed it.");
    expect(calls[0].textContent).toContain("shell.exec");
    expect(calls[0].textContent).toContain("README.md");
    // A rule nobody can overrule is not the same as a no.
    expect(within(calls[1]).getByText("Forbidden")).toBeTruthy();
    expect(calls[1].textContent).toContain("file.write");
    expect(calls[1].textContent).not.toContain("allowed it");
  });

  it("keeps a way back to the list", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    await story();
    expect(screen.getByRole("link", { name: /All runs/ }).getAttribute("href")).toBe("#runs");
  });

  it("offers to step in only while the run goes", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    await story();
    expect(screen.queryByRole("button", { name: /Pause/ })).toBeNull();
    cleanup();
    render(withUI(<RunDetailV2 runId="run-b" />));
    expect(await screen.findByRole("button", { name: /Pause/ })).toBeTruthy();
  });

  it("says that the history could not be read, and tries again", async () => {
    journalDown = true;
    render(withUI(<RunDetailV2 runId="run-a" />));
    expect(await screen.findByText("The history of this run could not be read")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pause/ })).toBeNull();
    journalDown = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("the notes are summarised")).toBeTruthy();
  });

  it("pauses a run that is in flight", async () => {
    render(withUI(<RunDetailV2 runId="run-b" />));
    const pause = await screen.findByRole("button", { name: /Pause/ });
    fireEvent.click(pause);
    await waitFor(() => {
      expect(POSTED.some((p) => p.path === "/api/run/pause")).toBe(true);
    });
  });

  it("asks before it stops a run: one stray press must not end it", async () => {
    render(withUI(<RunDetailV2 runId="run-b" />));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(POSTED).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Yes, stop it for good" }));
    await waitFor(() => expect(POSTED).toEqual([{ path: "/api/cancel_run", body: { correlation: "run-b" } }]));
  });

  it("tells a running run something", async () => {
    render(withUI(<RunDetailV2 runId="run-b" />));
    fireEvent.change(await screen.findByLabelText("Tell this run something"), { target: { value: " only /tmp " } });
    fireEvent.click(screen.getByRole("button", { name: "Tell it" }));
    await waitFor(() => expect(POSTED).toEqual([{ path: "/api/run/steer", body: { correlation: "run-b", directive: "only /tmp" } }]));
  });

  it("offers to undo what the run changed, and asks first", async () => {
    render(withUI(<RunDetailV2 runId="run-a" />));
    fireEvent.click(await screen.findByRole("button", { name: "Undo what it changed (1)" }));
    expect(screen.getByText("notes.md")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo notes.md" }));
    const dialog = await screen.findByRole("dialog");
    expect(POSTED).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Go back" }));
    await waitFor(() => expect(POSTED).toEqual([{ path: "/api/rollback/apply", body: { id: "cp-1" } }]));
  });
});

// ── the derived facts ───────────────────────────────────────────────────────

describe("the story of a run", () => {
  it("reads in order, oldest first, without the machinery", () => {
    expect(storyOf([...ARC_A].reverse()).map((s) => s.text)).toEqual([
      "Started",
      "Used shell",
      "Finished",
      "Was not allowed to use file.write",
    ]);
  });

  it("tells a problem it has no words for", () => {
    expect(storyOf([{ seq: 1, kind: "netguard.blocked", subject: "evil.example" } as AgentEvent])).toMatchObject([
      { text: "Netguard blocked", detail: "evil.example", bad: true },
    ]);
  });

  it("knows whether the run is still going", () => {
    expect(runIsLive(ARC_B)).toBe(true);
    expect(runIsLive(ARC_A)).toBe(false);
    expect(runIsLive([...ARC_B, { seq: 30, kind: "task.abandoned" } as AgentEvent])).toBe(false);
    // Nothing recorded is not the same as still going.
    expect(runIsLive([])).toBe(false);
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
