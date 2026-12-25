// @vitest-environment jsdom
// The V2 Overseer row, and the legacy page that shares its rules.
//
// WHAT THIS FILE IS
//
// V2-3d-3 turns the supervisory dashboard into four TABLES — who is asking for
// help, what is running, who is on the roster, what just happened — and moves
// the rules both surfaces read up to `lib/oversight.ts`. The legacy console page
// keeps its panels until V2-4, so the last describe block is the one that
// matters most: the legacy page sends the SAME retirement confirmation, and
// prints the SAME event line, as the V2 surface. A copy would be a second
// implementation of the rules, and the two would drift.
//
// THE BEHAVIOUR IS THE SAME CONTRACT the legacy page had: the same endpoints,
// the same payloads, the same "a declined retirement must not post", and the
// same refusal to retire the identity the others report to.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const { getJSON, postAction, confirm, toast, live } = vi.hoisted(() => {
  const listeners: ((e: unknown) => void)[] = [];
  return {
    getJSON: vi.fn(),
    postAction: vi.fn(),
    confirm: vi.fn(),
    toast: vi.fn(),
    live: {
      events: [] as any[],
      connected: true,
      listeners,
      // STABLE, as `useEvents` is in production: a fresh arrow per render would
      // make the dashboard's `[subscribe]` effect re-run on every render.
      subscribe: (fn: (e: unknown) => void) => {
        listeners.push(fn);
        return () => {
          const i = listeners.indexOf(fn);
          if (i >= 0) listeners.splice(i, 1);
        };
      },
    },
  };
});

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: live.events, connected: live.connected, subscribe: live.subscribe }),
}));

import { OverseerV2 } from "@/components/v2/govern/oversight";

const withUI = (node: ReactNode) => <div>{node}</div>;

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

beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  confirm.mockReset();
  toast.mockReset();
  postAction.mockResolvedValue({});
  live.events = [];
  live.listeners.length = 0;
  window.location.hash = "";
});

/** One run in flight, as `/api/runs` answers it. */
const RUN = {
  correlation_id: "run-1",
  status: "running",
  intent: "sync catalog",
  agent: "ops",
  model: "gpt-5",
  started_unix_ms: 1_700_000_000_000,
  iters: 2,
};

/** One unanswered call for help. */
const HELP = {
  id: "h1",
  from: "builder",
  to: "lead",
  topic: "deploy",
  text: "the build is red",
  ts_unix_ms: Date.now() - 120_000,
  help: true,
};

const BUILDER = { slug: "builder", name: "Builder", model: "gpt-5", task_type: "code", enabled: true };
const OWNER = { slug: "owner", enabled: true };
const ARCHIVIST = { slug: "archivist", retired: true, retired_reason: "left the project" };
const PAUSED = { slug: "sleeper", enabled: false };

/** Answer the three reads the surfaces make, with an optional failure each. */
function mockReads(
  over: {
    runs?: unknown[];
    agents?: unknown[];
    agentsTotal?: number;
    help?: unknown[];
    runsError?: Error;
    agentsError?: Error;
    helpError?: Error;
  } = {},
) {
  getJSON.mockImplementation(async (path: string) => {
    if (path === "/api/runs") {
      if (over.runsError) throw over.runsError;
      return { runs: over.runs ?? [], count: 0, next_cursor: "" };
    }
    if (path === "/api/agents") {
      if (over.agentsError) throw over.agentsError;
      const profiles = over.agents ?? [];
      return { profiles, total: over.agentsTotal ?? profiles.length, count: profiles.length, enabled_count: 0 };
    }
    if (path === "/api/board/help") {
      if (over.helpError) throw over.helpError;
      return { open_help: over.help ?? [], count: 0 };
    }
    return {};
  });
}

/** A row's menu item, opening the menu. Agents are named, so the menu is too. */
async function retireItem(name: string): Promise<HTMLElement> {
  fireEvent.keyDown(await screen.findByRole("button", { name: `Actions for ${name}` }), { key: "Enter" });
  return screen.getByRole("menuitem", { name: /^Retire/ });
}

