// @vitest-environment jsdom
// The Overview panel — what it answers, and the two controls it no longer nests.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7d is the second panel that moves up out of `features/`, and it moves
// with TWO debts to pay, so "does the panel still print the budget" is only half
// the question:
//
//   1. the escalation strip and the repair strip each nested a `role="button"`
//      span inside a `<button>` — the second destination was unreachable once
//      the first took the activation. The tests below ask the DOM whether the
//      two are siblings now, and whether each one still goes where it went.
//   2. the spend-against-ceiling rule came from `BudgetBar` in the feature, and
//      it must survive the move EXACTLY: a ceiling of zero is "uncapped", a bar
//      is clamped at 100%, and over the ceiling the number goes red.
//
// The lifecycle fold is deliberately NOT tested here: it is the caller's, and
// the shell test (`src/v2agentdetail.test.tsx`) pins that the panel renders
// whatever it was handed.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

import { AgentOverviewPanel } from "@/components/v2/fleet/agent-overview-panel";
import { type AgentProfile } from "@/lib/agentshared";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const PROFILE: AgentProfile = { id: "01", slug: "ops", enabled: true, soul: "Operate.", model: "gpt-5" };

/** A healthy, quiet agent: the baseline every test moves one fact away from. */
const HEALTH = { state: "healthy", label: "healthy", detail: "all reads answered" } as const;
const REPAIR = { state: "idle", label: "idle", detail: "nothing to repair" } as const;
const NO_ESCALATION = { openCount: 0, ackedCount: 0, doctorOpenCount: 0, delegatedOpenCount: 0 };

function task(over: Partial<React.ComponentProps<typeof AgentOverviewPanel>["tasks"][number]> = {}) {
  return {
    id: "t1",
    title: "take ownership of m1",
    scope: "total" as const,
    status: "todo" as const,
    source: "escalation" as const,
    ...over,
  };
}

function panel(props: Partial<React.ComponentProps<typeof AgentOverviewPanel>> = {}) {
  return render(
    <AgentOverviewPanel
      slug="ops"
      profile={PROFILE}
      triggers={[]}
      health={HEALTH}
      repair={REPAIR}
      repairStatus={null}
      escalation={NO_ESCALATION}
      tasks={[]}
      todaySpentMc={0}
      onManage={() => {}}
      onView={() => {}}
      onFocusRun={() => {}}
      {...props}
    />,
  );
}

describe("the Overview panel's failure headline", () => {
  it("jumps to the run's row on Activity, and to the tab with it", () => {
    const onView = vi.fn();
    const onFocusRun = vi.fn();
    panel({
      fail: { correlation_id: "run-bad", status: "model exploded", started_unix_ms: 1_700_000_000_000 },
      onView,
      onFocusRun,
    });

    expect(screen.getByText("Most recent failure")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Most recent failure/ }));

    // Two calls, one intent: the tab opens AND the run is the row it opens on.
    expect(onFocusRun).toHaveBeenCalledWith("run-bad");
    expect(onView).toHaveBeenCalledWith("activity");
  });

  it("names the run, refuses to print a paragraph, and says when it ran", () => {
    const id = "c".repeat(60);
    panel({ fail: { correlation_id: id, status: "boom", started_unix_ms: 1_700_000_000_000 } });

    // Forty-eight characters and an ellipsis: a correlation id is not a title.
    expect(screen.getByText(new RegExp(`^${"c".repeat(47)}… · `))).toBeTruthy();
    // The whole status is still the row's title, so clipping loses nothing.
    expect(screen.getByTitle("boom")).toBeTruthy();
  });

  it("says 'run' and a dash for a failure the daemon left unnamed", () => {
    panel({ fail: { status: "boom" } });

    // A headline that vanished because the id was blank would report a failure
    // as no failure.
    expect(screen.getByText("run · —")).toBeTruthy();
  });

  it("surfaces an unhealthy agent with no failed run, and opens Diagnostics", () => {
    const onView = vi.fn();
    panel({
      health: { state: "degraded", label: "degraded", detail: "two config issues" },
      onView,
    });

    expect(screen.getByText("degraded")).toBeTruthy();
    expect(screen.getByText("two config issues")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /degraded/ }));
    expect(onView).toHaveBeenCalledWith("diag");
  });

  it("prints one headline, never two", () => {
    // A failed run IS the story; the health word under it would be the same news
    // twice, so the failure wins and the health strip stays out of the DOM.
    panel({
      fail: { correlation_id: "run-bad", status: "boom" },
      health: { state: "degraded", label: "degraded", detail: "two config issues" },
    });

    expect(screen.getByText("Most recent failure")).toBeTruthy();
    expect(screen.queryByText("two config issues")).toBeNull();
  });

  it("draws nothing for a healthy agent and nothing for a graveyard", () => {
    panel();
    expect(screen.queryByText("Most recent failure")).toBeNull();
    expect(screen.queryByRole("button", { name: /degraded/ })).toBeNull();
    cleanup();

    // "Retired" is not an alarm — retirement is the operator's own decision, and
    // the graveyard band at the top of this panel already says so.
    panel({ health: { state: "retired", label: "retired", detail: "in the graveyard" } });
    expect(screen.queryByText("in the graveyard")).toBeNull();
  });
});

