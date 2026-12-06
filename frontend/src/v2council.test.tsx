// @vitest-environment jsdom
// The V2 Council row, the two components it shares with the legacy page, and the
// legacy page itself.
//
// WHAT THIS FILE IS
//
// V2-3d-4 moves the council's rules up to `lib/council.ts` + `lib/councilStore.ts`,
// writes the V2 surface (`components/v2/govern/council.tsx`), and turns the two
// things the legacy page drew by hand into shared V2 components:
//
//   - `CouncilSeatsDialog` — the membership editor. It was a hand-rolled
//     `role="dialog"` div, the file's whole entry on the `ds.v2` ledger;
//   - `CouncilLiveView` — the deliberation. Its seat monograms carried two raw
//     `oklch()` hues, the file's whole entry on the `tokens.v2` ledger.
//
// So the last describe block is the one that matters most: the legacy page
// renders the SAME dialog and the SAME deliberation as the V2 row. A copy would
// be a second implementation of both rules, and the two would drift.
//
// THE BEHAVIOUR IS THE SAME CONTRACT the legacy page had: the same endpoints, the
// same payloads, the same "a seat with no model cannot be saved", and the same
// store — a run seeded the instant Convene is pressed, and re-openable from the
// journal afterwards.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const { getJSON, postJSON, toast } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: vi.fn() }),
}));

import { CouncilV2 } from "@/components/v2/govern/council";
import { Council } from "@/features/council/components/Council";
import { COUNCIL_ROUND_CHOICES } from "@/lib/council";
import { hydrateCouncilRun, startCouncilRun } from "@/lib/councilStore";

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
  postJSON.mockReset();
  toast.mockReset();
  postJSON.mockResolvedValue({ saved: true });
});

const PLANNER = { seat: "Planner", model: "gpt-4o" };
const CRITIC = { seat: "Critic", model: "claude-opus" };

/** A journaled convening, as `/api/journal` answers it. */
function convened(corr: string, question: string, seq = 10) {
  return {
    id: `ev-${corr}`,
    seq,
    kind: "council.convened",
    correlation_id: corr,
    ts_unix_ms: 1_700_000_000_000,
    payload: { question, seats: ["Planner", "Critic"], rounds: 2 },
  };
}

/** Answer the three reads the surfaces make, with an optional failure each. */
function mockReads(
  over: {
    members?: unknown[];
    membersError?: Error;
    past?: unknown[];
    pastError?: Error;
    /** Fail the journal read only AFTER the membership read has answered. */
    pastErrorLate?: boolean;
    replay?: unknown[];
  } = {},
) {
  getJSON.mockImplementation(async (path: string, params?: Record<string, string>) => {
    if (path === "/api/council/members") {
      if (over.membersError) throw over.membersError;
      return { members: over.members ?? [PLANNER, CRITIC], count: (over.members ?? [PLANNER, CRITIC]).length };
    }
    if (path === "/api/journal" && params?.kind === "council.convened") {
      if (over.pastError && over.pastErrorLate) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        throw over.pastError;
      }
      if (over.pastError) throw over.pastError;
      return { events: over.past ?? [] };
    }
    if (path === "/api/journal" && params?.correlation_id) {
      return { events: over.replay ?? [] };
    }
    if (path === "/api/catalog") return { providers: [] };
    return {};
  });
}

