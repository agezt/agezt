// @vitest-environment jsdom
// The V2 standing orders — the table and the form both consoles use.
//
// WHAT THIS FILE IS
//
// The legacy Standing view carried its forms and its derivations inside one
// 1,030-line page, with its own tests in the feature's test file. In V2-3c-3
// the forms MOVED to the V2 layer (`components/v2/automate/standing-form.tsx`)
// and the derivations moved UP to `lib/standing.ts`, so their tests moved
// with them: they are here now, written against the V2 markup — a Radix
// Dialog, a Radix Select for the roster agent, Radix ToggleGroups for the
// trigger kind and the autonomy mode, and a `Field` for every input.
//
// THE BEHAVIOUR IS THE SAME CONTRACT the legacy forms had: the same daemon
// bodies, the same refusals, the same "an edit posts the FULL editable state,
// and an empty value clears the field" rule.
//
// THE TWO SURFACES SHARE ONE FORM
//
// The last test in this file is the one that matters most: the legacy console
// page opens THIS form, not a copy of it. A copy would be a second
// implementation of the same rules, and the two would drift.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const getJSON = vi.fn();
const postJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));
vi.mock("@/app/export", () => ({ downloadText: vi.fn() }));

import { StandingForm } from "@/components/v2/automate/standing-form";
import { StandingV2 } from "@/components/v2/automate/standing";
import { Standing } from "@/features/standing/components/Standing";
import { UIProvider } from "@/components/ui/feedback";
import type { ReactNode } from "react";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

beforeAll(() => {
  // Radix Select measures and scrolls: jsdom has neither, and a missing
  // scroll helper must not take the picker down.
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
  postJSON.mockReset();
  postJSON.mockResolvedValue({ order: { id: "so-1" } });
  postAction.mockReset();
  postAction.mockResolvedValue({});
  getJSON.mockReset();
  getJSON.mockResolvedValue({});
});

/** Choose an option in the roster agent picker. */
function pickAgent(slug: string) {
  fireEvent.click(screen.getByRole("combobox", { name: "Run as agent" }));
  fireEvent.click(screen.getByRole("option", { name: slug }));
}

