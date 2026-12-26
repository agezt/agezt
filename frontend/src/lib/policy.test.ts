// The rules of the Policy page: the levels and modes in words, the sentence, the verdicts.
import { describe, expect, it } from "vitest";
import {
  POLICY_LEVELS,
  POLICY_MODES,
  policyAskingOff,
  policyCapabilityTitle,
  policyReason,
  policySentence,
  policyStatsSentence,
  policyCapabilityNames,
  policyDecisionOutcome,
  policyDeniedByCapability,
  policyDenyRemovable,
  policyDenyRuleSpec,
  policyDenyRuleValid,
  policyLevelLabel,
  policyLevelRows,
  policyLevelTone,
  policyLogVerdict,
  policyModeLabel,
  policyModeTone,
  policyPosture,
  policyRedactOutcome,
  type PolicyLevelRow,
} from "@/lib/policy";

describe("the trust ladder", () => {
  it("offers three levels, from most to least restrictive", () => {
    expect(POLICY_LEVELS.map((l) => l.value)).toEqual(["L0", "L2", "L4"]);
    expect(POLICY_LEVELS.map((l) => l.label)).toEqual([
      "Never",
      "Ask me",
      "Without asking",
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

  it("says what a level does, falling back to the raw level", () => {
    expect(policyLevelLabel("L4")).toBe("Without asking");
    expect(policyLevelLabel("L0")).toBe("Never");
    // The daemon asks every time on each of the three.
    for (const level of ["L1", "L2", "L3"]) expect(policyLevelLabel(level)).toBe("Ask me");
    expect(policyLevelLabel("L9")).toBe("L9");
    expect(policyLevelLabel("")).toBe("");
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

  it("says what happens in each mode, and nothing it was not told", () => {
    expect(policyModeLabel("allow")).toBe("It runs without asking");
    expect(policyModeLabel("prompt")).toBe("AGEZT asks you and waits");
    expect(policyModeLabel("deny")).toBe("It is refused");
    expect(policyModeLabel("")).toBe("Not known yet");
    expect(policyModeLabel("maybe")).toBe("Not known (maybe)");
  });
});

describe("policySentence", () => {
  const rows = (...levels: string[]): PolicyLevelRow[] => levels.map((l, i) => [`c${i}`, l]);

  it("joins the levels with the ask mode, because the level alone does not say what happens", () => {
    const mixed = rows("L4", "L4", "L1", "L3", "L0");
    expect(policySentence(mixed, "prompt")).toBe(
      "Agents may do 2 of 5 things without asking, ask you before 2 more and may never do 1.",
    );
    expect(policySentence(mixed, "allow")).toBe("Agents may do 4 of 5 things without asking and may never do 1.");
    expect(policySentence(mixed, "deny")).toBe("Agents may do 2 of 5 things without asking and may never do 3.");
  });

  it("has a plain sentence for each policy that is the same everywhere", () => {
    expect(policySentence(rows("L4", "L4"), "prompt")).toBe("Agents may do everything without asking you.");
    expect(policySentence(rows("L1", "L2"), "prompt")).toBe("Agents ask you before everything they do.");
    expect(policySentence(rows("L0", "L0"), "allow")).toBe("Agents may do nothing.");
    expect(policySentence(rows("L1", "L0"), "prompt")).toBe("Agents ask you before 1 of 2 things and may never do 1.");
    expect(policySentence([], "allow")).toBe("");
  });

  it("never counts what it cannot tell among what is allowed", () => {
    for (const mode of ["", "weird"]) {
      const said = policySentence(rows("L4", "L1", "L9"), mode);
      expect(said).toBe(
        "Agents may do 1 of 3 things without asking and have 2 set to ask, and how that is answered is not known.",
      );
    }
  });

  it("counts what is set to ask while nobody is asked", () => {
    expect(policyAskingOff(rows("L1", "L2", "L4", "L0"), "allow")).toBe(2);
    expect(policyAskingOff(rows("L1", "L2"), "prompt")).toBe(0);
  });
});

describe("the words", () => {
  it("names a capability for a person, and shows one it does not know as it is", () => {
    expect(policyCapabilityTitle("shell")).toBe("Run commands");
    expect(policyCapabilityTitle("new.thing")).toBe("new.thing");
  });

  it("says the reason without the daemon's shorthand, and leaves the rest alone", () => {
    expect(policyReason("capability set to L4 (allow)")).toBe("Set to “Without asking”");
    expect(policyReason("level L2 requires approval; AskPolicy=AskDeny")).toBe("Set to ask, and asking is answered with no");
    expect(policyReason("level L1; AskPolicy=AskPrompt → operator approval required")).toBe("Needed your approval");
    expect(policyReason("level L1; AskPolicy=AskAllow (would prompt in MVP)")).toBe("Set to ask, and asking is off");
    expect(policyReason("denied by the operator")).toBe("denied by the operator");
    // A run held to a stricter level than the policy: the words that say so must stay.
    const held = "capability set to L0 (deny) (clamped to ceiling L0)";
    expect(policyReason(held)).toBe(held);
    expect(policyReason(undefined)).toBe("");
  });

  it("says the counters in a sentence, and nothing when there were none", () => {
    expect(policyStatsSentence({ total: 0 })).toBe("");
    expect(policyStatsSentence({ total: 3, allowed: 3, denied: 0, window_ms: 3_600_000 })).toBe(
      "3 decisions in the last hour: 3 allowed, none refused.",
    );
    expect(
      policyStatsSentence({ total: 50, allowed: 41, denied: 9, hard_denied: 4, denial_rate: 0.18, window_ms: 86_400_000 }),
    ).toBe("50 decisions in the last 24 hours: 41 allowed, 9 refused (18%), 4 of them by a blocked phrase.");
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
      label: "Blocked",
      tone: "bad",
    });
    expect(
      policyDecisionOutcome({ hard_denied: true, decision: "deny", requires_approval: true }),
    ).toEqual({ label: "Blocked", tone: "bad" });
  });

  it("reads a plain deny as a denial", () => {
    expect(policyDecisionOutcome({ decision: "deny" })).toEqual({ label: "Refused", tone: "bad" });
    expect(policyDecisionOutcome({ decision: "deny", requires_approval: false })).toEqual({
      label: "Refused",
      tone: "bad",
    });
  });

  it("reads a deny that REQUIRES APPROVAL as an ask, not a denial", () => {
    // The one sentence an operator reads to know whether they will be
    // interrupted. A "deny" that pauses for approval is an ask.
    expect(policyDecisionOutcome({ decision: "deny", requires_approval: true })).toEqual({
      label: "Asks you first",
      tone: "accent",
    });
  });

  it("does not call it a question when asking is off and the call runs", () => {
    expect(policyDecisionOutcome({ decision: "allow", would_ask: true })).toEqual({
      label: "Runs, because asking is off",
      tone: "warn",
    });
  });

  it("reads everything else as a clean allow", () => {
    expect(policyDecisionOutcome({ decision: "allow" })).toEqual({ label: "Allowed", tone: "good" });
    expect(policyDecisionOutcome({})).toEqual({ label: "Allowed", tone: "good" });
  });
});

describe("policyRedactOutcome", () => {
  it("says the redactor is OFF before it says anything else", () => {
    // "no match" would be true and useless when nothing is ever scrubbed.
    expect(policyRedactOutcome({ enabled: false, would_redact: true })).toEqual({
      label: "The filter is off",
      tone: "bad",
    });
    expect(policyRedactOutcome({ enabled: false })).toEqual({ label: "The filter is off", tone: "bad" });
  });

  it("says a live redactor would redact, or found no match", () => {
    expect(policyRedactOutcome({ enabled: true, would_redact: true })).toEqual({
      label: "It would be removed",
      tone: "good",
    });
    expect(policyRedactOutcome({ enabled: true, would_redact: false })).toEqual({
      label: "Nothing found",
      tone: "neutral",
    });
    // A daemon that never said `enabled` is not a live redactor.
    expect(policyRedactOutcome({})).toEqual({ label: "The filter is off", tone: "bad" });
  });
});

describe("policyLogVerdict", () => {
  it("reads an allowed decision as good", () => {
    expect(policyLogVerdict({ allow: true, hard_denied: true })).toEqual({
      label: "Allowed",
      tone: "good",
    });
  });

  it("separates a hard denial from a plain one", () => {
    expect(policyLogVerdict({ allow: false, hard_denied: true })).toEqual({
      label: "Blocked",
      tone: "bad",
    });
    expect(policyLogVerdict({ allow: false, hard_denied: false })).toEqual({
      label: "Refused",
      tone: "bad",
    });
    // A row that never said `allow` is a denial, not an allow.
    expect(policyLogVerdict({})).toEqual({ label: "Refused", tone: "bad" });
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
