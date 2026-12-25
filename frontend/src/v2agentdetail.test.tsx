// @vitest-environment jsdom
// The AgentDetail SHELL, drawn on its own.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7b moved the shell — the identity header, the glance layer, the model
// card, the Now panel, the six-tab strip, the fifteen reads and the writes —
// into `components/v2/fleet/agent-detail.tsx` + `use-agent-detail.ts`. The
// surface's own tests (`features/agents/components/AgentDetail.test.tsx`) still
// render the real surface through the adapter, so they cover the shell AND the
// panels together. What they cannot answer is what the shell promises on its
// own: that the strip is a real tab strip, that a badge is the fold and not a
// decoration, and that the panels are a SLOT — which is the contract the next
// six slices (7c…7h) each replace one piece of.
//
// THE ACCESSIBILITY DEBT THIS FILE PINS
//
// The legacy strip was a `role="tablist"` whose children were plain buttons
// carrying `aria-pressed`: no `role="tab"`, no `role="tabpanel"`, no arrow
// keys, no roving focus, and nothing pairing a trigger with the panel it
// opened. A test that only asked "are the six labels there" would have passed
// against that strip too — so the tests below ask for the pairing, the
// selection state and the keyboard.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { ReactNode } from "react";
// The live nudge delivers the app's OWN event shape — `AgentEvent`, the
// browser's view of the daemon's journal row, whose members are already taken
// from that row. The mock below must hand the shell the shape the provider
// really delivers; a hand-written copy here would be a SECOND contract, which
// is what `app/api/viewrows.ratchet.test.ts` exists to refuse.
import type { AgentEvent } from "@/app/events";

const { getJSON, postJSON, postAction, toast, confirm, openAgent, subscribers } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  openAgent: vi.fn(),
  // The live nudge: the shell subscribes to the event bus, and a test fires an
  // event into the subscriber it registered.
  subscribers: [] as Array<(e: AgentEvent) => void>,
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));
vi.mock("@/app/events", () => {
  const subscribe = (fn: (e: AgentEvent) => void) => {
    subscribers.push(fn);
    return () => {};
  };
  return { useEvents: () => ({ events: [], connected: true, subscribe }) };
});
vi.mock("@/components/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: (...a: unknown[]) => confirm(...a) }),
}));
vi.mock("@/lib/agentnav", () => ({ openAgent: (...a: unknown[]) => openAgent(...a) }));

import { AgentDetailShellV2, type AgentDetailPanelContext } from "@/components/v2/fleet/agent-detail";

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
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

afterEach(cleanup);

const PROFILE = { id: "01", slug: "ops", enabled: true, soul: "Operate.", model: "gpt-5" };

/** The daemon, answering the fifteen reads the shell makes. */
function daemon(over: Record<string, unknown> = {}) {
  return (path: string) => {
    if (path in over) return Promise.resolve(over[path]);
    if (path === "/api/memory") return Promise.resolve({ records: [] });
    if (path === "/api/skills") return Promise.resolve({ skills: [] });
    if (path === "/api/policy_log") return Promise.resolve({ decisions: [] });
    if (path === "/api/tool_log") return Promise.resolve({ invocations: [] });
    if (path === "/api/approvals_log") return Promise.resolve({ approvals: [] });
    if (path === "/api/policy") return Promise.resolve({});
    if (path === "/api/edict_show") return Promise.resolve({ levels: {} });
    if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
    if (path === "/api/agents/permissions") return Promise.resolve({});
    if (path === "/api/board") return Promise.resolve({ messages: [] });
    if (path === "/api/routing") return Promise.resolve({ chains: {} });
    if (path === "/api/provider_log") return Promise.resolve({ events: [] });
    if (path === "/api/reaper/scan") return Promise.resolve({});
    if (path === "/api/agents/repair_status") return Promise.resolve({});
    if (path === "/api/agents/escalations") return Promise.resolve({ escalations: [] });
    if (path === "/api/catalog") return Promise.resolve({ providers: [] });
    if (path === "/api/chains") return Promise.resolve({ chains: {} });
    return Promise.resolve({});
  };
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  openAgent.mockReset();
  subscribers.length = 0;
  getJSON.mockImplementation(daemon());
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  confirm.mockResolvedValue(true);
});

/**
 * A probe in the LAST caller-drawn slot.
 *
 * V2-3e-7c…7g closed one panel slot per slice and V2-3e-7h closed the sixth and
 * last (`activity`), so the shell no longer has a `renderPanel` slot at all:
 * every tab is the shell's own panel now. The lifecycle fold is the one slot
 * the caller still draws (`renderLifecycle`), and it is built from the SAME
 * `ctx` the panels are handed — so a test that needs to PRINT a fold the shell
 * made, or to ask for one of the shell's writes, does it through that slot.
 */
function foldPanel(pick: (c: AgentDetailPanelContext) => unknown) {
  return (c: AgentDetailPanelContext): ReactNode => (
    <p data-testid="fold">{JSON.stringify(pick(c))}</p>
  );
}

/** The lifecycle probe with one control per write, so a write the shell owns can be asked for. */
function buttonsPanel(buttons: Array<[string, (c: AgentDetailPanelContext) => void]>) {
  return (c: AgentDetailPanelContext): ReactNode => (
    <>
      {buttons.map(([label, run]) => (
        <button key={label} type="button" onClick={() => run(c)}>
          {label}
        </button>
      ))}
    </>
  );
}

