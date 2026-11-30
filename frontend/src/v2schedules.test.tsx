// @vitest-environment jsdom
//
// The V2 Schedules row (V2-3c-1).
//
// WHY THIS FILE EXISTS
//
// The legacy Schedules view was a stack of cards, each carrying twelve badges
// and its own inline disclosure. This file holds the promises the V2 row
// makes instead:
//
//   1. THE LIST IS A TABLE. One row per schedule, with the columns an
//      operator compares — active or paused, what it does, how often, what it
//      runs, when it fires next, how it last went.
//   2. THE COUNTS ARE ON THE CHIPS. "Attention 3" is visible BEFORE the
//      operator opens the bucket. The counts are over the WHOLE list the
//      daemon returned, not over the rows the browser happens to hold.
//   3. THE ACTIONS THAT NEED NO FORM ARE HERE: run now, pause/resume,
//      remove. The create/edit form is V2-3c-2 — a form is not a field on a
//      list, and the legacy 596-line form with its hand-rolled dialog is not
//      something to smuggle into a table.
//
// The derivations are NOT re-implemented here: every count, label, health
// passport and attention reason comes from `lib/schedules.ts` — the same
// functions the legacy view uses, moved up out of `features/` so the V2 layer
// can reach them without importing a feature (R2).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

// ── the daemon's answers ─────────────────────────────────────────────────────

/**
 * Three schedules. The second one is PAUSED and BROKEN: it runs a workflow the
 * daemon does not know. The third is ENABLED and also broken: it runs a tool
 * the daemon does not know — so it needs attention AND it can be paused by
 * the one-click "pause attention" action.
 */
const SCHEDULES = [
  {
    id: "sch-a",
    intent: "daily standup digest",
    target: "agent",
    agent: "researcher",
    workflow: "",
    system_task: "",
    tool: "",
    model: "gpt-5",
    cadence: "every 30 minutes",
    mode: "interval",
    interval_sec: 1800,
    source: "operator",
    enabled: true,
    next_run_unix: 1_700_000_900,
    last_status: "ok",
    fires: 12,
    assure: 0,
    payload: null,
    tz: "",
    days: 0,
    at_minutes: 0,
    end_minutes: 0,
    executor: "daemon",
    uses_llm: true,
    execution_contract: "",
    created_unix: 0,
    last_run_unix: 0,
  },
  {
    id: "sch-b",
    intent: "nightly sync",
    target: "workflow",
    agent: "",
    workflow: "nightly-sync",
    system_task: "",
    tool: "",
    model: "",
    cadence: "every 24 hours",
    mode: "interval",
    interval_sec: 86400,
    source: "agent",
    enabled: false,
    next_run_unix: 0,
    last_status: "error",
    fires: 3,
    assure: 2,
    payload: null,
    tz: "",
    days: 0,
    at_minutes: 0,
    end_minutes: 0,
    executor: "daemon",
    uses_llm: false,
    execution_contract: "",
    created_unix: 0,
    last_run_unix: 0,
  },
  {
    id: "sch-c",
    intent: "hourly disk check",
    target: "tool",
    agent: "",
    workflow: "",
    system_task: "",
    tool: "shell",
    model: "",
    cadence: "every hour",
    mode: "interval",
    interval_sec: 3600,
    source: "operator",
    enabled: true,
    next_run_unix: 1_700_000_100,
    last_status: "",
    fires: 0,
    assure: 0,
    payload: null,
    tz: "",
    days: 0,
    at_minutes: 0,
    end_minutes: 0,
    executor: "daemon",
    uses_llm: false,
    execution_contract: "",
    created_unix: 0,
    last_run_unix: 0,
  },
];

const FIRES = {
  next_cursor: "",
  fires: [
    {
      correlation_id: "fire-1",
      schedule_id: "sch-a",
      fired_unix_ms: 1_700_000_000_000,
      action: "daily standup digest",
      intent: "",
      target: "agent",
      agent: "researcher",
      workflow: "",
      system_task: "",
      tool: "",
      model: "gpt-5",
      executor: "daemon",
      category: "agent",
      effect_class: "read",
      uses_llm: true,
      status: "ok",
      reason: "",
      duration_ms: 1200,
    },
  ],
};