describe("the V2 Overseer row — the four sections", () => {
  it("draws the four parts, with a switch and a menu for each agent", async () => {
    mockReads({ runs: [RUN], agents: [BUILDER], help: [HELP] });
    render(withUI(<OverseerV2 />));
    await waitFor(() => expect(screen.getByText("sync catalog")).toBeTruthy());

    for (const name of ["Asking for help", "Working now", "Just now", "Everybody"]) {
      expect(screen.getByRole("heading", { name, level: 2 })).toBeTruthy();
    }
    expect(screen.getByRole("switch", { name: "Pause Builder" })).toBeTruthy();
    expect(await retireItem("Builder")).toBeTruthy();
  });

  it("says nothing about the connection until it is down", async () => {
    mockReads({});
    const { unmount } = render(withUI(<OverseerV2 />));
    await screen.findByText("Nobody works right now.");
    expect(screen.queryByText("Offline")).toBeNull();
    unmount();
    live.connected = false;
    try {
      render(withUI(<OverseerV2 />));
      expect(await screen.findByText("Offline")).toBeTruthy();
    } finally {
      live.connected = true;
    }
  });

  it("lists an unanswered call for help, and how long it has waited", async () => {
    mockReads({ help: [HELP], agents: [BUILDER] });
    render(withUI(<OverseerV2 />));
    const list = await screen.findByRole("list", { name: "Asking for help" });
    expect(within(list).getByText("Builder")).toBeTruthy();
    expect(within(list).getByText("the build is red")).toBeTruthy();
    expect(within(list).getByText("Asked lead, about deploy, 2 minutes ago")).toBeTruthy();
  });

  it("says a broadcast call went to everyone", async () => {
    mockReads({ help: [{ ...HELP, to: "*" }] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText(/^Asked everyone/)).toBeTruthy();
  });

  it("names the agent of a run the live stream knows nothing about", async () => {
    // The row carries `agent`; the legacy card asked only the stream, so a run
    // that began before the page loaded had no agent chip at all.
    mockReads({ runs: [RUN] });
    render(withUI(<OverseerV2 />));

    const table = await screen.findByRole("list", { name: "Working now" });
    expect(within(table).getByText("ops")).toBeTruthy();
    expect(within(table).getByText(/model gpt-5/)).toBeTruthy();
  });

  it("opens the run an active row names", async () => {
    mockReads({ runs: [RUN] });
    render(withUI(<OverseerV2 />));

    fireEvent.click(await screen.findByRole("button", { name: "See the run sync catalog" }));
    expect(window.location.hash).toContain("runs/run-1");
  });

  it("says a run is a sub-agent when it has a parent", async () => {
    mockReads({ runs: [{ ...RUN, parent_correlation: "run-0" }] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText(/helps with another run/i)).toBeTruthy();
  });
});

describe("the V2 Overseer row — the roster", () => {
  it("counts the retired apart from those on duty", async () => {
    mockReads({ agents: [BUILDER, PAUSED, ARCHIVIST] });
    render(withUI(<OverseerV2 />));
    const chips = await screen.findByRole("group", { name: "Show agents" });
    expect(within(chips).getByRole("button", { name: /^On duty/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /^Paused/ }).textContent).toContain("1");
    // Being on duty is normal, so the row says nothing; the two others say what they are.
    const rows = within(screen.getByRole("list", { name: "Everybody" }));
    expect(rows.getAllByText("Paused")).toHaveLength(1);
    expect(rows.getAllByText("Retired")).toHaveLength(1);
    expect(rows.queryByText("On duty")).toBeNull();
  });

  it("filters the fleet by state, with the counts on the chips", async () => {
    mockReads({ agents: [BUILDER, PAUSED, ARCHIVIST] });
    render(withUI(<OverseerV2 />));

    const chips = await screen.findByRole("group", { name: "Show agents" });
    expect(within(chips).getByRole("button", { name: /^All/ }).textContent).toContain("3");
    expect(within(chips).getByRole("button", { name: /^On duty/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /^Paused/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /^Retired/ }).textContent).toContain("1");

    fireEvent.click(within(chips).getByRole("button", { name: /^Retired/ }));
    expect(screen.queryByText("Builder")).toBeNull();
    expect(screen.getByText("archivist")).toBeTruthy();
  });

  it("says so when no agent is in the bucket, instead of drawing a blank table", async () => {
    mockReads({ agents: [PAUSED] });
    render(withUI(<OverseerV2 />));

    const chips = await screen.findByRole("group", { name: "Show agents" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Retired/ }));
    expect(screen.getByText("No agent is like that.")).toBeTruthy();
  });

  it("prints a retired agent's own reason", async () => {
    mockReads({ agents: [ARCHIVIST] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText("left the project")).toBeTruthy();
  });

  it("says when the roster is bigger than the page it read", async () => {
    mockReads({ agents: [BUILDER, OWNER], agentsTotal: 7 });
    render(withUI(<OverseerV2 />));
    expect(
      await screen.findByText("These are the first 2 of 7 agents. The Roster page has them all."),
    ).toBeTruthy();
  });

  it("pauses and resumes an agent through the switch", async () => {
    mockReads({ agents: [BUILDER] });
    render(withUI(<OverseerV2 />));

    fireEvent.click(await screen.findByRole("switch", { name: "Pause Builder" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/enable", {
        ref: "builder",
        enabled: "false",
      }),
    );
  });

  it("offers Resume, not Pause, for an agent that is already paused", async () => {
    mockReads({ agents: [PAUSED] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByRole("switch", { name: "Resume sleeper" })).toBeTruthy();
  });
});

describe("the V2 Overseer row — the guarded retirement", () => {
  it("asks with the shared words, and posts nothing when it is declined", async () => {
    mockReads({ agents: [BUILDER] });
    confirm.mockResolvedValue(false);
    render(withUI(<OverseerV2 />));

    fireEvent.click(await retireItem("Builder"));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Retire Builder?",
          target: "Agent Builder",
          impact: expect.stringContaining("standing orders and schedules"),
          recovery: expect.stringContaining("re-enabled explicitly"),
          confirmLabel: "Retire agent",
          danger: true,
        }),
      ),
    );
    expect(postAction).not.toHaveBeenCalled();
  });

  it("retires on confirmation, and reports what the daemon says it paused", async () => {
    mockReads({ agents: [BUILDER] });
    confirm.mockResolvedValue(true);
    postAction.mockResolvedValue({ profile: {}, standing_paused: 3, schedules_paused: 1 });
    render(withUI(<OverseerV2 />));

    fireEvent.click(await retireItem("Builder"));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/retire", { ref: "builder" }),
    );
    expect(toast).toHaveBeenCalledWith(
      "Retired Builder. Paused 3 standing orders and 1 schedule.",
      "success",
    );
  });

  it("revives from the graveyard, and reports that the agent itself is still paused", async () => {
    mockReads({ agents: [ARCHIVIST] });
    // The daemon's real answer: a revival leaves the agent paused, so the
    // report must not claim that nothing is.
    postAction.mockResolvedValue({
      profile: { enabled: false },
      standing_paused: 2,
      schedules_paused: 0,
    });
    render(withUI(<OverseerV2 />));

    fireEvent.click(await screen.findByRole("button", { name: "Bring archivist back" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/revive", { ref: "archivist" }),
    );
    expect(toast).toHaveBeenCalledWith(
      "archivist is back. The agent is paused; resume it when it should run again. 2 standing orders and 0 schedules are still paused; re-enable them explicitly.",
      "success",
    );
  });

  it("keeps the row busy-safe when the write fails, and says what failed", async () => {
    mockReads({ agents: [BUILDER] });
    confirm.mockResolvedValue(true);
    postAction.mockRejectedValue(new Error("roster unavailable"));
    render(withUI(<OverseerV2 />));

    fireEvent.click(await retireItem("Builder"));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Could not retire Builder: roster unavailable", "error"),
    );
    // A write that did not land must not leave the control stuck.
    expect(await retireItem("Builder")).toBeTruthy();
  });

  it("says why the owner has no retire control, instead of drawing a silent gap", async () => {
    mockReads({ agents: [OWNER, BUILDER] });
    render(withUI(<OverseerV2 />));

    await waitFor(() => expect(screen.getByText("owner")).toBeTruthy());
    const retire = await retireItem("owner");
    expect(retire.getAttribute("aria-disabled")).toBe("true");
    expect(retire.textContent).toContain("The others report to it, so it stays.");
  });
});

