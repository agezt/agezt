// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const getJSON = vi.fn();
const postJSON = vi.fn();

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

import { UIProvider } from "@/components/ui/feedback";
import { Council } from "@/features/council/components/Council";
import { COUNCIL_ROUND_CHOICES } from "@/lib/council";

afterEach(cleanup);

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  getJSON.mockResolvedValue({
    members: [
      { seat: "Planner", model: "gpt-4o" },
      { seat: "Critic", model: "claude-opus" },
    ],
  });
  postJSON.mockResolvedValue({ saved: true });
});

describe("Council", () => {
  it("edits council members in the shared seats dialog instead of an inline settings panel", async () => {
    render(
      <UIProvider>
        <Council />
      </UIProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Planner:/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));

    // The dialog is the SHARED V2 one (V2-3d-4): this page no longer hand-rolls a
    // `role="dialog"` div, and its model picker is the shared V2 picker — so the
    // trigger is the real control, not a mock.
    const dialog = screen.getByRole("dialog", { name: "Council seats" });
    expect(within(dialog).getByRole("button", { name: "Choose the model for Planner" })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole("button", { name: /Add seat/ }));
    expect(within(dialog).getByText("3 seats")).toBeTruthy();

    // The built-in close of the Radix dialog, not the old modal's own button.
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Council seats" })).toBeNull();
  });

  it("lists past convenings from the journal and replays one on click", async () => {
    const convened = {
      id: "ev-1",
      seq: 10,
      kind: "council.convened",
      correlation_id: "wc-old",
      ts_unix_ms: Date.now() - 3_600_000,
      payload: { question: "Postgres or SQLite?", seats: ["Planner", "Critic"], rounds: 2 },
    };
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/council/members")
        return Promise.resolve({ members: [{ seat: "Planner", model: "gpt-4o" }, { seat: "Critic", model: "claude-opus" }] });
      if (path === "/api/journal" && params?.kind === "council.convened")
        return Promise.resolve({ events: [convened] });
      if (path === "/api/journal" && params?.correlation_id === "wc-old")
        return Promise.resolve({
          events: [
            convened,
            {
              id: "ev-2",
              seq: 11,
              kind: "council.consensus",
              correlation_id: "wc-old",
              payload: { consensus: "SQLite for a single node.", has_dissent: false },
            },
          ],
        });
      return Promise.resolve({});
    });

    render(
      <UIProvider>
        <Council />
      </UIProvider>,
    );

    // The history strip shows the past question with its seat/round shape.
    await waitFor(() => expect(screen.getByText("Postgres or SQLite?")).toBeTruthy());
    expect(screen.getByText(/2 seats · 2r/)).toBeTruthy();

    // Replaying folds its journaled events back into the live view — which is the
    // SHARED V2 deliberation view, so this asserts the legacy page renders it.
    fireEvent.click(screen.getByTitle("Postgres or SQLite?"));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/journal", expect.objectContaining({ correlation_id: "wc-old" })),
    );
    await waitFor(() => expect(screen.getByText("SQLite for a single node.")).toBeTruthy());
    expect(screen.getByText("Verdict reached")).toBeTruthy();
  });

  it("nudges for a second seat when the council is a monologue", async () => {
    getJSON.mockImplementation((path: string) =>
      path === "/api/council/members"
        ? Promise.resolve({ members: [{ seat: "Elder Alpha", model: "gpt-4o" }] })
        : Promise.resolve({}),
    );
    render(
      <UIProvider>
        <Council />
      </UIProvider>,
    );
    await waitFor(() => expect(screen.getByText(/One seat means one opinion/)).toBeTruthy());
    // The nudge opens the same seats dialog as the Edit action.
    fireEvent.click(screen.getByRole("button", { name: /Add a seat/ }));
    expect(screen.getByRole("dialog", { name: "Council seats" })).toBeTruthy();
  });

  it("offers exactly the round counts the shared rule allows", async () => {
    render(
      <UIProvider>
        <Council />
      </UIProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Planner:/)).toBeTruthy());
    // The legacy chip grid draws the SAME list the V2 row draws, and no count the
    // daemon rewrites: `rounds <= 0` runs its default of one deliberation round,
    // so the "0" chip this page used to offer promised a council it never ran.
    const group = screen.getByLabelText("Deliberation rounds");
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(
      COUNCIL_ROUND_CHOICES.map(String),
    );
  });

  it("convenes with the selected round count from the segmented control", async () => {
    render(
      <UIProvider>
        <Council />
      </UIProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Planner:/)).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Council question"), { target: { value: "Should we ship?" } });
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    fireEvent.click(screen.getByRole("button", { name: /Convene/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith(
        "/api/council/ask",
        expect.objectContaining({ question: "Should we ship?", rounds: 3 }),
      ),
    );
  });
});
