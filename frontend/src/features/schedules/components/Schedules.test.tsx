// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";

const getJSON = vi.fn();
const postJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

import {
  Schedules,
  scheduleSelectedAgentIssue,
  scheduleIntentFieldHint,
  schedulePayloadContract,
  scheduleFormCadenceLabel,
} from "@/features/schedules/components/Schedules";
import {
  parseSchedulesJSON,
  scheduleActionTitle,
  untilLabel,
  scheduleCounts,
  scheduleTargetCounts,
  scheduleTargetMixLabel,
  scheduleTargetLabel,
  filterScheduleItems,
  scheduleAttentionReasons,
  scheduleAttentionCount,
  scheduleNeedsAttention,
  scheduleFireMeta,
  scheduleAgentManaged,
  scheduleToolAgentIssue,
  systemTaskExecutionLabel,
  systemTaskDisplayName,
  scheduleTargetHealthPassport,
  scheduleFrequencyIssue,
  scheduleSystemTaskPresetLabel,
  DUE_SOON_MS,
} from "@/lib/schedules";
import { UIProvider } from "@/components/ui/feedback";
import type { ReactNode } from "react";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

describe("untilLabel (M917)", () => {
  const now = 1_000_000_000_000;
  it("renders a coarse countdown, and overdue/now near zero", () => {
    expect(untilLabel(now - 5000, now)).toBe("overdue");
    expect(untilLabel(now + 5000, now)).toBe("now");
    expect(untilLabel(now + 45_000, now)).toBe("in 45s");
    expect(untilLabel(now + 12 * 60_000, now)).toBe("in 12m");
    expect(untilLabel(now + 3 * 3_600_000, now)).toBe("in 3h");
    expect(untilLabel(now + 2 * 24 * 3_600_000, now)).toBe("in 2d");
  });
});

describe("scheduleCounts (M917)", () => {
  const now = 1_000_000_000_000;
  it("tallies enabled/paused and due-within-the-hour (enabled only)", () => {
    const items = [
      { enabled: true, next_run_unix: (now + 10 * 60_000) / 1000 }, // due soon
      { enabled: true, next_run_unix: (now + 5 * 3_600_000) / 1000 }, // later
      { enabled: false, next_run_unix: (now + 60_000) / 1000 }, // paused → not due-soon
      { enabled: true }, // continuous/no next → enabled but not due-soon
    ];
    expect(scheduleCounts(items, now)).toEqual({ total: 4, enabled: 3, paused: 1, dueSoon: 1 });
    expect(DUE_SOON_MS).toBe(3_600_000);
  });
});