/** Choose one entry of the header's menu. */
function headerMenu(name = "ops") {
  fireEvent.keyDown(screen.getByRole("button", { name: `Actions for ${name}` }), { key: "Enter" });
}

/** One tab of the OUTER strip — the inner panels have their own tablists. */
function outerTab(name: RegExp | string) {
  return within(screen.getByRole("tablist", { name: "ops detail sections" })).getByRole("tab", {
    name,
  });
}

function shell(props: Partial<React.ComponentProps<typeof AgentDetailShellV2>> = {}) {
  return render(
    <AgentDetailShellV2
      slug="ops"
      profile={PROFILE}
      runs={[]}
      orders={[]}
      triggers={[]}
      state="manual"
      schedules={[]}
      onClose={() => {}}
      onManage={() => {}}
      {...props}
    />,
  );
}

describe("the AgentDetail shell's tab strip", () => {
  it("is six real tabs, and the open panel is announced as one", () => {
    shell();

    const tablist = screen.getByRole("tablist", { name: "ops detail sections" });
    const tabs = within(tablist).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual([
      "Overview",
      "Activity",
      "Wiring",
      "Mind",
      "Model",
      "Diagnostics",
    ]);
    // The debt: the old strip's children were buttons carrying aria-pressed, so
    // nothing in the accessibility tree said "this is a tab".
    expect(within(tablist).queryByRole("button")).toBeNull();
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
    // And the panel under it is a tabpanel, wired to the trigger that opened it.
    const panel = screen.getByRole("tabpanel");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0].id);
    expect(tabs[0].getAttribute("aria-controls")).toBe(panel.id);
  });

  it("moves the selection with the arrow keys, not only with a click", async () => {
    shell();

    const tablist = screen.getByRole("tablist", { name: "ops detail sections" });
    const tabs = within(tablist).getAllByRole("tab");
    // Radix moves the roving focus on the next tick, and an automatically
    // activated tab is selected by that focus — so the answer is asynchronous.
    fireEvent.keyDown(tabs[0], { key: "ArrowRight" });

    await waitFor(() =>
      expect(within(tablist).getAllByRole("tab")[1].getAttribute("aria-selected")).toBe("true"),
    );
    // The Activity panel — the shell's own since V2-3e-7h — is what opened.
    expect(screen.getByRole("tablist", { name: "Activity views" })).toBeTruthy();
  });

  it("draws only the open panel — the other five are not in the DOM", () => {
    shell();

    expect(screen.getByText("What wakes it")).toBeTruthy();
    // The inner Activity strip belongs to the Activity panel, so it is absent
    // while another tab is open.
    expect(screen.queryByRole("tablist", { name: "Activity views" })).toBeNull();

    fireEvent.mouseDown(outerTab(/Activity/));
    expect(screen.getByRole("tablist", { name: "Activity views" })).toBeTruthy();
    // And the Overview panel went with the tab that owned it.
    expect(screen.queryByText("What wakes it")).toBeNull();
  });

  it("draws the Overview panel itself, and never asks the caller for that slot", () => {
    // V2-3e-7d closed this slot. What IS there is the panel this file imports —
    // a shell that still asked the caller would draw the legacy panel twice.
    shell();

    expect(screen.getByText("What wakes it")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "About it" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "What it may spend" })).toBeTruthy();
    expect(screen.queryByTestId("panel")).toBeNull();
    // V2-3e-7e closed `mind`, 7f `wiring`, 7g `diag` and 7h `activity` after it,
    // so the slot the hand-off used to prove is gone: the shell draws every one
    // of the six tabs itself.
    fireEvent.mouseDown(outerTab(/Activity/));
    expect(screen.getByRole("tablist", { name: "Activity views" })).toBeTruthy();
    expect(screen.queryByTestId("panel")).toBeNull();
  });

  it("draws the Mind panel itself, and never asks the caller for that slot", () => {
    // V2-3e-7e closed this slot. What IS there is the panel this file imports:
    // the soul, the durable tasklist and the four facets the tab has always had.
    shell();

    fireEvent.mouseDown(outerTab(/Mind/));

    expect(screen.queryByTestId("panel")).toBeNull();
    expect(screen.getByLabelText("Mind facets")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Soul/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Memory/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Skills/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Files/ })).toBeTruthy();
  });

  it("draws the Wiring panel itself, and never asks the caller for that slot", () => {
    // V2-3e-7f closed this slot. What IS there is the panel this file imports:
    // the trigger band, the mailbox wake subjects and the mailbox composer the
    // tab has always had.
    shell();

    fireEvent.mouseDown(outerTab(/Wiring/));

    expect(screen.queryByTestId("panel")).toBeNull();
    expect(screen.getByText("What wakes it")).toBeTruthy();
    // The mailbox half is mounted with the tab: with no messages read it says so
    // rather than drawing an empty list, and with messages it draws the composer.
    expect(screen.getByText(/Loading the mailbox…|No messages yet/)).toBeTruthy();
  });

  it("draws the Diagnostics panel itself, and never asks the caller for that slot", () => {
    // V2-3e-7g closed this slot. What IS there is the panel this file imports:
    // the capability control, the calm health line and the self-repair workbench
    // it still borrows from `components/AgentRepair.tsx`.
    shell();

    fireEvent.mouseDown(outerTab(/Diagnostics/));

    expect(screen.queryByTestId("panel")).toBeNull();
    expect(screen.getByText("What it may do")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(screen.getByText("How repairs went, and who can wake it")).toBeTruthy();
  });

  it("draws the Activity panel itself, and never asks the caller for that slot", async () => {
    // V2-3e-7h closed the LAST slot. What IS there is the panel this file
    // imports — the one the legacy `AgentActivity.tsx` drew, with the summary
    // band, the three views and the focused-run panel — and the legacy Roster
    // page renders that same file.
    shell();

    fireEvent.mouseDown(outerTab(/Activity/));

    expect(screen.queryByTestId("panel")).toBeNull();
    const strip = within(screen.getByRole("tablist", { name: "Activity views" }));
    expect(strip.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Activity",
      "Runs",
      "Logs",
    ]);
    expect(strip.getByRole("tab", { name: /Activity/ }).getAttribute("aria-selected")).toBe("true");
    // Scope the summary reads to the panel: the shell's own header prints its
    // state word too. The tablist sits inside the Radix root, which sits inside
    // the panel's own wrapper (the summary band is its sibling).
    const view = within(
      screen.getByRole("tablist", { name: "Activity views" }).parentElement!.parentElement!,
    );
    // The daemon answers with empty feeds, so the view says so.
    expect(await screen.findByText("Nothing yet")).toBeTruthy();
    expect(view.getByText(/^Sleeping, quiet\./)).toBeTruthy();
  });

  it("hands the Overview panel the fold the shell made, and the lifecycle slot it still borrows", () => {
    const renderLifecycle = vi.fn(() => <p data-testid="lifecycle">folding</p>);
    shell({
      renderLifecycle,
      profile: { ...PROFILE, max_daily_mc: 2_000_000_000 },
      triggers: [{ mode: "cron", label: "0 3 * * *" } as never],
    });

    // The panel is handed the SHELL's fold, not a read of its own: the ceiling
    // the header drew and the ceiling the budget row draws are one number.
    expect(renderLifecycle).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Every day at 03:00")).toBeTruthy();
    // And the fold the caller drew is inside the Overview tab, where it was.
    expect(screen.getByTestId("lifecycle")).toBeTruthy();
    fireEvent.mouseDown(outerTab(/Model/));
    expect(screen.queryByTestId("lifecycle")).toBeNull();
  });

  it("draws the Model panel itself, and never asks the caller for that slot", () => {
    // V2-3e-7c closed this slot. What IS there is the panel this file imports —
    // a shell that still asked the caller would draw the legacy editor twice.
    shell();

    fireEvent.mouseDown(outerTab(/Model/));

    expect(screen.queryByTestId("panel")).toBeNull();
    expect(screen.getByText("First model")).toBeTruthy();
    expect(screen.getByText("When a model did not answer")).toBeTruthy();
  });

  it("hands the Model panel the folds the shell made", async () => {
    // The panel reads nothing about the agent: the routing rows and the task
    // chain arrive from the shell's own reads, so a panel wired to anything
    // else would be a second shell.
    getJSON.mockImplementation(
      daemon({
        "/api/provider_log": {
          events: [{ kind: "fallback", primary: "gpt-5", next: "gpt-4.1", ts_unix_ms: 1 }],
        },
        "/api/routing": { chains: { ops: ["gpt-5", "gpt-5-mini"] } },
      }),
    );
    shell({ profile: { ...PROFILE, task_type: "ops" } });

    fireEvent.mouseDown(outerTab(/Model/));

    await waitFor(() => expect(screen.getByText(/A model of this agent failed lately/)).toBeTruthy());
    expect(screen.getByText("For this task type").parentElement!.textContent).toContain("gpt-5thengpt-5-mini");
  });

  it("hands the Model panel this agent's own profile", () => {
    shell();

    fireEvent.mouseDown(outerTab(/Model/));

    // The route row prints the agent's model — the header prints it too, so the
    // assertion is read INSIDE the panel.
    expect(within(screen.getByRole("tabpanel")).getByText("gpt-5")).toBeTruthy();
  });

  it("hands the Model panel the surface's manage hand-off", () => {
    const onManage = vi.fn();
    shell({ onManage });

    fireEvent.mouseDown(outerTab(/Model/));
    fireEvent.click(screen.getByRole("button", { name: /Edit routing chains/ }));

    expect(onManage).toHaveBeenCalledWith("routing");
  });

  it("carries the fold as a badge, and no badge when the fold is zero", async () => {
    getJSON.mockImplementation(
      daemon({
        // Two mailbox messages addressed to this agent, and one denial it made.
        "/api/board": {
          messages: [
            { id: "m1", from: "planner", to: "ops", ts_unix_ms: 2 },
            { id: "m2", from: "ops", to: "planner", ts_unix_ms: 1 },
          ],
        },
        "/api/policy_log": { decisions: [{ id: "d1", actor: "ops", allow: false }] },
      }),
    );
    shell({ orders: [{ id: "so-1", agent: "ops", name: "watch" } as never] });

    const wiring = await screen.findByRole("tab", { name: /Wiring/ });
    const diag = await screen.findByRole("tab", { name: /Diagnostics/ });
    // Wiring folds orders + schedules + comms: 1 + 0 + 2.
    expect(wiring.textContent).toContain("3");
    expect(diag.textContent).toContain("1");
    // A tab the fold says nothing about carries no number at all.
    expect(screen.getByRole("tab", { name: /Overview/ }).textContent).toBe("Overview");
  });

  it("carries no badge when the fold is zero", async () => {
    shell();

    // The daemon answered with empty feeds, so wiring folds 0 + 0 + 0 and diag
    // folds 0 + 0. A zero is not a reason to open a tab.
    const wiring = await screen.findByRole("tab", { name: /Wiring/ });
    const diag = await screen.findByRole("tab", { name: /Diagnostics/ });
    expect(wiring.textContent).toBe("Wiring");
    expect(diag.textContent).toBe("Diagnostics");
  });
});

