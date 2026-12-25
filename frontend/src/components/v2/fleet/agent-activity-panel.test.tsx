// @vitest-environment jsdom
// The Activity panel — the per-agent drill-in (summary band, the activity
// timeline, the agent's own runs and the live log tail), moved up out of
// `features/agents/components/AgentActivity.tsx` in V2-3e-7h.
//
// WHY THIS FILE EXISTS
//
// The panel is the sixth and LAST AgentDetail tab and it has TWO callers (the
// identity shell and the legacy Roster page), so a port that moved only one of
// them, or that dropped one of its rules, would be silent. The tests below pin:
//
//   1. the WORDS — every sentence the operator reads and the two fallback
//      chains ("this agent has no runs yet", "no live events…", the pulse
//      detail that only prints when there is something to say);
//   2. the RULES — `lib/agentactivity.ts` is still the source of the summary
//      (the panel only maps its tone NAME to a V2 badge tone), the filter that
//      drops another agent's runs, the 700 ms debounce on the live nudge, and
//      the focus/inline contract (a focused run lives in ONE top panel and is
//      never duplicated inline);
//   3. the DEBT — the legacy file's hand-rolled tab strip of `<button>`s is a
//      Radix `ViewTabs` now, so the views are real tabs paired with their
//      panels, an inactive view is not in the DOM, and a clickable row is a
//      real `<button aria-expanded>` rather than a `<div onClick>`.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import type { AgentEvent } from "@/app/events";
import { fmtTime } from "@/app/utils";
import { money } from "@/app/format";

const h = vi.hoisted(() => {
  const subs: Array<(e: AgentEvent) => void> = [];
  const off = vi.fn();
  return {
    getJSON: vi.fn(),
    events: [] as AgentEvent[],
    subs,
    off,
    subscribe: vi.fn((fn: (e: AgentEvent) => void) => {
      subs.push(fn);
      return () => {
        const at = subs.indexOf(fn);
        if (at >= 0) subs.splice(at, 1);
        off();
      };
    }),
  };
});

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => h.getJSON(...a),
}));
vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: h.events, connected: true, subscribe: h.subscribe }),
}));

import { AgentActivityPanel } from "@/components/v2/fleet/agent-activity-panel";
import { UIProvider } from "@/components/feedback";

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take the panel down.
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

const ACTIVITY = [
  {
    seq: 1,
    kind: "task.received",
    ts_unix_ms: 3_600_000,
    correlation_id: "corr-1",
    summary: "started a run: check disks",
  },
  { seq: 2, kind: "note", ts_unix_ms: 7_200_000, summary: "background note" },
];

const RUNS = [
  {
    correlation_id: "corr-1",
    agent: "ops",
    status: "running",
    intent: "check disks",
    started_unix_ms: 3_600_000,
    spent_mc: 1_500_000_000,
  },
  {
    correlation_id: "corr-2",
    agent: "ops",
    status: "completed",
    intent: "nightly sweep",
    started_unix_ms: 10_800_000,
    spent_mc: 0,
  },
  // Another identity's run: it must never be counted, spent or listed here.
  {
    correlation_id: "corr-other",
    agent: "other",
    status: "failed",
    intent: "not ours",
    started_unix_ms: 1,
    spent_mc: 9_000_000_000,
  },
];

/** The journaled arc a `RunDetailLoader` reads for any correlation id. */
function journalFor(correlationId: string) {
  return {
    events: [
      {
        id: `j-${correlationId}`,
        seq: 1,
        kind: "task.received",
        ts_unix_ms: 10,
        correlation_id: correlationId,
        payload: { intent: "check disks" },
      },
    ],
  };
}

beforeEach(() => {
  h.getJSON.mockReset();
  h.getJSON.mockImplementation((path: string, params?: { correlation_id?: string }) => {
    if (path === "/api/agents/activity") return Promise.resolve({ activity: ACTIVITY });
    if (path === "/api/runs") return Promise.resolve({ runs: RUNS });
    if (path === "/api/journal") return Promise.resolve(journalFor(params?.correlation_id || "corr-1"));
    return Promise.resolve({});
  });
  h.subscribe.mockClear();
  h.off.mockClear();
  h.subs.length = 0;
  h.events = [];
});