describe("schedule target/action labels", () => {
  it("classifies managed sub-agents from identity fields for schedule policy", () => {
    expect(scheduleAgentManaged({ kind: "subagent" })).toBe(true);
    expect(scheduleAgentManaged({ managed: true })).toBe(true);
    expect(scheduleAgentManaged({ direct_callable: false })).toBe(true);
    expect(scheduleAgentManaged({ kind: "custom" })).toBe(false);
    expect(scheduleSelectedAgentIssue("worker", [{ slug: "worker", kind: "subagent" }])).toBe("agent worker is a managed sub-agent");
    expect(scheduleSelectedAgentIssue("paused", [{ slug: "paused", enabled: false }])).toBe("agent paused is paused");
    expect(scheduleSelectedAgentIssue("ready", [{ slug: "ready", enabled: true }])).toBe("");
    expect(scheduleToolAgentIssue("shell", "ops", [{ slug: "ops", tool_deny: ["shell"] }])).toBe(
      "agent ops cannot schedule tool shell: agent tool denylist",
    );
    expect(scheduleToolAgentIssue("shell", "ops", [{ slug: "ops", tool_allow: ["memory"] }])).toBe(
      "agent ops cannot schedule tool shell: not in agent tool allowlist",
    );
    expect(scheduleToolAgentIssue("shell", "ops", [{ slug: "ops", tool_allow: ["shell"] }])).toBe("");
  });

  it("renders structured job targets without treating every schedule as identity instructions", () => {
    expect(scheduleTargetLabel({ target: "workflow", workflow: "nightly" })).toBe("workflow");
    expect(scheduleTargetLabel({ target: "system_task", system_task: "catalog_sync" })).toBe("system task");
    expect(scheduleTargetLabel({ target: "tool", tool: "shell" })).toBe("tool");
    expect(scheduleTargetLabel({ agent: "ops" })).toBe("agent wake");
    expect(scheduleActionTitle({ id: "s1", target: "workflow", workflow: "nightly", intent: "Nightly label" })).toBe("Run workflow nightly");
    expect(scheduleActionTitle({ id: "s2", target: "system_task", system_task: "catalog_sync" })).toBe("Run system task Catalog sync");
    expect(scheduleActionTitle({ id: "s3", target: "tool", tool: "shell" })).toBe("Run tool shell");
    expect(scheduleActionTitle({ id: "s4", agent: "ops", intent: "check disks" })).toBe("Wake ops: check disks");
  });

  it("summarizes schedule target mix for the cockpit band", () => {
    const counts = scheduleTargetCounts([
      { target: "" },
      { target: "workflow" },
      { target: "system_task" },
      { target: "tool" },
      {},
    ]);
    expect(counts).toEqual({ agent: 2, workflow: 1, systemTask: 1, tool: 1 });
    expect(scheduleTargetMixLabel(counts)).toBe("2 agent / 1 workflow / 1 system / 1 tool");
    expect(scheduleTargetMixLabel({ agent: 0, workflow: 0, systemTask: 0, tool: 0 })).toBe("none");
  });

  it("filters schedule rows by concrete cron target", () => {
    const rows: Parameters<typeof filterScheduleItems>[0] = [
      { id: "agent", target: "", intent: "wake" },
      { id: "workflow", target: "workflow", workflow: "nightly" },
      { id: "system", target: "system_task", system_task: "catalog_sync" },
      { id: "tool", target: "tool", tool: "shell" },
    ];
    expect(filterScheduleItems(rows, "all").map((s) => s.id)).toEqual(["agent", "workflow", "system", "tool"]);
    expect(filterScheduleItems(rows, "agent").map((s) => s.id)).toEqual(["agent"]);
    expect(filterScheduleItems(rows, "workflow").map((s) => s.id)).toEqual(["workflow"]);
    expect(filterScheduleItems(rows, "system_task").map((s) => s.id)).toEqual(["system"]);
    expect(filterScheduleItems(rows, "tool").map((s) => s.id)).toEqual(["tool"]);
    expect(filterScheduleItems(
      [
        { id: "ok", target: "workflow", workflow: "nightly" },
        { id: "missing", target: "workflow", workflow: "gone" },
        { id: "daemon-blocked", target: "workflow", workflow: "nightly", target_status: "blocked", target_error: "unknown workflow: nightly" },
        { id: "fast", target: "", intent: "wake", interval_sec: 60 },
      ],
      "attention",
      [],
      [{ name: "nightly" }],
    ).map((s) => s.id)).toEqual(["missing", "daemon-blocked", "fast"]);
  });

  it("reports whether the concrete cron target is still runnable", () => {
    expect(scheduleTargetHealthPassport({ target: "workflow", workflow: "nightly" }, [], [{ name: "nightly", enabled: true }], [])).toEqual({
      value: "target ready",
      detail: "workflow nightly will run under system identity",
      tone: "good",
    });
    expect(scheduleTargetHealthPassport(
      { target: "workflow", workflow: "nightly", target_status: "blocked", target_error: "unknown workflow: nightly" },
      [],
      [{ name: "nightly", enabled: true }],
      [],
    )).toEqual({
      value: "target blocked",
      detail: "unknown workflow: nightly",
      tone: "bad",
    });
    expect(scheduleTargetHealthPassport({ target: "workflow", workflow: "nightly" }, [], [{ name: "nightly", enabled: false }], [])).toEqual({
      value: "target paused",
      detail: "workflow nightly is disabled",
      tone: "bad",
    });
    expect(scheduleTargetHealthPassport({ target: "tool", tool: "shell", agent: "ops" }, [{ slug: "ops", tool_deny: ["shell"] }], [], [{ name: "shell" }])).toEqual({
      value: "target blocked",
      detail: "agent ops cannot schedule tool shell: agent tool denylist",
      tone: "bad",
    });
    expect(scheduleTargetHealthPassport({ target: "system_task", system_task: "catalog_sync" }, [], [], [], [{ name: "catalog_sync", label: "Catalog sync" }])).toEqual({
      value: "target ready",
      detail: "Catalog sync is available as a typed daemon task",
      tone: "good",
    });
    expect(scheduleTargetHealthPassport({ target: "", agent: "worker" }, [{ slug: "worker", kind: "subagent" }], [], [])).toEqual({
      value: "target blocked",
      detail: "agent worker is a managed sub-agent",
      tone: "bad",
    });
    expect(scheduleNeedsAttention({ target: "tool", tool: "shell", agent: "ops" }, [{ slug: "ops", tool_deny: ["shell"] }], [], [{ name: "shell" }])).toBe(true);
    expect(scheduleAttentionCount(
      [
        { id: "ok", target: "system_task", system_task: "catalog_sync", interval_sec: 86400 },
        { id: "bad", target: "tool", tool: "shell", agent: "ops" },
      ],
      [{ slug: "ops", tool_deny: ["shell"] }],
      [],
      [{ name: "shell" }],
      [{ name: "catalog_sync", recommended_interval_sec: 86400 }],
    )).toBe(1);
    expect(scheduleAttentionReasons(
      { target: "workflow", workflow: "nightly", interval_sec: 60, target_error: "unknown workflow: nightly" },
      [],
      [{ name: "nightly" }],
    )).toEqual(["unknown workflow: nightly"]);
  });

  it("flags schedules that are likely to be too chatty", () => {
    expect(
      scheduleFrequencyIssue(
        { target: "system_task", system_task: "catalog_sync", mode: "", interval_sec: 3600 },
        [{ name: "catalog_sync", label: "Catalog sync", recommended_interval_sec: 86400 }],
      ),
    ).toBe("Catalog sync is scheduled more often than its recommended cadence");
    expect(
      scheduleFrequencyIssue(
        { target: "system_task", system_task: "log_clean", mode: "", interval_sec: 3600 },
        [{ name: "log_clean", label: "Log clean", recommended_interval_sec: 86400 }],
      ),
    ).toBe("Log clean is scheduled more often than its recommended cadence");
    expect(scheduleFrequencyIssue({ target: "", mode: "", interval_sec: 60 })).toBe("agent wake schedule is very frequent");
    expect(
      scheduleFrequencyIssue(
        { target: "", mode: "", interval_sec: 3600, agent: "guardian" },
        [],
        [{ slug: "guardian", kind: "system" }],
      ),
    ).toBe("guardian is a system agent scheduled inside the guardian quiet window");
    expect(scheduleFrequencyIssue({ target: "system_task", system_task: "catalog_sync", mode: "", interval_sec: 86400 })).toBe("");
  });

  it("explains when the schedule text is a task versus an operator label", () => {
    expect(scheduleIntentFieldHint("agent")).toContain("task handed to the selected agent");
    expect(scheduleIntentFieldHint("workflow")).toContain("label only");
    expect(scheduleIntentFieldHint("system_task")).toContain("typed cron call");
    expect(scheduleIntentFieldHint("tool")).toContain("tool and payload define the call");
  });

  it("summarizes typed payload contracts for workflow and tool schedules", () => {
    expect(schedulePayloadContract("agent", "{}")).toBe("");
    expect(schedulePayloadContract("tool", "")).toBe("cron passes no tool payload");
    expect(schedulePayloadContract("tool", '{"command":"echo hi"}')).toBe("cron passes object JSON tool payload");
    expect(schedulePayloadContract("workflow", "[1,2]")).toBe("cron passes array JSON workflow payload");
    expect(schedulePayloadContract("tool", "{")).toBe("invalid tool payload JSON");
  });

  it("summarizes form cadence as a cron phrase before the schedule is saved", () => {
    expect(scheduleFormCadenceLabel("interval", "30", "minutes", "09:00", "09:00", "17:00", "")).toBe("every 30 minutes");
    expect(scheduleFormCadenceLabel("continuous", "2", "hours", "09:00", "09:00", "17:00", "")).toBe("cycle after 2 hours");
    expect(scheduleFormCadenceLabel("window", "15", "minutes", "09:00", "09:00", "17:00", "")).toBe("every 15 minutes in 09:00-17:00");
    expect(scheduleFormCadenceLabel("daily", "1", "hours", "08:30", "09:00", "17:00", "")).toBe("daily at 08:30");
    expect(scheduleFormCadenceLabel("once", "1", "hours", "08:30", "09:00", "17:00", "2026-01-01T12:00")).toBe("once at 2026-01-01T12:00");
  });

  it("summarizes typed fire metadata for recent firing rows", () => {
    expect(scheduleFireMeta({
      target: "workflow",
      workflow: "nightly-sync",
      agent: "ops",
      model: "gpt-5",
      schedule_id: "sch-1",
      duration_ms: 42.4,
    })).toEqual(["workflow nightly-sync", "as ops", "model gpt-5", "id sch-1", "42ms"]);
    expect(scheduleFireMeta({
      target: "system_task",
      system_task: "catalog_sync",
      executor: "daemon",
      category: "catalog",
      effect_class: "config_update",
      uses_llm: false,
    })).toEqual(["system Catalog sync", "daemon · catalog · config_update · no LLM"]);
    expect(scheduleFireMeta({ target: "tool", tool: "memory", agent: "scout" })).toEqual(["tool memory", "as scout"]);
  });

  it("uses system task metadata for human-readable maintenance job names", () => {
    expect(systemTaskDisplayName("catalog_sync")).toBe("Catalog sync");
    expect(systemTaskDisplayName("log_clean")).toBe("Log clean");
    expect(systemTaskDisplayName("memory_tidy", [{ name: "memory_tidy", label: "Memory tidy" }])).toBe("Memory tidy");
    expect(systemTaskDisplayName("custom_task", [])).toBe("custom_task");
    expect(scheduleSystemTaskPresetLabel("catalog_sync")).toBe("Catalog sync · every 24 hours");
    expect(scheduleSystemTaskPresetLabel("artifact_collect")).toBe("Artifact collect · every 6 hours");
    expect(scheduleSystemTaskPresetLabel("custom_task", [])).toBe("custom_task");
    expect(systemTaskExecutionLabel({ executor: "daemon", category: "catalog", effect_class: "config_update", uses_llm: false })).toBe("daemon · catalog · config_update · no LLM");
    expect(systemTaskExecutionLabel({ executor: "agent", category: "analysis", uses_llm: true })).toBe("agent · analysis · LLM");
  });
});

