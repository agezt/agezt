// The task-list rules: one summary line and one tone per status.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7d moved these two rules out of
// `features/agents/components/agentdetail/tasks.tsx` into `lib/`, because the
// V2 Overview panel prints the same queue with the same words (R2 forbids
// `components/` from importing a feature). Two things can now go wrong in one
// place instead of two, so the rules are pinned here rather than through the
// panel:
//
//   1. the SUMMARY must count what it can name, in a fixed order, and say
//      nothing at all about an empty list;
//   2. the TONE must be a name, not a class — and it must agree with the
//      summary about whitespace, which is the one thing the legacy pair did not
//      do (`" blocked "` was counted as blocked and painted as a plain todo).
import { describe, expect, it } from "vitest";

import { taskGroupSummary, taskStatusTone } from "@/lib/agentdetailtasks";

describe("taskGroupSummary", () => {
  it("counts the four statuses that matter, in a fixed order", () => {
    expect(
      taskGroupSummary([
        { status: "done" },
        { status: "blocked" },
        { status: "doing" },
        { status: "todo" },
      ]),
    ).toBe("1 todo · 1 doing · 1 blocked · 1 done");
  });

  it("leaves out a status nobody is in, rather than printing a zero", () => {
    // A line that reads "0 todo · 2 doing" is a line the operator reads past.
    expect(taskGroupSummary([{ status: "doing" }, { status: "doing" }])).toBe("2 doing");
  });

  it("treats a missing status as todo", () => {
    expect(taskGroupSummary([{}, { status: "" }])).toBe("2 todo");
  });

  it("does not count a status it cannot name", () => {
    // The daemon's vocabulary is fixed; an invented word is not silently folded
    // into `todo`, because that would report work that nobody is doing.
    expect(taskGroupSummary([{ status: "archived" }, { status: "doing" }])).toBe("1 doing");
  });

  it("summarises an empty list as nothing at all", () => {
    // "" and not "0 tasks": the caller skips the element instead of printing an
    // empty span beside the title.
    expect(taskGroupSummary([])).toBe("");
  });

  it("normalises case and surrounding whitespace", () => {
    expect(taskGroupSummary([{ status: " BLOCKED " }, { status: "Doing" }])).toBe(
      "1 doing · 1 blocked",
    );
  });
});

describe("taskStatusTone", () => {
  it("names a tone, never a class", () => {
    // The rule used to return `bg-bad/10 text-bad`, which is why it could not
    // move: it spoke the legacy colour vocabulary. A name is what lets the V2
    // badge and the legacy board each draw it in their own words.
    expect(taskStatusTone("doing")).toBe("accent");
    expect(taskStatusTone("done")).toBe("good");
    expect(taskStatusTone("blocked")).toBe("bad");
    expect(taskStatusTone("todo")).toBe("neutral");
  });

  it("tones a status the summary counts, whitespace and all", () => {
    // THE FIX. The legacy pair disagreed: the summary trimmed, the tone did not,
    // so `" blocked "` was counted as blocked and painted as a plain todo. Both
    // go through one normaliser now, and this is the test that holds it.
    expect(taskStatusTone("  blocked  ")).toBe("bad");
    expect(taskStatusTone("DONE")).toBe("good");
    expect(taskGroupSummary([{ status: "  blocked  " }])).toBe("1 blocked");
  });

  it("gives an unknown status no verdict", () => {
    expect(taskStatusTone("archived")).toBe("neutral");
    expect(taskStatusTone(undefined)).toBe("neutral");
    expect(taskStatusTone("   ")).toBe("neutral");
  });
});
