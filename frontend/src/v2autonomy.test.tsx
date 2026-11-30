// @vitest-environment jsdom
// The V2 Autonomy row — the feed table and the pulse console both consoles use.
//
// WHAT THIS FILE IS
//
// The legacy Autonomy view was one 833-line file: the feed, the pulse console
// (dial, cadence, observers, three forms) and a hand-rolled `role="dialog"`
// modal wrapped around each form.
//
// In V2-3c-4 the pulse console MOVED to the V2 layer
// (`components/v2/automate/pulse.tsx`) on the Radix primitives, the feed
// became a TABLE (`components/v2/automate/autonomy.tsx`), and the shared
// derivations moved UP to `lib/autonomy.ts`. So the tests moved with them:
// they are here now, written against the V2 markup — Radix Dialogs for the
// three forms, Radix ToggleGroups for the dial and the cadence, and a `Field`
// for every input.
//
// THE BEHAVIOUR IS THE SAME CONTRACT the legacy console had: the same daemon
// bodies, the same refusals, the same runtime-only cadence and dial, and the
// same "Beat now works even while the pulse is paused".
//
// THE TWO SURFACES SHARE ONE CONSOLE
//
// The last test in this file is the one that matters most: the legacy console
// page renders THIS pulse console, not a copy of it. A copy would be a second
// implementation of the same rules, and the two would drift.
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
import { Autonomy } from "@/features/autonomy/components/Autonomy";
import { UIProvider } from "@/components/ui/feedback";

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
    await waitFor(() => expect(screen.getByText(/Pulse is disabled/)).toBeTruthy());
  });

  it("shows running status with beats + observers, a cadence selector and a Pause button", async () => {
    getJSON.mockResolvedValue(pulse());
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByText("running")).toBeTruthy());
    expect(screen.getByText(/12 beats · 3 observers/)).toBeTruthy();
    // The cadence is a real radio group now, not a row of pressed buttons.
    const group = screen.getByLabelText("Heartbeat cadence");
    expect(within(group).getByRole("radio", { name: "30s" }).getAttribute("aria-checked")).toBe(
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
    await waitFor(() => expect(screen.getByText("paused")).toBeTruthy());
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
    await waitFor(() => expect(screen.getByRole("button", { name: /Beat now/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Beat now/ }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/pulse/beat", {}));
  });

  it("offers Beat now even while paused (explicit override)", async () => {
    getJSON.mockResolvedValue(pulse({ paused: true, beats: 0 }));
    render(withUI(<PulseControlV2 />));
    await waitFor(() => expect(screen.getByRole("button", { name: /Beat now/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Beat now/ }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/pulse/beat", {}));
  });

  it("changes the cadence live via /api/pulse/cadence (M757)", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 4, cadence_ms: 60000 }));
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("Heartbeat cadence");
    expect(within(group).getByRole("radio", { name: "1m" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(within(group).getByRole("radio", { name: "5m" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/cadence", { seconds: "300" }),
    );
  });

  it("shows a non-preset cadence as the current option", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 0, cadence_ms: 45000 })); // 45s, not a preset
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("Heartbeat cadence");
    expect(within(group).getByText("45s")).toBeTruthy();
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
    const group = await screen.findByLabelText("Proactivity dial");
    expect(
      within(group).getByRole("radio", { name: /balanced/ }).getAttribute("aria-checked"),
    ).toBe("true");
    fireEvent.click(within(group).getByRole("radio", { name: /chatty/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/dial", { dial: "chatty" }),
    );
  });

  it("defaults the dial selector to balanced when status omits it", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 0 }));
    render(withUI(<PulseControlV2 />));
    const group = await screen.findByLabelText("Proactivity dial");
    expect(
      within(group).getByRole("radio", { name: /balanced/ }).getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("shows a Flush digest button only when items are held, and flushes them (M761)", async () => {
    postAction.mockResolvedValue({ flushed: 3 });
    getJSON.mockResolvedValue(pulse({ beats: 5, digest_pending: 3 }));
    render(withUI(<PulseControlV2 />));
    const btn = await screen.findByRole("button", { name: /Flush digest \(3\)/ });
    fireEvent.click(btn);
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/pulse/flush", {}));
  });

  it("hides the Flush digest button when the digest is empty", async () => {
    getJSON.mockResolvedValue(pulse({ beats: 5, digest_pending: 0 }));
    render(withUI(<PulseControlV2 />));
    await screen.findByLabelText("Proactivity dial");
    expect(screen.queryByRole("button", { name: /Flush digest/ })).toBeNull();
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
    const dialog = screen.getByRole("dialog", { name: "Watch disk" });
    expect(dialog).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Disk path"), {
      target: { value: "/data" },
    });
    fireEvent.change(within(dialog).getByLabelText("Alert under %"), {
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
    const dialog = screen.getByRole("dialog", { name: "Watch command" });
    expect(dialog).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Probe name"), {
      target: { value: "ci" },
    });
    fireEvent.change(within(dialog).getByLabelText("Probe command"), {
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
    fireEvent.click(await screen.findByRole("button", { name: "Set" }));
    const dialog = screen.getByRole("dialog", { name: "Quiet hours" });
    expect(dialog).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Quiet hours window"), {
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
    await waitFor(() => expect(screen.getByText("22:00–07:00")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Clear quiet hours"));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/quiet", { hours: "" }),
    );
  });

  it("lists observers and removes a runtime-added watch via /api/pulse/unwatch (M769)", async () => {
    getJSON.mockResolvedValue(
      pulse({ beats: 2, observers: ["self:health", "probe:ci"], removable: ["probe:ci"] }),
    );
    render(withUI(<PulseControlV2 />));
    // Both observers are listed; only the runtime-added one offers a remove control.
    await waitFor(() => expect(screen.getByText("self:health")).toBeTruthy());
    expect(screen.getByText("probe:ci")).toBeTruthy();
    expect(screen.queryByLabelText("Stop watching self:health")).toBeNull();
    fireEvent.click(screen.getByLabelText("Stop watching probe:ci"));
    // Confirm the modal, then it posts the unwatch.
    fireEvent.click(await screen.findByRole("button", { name: "Stop watching" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/pulse/unwatch", { name: "probe:ci" }),
    );
  });
});

describe("the V2 autonomy table", () => {
  /** A feed the daemon might send. */
  function feed(items: Record<string, unknown>[], count = items.length) {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/autonomy") return Promise.resolve({ items, count });
      if (url === "/api/pulse") return Promise.resolve({ enabled: false });
      return Promise.resolve({});
    });
  }

  it("renders the feed as a real table with its columns", async () => {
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
    const table = await screen.findByRole("table", {
      name: "The self-directed events the daemon recorded",
    });
    expect(table).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Category/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Event/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Detail/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /When/ })).toBeTruthy();
    expect(within(table).getByRole("columnheader", { name: /Lineage/ })).toBeTruthy();
    // The row says what happened, and what it said.
    expect(within(table).getByText("a doctor run repaired an agent")).toBeTruthy();
    expect(
      within(table).getByText("builder · applied model, config_overrides"),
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
      name: "Filter the autonomous events by category",
    });
    expect(within(chips).getByRole("button", { name: /^All/ }).textContent).toMatch(/All\s*3/);
    expect(within(chips).getByRole("button", { name: /^skill/ }).textContent).toMatch(
      /skill\s*2/,
    );
    expect(within(chips).getByRole("button", { name: /^pulse/ }).textContent).toMatch(
      /pulse\s*1/,
    );
  });

  it("filters the feed to one category", async () => {
    feed([
      { seq: 1, kind: "info", category: "skill", title: "a skill was learned" },
      { seq: 2, kind: "info", category: "pulse", title: "a briefing was sent" },
    ]);
    render(withUI(<AutonomyV2 />));
    const chips = await screen.findByRole("group", {
      name: "Filter the autonomous events by category",
    });
    fireEvent.click(within(chips).getByRole("button", { name: /^skill/ }));
    await waitFor(() =>
      expect(screen.queryByText("a briefing was sent")).toBeNull(),
    );
    expect(screen.getByText("a skill was learned")).toBeTruthy();
  });

  it("folds a burst of identical consecutive events into one row", async () => {
    feed([
      { seq: 1, kind: "info", category: "skill", title: "a skill was promoted" },
      { seq: 2, kind: "info", category: "skill", title: "a skill was promoted" },
      { seq: 3, kind: "info", category: "skill", title: "a skill was promoted" },
    ]);
    render(withUI(<AutonomyV2 />));
    const table = await screen.findByRole("table", {
      name: "The self-directed events the daemon recorded",
    });
    expect(within(table).getAllByText("a skill was promoted")).toHaveLength(1);
    expect(within(table).getByText("×3")).toBeTruthy();
  });

  it("says so when nothing autonomous has happened yet", async () => {
    feed([]);
    render(withUI(<AutonomyV2 />));
    await waitFor(() => expect(screen.getByText("Nothing autonomous yet")).toBeTruthy());
  });

  it("renders the shared pulse console above the feed", async () => {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/pulse") return Promise.resolve(pulse({ beats: 2 }));
      if (url === "/api/autonomy") return Promise.resolve({ items: [], count: 0 });
      return Promise.resolve({});
    });
    render(withUI(<AutonomyV2 />));
    // The SAME console the legacy page renders — not a copy of it.
    await waitFor(() => expect(screen.getByText("Proactive heartbeat")).toBeTruthy());
    expect(screen.getByLabelText("Heartbeat cadence")).toBeTruthy();
    expect(screen.getByLabelText("Proactivity dial")).toBeTruthy();
  });

  it("shows the repair incident trees for the doctor rows", async () => {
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
    await waitFor(() => expect(screen.getByText("Repair incident trees")).toBeTruthy());
    expect(screen.getAllByText("builder").length).toBeGreaterThan(0);
    expect(screen.getByText("infra-lead")).toBeTruthy();
  });
});

describe("the two consoles share one pulse console", () => {
  it("the legacy console page renders THIS pulse console", async () => {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/pulse") return Promise.resolve(pulse({ beats: 3 }));
      if (url === "/api/autonomy") return Promise.resolve({ items: [], count: 0 });
      return Promise.resolve({});
    });
    render(withUI(<Autonomy />));
    // The same controls, with the same labels — not a copy of them.
    await waitFor(() => expect(screen.getByText("Proactive heartbeat")).toBeTruthy());
    expect(screen.getByLabelText("Heartbeat cadence")).toBeTruthy();
    expect(screen.getByLabelText("Proactivity dial")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Beat now/ })).toBeTruthy();
  });
});
