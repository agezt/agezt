// @vitest-environment jsdom
// The Wiring tab's trigger half — the chips, the mailbox subjects, the two
// binding lists and the probes they open.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7f moves the tab up out of `agentdetail/TriggersTab.tsx`, and a port that
// "looks right" is not the question: every row here is a WRITE with a path, a
// payload and a confirmation, and the confirmation is what stands between an
// operator and a binding that stops waking an agent. So these tests ask the DOM
// for the payload rather than for the pixels.
//
// The mailbox half of the tab is `agent-wiring-comms.test.tsx`; the shell that
// hands this panel its fold is `v2agentdetail.test.tsx`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocked = vi.hoisted(() => ({ getJSON: vi.fn() }));
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => mocked.getJSON(...a),
  postJSON: vi.fn(),
}));

import { UIProvider } from "@/components/feedback";
import { AgentWiringPanel } from "@/components/v2/fleet/agent-wiring-panel";
import { fmtDateTime } from "@/app/utils";
import { type AgentProfile } from "@/lib/agentshared";
import { type ApiOrder, type ApiSchedule, type FleetTrigger } from "@/lib/fleet";

afterEach(cleanup);
beforeEach(() => {
  mocked.getJSON.mockReset();
  mocked.getJSON.mockResolvedValue({ events: [], forecasts: [] });
});

function profile(over: Partial<AgentProfile> = {}): AgentProfile {
  return { slug: "ops", name: "Ops", enabled: true, ...over } as AgentProfile;
}

function order(over: Partial<ApiOrder> = {}): ApiOrder {
  return {
    id: "ord-1",
    name: "night watch",
    enabled: true,
    triggers: [{ type: "event", subject: "board.dm.ops" }],
    plan: "check the board and reply",
    ...over,
  } as ApiOrder;
}

function schedule(over: Partial<ApiSchedule> = {}): ApiSchedule {
  return { id: "sch-1", cadence: "0 * * * *", enabled: true, next_run_unix: 1_700_000_000, ...over } as ApiSchedule;
}

function trigger(over: Partial<FleetTrigger> = {}): FleetTrigger {
  return { mode: "cron", label: "0 3 * * *", needs: "the cron", ...over } as FleetTrigger;
}

function panel(props: Partial<React.ComponentProps<typeof AgentWiringPanel>> = {}) {
  const onAction = vi.fn();
  const onCreateMailboxWake = vi.fn();
  const onManage = vi.fn();
  const onFocusRun = vi.fn();
  const onChanged = vi.fn();
  render(
    <UIProvider>
      <AgentWiringPanel
      slug="ops"
      profile={profile()}
      orders={[]}
      schedules={[]}
      triggers={[]}
      messages={[]}
      escalations={[]}
      busy={false}
      onAction={onAction}
      onCreateMailboxWake={onCreateMailboxWake}
      onManage={onManage}
      onFocusRun={onFocusRun}
      onChanged={onChanged}
        {...props}
      />
    </UIProvider>,
  );
  return { onAction, onCreateMailboxWake, onManage, onFocusRun, onChanged };
}

/** Open a row's menu and return one of its items. */
function menuItem(of: string, item: string): HTMLElement {
  const trigger = screen.getByRole("button", { name: `Actions for ${of}`, hidden: true });
  if (trigger.getAttribute("aria-expanded") !== "true") {
    const other = screen.queryByRole("menu");
    if (other) fireEvent.keyDown(other, { key: "Escape" });
    fireEvent.keyDown(trigger, { key: "Enter" });
  }
  return screen.getByRole("menuitem", { name: item });
}

const SCHEDULE = "schedule wakes ops";

describe("the trigger band", () => {
  it("says how the agent runs when nothing triggers it", () => {
    panel();

    expect(screen.getByText("What wakes it")).toBeTruthy();
    expect(screen.getByText("Nothing by itself. It works when you or another agent asks.")).toBeTruthy();
  });

  it("says each trigger in words, with the raw one beside it", () => {
    panel({ triggers: [trigger({ label: "0 3 * * *" }), trigger({ mode: "event", label: "on task.failed" })] });

    expect(screen.getByText("0 3 * * *")).toBeTruthy();
    expect(screen.getByText("on task.failed")).toBeTruthy();
    expect(screen.queryByText("Nothing by itself. It works when you or another agent asks.")).toBeNull();
  });
});

