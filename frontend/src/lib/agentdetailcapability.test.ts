// The AgentDetail surface's capability rules — the effective tool permissions,
// the wake-access summary and the text helpers the panel edits with.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7a moves those rules from
// `features/agents/components/agentdetail/capability.tsx` to
// `lib/agentdetailcapability.ts`, and the two pure witnesses that pinned them
// moved with it, bodies unchanged: a moved test that was also rewritten would
// prove nothing about the move.
//
// WHAT WAS WRITTEN HERE
//
// The witnesses below the two are NEW. The first mutation run asked the gates
// about every rule this file carries, and eleven of them came back ESCAPED — the
// rule was written down and nothing held it. Each witness below is the one that
// makes its mutation fail, and each is named after the rule it holds so the
// harness can tell a catch from a crash.
import { describe, expect, it } from "vitest";
import {
  configAccessDetail,
  configAccessLabel,
  configOverridesText,
  effectiveToolPermissions,
  mcToUsdInput,
  normalizeNoiseToolPolicy,
  parseConfigOverridesText,
  permissionRowFromSnapshot,
  summarizeWakeAccess,
  workflowToolAccessSummary,
} from "@/lib/agentdetailcapability";

describe("normalizeNoiseToolPolicy", () => {
  it("turns memory write suppression into an explicit memory tool deny", () => {
    expect(normalizeNoiseToolPolicy(["memory", "shell"], ["notify"], true)).toEqual({
      allow: ["shell"],
      deny: ["notify", "memory"],
    });
    expect(normalizeNoiseToolPolicy(["shell"], ["MEMORY"], true)).toEqual({
      allow: ["shell"],
      deny: ["memory"],
    });
    expect(normalizeNoiseToolPolicy(["memory"], [], false)).toEqual({
      allow: ["memory"],
      deny: [],
    });
  });
});

describe("workflowToolAccessSummary", () => {
  it("summarizes whether an agent can author and run workflow chains", () => {
    expect(workflowToolAccessSummary([])).toEqual({
      label: "workflow tool not registered",
      detail: "agent cannot author or run workflow chains through the workflow tool in this daemon snapshot",
      tone: "muted",
    });
    expect(workflowToolAccessSummary([{ name: "workflow", description: "", capability: "workflow", allowed: true, ask: false, label: "allowed", reason: "capability L4" }])).toEqual({
      label: "workflow chains available",
      detail: "capability L4",
      tone: "good",
    });
    expect(workflowToolAccessSummary([{ name: "workflow", description: "", capability: "workflow", allowed: true, ask: true, label: "L2", reason: "requires approval" }])).toEqual({
      label: "workflow chains ask-gated",
      detail: "requires approval",
      tone: "warn",
    });
    expect(workflowToolAccessSummary([{ name: "workflow", description: "", capability: "workflow", allowed: false, ask: false, label: "hidden", reason: "not in agent allowlist" }])).toEqual({
      label: "workflow chains blocked",
      detail: "not in agent allowlist",
      tone: "bad",
    });
  });
});

describe("summarizeWakeAccess", () => {
  it("reads a managed sub-agent as not directly wakeable", () => {
    const summary = summarizeWakeAccess({ slug: "child", kind: "subagent", parent_agent: "lead" }, undefined, () => "The Lead");
    expect(summary.status).toBe("managed");
    expect(summary.detail).toBe("Only The Lead gives it work.");
    expect(summary.delegationDetail).toBe("only The Lead");
    expect(summary.operatorAllowed).toBe(false);
    expect(summary.scheduleAllowed).toBe(false);
    expect(summary.channelAllowed).toBe(false);
    expect(summary.tone).toBe("warn");
  });

  it("reads delegation from a parent or owner", () => {
    // A sub-agent that is not directly callable still accepts a delegated wake,
    // and only from the identity that owns it.
    expect(summarizeWakeAccess({ slug: "child", direct_callable: false }).delegationAllowed).toBe(false);
    expect(
      summarizeWakeAccess({ slug: "child", direct_callable: false, parent_agent: "lead" }).delegationAllowed,
    ).toBe(true);
    expect(
      summarizeWakeAccess({ slug: "child", direct_callable: false, owner_agent: "lead" }).delegationAllowed,
    ).toBe(true);
  });
});

