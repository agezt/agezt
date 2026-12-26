// @vitest-environment jsdom
//
// The Autonomy page: the heartbeat with its controls (what each one sends, and that looking
// once works while it is paused), and the list of what happened by itself.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));
const subscribe = vi.fn(() => () => {});
vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: [], connected: true, subscribe }),
}));

import { AutonomyV2 } from "@/components/v2/automate/autonomy";
import { PulseControlV2 } from "@/components/v2/automate/pulse";
import { UIProvider } from "@/components/feedback";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

beforeAll(() => {
  // Radix measures and scrolls: jsdom has neither, and a missing scroll helper
  // must not take the dialog or the toggle group down.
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
  subscribe.mockClear();
  postAction.mockResolvedValue({ ok: true });
});

/** A running pulse, so the console renders its controls. */
function pulse(over: Record<string, unknown> = {}) {
  return {
    enabled: true,
    running: true,
    paused: false,
    beats: 12,
    cadence_ms: 30000,
    observers: ["self:health", "system:disk", "probe:ci"],
    ...over,
  };
}

describe("the V2 pulse console — the heartbeat", () => {
  it("renders nothing meaningful when pulse is disabled", async () => {
    getJSON.mockResolvedValue({ enabled: false });
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByText(/It is turned off/)).toBeTruthy());
  });

  it("shows running status with beats + observers, a cadence selector and a Pause button", async () => {
    getJSON.mockResolvedValue(pulse());
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByText(/It looks around every 30 seconds\..*12 looks since the start/)).toBeTruthy());
    expect(within(screen.getByRole("list", { name: "What it watches" })).getAllByRole("listitem")).toHaveLength(3);
    // The cadence is a real radio group now, not a row of pressed buttons.
    const group = screen.getByLabelText("How often it looks around");
    expect(within(group).getByRole("radio", { name: "Every 30 seconds" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByRole("button", { name: /Pause/ })).toBeTruthy();
  });

  it("pauses via /api/pulse/pause and re-reads status", async () => {
    getJSON
      .mockResolvedValueOnce(pulse({ beats: 5, cadence_ms: 60000 }))
      .mockResolvedValue(pulse({ paused: true, beats: 5, cadence_ms: 60000 }));
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByRole("button", { name: /Pause/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Pause/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/pause", {}),
    );
    await waitFor(() => expect(screen.getByText("Paused")).toBeTruthy());
  });

  it("resumes via /api/pulse/resume when paused", async () => {
    getJSON.mockResolvedValue(pulse({ paused: true, beats: 0 }));
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByRole("button", { name: /Resume/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Resume/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/resume", {}),
    );
  });

  it("triggers an on-demand heartbeat via /api/pulse/beat (M756)", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 7 }));
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByRole("button", { name: "Look now" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Look now" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/pulse/beat", {}));
  });

  it("offers Beat now even while paused (explicit override)", async () => {
    getJSON.mockResolvedValue(pulse({ paused: true, beats: 0 }));
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByRole("button", { name: "Look now" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Look now" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/pulse/beat", {}));
  });

  it("changes the cadence live via /api/pulse/cadence (M757)", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 4, cadence_ms: 60000 }));
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("How often it looks around");
    expect(within(group).getByRole("radio", { name: "Every minute" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(within(group).getByRole("radio", { name: "Every 5 minutes" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/cadence", { seconds: "300" }),
    );
  });

  it("shows a non-preset cadence as the current option", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 0, cadence_ms: 45000 })); // 45s, not a preset
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("How often it looks around");
    expect(within(group).getByText("Now every 45 seconds")).toBeTruthy();
    // No preset claims to be the current one.
    expect(
      within(group)
        .getAllByRole("radio")
        .every((radio) => radio.getAttribute("aria-checked") === "false"),
    ).toBe(true);
  });

  it("changes the proactivity dial live via /api/pulse/dial (M758)", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 1, dial: "balanced" }));
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("What it tells you");
    expect(
      within(group).getByRole("radio", { name: "What matters" }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(within(group).getByRole("radio", { name: "Everything" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/dial", { dial: "chatty" }),
    );
  });

  it("defaults the dial selector to balanced when status omits it", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 0 }));
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("What it tells you");
    expect(
      within(group).getByRole("radio", { name: "What matters" }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("shows a Flush digest button only when items are held, and flushes them (M761)", async () => {
    postAction.mockResolvedValue({ flushed: 3 });
    getJSON.mockResolvedValue(pulse({ beats: 5, digest_pending: 3 }));
    render(withUI(<PulseControlV2 />));
    const btn = await screen.findByRole("button", { name: "Send 3 held messages" });
    fireEvent.click(btn);
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/pulse/flush", {}));
  });

  it("hides the Flush digest button when the digest is empty", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 5, digest_pending: 0 }));
    render(withUI(<PulseControlV2 />));
    await screen.findByLabelText("What it tells you");
    expect(screen.queryByRole("button", { name: /held message/ })).toBeNull();
  });
});

