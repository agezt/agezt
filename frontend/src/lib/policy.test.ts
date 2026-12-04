// The policy derivations — the rules every policy surface reads.
//
// WHAT THIS FILE IS
//
// V2-3d-2 moved the trust ladder, the ask modes, the posture, the three verdicts
// and the deny-rule spec UP to `lib/policy.ts` so the V2 layer could reach them
// without importing a feature (R2). These are the tests that moved with them.
//
// The three that matter most are the ones a surface could plausibly get wrong on
// its own: `policyPosture` (the sentence and the rows must agree), the ORDER of
// `policyDecisionOutcome` (a hard deny outranks an ask, and a "deny" that
// requires approval is an ASK) and `policyModeTone` (an ask mode this console
// cannot name is neutral, never green).
import { describe, expect, it } from "vitest";
import {
  POLICY_LEVELS,
  POLICY_MODES,
  policyCapabilityNames,
  policyDecisionOutcome,
  policyDeniedByCapability,
  policyDenyRemovable,
  policyDenyRuleSpec,
  policyDenyRuleValid,
  policyLevelLabel,
  policyLevelRows,
  policyLevelShort,
  policyLevelTone,
  policyLogVerdict,
  policyModeLabel,
  policyModeTone,
  policyPosture,
  policyRedactOutcome,
  type PolicyLevelRow,
} from "@/lib/policy";

describe("the trust ladder", () => {
  it("lists L0..L4 from most to least restrictive", () => {
    expect(POLICY_LEVELS.map((l) => l.value)).toEqual(["L0", "L1", "L2", "L3", "L4"]);
    expect(POLICY_LEVELS.map((l) => l.label)).toEqual([
      "L0 · deny",
      "L1 · ask",
      "L2 · ask-first",
      "L3 · ask-scoped",
      "L4 · allow",
    ]);
  });

  it("lists the ask modes in the order an operator reads them", () => {
    expect(POLICY_MODES).toEqual(["allow", "prompt", "deny"]);
  });

  it("reads L4 as good, L0 as bad, and every level in between as one accent", () => {
    // The three middle levels all pause for a human, so they share a tone
    // rather than pretending to be three different risks.
    expect(policyLevelTone("L4")).toBe("good");
    expect(policyLevelTone("L0")).toBe("bad");
    expect(policyLevelTone("L1")).toBe("accent");
    expect(policyLevelTone("L2")).toBe("accent");
    expect(policyLevelTone("L3")).toBe("accent");
    // A level this console does not know is not a safe one.
    expect(policyLevelTone("L9")).toBe("accent");
  });

  it("labels a level with both halves, falling back to the raw level", () => {
    expect(policyLevelLabel("L4")).toBe("L4 · allow");
    expect(policyLevelLabel("L0")).toBe("L0 · deny");
    expect(policyLevelLabel("L9")).toBe("L9");
    expect(policyLevelLabel("")).toBe("");
  });

  it("prints the word half of a label, and nothing for a level it does not know", () => {
    expect(policyLevelShort("L0")).toBe("deny");
    expect(policyLevelShort("L1")).toBe("ask");
    expect(policyLevelShort("L2")).toBe("ask-first");
    expect(policyLevelShort("L3")).toBe("ask-scoped");
    expect(policyLevelShort("L4")).toBe("allow");
    // An unknown level has no word to print, and inventing one would be a rule
    // the daemon never stated.
    expect(policyLevelShort("L9")).toBe("");
  });
});

describe("the ask mode", () => {
  it("reads deny as bad, prompt as warn and allow as good", () => {
    expect(policyModeTone("deny")).toBe("bad");
    expect(policyModeTone("prompt")).toBe("warn");
    expect(policyModeTone("allow")).toBe("good");
  });

  it("reads an ask mode it does not know as NEUTRAL, never green", () => {
    // This switch decides whether a call waits for a human. An unrecognised
    // value must not paint itself as autonomous.
    expect(policyModeTone("")).toBe("neutral");
    expect(policyModeTone("maybe")).toBe("neutral");
  });

  it("calls allow 'autonomous' and says nothing it was not told", () => {
    expect(policyModeLabel("allow")).toBe("autonomous");
    expect(policyModeLabel("prompt")).toBe("prompt");
    expect(policyModeLabel("deny")).toBe("deny");
    expect(policyModeLabel("")).toBe("unknown");
    expect(policyModeLabel("maybe")).toBe("maybe");
  });
});

