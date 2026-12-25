// @vitest-environment jsdom
//
// The Schedules page: one row per schedule with what it does, who does it and when; the
// counts on the chips; run, pause, resume, remove and edit; and what was done lately.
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
import { UIProvider } from "@/components/feedback";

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

/** Opens the menu of a row and picks from it. */
async function pick(row: RegExp, item: string) {
  fireEvent.keyDown(await screen.findByRole("button", { name: row }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

const list = () => screen.findByRole("list", { name: "Schedules" });
const rowOf = (l: HTMLElement, text: string) => within(l).getByText(text).closest("li") as HTMLElement;

// ── the list ─────────────────────────────────────────────────────────────────

describe("the list of schedules", () => {
  it("has one row per schedule, the soonest first and the paused last", async () => {
    render(withUI(<SchedulesV2 />));
    const rows = within(await list()).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Hourly disk check");
    expect(rows[1].textContent).toContain("Daily standup digest");
    expect(rows[2].textContent).toContain("Nightly sync");
  });

  it("says who does it, how often, and how it went when it went wrong", async () => {
    render(withUI(<SchedulesV2 />));
    const l = await list();
    await waitFor(() => expect(within(l).getByText("Researcher, every 30 minutes")).toBeTruthy());
    expect(within(l).getByText("Run the workflow nightly-sync")).toBeTruthy();
    expect(within(l).getByText("Use the tool shell")).toBeTruthy();
    expect(within(rowOf(l, "Nightly sync")).getByText("Failed last time")).toBeTruthy();
    // One that went well needs no word.
    expect(within(rowOf(l, "Daily standup digest")).queryByText(/last time/)).toBeNull();
  });

  it("says when a schedule is paused, and names no next time for it", async () => {
    render(withUI(<SchedulesV2 />));
    const l = await list();
    expect(within(l).getAllByText("Paused")).toHaveLength(1);
    const paused = rowOf(l, "Nightly sync");
    expect(within(paused).getByText("Paused")).toBeTruthy();
    expect(within(paused).queryByText(/^Next |^In |^Late$/)).toBeNull();
    // The other two do have one.
    expect(within(rowOf(l, "Daily standup digest")).getByText(/^Next /)).toBeTruthy();
  });

  it("keeps the technical facts one click away", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    expect(screen.queryByText("sch-a")).toBeNull();
    await pick(/More for: Wake researcher/, "Details");
    expect(await screen.findByText("sch-a")).toBeTruthy();
    expect(screen.getByText("gpt-5")).toBeTruthy();
    expect(screen.getByText("12 times")).toBeTruthy();
  });
});

// ── the counts and the filter ────────────────────────────────────────────────

describe("the filter chips", () => {
  it("count the whole list, not the rows the browser happens to hold", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /All/ }).textContent).toContain("3");
    });
    expect(screen.getByRole("button", { name: /Agents/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Workflows/ }).textContent).toContain("1");
    expect(screen.getByRole("button", { name: /Tools/ }).textContent).toContain("1");
  });

  it("count the schedules that need attention", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    // sch-b runs a workflow the daemon does not know, and sch-c a tool it
    // does not know — both need attention.
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Needs attention/ }).textContent).toContain("2");
    });
  });

  it("narrow the list to the bucket that was picked", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    await waitFor(() => expect(screen.getByRole("button", { name: /Needs attention/ })).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Needs attention/ }));
    await waitFor(() => {
      expect(screen.queryByText("Daily standup digest")).toBeNull();
    });
    expect(screen.getByText("Nightly sync")).toBeTruthy();
    expect(screen.getByText("Hourly disk check")).toBeTruthy();
  });

  it("say why a schedule needs attention, in words", async () => {
    render(withUI(<SchedulesV2 />));
    const l = await list();
    await waitFor(() =>
      expect(within(l).getByText(/nightly-sync is not registered/)).toBeTruthy(),
    );
    expect(within(l).getByText(/shell is not registered/)).toBeTruthy();
    // Both say that they cannot run.
    expect(within(l).getAllByText("Cannot run")).toHaveLength(2);
  });
});

// ── the actions ──────────────────────────────────────────────────────────────

describe("the actions that need no form", () => {
  it("runs a schedule now", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    fireEvent.click(
      screen.getByRole("button", { name: /Run now: Wake researcher/ }),
    );
    await waitFor(() =>
      expect(POSTED.some((p) => p.path === "/api/schedule/run")).toBe(true),
    );
  });

  it("pauses a schedule, and resumes a paused one", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    await pick(/More for: Wake researcher/, "Pause");
    await waitFor(() =>
      expect(
        POSTED.some((p) => p.path === "/api/schedule/enable" && (p.body as { enabled: string }).enabled === "false"),
      ).toBe(true),
    );

    POSTED.length = 0;
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await pick(/More for: Run workflow nightly-sync/, "Resume");
    await waitFor(() =>
      expect(
        POSTED.some((p) => p.path === "/api/schedule/enable" && (p.body as { enabled: string }).enabled === "true"),
      ).toBe(true),
    );
  });

  it("asks before it removes a schedule, because removing one deletes it", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    await pick(/More for: Run workflow nightly-sync/, "Remove");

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
    await list();
    fireEvent.click(await screen.findByRole("button", { name: /Needs attention/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Pause them all" }));

    // The bulk action is confirmed: it stops real work.
    await screen.findByRole("button", { name: "Pause them" });
    fireEvent.click(screen.getByRole("button", { name: "Pause them" }));
    await waitFor(() =>
      expect(
        POSTED.some((p) => p.path === "/api/schedule/enable" && (p.body as { enabled: string }).enabled === "false"),
      ).toBe(true),
    );
    // Only the enabled one of the two: the other is paused already.
    expect(POSTED.filter((p) => p.path === "/api/schedule/enable")).toEqual([
      { path: "/api/schedule/enable", body: { id: "sch-c", enabled: "false" } },
    ]);
  });
});

// ── the create and edit actions ──────────────────────────────────────────────

describe("the create and edit actions", () => {
  it("opens the form in a dialog when the operator asks for a new schedule", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    fireEvent.click(screen.getByRole("button", { name: /New schedule/ }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: /Create schedule/ })).toBeTruthy();
    // The form's first question is the target, and it is a real radio group.
    expect(within(dialog).getByRole("radio", { name: /Agent task/ })).toBeTruthy();
  });

  it("opens the SAME form on a row, prefilled with that schedule", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    await pick(/More for: Wake researcher/, "Edit");

    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Agent task") as HTMLTextAreaElement).value).toBe("daily standup digest");
    expect(within(dialog).getByRole("button", { name: /Save changes/ })).toBeTruthy();
  });

  it("posts the edit with the schedule's id", async () => {
    render(withUI(<SchedulesV2 />));
    await list();
    await pick(/More for: Wake researcher/, "Edit");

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
  it("are listed under their own heading, and lead to the run", async () => {
    render(withUI(<SchedulesV2 />));
    const fires = await screen.findByRole("list", { name: "Done lately" });
    expect(within(fires).getByRole("link", { name: "daily standup digest" }).getAttribute("href")).toBe("#runs/fire-1");
    expect(screen.getByRole("heading", { name: "Done lately" })).toBeTruthy();
  });
});
