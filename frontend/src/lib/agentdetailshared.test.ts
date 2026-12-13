// The AgentDetail surface's shared vocabulary — the tab model and the two rules
// the whole surface writes with.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7a moves `PRIMARY_TABS`, `editableAgentProfile` and `tabCount` out of
// `features/agents/components/agentdetail/shared.tsx` and into
// `lib/agentdetailshared.ts`, because R2 forbids `components/` and `lib/` from
// importing a feature and a V2 AgentDetail has to reach them.
//
// WHAT WAS WRITTEN HERE
//
// The two witnesses below are NEW. The first mutation run asked the gates about
// every rule this file carries: `PRIMARY_TABS` and `editableAgentProfile` were
// already held, through the shell, and `tabCount`'s two badges came back ESCAPED
// — the surface drew a number nothing checked. Each witness is named after the
// rule it holds so the harness can tell a catch from a crash.
import { describe, expect, it } from "vitest";
import { tabCount } from "@/lib/agentdetailshared";

const order = { id: "so-1", name: "ops mailbox", enabled: true };
const schedule = { id: "sc-1", intent: "check disks", enabled: true };
const schedule2 = { id: "sc-2", intent: "check memory", enabled: true };
const message = { id: "m-1", from: "ops", to: "researcher", text: "hello" };
const denial = { tool: "shell", allow: false, reason: "global Edict L0" };
const toolError = { tool: "fetch", error: true };
const toolError2 = { tool: "shell", error: true };

const empty = {
  memory: null,
  skills: null,
  orders: [],
  schedules: [],
  comms: null,
  denials: null,
  toolErrors: null,
};

describe("tabCount", () => {
  it("counts the mailbox into the Wiring badge", () => {
    // Wiring absorbs triggers AND comms, so the badge is the three lists added
    // up; a badge that counted only orders and schedules would under-report a
    // mailbox that is waiting.
    expect(
      tabCount("wiring", { ...empty, orders: [order], schedules: [schedule, schedule2], comms: [message] }),
    ).toBe(4);
  });

  it("counts tool errors into the Diagnostics badge", () => {
    expect(tabCount("diag", { ...empty, denials: [denial], toolErrors: [toolError, toolError2] })).toBe(3);
  });

  it("leaves a tab with nothing to count without a badge", () => {
    expect(tabCount("overview", empty)).toBeUndefined();
    expect(tabCount("activity", empty)).toBeUndefined();
    expect(tabCount("wiring", empty)).toBe(0);
  });
});
