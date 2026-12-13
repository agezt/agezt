// The AgentDetail surface's comms rules — the mailbox subjects, the two
// wake-arm refusals, the board selectors and the inbox priority summary.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7a moves those rules from
// `features/agents/components/agentdetail/comms.tsx` to
// `lib/agentdetailcomms.ts`, and the six witnesses that pinned them moved with
// it, bodies unchanged: a moved test that was also rewritten would prove nothing
// about the move.
//
// WHAT WAS WRITTEN HERE
//
// One witness is NEW: the first mutation run showed that nothing held the rule
// that only an EVENT trigger arms a mailbox wake, so it is pinned here.
import { describe, expect, it } from "vitest";
import {
  agentBoardMessages,
  agentInboxPrioritySummary,
  agentMailboxSubjects,
  mailboxSubjectBinding,
  mailboxWakeArmIssue,
  messageAckedBy,
  messageAckedByLabel,
  operatorWakeIssue,
  waitingForAgent,
} from "@/lib/agentdetailcomms";

describe("agent mailbox helpers", () => {
  it("derives stable mailbox wake subjects from the agent slug", () => {
    expect(agentMailboxSubjects("ops")).toEqual([
      { kind: "dm", label: "DM", subject: "board.dm.ops" },
      { kind: "help", label: "Help", subject: "board.help.ops" },
      { kind: "broadcast", label: "Broadcast", subject: "board.broadcast" },
    ]);
    expect(
      mailboxSubjectBinding(
        [
          {
            id: "so-1",
            name: "ops mailbox",
            enabled: true,
            triggers: [{ type: "event", subject: "board.dm.ops" }],
          },
        ],
        "board.dm.ops",
      )?.name,
    ).toBe("ops mailbox");
  });

  it("binds only an event trigger to a mailbox subject", () => {
    // A standing order that merely NAMES the subject on a cron trigger is not
    // armed for it; only an event trigger wakes on the board.
    expect(
      mailboxSubjectBinding(
        [
          {
            id: "so-cron",
            name: "nightly",
            enabled: true,
            triggers: [{ type: "cron", subject: "board.dm.ops" }],
          },
          {
            id: "so-event",
            name: "ops mailbox",
            enabled: true,
            triggers: [{ type: "event", subject: "board.dm.ops" }],
          },
        ],
        "board.dm.ops",
      )?.name,
    ).toBe("ops mailbox");
    expect(
      mailboxSubjectBinding(
        [{ id: "so-cron", name: "nightly", enabled: true, triggers: [{ type: "cron", subject: "board.dm.ops" }] }],
        "board.dm.ops",
      ),
    ).toBeUndefined();
  });

  it("explains why unmanaged mailbox wake cannot be armed directly", () => {
    expect(mailboxWakeArmIssue({})).toBe("");
    expect(mailboxWakeArmIssue({ enabled: false })).toBe("resume this agent before arming mailbox wake");
    expect(mailboxWakeArmIssue({ retired: true })).toBe("revive this agent before arming mailbox wake");
    expect(mailboxWakeArmIssue({ direct_callable: false, parent_agent: "lead" })).toBe(
      "managed sub-agent; arm mailbox wake on lead",
    );
    expect(mailboxWakeArmIssue({ kind: "subagent", parent_agent: "lead" })).toBe(
      "managed sub-agent; arm mailbox wake on lead",
    );
    expect(mailboxWakeArmIssue({ direct_callable: true }, { channel_allowed: false, manager: "lead" })).toBe(
      "channel wake blocked; arm mailbox wake on lead",
    );
    expect(mailboxWakeArmIssue({ direct_callable: true }, { channel_allowed: false, reason: "channel policy denied" })).toBe(
      "channel policy denied",
    );
  });

  it("explains when an operator wake is not allowed directly", () => {
    expect(operatorWakeIssue({})).toBe("");
    expect(operatorWakeIssue({ enabled: false })).toBe("resume this agent before waking it");
    expect(operatorWakeIssue({ retired: true })).toBe("revive this agent before waking it");
    expect(operatorWakeIssue({ direct_callable: false, parent_agent: "lead" })).toBe(
      "managed sub-agent; wake lead instead",
    );
    expect(operatorWakeIssue({ kind: "subagent", parent_agent: "lead" })).toBe(
      "managed sub-agent; wake lead instead",
    );
  });

  it("keeps sent, directed, broadcast, and acknowledged messages sorted newest first", () => {
    const got = agentBoardMessages(
      [
        { id: "old", from: "ops", to: "researcher", text: "a", ts_unix_ms: 1 },
        { id: "mine", from: "researcher", to: "ops", text: "b", ts_unix_ms: 3 },
        { id: "all", from: "ops", to: "*", text: "c", ts_unix_ms: 2 },
        { id: "seen", from: "ops", to: "writer", text: "d", acked_by: ["researcher"], ts_unix_ms: 4 },
        { id: "other", from: "ops", to: "writer", text: "e", ts_unix_ms: 5 },
      ],
      "researcher",
    );
    expect(got.map((m) => m.id)).toEqual(["seen", "mine", "all", "old"]);
  });

  it("treats replied or acked messages as no longer waiting", () => {
    const messages = [
      { id: "q1", from: "ops", to: "researcher", text: "still waiting" },
      { id: "q2", from: "ops", to: "researcher", text: "answered" },
      { id: "r2", from: "researcher", to: "ops", reply_to: "q2", text: "done" },
      { id: "b1", from: "ops", to: "*", text: "acked", acked_by: ["Researcher"] },
      { id: "b2", from: "ops", to: "*", text: "broadcast waiting" },
      { id: "self", from: "researcher", to: "*", text: "not waiting for self" },
    ];

    expect(messageAckedBy(messages[3], "researcher")).toBe(true);
    expect(messageAckedByLabel(messages[3])).toBe("Researcher");
    expect(waitingForAgent(messages, "researcher").map((m) => m.id)).toEqual(["q1", "b2"]);
  });

  it("summarizes direct, broadcast, help, replied, and stale inbox priority buckets", () => {
    const now = Date.UTC(2026, 0, 2, 12);
    expect(agentInboxPrioritySummary([
      { id: "direct", from: "lead", to: "researcher", text: "direct", ts_unix_ms: now - 2 * 60 * 60 * 1000 },
      { id: "broadcast", from: "ops", to: "*", text: "broadcast", ts_unix_ms: now - 25 * 60 * 60 * 1000 },
      { id: "help", from: "ops", to: "researcher", text: "help", help: true, ts_unix_ms: now - 10 * 60 * 1000 },
      { id: "answered", from: "ops", to: "researcher", text: "answered", ts_unix_ms: now - 5 * 60 * 1000 },
      { id: "reply", from: "researcher", to: "ops", reply_to: "answered", text: "done", ts_unix_ms: now - 4 * 60 * 1000 },
      { id: "seen", from: "ops", to: "researcher", text: "seen", acked_by: ["researcher"], ts_unix_ms: now - 3 * 60 * 1000 },
    ], "researcher", now)).toEqual({
      direct: 2,
      broadcast: 1,
      help: 1,
      replied: 1,
      stale: 1,
      waiting: 3,
      label: "3 waiting",
      detail: "2 direct · 1 broadcast · 1 help · 1 replied · 1 stale",
      tone: "warn",
    });
  });
});
