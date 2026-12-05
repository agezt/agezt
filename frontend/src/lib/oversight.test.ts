// The supervisory dashboard's rules, held one by one.
//
// WHAT THIS FILE IS
//
// V2-3d-3 moves the Overseer's rules up to `lib/oversight.ts` so the V2 surface
// can reach them without importing a feature (R2). A rule that moved is a rule
// that can be dropped by accident, so every one of them is held here by a test
// that FAILS when the rule does — not by a test that merely runs the code.
import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@/app/events";
import {
  oversightActiveRuns,
  oversightAgentState,
  oversightEventLine,
  oversightRecentEvents,
  oversightRetirable,
  oversightRetireConfirm,
  oversightRetireReport,
  oversightReviveReport,
  oversightRoster,
  oversightRunView,
  overseerShouldRefresh,
} from "@/lib/oversight";

/** The event kinds the dashboard refetches on — every one of them, by name. */
const REFRESH_KINDS = [
  "task.received",
  "task.completed",
  "task.failed",
  "task.continued",
  "subagent.spawned",
  "council.consensus",
  "board.posted",
  "agent.retry",
  "agent.repair",
  "agent.resolve",
  "doctor.auto_repair",
];

describe("overseerShouldRefresh", () => {
  it("refetches on every state-changing kind, by name", () => {
    for (const kind of REFRESH_KINDS) {
      expect(overseerShouldRefresh({ kind }), kind).toBe(true);
    }
  });

  it("refetches on an incident-family SUBJECT the kind does not name", () => {
    // `doctor.auto_repair` arrives with a kind of `info`; the subject is what
    // makes it significant, so the set alone would miss it.
    expect(overseerShouldRefresh({ subject: "doctor.auto_repair", kind: "info" })).toBe(true);
    expect(overseerShouldRefresh({ subject: "agent.repair", kind: "info" })).toBe(true);
  });

  it("ignores the raw feed noise", () => {
    expect(overseerShouldRefresh({ kind: "llm.token" })).toBe(false);
    expect(overseerShouldRefresh({ kind: "tool.invoked" })).toBe(false);
    expect(overseerShouldRefresh({})).toBe(false);
  });
});

describe("oversightEventLine", () => {
  it("reads an incident event with the shared incident summary", () => {
    const line = oversightEventLine({
      subject: "doctor.auto_repair",
      kind: "info",
      payload: { agent: "builder", delegate_to: "lead", reason: "tool denied" },
    });
    expect(line.label).toBe("builder · to lead · tool denied · doctor.auto_repair");
    expect(line.icon).toBe("incident");
  });

  it("paints an automatic repair as a warning and the rest of the family as information", () => {
    expect(oversightEventLine({ subject: "doctor.auto_repair", kind: "info" }).tone).toBe("warn");
    expect(oversightEventLine({ subject: "agent.resolve", kind: "info" }).tone).toBe("info");
  });

  it("names a run by its intent, then its correlation id, then the word task", () => {
    expect(oversightEventLine({ kind: "task.received", payload: { intent: "sync catalog" } })).toEqual({
      label: "Run started: sync catalog",
      tone: "accent",
      icon: "run-started",
    });
    expect(
      oversightEventLine({ kind: "task.received", correlation_id: "run-7" }).label,
    ).toBe("Run started: run-7");
    expect(oversightEventLine({ kind: "task.received" }).label).toBe("Run started: task");
  });

  it("counts the iterations a completed run took, and says nothing when there were none", () => {
    expect(oversightEventLine({ kind: "task.completed", payload: { iters: 3 } })).toEqual({
      label: "Run completed (3 iters)",
      tone: "good",
      icon: "run-completed",
    });
    expect(oversightEventLine({ kind: "task.completed" }).label).toBe("Run completed");
  });

  it("prints a failure's error, and only when there is one", () => {
    expect(oversightEventLine({ kind: "task.failed", payload: { error: "tool denied" } })).toEqual({
      label: "Run failed: tool denied",
      tone: "bad",
      icon: "run-failed",
    });
    expect(oversightEventLine({ kind: "task.failed" }).label).toBe("Run failed");
  });

  it("says an auto-continued run passed its iteration limit", () => {
    expect(oversightEventLine({ kind: "task.continued" })).toEqual({
      label: "Run auto-continued past the iteration limit",
      tone: "neutral",
      icon: "run-continued",
    });
  });

  it("names a spawned sub-agent by its task, then its correlation, then the word delegated", () => {
    expect(oversightEventLine({ kind: "subagent.spawned", payload: { task: "read the log" } }).label).toBe(
      "Sub-agent spawned: read the log",
    );
    expect(
      oversightEventLine({ kind: "subagent.spawned", payload: { child_correlation: "child-1" } }).label,
    ).toBe("Sub-agent spawned: child-1");
    expect(oversightEventLine({ kind: "subagent.spawned" }).label).toBe("Sub-agent spawned: delegated");
  });

  it("reads a council consensus as information, not as a colour of its own", () => {
    expect(oversightEventLine({ kind: "council.consensus" })).toEqual({
      label: "Council reached consensus",
      tone: "info",
      icon: "council",
    });
  });

  it("separates a call for help from an ordinary board post", () => {
    expect(oversightEventLine({ kind: "board.posted", payload: { help: true, from: "ops" } })).toEqual({
      label: "Help requested by ops",
      tone: "warn",
      icon: "help",
    });
    expect(oversightEventLine({ kind: "board.posted", payload: { from: "ops" } })).toEqual({
      label: "Board post by ops",
      tone: "neutral",
      icon: "board",
    });
    expect(oversightEventLine({ kind: "board.posted", payload: { help: true } }).label).toBe(
      "Help requested by agent",
    );
  });

  it("prints a retry's attempt and its reason", () => {
    expect(
      oversightEventLine({
        kind: "agent.retry",
        payload: { agent: "builder", next_attempt: 2, max_attempts: 3, reason: "timeout" },
      }),
    ).toEqual({ label: "Retrying builder 2/3: timeout", tone: "warn", icon: "retry" });
    expect(oversightEventLine({ kind: "agent.retry", actor: "ops" }).label).toBe("Retrying ops");
    expect(oversightEventLine({ kind: "agent.retry" }).label).toBe("Retrying agent");
  });

  it("falls back to the raw kind, and to the word event", () => {
    expect(oversightEventLine({ kind: "llm.token" })).toEqual({
      label: "llm.token",
      tone: "neutral",
      icon: "event",
    });
    expect(oversightEventLine({}).label).toBe("event");
  });

  it("drops a payload value that is not text instead of printing it", () => {
    // A number or an object in `intent` is not a label; the old page's local
    // `clip` returned "" for it and the shared one would stringify it.
    expect(oversightEventLine({ kind: "task.received", payload: { intent: 42 } }).label).toBe(
      "Run started: task",
    );
    expect(oversightEventLine({ kind: "task.failed", payload: { error: { code: 1 } } }).label).toBe(
      "Run failed",
    );
  });

  it("cuts a long payload value instead of printing all of it", () => {
    const long = "x".repeat(200);
    const label = oversightEventLine({ kind: "task.received", payload: { intent: long } }).label;
    expect(label.length).toBeLessThan(100);
    expect(label.endsWith("…")).toBe(true);
  });
});