describe("the V2 pulse console — the forms", () => {
  it("adds a disk watch in a real dialog via /api/pulse/watch (M767)", async () => {
    postAction.mockResolvedValue({ added: true, observer: "system:disk" });
    getJSON.mockResolvedValue(pulse({ beats: 2 }));
    render(withUI(<PulseControlV2 />));
    // The form stays off the main card until the disk dialog is opened.
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /a disk/ }));
    const dialog = screen.getByRole("dialog", { name: "Watch a disk" });
    expect(dialog).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Disk or folder"), {
      target: { value: "/data" },
    });
    fireEvent.change(within(dialog).getByLabelText("Warn when less than this is free, in percent"), {
      target: { value: "15" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Watch/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/watch", {
        path: "/data",
        min_pct: "15",
      }),
    );
  });

  it("adds a command-probe watch in a real dialog via /api/pulse/probe (M768)", async () => {
    postAction.mockResolvedValue({ added: true, observer: "probe:ci" });
    getJSON.mockResolvedValue(pulse({ beats: 2 }));
    render(withUI(<PulseControlV2 />));
    fireEvent.click(await screen.findByRole("button", { name: /a command/ }));
    const dialog = screen.getByRole("dialog", { name: "Watch a command" });
    expect(dialog).toBeTruthy();
    fireEvent.change(within(dialog).getByRole("textbox", { name: /^Name/ }), {
      target: { value: "ci" },
    });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /^Command/ }), {
      target: { value: "make test" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Watch/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/probe", {
        name: "ci",
        command: "make test",
      }),
    );
  });

  it("sets quiet hours in a real dialog via /api/pulse/quiet (M770)", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 1, quiet: { enabled: false } }));
    render(withUI(<PulseControlV2 />));
    fireEvent.click(await screen.findByRole("button", { name: "Set quiet hours" }));
    const dialog = screen.getByRole("dialog", { name: "Quiet hours" });
    expect(dialog).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("From hour to hour"), {
      target: { value: "22-7" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Set" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/quiet", { hours: "22-7" }),
    );
  });

  it("shows the active quiet window and clears it (M770)", async () => {
    getJSON.mockResolvedValue(
      pulse({ beats: 1, quiet: { enabled: true, start: 22, end: 7, spec: "22-7" } }),
    );
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByText("22:00 to 07:00")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Turn off quiet hours"));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/quiet", { hours: "" }),
    );
  });

  it("says so when the quiet hours could not be set, and keeps the dialog", async () => {
    getJSON.mockResolvedValue(pulse({ quiet: { enabled: false } }));
    postAction.mockRejectedValue(new Error("not two hours"));
    render(withUI(<PulseControlV2 />));
    fireEvent.click(await screen.findByRole("button", { name: "Set quiet hours" }));
    const dialog = screen.getByRole("dialog", { name: "Quiet hours" });
    fireEvent.change(within(dialog).getByLabelText("From hour to hour"), { target: { value: "x" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Set" }));
    expect(await screen.findByText("not two hours")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Quiet hours" })).toBeTruthy();
  });

  it("lists observers and removes a runtime-added watch via /api/pulse/unwatch (M769)", async () => {
    getJSON.mockResolvedValue(
      pulse({ beats: 2, observers: ["self:health", "probe:ci"], removable: ["probe:ci"] }),
    );
    render(withUI(<PulseControlV2 />));
    // Both observers are listed; only the runtime-added one offers a remove control.
    await waitFor(() => expect(screen.getByText("Its own health")).toBeTruthy());
    expect(screen.getByText("The command “ci”")).toBeTruthy();
    expect(screen.queryByLabelText("Stop watching its own health")).toBeNull();
    fireEvent.click(screen.getByLabelText("Stop watching the command “ci”"));
    // Confirm the modal, then it posts the unwatch.
    fireEvent.click(await screen.findByRole("button", { name: "Stop watching" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/unwatch", { name: "probe:ci" }),
    );
  });
});

describe("the list of what it did", () => {
  /** A feed the daemon might send. */
  function feed(items: Record<string, unknown>[], count = items.length) {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/autonomy") return Promise.resolve({ items, count });
      if (url === "/api/pulse") return Promise.resolve({ enabled: false });
      return Promise.resolve({});
    });
  }

  it("says what happened, to whom and with what result", async () => {
    feed([
      {
        seq: 7,
        kind: "info",
        subject: "doctor.auto_repair",
        category: "doctor",
        title: "a doctor run repaired an agent",
        detail: "builder · applied model, config_overrides",
        agent: "builder",
        root_agent: "builder",
        incident_id: "root-1",
        root_incident_id: "root-1",
        phase: "completed",
        mode: "degraded",
        ts_unix_ms: 1_700_000_000_000,
      },
    ]);
    render(withUI(<AutonomyV2 />));
    const list = await screen.findByRole("list", { name: "What it did" });
    expect(list).toBeTruthy();
    expect(within(list).getByText("A doctor is done with builder")).toBeTruthy();
    expect(
      within(list).getByText("Applied model, config_overrides"),
    ).toBeTruthy();
  });

  it("counts the categories on the filter chips", async () => {
    feed([
      { seq: 1, kind: "info", category: "skill", title: "a skill was learned" },
      { seq: 2, kind: "info", category: "skill", title: "another skill was learned" },
      { seq: 3, kind: "info", category: "pulse", title: "a briefing was sent" },
    ]);
    render(withUI(<AutonomyV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter by kind",
    });
    expect(within(chips).getByRole("button", { name: /^All/ }).textContent).toMatch(/All\s*3/);
    expect(within(chips).getByRole("button", { name: /^Skills/ }).textContent).toMatch(
      /Skills\s*2/,
    );
    expect(within(chips).getByRole("button", { name: /^Messages to you/ }).textContent).toMatch(
      /Messages to you\s*1/,
    );
  });

  it("filters the feed to one category", async () => {
    feed([
      { seq: 1, kind: "info", category: "skill", title: "a skill was learned" },
      { seq: 2, kind: "info", category: "pulse", title: "a briefing was sent" },
    ]);
    render(withUI(<AutonomyV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter by kind",
    });
    fireEvent.click(within(chips).getByRole("button", { name: /^Skills/ }));
    await waitFor(() =>
      expect(screen.queryByText("A briefing was sent")).toBeNull(),
    );
    expect(screen.getByText("A skill was learned")).toBeTruthy();
  });

  it("folds a burst of identical consecutive events into one row", async () => {
    feed([
      { seq: 1, kind: "info", category: "skill", title: "a skill was promoted" },
      { seq: 2, kind: "info", category: "skill", title: "a skill was promoted" },
      { seq: 3, kind: "info", category: "skill", title: "a skill was promoted" },
    ]);
    render(withUI(<AutonomyV2 />));
    const list = await screen.findByRole("list", { name: "What it did" });
    expect(within(list).getAllByText("A skill was promoted")).toHaveLength(1);
    expect(within(list).getByText(", 3 times")).toBeTruthy();
  });

  it("says so when nothing autonomous has happened yet", async () => {
    feed([]);
    render(withUI(<AutonomyV2 />));
    await waitFor(() => expect(screen.getByText("Nothing yet")).toBeTruthy());
  });

  it("renders the shared pulse console beside the list", async () => {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/pulse") return Promise.resolve(pulse({ beats: 2 }));
      if (url === "/api/autonomy") return Promise.resolve({ items: [], count: 0 });
      return Promise.resolve({});
    });
    render(withUI(<AutonomyV2 />));
    await waitFor(() => expect(screen.getByText("Heartbeat")).toBeTruthy());
    expect(screen.getByLabelText("How often it looks around")).toBeTruthy();
    expect(screen.getByLabelText("What it tells you")).toBeTruthy();
  });

  it("lists each repair with how it stands and its last step", async () => {
    feed([
      {
        seq: 9,
        kind: "info",
        subject: "agent.wake",
        category: "doctor",
        title: "an operator wake completed",
        detail: "infra-lead · operator wake completed",
        root_agent: "builder",
        incident_id: "child-1",
        root_incident_id: "root-1",
        parent_incident_id: "root-1",
        chain_depth: 1,
        phase: "completed",
        delegated_by: "lead",
        delegate_to: "infra-lead",
        ts_unix_ms: 50,
      },
    ]);
    render(withUI(<AutonomyV2 />));
    await waitFor(() => expect(screen.getByText(/How the repairs went/)).toBeTruthy());
    const repair = within(screen.getByRole("list", { name: "Repairs", hidden: true })).getByRole("listitem", { hidden: true });
    expect(within(repair).getByText("builder")).toBeTruthy();
    expect(within(repair).getByText("Answered")).toBeTruthy();
    expect(within(repair).getByText("infra-lead is done with what you woke it for")).toBeTruthy();
  });
});