describe("the AgentDetail shell's glance layer", () => {
  it("says the facts a person looks for first, and keeps the model editable", () => {
    const { unmount } = shell({ runs: [{ agent: "ops", status: "completed", spent_mc: 0 } as never] });
    const facts = within(screen.getByLabelText("At a glance"));
    for (const label of ["Work done", "Spent today", "Health", "Model"]) expect(facts.getByText(label)).toBeTruthy();
    expect(facts.getByText("1 run")).toBeTruthy();
    expect(facts.getByText("$0 in all")).toBeTruthy();
    expect(facts.getByText("No daily limit")).toBeTruthy();
    expect(facts.getByRole("button", { name: "Edit model and fallback chain" }).textContent).toContain("gpt-5");
    unmount();
    // An agent that never ran has done nothing, which is not "0 runs, $0".
    shell();
    expect(screen.getByText("None yet")).toBeTruthy();
  });

  it("does not call an agent healthy that its own status calls degraded", () => {
    // The status and the health scan are two reads, and the scan may lag behind.
    shell({ profile: { ...PROFILE, status: { health_state: "degraded" } } });
    const facts = within(screen.getByLabelText("At a glance"));
    expect(facts.getByText("Needs repair")).toBeTruthy();
    expect(facts.queryByText(/healthy/i)).toBeNull();
  });

  it("says what the ceiling is when the agent has one", () => {
    shell({ profile: { ...PROFILE, max_daily_mc: 5_000_000_000 } });

    // Without this the spend tile would say "No daily limit" for an agent that is
    // capped — the one number an operator reads before a runaway bill.
    expect(screen.getByText("of $5.00")).toBeTruthy();
    expect(screen.queryByText("No daily limit")).toBeNull();
  });
});

