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

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: live.events, connected: live.connected, subscribe: live.subscribe }),
}));

import { OverseerV2 } from "@/components/v2/govern/oversight";
import { Overseer } from "@/features/overseer/components/Overseer";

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

describe("the V2 Overseer row — the four sections", () => {
  it("draws the fleet and its quick actions without a fold to open", async () => {
    mockReads({ runs: [RUN], agents: [BUILDER], help: [HELP] });
    render(withUI(<OverseerV2 />));

    await waitFor(() => expect(screen.getByText("sync catalog")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "Needs attention", level: 2 })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Active runs", level: 2 })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Agent fleet", level: 2 })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Recent activity", level: 2 })).toBeTruthy();

    // The legacy page hides these behind an `Advanced` disclosure; the V2 row
    // does not, so the control is reachable without a click.
    expect(screen.queryByText("Agent fleet & quick actions")).toBeNull();
    expect(screen.getByRole("button", { name: "Retire builder" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: "Pause builder" })).toBeTruthy();
  });

  it("lists an unanswered call for help, and how long it has waited", async () => {
    mockReads({ help: [HELP] });
    render(withUI(<OverseerV2 />));

    const table = await screen.findByRole("table", {
      name: "The calls for help no agent has answered",
    });
    expect(within(table).getByText("builder")).toBeTruthy();
    expect(within(table).getByText("lead")).toBeTruthy();
    expect(within(table).getByText("#deploy")).toBeTruthy();
    expect(within(table).getByText("the build is red")).toBeTruthy();
    expect(within(table).getByText("2m ago")).toBeTruthy();
  });

  it("says a broadcast call went to everyone", async () => {
    mockReads({ help: [{ ...HELP, to: "*" }] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText("everyone")).toBeTruthy();
  });

  it("names the agent of a run the live stream knows nothing about", async () => {
    // The row carries `agent`; the legacy card asked only the stream, so a run
    // that began before the page loaded had no agent chip at all.
    mockReads({ runs: [RUN] });
    render(withUI(<OverseerV2 />));

    const table = await screen.findByRole("table", { name: "The runs the daemon reports as in flight" });
    expect(within(table).getByText("ops")).toBeTruthy();
    expect(within(table).getByText("gpt-5")).toBeTruthy();
  });

  it("opens the run an active row names", async () => {
    mockReads({ runs: [RUN] });
    render(withUI(<OverseerV2 />));

    fireEvent.click(await screen.findByRole("button", { name: "Open the run sync catalog" }));
    expect(window.location.hash).toContain("runs/run-1");
  });

  it("says a run is a sub-agent when it has a parent", async () => {
    mockReads({ runs: [{ ...RUN, parent_correlation: "run-0" }] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText("sub-agent")).toBeTruthy();
  });
});