afterEach(cleanup);
beforeEach(() => {
  postJSON.mockReset();
  postJSON.mockResolvedValue({ id: "sch-1" });
  postAction.mockReset();
  postAction.mockResolvedValue({});
  getJSON.mockReset();
});

describe("parseSchedulesJSON (M749)", () => {
  it("reads a bare array and a {schedules:[…]} wrapper", () => {
    const row = { id: "x", intent: "ping", mode: "", interval_sec: 900, source: "operator", enabled: true };
    expect(parseSchedulesJSON(JSON.stringify([row]))).toHaveLength(1);
    expect(parseSchedulesJSON(JSON.stringify({ version: 1, schedules: [row] }))).toHaveLength(1);
  });

  it("rebuilds interval args (mode '' → interval_sec), dropping kernel fields", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ id: "x", source: "agent", enabled: false, fires: 4, intent: "ping", mode: "", interval_sec: 900 }]),
    );
    expect(out[0]).toEqual({ intent: "ping", interval_sec: 900 });
  });

  it("rebuilds daily args (at_minutes + days + tz)", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ intent: "brief", mode: "daily", at_minutes: 570, days: 0, tz: "Europe/Istanbul" }]),
    );
    expect(out[0]).toEqual({ intent: "brief", at_minutes: 570, days: 0, tz: "Europe/Istanbul" });
  });

  it("rebuilds window args (at_minutes→window_start, end_minutes→window_end, interval_sec)", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ intent: "watch", mode: "window", at_minutes: 540, end_minutes: 1020, interval_sec: 1800, days: 0 }]),
    );
    expect(out[0]).toEqual({ intent: "watch", window_start: 540, window_end: 1020, interval_sec: 1800, days: 0 });
  });

  it("rebuilds once args from once_at_unix, falling back to next_run_unix", () => {
    expect(parseSchedulesJSON(JSON.stringify([{ intent: "deploy", mode: "once", once_at_unix: 1893456000 }]))[0]).toEqual({
      intent: "deploy",
      once_at_unix: 1893456000,
    });
    expect(parseSchedulesJSON(JSON.stringify([{ intent: "deploy", mode: "once", next_run_unix: 1893456000 }]))[0]).toEqual({
      intent: "deploy",
      once_at_unix: 1893456000,
    });
  });

  it("keeps explicit model and roster agent metadata across cadence kinds", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ intent: "x", mode: "", interval_sec: 60, model: "deepseek-chat", agent: "researcher" }]),
    );
    expect(out[0]).toEqual({ intent: "x", interval_sec: 60, model: "deepseek-chat", agent: "researcher" });
  });

  it("keeps workflow target metadata without requiring agent identity instructions", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ mode: "", interval_sec: 60, target: "workflow", workflow: "nightly-sync", agent: "ops", model: "gpt-5", payload: { force: true } }]),
    );
    expect(out[0]).toEqual({
      interval_sec: 60,
      target: "workflow",
      workflow: "nightly-sync",
      agent: "ops",
      model: "gpt-5",
      payload: { force: true },
    });
  });

  it("keeps system task target metadata without requiring an intent prompt", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ mode: "", interval_sec: 86400, target: "system_task", system_task: "catalog_sync", agent: "ops", model: "gpt-5" }]),
    );
    expect(out[0]).toEqual({
      interval_sec: 86400,
      target: "system_task",
      system_task: "catalog_sync",
    });
  });

  it("keeps tool target metadata without requiring an intent prompt", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([{ mode: "", interval_sec: 300, target: "tool", tool: "shell", agent: "builder", model: "gpt-5-mini", payload: { command: "echo hi" } }]),
    );
    expect(out[0]).toEqual({
      interval_sec: 300,
      target: "tool",
      tool: "shell",
      agent: "builder",
      payload: { command: "echo hi" },
    });
  });

  it("keeps continuous cycle schedules and skips intentless or invalid-cadence entries", () => {
    const out = parseSchedulesJSON(
      JSON.stringify([
        { intent: "keep", mode: "", interval_sec: 60 },
        { intent: "alive", mode: "continuous", interval_sec: 60 },
        { mode: "", interval_sec: 60 }, // no intent
        { intent: "zero", mode: "", interval_sec: 0 }, // invalid interval
        { intent: "noonce", mode: "once" }, // once with no fire time
      ]),
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ intent: "keep", interval_sec: 60 });
    expect(out[1]).toEqual({ intent: "alive", cooldown_sec: 60 });
  });

  it("throws on invalid JSON, a non-array shape, or nothing re-addable", () => {
    expect(() => parseSchedulesJSON("nope")).toThrow();
    expect(() => parseSchedulesJSON('{"foo":1}')).toThrow(/expected an array/);
    expect(() => parseSchedulesJSON("[{}]")).toThrow(/agent task or typed target/);
  });
});