describe("the AgentDetail shell's live state", () => {
  it("says what the agent is doing in the daemon's own words, and shows it on the face", () => {
    // No active_phase here: the operational label is the only word the daemon gave.
    const { container } = shell({
      profile: { ...PROFILE, status: { active_run_count: 1, operational_label: "using tool" } },
    });
    expect(screen.getByText("Working now: using tool")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Working now" })).toBeTruthy();
    expect(container.querySelector("svg[data-mood]")?.getAttribute("data-mood")).toBe("working");
  });
});

describe("the AgentDetail shell's header rail", () => {
  it("wakes the agent and follows the run it started", async () => {
    postJSON.mockResolvedValue({ correlation_id: "run-7" });
    shell();

    fireEvent.click(screen.getByRole("button", { name: "Wake ops" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/wake", {
        ref: "ops",
        reason: "manual operator wake",
      }),
    );
    // The wake's run is focused on the Activity tab, which is what the operator
    // asked for by waking it.
    await waitFor(() =>
      expect(outerTab(/Activity/).getAttribute("aria-selected")).toBe("true"),
    );
    await waitFor(() => expect(screen.getByRole("region", { name: "The run you opened" })).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith("/api/journal", expect.objectContaining({ correlation_id: "run-7" }));
  });

  it("pauses and resumes through the daemon's own enable write", async () => {
    shell();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", { ref: "ops", enabled: "false" }),
    );
  });

  it("retires an identity and says what it paused", async () => {
    postAction.mockResolvedValue({ standing_paused: 1, schedules_paused: 2 });
    shell();

    headerMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Retire/ }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/retire", {
        ref: "ops",
        reason: "operator retired from agent identity header",
      }),
    );
    expect(toast).toHaveBeenCalledWith(
      "ops retired to the graveyard (1 standing, 2 schedule paused)",
      "success",
    );
  });

  it("offers the quiet-guardian write only to a system guardian", () => {
    const { unmount } = shell();
    headerMenu();
    expect(screen.queryByRole("menuitem", { name: /^Quiet this guardian/ })).toBeNull();
    unmount();

    shell({ profile: { ...PROFILE, system: true } });
    headerMenu();
    expect(screen.getByRole("menuitem", { name: /^Quiet this guardian/ })).toBeTruthy();
  });

  it("hides the close control and the page shortcut in page mode", () => {
    const { unmount } = shell();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    // The shortcut is the address hand-off, and it names THIS agent.
    headerMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Open its page" }));
    expect(openAgent).toHaveBeenCalledWith("ops");
    unmount();

    shell({ page: true });
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    headerMenu();
    expect(screen.queryByRole("menuitem", { name: "Open its page" })).toBeNull();
  });
});