describe("policyLevelRows", () => {
  it("sorts the capability map alphabetically, so the order never moves", () => {
    expect(
      policyLevelRows({ "shell.exec": "L4", code_exec: "L2", "http.fetch": "L1" }),
    ).toEqual([
      ["code_exec", "L2"],
      ["http.fetch", "L1"],
      ["shell.exec", "L4"],
    ]);
  });

  it("answers an empty list when the daemon governed nothing", () => {
    expect(policyLevelRows(undefined)).toEqual([]);
    expect(policyLevelRows(null)).toEqual([]);
    expect(policyLevelRows({})).toEqual([]);
  });
});

describe("policyPosture", () => {
  it("finds the dominant level and splits the rows against it", () => {
    const rows: PolicyLevelRow[] = [
      ["a", "L4"],
      ["b", "L4"],
      ["c", "L0"],
    ];
    const posture = policyPosture(rows);
    expect(posture.counts).toEqual({ L4: 2, L0: 1 });
    expect(posture.dominant).toBe("L4");
    expect(posture.exceptions).toEqual([["c", "L0"]]);
    expect(posture.uniform).toEqual([
      ["a", "L4"],
      ["b", "L4"],
    ]);
  });

  it("keeps the exceptions and the uniform rows in the row order they came in", () => {
    const rows: PolicyLevelRow[] = [
      ["z", "L0"],
      ["a", "L4"],
      ["m", "L0"],
      ["b", "L4"],
    ];
    const posture = policyPosture(rows);
    expect(posture.dominant).toBe("L0");
    expect(posture.exceptions).toEqual([
      ["a", "L4"],
      ["b", "L4"],
    ]);
    expect(posture.uniform).toEqual([
      ["z", "L0"],
      ["m", "L0"],
    ]);
  });

  it("picks the MOST common level, not the first one it saw", () => {
    // The ladder is a map, so "first" is an accident of row order — the
    // dominant level has to be the one most capabilities actually sit at.
    const posture = policyPosture([
      ["a", "L1"],
      ["b", "L2"],
      ["c", "L2"],
    ]);
    expect(posture.dominant).toBe("L2");
    expect(posture.exceptions).toEqual([["a", "L1"]]);
    expect(posture.uniform).toEqual([
      ["b", "L2"],
      ["c", "L2"],
    ]);
  });

  it("resolves a tie to the level that appears first, so the headline cannot flip", () => {
    // `sort` is stable, so an equally common pair keeps the first one in the
    // (alphabetical) row order — the same answer the legacy page gave.
    const posture = policyPosture([
      ["a", "L1"],
      ["b", "L2"],
    ]);
    expect(posture.dominant).toBe("L1");
    expect(posture.exceptions).toEqual([["b", "L2"]]);
    expect(posture.uniform).toEqual([["a", "L1"]]);
  });

  it("answers an empty posture when nothing is governed", () => {
    const posture = policyPosture([]);
    expect(posture.counts).toEqual({});
    expect(posture.dominant).toBe("");
    expect(posture.exceptions).toEqual([]);
    expect(posture.uniform).toEqual([]);
  });

  it("counts a single level as fully uniform, with no exceptions", () => {
    const posture = policyPosture([
      ["a", "L3"],
      ["b", "L3"],
    ]);
    expect(posture.dominant).toBe("L3");
    expect(posture.exceptions).toEqual([]);
    expect(posture.uniform).toHaveLength(2);
  });
});

describe("policyCapabilityNames", () => {
  it("takes the capability half of each row, in order", () => {
    expect(
      policyCapabilityNames([
        ["code_exec", "L2"],
        ["shell.exec", "L4"],
      ]),
    ).toEqual(["code_exec", "shell.exec"]);
    expect(policyCapabilityNames([])).toEqual([]);
  });
});

describe("the deny-rule spec", () => {
  it("refuses a substring that is empty or only spaces", () => {
    expect(policyDenyRuleValid("")).toBe(false);
    expect(policyDenyRuleValid("   ")).toBe(false);
    expect(policyDenyRuleValid("\t\n")).toBe(false);
    expect(policyDenyRuleValid("rm -rf")).toBe(true);
    expect(policyDenyRuleValid("  rm -rf  ")).toBe(true);
  });

  it("posts a bare, TRIMMED substring when the rule is not scoped", () => {
    // A rule carrying the operator's surrounding spaces would silently never
    // match, which is the worst possible failure for a safety floor.
    expect(policyDenyRuleSpec("", "  rm -rf  ")).toBe("rm -rf");
    expect(policyDenyRuleSpec("", "curl")).toBe("curl");
  });

  it("scopes the rule to one capability when a scope is chosen", () => {
    expect(policyDenyRuleSpec("shell.exec", " curl ")).toBe("shell.exec:curl");
  });
});

