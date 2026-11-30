// @vitest-environment jsdom
// The V2 schedule form — the create/edit surface both consoles use.
//
// WHAT THIS FILE IS
//
// The legacy form had its own tests inside the legacy feature's test file
// (features/schedules/components/Schedules.test.tsx). The form MOVED to
// the V2 layer in V2-3c-2, so its tests moved with it: they are here now,
// written against the V2 markup — a Radix Select for the pickers, a Radix
// ToggleGroup for the target and the cadence, a `Field` for every input.
//
// The BEHAVIOUR is the same contract the legacy form had: the same daemon
// arguments, the same refusals (a managed sub-agent, a denied tool, a
// payload that does not parse), the same "an edit does not rewrite the
// cadence unless the timing controls were touched" rule.
//
// THE TWO SURFACES SHARE ONE FORM
//
// The last test in this file is the one that matters most: the legacy
// console page opens THIS form, not a copy of it. A copy would be a
// second implementation of the same rules, and the two would drift.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const postJSON = vi.fn();
const getJSON = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: vi.fn(),
}));

import { ScheduleForm, ScheduleFormDialog } from "@/components/v2/automate/schedule-form";
import { Schedules } from "@/features/schedules/components/Schedules";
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
  postJSON.mockResolvedValue({ id: "sch-1" });
  getJSON.mockReset();
});