describe("the shell and the surface that renders it", () => {
  it("is opened by the legacy surface, which keeps only the lifecycle fold", () => {
    const src = readFileSync("src/features/agents/components/AgentDetail.tsx", "utf8");
    expect(src).toContain("AgentDetailShellV2");
    // V2-3e-7h closed the last panel slot (`activity`), so the `renderPanel`
    // prop and its switch are gone from the adapter: it fills no tab any more.
    expect(src).not.toContain("renderPanel");
    expect(src).not.toContain("OpenPanelTab");
    expect(src).not.toContain("AgentActivity");
    // The adapter draws no tabs; it no longer owns the reads or the strip.
    expect(src).not.toContain('role="tablist"');
    expect(src).not.toContain("/api/memory");
    expect(src).not.toContain("ModelTab");
    // V2-3e-7d closed the overview slot the same way, and the ONE thing the
    // adapter still draws for that tab is the lifecycle fold — a destructive
    // form whose own slice has not come.
    expect(src).not.toContain("agentdetail/Overview");
    expect(src).toContain("renderLifecycle");
    expect(src).toContain("<LifecycleInterventionPanel");
    // V2-3e-7e closed the mind slot the same way, and it took the whole tab
    // with it: the adapter draws no mind case.
    expect(src).not.toContain("agentdetail/MindTab");
    expect(src).not.toContain("<MindTab");
    // V2-3e-7f closed the wiring slot, and it took BOTH files with it: the
    // adapter's wiring case drew `TriggersTab` and `CommsTab`, so neither name
    // survives in the surface that used to fill the slot.
    expect(src).not.toContain("agentdetail/TriggersTab");
    expect(src).not.toContain("CommsTab");
    // V2-3e-7g closed the diag slot: the adapter's diag case drew `DiagTab` and
    // the `AgentRepair` workbench, so neither name survives in the adapter —
    // the workbench is imported by the V2 panel now, where it is still shared
    // with the incident page.
    expect(src).not.toContain("agentdetail/DiagTab");
    expect(src).not.toContain("<DiagTab");
    expect(src).not.toContain("AgentRepair");
    // V2-3e-7h closed the last slot: the activity case and its import are gone
    // from the adapter, and the panel the shell draws is its own.
    expect(src).not.toContain("<AgentActivity");
    expect(src).not.toContain("features/agents/components/AgentActivity");
    const shell = readFileSync("src/components/v2/fleet/agent-detail.tsx", "utf8");
    // The slot prop is gone — no `renderPanel(` call and no `renderPanel:`
    // type — and the panel table is COMPLETE instead of partial.
    expect(shell).not.toContain("OpenPanelTab");
    expect(shell).not.toContain("renderPanel(");
    expect(shell).not.toContain("renderPanel:");
    expect(shell).toContain("const PANELS: Record<");
    expect(shell).toContain("<AgentActivityPanel");
    expect(shell).toContain("<AgentMindPanel");
    expect(shell).toContain("<AgentWiringPanel");
    expect(shell).toContain("<AgentDiagPanel");
  });

  it("imports no feature, so R2 holds without an allowance", () => {
    for (const file of [
      "src/components/v2/fleet/agent-detail.tsx",
      "src/components/v2/fleet/use-agent-detail.ts",
      "src/components/v2/fleet/agent-activity-panel.tsx",
      "src/components/v2/fleet/agent-model-panel.tsx",
      "src/components/v2/fleet/agent-overview-panel.tsx",
      "src/components/v2/fleet/agent-mind-panel.tsx",
      "src/components/v2/fleet/agent-mind-memory.tsx",
      "src/components/v2/fleet/agent-mind-skills.tsx",
      "src/components/v2/fleet/agent-mind-files.tsx",
      "src/components/v2/fleet/agent-mind-loadmore.tsx",
      "src/components/v2/fleet/agent-wiring-panel.tsx",
      "src/components/v2/fleet/agent-wiring-comms.tsx",
      "src/components/v2/fleet/agent-wiring-probes.tsx",
      "src/components/v2/fleet/agent-diag-panel.tsx",
      "src/components/v2/fleet/agent-diag-capability.tsx",
      "src/components/ui/v2/trigger-chip.tsx",
    ]) {
      const src = readFileSync(file, "utf8");
      expect(src, file).not.toContain("@/features/");
    }
  });

  it("left no second copy of the strip's pieces behind in the feature", () => {
    // V2-3e-7b moved the strip's pieces into the shell; V2-3e-7e moved the four
    // widgets whose ONLY caller was the Mind tab; V2-3e-7g moved the Diagnostics
    // tab and retired `shared.tsx` itself, because its last importer was the
    // capability panel under that tab. A widget that stays behind is a second
    // copy of a surface a panel now draws, so the rule holds both halves: no
    // file left under `agentdetail/` defines one of them, and the files that
    // held them are gone from the tree.
    const dir = "src/features/agents/components/agentdetail";
    const left = readdirSync(dir).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"));
    for (const file of left) {
      const src = readFileSync(`${dir}/${file}`, "utf8");
      for (const moved of [
        "AgentDetailTabButton",
        "AgentNowPanel",
        "StatePill",
        "TAB_BY_ID",
        "LifecycleConfigEditor",
        "ConfigOverrideBox",
        "DetailOptionPicker",
        "MiniPolicy",
        "RepairCommandCell",
        "DiagTab",
        "CapabilityControlPanel",
        "WorkflowToolAccessCard",
      ]) {
        expect(src, `${file}: ${moved}`).not.toContain(`export function ${moved}`);
      }
      expect(src, file).not.toContain("const TABS");
    }
    expect(left).toEqual(["LifecyclePanel.tsx"]);
    for (const gone of [
      "MindTab.tsx",
      "MemoryTab.tsx",
      "SkillsTab.tsx",
      "FilesTab.tsx",
      "tasks.tsx",
      // V2-3e-7f moved the Wiring tab the same way, and it had TWO files: the
      // triggers and the mailbox were drawn by separate files with one caller
      // each, so both moved and both are gone.
      "TriggersTab.tsx",
      "comms.tsx",
      // V2-3e-7g moved the Diagnostics tab and the three files under it: the
      // capability panel, the one card that file drew, and `shared.tsx` — whose
      // last four helpers all belonged to this tab.
      "DiagTab.tsx",
      "CapabilityPanel.tsx",
      "capability.tsx",
      "shared.tsx",
    ]) {
      expect(
        existsSync(`src/features/agents/components/agentdetail/${gone}`),
        `${gone} came back`,
      ).toBe(false);
    }
    // V2-3e-7h moved the Activity panel out of the feature too — it lived
    // beside the Roster page rather than under `agentdetail/`. Its file and
    // its test are gone, and the legacy Roster page imports the V2 panel that
    // replaced it.
    expect(existsSync("src/features/agents/components/AgentActivity.tsx")).toBe(false);
    expect(existsSync("src/features/agents/components/AgentActivity.test.tsx")).toBe(false);
  });
});