afterEach(cleanup);

function panel(over: Partial<ComponentProps<typeof AgentActivityPanel>> = {}) {
  return render(
    <UIProvider>
      <AgentActivityPanel slug="ops" {...over} />
    </UIProvider>,
  );
}

/** The panel's own view strip. */
function strip() {
  return screen.getByRole("tablist", { name: "Activity views" });
}

/** One tab of the strip — matched by its label (and count, when it carries one). */
function viewsTab(name: RegExp | string) {
  return within(strip()).getByRole("tab", { name });
}

function openView(name: RegExp | string) {
  fireEvent.mouseDown(viewsTab(name));
}

function activityCalls() {
  return h.getJSON.mock.calls.filter(([path]) => path === "/api/agents/activity").length;
}

function withEvents(events: AgentEvent[]) {
  h.events = events;
}

describe("the summary band", () => {
  it("says awake with the live run, the count, the spend and the last activity", async () => {
    panel();
    await waitFor(() => expect(screen.getByText("awake")).toBeTruthy());

    // The operational state and the pulse are the fold's tone names mapped to
    // V2 badge tones — accent for awake, good for a live run, and the detail
    // rides the badge's tooltip.
    expect(screen.getByText("awake").className).toContain("text-accent");
    expect(screen.getByText("awake").getAttribute("title")).toBe("1 active run");
    expect(screen.getByText("1 live run").className).toContain("text-status-good");
    expect(screen.getByText("1 live run").getAttribute("title")).toBe("1 active run");
    // The counts are THIS agent's alone: the other identity's run is neither
    // counted in 2 runs nor in the spend.
    expect(screen.getByText("runs").textContent).toBe("2 runs");
    expect(screen.getByText("spent").textContent).toBe(`${money(1_500_000_000)} spent`);
    expect(screen.getByText("last active").textContent).toBe(`last active ${fmtTime(3_600_000)}`);
    // No doctor/delegation/mailbox signal, so the long detail line stays folded
    // into the tooltip.
    expect(screen.queryByText("1 active run")).toBeNull();
  });

  it("says quiet and sleeping when there are no runs and no live events", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    panel();
    await screen.findByText("no recorded activity yet");

    const asleep = screen.getByText("sleeping");
    expect(asleep.className).toContain("text-ink-secondary");
    expect(asleep.getAttribute("title")).toBe(
      "no active run, repair, delegation, or mailbox event in the current live tail",
    );
    const quiet = screen.getByText("quiet");
    expect(quiet.className).toContain("text-ink-secondary");
    expect(quiet.getAttribute("title")).toBe(
      "no live run, doctor, delegation, or mailbox activity in the current event tail",
    );
    expect(screen.getByText("runs").textContent).toBe("0 runs");
    expect(screen.getByText("spent").textContent).toBe("$0.0000 spent");
    expect(screen.getByText("last active").textContent).toBe("last active —");
  });

  it("says self-repair and prints the detail when the tail carries a doctor signal", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    withEvents([
      {
        id: "e-doctor",
        seq: 1,
        kind: "agent.repair",
        subject: "doctor.auto_repair",
        ts_unix_ms: 5,
        payload: { agent: "ops" },
      } as AgentEvent,
    ]);
    panel();

    const state = screen.getByText("self-repair");
    expect(state.className).toContain("text-status-warn");
    expect(state.getAttribute("title")).toBe("1 doctor/repair · 1 incident-linked");
    const pulse = screen.getByText("1 doctor signal");
    expect(pulse.className).toContain("text-status-warn");
    // The detail is printed in the band because there is doctor activity.
    expect(screen.getByText("1 doctor/repair · 1 incident-linked")).toBeTruthy();
  });

  it("says delegating and prints the detail when the tail carries a delegation", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    withEvents([
      { id: "e-spawn", seq: 1, kind: "subagent.spawned", actor: "ops", ts_unix_ms: 5 } as AgentEvent,
    ]);
    panel();

    const state = screen.getByText("delegating");
    expect(state.className).toContain("text-status-good");
    expect(state.getAttribute("title")).toBe("1 delegation");
    expect(screen.getByText("1 delegation", { selector: "span.truncate" })).toBeTruthy();
  });

  it("says mailbox active and prints the detail when the tail carries a mailbox event", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    withEvents([
      {
        id: "e-mail",
        seq: 1,
        kind: "board.posted",
        actor: "ops",
        ts_unix_ms: 5,
        payload: { from: "planner", to: "ops", text: "hello" },
      } as AgentEvent,
    ]);
    panel();

    const state = screen.getByText("mailbox active");
    expect(state.className).toContain("text-status-good");
    expect(state.getAttribute("title")).toBe("1 mailbox");
    expect(screen.getByText("1 mailbox event").getAttribute("title")).toBe("1 mailbox");
    expect(screen.getByText("1 mailbox", { selector: "span.truncate" })).toBeTruthy();
  });

  it("folds an incident-only signal into the tooltip, not into the band", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    withEvents([
      {
        id: "e-retry",
        seq: 1,
        kind: "agent.retry",
        actor: "ops",
        ts_unix_ms: 5,
        payload: { agent: "ops" },
      } as AgentEvent,
    ]);
    panel();

    // `agent.retry` is incident-linked but neither a doctor signal nor a
    // delegation nor a mailbox event: the state is warn, the pulse stays quiet,
    // and the detail rides the tooltip only.
    const state = screen.getByText("self-repair");
    expect(state.className).toContain("text-status-warn");
    expect(state.getAttribute("title")).toBe("1 incident-linked");
    expect(screen.getByText("quiet").getAttribute("title")).toBe("1 incident-linked");
    expect(screen.queryByText("1 incident-linked")).toBeNull();
  });
});