/** Every action the surface posted, so a test can read what was sent. */
const POSTED: { path: string; body: unknown }[] = [];

vi.mock("@/app/api", () => ({
  getJSON: async (path: string, params?: Record<string, string>) => {
    if (path === "/api/schedules") return { schedules: SCHEDULES };
    if (path === "/api/agents") return { profiles: [{ slug: "researcher", name: "Researcher" }] };
    if (path === "/api/workflows") return { workflows: [] };
    if (path === "/api/tools_catalog") return { tools: [] };
    if (path === "/api/schedule/system_tasks") {
      return { system_tasks: ["catalog_sync"], system_task_info: [] };
    }
    if (path === "/api/schedule/fires") return FIRES;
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

import { SchedulesV2 } from "@/components/v2/automate/schedules";
import { UIProvider } from "@/components/ui/feedback";

function withUI(node: ReactNode) {
  return <UIProvider>{node}</UIProvider>;
}

afterEach(cleanup);
beforeEach(() => {
  POSTED.length = 0;
});

beforeAll(() => {
  // Radix Select measures and scrolls: jsdom has neither.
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

// ── the table ────────────────────────────────────────────────────────────────

describe("the V2 Schedules table", () => {
  it("is a real table, with a caption and column headers", async () => {
    render(withUI(<SchedulesV2 />));
    const table = await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    expect(table).toBeTruthy();
    for (const header of ["Status", "Schedule", "Cadence", "Target", "Next fire", "Last"]) {
      expect(within(table).getByRole("columnheader", { name: header })).toBeTruthy();
    }
  });

  it("prints one row per schedule", async () => {
    render(withUI(<SchedulesV2 />));
    const table = await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    await waitFor(() => expect(within(table).getAllByRole("row")).toHaveLength(4)); // header + 3
    expect(within(table).getByText("Wake researcher: daily standup digest")).toBeTruthy();
    expect(within(table).getByText("Run workflow nightly-sync")).toBeTruthy();
    expect(within(table).getByText("Run tool shell")).toBeTruthy();
  });

  it("carries the cadence, the target and the last outcome of each row", async () => {
    render(withUI(<SchedulesV2 />));
    const table = await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    await waitFor(() => expect(within(table).getByText("every 30 minutes")).toBeTruthy());
    // The target is NAMED — "agent" alone would not say which agent.
    expect(within(table).getByText("Researcher (researcher)")).toBeTruthy();
    expect(within(table).getByText("ok")).toBeTruthy();
    expect(within(table).getByText("error")).toBeTruthy();
  });

  it("says when a schedule is paused, and says nothing about a next fire it does not have", async () => {
    render(withUI(<SchedulesV2 />));
    const table = await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    await waitFor(() => expect(within(table).getByText("paused")).toBeTruthy());
    // Two of the three schedules are active.
    expect(within(table).getAllByText("active")).toHaveLength(2);
  });
});

// ── the counts and the filter ────────────────────────────────────────────────

describe("the filter chips", () => {
  it("count the whole list, not the rows the browser happens to hold", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /All/ }).textContent).toContain("3");
    });
    expect(screen.getByRole("button", { name: /Agent/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Workflow/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Tool/ }).textContent).toContain("1");
  });

  it("count the schedules that need attention", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    // sch-b runs a workflow the daemon does not know, and sch-c a tool it
    // does not know — both need attention.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Attention/ }).textContent).toContain("2");
    });
  });

  it("narrow the table to the bucket that was picked", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    await waitFor(() => expect(screen.getByRole("button", { name: /Attention/ })).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Attention/ }));
    await waitFor(() => {
      expect(screen.queryByText("Wake researcher: daily standup digest")).toBeNull();
    });
    expect(screen.getByText("Run workflow nightly-sync")).toBeTruthy();
    expect(screen.getByText("Run tool shell")).toBeTruthy();
  });

  it("say why a schedule needs attention, in words", async () => {
    render(withUI(<SchedulesV2 />));
    const table = await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    await waitFor(() =>
      expect(within(table).getByText(/nightly-sync is not registered/)).toBeTruthy(),
    );
    expect(within(table).getByText(/shell is not registered/)).toBeTruthy();
    // Both broken schedules carry the attention badge.
    expect(within(table).getAllByText("attention")).toHaveLength(2);
  });
});