describe("effectiveToolPermissions", () => {
  it("honours the agent's own denylist", () => {
    const rows = effectiveToolPermissions(
      [
        { name: "shell", capability: "shell" },
        { name: "memory", capability: "memory" },
      ],
      { slug: "ops", tool_deny: ["Shell"] },
      {},
    );
    expect(rows.find((row) => row.name === "shell")).toEqual({
      name: "shell",
      description: "",
      capability: "shell",
      allowed: false,
      ask: false,
      label: "denied",
      reason: "agent denylist",
    });
  });

  it("denies what global Edict L0 denies", () => {
    const rows = effectiveToolPermissions([{ name: "shell", capability: "shell" }], { slug: "ops" }, { shell: "L0" });
    expect(rows[0]).toEqual({
      name: "shell",
      description: "",
      capability: "shell",
      allowed: false,
      ask: false,
      label: "denied",
      reason: "global Edict L0",
    });
  });

  it("sorts the effective permissions by tool name", () => {
    const rows = effectiveToolPermissions(
      [
        { name: "shell", capability: "shell" },
        { name: "memory", capability: "memory" },
        { name: "fetch", capability: "fetch" },
      ],
      { slug: "ops" },
      {},
    );
    expect(rows.map((row) => row.name)).toEqual(["fetch", "memory", "shell"]);
  });
});

describe("permissionRowFromSnapshot", () => {
  it("reads a snapshot row's own status", () => {
    expect(permissionRowFromSnapshot({ name: "shell", allowed: false }).label).toBe("denied");
    expect(permissionRowFromSnapshot({ name: "shell", allowed: true }).label).toBe("allowed");
    expect(permissionRowFromSnapshot({ name: "shell", status: "L2", allowed: true }).label).toBe("L2");
  });
});

describe("configAccessLabel", () => {
  it("says a config key that is not allowlisted is not", () => {
    expect(configAccessLabel({ key: "k", source: "config_allowed", visible: false })).toBe("not allowlisted");
    expect(configAccessLabel({ key: "k", source: "config_allowed", visible: true })).toBe("allowlisted");
    expect(configAccessLabel({ key: "k", source: "config_excluded" })).toBe("excluded");
    expect(configAccessLabel({ key: "k", owned: true })).toBe("owned · global");
  });
});

describe("configAccessDetail", () => {
  it("names the agents a config key is excluded from", () => {
    expect(
      configAccessDetail({ key: "k", reason: "policy", allowed_agents: ["a"], excluded_agents: ["b", "c"] }),
    ).toBe("policy · allow: a · deny: b, c");
  });
});

describe("mcToUsdInput", () => {
  it("turns the daemon's microcents into the dollars that were typed", () => {
    expect(mcToUsdInput(2_000_000_000)).toBe("2");
    expect(mcToUsdInput(1_500_000_000)).toBe("1.5");
    expect(mcToUsdInput(0)).toBe("");
    expect(mcToUsdInput(undefined)).toBe("");
  });
});

describe("configOverridesText", () => {
  it("writes overrides as the key=value text the parser reads", () => {
    expect(configOverridesText({ a: "1", b: "2" })).toBe("a=1\nb=2");
    expect(parseConfigOverridesText(configOverridesText({ a: "1", b: "2" }))).toEqual({ a: "1", b: "2" });
  });
});

describe("parseConfigOverridesText", () => {
  it("refuses an override line that starts with the separator", () => {
    expect(parseConfigOverridesText("=value")).toBe("invalid config override: =value");
    expect(parseConfigOverridesText("novalue")).toBe("invalid config override: novalue");
    expect(parseConfigOverridesText("a=1\n\nb = 2")).toEqual({ a: "1", b: "2" });
  });
});