describe("the view strip", () => {
  it("is three real tabs, opening on Activity with its panel paired", () => {
    panel();

    const tablist = strip();
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Activity", "Runs", "Logs"]);
    // The debt: the legacy strip's children were plain buttons; these are tabs.
    expect(within(tablist).queryByRole("button")).toBeNull();
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
    const active = screen.getByRole("tabpanel");
    expect(active.getAttribute("aria-labelledby")).toBe(tabs[0].id);
    expect(tabs[0].getAttribute("aria-controls")).toBe(active.id);
  });

  it("moves between the three views by click and keeps an inactive view out of the DOM", async () => {
    panel();
    await screen.findByText("started a run: check disks");
    expect(screen.queryByText("nightly sweep")).toBeNull();

    openView(/Runs/);
    expect(await screen.findByText("nightly sweep")).toBeTruthy();
    expect(viewsTab(/Runs/).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("started a run: check disks")).toBeNull();

    openView(/Logs/);
    expect(await screen.findByText("no live events from this agent yet")).toBeTruthy();
    expect(screen.queryByText("nightly sweep")).toBeNull();
  });

  it("moves the selection with the arrow keys, not only with a click", async () => {
    panel();
    const tabs = within(strip()).getAllByRole("tab");
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
    await waitFor(() =>
      expect(viewsTab(/Runs/).getAttribute("aria-selected")).toBe("true"),
    );
    expect(await screen.findByText("nightly sweep")).toBeTruthy();
  });

  it("opens on the view it is told to", async () => {
    const first = panel({ initialTab: "runs" });
    expect(viewsTab(/Runs/).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByText("nightly sweep")).toBeTruthy();
    first.unmount();

    panel({ initialTab: "logs" });
    expect(viewsTab(/Logs/).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByText("no live events from this agent yet")).toBeTruthy();
  });

  it("carries the count on a tab, no count while loading, and none at zero", async () => {
    let resolveActivity: (value: unknown) => void = () => {};
    let resolveRuns: (value: unknown) => void = () => {};
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") {
        return new Promise((resolve) => {
          resolveActivity = resolve;
        });
      }
      if (path === "/api/runs") {
        return new Promise((resolve) => {
          resolveRuns = resolve;
        });
      }
      return Promise.resolve({});
    });
    panel();

    // While both reads are in flight no tab claims a number, and the open
    // view says which read it is waiting on.
    expect(within(strip()).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Activity",
      "Runs",
      "Logs",
    ]);
    expect(screen.getByText("Loading activity…")).toBeTruthy();
    openView(/Runs/);
    expect(screen.getByText("Loading runs…")).toBeTruthy();

    await act(async () => {
      resolveActivity({ activity: ACTIVITY });
      resolveRuns({ runs: RUNS });
    });
    expect(within(strip()).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Activity2",
      "Runs2",
      "Logs",
    ]);
  });

  it("carries no count on any tab when every list is empty", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    panel();
    await screen.findByText("no recorded activity yet");
    expect(within(strip()).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Activity",
      "Runs",
      "Logs",
    ]);
  });
});

