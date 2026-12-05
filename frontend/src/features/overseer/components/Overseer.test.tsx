// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

const getJSON = vi.fn();
const postAction = vi.fn();
const confirm = vi.fn();
// `subscribe` is STABLE here, exactly as it is in production (`useEvents`
// returns a `useCallback`). A fresh arrow on every render made the dashboard's
// `[subscribe]` effect re-run on every render, so the mount fetch repeated for
// as long as the test double was mounted.
const liveEvents = vi.hoisted(() => {
  const listeners: ((e: unknown) => void)[] = [];
  return {
    events: [] as any[],
    listeners,
    subscribe: (fn: (e: unknown) => void) => {
      listeners.push(fn);
      return () => {
        const i = listeners.indexOf(fn);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
  };
});

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: vi.fn(), confirm: (...a: unknown[]) => confirm(...a) }),
}));

vi.mock("@/app/events", () => ({
  useEvents: () => ({
    events: liveEvents.events,
    connected: true,
    subscribe: liveEvents.subscribe,
  }),
}));

import { Overseer } from "@/features/overseer/components/Overseer";
import { overseerShouldRefresh } from "@/lib/oversight";
import { buildLiveRunContexts, liveWakeLabel } from "@/lib/liveruncontext";

const withPage = (node: ReactNode) => <div>{node}</div>;

afterEach(cleanup);

beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  postAction.mockResolvedValue({});
  confirm.mockReset();
  liveEvents.events = [];
  liveEvents.listeners.length = 0;
});

describe("buildLiveRunContexts", () => {
  it("folds live events into per-run agent, tool, model, and wake context", () => {
    const got = buildLiveRunContexts([
      {
        kind: "tool.invoked",
        correlation_id: "run-1",
        actor: "ops",
        ts_unix_ms: 300,
        payload: { tool: "shell.exec" },
      },
      {
        kind: "llm.request",
        correlation_id: "run-1",
        actor: "ops",
        ts_unix_ms: 200,
        payload: { model: "gpt-5" },
      },
      {
        kind: "task.received",
        correlation_id: "run-1",
        actor: "ops",
        ts_unix_ms: 100,
        payload: { intent: "sync catalog", wake_source: "schedule", schedule_id: "sch-sync" },
      },
    ]);

    expect(got["run-1"]).toEqual({
      agent: "ops",
      phase: "using tool",
      detail: "shell.exec",
      tool: "shell.exec",
      model: "gpt-5",
      wakeSource: "schedule",
      scheduleId: "sch-sync",
      lastEventMs: 300,
    });
    expect(liveWakeLabel(got["run-1"])).toBe("schedule sch-sync");
  });

  it("refreshes on supervisor-significant repair and retry events", () => {
    expect(overseerShouldRefresh({ subject: "doctor.auto_repair", kind: "info" } as any)).toBe(true);
    expect(overseerShouldRefresh({ kind: "agent.retry" } as any)).toBe(true);
    expect(overseerShouldRefresh({ kind: "llm.token" } as any)).toBe(false);
  });
});

describe("Overseer", () => {
  it("shows active run live context from the event stream", async () => {
    liveEvents.events = [
      {
        subject: "doctor.auto_repair",
        kind: "info",
        correlation_id: "repair-1",
        actor: "guardian-doctor",
        ts_unix_ms: 400,
        payload: {
          agent: "builder",
          delegate_to: "lead",
          reason: "tool denied",
        },
      },
      {
        kind: "tool.invoked",
        correlation_id: "run-1",
        actor: "ops",
        ts_unix_ms: 300,
        payload: { tool: "shell.exec" },
      },
      {
        kind: "llm.request",
        correlation_id: "run-1",
        actor: "ops",
        ts_unix_ms: 200,
        payload: { model: "gpt-5" },
      },
      {
        kind: "task.received",
        correlation_id: "run-1",
        actor: "ops",
        ts_unix_ms: 100,
        payload: { intent: "sync catalog", wake_source: "schedule", schedule_id: "sch-sync" },
      },
    ];
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/runs")
        return Promise.resolve({
          runs: [{ correlation_id: "run-1", status: "running", intent: "sync catalog", started_unix_ms: 100 }],
        });
      if (path === "/api/agents")
        return Promise.resolve({ profiles: [{ slug: "ops", enabled: true }] });
      if (path === "/api/board/help") return Promise.resolve({ open_help: [] });
      return Promise.resolve({});
    });

    render(withPage(<Overseer />));

    await waitFor(() => expect(screen.getByText("sync catalog")).toBeTruthy());
    expect(screen.getAllByText("ops").length).toBeGreaterThan(0);
    expect(screen.getByText("using tool")).toBeTruthy();
    expect(screen.getByText("tool shell.exec")).toBeTruthy();
    expect(screen.getByText(/schedule sch-sync/)).toBeTruthy();
    expect(screen.getByText("gpt-5")).toBeTruthy();
    expect(screen.getByText("builder · to lead · tool denied · doctor.auto_repair")).toBeTruthy();
  });

  it("shows retirement target, blast radius, and recovery before mutating", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/runs") return Promise.resolve({ runs: [] });
      if (path === "/api/agents") {
        return Promise.resolve({ profiles: [{ slug: "builder", enabled: true }] });
      }
      if (path === "/api/board/help") return Promise.resolve({ open_help: [] });
      return Promise.resolve({});
    });
    confirm.mockResolvedValue(false);
    render(withPage(<Overseer />));

    await waitFor(() => expect(screen.getByText("builder")).toBeTruthy());
    fireEvent.click(screen.getByText("Agent fleet & quick actions"));
    fireEvent.click(screen.getByTitle("Retire agent"));

    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      title: "Retire builder?",
      target: "Agent builder",
      impact: expect.stringContaining("standing orders and schedules"),
      recovery: expect.stringContaining("re-enabled explicitly"),
      confirmLabel: "Retire agent",
      danger: true,
    })));
    expect(postAction).not.toHaveBeenCalled();

    confirm.mockResolvedValue(true);
    fireEvent.click(screen.getByTitle("Retire agent"));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith(
      "/api/agents/retire",
      { ref: "builder" },
    ));
  });
});