describe("the fold the shell hands the panels", () => {
  it("folds only the FAILED tool calls into the Diagnostics badge and the fold", async () => {
    getJSON.mockImplementation(
      daemon({
        "/api/tool_log": {
          invocations: [
            { actor: "ops", tool: "shell.exec", error: "boom" },
            { actor: "ops", tool: "shell.exec", error: "denied" },
            { actor: "ops", tool: "shell.exec" },
          ],
        },
      }),
    );
    shell({ renderLifecycle: foldPanel((c) => c.myToolErrors?.map((t) => t.tool)) });

    const diag = await screen.findByRole("tab", { name: /Diagnostics/ });
    expect(diag.textContent).toContain("2");
    await waitFor(() =>
      expect(screen.getByTestId("fold").textContent).toBe('["shell.exec","shell.exec"]'),
    );
  });

  it("folds a schedule that names this agent only in its legacy intent", async () => {
    shell({
      schedules: [{ id: "s1", enabled: true, intent: "nightly --agent=ops" } as never],
      renderLifecycle: foldPanel((c) => c.mySchedules.map((s) => s.id)),
    });

    const wiring = await screen.findByRole("tab", { name: /Wiring/ });
    expect(wiring.textContent).toContain("1");
    expect(screen.getByTestId("fold").textContent).toBe('["s1"]');
  });

  it("still shows the latest fallbacks when no routing row names this agent", async () => {
    getJSON.mockImplementation(
      daemon({
        "/api/provider_log": {
          events: [
            { kind: "fallback", primary: "claude-x", next: "claude-y" },
            { kind: "ok", primary: "claude-x", next: "claude-y" },
          ],
        },
      }),
    );
    shell({ renderLifecycle: foldPanel((c) => c.myProvLog?.map((r) => r.kind)) });

    await waitFor(() => expect(screen.getByTestId("fold").textContent).toBe('["fallback"]'));
  });

  it("hands the panels the escalations that are still open", async () => {
    getJSON.mockImplementation(
      daemon({
        "/api/agents/escalations": {
          escalations: [
            { message_id: "m1", source_agent: "guardian", status: "open", mode: "degraded", ts_unix_ms: 2 },
            { message_id: "m2", source_agent: "guardian", status: "answered", ts_unix_ms: 1 },
          ],
        },
      }),
    );
    shell({ renderLifecycle: foldPanel((c) => c.activeEscalationTasks.map((t) => t.id)) });

    await waitFor(() => expect(screen.getByTestId("fold").textContent).toBe('["escalation:m1"]'));
  });

  it("treats a failed read as an empty list, not as a read that never answered", async () => {
    getJSON.mockImplementation((path: string) =>
      path === "/api/memory" ? Promise.reject(new Error("memory read failed")) : daemon()(path),
    );
    shell({ renderLifecycle: foldPanel((c) => (c.myMemory === null ? "not loaded" : c.myMemory.length)) });

    await waitFor(() => expect(screen.getByTestId("fold").textContent).toBe("0"));
  });
});

