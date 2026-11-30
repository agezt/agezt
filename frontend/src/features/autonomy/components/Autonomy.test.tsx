// @vitest-environment jsdom
// The legacy Autonomy page — its own list.
//
// WHAT MOVED, AND WHY THIS FILE IS SMALLER
//
// The legacy page used to carry the whole proactive-heartbeat console: the
// dial, the cadence, the observer set, the three forms (a disk watch, a
// command probe, quiet hours) and a hand-rolled `role="dialog"` modal around
// each form.
//
// In V2-3c-4 that console MOVED to `components/v2/automate/pulse.tsx`, on the
// Radix primitives, and the derivations both consoles share moved UP to
// `lib/autonomy.ts`. The tests moved with the code: the pulse console's tests
// are now in `src/v2autonomy.test.tsx`, written against the V2 markup, and
// the shared derivations' tests are in `src/lib/autonomy.test.ts`.
//
// What stays here is the legacy page's own LIST — the strangler retires that
// in V2-4, when every surface that uses it has migrated.
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  waitFor,
} from "@testing-library/react";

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

import { Autonomy } from "@/features/autonomy/components/Autonomy";
import { UIProvider } from "@/components/ui/feedback";
import type { ReactNode } from "react";

function withUI(node: ReactNode) {
  return <UIProvider>{node}</UIProvider>;
}

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  subscribe.mockClear();
  postAction.mockResolvedValue({ ok: true });
});

describe("Autonomy", () => {
  it("renders doctor-category autonomy items from the curated feed", async () => {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/autonomy") {
        return Promise.resolve({
          items: [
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
            },
          ],
          count: 1,
        });
      }
      if (url === "/api/pulse") return Promise.resolve({ enabled: false });
      return Promise.resolve({});
    });
    render(withUI(<Autonomy />));
    await waitFor(() =>
    expect(screen.getAllByText("a doctor run repaired an agent").length).toBeGreaterThan(0),
    );
    expect(screen.getAllByText("doctor").length).toBeGreaterThan(0);
    expect(screen.getAllByText("repaired").length).toBeGreaterThan(0);
    expect(
      screen.getByText("builder · applied model, config_overrides"),
    ).toBeTruthy();
  });

  it("renders repair incident trees with root + hop lineage", async () => {
    getJSON.mockImplementation((url: string) => {
      if (url === "/api/autonomy") {
        return Promise.resolve({
          items: [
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
            {
              seq: 8,
              kind: "info",
              category: "doctor",
              title: "a config repair failed",
              detail: "builder · repair failed",
              root_agent: "builder",
              incident_id: "root-1",
              root_incident_id: "root-1",
              chain_depth: 0,
              phase: "failed",
              ts_unix_ms: 40,
            },
          ],
          count: 1,
        });
      }
      if (url === "/api/pulse") return Promise.resolve({ enabled: false });
      return Promise.resolve({});
    });
    render(withUI(<Autonomy />));
    await waitFor(() =>
      expect(screen.getByText("Repair incident trees")).toBeTruthy(),
    );
    expect(screen.getAllByText("builder").length).toBeGreaterThan(0);
    expect(screen.getByText("infra-lead")).toBeTruthy();
    expect(screen.getAllByText("operator").length).toBeGreaterThan(0);
    expect(screen.getAllByText("completed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("failed").length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        /delegated by lead · root builder · hop 1 · to infra-lead/,
      ),
    ).toBeTruthy();
  });
});