describe("Schedules fire-time preview (M744)", () => {
  const sched = {
    id: "sch-9",
    intent: "morning brief",
    cadence: "daily at 09:00",
    mode: "daily",
    enabled: true,
    next_run_unix: 1893456000,
  };

  it("toggles a forecast of next fire times from /api/schedule/test", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules") return Promise.resolve({ schedules: [sched] });
      if (path === "/api/schedule/test")
        return Promise.resolve({ forecasts: [{ unix: 1893456000 }, { unix: 1893542400 }] });
      return Promise.resolve({});
    });
    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("morning brief")).toBeTruthy());

    // Open the forecast.
    fireEvent.click(screen.getByRole("button", { name: "next fires" }));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/schedule/test", { id: "sch-9", count: "5" }),
    );
    // Two forecast rows render (numbered).
    await waitFor(() => expect(screen.getByText("1.")).toBeTruthy());
    expect(screen.getByText("2.")).toBeTruthy();

    // Toggle hides it.
    expect(screen.getByRole("button", { name: "hide fires" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "hide fires" }));
    await waitFor(() => expect(screen.queryByText("1.")).toBeNull());
  });
});

// The cockpit target filter is now a TabNav (role="tab"; label + count concatenated in the
// accessible name, e.g. "Workflow1"). Radix Tabs activate on pointer-down under jsdom.
// The target filter is a <Segmented> radiogroup — a plain button, so a click is
// enough. (It was a Radix Tabs trigger, which needed the pointer dance.)
const selectScheduleTab = (tab: HTMLElement) => {
  fireEvent.click(tab);
};