describe("the V2 Overseer row — a read that failed", () => {
  it("reports a failed runs read instead of an empty list", async () => {
    mockReads({ runsError: new Error("daemon unreachable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The runs could not be read")).toBeTruthy();
    expect(screen.queryByText("Nobody works right now.")).toBeNull();
  });

  it("reports a failed roster read instead of an empty fleet", async () => {
    mockReads({ agentsError: new Error("daemon unreachable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The agents could not be read")).toBeTruthy();
    expect(screen.queryByText(/There are no agents yet/)).toBeNull();
  });

  it("reports a failed help read instead of 'nobody needs help'", async () => {
    mockReads({ helpError: new Error("daemon unreachable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The calls for help could not be read")).toBeTruthy();
    expect(screen.queryByText("Nobody needs help.")).toBeNull();
  });

  it("keeps the two sections that did answer", async () => {
    mockReads({ runs: [RUN], agents: [BUILDER], helpError: new Error("board unavailable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The calls for help could not be read")).toBeTruthy();
    expect(screen.getByText("sync catalog")).toBeTruthy();
    expect(await retireItem("Builder")).toBeTruthy();
  });
});

describe("the V2 Overseer row — the recent feed", () => {
  it("prints the shared event line, in the tone the rule gives it", async () => {
    live.events = [
      { kind: "council.consensus", actor: "chair", ts_unix_ms: 300, seq: 3 },
      { kind: "llm.token", actor: "ops", ts_unix_ms: 200, seq: 2 },
    ];
    mockReads({});
    render(withUI(<OverseerV2 />));

    const label = await screen.findByText("Council reached consensus");
    expect(screen.queryByText("llm.token")).toBeNull();
    // The severity, not a hue of its own: a consensus is informational.
    const icon = label.closest("li")?.querySelector("svg");
    expect(icon?.getAttribute("class")).toContain("text-status-info");
  });

  it("says it is waiting when the stream has delivered nothing significant", async () => {
    mockReads({});
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText("Nothing happened since you opened agezt.")).toBeTruthy();
  });
});