describe("oversightActiveRuns", () => {
  it("keeps a run with no status, because the daemon omits it while a run is in flight", () => {
    const got = oversightActiveRuns([
      { correlation_id: "a", status: "running" },
      { correlation_id: "b" },
      { correlation_id: "c", status: "completed" },
      { correlation_id: "d", status: "failed" },
    ]);
    expect(got.map((r) => r.correlation_id)).toEqual(["a", "b"]);
  });
});

describe("oversightAgentState", () => {
  it("reads retired as an exact true, not as anything truthy", () => {
    expect(oversightAgentState({ slug: "x", retired: true })).toBe("retired");
    // The roster counter used to exclude this row while its badge drew it as
    // enabled: two readings of one value.
    expect(oversightAgentState({ slug: "x", retired: "yes" as unknown as boolean })).toBe("enabled");
    expect(oversightAgentState({ slug: "x", retired: false })).toBe("enabled");
  });

  it("reads a disabled agent as paused and an absent flag as enabled", () => {
    expect(oversightAgentState({ slug: "x", enabled: false })).toBe("paused");
    expect(oversightAgentState({ slug: "x", enabled: true })).toBe("enabled");
    expect(oversightAgentState({ slug: "x" })).toBe("enabled");
  });

  it("puts a retired agent in the graveyard whatever its enabled flag says", () => {
    expect(oversightAgentState({ slug: "x", retired: true, enabled: true })).toBe("retired");
    // The daemon's store pauses an agent the moment it retires it
    // (`roster_store.go` — "a graveyard agent does not run"), so a REAL
    // graveyard row arrives with `enabled: false`. Reading the flag first
    // would call every retired agent paused, and the fleet's counters would
    // fold the graveyard into the live roster.
    expect(oversightAgentState({ slug: "x", retired: true, enabled: false })).toBe("retired");
  });
});

describe("oversightRoster", () => {
  it("counts the LIVE roster and reports the graveyard beside it", () => {
    const got = oversightRoster([
      { slug: "a", enabled: true },
      { slug: "b", enabled: false },
      { slug: "c", retired: true },
      { slug: "d" },
    ]);
    expect(got).toEqual({ total: 3, enabled: 2, paused: 1, retired: 1 });
  });

  it("adds up an empty roster to zero rather than to undefined", () => {
    expect(oversightRoster([])).toEqual({ total: 0, enabled: 0, paused: 0, retired: 0 });
  });
});

describe("oversightRecentEvents", () => {
  it("keeps the significant events, newest first, and nothing else", () => {
    const events: AgentEvent[] = [
      { kind: "llm.token", seq: 5 },
      { kind: "agent.retry", seq: 4 },
      { kind: "tool.invoked", seq: 3 },
      { kind: "task.completed", seq: 2 },
    ];
    expect(oversightRecentEvents(events).map((e) => e.seq)).toEqual([4, 2]);
  });

  it("keeps at most the feed limit", () => {
    const events: AgentEvent[] = Array.from({ length: 30 }, (_, i) => ({
      kind: "task.received",
      seq: i,
    }));
    expect(oversightRecentEvents(events)).toHaveLength(10);
    expect(oversightRecentEvents(events, 3)).toHaveLength(3);
  });
});