describe("the Overview panel's trigger band", () => {
  it("prints one chip per trigger, and the daemon's own label in each", () => {
    panel({
      triggers: [
        { mode: "cron", label: "0 3 * * *", needs: "every night at 03:00" },
        { mode: "event", label: "dm:ops", needs: "a direct message from ops" },
      ],
    });

    expect(screen.getByText("How does this run?")).toBeTruthy();
    expect(screen.getByText("0 3 * * *")).toBeTruthy();
    expect(screen.getByText("dm:ops")).toBeTruthy();
    // The mode is the chip's title, so a clipped label still says what woke it.
    expect(screen.getByTitle("cron · 0 3 * * *")).toBeTruthy();
  });

  it("says an agent with no triggers runs only when something calls it", () => {
    panel();

    expect(
      screen.getByText("manual / delegated only — runs when you or another agent calls it"),
    ).toBeTruthy();
  });
});

describe("the Overview panel's budgets", () => {
  it("says 'uncapped' and draws no bar when the agent has no ceiling", () => {
    const { container } = panel({ todaySpentMc: 1_500_000_000 });

    expect(screen.getByText("today's spend")).toBeTruthy();
    expect(screen.getByText(/^\$1\.5000 uncapped$/)).toBeTruthy();
    expect(container.querySelector("[style]")).toBeNull();
  });

  it("draws the spend against the ceiling, and names both", () => {
    panel({
      todaySpentMc: 1_500_000_000,
      profile: { ...PROFILE, max_daily_mc: 3_000_000_000, max_cost_mc: 500_000_000 },
    });

    expect(screen.getByText("$1.5000 / $3.0000")).toBeTruthy();
    // The per-run ceiling measures a run, not today — its spend is zero, so the
    // row reads as the ceiling alone and not as a phantom overspend.
    expect(screen.getByText("$0.0000 / $0.5000")).toBeTruthy();
  });

  it("paints an overspend red and clamps the bar at its own track", () => {
    const { container } = panel({
      todaySpentMc: 9_000_000_000,
      profile: { ...PROFILE, max_daily_mc: 3_000_000_000 },
    });

    const figure = screen.getByText("$9.0000 / $3.0000");
    expect(figure.className).toContain("text-status-bad");
    // 300% of the ceiling still fills 100% of the track: a bar that painted
    // past its own track would report a spend the meter cannot show.
    const fill = container.querySelector<HTMLElement>("[style]");
    expect(fill?.style.width).toBe("100%");
    expect(fill?.className).toContain("bg-status-bad");
  });

  it("treats a ceiling of zero as no ceiling", () => {
    // A stored zero is the daemon's way of saying "unset", not "spend nothing";
    // the legacy meter read it the same way and this one must too.
    const { container } = panel({
      todaySpentMc: 1_500_000_000,
      profile: { ...PROFILE, max_daily_mc: 0 },
    });

    expect(screen.getByText(/^\$1\.5000 uncapped$/)).toBeTruthy();
    expect(container.querySelector("[style]")).toBeNull();
  });
});