describe("what the shell reads for itself", () => {
  it("adds up what the agent spent TODAY, not what it spent ever", () => {
    const now = Date.now();
    shell({
      runs: [
        { agent: "ops", started_unix_ms: now, spent_mc: 1_500_000_000 } as never,
        { agent: "ops", started_unix_ms: now - 5 * 86_400_000, spent_mc: 9_000_000_000 } as never,
      ],
    });

    expect(screen.getByText("$1.50")).toBeTruthy();
    expect(screen.getByText("$10.50 in all")).toBeTruthy();
  });

  it("names the daemon's own wake manager over the profile's parent", async () => {
    getJSON.mockImplementation(
      daemon({ "/api/agents/permissions": { wake_access: { manager: "director" } } }),
    );
    shell({ profile: { ...PROFILE, direct_callable: false, parent_agent: "lead" } });

    expect(await screen.findByRole("button", { name: "Open wake owner director" })).toBeTruthy();
  });

  it("says an agent is retired, once, and offers to bring it back", () => {
    shell({ profile: { ...PROFILE, retired: true } });

    expect(screen.getByText("Retired")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revive ops" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Wake ops" })).toBeNull();
  });

  it("says an agent that waits for something wakes by itself, not when asked", () => {
    shell({ profile: { ...PROFILE, status: { wake_schedule_count: 2, wake_standing_count: 1 } } });

    expect(screen.getByText("Wakes when it is needed")).toBeTruthy();
  });

  it("says WHEN the last failure was", () => {
    shell({ runs: [{ agent: "ops", status: "failed", started_unix_ms: Date.now() - 180_000 } as never] });

    expect(screen.getByText("Last failed 3 minutes ago")).toBeTruthy();
  });

  it("prints the fallback chain under the model", () => {
    shell({ profile: { ...PROFILE, fallbacks: ["gpt-4.1", "gpt-4o"] } });

    expect(screen.getByText("Then gpt-4.1, gpt-4o")).toBeTruthy();
  });

  it("says an agent with no model runs on the routing default", () => {
    shell({ profile: { ...PROFILE, model: "" } });

    expect(screen.getByText("The default one")).toBeTruthy();
    // And the card's own trigger says what the picker would put back, so the
    // surface's one editor names the choice it offers.
    expect(
      screen.getByRole("button", { name: "Edit model and fallback chain" }).textContent,
    ).toContain("daemon default");
  });

  it("offers the live view only while the agent is running", () => {
    const { unmount } = shell({ onLive: () => {} });
    headerMenu();
    expect(screen.queryByRole("menuitem", { name: "Watch it live" })).toBeNull();
    unmount();

    shell({ onLive: () => {}, profile: { ...PROFILE, status: { active_run_count: 1 } } });
    headerMenu();
    expect(screen.getByRole("menuitem", { name: "Watch it live" })).toBeTruthy();
  });
});