/** Open a picker and choose one of its options. */
function pickOption(fieldLabel: string, option: RegExp | string) {
  fireEvent.click(screen.getByRole("combobox", { name: fieldLabel }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

/** The target the form is on. */
function chooseTarget(target: RegExp | string) {
  fireEvent.click(screen.getByRole("radio", { name: target }));
}

/** The cadence mode the form is on. */
function chooseMode(mode: string) {
  fireEvent.click(screen.getByRole("radio", { name: mode }));
}

describe("the V2 schedule form", () => {
  it("disables Create until an agent task is entered", () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    const create = screen.getByRole("button", { name: /Create schedule/ }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "Summarize runs" } });
    expect((screen.getByRole("button", { name: /Create schedule/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("posts an interval schedule (minutes → interval_sec)", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "ping" } });
    fireEvent.change(screen.getByLabelText("Interval amount"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", { intent: "ping", interval_sec: 900 }));
  });

  it("posts a continuous cycle schedule (minutes → cooldown_sec)", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "cycle repo-watch" } });
    chooseMode("cycle…");
    fireEvent.change(screen.getByLabelText("Cycle cooldown amount"), { target: { value: "45" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", { intent: "cycle repo-watch", cooldown_sec: 2700 }),
    );
  });

  it("edits an existing schedule into a continuous cycle", async () => {
    render(
      <ScheduleForm
        editId="sch-cycle"
        initialIntent="watch"
        initialMode="interval"
        initialIntervalSec={900}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    chooseMode("cycle…");
    fireEvent.change(screen.getByLabelText("Cycle cooldown amount"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("radio", { name: "hours" }));
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/edit", {
        id: "sch-cycle",
        intent: "watch",
        agent: "",
        target: "",
        cooldown_sec: 7200,
      }),
    );
  });

  it("posts the selected roster agent as structured schedule metadata", async () => {
    render(
      <ScheduleForm
        agents={[{ slug: "researcher", name: "Researcher", enabled: true }]}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "brief" } });
    pickOption("Roster agent", /Researcher/);
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        intent: "brief",
        agent: "researcher",
        interval_sec: 1800,
      }),
    );
  });

  it("does not offer managed sub-agents as direct schedule targets", async () => {
    render(
      <ScheduleForm
        agents={[
          { slug: "worker", name: "Worker", enabled: true, managed: true, kind: "subagent", direct_callable: false },
          { slug: "planner-child", name: "Planner Child", enabled: true, kind: "subagent" },
          { slug: "lead", name: "Lead", enabled: true },
        ]}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Roster agent" }).textContent).toContain("Lead (lead)"),
    );
    // The managed identities are IN the list, but they are not choosable.
    fireEvent.click(screen.getByRole("combobox", { name: "Roster agent" }));
    expect(screen.getByRole("option", { name: /Worker/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("option", { name: /Planner Child/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("option", { name: /Lead/ }).getAttribute("aria-disabled")).toBeNull();
    // Radix hides the rest of the page while a select is open, so the
    // picker is closed again before the form's own button is used.
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });

    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "brief" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        intent: "brief",
        agent: "lead",
        interval_sec: 1800,
      }),
    );
  });

  it("posts a system task schedule without requiring task instructions", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    chooseTarget(/System task/);
    expect(screen.getByLabelText("Schedule label")).toBeTruthy();
    expect(
      screen.getByText("Optional label only; the daemon runs the selected system task as a typed cron call."),
    ).toBeTruthy();
    // The single cadence confirmation line reflects the recommended cadence.
    await waitFor(() => expect(screen.getByText("every 24 hours")).toBeTruthy());
    fireEvent.click(screen.getByRole("radio", { name: "minutes" }));
    fireEvent.change(screen.getByLabelText("Interval amount"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "system_task",
        system_task: "catalog_sync",
        interval_sec: 3600,
      }),
    );
  });

  it("uses quiet recommended cadence for system task schedules until timing is edited", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    chooseTarget(/System task/);

    await waitFor(() => expect((screen.getByLabelText("Interval amount") as HTMLInputElement).value).toBe("24"));
    expect(screen.getByRole("radio", { name: "hours" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "system_task",
        system_task: "catalog_sync",
        interval_sec: 86400,
      }),
    );
  });

  it("applies daemon cron presets as typed system task schedules", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Artifact collect · every 6 hours" }));

    expect(screen.getByRole("radio", { name: /System task/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("combobox", { name: "System task" }).textContent).toContain("Artifact collect");
    expect((screen.getByLabelText("Schedule label") as HTMLTextAreaElement).value).toBe("Collect run artifacts");
    expect((screen.getByLabelText("Interval amount") as HTMLInputElement).value).toBe("6");
    expect(screen.getByRole("radio", { name: "hours" }).getAttribute("aria-checked")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "system_task",
        system_task: "artifact_collect",
        intent: "Collect run artifacts",
        interval_sec: 21600,
      }),
    );
  });

  it("uses backend-provided system task options", async () => {
    render(
      <ScheduleForm
        systemTasks={["memory_clean", "memory_tidy"]}
        systemTaskInfo={[
          {
            name: "memory_clean",
            label: "Memory clean",
            description: "Clear stale memory records.",
            category: "memory",
            executor: "daemon",
            effect_class: "memory_maintenance",
            uses_llm: false,
            effect: "Runs without waking an LLM agent.",
          },
          {
            name: "memory_tidy",
            label: "Memory tidy",
            description: "Run lightweight memory hygiene.",
            category: "memory",
            executor: "daemon",
            effect_class: "memory_maintenance",
            uses_llm: false,
            effect: "Tidy private memory in-process.",
          },
        ]}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    chooseTarget(/System task/);
    expect(screen.getByText("Clear stale memory records.")).toBeTruthy();
    expect(
      screen.getByText("daemon · memory · memory_maintenance · no LLM - Runs without waking an LLM agent."),
    ).toBeTruthy();
    pickOption("System task", /Memory tidy/);
    expect(screen.getByText("Run lightweight memory hygiene.")).toBeTruthy();
    expect(
      screen.getByText("daemon · memory · memory_maintenance · no LLM - Tidy private memory in-process."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "system_task",
        system_task: "memory_tidy",
        interval_sec: 1800,
      }),
    );
  });

  it("posts a workflow schedule with structured payload JSON", async () => {
    render(
      <ScheduleForm workflows={[{ name: "nightly-sync", enabled: true }]} onCreated={() => {}} onError={() => {}} />,
    );
    chooseTarget(/Workflow/);
    fireEvent.change(screen.getByLabelText("Workflow payload JSON"), { target: { value: '{"force":true}' } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "workflow",
        workflow: "nightly-sync",
        payload: { force: true },
        interval_sec: 1800,
      }),
    );
  });

  it("can bind a workflow schedule to an agent identity", async () => {
    render(
      <ScheduleForm
        agents={[{ slug: "ops", name: "Ops", enabled: true }]}
        workflows={[{ name: "nightly-sync", enabled: true }]}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    chooseTarget(/Workflow/);
    pickOption("Run as agent", /Ops/);
    fireEvent.change(screen.getByLabelText("Model override"), { target: { value: "gpt-5" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "workflow",
        workflow: "nightly-sync",
        agent: "ops",
        model: "gpt-5",
        interval_sec: 1800,
      }),
    );
  });

  it("rejects stale workflow run-as bindings to managed sub-agents before posting", async () => {
    const onError = vi.fn();
    render(
      <ScheduleForm
        editId="sch-managed"
        initialTarget="workflow"
        initialWorkflow="nightly-sync"
        initialAgent="worker"
        workflows={[{ name: "nightly-sync", enabled: true }]}
        agents={[{ slug: "worker", name: "Worker", enabled: true, kind: "subagent", direct_callable: false }]}
        onCreated={() => {}}
        onError={onError}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Run as agent" }).textContent).toContain("Worker (worker)");
    expect(screen.getByText("agent worker is a managed sub-agent")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith("agent worker is a managed sub-agent"));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("posts a tool schedule with structured payload JSON", async () => {
    render(
      <ScheduleForm tools={[{ name: "shell", description: "Run a command" }]} onCreated={() => {}} onError={() => {}} />,
    );
    chooseTarget(/Tool/);
    expect(screen.queryByLabelText("Model override")).toBeNull();
    // One cadence confirmation line, plus the typed payload contract under the payload field.
    expect(screen.getByText("every 30 minutes")).toBeTruthy();
    expect(screen.getAllByText("cron passes no tool payload").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Tool payload JSON"), { target: { value: '{"command":"echo scheduled"}' } });
    expect(screen.getAllByText(/cron passes object JSON tool payload/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        target: "tool",
        tool: "shell",
        payload: { command: "echo scheduled" },
        interval_sec: 1800,
      }),
    );
  });

  it("rejects agent-denied tool schedules before posting", async () => {
    const onError = vi.fn();
    render(
      <ScheduleForm
        agents={[{ slug: "ops", name: "Ops", enabled: true, tool_deny: ["shell"] }]}
        tools={[{ name: "shell", description: "Run a command" }]}
        onCreated={() => {}}
        onError={onError}
      />,
    );
    chooseTarget(/Tool/);
    pickOption("Run as agent", /Ops/);
    expect(screen.getByText("agent ops cannot schedule tool shell: agent tool denylist")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith("agent ops cannot schedule tool shell: agent tool denylist"),
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("rejects invalid tool payload JSON before posting", async () => {
    const onError = vi.fn();
    render(<ScheduleForm tools={[{ name: "shell" }]} onCreated={() => {}} onError={onError} />);
    chooseTarget(/Tool/);
    fireEvent.change(screen.getByLabelText("Tool payload JSON"), { target: { value: "{" } });
    expect(screen.getAllByText("invalid tool payload JSON").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining("Invalid tool payload JSON")));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("rejects invalid workflow payload JSON before posting", async () => {
    const onError = vi.fn();
    render(
      <ScheduleForm workflows={[{ name: "nightly-sync", enabled: true }]} onCreated={() => {}} onError={onError} />,
    );
    chooseTarget(/Workflow/);
    fireEvent.change(screen.getByLabelText("Workflow payload JSON"), { target: { value: "{" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining("Invalid workflow payload JSON")));
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("shows the invalid payload JSON contract inline while typing and clears it once valid", () => {
    render(
      <ScheduleForm workflows={[{ name: "nightly-sync", enabled: true }]} onCreated={() => {}} onError={() => {}} />,
    );
    chooseTarget(/Workflow/);
    fireEvent.change(screen.getByLabelText("Workflow payload JSON"), { target: { value: "{oops" } });
    // The payload contract renders inline: next to the cadence line and under the payload field.
    expect(screen.getAllByText("invalid workflow payload JSON").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Workflow payload JSON"), { target: { value: '{"force":true}' } });
    expect(screen.queryByText("invalid workflow payload JSON")).toBeNull();
    expect(screen.getByText("cron passes object JSON workflow payload")).toBeTruthy();
  });

  it("posts a daily schedule (HH:MM → at_minutes, every day)", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "briefing" } });
    chooseMode("daily at…");
    fireEvent.change(screen.getByLabelText("Daily time"), { target: { value: "09:30" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", { intent: "briefing", at_minutes: 570, days: 0 }),
    );
  });

  it("posts a window schedule with interval and time bounds", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "watch" } });
    chooseMode("within window…");
    fireEvent.change(screen.getByLabelText("Window interval amount"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Window start time"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText("Window end time"), { target: { value: "17:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/add", {
        intent: "watch",
        interval_sec: 1200,
        window_start: 540,
        window_end: 1020,
        days: 0,
      }),
    );
  });

  it("posts a one-shot schedule (datetime → once_at_unix)", async () => {
    render(<ScheduleForm onCreated={() => {}} onError={() => {}} />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "deploy" } });
    chooseMode("once at…");
    fireEvent.change(screen.getByLabelText("Once date and time"), { target: { value: "2030-01-02T03:04" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() => {
      const call = postJSON.mock.calls.find((c) => c[0] === "/api/schedule/add");
      expect(call).toBeTruthy();
      const args = call![1] as { intent: string; once_at_unix: number };
      expect(args.intent).toBe("deploy");
      expect(args.once_at_unix).toBe(Math.floor(Date.parse("2030-01-02T03:04") / 1000));
    });
  });

  it("surfaces a create error", async () => {
    postJSON.mockRejectedValueOnce(new Error("bad schedule"));
    const onError = vi.fn();
    render(<ScheduleForm onCreated={() => {}} onError={onError} />);
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: /Create schedule/ }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("bad schedule"));
  });
});

describe("the V2 schedule form (edit mode, M728)", () => {
  it("prefills the intent and labels the action Save changes", () => {
    render(<ScheduleForm editId="sch-7" initialIntent="old intent" onCreated={() => {}} onError={() => {}} />);
    expect((screen.getByLabelText("Agent task") as HTMLTextAreaElement).value).toBe("old intent");
    // The create label is gone; the edit label is shown.
    expect(screen.queryByRole("button", { name: /Create schedule/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Save changes/ })).toBeTruthy();
  });

  it("posts to schedule/edit with the id and the new intent + cadence", async () => {
    render(
      <ScheduleForm editId="sch-7" initialIntent="old intent" initialAgent="ops" onCreated={() => {}} onError={() => {}} />,
    );
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "new intent" } });
    chooseMode("daily at…");
    fireEvent.change(screen.getByLabelText("Daily time"), { target: { value: "06:15" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/edit", {
        id: "sch-7",
        intent: "new intent",
        agent: "ops",
        target: "",
        at_minutes: 375,
        days: 0,
      }),
    );
  });

  it("prefills existing cadence and does not rewrite timing unless changed", async () => {
    render(
      <ScheduleForm
        editId="sch-7"
        initialIntent="daily job"
        initialMode="daily"
        initialAtMinutes={570}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    expect((screen.getByLabelText("Daily time") as HTMLInputElement).value).toBe("09:30");
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "renamed daily job" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/edit", {
        id: "sch-7",
        intent: "renamed daily job",
        agent: "",
        target: "",
      }),
    );
  });

  it("posts cadence on edit after the timing controls are changed", async () => {
    render(
      <ScheduleForm
        editId="sch-7"
        initialIntent="daily job"
        initialMode="daily"
        initialAtMinutes={570}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Daily time"), { target: { value: "10:45" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/edit", {
        id: "sch-7",
        intent: "daily job",
        agent: "",
        target: "",
        at_minutes: 645,
        days: 0,
      }),
    );
  });

  it("prefills window cadence and does not rewrite timing unless changed", async () => {
    render(
      <ScheduleForm
        editId="sch-win"
        initialIntent="window job"
        initialMode="window"
        initialIntervalSec={1800}
        initialAtMinutes={540}
        initialEndMinutes={1020}
        initialDays={0}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    expect((screen.getByLabelText("Window interval amount") as HTMLInputElement).value).toBe("30");
    expect((screen.getByLabelText("Window start time") as HTMLInputElement).value).toBe("09:00");
    expect((screen.getByLabelText("Window end time") as HTMLInputElement).value).toBe("17:00");
    fireEvent.change(screen.getByLabelText("Agent task"), { target: { value: "renamed window job" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/edit", {
        id: "sch-win",
        intent: "renamed window job",
        agent: "",
        target: "",
      }),
    );
  });

  it("posts window cadence on edit after a window timing control changes", async () => {
    render(
      <ScheduleForm
        editId="sch-win"
        initialIntent="window job"
        initialMode="window"
        initialIntervalSec={1800}
        initialAtMinutes={540}
        initialEndMinutes={1020}
        initialDays={0}
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    fireEvent.change(screen.getByLabelText("Window end time"), { target: { value: "18:00" } });
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/schedule/edit", {
        id: "sch-win",
        intent: "window job",
        agent: "",
        target: "",
        interval_sec: 1800,
        window_start: 540,
        window_end: 1080,
        days: 0,
      }),
    );
  });

  it("calls onCreated after a successful edit", async () => {
    const onCreated = vi.fn();
    render(<ScheduleForm editId="sch-7" initialIntent="x" onCreated={onCreated} onError={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Save changes/ }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
  });
});