describe("policyDenyRemovable", () => {
  it("allows only the rules this console added", () => {
    expect(policyDenyRemovable({ name: "runtime0" })).toBe(true);
    expect(policyDenyRemovable({ name: "runtime" })).toBe(true);
    expect(policyDenyRemovable({ name: "runtime12" })).toBe(true);
  });

  it("refuses the floor the daemon ships, and a rule with no name", () => {
    expect(policyDenyRemovable({ name: "builtin" })).toBe(false);
    // The prefix is case-sensitive: "Runtime0" is not the daemon's naming.
    expect(policyDenyRemovable({ name: "Runtime0" })).toBe(false);
    expect(policyDenyRemovable({ name: "" })).toBe(false);
    expect(policyDenyRemovable({})).toBe(false);
  });
});

describe("policyDecisionOutcome", () => {
  it("lets a hard deny outrank everything else", () => {
    expect(policyDecisionOutcome({ hard_denied: true, decision: "allow" })).toEqual({
      label: "DENY · hard",
      tone: "bad",
    });
    expect(
      policyDecisionOutcome({ hard_denied: true, decision: "deny", requires_approval: true }),
    ).toEqual({ label: "DENY · hard", tone: "bad" });
  });

  it("reads a plain deny as a denial", () => {
    expect(policyDecisionOutcome({ decision: "deny" })).toEqual({ label: "DENY", tone: "bad" });
    expect(policyDecisionOutcome({ decision: "deny", requires_approval: false })).toEqual({
      label: "DENY",
      tone: "bad",
    });
  });

  it("reads a deny that REQUIRES APPROVAL as an ask, not a denial", () => {
    // The one sentence an operator reads to know whether they will be
    // interrupted. A "deny" that pauses for approval is an ask.
    expect(policyDecisionOutcome({ decision: "deny", requires_approval: true })).toEqual({
      label: "ASK",
      tone: "accent",
    });
  });

  it("reads a would_ask as an ask even when the decision allows", () => {
    expect(policyDecisionOutcome({ decision: "allow", would_ask: true })).toEqual({
      label: "ASK",
      tone: "accent",
    });
  });

  it("reads everything else as a clean allow", () => {
    expect(policyDecisionOutcome({ decision: "allow" })).toEqual({ label: "ALLOW", tone: "good" });
    expect(policyDecisionOutcome({})).toEqual({ label: "ALLOW", tone: "good" });
  });
});

describe("policyRedactOutcome", () => {
  it("says the redactor is OFF before it says anything else", () => {
    // "no match" would be true and useless when nothing is ever scrubbed.
    expect(policyRedactOutcome({ enabled: false, would_redact: true })).toEqual({
      label: "redactor OFF",
      tone: "bad",
    });
    expect(policyRedactOutcome({ enabled: false })).toEqual({ label: "redactor OFF", tone: "bad" });
  });

  it("says a live redactor would redact, or found no match", () => {
    expect(policyRedactOutcome({ enabled: true, would_redact: true })).toEqual({
      label: "would redact",
      tone: "good",
    });
    expect(policyRedactOutcome({ enabled: true, would_redact: false })).toEqual({
      label: "no match",
      tone: "neutral",
    });
    // A daemon that never said `enabled` is not a live redactor.
    expect(policyRedactOutcome({})).toEqual({ label: "redactor OFF", tone: "bad" });
  });
});

describe("policyLogVerdict", () => {
  it("reads an allowed decision as good", () => {
    expect(policyLogVerdict({ allow: true, hard_denied: true })).toEqual({
      label: "allow",
      tone: "good",
    });
  });

  it("separates a hard denial from a plain one", () => {
    expect(policyLogVerdict({ allow: false, hard_denied: true })).toEqual({
      label: "DENY(hard)",
      tone: "bad",
    });
    expect(policyLogVerdict({ allow: false, hard_denied: false })).toEqual({
      label: "DENY",
      tone: "bad",
    });
    // A row that never said `allow` is a denial, not an allow.
    expect(policyLogVerdict({})).toEqual({ label: "DENY", tone: "bad" });
  });
});

describe("policyDeniedByCapability", () => {
  it("orders the capabilities most-denied first, with their counts", () => {
    expect(
      policyDeniedByCapability({ denied_by_capability: { "shell.exec": 2, "code_exec": 9, "http.fetch": 5 } }),
    ).toEqual([
      ["code_exec", 9],
      ["http.fetch", 5],
      ["shell.exec", 2],
    ]);
  });

  it("answers an empty list when nothing was denied, or nothing was read", () => {
    expect(policyDeniedByCapability({ denied_by_capability: {} })).toEqual([]);
    expect(policyDeniedByCapability({ denied_by_capability: null })).toEqual([]);
    expect(policyDeniedByCapability({})).toEqual([]);
    expect(policyDeniedByCapability(null)).toEqual([]);
    expect(policyDeniedByCapability(undefined)).toEqual([]);
  });
});