describe("the V2 Council row — the table of seats", () => {
  it("draws who sits at the table, and opens the shared editor", async () => {
    mockReads();
    render(withUI(<CouncilV2 />));

    const table = await screen.findByRole("table", {
      name: "The seats on the council and the model that speaks for each",
    });
    expect(within(table).getByText("Planner")).toBeTruthy();
    expect(within(table).getByText("gpt-4o")).toBeTruthy();
    expect(within(table).getByText("Critic")).toBeTruthy();
    expect(within(table).getByText("claude-opus")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Edit seats/ }));
    const dialog = screen.getByRole("dialog", { name: "Council seats" });
    expect(within(dialog).getByRole("button", { name: "Choose the model for Planner" })).toBeTruthy();
  });

  it("counts the seats and the past convenings on its tiles", async () => {
    mockReads({ past: [convened("wc-old", "Postgres or SQLite?")] });
    render(withUI(<CouncilV2 />));

    const seats = await screen.findByTitle("The named models that deliberate as a panel");
    expect(seats.textContent).toContain("2");
    const past = screen.getByTitle("The most recent council.convened events the journal still holds");
    expect(past.textContent).toContain("1");
  });

  it("reports a failed membership read instead of telling the operator to buy a key", async () => {
    mockReads({ membersError: new Error("daemon unreachable") });
    render(withUI(<CouncilV2 />));

    expect(await screen.findByText("The council membership could not be read")).toBeTruthy();
    expect(screen.getByText(/an empty table here would mean you have no keyed providers/)).toBeTruthy();
    // The legacy page printed "No keyed providers — add an API key…" here.
    expect(screen.queryByText(/No keyed providers/)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();

    // And the retry is real.
    getJSON.mockImplementation(async (path: string) =>
      path === "/api/council/members" ? { members: [PLANNER] } : { events: [] },
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Planner")).toBeTruthy();
    expect(screen.queryByText("The council membership could not be read")).toBeNull();
  });

  it("says an empty council is an empty council, and offers the seat", async () => {
    mockReads({ members: [] });
    render(withUI(<CouncilV2 />));

    expect(await screen.findByText("No seats are configured")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Add a seat/ }));
    expect(screen.getByRole("dialog", { name: "Council seats" })).toBeTruthy();
  });

  it("nudges for a second seat when the council is a monologue", async () => {
    mockReads({ members: [PLANNER] });
    render(withUI(<CouncilV2 />));

    expect(await screen.findByText(/One seat means one opinion/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Add a seat/ }));
    expect(screen.getByRole("dialog", { name: "Council seats" })).toBeTruthy();
  });
});

describe("the V2 Council row — the question and its rounds", () => {
  it("says what the round count means, instead of leaving it in a tooltip", async () => {
    mockReads();
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    expect(screen.getByText("1 deliberation round after the opening positions.")).toBeTruthy();

    // The count the daemon REWRITES is not offered at all: `rounds <= 0` runs the
    // default of one deliberation round, so a "0" control would promise an
    // opening-only council and deliver a deliberating one.
    expect(screen.queryByRole("radio", { name: "0 rounds" })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "3 rounds" }));
    expect(screen.getByText("3 deliberation rounds after the opening positions.")).toBeTruthy();
  });

  it("offers exactly the round counts the shared rule allows", async () => {
    mockReads();
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    // The row draws the shared list and nothing else — a count the daemon would
    // rewrite (`rounds <= 0`) cannot reappear here as a control.
    const group = screen.getByRole("radiogroup", { name: "Deliberation rounds" });
    expect(within(group).getAllByRole("radio").map((r) => r.textContent)).toEqual(
      COUNCIL_ROUND_CHOICES.map(String),
    );
  });

  it("seeds the live view the instant Convene is pressed, and posts the round count", async () => {
    mockReads();
    postJSON.mockResolvedValue({ consensus: "Ship on Friday.", opinions: [] });
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Council question"), { target: { value: "Should we ship?" } });
    fireEvent.click(screen.getByRole("radio", { name: "3 rounds" }));
    fireEvent.click(screen.getByRole("button", { name: /Convene/ }));

    // The run exists before the POST answers.
    expect(screen.getByText("Convening the council…")).toBeTruthy();
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        "/api/council/ask",
        expect.objectContaining({ question: "Should we ship?", rounds: 3 }),
      ),
    );
    // The seats the operator sees are the ones the run was seeded with.
    expect(screen.getAllByText("gpt-4o").length).toBeGreaterThan(0);
  });

  it("reports an ask that failed, and says the verdict may still arrive", async () => {
    mockReads();
    postJSON.mockRejectedValue(new Error("request timed out"));
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Council question"), { target: { value: "Ship?" } });
    fireEvent.click(screen.getByRole("button", { name: /Convene/ }));

    expect(await screen.findByText("The council did not answer")).toBeTruthy();
    expect(screen.getByText(/the deliberation streams over events on its own/)).toBeTruthy();
    expect(toast).toHaveBeenCalledWith("request timed out", "error");
  });
});

