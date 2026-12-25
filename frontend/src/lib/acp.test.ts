import { describe, expect, it } from "vitest";
import { acpGroups, type ACPInventory } from "@/lib/acp";

const agent = (slug: string, installed: boolean, active = false) => ({
  slug,
  name: slug,
  bin: slug,
  command: slug,
  description: "",
  installed,
  active,
});

const inv = (agents: ACPInventory["agents"]): ACPInventory => ({
  os: "linux",
  agents,
  installed_count: 0,
  missing_count: 0,
});

describe("acpGroups", () => {
  it("puts the installed ones apart, the default one first", () => {
    const g = acpGroups(inv([agent("codex", true), agent("gemini", false), agent("claude", true, true)]));
    expect(g.installed.map((a) => a.slug)).toEqual(["claude", "codex"]);
    expect(g.others.map((a) => a.slug)).toEqual(["gemini"]);
  });

  it("is two empty groups before the answer and for an empty list", () => {
    expect(acpGroups(null)).toEqual({ installed: [], others: [] });
    expect(acpGroups(inv([]))).toEqual({ installed: [], others: [] });
  });
});
