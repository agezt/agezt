// The approvals derivations — the rules every approvals surface reads.
//
// WHAT THIS FILE IS
//
// `approvalLabel` used to live in `components/ApprovalsBell.tsx` and was
// imported from there by the full page: a feature reaching into a shared
// component for its vocabulary. V2-3d-1 moved the rules UP to `lib/approvals.ts`
// so the V2 layer could reach them without importing a feature (R2), and these
// are the tests that moved with them — plus the rules the V2 table added (the
// seconds→milliseconds clock, the timeout verdict, the effect tone, the counts).
import { describe, expect, it } from "vitest";
import {
  approvalAmbiguityLabel,
  approvalConfidenceLabel,
  approvalCountLabel,
  approvalCreatedMs,
  approvalEffectTone,
  approvalEventMatches,
  approvalExpired,
  approvalHistoryCounts,
  approvalHistoryLabel,
  approvalHistoryRows,
  approvalLabel,
  approvalQueueCountLabel,
  approvalStatusTone,
  approvalTimeoutMs,
  approvalToolLine,
  type ApprovalHistoryRow,
} from "@/lib/approvals";

/** A resolved decision, as `/api/approvals_log` answers it. */
function row(over: Partial<ApprovalHistoryRow> = {}): ApprovalHistoryRow {
  return {
    approval_id: "h1",
    status: "granted",
    capability: "shell.exec",
    tool: "shell",
    reason: "",
    actor: "agent-run-1",
    correlation_id: "corr-1",
    resolved_by: "operator",
    seq: 1,
    ts_unix_ms: 1_700_000_000_000,
    ...over,
  };
}

describe("approvalLabel (M913)", () => {
  it("joins capability and reason, falling back through the available fields", () => {
    expect(approvalLabel({ capability: "shell.exec", reason: "install deps" })).toBe(
      "shell.exec — install deps",
    );
    expect(approvalLabel({ capability: "net.fetch" })).toBe("net.fetch");
    expect(approvalLabel({ tool_name: "browser" })).toBe("browser");
    expect(approvalLabel({})).toBe("capability");
    // A blank/whitespace reason is not appended.
    expect(approvalLabel({ capability: "x", reason: "  " })).toBe("x");
  });

  it("names the CAPABILITY when the tool is a different word", () => {
    // The capability is the policy's subject; the tool is how it happens.
    expect(approvalLabel({ capability: "shell.exec", tool_name: "bash", reason: "why" })).toBe(
      "shell.exec — why",
    );
  });
});

describe("approvalToolLine", () => {
  it("prints the tool only when it says something the capability does not", () => {
    expect(approvalToolLine({ capability: "shell.exec", tool_name: "bash" })).toBe("bash");
    expect(approvalToolLine({ capability: "shell.exec", tool_name: "shell.exec" })).toBeNull();
  });

  it("prints nothing when either half is missing", () => {
    // A tool with no capability would repeat the label; a capability with no
    // tool has nothing to add.
    expect(approvalToolLine({ tool_name: "bash" })).toBeNull();
    expect(approvalToolLine({ capability: "shell.exec" })).toBeNull();
    expect(approvalToolLine({})).toBeNull();
  });
});

describe("approvalHistoryLabel", () => {
  it("falls back from the reason to the capability to the tool", () => {
    expect(approvalHistoryLabel(row({ reason: "install deps" }))).toBe("install deps");
    expect(approvalHistoryLabel(row({ reason: "", capability: "net.fetch" }))).toBe("net.fetch");
    expect(approvalHistoryLabel(row({ reason: "", capability: "", tool: "browser" }))).toBe(
      "browser",
    );
    expect(approvalHistoryLabel(row({ reason: "", capability: "", tool: "" }))).toBe("decision");
  });
});

describe("approvalStatusTone", () => {
  it("reads a timeout as its own thing, not as a denial", () => {
    expect(approvalStatusTone("granted")).toBe("good");
    expect(approvalStatusTone("denied")).toBe("bad");
    expect(approvalStatusTone("timeout")).toBe("warn");
    // A request whose resolution was never journaled is not a verdict.
    expect(approvalStatusTone("pending")).toBe("neutral");
    expect(approvalStatusTone(undefined)).toBe("neutral");
  });
});

describe("approvalEffectTone", () => {
  it("grades an action by how reversible the daemon says it is", () => {
    expect(approvalEffectTone("irreversible")).toBe("bad");
    expect(approvalEffectTone("compensable")).toBe("warn");
    expect(approvalEffectTone("reversible")).toBe("good");
    expect(approvalEffectTone("read_only")).toBe("neutral");
  });

  it("treats an unknown class as neutral, never as safe", () => {
    expect(approvalEffectTone("quantum")).toBe("neutral");
    expect(approvalEffectTone(undefined)).toBe("neutral");
  });
});

describe("approvalEventMatches", () => {
  it("matches the approval lifecycle and nothing else", () => {
    expect(approvalEventMatches({ kind: "approval.requested" })).toBe(true);
    expect(approvalEventMatches({ kind: "approval.granted" })).toBe(true);
    expect(approvalEventMatches({ kind: "approval.denied" })).toBe(true);
    expect(approvalEventMatches({ kind: "approval.timeout" })).toBe(true);
    expect(approvalEventMatches({ kind: "run.started" })).toBe(false);
    // The DOT matters: a kind that merely starts with the word is not ours.
    expect(approvalEventMatches({ kind: "approvals.requested" })).toBe(false);
    expect(approvalEventMatches({})).toBe(false);
  });
});