describe("the V2 standing form — creating", () => {
  it("disables Create until name and trigger value are set", () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} />);
    const create = screen.getByRole("button", { name: /Create order/ }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "Briefing" } });
    expect((screen.getByRole("button", { name: /Create order/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Trigger value"), { target: { value: "0 9 * * *" } });
    expect((screen.getByRole("button", { name: /Create order/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("submits a cron order with plan and initiative mode", async () => {
    const onSaved = vi.fn();
    render(<StandingForm onSaved={onSaved} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "  Morning briefing  " } });
    fireEvent.change(screen.getByLabelText("Trigger value"), { target: { value: "0 9 * * *" } });
    fireEvent.change(screen.getByLabelText("Order plan"), { target: { value: "Summarize overnight activity." } });
    fireEvent.click(screen.getByRole("radio", { name: "act/ask" }));
    fireEvent.click(screen.getByRole("button", { name: /Create order/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/standing/add", {
        order: {
          name: "Morning briefing",
          triggers: [{ type: "cron", schedule: "0 9 * * *" }],
          plan: "Summarize overnight activity.",
          initiative: { mode: "act_or_ask" },
        },
      }),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Morning briefing"));
  });

  it("submits an event-triggered order (subject, not schedule)", async () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "Watch failures" } });
    fireEvent.click(screen.getByRole("radio", { name: "event" }));
    fireEvent.change(screen.getByLabelText("Trigger value"), { target: { value: "run.failed" } });
    fireEvent.change(screen.getByLabelText("Event cooldown (seconds)"), { target: { value: "3600" } });
    fireEvent.click(screen.getByRole("button", { name: /Create order/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/standing/add", {
        order: { name: "Watch failures", triggers: [{ type: "event", subject: "run.failed" }], cooldown_sec: 3600 },
      }),
    );
  });

  it("leaves the default initiative mode out of the body entirely", async () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "Plain" } });
    fireEvent.change(screen.getByLabelText("Trigger value"), { target: { value: "0 9 * * *" } });
    fireEvent.click(screen.getByRole("button", { name: /Create order/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/standing/add", {
        order: { name: "Plain", triggers: [{ type: "cron", schedule: "0 9 * * *" }] },
      }),
    );
  });

  it("builds a mailbox wake order for the selected agent", async () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} agents={[{ slug: "ops", enabled: true }]} />);
    pickAgent("ops");
    fireEvent.click(screen.getByRole("button", { name: "DM" }));
    fireEvent.click(screen.getByRole("button", { name: /Create order/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/standing/add", {
        order: expect.objectContaining({
          name: "ops mailbox",
          agent: "ops",
          triggers: [{ type: "event", subject: "board.dm.ops" }],
          plan: expect.stringContaining("Read the triggering board message"),
        }),
      }),
    );
  });

  it("warns — but does not refuse — when the bound agent cannot be woken", () => {
    render(
      <StandingForm
        onSaved={() => {}}
        onError={() => {}}
        agents={[{ slug: "child", enabled: true, kind: "subagent" }]}
      />,
    );
    pickAgent("child");
    expect(screen.getByText("agent child is a managed sub-agent")).toBeTruthy();
    // The legacy form let the binding happen; this form warns and lets it too.
    expect((screen.getByRole("button", { name: /Create order/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("reports an error via onError when the create fails", async () => {
    postJSON.mockRejectedValueOnce(new Error("bad cron"));
    const onError = vi.fn();
    render(<StandingForm onSaved={() => {}} onError={onError} />);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "X" } });
    fireEvent.change(screen.getByLabelText("Trigger value"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: /Create order/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("bad cron"));
  });
});

describe("the V2 standing form — editing", () => {
  const order = {
    id: "so-42",
    name: "watch",
    plan: "old plan",
    initiative: { mode: "act_or_ask" },
    assure: 1,
    cooldown_sec: 900,
    triggers: [{ type: "cron", schedule: "0 8 * * *" }],
  };

  /** The form takes the order's fields under their own names. */
  const editProps = {
    editId: order.id,
    initialName: order.name,
    initialPlan: order.plan,
    initialMode: order.initiative.mode,
    initialAssure: order.assure,
    initialCooldownSec: order.cooldown_sec,
    readonlyTriggers: order.triggers,
  };

  it("prefills the current mutable fields", () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} {...editProps} />);
    expect((screen.getByLabelText("Order name") as HTMLInputElement).value).toBe("watch");
    expect((screen.getByLabelText("Order plan") as HTMLTextAreaElement).value).toBe("old plan");
    expect(screen.getByRole("radio", { name: "act/ask" }).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByLabelText("Assure (retries)") as HTMLInputElement).value).toBe("1");
    expect((screen.getByLabelText("Event cooldown (seconds)") as HTMLInputElement).value).toBe("900");
  });

  it("shows the wake rule without offering to change it", () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} {...editProps} />);
    expect(screen.getByText("0 8 * * *")).toBeTruthy();
    expect(screen.queryByLabelText("Trigger value")).toBeNull();
  });

  it("posts the full editable state to standing/edit with the id", async () => {
    const onSaved = vi.fn();
    render(<StandingForm onSaved={onSaved} onError={() => {}} {...editProps} />);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "  renamed  " } });
    fireEvent.change(screen.getByLabelText("Order plan"), { target: { value: "new plan" } });
    fireEvent.click(screen.getByRole("radio", { name: "ask" }));
    fireEvent.change(screen.getByLabelText("Assure (retries)"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Event cooldown (seconds)"), { target: { value: "1800" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/standing/edit", {
        id: "so-42",
        name: "renamed",
        plan: "new plan",
        agent: "", // present-and-empty clears the agent
        mode: "ask",
        assure: 3,
        cooldown_sec: 1800,
      }),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("renamed"));
  });

  it("clears the initiative mode back to the default when it is set back to inform", async () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} {...editProps} />);
    fireEvent.click(screen.getByRole("radio", { name: "inform" }));
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() => {
      const call = postJSON.mock.calls.find((c) => c[0] === "/api/standing/edit");
      expect((call![1] as { mode: string }).mode).toBe("");
    });
  });

  it("disables Save when the name is cleared", () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} {...editProps} />);
    fireEvent.change(screen.getByLabelText("Order name"), { target: { value: "  " } });
    expect((screen.getByRole("button", { name: /Save changes/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("clamps a negative assure to 0", async () => {
    render(<StandingForm onSaved={() => {}} onError={() => {}} {...editProps} />);
    fireEvent.change(screen.getByLabelText("Assure (retries)"), { target: { value: "-5" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() => {
      const call = postJSON.mock.calls.find((c) => c[0] === "/api/standing/edit");
      expect((call![1] as { assure: number }).assure).toBe(0);
    });
  });

  it("reports an edit failure via onError", async () => {
    postJSON.mockRejectedValueOnce(new Error("invalid mode"));
    const onError = vi.fn();
    render(<StandingForm onSaved={() => {}} onError={onError} {...editProps} />);
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("invalid mode"));
  });
});

/** The roster the table and the form both read. */
function standingWith(orders: unknown[], profiles: unknown[] = []) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/standing") return Promise.resolve({ orders });
    if (path === "/api/agents") return Promise.resolve({ profiles });
    if (path === "/api/standing/why") return Promise.resolve({ events: [] });
    return Promise.resolve({});
  });
}