describe("the mailbox wake subjects", () => {
  it("prints the three subjects, and arms the one with no binding", () => {
    const { onCreateMailboxWake } = panel({ orders: [order()] });

    // The order above binds the direct message, so that row names it and offers nothing.
    expect(screen.getByText(/Set up by “night watch”/).getAttribute("title")).toBe("board.dm.ops");
    expect(screen.queryByRole("button", { name: "Arm DM mailbox wake for ops" })).toBeNull();
    expect(screen.getAllByText("Does not wake it.").map((el) => el.getAttribute("title"))).toEqual([
      "board.help.ops",
      "board.broadcast",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Arm Broadcast mailbox wake for ops" }));

    expect(onCreateMailboxWake).toHaveBeenCalledWith("broadcast", "board.broadcast");
  });

  it("refuses the arm with the daemon's own reason when the agent is paused", () => {
    panel({ profile: profile({ enabled: false }) });

    const arm = screen.getByRole("button", { name: "Arm DM mailbox wake for ops" });
    expect(arm.hasAttribute("disabled")).toBe(true);
    expect(screen.getAllByText(/^Resume this agent before arming mailbox wake/).length).toBe(3);
  });

  it("hands the refusal to the owner the refusal names", () => {
    panel({
      profile: profile({ kind: "subagent", parent_agent: "lead" } as Partial<AgentProfile>),
    });

    expect(screen.getAllByText(/^Managed sub-agent; arm mailbox wake on lead/).length).toBe(3);
    expect(screen.getAllByRole("button", { name: "Open parent agent lead" }).length).toBe(3);
  });
});

describe("the upcoming runs", () => {
  it("draws nothing at all when no schedule binds the agent", () => {
    panel();

    expect(screen.queryByText("Schedules")).toBeNull();
  });

  it("runs, pauses and removes a binding with the daemon's own path", () => {
    const { onAction } = panel({ schedules: [schedule()] });

    expect(screen.getByText("Schedules")).toBeTruthy();
    fireEvent.click(menuItem(SCHEDULE, "Run now"));
    expect(onAction).toHaveBeenCalledWith("/api/schedule/run", { id: "sch-1" }, "ran sch-1");

    fireEvent.click(menuItem(SCHEDULE, "Pause"));
    expect(onAction).toHaveBeenCalledWith(
      "/api/schedule/enable",
      { id: "sch-1", enabled: "false" },
      "paused",
    );
  });

  it("asks before removing a binding, and says what will stop", () => {
    const { onAction } = panel({ schedules: [schedule()] });

    fireEvent.click(menuItem(SCHEDULE, "Remove"));

    const [path, params, success, opts] = onAction.mock.calls[0];
    expect(path).toBe("/api/schedule/remove");
    expect(params).toEqual({ id: "sch-1" });
    expect(success).toBe("removed sch-1");
    expect(opts.confirm.title).toBe("Remove this schedule?");
    expect(opts.confirm.confirmLabel).toBe("Remove");
    expect(opts.confirm.danger).toBe(true);
    expect(opts.confirm.message).toContain("will stop for good:");
    expect(opts.confirm.message).toContain("wakes ops, every hour");
  });

  it("shows the paused binding as paused, and offers to resume it", () => {
    const { onAction } = panel({ schedules: [schedule({ enabled: false })] });

    expect(screen.getByText("Paused")).toBeTruthy();
    fireEvent.click(menuItem(SCHEDULE, "Resume"));
    expect(onAction).toHaveBeenCalledWith(
      "/api/schedule/enable",
      { id: "sch-1", enabled: "true" },
      "resumed",
    );
  });
});

describe("the standing orders", () => {
  it("names the empty state instead of drawing nothing", () => {
    panel();

    expect(screen.getByText("Standing orders")).toBeTruthy();
    expect(screen.getByText(/^None\. A standing order/)).toBeTruthy();
  });

  it("fires, pauses and removes a binding through the shell", () => {
    const { onAction } = panel({ orders: [order()] });

    fireEvent.click(menuItem("standing order night watch", "Fire now"));
    expect(onAction).toHaveBeenCalledWith("/api/standing/fire", { id: "ord-1" }, "fired night watch");

    fireEvent.click(menuItem("standing order night watch", "Pause"));
    expect(onAction).toHaveBeenCalledWith(
      "/api/standing/enable",
      { id: "ord-1", enabled: "false" },
      "paused",
    );

    fireEvent.click(menuItem("standing order night watch", "Remove"));
    const [path, params, success, opts] = onAction.mock.calls[2];
    expect(path).toBe("/api/standing/remove");
    expect(params).toEqual({ id: "ord-1" });
    expect(success).toBe("removed night watch");
    expect(opts.confirm.message).toBe("night watch will stop waking ops.");
  });

  it("says an order's triggers in words, and keeps the daemon's own in the title", () => {
    panel({
      orders: [order({ triggers: [{ type: "event", subject: "board.dm.ops" }, { type: "schedule", schedule: "0 * * * *" }] } as Partial<ApiOrder>)],
    });

    expect(screen.getByTitle("board.dm.ops, 0 * * * *").textContent).toMatch(/every hour/i);
  });

  it("opens the firing history on demand, and closes it again", async () => {
    mocked.getJSON.mockResolvedValue({ events: [{ seq: 7, kind: "standing.fired", ts_unix_ms: 1_700_000_000_000 }] });
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("When it fired"));

    await waitFor(() => expect(mocked.getJSON).toHaveBeenCalledWith("/api/standing/why", { id: "ord-1" }));
    await waitFor(() => expect(screen.getByText("Fired")).toBeTruthy());
    expect(screen.getByText("Hide history")).toBeTruthy();

    fireEvent.click(screen.getByText("Hide history"));
    expect(screen.queryByText("Fired")).toBeNull();
  });

  it("says a probe found nothing rather than drawing an empty block", async () => {
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("When it fired"));

    await waitFor(() => expect(screen.getByText("It has not fired yet.")).toBeTruthy());
  });
});