describe("the V2 Overseer row — the roster", () => {
  it("counts the graveyard beside the live roster instead of inside it", async () => {
    mockReads({ agents: [BUILDER, PAUSED, ARCHIVIST] });
    render(withUI(<OverseerV2 />));

    const liveTile = await screen.findByTitle(
      "The LIVE roster — agents in the graveyard are counted beside it, not inside it",
    );
    expect(liveTile.textContent).toContain("1 / 2");
    const graveTile = screen.getByTitle("Agents in the graveyard; their identity and history are preserved");
    expect(graveTile.textContent).toContain("1");
  });

  it("filters the fleet by state, with the counts on the chips", async () => {
    mockReads({ agents: [BUILDER, PAUSED, ARCHIVIST] });
    render(withUI(<OverseerV2 />));

    const chips = await screen.findByRole("group", { name: "Filter the fleet by state" });
    expect(within(chips).getByRole("button", { name: /^All/ }).textContent).toContain("3");
    expect(within(chips).getByRole("button", { name: /^Enabled/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /^Paused/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /^Retired/ }).textContent).toContain("1");

    fireEvent.click(within(chips).getByRole("button", { name: /^Retired/ }));
    expect(screen.queryByText("builder")).toBeNull();
    expect(screen.getByText("archivist")).toBeTruthy();
  });

  it("says so when no agent is in the bucket, instead of drawing a blank table", async () => {
    mockReads({ agents: [BUILDER] });
    render(withUI(<OverseerV2 />));

    const chips = await screen.findByRole("group", { name: "Filter the fleet by state" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Retired/ }));
    expect(screen.getByText("No agent is in that state")).toBeTruthy();
  });

  it("prints a retired agent's own reason", async () => {
    mockReads({ agents: [ARCHIVIST] });
    render(withUI(<OverseerV2 />));
    expect(await screen.findByTitle("left the project")).toBeTruthy();
  });

  it("says when the roster is bigger than the page it read", async () => {
    mockReads({ agents: [BUILDER, OWNER], agentsTotal: 7 });
    render(withUI(<OverseerV2 />));
    expect(
      await screen.findByText("Showing the first 2 of 7 agents — the roster page lists the rest."),
    ).toBeTruthy();
  });

  it("pauses and resumes an agent through the switch", async () => {
    mockReads({ agents: [BUILDER] });
    render(withUI(<OverseerV2 />));

    fireEvent.click(await screen.findByRole("switch", { name: "Pause builder" }));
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

    fireEvent.click(await screen.findByRole("button", { name: "Retire builder" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Retire builder?",
          target: "Agent builder",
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

    fireEvent.click(await screen.findByRole("button", { name: "Retire builder" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/retire", { ref: "builder" }),
    );
    expect(toast).toHaveBeenCalledWith(
      "Retired builder — paused 3 standing orders and 1 schedule.",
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

    fireEvent.click(await screen.findByRole("button", { name: "Revive archivist" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/agents/revive", { ref: "archivist" }),
    );
    expect(toast).toHaveBeenCalledWith(
      "Revived archivist — the agent is paused; resume it when it should run again. 2 standing orders and 0 schedules are still paused; re-enable them explicitly.",
      "success",
    );
  });

  it("keeps the row busy-safe when the write fails, and says what failed", async () => {
    mockReads({ agents: [BUILDER] });
    confirm.mockResolvedValue(true);
    postAction.mockRejectedValue(new Error("roster unavailable"));
    render(withUI(<OverseerV2 />));

    fireEvent.click(await screen.findByRole("button", { name: "Retire builder" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Failed to retire builder: roster unavailable", "error"),
    );
    // A write that did not land must not leave the control stuck.
    expect(screen.getByRole("button", { name: "Retire builder" })).toBeTruthy();
  });

  it("says why the owner has no retire control, instead of drawing a silent gap", async () => {
    mockReads({ agents: [OWNER, BUILDER] });
    render(withUI(<OverseerV2 />));

    await waitFor(() => expect(screen.getByText("owner")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Retire owner" })).toBeNull();
    expect(
      screen.getByTitle(
        "Agents name owner as the identity they report to; retiring it would leave them pointing at a retired one.",
      ),
    ).toBeTruthy();
  });
});

describe("the V2 Overseer row — a read that failed", () => {
  it("reports a failed runs read instead of an empty list", async () => {
    mockReads({ runsError: new Error("daemon unreachable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The runs could not be read")).toBeTruthy();
    expect(screen.queryByText("Nothing is running right now")).toBeNull();
  });

  it("reports a failed roster read instead of an empty fleet", async () => {
    mockReads({ agentsError: new Error("daemon unreachable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The roster could not be read")).toBeTruthy();
    expect(screen.queryByText("No agents configured")).toBeNull();
  });

  it("reports a failed help read instead of 'nobody needs help'", async () => {
    mockReads({ helpError: new Error("daemon unreachable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The open help requests could not be read")).toBeTruthy();
    expect(screen.queryByText("Nobody is asking for help")).toBeNull();
  });

  it("keeps the two sections that did answer", async () => {
    mockReads({ runs: [RUN], agents: [BUILDER], helpError: new Error("board unavailable") });
    render(withUI(<OverseerV2 />));

    expect(await screen.findByText("The open help requests could not be read")).toBeTruthy();
    expect(screen.getByText("sync catalog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retire builder" })).toBeTruthy();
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
    const icon = label.closest("td")?.querySelector("svg");
    expect(icon?.getAttribute("class")).toContain("text-status-info");
  });

  it("says it is waiting when the stream has delivered nothing significant", async () => {
    mockReads({});
    render(withUI(<OverseerV2 />));
    expect(await screen.findByText("Waiting for events")).toBeTruthy();
  });
});

describe("one implementation, two surfaces", () => {
  it("sends the SAME retirement confirmation from the legacy page and the V2 row", async () => {
    mockReads({ agents: [BUILDER] });
    render(
      withUI(
        <>
          <Overseer />
          <OverseerV2 />
        </>,
      ),
    );

    await waitFor(() => expect(screen.getByRole("button", { name: "Retire builder" })).toBeTruthy());
    fireEvent.click(screen.getByTitle("Retire agent"));
    fireEvent.click(screen.getByRole("button", { name: "Retire builder" }));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(confirm.mock.calls[0][0]).toEqual(confirm.mock.calls[1][0]);
  });

  it("prints the SAME event line on the legacy page and the V2 row", async () => {
    live.events = [
      {
        subject: "doctor.auto_repair",
        kind: "info",
        actor: "guardian-doctor",
        ts_unix_ms: 400,
        seq: 4,
        payload: { agent: "builder", delegate_to: "lead", reason: "tool denied" },
      },
      { kind: "council.consensus", actor: "chair", ts_unix_ms: 300, seq: 3 },
    ];
    mockReads({});
    render(
      withUI(
        <>
          <Overseer />
          <OverseerV2 />
        </>,
      ),
    );

    await waitFor(() =>
      expect(screen.getAllByText("builder · to lead · tool denied · doctor.auto_repair")).toHaveLength(2),
    );
    expect(screen.getAllByText("Council reached consensus")).toHaveLength(2);
  });
});
