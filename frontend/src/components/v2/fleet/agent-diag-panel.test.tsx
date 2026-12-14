// @vitest-environment jsdom
// The Diagnostics panel — the calm health line, the folded wake/health/repair
// wall, the posture tiles, the runtime-policy overlay, the last failed run and
// the three evidence lists. The capability form under it has its own file
// (`agent-diag-capability.test.tsx`); the shell that hands this panel its folds
// is `v2agentdetail.test.tsx`.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7g moves the tab up out of `agentdetail/DiagTab.tsx`, and three things
// changed shape on the way:
//
//   1. The legacy `Disclosure` kept its children mounted while closed. The V2
//      `Accordion` mounts a panel only while it is open, so every test that
//      reads a row inside the fold opens it first.
//   2. The dashboard's `Stat` became the V2 `StatTile`, and its four numbers
//      are asserted through the tile rather than by whichever "allowed" the
//      query happened to find.
//   3. The self-repair workbench (`components/AgentRepair.tsx`) used to sit
//      beside the tab in the adapter; it is now rendered by this panel, under
//      the three evidence lists, and still imports from its shared home.
//
// The repair request is a WRITE with a path and a payload, so the assertions
// here ask the DOM for the body and for the daemon's own toast strings.
import type { ComponentProps } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const mocked = vi.hoisted(() => ({
  postJSON: vi.fn(),
  getJSON: vi.fn(),
  openIncident: vi.fn(),
  streamRun: vi.fn(),
}));
vi.mock("@/app/api", () => ({
  postJSON: (...a: unknown[]) => mocked.postJSON(...a),
  getJSON: (...a: unknown[]) => mocked.getJSON(...a),
}));
vi.mock("@/lib/incidentnav", () => ({ openIncident: (...a: unknown[]) => mocked.openIncident(...a) }));
vi.mock("@/lib/chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/chat")>();
  return { ...actual, streamRun: (...a: unknown[]) => mocked.streamRun(...a) };
});

import { UIProvider } from "@/components/ui/feedback";
import { AgentDiagPanel } from "@/components/v2/fleet/agent-diag-panel";
import { clip, fmtDateTime, fmtTime } from "@/app/utils";
import { type AgentProfile } from "@/lib/agentshared";
import {
  type AgentConfigOverrideSummary,
  type AgentHealthSnapshot,
  type AgentRepairSnapshot,
  type AgentRepairStatus,
  type RunLite,
} from "@/lib/agentdetail";
import {
  type AgentPermissionsSnapshot,
  type ApprovalDecision,
  type PolicyDecision,
  type PolicyStats,
  type ToolInvocation,
} from "@/lib/agentdetailshared";
import { type WakeAccessSummary } from "@/lib/agentdetailcapability";

// Radix measures and positions: jsdom has neither, and a missing helper must
// not take the panel down.
beforeAll(() => {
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
  mocked.postJSON.mockReset();
  mocked.postJSON.mockResolvedValue({});
  mocked.getJSON.mockReset();
  mocked.openIncident.mockReset();
  mocked.streamRun.mockReset();
  mocked.streamRun.mockResolvedValue(undefined);
});

function profile(over: Partial<AgentProfile> = {}): AgentProfile {
  return { slug: "ops", name: "Ops", enabled: true, ...over } as AgentProfile;
}

function wake(over: Partial<WakeAccessSummary> = {}): WakeAccessSummary {
  return {
    status: "direct",
    passport: "direct wake",
    detail: "Operator, schedule, channel, and delegation wake paths are available.",
    tone: "good",
    operatorAllowed: true,
    scheduleAllowed: true,
    channelAllowed: true,
    delegationAllowed: true,
    delegationDetail: "any lead",
    ...over,
  };
}

function health(over: Partial<AgentHealthSnapshot> = {}): AgentHealthSnapshot {
  return { state: "healthy", label: "healthy", detail: "agent is healthy", ...over };
}