describe("the writes the panels ask the shell for", () => {
  it("refuses to mutate a task with no id", async () => {
    shell({
      renderLifecycle: buttonsPanel([["mutate empty", (c) => void c.mutateTask("", "update", "doing")]]),
    });

    fireEvent.click(screen.getByRole("button", { name: "mutate empty" }));

    await waitFor(() => expect(postJSON).not.toHaveBeenCalled());
  });

  it("says which way a task changed", async () => {
    shell({
      renderLifecycle: buttonsPanel([["mark doing", (c) => void c.mutateTask("t1", "update", "doing")]]),
    });

    fireEvent.click(screen.getByRole("button", { name: "mark doing" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("Task marked doing", "success"));
  });

  it("trims a task title, and a blank one never reaches the daemon", async () => {
    shell({
      renderLifecycle: buttonsPanel([
        ["add padded", (c) => void c.addTask("  ship it  ", "cycle")],
        ["add blank", (c) => void c.addTask("   ", "cycle")],
      ]),
    });

    fireEvent.click(screen.getByRole("button", { name: "add padded" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/task", {
        ref: "ops",
        op: "add",
        title: "ship it",
        scope: "cycle",
        status: "todo",
      }),
    );

    postJSON.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "add blank" }));
    await waitFor(() => expect(postJSON).not.toHaveBeenCalled());
  });

  it("reports a successful action as a success", async () => {
    shell({
      renderLifecycle: buttonsPanel([
        [
          "run action",
          (c) => void c.action("/api/schedule/enable", { id: "s1", enabled: "false" }, "schedule paused"),
        ],
      ]),
    });

    fireEvent.click(screen.getByRole("button", { name: "run action" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("schedule paused", "success"));
  });

  it("asks before a confirmed action, and writes nothing when the operator says no", async () => {
    confirm.mockResolvedValue(false);
    shell({
      renderLifecycle: buttonsPanel([
        [
          "confirmed write",
          (c) =>
            void c.action("/api/schedule/remove", { id: "s1" }, "schedule removed", {
              confirm: { title: "Remove schedule?", message: "it stops waking", confirmLabel: "Remove" },
            }),
        ],
      ]),
    });

    fireEvent.click(screen.getByRole("button", { name: "confirmed write" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();

    // And when the operator says yes, the write happens.
    confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByRole("button", { name: "confirmed write" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/schedule/remove", { id: "s1" }));
  });

  it("writes the isolation profile it was given", async () => {
    shell({ renderLifecycle: buttonsPanel([["save isolation", (c) => void c.saveExecProfile("strict")]]) });

    fireEvent.click(screen.getByRole("button", { name: "save isolation" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", {
        ref: "ops",
        profile: expect.objectContaining({ execution_profile: "strict" }),
      }),
    );
  });

  it("pauses each frequent schedule once, and ignores a blank id", async () => {
    shell({
      renderLifecycle: buttonsPanel([
        ["pause dupes", (c) => void c.pauseFrequentSchedules(["s1", "s1", ""])],
      ]),
    });

    fireEvent.click(screen.getByRole("button", { name: "pause dupes" }));

    await waitFor(() => expect(postAction).toHaveBeenCalled());
    expect(postAction.mock.calls.filter(([path]) => path === "/api/schedule/enable")).toEqual([
      ["/api/schedule/enable", { id: "s1", enabled: "false" }],
    ]);
  });

  it("asks nothing when there is no frequent schedule to pause", async () => {
    shell({ renderLifecycle: buttonsPanel([["pause none", (c) => void c.pauseFrequentSchedules([])]]) });

    fireEvent.click(screen.getByRole("button", { name: "pause none" }));

    await waitFor(() => expect(confirm).not.toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
  });

  it("re-reads this agent's feeds when a panel says something changed", async () => {
    shell({ renderLifecycle: buttonsPanel([["refresh", (c) => c.refreshed()]]) });
    await waitFor(() => expect(getJSON).toHaveBeenCalled());
    const before = getJSON.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: "refresh" }));

    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(before));
  });
});

describe("the header rail's own writes", () => {
  it("sends the daemon's quiet guardian policy, not an empty write", async () => {
    shell({ profile: { ...PROFILE, system: true } });

    headerMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: /^Quiet this guardian/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        "/api/agents/capabilities",
        expect.objectContaining({ ref: "ops", memory_scope: "system/ops" }),
      ),
    );
  });

  it("says the agent was paused, not resumed", async () => {
    shell();

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("ops paused", "success"));
  });

  it("says the identity was revived, not retired", async () => {
    shell({ profile: { ...PROFILE, retired: true } });

    fireEvent.click(screen.getByRole("button", { name: "Revive ops" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("ops revived (paused)", "success"));
  });

  it("clears the per-agent fallbacks when the model becomes a named chain", async () => {
    // The rule the Model panel's own editor carried until V2-3e-7c: a chain is
    // self-contained, so per-agent fallbacks are cleared rather than left to be
    // read as a route that no longer runs.
    getJSON.mockImplementation(
      daemon({
        "/api/catalog": { providers: [] },
        "/api/chains": { chains: { fast: ["gpt-5"] } },
      }),
    );
    shell({ profile: { ...PROFILE, fallbacks: ["gpt-4.1"] } });

    fireEvent.click(screen.getByRole("button", { name: "Edit model and fallback chain" }));
    const listbox = await screen.findByRole("listbox");
    fireEvent.click(within(listbox).getByRole("option", { name: /fast/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", {
        ref: "ops",
        profile: expect.objectContaining({ model: "@fast", fallbacks: [] }),
      }),
    );
    expect(toast).toHaveBeenCalledWith("ops model set to chain @fast", "success");
  });

  it("keeps the per-agent fallbacks when the model is a plain id", async () => {
    getJSON.mockImplementation(
      daemon({
        "/api/catalog": {
          providers: [
            {
              id: "openai",
              name: "OpenAI",
              credentialed: true,
              models: [{ id: "gpt-4.1", name: "GPT-4.1" }],
            },
          ],
        },
      }),
    );
    shell({ profile: { ...PROFILE, fallbacks: ["gpt-4o"] } });

    fireEvent.click(screen.getByRole("button", { name: "Edit model and fallback chain" }));
    const listbox = await screen.findByRole("listbox");
    fireEvent.click(within(listbox).getByRole("option", { name: /GPT-4.1/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", {
        ref: "ops",
        profile: expect.objectContaining({ model: "gpt-4.1", fallbacks: ["gpt-4o"] }),
      }),
    );
    expect(toast).toHaveBeenCalledWith("ops model set to gpt-4.1", "success");
  });

  it("puts an agent back on the daemon's routing", async () => {
    // The one thing the panel's editor could do that the card could not: the
    // empty model is "no override", and only the legacy picker offered it.
    getJSON.mockImplementation(daemon({ "/api/catalog": { providers: [] } }));
    shell();

    fireEvent.click(screen.getByRole("button", { name: "Edit model and fallback chain" }));
    const listbox = await screen.findByRole("listbox");
    fireEvent.click(within(listbox).getByRole("option", { name: /Daemon default/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", {
        ref: "ops",
        profile: expect.objectContaining({ model: "" }),
      }),
    );
    expect(toast).toHaveBeenCalledWith("ops model reset to the daemon default", "success");
  });
});

describe("the live nudge", () => {
  it("re-reads when the doctor reports an auto-repair for this agent", async () => {
    shell();
    await waitFor(() => expect(getJSON).toHaveBeenCalled());
    const before = getJSON.mock.calls.length;

    for (const fn of subscribers) {
      fn({ actor: "doctor", subject: "doctor.auto_repair", payload: { agent: "ops" } });
    }

    await waitFor(() => expect(getJSON.mock.calls.length).toBeGreaterThan(before), { timeout: 4000 });
  });
});