describe("the V2 Council row — the seat editor", () => {
  it("posts the drafted membership and reports the models the daemon does not know", async () => {
    mockReads();
    postJSON.mockResolvedValue({ saved: true, unknown_models: ["nope-1"] });
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /Edit seats/ }));
    const dialog = screen.getByRole("dialog", { name: "Council seats" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/council/set", {
        members: [
          { seat: "Planner", model: "gpt-4o" },
          { seat: "Critic", model: "claude-opus" },
        ],
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Saved — unknown models: nope-1", "info"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("refuses to save a seat that names no model — the daemon refuses it too", async () => {
    mockReads();
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /Edit seats/ }));
    const dialog = screen.getByRole("dialog", { name: "Council seats" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Add seat/ }));

    expect(within(dialog).getByText("3 seats")).toBeTruthy();
    expect(within(dialog).getByText("Each seat must have a model selected.")).toBeTruthy();
    const save = within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it("keeps the dialog open when the write fails, instead of dropping the draft", async () => {
    mockReads();
    postJSON.mockRejectedValue(new Error("council unavailable"));
    render(withUI(<CouncilV2 />));

    await screen.findByRole("table");
    fireEvent.click(screen.getByRole("button", { name: /Edit seats/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("council unavailable", "error"));
    const dialog = screen.getByRole("dialog", { name: "Council seats" });
    expect(within(dialog).getByText("2 seats")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Choose the model for Critic" })).toBeTruthy();
  });
});

describe("the V2 Council row — the journal", () => {
  it("lists the past convenings as a table and replays one on click", async () => {
    const corr = "wc-past-1";
    mockReads({
      past: [convened(corr, "Postgres or SQLite?")],
      replay: [
        convened(corr, "Postgres or SQLite?", 10),
        {
          id: "ev-2",
          seq: 11,
          kind: "council.consensus",
          correlation_id: corr,
          payload: { consensus: "SQLite for a single node." },
        },
      ],
    });
    render(withUI(<CouncilV2 />));

    const table = await screen.findByRole("table", {
      name: "The council convenings the journal still holds, newest first",
    });
    const row = within(table)
      .getAllByRole("row")
      .filter((r) => r.textContent?.includes("Postgres or SQLite?"))[0];
    // The shape of the convening, in the columns that name it: 2 seats, 2 rounds.
    expect(within(row).getAllByText("2")).toHaveLength(2);

    fireEvent.click(within(row).getByRole("button", { name: /Postgres or SQLite\?/ }));
    expect(await screen.findByText("SQLite for a single node.")).toBeTruthy();
    expect(screen.getByText("Verdict reached")).toBeTruthy();
  });

  it("keeps the page up when the journal cannot be read", async () => {
    // The journal read is made to fail AFTER the membership read has answered.
    // The membership read clears its own error on success, so a journal failure
    // that reported itself through THAT error would be erased here by the luck
    // of which read settles last — and would take the page down in the field.
    // The rule must not depend on the settle order.
    mockReads({ pastError: new Error("journal unavailable"), pastErrorLate: true });
    render(withUI(<CouncilV2 />));

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    // The history strip is an extra: it must not take the council down with it.
    expect(
      screen.getByRole("table", { name: "The seats on the council and the model that speaks for each" }),
    ).toBeTruthy();
    // …and it must not borrow the membership's sentence for its own failure.
    expect(screen.queryByText("The council membership could not be read")).toBeNull();
    expect(screen.queryByRole("table", { name: /convenings the journal/ })).toBeNull();
  });
});

describe("the shared deliberation view", () => {
  it("prints the phase, the seats' states, the verdict and the dissent", async () => {
    mockReads({ members: [] });
    const corr = "wc-live-1";
    act(() => {
      startCouncilRun(corr, "Ship it?", [PLANNER, CRITIC], 1);
      hydrateCouncilRun(corr, [
        {
          id: "a",
          seq: 1,
          kind: "council.convened",
          correlation_id: corr,
          payload: { question: "Ship it?", seats: [PLANNER, CRITIC], rounds: 1 },
        },
        {
          id: "b",
          seq: 2,
          kind: "council.opinion",
          correlation_id: corr,
          payload: { seat: "Planner", model: "gpt-4o", round: 0, text: "Ship it." },
        },
        {
          id: "c",
          seq: 3,
          kind: "council.opinion",
          correlation_id: corr,
          payload: { seat: "Critic", model: "claude-opus", round: 0, text: "", error_text: "rate limited" },
        },
        {
          id: "d",
          seq: 4,
          kind: "council.consensus",
          correlation_id: corr,
          payload: { consensus: "Ship on Friday.", dissent: "Critic prefers Monday." },
        },
      ]);
    });

    render(withUI(<CouncilV2 />));

    expect(await screen.findByText("Verdict reached")).toBeTruthy();
    expect(screen.getByText("Ship on Friday.")).toBeTruthy();
    expect(screen.getByText("Critic prefers Monday.")).toBeTruthy();
    expect(screen.getByText("error: rate limited")).toBeTruthy();
    expect(screen.getByText("Opening positions")).toBeTruthy();
    // A seat that errored says so on its node too.
    expect(screen.getByTitle("error: rate limited")).toBeTruthy();
  });

  it("shows the research brief the panel was grounded in", async () => {
    mockReads({ members: [] });
    const corr = "wc-live-2";
    act(() => {
      hydrateCouncilRun(corr, [
        {
          id: "a",
          seq: 1,
          kind: "council.convened",
          correlation_id: corr,
          payload: { question: "q", seats: [PLANNER], rounds: 0 },
        },
        {
          id: "b",
          seq: 2,
          kind: "council.brief",
          correlation_id: corr,
          payload: { as_of: "2026-12-05", text: "RESEARCH BRIEF — live web results" },
        },
      ]);
    });

    render(withUI(<CouncilV2 />));
    expect(await screen.findByText("Research brief")).toBeTruthy();
    fireEvent.click(screen.getByText("Research brief"));
    expect(screen.getByText(/RESEARCH BRIEF — live web results/)).toBeTruthy();
  });
});

describe("one implementation, two surfaces", () => {
  it("opens the SAME seats dialog from the legacy page and the V2 row", async () => {
    mockReads();
    render(
      withUI(
        <>
          <Council />
          <CouncilV2 />
        </>,
      ),
    );

    await waitFor(() => expect(screen.getAllByText(/Planner:/)).toHaveLength(1));

    // The legacy action is "Edit"; the V2 one is "Edit seats" — two names, one
    // dialog, so neither query may be a substring of the other. They are opened
    // ONE AT A TIME: a Radix modal makes the rest of the page inert, so the
    // second trigger is not reachable while the first dialog is up.
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    let dialog = screen.getByRole("dialog", { name: "Council seats" });
    expect(within(dialog).getByRole("button", { name: "Choose the model for Planner" })).toBeTruthy();
    expect(within(dialog).getByText("2 seats")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Edit seats" }));
    dialog = screen.getByRole("dialog", { name: "Council seats" });
    expect(within(dialog).getByRole("button", { name: "Choose the model for Planner" })).toBeTruthy();
    expect(within(dialog).getByText("2 seats")).toBeTruthy();
  });

  it("draws the SAME deliberation on the legacy page and the V2 row", async () => {
    mockReads({ members: [PLANNER, CRITIC] });
    const corr = "wc-both-1";
    act(() => {
      hydrateCouncilRun(corr, [
        {
          id: "a",
          seq: 1,
          kind: "council.convened",
          correlation_id: corr,
          payload: { question: "Ship it?", seats: [PLANNER, CRITIC], rounds: 0 },
        },
        {
          id: "b",
          seq: 2,
          kind: "council.opinion",
          correlation_id: corr,
          payload: { seat: "Planner", model: "gpt-4o", round: 0, text: "Ship it." },
        },
        {
          id: "c",
          seq: 3,
          kind: "council.consensus",
          correlation_id: corr,
          payload: { consensus: "Ship on Friday." },
        },
      ]);
    });

    render(
      withUI(
        <>
          <Council />
          <CouncilV2 />
        </>,
      ),
    );

    await waitFor(() => expect(screen.getAllByText("Ship on Friday.")).toHaveLength(2));
    expect(screen.getAllByText("Verdict reached")).toHaveLength(2);
    expect(screen.getAllByText("Opening positions")).toHaveLength(2);
  });
});