describe("Schedules job cards", () => {
  it("filters the schedule cockpit by target type", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [
            { id: "sch-agent", intent: "wake ops", cadence: "every 1h", enabled: true },
            { id: "sch-workflow", target: "workflow", workflow: "nightly-sync", cadence: "every 2h", enabled: true },
            { id: "sch-system", target: "system_task", system_task: "catalog_sync", cadence: "daily", enabled: true },
            { id: "sch-tool", target: "tool", tool: "shell", cadence: "every 3h", enabled: true },
          ],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [{ name: "nightly-sync" }] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [{ name: "shell" }] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      if (path === "/api/schedule/fires") return Promise.resolve({ fires: [] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("wake ops")).toBeTruthy());
    selectScheduleTab(screen.getByRole("radio", { name: /Workflow\s*1/ }));
    expect(screen.getByText("Run workflow nightly-sync")).toBeTruthy();
    expect(screen.queryByText("wake ops")).toBeNull();
    expect(screen.queryByText("Run system task Catalog sync")).toBeNull();
    expect(screen.queryByText("Run tool shell")).toBeNull();
  });

  it("filters the schedule cockpit to target or cadence attention", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [
            { id: "sch-ok", target: "workflow", workflow: "nightly-sync", cadence: "every 2h", enabled: true },
            { id: "sch-missing", target: "workflow", workflow: "gone-flow", cadence: "every 2h", enabled: true },
            { id: "sch-fast", target: "", intent: "ping", cadence: "every 1m", mode: "interval", interval_sec: 60, enabled: true },
          ],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [{ name: "nightly-sync" }] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      if (path === "/api/schedule/fires") return Promise.resolve({ fires: [] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("Run workflow nightly-sync")).toBeTruthy());
    // "attention" was a metric tile sitting on the very filter chip below it.
    // The chip is the one that both counts and narrows.
    const attentionTab = screen.getByRole("radio", { name: /Attention\s*2/ });
    expect(attentionTab).toBeTruthy();
    selectScheduleTab(attentionTab);
    expect(screen.queryByText("Run workflow nightly-sync")).toBeNull();
    expect(screen.getByText("Run workflow gone-flow")).toBeTruthy();
    expect(screen.getByText("ping")).toBeTruthy();
    expect(screen.getByText("workflow gone-flow is not registered")).toBeTruthy();
    // The bad-target chip carries the health detail as its title.
    expect(screen.getByTitle("workflow gone-flow is not registered")).toBeTruthy();
    expect(screen.getAllByText("agent wake schedule is very frequent").length).toBeGreaterThan(0);
  });

  it("pauses enabled attention schedules in bulk without touching healthy schedules", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [
            { id: "sch-ok", target: "workflow", workflow: "nightly-sync", cadence: "every 2h", enabled: true },
            { id: "sch-missing", target: "workflow", workflow: "gone-flow", cadence: "every 2h", enabled: true },
            { id: "sch-fast", target: "", intent: "ping", cadence: "every 1m", mode: "interval", interval_sec: 60, enabled: true },
            { id: "sch-paused-bad", target: "tool", tool: "gone-tool", cadence: "every 1h", enabled: false },
          ],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [{ name: "nightly-sync" }] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      if (path === "/api/schedule/fires") return Promise.resolve({ fires: [] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByRole("button", { name: /Pause attention/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Pause attention/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /Pause attention/ }).at(-1)!);

    await waitFor(() => {
      expect(postAction).toHaveBeenCalledWith("/api/schedule/enable", { id: "sch-missing", enabled: "false" });
      expect(postAction).toHaveBeenCalledWith("/api/schedule/enable", { id: "sch-fast", enabled: "false" });
    });
    expect(postAction).not.toHaveBeenCalledWith("/api/schedule/enable", { id: "sch-ok", enabled: "false" });
    expect(postAction).not.toHaveBeenCalledWith("/api/schedule/enable", { id: "sch-paused-bad", enabled: "false" });
  });

  it("uses the structured action as the primary row and keeps labels secondary", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [
            {
              id: "sch-workflow",
              intent: "Nightly label",
              model: "gpt-5",
              target: "workflow",
              workflow: "nightly-sync",
              cadence: "every 1h",
              enabled: true,
              next_run_unix: 1893456000,
            },
          ],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [{ name: "nightly-sync" }] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("Run workflow nightly-sync")).toBeTruthy());
    // Badge strip: target chip, workflow chip, model chip; the label stays secondary.
    expect(screen.getByTitle("job target: workflow")).toBeTruthy();
    expect(screen.getByTitle("runs workflow nightly-sync")).toBeTruthy();
    // The "targets: 1 workflow" tile is gone — the "Workflow 1" filter chip
    // says it, and clicking it does something.
    expect(screen.queryByText("targets")).toBeNull();
    expect(screen.getByRole("radio", { name: /Workflow\s*1/ })).toBeTruthy();
    expect(screen.getByText("model gpt-5")).toBeTruthy();
    expect(screen.getByText("label: Nightly label")).toBeTruthy();
    // The old narration blocks are gone.
    expect(screen.queryByText(/Execution manifest/)).toBeNull();
    expect(screen.queryByLabelText(/execution manifest/)).toBeNull();
    expect(screen.queryByLabelText(/schedule command strip/)).toBeNull();
    expect(screen.queryByText("Cronjob ledger")).toBeNull();
    expect(screen.queryByLabelText(/cronjob ledger/)).toBeNull();
    expect(screen.queryByText("Cronjob")).toBeNull();
    expect(screen.queryByText(/workflow contract/)).toBeNull();
    expect(screen.queryByText(/cron triggers workflow nightly-sync/)).toBeNull();
    expect(screen.queryByText("intent is label only")).toBeNull();
    // The row keeps one "details" disclosure whose KeyValue list carries the raw id
    // (Disclosure children stay mounted while collapsed).
    expect(screen.getByText("details")).toBeTruthy();
    expect(screen.getByText("sch-workflow")).toBeTruthy();
    fireEvent.click(screen.getByTitle("Edit"));
    expect((screen.getByLabelText("Model override") as HTMLInputElement).value).toBe("gpt-5");
  });

  it("shows recent schedule firings as structured actions", async () => {
    getJSON.mockImplementation((path: string, args?: Record<string, string>) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [
            {
              id: "sch-workflow",
              target: "workflow",
              workflow: "nightly-sync",
              cadence: "every 1h",
              enabled: true,
            },
          ],
        });
      if (path === "/api/schedule/fires") {
        return Promise.resolve({
          fires: [
            {
              schedule_id: "sch-workflow",
              correlation_id: "corr-1",
              action: "Run workflow nightly-sync",
              target: "workflow",
              workflow: "nightly-sync",
              agent: "ops",
              model: "gpt-5",
              status: "completed",
              fired_unix_ms: 1_893_456_000_000,
              duration_ms: 42,
            },
          ],
        });
      }
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [{ name: "nightly-sync" }] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("Recent firings")).toBeTruthy());
    expect(screen.getAllByText("Run workflow nightly-sync").length).toBeGreaterThan(0);
    expect(screen.getByText("completed")).toBeTruthy();
    expect(screen.getByText("workflow nightly-sync · as ops · model gpt-5 · id sch-workflow · 42ms")).toBeTruthy();
  });

  it("surfaces backend frequency warnings on schedule cards", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [
            {
              id: "sch-chatty",
              target: "system_task",
              system_task: "catalog_sync",
              cadence: "every 1h",
              mode: "",
              interval_sec: 3600,
              enabled: true,
              frequency_warning: "system task runs more frequently than its recommended cadence",
            },
          ],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      if (path === "/api/schedule/fires") return Promise.resolve({ fires: [] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("Run system task Catalog sync")).toBeTruthy());
    expect(screen.getByText("frequent")).toBeTruthy();
    expect(screen.getAllByText("system task runs more frequently than its recommended cadence").length).toBeGreaterThan(0);
  });
});