describe("the activity timeline", () => {
  it("lists a row's kind, summary and time, and only a correlated row is a control", async () => {
    panel();
    await screen.findByText("started a run: check disks");

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("task.received")).toBeTruthy();
    expect(within(rows[0]).getByText("started a run: check disks")).toBeTruthy();
    expect(within(rows[0]).getByText(fmtTime(3_600_000))).toBeTruthy();
    const row = within(rows[0]).getByRole("button");
    expect(row.getAttribute("aria-expanded")).toBe("false");

    // A row with no correlation opens nothing: it is not a control at all.
    expect(within(rows[1]).queryByRole("button")).toBeNull();
    expect(within(rows[1]).getByText("note")).toBeTruthy();
    expect(within(rows[1]).getByText("background note")).toBeTruthy();
    expect(within(rows[1]).getByText(fmtTime(7_200_000))).toBeTruthy();
  });

  it("opens the run inline under its row and closes it on a second click", async () => {
    panel();
    const row = await screen.findByRole("button", { name: /started a run: check disks/ });
    expect(screen.queryByText("phase timeline")).toBeNull();

    fireEvent.click(row);
    await waitFor(() =>
      expect(h.getJSON).toHaveBeenCalledWith("/api/journal", {
        correlation_id: "corr-1",
        limit: "5000",
      }),
    );
    expect(await screen.findByText("phase timeline")).toBeTruthy();
    expect(row.getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByText("phase timeline")).toBeNull());
    expect(row.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps a focused run in one top panel instead of duplicating inline detail", async () => {
    panel({ initialOpenRun: "corr-1" });

    await waitFor(() => expect(screen.getByText(/focused run/)).toBeTruthy());
    expect(screen.getByText("awake")).toBeTruthy();
    expect(screen.getByText("1 live run")).toBeTruthy();
    expect(screen.getByText("focused")).toBeTruthy();
    expect(screen.getAllByText(/corr-1/).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getAllByText(/phase timeline/)).toHaveLength(1));

    const row = screen.getByRole("button", { name: /started a run: check disks/ });
    // The focused row reports that its detail is already in the top panel.
    expect(row.getAttribute("aria-expanded")).toBe("true");
    // Clicking the focused row closes the focus — it never opens a second copy.
    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByText(/focused run/)).toBeNull());
    expect(screen.queryAllByText(/phase timeline/)).toHaveLength(0);

    // A second click opens the run inline instead.
    fireEvent.click(row);
    await waitFor(() => expect(screen.getAllByText(/phase timeline/)).toHaveLength(1));
    expect(screen.queryByText("focused run")).toBeNull();
  });

  it("says the empty state when no activity was recorded", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({});
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      return Promise.resolve({});
    });
    panel();
    expect(await screen.findByText("no recorded activity yet")).toBeTruthy();
  });
});