describe("approvalHistoryRows", () => {
  const rows = [
    row({ approval_id: "h1", status: "granted" }),
    row({ approval_id: "h2", status: "denied" }),
    row({ approval_id: "h3", status: "timeout" }),
    row({ approval_id: "h4", status: "pending" }),
  ];

  it("returns every row for `all`, and only that verdict for a bucket", () => {
    expect(approvalHistoryRows(rows, "all").map((r) => r.approval_id)).toEqual([
      "h1",
      "h2",
      "h3",
      "h4",
    ]);
    expect(approvalHistoryRows(rows, "granted").map((r) => r.approval_id)).toEqual(["h1"]);
    expect(approvalHistoryRows(rows, "denied").map((r) => r.approval_id)).toEqual(["h2"]);
    expect(approvalHistoryRows(rows, "timeout").map((r) => r.approval_id)).toEqual(["h3"]);
  });

  it("does not hand the caller the log's own array", () => {
    // `all` is a copy: a surface that sorts or filters the result must not
    // reorder the list the counts were computed from.
    const out = approvalHistoryRows(rows, "all");
    expect(out).not.toBe(rows);
    out.reverse();
    expect(rows[0].approval_id).toBe("h1");
  });
});

describe("approvalHistoryCounts", () => {
  it("counts each verdict, and counts every row under `all`", () => {
    const counts = approvalHistoryCounts([
      row({ approval_id: "h1", status: "granted" }),
      row({ approval_id: "h2", status: "granted" }),
      row({ approval_id: "h3", status: "denied" }),
      row({ approval_id: "h4", status: "timeout" }),
      row({ approval_id: "h5", status: "pending" }),
    ]);
    expect(counts).toEqual({ all: 5, granted: 2, denied: 1, timeout: 1 });
  });

  it("is all zeroes for an empty log", () => {
    expect(approvalHistoryCounts([])).toEqual({ all: 0, granted: 0, denied: 0, timeout: 0 });
  });
});

describe("the queue's clock", () => {
  it("converts the wire's SECONDS to milliseconds", () => {
    expect(approvalCreatedMs({ created_unix: 1_700_000_000 })).toBe(1_700_000_000_000);
    expect(approvalTimeoutMs({ timeout_unix: 1_700_000_300 })).toBe(1_700_000_300_000);
  });

  it("treats a missing or zero time as absent", () => {
    // A zero time.Time serialises as a large NEGATIVE number, so "absent" is
    // "not greater than zero" — not "falsy".
    expect(approvalCreatedMs({})).toBeNull();
    expect(approvalCreatedMs({ created_unix: 0 })).toBeNull();
    expect(approvalCreatedMs({ created_unix: -62_135_596_800 })).toBeNull();
    expect(approvalTimeoutMs({ timeout_unix: 0 })).toBeNull();
  });

  it("knows when the auto-deny deadline has passed", () => {
    const now = 1_700_000_000_000;
    expect(approvalExpired({ timeout_unix: 1_700_000_300 }, now)).toBe(false);
    expect(approvalExpired({ timeout_unix: 1_699_999_700 }, now)).toBe(true);
    // The deadline itself is already too late.
    expect(approvalExpired({ timeout_unix: 1_700_000_000 }, now)).toBe(true);
    // No deadline, no expiry.
    expect(approvalExpired({}, now)).toBe(false);
  });
});

describe("the agent's own signals", () => {
  it("prints a confidence only when the daemon measured one", () => {
    // 0 means UNSPECIFIED on the wire (kernel/approval/approval.go).
    expect(approvalConfidenceLabel({ confidence: 0.82 })).toBe("82%");
    expect(approvalConfidenceLabel({ confidence: 0 })).toBeNull();
    expect(approvalConfidenceLabel({})).toBeNull();
  });

  it("never prints a percentage above a hundred", () => {
    expect(approvalConfidenceLabel({ confidence: 1.5 })).toBe("100%");
    expect(approvalAmbiguityLabel({ ambiguity_score: 1.5 })).toBe("100%");
  });

  it("prints an ambiguity only when the daemon measured one", () => {
    expect(approvalAmbiguityLabel({ ambiguity_score: 0.12 })).toBe("12%");
    expect(approvalAmbiguityLabel({ ambiguity_score: 0 })).toBeNull();
    expect(approvalAmbiguityLabel({})).toBeNull();
  });
});

describe("approvalCountLabel", () => {
  it("collapses a hundred or more so the badge never grows", () => {
    expect(approvalCountLabel(0)).toBe("0");
    expect(approvalCountLabel(9)).toBe("9");
    expect(approvalCountLabel(99)).toBe("99");
    expect(approvalCountLabel(100)).toBe("99+");
    expect(approvalCountLabel(4_000)).toBe("99+");
  });
});

describe("approvalQueueCountLabel", () => {
  it("refuses to call an unread queue empty", () => {
    // This is the queue where a click grants a real action: a failed read must
    // not print the all-clear.
    expect(approvalQueueCountLabel([], "daemon unreachable")).toBe("unread");
    expect(approvalQueueCountLabel([], null)).toBe("0");
  });

  it("prints the real number when rows are known, even after a failed refresh", () => {
    expect(approvalQueueCountLabel([{ id: "a1" }], "daemon unreachable")).toBe("1");
  });
});