describe("oversightRetirable", () => {
  it("never offers to retire the identity the others report to", () => {
    expect(oversightRetirable("owner")).toBe(false);
    expect(oversightRetirable("builder")).toBe(true);
    expect(oversightRetirable("owner-2")).toBe(true);
  });
});

describe("oversightRetireConfirm", () => {
  it("names the target, the blast radius and the way back", () => {
    expect(oversightRetireConfirm("builder")).toEqual({
      title: "Retire builder?",
      message: "Move this durable agent to the graveyard.",
      target: "Agent builder",
      impact: "Stops new wakes and delegation, and pauses its standing orders and schedules.",
      recovery:
        "The identity and history are preserved. Revive the agent later; paused triggers must be re-enabled explicitly.",
      confirmLabel: "Retire agent",
      danger: true,
    });
  });
});

describe("oversightRetireReport", () => {
  it("reports what the daemon says it paused, in the daemon's own numbers", () => {
    expect(oversightRetireReport("builder", { standing_paused: 3, schedules_paused: 1 })).toBe(
      "Retired builder — paused 3 standing orders and 1 schedule.",
    );
    expect(oversightRetireReport("builder", { standing_paused: 1, schedules_paused: 2 })).toBe(
      "Retired builder — paused 1 standing order and 2 schedules.",
    );
  });

  it("reports a retirement that paused nothing as zero, not as nothing at all", () => {
    expect(oversightRetireReport("builder", { standing_paused: 0, schedules_paused: 0 })).toBe(
      "Retired builder — paused 0 standing orders and 0 schedules.",
    );
  });
});

describe("oversightReviveReport", () => {
  // The daemon's store pauses an agent when it retires it and leaves it paused
  // on revival, so "nothing is left paused" is the rare answer, not the common
  // one — and printing it while the agent sat disabled would be a false sentence.
  it("says the agent itself is paused, because a revival does not resume it", () => {
    expect(
      oversightReviveReport("builder", {
        profile: { enabled: false },
        standing_paused: 0,
        schedules_paused: 0,
      }),
    ).toBe("Revived builder — the agent is paused; resume it when it should run again.");
  });

  it("says what a revival left paused, because it does not re-enable them", () => {
    expect(
      oversightReviveReport("builder", {
        profile: { enabled: true },
        standing_paused: 2,
        schedules_paused: 1,
      }),
    ).toBe(
      "Revived builder — 2 standing orders and 1 schedule are still paused; re-enable them explicitly.",
    );
  });

  it("reports both halves when the agent and its triggers are paused", () => {
    expect(
      oversightReviveReport("builder", {
        profile: { enabled: false },
        standing_paused: 1,
        schedules_paused: 0,
      }),
    ).toBe(
      "Revived builder — the agent is paused; resume it when it should run again. 1 standing order and 0 schedules are still paused; re-enable them explicitly.",
    );
  });

  it("says so plainly when a revival really left nothing paused", () => {
    expect(
      oversightReviveReport("builder", {
        profile: { enabled: true },
        standing_paused: 0,
        schedules_paused: 0,
      }),
    ).toBe("Revived builder — nothing is left paused.");
  });

  it("claims nothing about the agent when the daemon sent no profile", () => {
    expect(oversightReviveReport("builder", { standing_paused: 0, schedules_paused: 0 })).toBe(
      "Revived builder — nothing is left paused.",
    );
  });
});

describe("oversightRunView", () => {
  it("prefers the live stream where it has an answer", () => {
    const got = oversightRunView(
      { agent: "row-agent", phase: "row-phase", tool: "row-tool", model: "row-model" },
      {
        agent: "live-agent",
        phase: "using tool",
        tool: "shell.exec",
        model: "gpt-5",
        wakeSource: "schedule",
        scheduleId: "sch-sync",
        lastEventMs: 300,
      },
    );
    expect(got).toEqual({
      agent: "live-agent",
      phase: "using tool",
      tool: "shell.exec",
      model: "gpt-5",
      wake: "schedule sch-sync",
      lastEventMs: 300,
    });
  });

  it("falls back to the run's own row, which is the only answer for an older run", () => {
    expect(oversightRunView({ agent: "ops", phase: "thinking", tool: "fs", model: "gpt-5" })).toEqual({
      agent: "ops",
      phase: "thinking",
      tool: "fs",
      model: "gpt-5",
      wake: "",
      lastEventMs: 0,
    });
  });

  it("prints no wake label for a context that carries no wake source", () => {
    expect(oversightRunView({}, { agent: "ops" }).wake).toBe("");
  });

  it("answers with empty strings rather than undefined for a row with nothing", () => {
    expect(oversightRunView({})).toEqual({
      agent: "",
      phase: "",
      tool: "",
      model: "",
      wake: "",
      lastEventMs: 0,
    });
  });
});