describe("the focused run panel", () => {
  it("prints the focused header, the correlation and a close control that clears it", async () => {
    panel({ initialOpenRun: "corr-1" });

    expect(await screen.findByText("focused run")).toBeTruthy();
    expect(screen.getAllByText("corr-1").length).toBeGreaterThan(0);
    const close = screen.getByRole("button", { name: "close" });
    expect(close.getAttribute("title")).toBe("Close focused run");
    await waitFor(() => expect(screen.getByText("phase timeline")).toBeTruthy());
    // The top panel is handed the running state whatever the run row says.
    expect(screen.getByText("running")).toBeTruthy();
    expect(screen.getByText("focused")).toBeTruthy();

    fireEvent.click(close);
    expect(screen.queryByText("focused run")).toBeNull();
  });

  it("follows a new initialOpenRun, clears the inline run and switches view", async () => {
    const { rerender } = panel();

    const row = await screen.findByRole("button", { name: /started a run: check disks/ });
    fireEvent.click(row);
    await waitFor(() => expect(screen.getAllByText(/phase timeline/)).toHaveLength(1));
    expect(screen.queryByText("focused run")).toBeNull();

    rerender(
      <UIProvider>
        <AgentActivityPanel slug="ops" initialOpenRun="corr-2" initialTab="runs" />
      </UIProvider>,
    );
    await waitFor(() => expect(screen.getByText("focused run")).toBeTruthy());
    expect(screen.getByText("corr-2")).toBeTruthy();
    expect(viewsTab(/Runs/).getAttribute("aria-selected")).toBe("true");
    await waitFor(() =>
      expect(h.getJSON).toHaveBeenCalledWith("/api/journal", {
        correlation_id: "corr-2",
        limit: "5000",
      }),
    );
    // The inline detail the first render opened is gone: only the focused one
    // is left.
    await waitFor(() => expect(screen.getAllByText(/phase timeline/)).toHaveLength(1));

    // A new initialTab with the same focus switches the view again.
    rerender(
      <UIProvider>
        <AgentActivityPanel slug="ops" initialOpenRun="corr-2" initialTab="logs" />
      </UIProvider>,
    );
    expect(viewsTab(/Logs/).getAttribute("aria-selected")).toBe("true");

    // Clearing the prop does not clear the focus: the guard keeps it.
    rerender(
      <UIProvider>
        <AgentActivityPanel slug="ops" initialTab="logs" />
      </UIProvider>,
    );
    expect(screen.getByText("focused run")).toBeTruthy();
    expect(screen.getByText("corr-2")).toBeTruthy();
  });
});