describe("the Overview panel's attention strips", () => {
  it("makes the two destinations siblings, never one inside the other", () => {
    // THE DEBT THIS SLICE PAYS. The legacy strip was:
    //   <button onClick=wiring> … <span role="button" tabIndex={0} onClick=incident> …
    // so the incident link lived inside another control's activation area.
    panel({
      escalation: { ...NO_ESCALATION, openCount: 2, latest: { source_agent: "guardian", incident_id: "inc-1" } },
    });

    const headline = screen.getByRole("button", { name: /Escalation queue/ });
    const link = screen.getByRole("button", { name: "latest for guardian" });

    expect(headline.contains(link)).toBe(false);
    expect(link.contains(headline)).toBe(false);
    // The link is its own control, not a role bolted onto a span inside another.
    expect(link.closest("button")).toBe(link);
    expect(link.tagName).toBe("BUTTON");
  });

  it("sends the headline to Wiring and the link to the incident", () => {
    const onView = vi.fn();
    panel({
      escalation: { ...NO_ESCALATION, openCount: 2, latest: { source_agent: "guardian", incident_id: "inc-1" } },
      onView,
    });

    fireEvent.click(screen.getByRole("button", { name: "latest for guardian" }));
    // Opening the incident is NOT a tab change: the operator keeps the panel
    // they were reading.
    expect(window.location.hash).toBe("#incident/inc-1");
    expect(onView).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Escalation queue/ }));
    expect(onView).toHaveBeenCalledWith("wiring");
  });

  it("opens the ROOT incident when a repair came from a chain", () => {
    panel({
      repair: { state: "failed", label: "failed", detail: "gave up after three" },
      repairStatus: {
        inflight_count: 0,
        latest: { root_incident_id: "root-1", incident_id: "inc-1", chain_depth: 0 },
      } as never,
    });

    const link = screen.getByRole("button", { name: /hop 0/ });
    expect(link.textContent).toContain("hop 0");
    fireEvent.click(link);
    // The root is the story; the leaf is where it surfaced.
    expect(window.location.hash).toBe("#incident/root-1");
  });

  it("counts the escalations and says plural or singular", () => {
    const { unmount } = panel({ escalation: { ...NO_ESCALATION, openCount: 2 } });
    expect(screen.getByText("2 open escalations waiting for this agent")).toBeTruthy();
    expect(screen.getByText("2 open")).toBeTruthy();
    unmount();

    panel({ escalation: { ...NO_ESCALATION, openCount: 1 } });
    expect(screen.getByText("1 open escalation waiting for this agent")).toBeTruthy();
  });

  it("draws no strip at all when nothing is owed and nothing failed", () => {
    panel();

    expect(screen.queryByText("Escalation queue")).toBeNull();
    expect(screen.queryByText("Auto-repair")).toBeNull();
  });

  it("draws the repair strip while a repair is queued or in flight", () => {
    const { unmount } = panel({ repair: { state: "queued", label: "queued", detail: "waiting for a slot" } });
    expect(screen.getByText("Auto-repair")).toBeTruthy();
    expect(screen.getByText("waiting for a slot")).toBeTruthy();
    unmount();

    // An idle repair with a run in flight is still news — and the badge says how
    // many, which is the number the operator acts on.
    panel({
      repairStatus: { inflight_count: 3, latest: null } as never,
    });
    expect(screen.getByText("3 inflight")).toBeTruthy();
  });
});

describe("the Overview panel's operational queue", () => {
  it("prints the queue with a counted summary and each task's own tone", () => {
    panel({
      tasks: [
        task({ id: "t1", title: "take ownership of m1", status: "doing" }),
        task({ id: "t2", title: "acknowledge m2", status: "blocked" }),
      ],
    });

    expect(screen.getByText("active responsibilities")).toBeTruthy();
    expect(screen.getByText("operational queue")).toBeTruthy();
    // The summary is `lib/agentdetailtasks.ts`'s, in the order that rule prints.
    expect(screen.getByText("1 doing · 1 blocked")).toBeTruthy();
    expect(screen.getByText("take ownership of m1")).toBeTruthy();
    expect(screen.getByText("doing")).toBeTruthy();
    expect(screen.getByText("blocked")).toBeTruthy();
    // The TONE, not only the word: `blocked` is the row an operator is looking
    // for, and a queue that printed every status in one colour would say so
    // without saying anything.
    expect(screen.getByText("blocked").className).toContain("status-bad");
    expect(screen.getByText("doing").className).toContain("accent");
  });

  it("prints the queue read-only — working a task belongs to the Mind board", () => {
    panel({ tasks: [task({ status: "doing" })] });

    const list = screen.getByRole("list");
    expect(within(list).queryAllByRole("button")).toEqual([]);
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });

  it("draws no queue when the agent owes nothing", () => {
    panel();

    expect(screen.queryByText("active responsibilities")).toBeNull();
    expect(screen.queryByText("operational queue")).toBeNull();
  });
});