describe("the two probes", () => {
  // A probe is a read with three states, and the states are the rule: reading,
  // failed, and empty. The rule is held here rather than in the probe file
  // because the probe has no surface of its own — it is drawn by the row that
  // opened it.
  it("says it is reading the history before the daemon answers", () => {
    mocked.getJSON.mockReturnValue(new Promise(() => {}));
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("When it fired"));

    expect(screen.getByText("Loading…")).toBeTruthy();
  });

  it("says the history could not be read, and repeats the daemon's own words", async () => {
    mocked.getJSON.mockRejectedValue(new Error("standing log unavailable"));
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("When it fired"));

    await waitFor(() => expect(screen.getByText("This order's history could not be read")).toBeTruthy());
    expect(screen.getByText("standing log unavailable")).toBeTruthy();
  });

  it("asks the dry run for four forecasts, by the schedule's own id", async () => {
    panel({ schedules: [schedule()] });

    await waitFor(() =>
      expect(mocked.getJSON).toHaveBeenCalledWith("/api/schedule/test", { id: "sch-1", count: "4" }),
    );
  });

  it("reads a forecast as unix SECONDS, not as milliseconds", async () => {
    mocked.getJSON.mockResolvedValue({ forecasts: [{ unix: 1_700_000_000 }] });
    panel({ schedules: [schedule({ next_run_unix: 1_700_000_000 })] });

    // The dry run answers in seconds and the schedule's own field is in
    // milliseconds, so the two would print the same wall clock only if the ×1000
    // were dropped; this asks for the converted one.
    await waitFor(() => expect(screen.getByTitle(fmtDateTime(1_700_000_000 * 1000))).toBeTruthy());
  });

  it("falls back to the schedule's own next run when the dry run is empty", async () => {
    mocked.getJSON.mockResolvedValue({ forecasts: [] });
    panel({ schedules: [schedule({ next_run_unix: 1_700_000_000 })] });

    // An empty forecast is not "nothing is scheduled": a binding that has not
    // fired yet still knows when it will. Both sides speak unix SECONDS — the
    // daemon's `next_run_unix` is seconds and `fleet.ts` is what multiplies by
    // 1000 when a surface wants milliseconds — so the row prints the same time
    // whether the dry run answered or not.
    await waitFor(() => expect(screen.getByTitle(fmtDateTime(1_700_000_000 * 1000))).toBeTruthy());
    expect(screen.queryByText("No next time.")).toBeNull();
  });

  it("says nothing could be forecast rather than turning a healthy row red", async () => {
    mocked.getJSON.mockRejectedValue(new Error("cron parser said no"));
    panel({ schedules: [schedule({ next_run_unix: undefined })] });

    await waitFor(() => expect(screen.getByText("No next time.")).toBeTruthy());
    expect(screen.queryByText("cron parser said no")).toBeNull();
  });
});

describe("the hand-offs and the busy flag", () => {
  it("sends the operator to the Standing page", () => {
    const { onManage } = panel();

    fireEvent.click(screen.getByRole("button", { name: /Manage standing orders/ }));

    expect(onManage).toHaveBeenCalledWith("standing");
  });

  it("locks every write while the shell is writing", () => {
    panel({ busy: true, orders: [order()], schedules: [schedule()] });

    expect(menuItem(SCHEDULE, "Run now").getAttribute("aria-disabled")).toBe("true");
    expect(menuItem(SCHEDULE, "Remove").getAttribute("aria-disabled")).toBe("true");
    expect(menuItem("standing order night watch", "Remove").getAttribute("aria-disabled")).toBe("true");
    expect(menuItem("standing order night watch", "Fire now").getAttribute("aria-disabled")).toBe("true");
  });
});
