import { describe, it, expect } from "vitest";
import {
  newCouncilRun,
  foldCouncilEvent,
  seatStatus,
  currentRound,
  opinionsByRound,
  roundLabel,
  progressLabel,
  lastOpinionFor,
  councilMonogram,
  councilPastRow,
  councilRoundsSentence,
  COUNCIL_ROUND_CHOICES,
  councilSeatsValid,
  councilSeatTone,
  type CouncilRun,
} from "@/lib/council";
import type { AgentEvent } from "@/app/events";

const ev = (kind: string, payload: Record<string, unknown>, corr = "wc-1"): AgentEvent => ({
  kind,
  correlation_id: corr,
  payload,
});

function seed(): CouncilRun {
  return newCouncilRun("wc-1", 1000, {
    question: "Ship it?",
    seats: [
      { seat: "Elder 1", model: "deepseek-chat" },
      { seat: "Elder 2", model: "gpt-4o" },
    ],
    rounds: 1,
  });
}

describe("foldCouncilEvent", () => {
  it("ignores non-council and corr-less events", () => {
    const r = seed();
    expect(foldCouncilEvent(r, ev("tool.result", {}), 2)).toBe(r);
    expect(foldCouncilEvent(r, { kind: "council.opinion", payload: {} }, 2)).toBe(r);
  });

  it("convened sets seats/rounds and moves to deliberating", () => {
    let r = newCouncilRun("wc-1", 1000);
    r = foldCouncilEvent(r, ev("council.convened", {
      question: "Ship it?",
      seats: [{ seat: "Elder 1", model: "m1" }, { seat: "Elder 2", model: "m2" }],
      rounds: 2,
    }), 1100);
    expect(r.phase).toBe("deliberating");
    expect(r.seats).toHaveLength(2);
    expect(r.rounds).toBe(2);
    expect(r.question).toBe("Ship it?");
  });

  it("brief records the dated research brief", () => {
    let r = seed();
    r = foldCouncilEvent(
      r,
      ev("council.brief", { as_of: "2026-06-29", count: 2, text: "RESEARCH BRIEF — live web results retrieved 2026-06-29..." }),
      1150,
    );
    expect(r.asOf).toBe("2026-06-29");
    expect(r.brief).toContain("RESEARCH BRIEF");
    // An unknown/odd brief payload doesn't clobber an existing brief.
    const r2 = foldCouncilEvent(r, ev("council.brief", {}), 1160);
    expect(r2.asOf).toBe("2026-06-29");
    expect(r2.brief).toContain("RESEARCH BRIEF");
  });

  it("member.started marks a seat thinking; opinion clears it and records text", () => {
    let r = seed();
    r = foldCouncilEvent(r, ev("council.member.started", { seat: "Elder 1", model: "deepseek-chat", round: 0 }), 1200);
    expect(seatStatus(r, "Elder 1")).toBe("thinking");
    expect(seatStatus(r, "Elder 2")).toBe("waiting");

    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", model: "deepseek-chat", round: 0, text: "Yes, ship.", error: false }), 1300);
    expect(seatStatus(r, "Elder 1")).toBe("done");
    expect(lastOpinionFor(r, "Elder 1")?.text).toBe("Yes, ship.");
    expect(Object.keys(r.thinking)).toHaveLength(0);
  });

  it("opinion with error_text surfaces the error", () => {
    let r = seed();
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 2", model: "gpt-4o", round: 0, text: "", error: true, error_text: "rate limited" }), 1300);
    expect(seatStatus(r, "Elder 2")).toBe("error");
    expect(lastOpinionFor(r, "Elder 2")?.error).toBe("rate limited");
  });

  it("re-delivered opinion replaces, not duplicates", () => {
    let r = seed();
    const e = ev("council.opinion", { seat: "Elder 1", model: "m1", round: 0, text: "v1" });
    r = foldCouncilEvent(r, e, 1300);
    r = foldCouncilEvent(r, { ...e, payload: { ...e.payload, text: "v2" } }, 1400);
    expect(r.opinions.filter((o) => o.seat === "Elder 1" && o.round === 0)).toHaveLength(1);
    expect(lastOpinionFor(r, "Elder 1")?.text).toBe("v2");
  });

  it("consensus sets the verdict, clears thinking, completes the run", () => {
    let r = seed();
    r = foldCouncilEvent(r, ev("council.member.started", { seat: "Elder 1", round: 0 }), 1200);
    r = foldCouncilEvent(r, ev("council.consensus", { consensus: "Ship on Friday.", dissent: "Elder 2 prefers Monday." }), 1500);
    expect(r.done).toBe(true);
    expect(r.phase).toBe("done");
    expect(r.consensus).toBe("Ship on Friday.");
    expect(r.dissent).toBe("Elder 2 prefers Monday.");
    expect(Object.keys(r.thinking)).toHaveLength(0);
  });
});