function overrides(over: Partial<AgentConfigOverrideSummary> = {}): AgentConfigOverrideSummary {
  return { runtime: [], generic: [], ...over };
}

function repair(over: Partial<AgentRepairSnapshot> = {}): AgentRepairSnapshot {
  return { state: "idle", label: "repair idle", detail: "no repair running", ...over };
}

function permissions(over: Partial<AgentPermissionsSnapshot> = {}): AgentPermissionsSnapshot {
  return { permissions: [], config_entries: [], ...over };
}

function panel(props: Partial<ComponentProps<typeof AgentDiagPanel>> = {}) {
  const onChanged = vi.fn();
  render(
    <UIProvider>
      <AgentDiagPanel
        slug="ops"
        profile={profile()}
        posture={null}
        askPolicy={null}
        edictLevels={{}}
        toolCatalog={[]}
        agentPermissions={permissions()}
        wakePolicy={wake()}
        denials={[]}
        approvals={[]}
        toolErrors={[]}
        health={health()}
        overrides={overrides()}
        repair={repair()}
        repairStatus={null}
        busy={false}
        runs={0}
        onChanged={onChanged}
        {...props}
      />
    </UIProvider>,
  );
  return { onChanged };
}

async function openFold() {
  fireEvent.click(await screen.findByRole("button", { name: /Health, policy & repair detail/ }));
}

function policyVerdict(label: string): string {
  return screen.getByText(label).parentElement?.firstElementChild?.textContent?.trim() ?? "";
}

function repairCell(label: string): string {
  return screen.getByText(label).parentElement?.lastElementChild?.textContent?.trim() ?? "";
}

function tileValue(label: string): string {
  const plate = screen
    .getAllByText(label)
    .map((el) => el.parentElement?.parentElement)
    .find((el) => el?.querySelector("span.font-display") != null);
  return plate?.querySelector("span.font-display")?.textContent?.trim() ?? "";
}