describe("Schedules bound agent state", () => {
  it("shows paused bound agents and blocks unsafe resume", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [{ id: "sch-paused", intent: "agent brief", cadence: "every 2h", enabled: false, agent: "ops" }],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [{ slug: "ops", enabled: false }] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("Wake ops: agent brief")).toBeTruthy());

    expect(screen.getByTitle("runs as ops")).toBeTruthy();
    expect(screen.getByText("is paused")).toBeTruthy();

    const resume = screen.getAllByTitle("agent ops is paused").find((el) => el.tagName === "BUTTON") as HTMLButtonElement;
    expect(resume.disabled).toBe(true);
    fireEvent.click(resume);
    expect(postAction).not.toHaveBeenCalledWith(
      "/api/schedule/enable",
      expect.objectContaining({ id: "sch-paused", enabled: "true" }),
    );
  });

  it("blocks resume for kind-only sub-agents bound to a schedule", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [{ id: "sch-child", intent: "child brief", cadence: "every 2h", enabled: false, agent: "planner-child" }],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [{ slug: "planner-child", kind: "subagent", enabled: true }] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("Wake planner-child: child brief")).toBeTruthy());

    expect(screen.getByText("is a managed sub-agent")).toBeTruthy();
    const resume = screen.getAllByTitle("agent planner-child is a managed sub-agent").find((el) => el.tagName === "BUTTON") as HTMLButtonElement;
    expect(resume.disabled).toBe(true);
  });
});