describe("selectors", () => {
  it("currentRound tracks the furthest round and groups opinions ascending", () => {
    let r = seed();
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", round: 0, text: "a" }), 1);
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", round: 1, text: "b" }), 2);
    expect(currentRound(r)).toBe(1);
    const groups = opinionsByRound(r);
    expect(groups.map((g) => g.round)).toEqual([0, 1]);
  });

  it("lastOpinionFor answers with the newest opinion for a seat, not the first", () => {
    // The live view reads a seat's state from its LATEST opinion, so "which one"
    // is the rule: a seat that opened in round 0 and errored in round 1 is an
    // errored seat, not a done one. A single-opinion run cannot show this.
    let r = seed();
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", round: 0, text: "opening" }), 1);
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", round: 1, text: "later" }), 2);
    expect(lastOpinionFor(r, "Elder 1")?.text).toBe("later");
    // A seat that has not spoken has no opinion at all.
    expect(lastOpinionFor(r, "Elder 2")).toBeUndefined();
  });

  it("roundLabel names opening vs deliberation", () => {
    expect(roundLabel(0)).toBe("Opening positions");
    expect(roundLabel(2)).toBe("Deliberation round 2");
  });

  it("progressLabel reflects phase", () => {
    let r = newCouncilRun("wc-1", 0);
    expect(progressLabel(r)).toBe("Convening the council…");
    r = foldCouncilEvent(r, ev("council.member.started", { seat: "Elder 1", round: 0 }), 1);
    expect(progressLabel(r)).toContain("deliberating");
    r = foldCouncilEvent(r, ev("council.consensus", { consensus: "done" }), 2);
    expect(progressLabel(r)).toBe("Verdict reached");
  });
});

// The rules both surfaces draw (V2-3d-4). Each of these was either inline in the
// legacy page or a raw colour literal in it — a second copy in the V2 surface
// would be a second rule, and the two would drift.
describe("the rules both surfaces draw", () => {
  it("councilSeatTone says what a seat's state means, without a hue of its own", () => {
    expect(councilSeatTone("waiting")).toBe("muted");
    expect(councilSeatTone("thinking")).toBe("accent");
    expect(councilSeatTone("done")).toBe("good");
    expect(councilSeatTone("error")).toBe("bad");
  });

  it("councilSeatTone follows the fold, not the render", () => {
    let r = seed();
    expect(councilSeatTone(seatStatus(r, "Elder 1"))).toBe("muted");
    r = foldCouncilEvent(r, ev("council.member.started", { seat: "Elder 1", round: 0 }), 1);
    expect(councilSeatTone(seatStatus(r, "Elder 1"))).toBe("accent");
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", round: 0, text: "yes" }), 2);
    expect(councilSeatTone(seatStatus(r, "Elder 1"))).toBe("good");
    r = foldCouncilEvent(r, ev("council.opinion", { seat: "Elder 1", round: 1, text: "", error_text: "rate limited" }), 3);
    expect(councilSeatTone(seatStatus(r, "Elder 1"))).toBe("bad");
  });

  it("councilMonogram takes the first letter of the first two words", () => {
    expect(councilMonogram("Elder Alpha")).toBe("EA");
    expect(councilMonogram("critic")).toBe("C");
    expect(councilMonogram("  Elder   Beta   the Third ")).toBe("EB");
    // A seat with no name at all is not a crash on `w[0]`.
    expect(councilMonogram("")).toBe("");
    expect(councilMonogram("   ")).toBe("");
  });

  it("councilSeatsValid refuses a membership the daemon would refuse", () => {
    expect(councilSeatsValid([{ seat: "A", model: "m1" }, { seat: "B", model: "m2" }])).toBe(true);
    // The daemon answers `args.members[i].model is required` for a blank one.
    expect(councilSeatsValid([{ seat: "A", model: "m1" }, { seat: "B", model: "" }])).toBe(false);
    expect(councilSeatsValid([{ seat: "A", model: "   " }])).toBe(false);
    // And an EMPTY panel is not a membership: there would be nobody to convene.
    expect(councilSeatsValid([])).toBe(false);
  });

  it("councilPastRow reads a journaled convening, and survives one that lost its payload", () => {
    const row = councilPastRow(
      ev("council.convened", {
        question: "Postgres or SQLite?",
        seats: ["Planner", "Critic"],
        rounds: 2,
      }),
    );
    expect(row).toEqual({ corr: "wc-1", question: "Postgres or SQLite?", seats: 2, rounds: 2 });

    // A payload that is missing, or carries the wrong shape, still yields a row.
    expect(councilPastRow({ kind: "council.convened" } as AgentEvent)).toEqual({
      corr: "",
      question: "",
      seats: 0,
      rounds: null,
    });
    expect(councilPastRow(ev("council.convened", { seats: "Planner", rounds: "2" }))).toEqual({
      corr: "wc-1",
      question: "",
      seats: 0,
      rounds: null,
    });
  });

  it("councilRoundsSentence says what a round count means", () => {
    expect(councilRoundsSentence(1)).toBe("1 deliberation round after the opening positions.");
    expect(councilRoundsSentence(3)).toBe("3 deliberation rounds after the opening positions.");
    // A count the daemon REWRITES is answered with what the daemon does, not
    // with a sentence it would break. The console offers no such count
    // (COUNCIL_ROUND_CHOICES), so this is the defensive branch, not a control.
    expect(councilRoundsSentence(0)).toBe(
      "The daemon answers 0 with its default: 1 deliberation round after the opening positions.",
    );
  });

  it("offers only the round counts the daemon will actually run", () => {
    // `rounds <= 0` is replaced by the daemon's default of one
    // (kernel/modules/reasoning/council.go), so a "0" control would ask for one
    // thing and run another. The list is the one rule both surfaces draw.
    expect(COUNCIL_ROUND_CHOICES.length).toBeGreaterThan(0);
    for (const n of COUNCIL_ROUND_CHOICES) {
      expect(n).toBeGreaterThan(0);
      expect(Number.isInteger(n)).toBe(true);
      // …and every offered count has a sentence that states it plainly.
      expect(councilRoundsSentence(n)).toBe(
        `${n} deliberation round${n === 1 ? "" : "s"} after the opening positions.`,
      );
    }
  });
});

