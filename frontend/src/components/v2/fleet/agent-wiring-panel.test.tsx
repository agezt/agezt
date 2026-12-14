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

import { UIProvider } from "@/components/ui/feedback";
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

describe("the trigger band", () => {
  it("says how the agent runs when nothing triggers it", () => {
    panel();

    expect(screen.getByText("how this agent is triggered")).toBeTruthy();
    expect(screen.getByText("No automatic triggers — runs manually or via delegation.")).toBeTruthy();
  });

  it("draws one chip per trigger instead of the sentence", () => {
    panel({ triggers: [trigger({ label: "0 3 * * *" }), trigger({ mode: "event", label: "on task.failed" })] });

    expect(screen.getByText("0 3 * * *")).toBeTruthy();
    expect(screen.getByText("on task.failed")).toBeTruthy();
    expect(screen.queryByText("No automatic triggers — runs manually or via delegation.")).toBeNull();
  });
});

describe("the mailbox wake subjects", () => {
  it("prints the three subjects, and arms the one with no binding", () => {
    const { onCreateMailboxWake } = panel({ orders: [order()] });

    // The dm subject is bound by the standing order above, so its row is armed
    // and offers nothing — its subject is therefore named TWICE, once by the row
    // and once by the binding's trigger, which is what "bound" means here. The
    // other two are idle and offer the arm.
    expect(screen.getAllByText("board.dm.ops").length).toBe(2);
    expect(screen.getByText("board.help.ops")).toBeTruthy();
    expect(screen.getByText("board.broadcast")).toBeTruthy();
    // Both the bound subject row and the binding itself wear the word.
    expect(screen.getAllByText("armed").length).toBe(2);
    expect(screen.getAllByText("idle").length).toBe(2);

    fireEvent.click(screen.getByRole("button", { name: "Arm Broadcast mailbox wake for ops" }));

    expect(onCreateMailboxWake).toHaveBeenCalledWith("broadcast", "board.broadcast");
  });

  it("refuses the arm with the daemon's own reason when the agent is paused", () => {
    panel({ profile: profile({ enabled: false }) });

    const arm = screen.getByRole("button", { name: "Arm DM mailbox wake for ops" });
    expect(arm.hasAttribute("disabled")).toBe(true);
    expect(screen.getAllByText("resume this agent before arming mailbox wake").length).toBe(3);
  });

  it("hands the refusal to the owner the refusal names", () => {
    panel({
      profile: profile({ kind: "subagent", parent_agent: "lead" } as Partial<AgentProfile>),
    });

    expect(screen.getAllByText("managed sub-agent; arm mailbox wake on lead").length).toBe(3);
    expect(screen.getAllByRole("button", { name: "Open parent agent lead" }).length).toBe(3);
  });
});