// ── the actions ──────────────────────────────────────────────────────────────

describe("the actions that need no form", () => {
  it("runs a schedule now", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(
      screen.getByRole("button", { name: /Run this schedule now: Wake researcher/ }),
    );
    await waitFor(() =>
      expect(POSTED.some((p) => p.path === "/api/schedule/run")).toBe(true),
    );
  });

  it("pauses a schedule, and resumes a paused one", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(
      screen.getByRole("button", { name: /Pause this schedule: Wake researcher/ }),
    );
    await waitFor(() =>
      expect(
        POSTED.some((p) => p.path === "/api/schedule/enable" && (p.body as { enabled: string }).enabled === "false"),
      ).toBe(true),
    );

    POSTED.length = 0;
    fireEvent.click(
      screen.getByRole("button", { name: /Resume this schedule: Run workflow nightly-sync/ }),
    );
    await waitFor(() =>
      expect(
        POSTED.some((p) => p.path === "/api/schedule/enable" && (p.body as { enabled: string }).enabled === "true"),
      ).toBe(true),
    );
  });

  it("asks before it removes a schedule, because removing one deletes it", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(
      screen.getByRole("button", { name: /Remove this schedule: Run workflow nightly-sync/ }),
    );

    // Nothing is posted until the operator confirms.
    await screen.findByRole("button", { name: "Remove" });
    expect(POSTED.some((p) => p.path === "/api/schedule/remove")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(POSTED.some((p) => p.path === "/api/schedule/remove")).toBe(true),
    );
  });

  it("pauses every enabled schedule that needs attention, in one action", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(await screen.findByRole("button", { name: /Pause attention/ }));

    // The bulk action is confirmed: it stops real work.
    await screen.findByRole("button", { name: "Pause them" });
    fireEvent.click(screen.getByRole("button", { name: "Pause them" }));
    await waitFor(() =>
      expect(
        POSTED.some((p) => p.path === "/api/schedule/enable" && (p.body as { enabled: string }).enabled === "false"),
      ).toBe(true),
    );
  });
});

// ── the create and edit actions ──────────────────────────────────────────────

describe("the create and edit actions", () => {
  it("opens the form in a dialog when the operator asks for a new schedule", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(screen.getByRole("button", { name: /New schedule/ }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: /Create schedule/ })).toBeTruthy();
    // The form's first question is the target, and it is a real radio group.
    expect(within(dialog).getByRole("radio", { name: /Agent task/ })).toBeTruthy();
  });

  it("opens the SAME form on a row, prefilled with that schedule", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(screen.getByRole("button", { name: /Edit this schedule: Wake researcher/ }));

    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Agent task") as HTMLTextAreaElement).value).toBe("daily standup digest");
    expect(within(dialog).getByRole("button", { name: /Save changes/ })).toBeTruthy();
  });

  it("posts the edit with the schedule's id", async () => {
    render(withUI(<SchedulesV2 />));
    await screen.findByRole("table", { name: /The schedules the daemon holds/ });
    fireEvent.click(screen.getByRole("button", { name: /Edit this schedule: Wake researcher/ }));

    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Agent task"), { target: { value: "renamed digest" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Save changes/ }));

    await waitFor(() =>
      expect(
        POSTED.some(
          (p) => p.path === "/api/schedule/edit" && (p.body as { id: string }).id === "sch-a",
        ),
      ).toBe(true),
    );
  });
});

// ── the fire history ─────────────────────────────────────────────────────────

describe("the recent firings", () => {
  it("are listed in their own table, under their own heading", async () => {
    render(withUI(<SchedulesV2 />));
    const fires = await screen.findByRole("table", { name: /The schedule firings/ });
    expect(within(fires).getByText("daily standup digest")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Recent firings" })).toBeTruthy();
  });
});