describe("the runs view", () => {
  it("lists this agent's runs with the status badge, the intent and the spend · time", async () => {
    panel({ initialTab: "runs" });
    await screen.findByText("nightly sweep");

    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("running").className).toContain("text-accent");
    expect(within(rows[0]).getByText("check disks")).toBeTruthy();
    expect(
      within(rows[0]).getByText(`${money(1_500_000_000)} · ${fmtTime(3_600_000)}`),
    ).toBeTruthy();
    expect(within(rows[1]).getByText("completed").className).toContain("text-status-good");
    expect(within(rows[1]).getByText("nightly sweep")).toBeTruthy();
    expect(within(rows[1]).getByText(fmtTime(10_800_000))).toBeTruthy();
    // Another identity's run is filtered out entirely.
    expect(screen.queryByText("not ours")).toBeNull();
    expect(viewsTab(/Runs/).textContent).toBe("Runs2");
  });

  it("badges every status tone and falls back to the correlation id, then 'run'", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") {
        return Promise.resolve({
          runs: [
            { correlation_id: "c-failed", agent: "ops", status: "failed", intent: "failed one", started_unix_ms: 1 },
            { correlation_id: "c-abandoned", agent: "ops", status: "abandoned", intent: "abandoned one", started_unix_ms: 2 },
            { correlation_id: "c-queued", agent: "ops", status: "queued", intent: "queued one", started_unix_ms: 3 },
            { correlation_id: "c-blank", agent: "ops", status: "", intent: "no status", started_unix_ms: 4 },
            { correlation_id: "c-nointent", agent: "ops", status: "running", started_unix_ms: 5 },
            { agent: "ops", started_unix_ms: 6 },
          ],
        });
      }
      return Promise.resolve({});
    });
    panel({ initialTab: "runs" });
    await screen.findByText("failed one");

    const row = (text: string) => screen.getByText(text).closest("li") as HTMLElement;
    expect(within(row("failed one")).getByText("failed").className).toContain("text-status-bad");
    expect(within(row("abandoned one")).getByText("abandoned").className).toContain("text-status-bad");
    expect(within(row("queued one")).getByText("queued").className).toContain("text-ink-secondary");
    expect(within(row("no status")).getByText("?").className).toContain("text-ink-secondary");
    // No intent → the correlation id names the row; no correlation → "run".
    expect(within(row("c-nointent")).getByText("c-nointent")).toBeTruthy();
    const nameless = within(row("run"));
    expect(nameless.getByText("run")).toBeTruthy();
    expect(nameless.getByText("?")).toBeTruthy();
    // A row with no correlation id is not a control.
    expect(nameless.queryByRole("button")).toBeNull();
  });

  it("opens a run inline with the row's own status, and closes it again", async () => {
    panel({ initialTab: "runs" });
    const row = await screen.findByRole("button", { name: /nightly sweep/ });

    fireEvent.click(row);
    await waitFor(() =>
      expect(h.getJSON).toHaveBeenCalledWith("/api/journal", {
        correlation_id: "corr-2",
        limit: "5000",
      }),
    );
    expect(await screen.findByText("phase timeline")).toBeTruthy();
    expect(row.getAttribute("aria-expanded")).toBe("true");
    // The row badge and the detail card both say completed — the loader got the
    // row's status as its fallback.
    expect(screen.getAllByText("completed").length).toBeGreaterThanOrEqual(2);

    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByText("phase timeline")).toBeNull());
    expect(row.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes the focus when the focused run's own row is clicked, without opening inline", async () => {
    panel({ initialTab: "runs", initialOpenRun: "corr-1" });

    await waitFor(() => expect(screen.getByText("focused")).toBeTruthy());
    const row = screen.getByRole("button", { name: /check disks/ });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByText("phase timeline")).toBeTruthy();

    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByText("focused run")).toBeNull());
    expect(screen.queryByText("phase timeline")).toBeNull();
  });

  it("says the empty state when no run belongs to this agent", async () => {
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") return Promise.resolve({ activity: [] });
      if (path === "/api/runs") {
        return Promise.resolve({ runs: [{ correlation_id: "x", agent: "someone-else", status: "running" }] });
      }
      return Promise.resolve({});
    });
    panel({ initialTab: "runs" });
    expect(await screen.findByText("this agent has no runs yet")).toBeTruthy();
  });
});

describe("the logs view", () => {
  it("tails the live events attributable to this agent, with incident badges", async () => {
    withEvents([
      {
        id: "ev-1",
        seq: 1,
        kind: "task.received",
        actor: "ops",
        subject: "task.received",
        ts_unix_ms: 11,
      } as AgentEvent,
      {
        id: "ev-2",
        seq: 2,
        kind: "agent.wake",
        actor: "ops",
        subject: "agent.wake",
        ts_unix_ms: 12,
        payload: { agent: "ops", phase: "requested" },
      } as AgentEvent,
      {
        id: "ev-3",
        seq: 3,
        kind: "board.posted",
        actor: "other",
        ts_unix_ms: 13,
        payload: { from: "someone", to: "elsewhere" },
      } as AgentEvent,
      // No actor, but the correlation belongs to one of this agent's runs.
      {
        id: "ev-4",
        seq: 4,
        kind: "tool.call",
        correlation_id: "corr-2",
        ts_unix_ms: 14,
      } as AgentEvent,
    ]);
    panel({ initialTab: "logs" });

    // The correlation-matched event joins the tail once the runs read lands —
    // the filter is the lib rule over the correlations the run list folded.
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(3));
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText("task.received", { selector: "span.shrink-0" })).toBeTruthy();
    expect(within(rows[0]).getByText("task.received", { selector: "span.truncate" })).toBeTruthy();
    expect(within(rows[0]).getByText(fmtTime(11))).toBeTruthy();

    // An incident-family event carries its source and phase badges beside the
    // summarised sentence.
    expect(within(rows[1]).getByText("operator")).toBeTruthy();
    expect(within(rows[1]).getByText("requested")).toBeTruthy();
    expect(within(rows[1]).getByText("ops · agent.wake")).toBeTruthy();
    expect(within(rows[1]).getByText("agent.wake", { selector: "span.shrink-0" })).toBeTruthy();

    expect(within(rows[2]).getByText("tool.call")).toBeTruthy();
    expect(within(rows[2]).getByText(fmtTime(14))).toBeTruthy();
    // The foreign event is filtered out: not listed, not counted.
    expect(screen.queryByText("board.posted")).toBeNull();
    expect(viewsTab(/Logs/).textContent).toBe("Logs3");
  });

  it("keeps an event with no summary without crashing, and shows the time", async () => {
    withEvents([
      { id: "ev-9", seq: 9, kind: "heartbeat", actor: "ops", ts_unix_ms: 44 } as AgentEvent,
    ]);
    panel({ initialTab: "logs" });
    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText("heartbeat")).toBeTruthy();
    expect(within(rows[0]).getByText(fmtTime(44))).toBeTruthy();
  });

  it("says the empty log state when no live event belongs to the agent", async () => {
    withEvents([
      {
        id: "ev-foreign",
        seq: 1,
        kind: "board.posted",
        actor: "other",
        ts_unix_ms: 1,
        payload: { from: "x", to: "y" },
      } as AgentEvent,
    ]);
    panel({ initialTab: "logs" });
    expect(await screen.findByText("no live events from this agent yet")).toBeTruthy();
  });
});