describe("the upcoming runs", () => {
  it("draws nothing at all when no schedule binds the agent", () => {
    panel();

    expect(screen.queryByText("upcoming runs")).toBeNull();
  });

  it("runs, pauses and removes a binding with the daemon's own path", () => {
    const { onAction } = panel({ schedules: [schedule()] });

    expect(screen.getByText("upcoming runs")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run schedule sch-1" }));
    expect(onAction).toHaveBeenCalledWith("/api/schedule/run", { id: "sch-1" }, "ran sch-1");

    fireEvent.click(screen.getByRole("button", { name: "Pause schedule sch-1" }));
    expect(onAction).toHaveBeenCalledWith(
      "/api/schedule/enable",
      { id: "sch-1", enabled: "false" },
      "paused",
    );
  });

  it("asks before removing a binding, and says what will stop", () => {
    const { onAction } = panel({ schedules: [schedule()] });

    fireEvent.click(screen.getByRole("button", { name: "Remove schedule sch-1" }));

    const [path, params, success, opts] = onAction.mock.calls[0];
    expect(path).toBe("/api/schedule/remove");
    expect(params).toEqual({ id: "sch-1" });
    expect(success).toBe("removed sch-1");
    expect(opts.confirm.title).toBe("Remove this schedule binding?");
    expect(opts.confirm.confirmLabel).toBe("Remove");
    expect(opts.confirm.danger).toBe(true);
    expect(opts.confirm.message).toContain("will stop:");
    expect(opts.confirm.message).toContain("sch-1");
  });

  it("shows the paused binding as paused, and offers to resume it", () => {
    const { onAction } = panel({ schedules: [schedule({ enabled: false })] });

    expect(screen.getByText("paused")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Resume schedule sch-1" }));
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

    expect(screen.getByText("standing orders firing this agent")).toBeTruthy();
    expect(screen.getByText("No standing orders bind this agent")).toBeTruthy();
  });

  it("fires, pauses and removes a binding through the shell", () => {
    const { onAction } = panel({ orders: [order()] });

    fireEvent.click(screen.getByTitle("Fire now"));
    expect(onAction).toHaveBeenCalledWith("/api/standing/fire", { id: "ord-1" }, "fired night watch");

    fireEvent.click(screen.getByTitle("Pause"));
    expect(onAction).toHaveBeenCalledWith(
      "/api/standing/enable",
      { id: "ord-1", enabled: "false" },
      "paused",
    );

    fireEvent.click(screen.getByRole("button", { name: "Remove standing order ord-1" }));
    const [path, params, success, opts] = onAction.mock.calls[2];
    expect(path).toBe("/api/standing/remove");
    expect(params).toEqual({ id: "ord-1" });
    expect(success).toBe("removed night watch");
    expect(opts.confirm.message).toBe("night watch will stop waking ops.");
  });

  it("prints the binding's triggers as the words the daemon gave them", () => {
    panel({
      orders: [order({ triggers: [{ type: "event", subject: "board.dm.ops" }, { type: "schedule", schedule: "0 * * * *" }] } as Partial<ApiOrder>)],
    });

    // The event subject is also a mailbox row, so it is named twice: the binding
    // and the row that says which wake subject it watches.
    expect(screen.getAllByText("board.dm.ops").length).toBe(2);
    expect(screen.getByText("0 * * * *")).toBeTruthy();
  });

  it("opens the firing history on demand, and closes it again", async () => {
    mocked.getJSON.mockResolvedValue({ events: [{ seq: 7, kind: "standing.fired", ts_unix_ms: 1_700_000_000_000 }] });
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("firing history"));

    await waitFor(() => expect(mocked.getJSON).toHaveBeenCalledWith("/api/standing/why", { id: "ord-1" }));
    await waitFor(() => expect(screen.getByText("fired")).toBeTruthy());
    expect(screen.getByText("hide history")).toBeTruthy();

    fireEvent.click(screen.getByText("hide history"));
    expect(screen.queryByText("fired")).toBeNull();
  });

  it("says a probe found nothing rather than drawing an empty block", async () => {
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("firing history"));

    await waitFor(() => expect(screen.getByText("no history yet")).toBeTruthy());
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

    fireEvent.click(screen.getByText("firing history"));

    expect(screen.getByText("reading…")).toBeTruthy();
  });

  it("says the history could not be read, and repeats the daemon's own words", async () => {
    mocked.getJSON.mockRejectedValue(new Error("standing log unavailable"));
    panel({ orders: [order()] });

    fireEvent.click(screen.getByText("firing history"));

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
    await waitFor(() => expect(screen.getByText(fmtDateTime(1_700_000_000 * 1000))).toBeTruthy());
  });

  it("falls back to the schedule's own next run when the dry run is empty", async () => {
    mocked.getJSON.mockResolvedValue({ forecasts: [] });
    panel({ schedules: [schedule({ next_run_unix: 1_700_000_000 })] });

    // An empty forecast is not "nothing is scheduled": a binding that has not
    // fired yet still knows when it will. Both sides speak unix SECONDS — the
    // daemon's `next_run_unix` is seconds and `fleet.ts` is what multiplies by
    // 1000 when a surface wants milliseconds — so the row prints the same time
    // whether the dry run answered or not.
    await waitFor(() => expect(screen.getByText(fmtDateTime(1_700_000_000 * 1000))).toBeTruthy());
    expect(screen.queryByText("no upcoming runs")).toBeNull();
  });

  it("says nothing could be forecast rather than turning a healthy row red", async () => {
    mocked.getJSON.mockRejectedValue(new Error("cron parser said no"));
    panel({ schedules: [schedule({ next_run_unix: undefined })] });

    await waitFor(() => expect(screen.getByText("no upcoming runs")).toBeTruthy());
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

    expect(screen.getByRole("button", { name: "Run schedule sch-1" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Remove schedule sch-1" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Remove standing order ord-1" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByTitle("Fire now").hasAttribute("disabled")).toBe(true);
  });
});