describe("the V2 schedule form is a real dialog", () => {
  it("opens the form inside a Radix dialog, with the target as a radiogroup", () => {
    render(
      <ScheduleFormDialog
        open
        onOpenChange={() => {}}
        title="New schedule"
        description="A cron-like job the daemon runs."
        onCreated={() => {}}
        onError={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(within(dialog).getByRole("radio", { name: /Agent task/ })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Create schedule/ })).toBeTruthy();
  });
});

describe("the legacy console page shares the V2 form", () => {
  it("opens the SAME form when the operator edits a schedule", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/schedules")
        return Promise.resolve({
          schedules: [{ id: "sch-legacy", intent: "legacy job", cadence: "every 2h", enabled: true }],
        });
      if (path === "/api/agents") return Promise.resolve({ profiles: [] });
      if (path === "/api/workflows") return Promise.resolve({ workflows: [] });
      if (path === "/api/tools_catalog") return Promise.resolve({ tools: [] });
      if (path === "/api/schedule/system_tasks") return Promise.resolve({ system_tasks: ["catalog_sync"] });
      return Promise.resolve({});
    });

    render(withUI(<Schedules />));
    await waitFor(() => expect(screen.getByText("legacy job")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Edit"));

    // The legacy page's Edit opens the V2 dialog — the same component the
    // V2 table uses, not a second implementation.
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: /Save changes/ })).toBeTruthy();
    expect((within(dialog).getByLabelText("Agent task") as HTMLTextAreaElement).value).toBe("legacy job");
  });
});