describe("the live feed", () => {
  it("re-reads the daemon once after a burst of matching events, debounced", async () => {
    panel();
    await screen.findByText("started a run: check disks");
    const before = activityCalls();

    act(() => {
      for (const fn of h.subs) {
        fn({ seq: 9, kind: "task.received", actor: "ops", ts_unix_ms: 30 } as AgentEvent);
        fn({ seq: 10, kind: "task.updated", actor: "ops", ts_unix_ms: 31 } as AgentEvent);
      }
    });

    await waitFor(() => expect(activityCalls()).toBe(before + 1), { timeout: 2500 });
    // And the burst produces no second refresh.
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(activityCalls()).toBe(before + 1);
  });

  it("does not re-read for an event that is not this agent's", async () => {
    panel();
    await screen.findByText("started a run: check disks");
    const before = activityCalls();

    act(() => {
      for (const fn of h.subs) {
        fn({
          seq: 9,
          kind: "board.posted",
          actor: "other",
          ts_unix_ms: 30,
          payload: { from: "x", to: "y" },
        } as AgentEvent);
      }
    });

    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(activityCalls()).toBe(before);
  });

  it("re-reads for a new agent and stops listening when it unmounts", async () => {
    const { rerender, unmount } = panel();
    await screen.findByText("started a run: check disks");
    // `runs` arriving rebuilds the correlation set, which re-subscribes once.
    expect(h.off).toHaveBeenCalledTimes(1);
    h.off.mockClear();

    rerender(
      <UIProvider>
        <AgentActivityPanel slug="planner" />
      </UIProvider>,
    );
    await waitFor(() =>
      expect(h.getJSON).toHaveBeenCalledWith("/api/agents/activity", {
        ref: "planner",
        limit: "60",
      }),
    );
    // The old subscription was released when the agent changed.
    expect(h.off).toHaveBeenCalled();
    h.off.mockClear();

    unmount();
    expect(h.off).toHaveBeenCalled();
  });
});

describe("a failed read", () => {
  it("names the read that failed and retries on demand", async () => {
    let fail = true;
    h.getJSON.mockImplementation((path: string) => {
      if (path === "/api/agents/activity") {
        return fail ? Promise.reject(new Error("daemon down")) : Promise.resolve({ activity: ACTIVITY });
      }
      if (path === "/api/runs") return Promise.resolve({ runs: RUNS });
      return Promise.resolve({});
    });
    panel();

    expect(await screen.findByText("This agent's activity could not be read")).toBeTruthy();
    expect(screen.getByText("daemon down")).toBeTruthy();

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("started a run: check disks")).toBeTruthy();
    expect(screen.queryByText("This agent's activity could not be read")).toBeNull();
  });
});