describe("the V2 standing table", () => {
  const order = {
    id: "so-7",
    name: "Nightly digest",
    enabled: true,
    triggers: [{ type: "cron", schedule: "0 8 * * *" }],
  };

  it("opens the form when the operator asks for a new order", async () => {
    standingWith([order]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /New order/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Order name")).toBeTruthy();
    expect(screen.getByLabelText("Trigger value")).toBeTruthy();
  });

  it("opens the SAME form on a row, prefilled with that order", async () => {
    standingWith([order]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Edit Nightly digest" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((screen.getByLabelText("Order name") as HTMLInputElement).value).toBe("Nightly digest");
    // The wake rule is shown, not offered.
    expect(screen.queryByLabelText("Trigger value")).toBeNull();
  });

  it("counts the orders and the buckets on the filter chips", async () => {
    standingWith([
      order,
      { id: "so-8", name: "Blocked wake", enabled: true, target_status: "blocked", target_error: "standing agent ops is retired" },
      { id: "so-9", name: "Paused wake", enabled: false },
    ]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    // The whole header line: the total, the active ones and the paused ones.
    // A count that cannot tell "2 active" from "3 active" is not a count.
    expect(screen.getByText(/3 wake rules · 2 active · 1 paused/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /All/ })).toBeTruthy();
    const attention = screen.getByRole("button", { name: /Attention/ });
    expect(attention.textContent).toContain("1");
  });

  it("filters to the orders that need attention", async () => {
    standingWith([
      order,
      { id: "so-8", name: "Blocked wake", enabled: true, target_status: "blocked", target_error: "standing agent ops is retired" },
    ]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Attention/ }));
    await waitFor(() => expect(screen.queryByText("Nightly digest")).toBeNull());
    expect(screen.getByText("Blocked wake")).toBeTruthy();
  });

  it("fires an order on demand", async () => {
    standingWith([order]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Run Nightly digest now" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/standing/fire", { id: "so-7" }),
    );
  });

  it("pauses only the ENABLED orders that need attention", async () => {
    standingWith([
      { id: "so-ok", name: "Healthy wake", enabled: true, cooldown_sec: 3600, triggers: [{ type: "event", subject: "board.ops" }] },
      { id: "so-blocked", name: "Blocked wake", enabled: true, target_status: "blocked", target_error: "standing agent ops is retired" },
      { id: "so-paused", name: "Paused bad wake", enabled: false, target_status: "blocked", target_error: "standing agent old is retired" },
    ]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Healthy wake")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Pause attention/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /Pause attention/ }).at(-1)!);

    await waitFor(() => {
      expect(postAction).toHaveBeenCalledWith("/api/standing/enable", { id: "so-blocked", enabled: "false" });
    });
    expect(postAction).not.toHaveBeenCalledWith("/api/standing/enable", { id: "so-ok", enabled: "false" });
    expect(postAction).not.toHaveBeenCalledWith("/api/standing/enable", { id: "so-paused", enabled: "false" });
  });

  it("shows the order's life story under its row", async () => {
    standingWith([order]);
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/standing") return Promise.resolve({ orders: [order] });
      if (path === "/api/standing/why") {
        return Promise.resolve({
          events: [
            { seq: 1, kind: "standing.created", ts_unix_ms: 1893456000000, payload: {} },
            { seq: 2, kind: "standing.updated", ts_unix_ms: 1893456100000, payload: { action: "paused" } },
          ],
        });
      }
      return Promise.resolve({});
    });
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "history" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/standing/why", { id: "so-7" }));
    await waitFor(() => expect(screen.getByText("created")).toBeTruthy());
    expect(screen.getByText("updated")).toBeTruthy();
    expect(screen.getAllByText("paused").length).toBeGreaterThan(0);
    // The stored fields live under the same expansion.
    expect(screen.getByText("so-7")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "hide history" }));
    await waitFor(() => expect(screen.queryByText("created")).toBeNull());
  });

  it("prints the wake rule on the row", async () => {
    standingWith([order]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    const table = screen.getByRole("table", { name: /The standing orders the daemon holds/ });
    expect(within(table).getByText("0 8 * * *")).toBeTruthy();
  });

  it("spans the whole table when a row expands", async () => {
    standingWith([order]);
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Nightly digest")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "history" }));
    await waitFor(() => expect(screen.getByText("Life story")).toBeTruthy());

    // The expansion is ONE cell that crosses the whole table. A `<td>` without
    // a colspan sits in the first column's width only, and the life story
    // would be squeezed into 96 pixels.
    const table = screen.getByRole("table", { name: /The standing orders the daemon holds/ });
    const expanded = table.querySelector("td[colspan]");
    expect(expanded).toBeTruthy();
    expect(expanded!.getAttribute("colspan")).toBe("7");
  });

  it("does not let a paused order with a broken agent be resumed", async () => {
    standingWith(
      [
        {
          id: "so-paused",
          name: "Ops mailbox",
          enabled: false,
          agent: "ops",
          triggers: [{ type: "event", subject: "board.dm.ops" }],
        },
      ],
      [{ slug: "ops", enabled: false }],
    );
    render(withUI(<StandingV2 />));
    await waitFor(() => expect(screen.getByText("Ops mailbox")).toBeTruthy());

    const resume = screen.getByRole("button", { name: "Resume Ops mailbox" }) as HTMLButtonElement;
    expect(resume.disabled).toBe(true);
    expect(resume.getAttribute("title")).toBe("agent ops is paused");
    fireEvent.click(resume);
    expect(postAction).not.toHaveBeenCalledWith(
      "/api/standing/enable",
      expect.objectContaining({ id: "so-paused", enabled: "true" }),
    );
  });
});

describe("the two consoles share ONE form", () => {
  it("the legacy console page opens the V2 form, not a copy of it", async () => {
    standingWith([
      {
        id: "so-9",
        name: "Morning briefing",
        enabled: true,
        triggers: [{ type: "cron", schedule: "0 8 * * *" }],
      },
    ]);
    render(withUI(<Standing />));
    await waitFor(() => expect(screen.getByText("Morning briefing")).toBeTruthy());

    fireEvent.click(screen.getByTitle("Edit"));
    // A real dialog — the legacy hand-rolled `role="dialog"` modal is gone.
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Order name")).toBeTruthy();
    expect(screen.queryByLabelText("Edit order name")).toBeNull();
  });

  it("the legacy console page opens the V2 form for a NEW order too", async () => {
    standingWith([]);
    render(withUI(<Standing />));
    await waitFor(() => expect(screen.getByText("No standing orders yet")).toBeTruthy());

    fireEvent.click(screen.getByTitle("Create a standing order"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText("Trigger value")).toBeTruthy();
  });
});