describe("the calm lead and the fold", () => {
  it("draws one health line before any fold opens and keeps the wall folded", () => {
    panel({ health: health({ state: "healthy", label: "healthy", detail: "3 runs, no failures" }) });

    expect(screen.getByText("Capability control")).toBeTruthy();
    expect(screen.getAllByText("healthy").length).toBe(1);
    expect(screen.getAllByText("healthy")[0].className).toContain("text-status-good");
    expect(screen.getByText("3 runs, no failures")).toBeTruthy();
    expect(screen.getByTitle("3 runs, no failures")).toBeTruthy();

    const trigger = screen.getByRole("button", { name: /Health, policy & repair detail/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Repair operations")).toBeNull();
    expect(screen.queryByText("runtime policy overlay")).toBeNull();

    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Repair operations")).toBeTruthy();
    expect(screen.getAllByText("healthy").length).toBe(2);
  });

  it("hands the capability form the same profile and slug without a second Save", () => {
    panel();

    // One capability form, one Save — the fold's wall has no second writer.
    expect(screen.getAllByRole("button", { name: "Save" }).length).toBe(1);
    expect(screen.getByRole("radiogroup", { name: "Trust ceiling" })).toBeTruthy();
  });
});

describe("the wake-policy card", () => {
  it("prints the four wake gates, their verdicts and the delegation note", async () => {
    panel({
      wakePolicy: wake({
        status: "managed",
        detail: "managed by lead",
        tone: "warn",
        operatorAllowed: false,
        scheduleAllowed: false,
        channelAllowed: false,
        delegationAllowed: true,
        delegationDetail: "manager: lead",
      }),
    });

    await openFold();

    expect(screen.getByText("managed")).toBeTruthy();
    expect(screen.getByText("managed by lead")).toBeTruthy();
    expect(policyVerdict("operator")).toBe("blocked");
    expect(policyVerdict("schedule")).toBe("blocked");
    expect(policyVerdict("channel")).toBe("blocked");
    expect(policyVerdict("delegation")).toBe("allowed");
    expect(screen.getByText("manager: lead")).toBeTruthy();
  });
});

describe("the health card", () => {
  it("prints the doctor, self-repair, escalation, last failure and only four config issues", async () => {
    panel({
      health: health({
        state: "degraded",
        label: "degraded",
        detail: "2 failures in the window",
        doctorAgent: "guardian-doctor",
        selfRepairEnabled: true,
        escalateTo: "lead",
        lastFailureMs: Date.now() - 5 * 60_000,
        lastActiveMs: Date.now() - 60_000,
        configIssues: ["issue-1", "issue-2", "issue-3", "issue-4", "issue-5"],
      }),
    });

    await openFold();

    expect(screen.getByText("doctor").textContent).toBe("doctor guardian-doctor");
    expect(screen.getByText("self-repair on")).toBeTruthy();
    expect(screen.getByText("escalate").textContent).toBe("escalate lead");
    expect(screen.getByText(/^last fail \d+m ago$/)).toBeTruthy();
    // A failure is newer evidence than activity, so the activity stamp is not
    // printed beside it.
    expect(screen.queryByText(/^last active /)).toBeNull();
    expect(screen.getAllByText("2 failures in the window").length).toBe(2);
    expect(screen.getByText("issue-4")).toBeTruthy();
    expect(screen.queryByText("issue-5")).toBeNull();
    expect(screen.getAllByText("degraded").length).toBe(2);
  });

  it("prints last active instead when no failure was recorded", async () => {
    panel({ health: health({ state: "healthy", lastActiveMs: Date.now() - 2 * 60 * 60_000 }) });

    await openFold();

    expect(screen.getByText(/^last active \d+h ago$/)).toBeTruthy();
    expect(screen.queryByText(/^last fail /)).toBeNull();
    expect(screen.queryByText("self-repair on")).toBeNull();
  });
});

describe("the repair command center", () => {
  it("prints the four command cells and the repair operation band from the status", async () => {
    const nextEligible = Date.now() + 30 * 60_000;
    panel({
      profile: profile({
        retry_policy: { max_attempts: 3, backoff: "exponential" },
        health_policy: { doctor_agent: "guardian-doctor" },
        self_repair: { enabled: true, max_attempts: 2, escalate_to: "lead" },
      }),
      repair: repair({
        state: "failed",
        label: "repair failed",
        detail: "last repair run failed",
        nextEligibleMs: nextEligible,
      }),
      repairStatus: {
        cooldown_sec: 90,
        inflight_count: 2,
        latest: {
          seq: 1,
          phase: "failed",
          mode: "degraded",
          error: "tool denied",
          correlation_id: "corr-repair-1234567890abcdef",
          incident_id: "inc-repair-1",
          ts_unix_ms: 1_700_000_000_000,
        },
        next_action: {
          action: "cooldown",
          label: "wait for cooldown",
          detail: "cooling down",
          tone: "warn",
          phase: "failed",
        },
        contract: {
          retry_attempts: 3,
          retry_backoff: "exponential",
          retry_on: ["error", "timeout"],
          doctor_agent: "guardian-doctor",
          self_repair_enabled: true,
          self_repair_attempts: 2,
          cooldown_sec: 90,
        },
      },
    });

    await openFold();

    expect(screen.getByText("repair failed")).toBeTruthy();
    expect(screen.getByText("repair failed").className).toContain("text-status-bad");
    expect(screen.getByText("repair in flight")).toBeTruthy();
    expect(screen.getByText("last repair run failed")).toBeTruthy();
    expect(screen.getByText("2 inflight")).toBeTruthy();
    // One chip beside the repair button and one cell in the command grid.
    expect(screen.getAllByText("cooldown 90s").length).toBe(2);
    expect(screen.getByText(`next eligible ${fmtDateTime(nextEligible)}`)).toBeTruthy();

    const nextAction = repairCell("next action");
    expect(nextAction.startsWith("wait for cooldown · cooling down · phase failed")).toBe(true);
    expect(repairCell("contract")).toBe(
      "up to 3 attempts · backoff exponential · no delay · retry on error, timeout · doctor guardian-doctor · self-repair on 2x · escalate lead",
    );
    expect(repairCell("latest")).toBe("failed · doctor · tool denied");
    expect(repairCell("cooldown")).toBe("cooldown 90s");
    // The operation band's line names the in-flight count before the contract.
    expect(screen.getByText(/2 active repair · /)).toBeTruthy();
  });

  it("says the decision has not arrived and the command has no events yet", async () => {
    panel({ repairStatus: null });

    await openFold();

    expect(repairCell("next action")).toBe("decision loading · repair status has not arrived yet");
    expect(repairCell("contract")).toBe("single attempt; no run-level retry · no doctor · self-repair off");
    expect(repairCell("latest")).toBe("no repair events yet");
    expect(repairCell("cooldown")).toBe("eligible now");
    expect(screen.getByText("manual repair")).toBeTruthy();
  });

  it("requests a governed repair run and reports the accepted correlation", async () => {
    const { onChanged } = panel();
    mocked.postJSON.mockResolvedValueOnce({ correlation_id: "repair-1" });

    await openFold();
    const repairButtons = screen.getAllByRole("button", { name: "Repair now" });
    // The panel's own button first, then the shared workbench's.
    expect(repairButtons.length).toBe(2);
    fireEvent.click(repairButtons[0]);

    await waitFor(() =>
      expect(mocked.postJSON).toHaveBeenCalledWith("/api/agents/repair", {
        ref: "ops",
        reason: "operator requested repair from ops identity page",
      }),
    );
    await waitFor(() => expect(screen.getByText("Repair accepted (repair-1)")).toBeTruthy());
    expect(onChanged).toHaveBeenCalled();
  });

  it("says Repair accepted without a correlation when the daemon sends none", async () => {
    const { onChanged } = panel();
    mocked.postJSON.mockResolvedValueOnce({});

    await openFold();
    fireEvent.click(screen.getAllByRole("button", { name: "Repair now" })[0]);

    await waitFor(() => expect(screen.getByText("Repair accepted")).toBeTruthy());
    expect(onChanged).toHaveBeenCalled();
  });

  it("reports the daemon's refusal of the repair request", async () => {
    const { onChanged } = panel();
    mocked.postJSON.mockRejectedValueOnce(new Error("repair queue unavailable"));

    await openFold();
    fireEvent.click(screen.getAllByRole("button", { name: "Repair now" })[0]);

    await waitFor(() => expect(screen.getByText("repair queue unavailable")).toBeTruthy());
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("refuses repair for a managed sub-agent, naming the owner path", async () => {
    panel({ profile: profile({ kind: "subagent", parent_agent: "lead", direct_callable: false }) });

    await openFold();
    const repairButtons = screen.getAllByRole("button", { name: "Repair now" }) as HTMLButtonElement[];
    expect(repairButtons.length).toBe(2);
    for (const button of repairButtons) {
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("managed sub-agent; request repair through its parent/owner");
      fireEvent.click(button);
    }
    expect(mocked.postJSON).not.toHaveBeenCalledWith("/api/agents/repair", expect.anything());
  });

  it("refuses repair for a retired agent until it is revived", async () => {
    panel({ profile: profile({ retired: true }) });

    await openFold();
    const repairButtons = screen.getAllByRole("button", { name: "Repair now" }) as HTMLButtonElement[];
    expect(repairButtons.length).toBe(2);
    for (const button of repairButtons) {
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("revive this agent before requesting repair");
    }
    expect(mocked.postJSON).not.toHaveBeenCalled();
  });

  it("locks its own repair button while the shell is busy", async () => {
    panel({ busy: true });

    await openFold();
    const repairButtons = screen.getAllByRole("button", { name: "Repair now" }) as HTMLButtonElement[];
    expect(repairButtons[0].disabled).toBe(true);
    expect(repairButtons[0].title).toBe("Request a governed doctor/repair run for this agent");
  });
});

describe("the repair history", () => {
  it("prints each row's phase, mode, correlation, reason, error, time and applied fields", async () => {
    const corr = "corr-repair-1234567890abcdef";
    const rowTime = 1_700_000_000_000;
    panel({
      repairStatus: {
        history: [
          {
            seq: 2,
            phase: "completed",
            mode: "misconfigured",
            correlation_id: corr,
            reason: "patched routing",
            applied: ["soul", "model"],
            ts_unix_ms: rowTime,
          },
          {
            seq: 1,
            phase: "failed",
            mode: "degraded",
            error: "doctor refused",
            ts_unix_ms: rowTime + 1_000,
          },
        ],
      },
    });

    await openFold();

    expect(screen.getByText("completed")).toBeTruthy();
    expect(screen.getByText("failed")).toBeTruthy();
    expect(screen.getByText("config")).toBeTruthy();
    expect(screen.getByText("doctor")).toBeTruthy();
    expect(screen.getByText(clip(corr, 24))).toBeTruthy();
    expect(screen.getByText("patched routing")).toBeTruthy();
    expect(screen.getByText("doctor refused")).toBeTruthy();
    expect(screen.getByText("applied soul, model")).toBeTruthy();
    expect(screen.getByText(fmtTime(rowTime))).toBeTruthy();
  });

  it("opens the root incident when one is named, else the row's own incident", async () => {
    panel({
      repairStatus: {
        history: [
          { seq: 2, phase: "failed", incident_id: "inc-12345", root_incident_id: "root-999", ts_unix_ms: 1 },
          { seq: 1, phase: "failed", incident_id: "inc-67890", ts_unix_ms: 2 },
        ],
      },
    });

    await openFold();

    const lineage = screen.getAllByTitle("Open this repair incident");
    expect(lineage.map((el) => el.textContent?.trim())).toEqual(["incident inc-12345", "incident inc-67890"]);
    fireEvent.click(lineage[0]);
    expect(mocked.openIncident).toHaveBeenCalledWith("root-999");
    fireEvent.click(lineage[1]);
    expect(mocked.openIncident).toHaveBeenCalledWith("inc-67890");
  });

  it("keeps only the five most recent history rows", async () => {
    panel({
      repairStatus: {
        history: Array.from({ length: 6 }, (_, i) => ({
          seq: i + 1,
          phase: `step-${i + 1}`,
          ts_unix_ms: 1_700_000_000_000 + i,
        })),
      },
    });

    await openFold();

    expect(screen.getByText("step-1")).toBeTruthy();
    expect(screen.getByText("step-5")).toBeTruthy();
    expect(screen.queryByText("step-6")).toBeNull();
  });
});

describe("the posture tiles", () => {
  it("derives percentages from the rates and prints the raw counts otherwise", async () => {
    panel({
      askPolicy: "ask first",
      posture: { allow_rate: 0.75, denial_rate: 0.255, hard_denied: 4, allowed: 12 },
    });

    await openFold();

    expect(tileValue("ask policy")).toBe("ask first");
    expect(tileValue("allowed")).toBe("75%");
    expect(tileValue("denial rate")).toBe("26%");
    expect(tileValue("hard-denied")).toBe("4");
    expect(screen.getByText(/Capabilities default to/).textContent).toContain(
      "Capabilities default to allow — only the denials below were ever blocked.",
    );
  });

  it("falls back to the allowed count and dashes when rates are absent", async () => {
    panel({ askPolicy: null, posture: { allowed: 9 } });

    await openFold();

    expect(tileValue("ask policy")).toBe("—");
    expect(tileValue("allowed")).toBe("9");
    expect(tileValue("denial rate")).toBe("—");
    expect(tileValue("hard-denied")).toBe("—");
  });

  it("names the empty posture when the daemon has sent no stats", async () => {
    panel({ posture: null });

    await openFold();

    expect(tileValue("ask policy")).toBe("—");
    expect(tileValue("allowed")).toBe("—");
    expect(tileValue("denial rate")).toBe("—");
    expect(tileValue("hard-denied")).toBe("—");
  });
});

describe("the runtime-policy overlay", () => {
  it("draws valid and invalid runtime overrides and counts the generic keys", async () => {
    panel({
      overrides: overrides({
        runtime: [
          { key: "AGEZT_PROVIDER", value: "openai", label: "provider", effect: "routes calls to openai", valid: true },
          { key: "AGEZT_BAD", value: "x", label: "bad", effect: "", valid: false, issue: "must be a number" },
        ],
        generic: [
          { key: "A", value: "1" },
          { key: "B", value: "2" },
        ],
      }),
    });

    await openFold();

    expect(screen.getByText("runtime policy overlay")).toBeTruthy();
    expect(screen.getByText("AGEZT_PROVIDER")).toBeTruthy();
    expect(screen.getByText("openai")).toBeTruthy();
    expect(screen.getByText("provider")).toBeTruthy();
    expect(screen.getByText("routes calls to openai")).toBeTruthy();
    expect(screen.getByText("AGEZT_BAD")).toBeTruthy();
    expect(screen.getByText("invalid")).toBeTruthy();
    expect(screen.getByText("must be a number")).toBeTruthy();
    expect(
      screen.getByText("2 generic agent config key(s) are also present and may affect config-aware tools/plugins."),
    ).toBeTruthy();
  });

  it("names a generic-only overlay in its own words", async () => {
    panel({ overrides: overrides({ runtime: [], generic: [{ key: "A", value: "1" }] }) });

    await openFold();

    expect(screen.getByText("runtime policy overlay")).toBeTruthy();
    expect(
      screen.getByText("no known runtime knob is overridden; only generic agent config keys are set"),
    ).toBeTruthy();
    expect(
      screen.getByText("1 generic agent config key(s) are also present and may affect config-aware tools/plugins."),
    ).toBeTruthy();
  });

  it("draws nothing when neither runtime nor generic overrides exist", async () => {
    panel({ overrides: overrides({ runtime: [], generic: [] }) });

    await openFold();

    expect(screen.queryByText("runtime policy overlay")).toBeNull();
  });
});

describe("the last failed run", () => {
  it("names the last failed run's correlation and start time", async () => {
    panel({ fail: { correlation_id: "run-fail-1", status: "failed", started_unix_ms: 1_700_000_000_000 } });

    await openFold();

    expect(screen.getByText("Last failed run:").parentElement?.textContent).toBe(
      `Last failed run: run-fail-1 · ${fmtTime(1_700_000_000_000)}`,
    );
  });

  it("falls back to the word run and a dash when the row is bare", async () => {
    panel({ fail: {} });

    await openFold();

    expect(screen.getByText("run")).toBeTruthy();
    expect(screen.getByText("Last failed run:").parentElement?.textContent).toBe("Last failed run: run · —");
  });

  it("draws no failed-run block when there is no failure", async () => {
    panel({ fail: undefined });

    await openFold();

    expect(screen.queryByText("Last failed run:")).toBeNull();
  });
});

describe("the three evidence lists", () => {
  it("says each list is reading until its fold arrives", () => {
    panel({ denials: null, approvals: null, toolErrors: null });

    expect(screen.getByText("capability denials")).toBeTruthy();
    expect(screen.getByText("human approvals")).toBeTruthy();
    expect(screen.getByText("tool errors")).toBeTruthy();
    expect(screen.getByText("Loading capability denials…")).toBeTruthy();
    expect(screen.getByText("Loading human approvals…")).toBeTruthy();
    expect(screen.getByText("Loading tool errors…")).toBeTruthy();
  });

  it("names each empty list in its own words", () => {
    panel({ denials: [], approvals: [], toolErrors: [] });

    expect(screen.getByText("no capability was denied to this agent")).toBeTruthy();
    expect(screen.getByText("no human approval request is attributed to this agent")).toBeTruthy();
    expect(screen.getByText("no tool errors recorded for this agent")).toBeTruthy();
  });

  it("folds a non-empty denial list behind its count and mounts the rows when opened", () => {
    const denied: PolicyDecision[] = [
      { capability: "code.exec", tool: "shell", reason: "denied by policy", hard_denied: true, ts_unix_ms: 1_700_000_000_000 },
      { capability: "", tool: "", reason: "", hard_denied: false, ts_unix_ms: 1_700_000_000_000 },
    ];
    panel({ denials: denied });

    const trigger = screen.getByRole("button", { name: "2 capability denials" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("code.exec")).toBeNull();

    fireEvent.click(trigger);

    expect(screen.getByText("code.exec")).toBeTruthy();
    expect(screen.getByText("shell — denied by policy")).toBeTruthy();
    expect(screen.getByText("?")).toBeTruthy();
    expect(screen.getByText("denied")).toBeTruthy();
    expect(screen.getByText("code.exec").className).toContain("text-status-bad");
    expect(screen.getByText("?").className).toContain("bg-surface-sunken");
    expect(screen.getAllByText(fmtTime(1_700_000_000_000)).length).toBe(2);
  });

  it("prints the singular count for one denial, one approval and one tool error", () => {
    panel({
      denials: [{ capability: "code.exec", ts_unix_ms: 1 }],
      approvals: [{ approval_id: "ap-1", capability: "memory", status: "granted", ts_unix_ms: 2 }],
      toolErrors: [{ tool: "shell", output: "boom", ts_unix_ms: 3 }],
    });

    expect(screen.getByRole("button", { name: "1 capability denial" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "1 human approval" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "1 tool error" })).toBeTruthy();
  });

  it("prints approval statuses, resolution words and their tone classes", () => {
    const approvals: ApprovalDecision[] = [
      {
        approval_id: "ap-1",
        capability: "code.exec",
        tool: "shell",
        reason: "needs sign-off",
        status: "granted",
        resolved_by: "lead",
        ts_unix_ms: 1_700_000_000_000,
      },
      { approval_id: "ap-2", capability: "memory", status: "denied", ts_unix_ms: 1_700_000_000_000 },
      { approval_id: "ap-3", capability: "net", tool: "fetch", status: "timeout", ts_unix_ms: 1_700_000_000_000 },
      { approval_id: "ap-4", capability: "notify", ts_unix_ms: 1_700_000_000_000 },
    ];
    panel({ approvals });

    fireEvent.click(screen.getByRole("button", { name: "4 human approvals" }));

    expect(screen.getByTitle("needs sign-off").textContent).toBe("code.exec · shell — needs sign-off (lead)");
    expect(screen.getByText("granted").className).toContain("text-status-good");
    expect(screen.getByText("denied").className).toContain("text-status-bad");
    expect(screen.getByText("timeout").className).toContain("text-status-bad");
    expect(screen.getByText("pending").className).toContain("text-status-warn");
  });

  it("prints a tool error's clipped output and the fallback words", () => {
    const longOutput = "E".repeat(200);
    const toolErrors: ToolInvocation[] = [
      { tool: "shell", output: longOutput, ts_unix_ms: 1_700_000_000_000 },
      { tool: "", output: "", ts_unix_ms: 1_700_000_000_000 },
    ];
    panel({ toolErrors });

    fireEvent.click(screen.getByRole("button", { name: "2 tool errors" }));

    expect(screen.getByTitle(longOutput).textContent).toBe(clip(longOutput, 120));
    expect(screen.getByText("error")).toBeTruthy();
    expect(screen.getByText("?")).toBeTruthy();
  });

  it("slices every evidence list at forty rows", () => {
    const many = (n: number) => Array.from({ length: 41 }, (_, i) => i + 1);
    panel({
      denials: many(41).map((n) => ({ capability: `cap-${n}`, reason: `deny-${n}`, ts_unix_ms: n })),
      approvals: many(41).map((n) => ({
        approval_id: `ap-${n}`,
        capability: `cap-${n}`,
        reason: `approval-${n}`,
        status: "granted",
        ts_unix_ms: n,
      })),
      toolErrors: many(41).map((n) => ({ tool: `tool-${n}`, output: `out-${n}`, ts_unix_ms: n })),
    });

    fireEvent.click(screen.getByRole("button", { name: "41 capability denials" }));
    fireEvent.click(screen.getByRole("button", { name: "41 human approvals" }));
    fireEvent.click(screen.getByRole("button", { name: "41 tool errors" }));

    expect(screen.getByTitle("deny-40")).toBeTruthy();
    expect(screen.queryByTitle("deny-41")).toBeNull();
    expect(screen.getByText("cap-40")).toBeTruthy();
    expect(screen.queryByText("cap-41")).toBeNull();
    expect(screen.getByTitle("approval-40")).toBeTruthy();
    expect(screen.queryByTitle("approval-41")).toBeNull();
    expect(screen.getByTitle("out-40")).toBeTruthy();
    expect(screen.queryByTitle("out-41")).toBeNull();
  });
});

describe("the self-repair workbench", () => {
  it("renders the shared workbench beside the panel's own repair button, before the fold", async () => {
    panel({ runs: 3 });

    // The workbench's button is already there; the panel's own arrives with the
    // fold, so before opening there is exactly one.
    expect(screen.getAllByRole("button", { name: "Repair now" }).length).toBe(1);
    expect(screen.getByText("governed doctor run")).toBeTruthy();
    expect(screen.getByText("self-repair evidence")).toBeTruthy();

    await openFold();

    expect(screen.getAllByRole("button", { name: "Repair now" }).length).toBe(2);
  });

  it("hands the workbench the same failure, denial, tool-error and config-issue evidence", () => {
    panel({
      fail: { correlation_id: "run-fail-9", status: "failed", started_unix_ms: 1 },
      denials: [
        { capability: "code.exec", reason: "denied by policy", ts_unix_ms: 1 },
        { capability: "memory", reason: "denied", ts_unix_ms: 2 },
      ],
      toolErrors: [{ tool: "shell", output: "boom", ts_unix_ms: 3 }],
      health: health({ configIssues: ["issue-1"] }),
    });

    expect(screen.getByText("last run failed")).toBeTruthy();
    expect(screen.getByText("2 denial(s)")).toBeTruthy();
    expect(screen.getByText("1 tool error(s)")).toBeTruthy();
    expect(screen.getByText("1 config issue(s)")).toBeTruthy();
  });

  it("hands the workbench the task model chain the shell folded", async () => {
    panel({
      taskModelChain: ["cheap", "strong"],
      profile: profile({ task_type: "ops" }),
    });

    fireEvent.click(screen.getByRole("button", { name: "Self-repair" }));

    await waitFor(() => expect(mocked.streamRun).toHaveBeenCalled());
    const body = mocked.streamRun.mock.calls[0][0] as { agent: string; intent: string };
    expect(body.agent).toBe("ops");
    expect(body.intent).toContain("task_model_chain=cheap → strong");
  });

  it("wraps the evidence fold and workbench in one column", () => {
    const { container } = render(
      <UIProvider>
        <AgentDiagPanel
          slug="ops"
          profile={profile()}
          posture={null}
          askPolicy={null}
          edictLevels={{}}
          toolCatalog={[]}
          agentPermissions={permissions()}
          wakePolicy={wake()}
          denials={[]}
          approvals={[]}
          toolErrors={[]}
          health={health()}
          overrides={overrides()}
          repair={repair()}
          repairStatus={null}
          busy={false}
          runs={0}
          onChanged={() => {}}
        />
      </UIProvider>,
    );

    const root = container.firstElementChild;
    expect(root?.className).toContain("grid");
    expect(within(container).getByText("governed doctor run")).toBeTruthy();
  });
});