describe("the Overview panel's identity card", () => {
  it("prints every stored fact exactly once", () => {
    panel({
      profile: {
        ...PROFILE,
        fallbacks: ["gpt-4.1", "gpt-4o"],
        task_type: "ops",
        trust_ceiling: "L2",
        memory_scope: "shared",
        workdir: "/srv/ops",
      },
    });

    for (const label of [
      "model",
      "fallbacks",
      "task type",
      "lifecycle",
      "call policy",
      "trust ceiling",
      "memory scope",
      "workdir",
    ]) {
      expect(screen.getByText(label), label).toBeTruthy();
    }
    expect(screen.getByText("gpt-5")).toBeTruthy();
    // In ORDER: a fallback chain is a ladder, and the first rung runs first.
    expect(screen.getByText("gpt-4.1 → gpt-4o")).toBeTruthy();
    expect(screen.getByText("ops")).toBeTruthy();
    expect(screen.getByText("L2")).toBeTruthy();
    expect(screen.getByText("shared")).toBeTruthy();
    expect(screen.getByText("/srv/ops")).toBeTruthy();
  });

  it("says a missing model is the routing default, not nothing", () => {
    panel({ profile: { ...PROFILE, model: undefined } });

    expect(screen.getByText("(routing default)")).toBeTruthy();
  });

  it("leaves out the rows the daemon did not answer", () => {
    panel();

    // No workdir, no task type, no fallbacks: three rows that would be noise.
    expect(screen.queryByText("workdir")).toBeNull();
    expect(screen.queryByText("task type")).toBeNull();
    expect(screen.queryByText("fallbacks")).toBeNull();
  });

  it("fills the memory scope from the slug when the profile leaves it blank", () => {
    panel();

    // `agentScope`'s rule: a blank memory_scope writes to the agent's own slug.
    expect(screen.getByText("memory scope")).toBeTruthy();
    expect(screen.getByText("ops", { selector: ".font-mono" })).toBeTruthy();
  });

  it("defaults the trust ceiling to L4 rather than to an empty row", () => {
    panel();

    expect(screen.getByText("L4")).toBeTruthy();
  });

  it("says a retired identity is in the graveyard, and why", () => {
    panel({
      profile: {
        ...PROFILE,
        retired: true,
        retired_ms: 1_700_000_000_000,
        retired_reason: "the operator retired it",
      },
      health: { state: "retired", label: "retired", detail: "" },
    });

    // Two lifecycle words on purpose: the graveyard band's heading and the
    // identity card's own row. One is the state, the other is the contract.
    expect(screen.getAllByText("lifecycle")).toHaveLength(2);
    expect(screen.getByText(/This identity is in the graveyard since /)).toBeTruthy();
    expect(screen.getByText("Reason: the operator retired it")).toBeTruthy();
  });
});

describe("the Overview panel's hand-offs", () => {
  it("hands the roster the manage action", () => {
    const onManage = vi.fn();
    panel({ onManage });

    fireEvent.click(screen.getByRole("button", { name: /Manage in Roster/ }));
    expect(onManage).toHaveBeenCalledWith("roster");
  });

  it("draws the lifecycle fold it was handed, and nothing when it was handed none", () => {
    const { unmount } = panel({ lifecycle: <p>the last fold</p> });
    expect(screen.getByText("the last fold")).toBeTruthy();
    unmount();

    panel();
    expect(screen.queryByText("the last fold")).toBeNull();
  });

  it("imports no feature, so R2 holds without an allowance", () => {
    const src = readFileSync("src/components/v2/fleet/agent-overview-panel.tsx", "utf8");
    expect(src).not.toContain("@/features/");
  });
});
