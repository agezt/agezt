// @vitest-environment jsdom
// The council store — the module-level singleton that keeps a deliberation
// assembling while the operator is on another page.
//
// WHAT THIS FILE IS
//
// V2-3d-4 moves the store up to `lib/councilStore.ts` (the V2 layer may not
// import a feature — R2), and the store had no test of its own: every assertion
// about it lived in the page's test, through a component. These are the store's
// own contracts:
//
//   - a run exists the instant Convene is pressed, before any event arrives;
//   - the firehose folds into the run it names, and an event for a run this
//     browser has never seen creates that run rather than being dropped;
//   - the blocking POST's answer UPGRADES the event-clipped text, and a POST that
//     carries no opinions must not erase the ones the events delivered;
//   - a replay folds the journal oldest-first (it is stored newest-first) and is
//     finished by definition, so a run whose consensus event was pruned cannot
//     spin forever.
//
// The store is a singleton with no reset, so every test names its own
// correlation id and asserts only about that run.
//
// THE REDUCER IS WRAPPED, NOT REPLACED. Two of the store's guards — the
// `council.` prefix and the correlation id — are not observable in the ANSWER:
// the reducer ignores a foreign event anyway, so a state assertion passes
// whether the guard is there or not. What they buy is COST: the firehose carries
// every agent event in the daemon, and without the guards each one would build a
// throwaway run and walk the reducer for nothing. A spy is the only thing that
// can tell "the guard is written" from "the guard is held".
import { describe, it, expect, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { AgentEvent } from "@/app/events";
import { foldCouncilEvent } from "@/lib/council";
import {
  applyCouncilResult,
  genCouncilCorr,
  hydrateCouncilRun,
  ingestCouncilEvent,
  startCouncilRun,
  useCouncilStore,
} from "@/lib/councilStore";

vi.mock("@/lib/council", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/council")>();
  return { ...actual, foldCouncilEvent: vi.fn(actual.foldCouncilEvent) };
});

/** The reducer spy, cleared — every test asserts from a known zero. */
function foldCalls() {
  const fold = vi.mocked(foldCouncilEvent);
  fold.mockClear();
  return fold;
}

const ev = (kind: string, corr: string, payload: Record<string, unknown> = {}, seq = 0): AgentEvent => ({
  kind,
  correlation_id: corr,
  payload,
  seq,
});

describe("startCouncilRun", () => {
  it("seeds the run the instant Convene is pressed, and makes it the active one", () => {
    const corr = "wc-start-1";
    startCouncilRun(corr, "Ship it?", [{ seat: "Elder 1", model: "m1" }], 2);

    const { result } = renderHook(() => useCouncilStore());
    const run = result.current.runs[corr];
    expect(run.question).toBe("Ship it?");
    expect(run.seats).toEqual([{ seat: "Elder 1", model: "m1" }]);
    expect(run.rounds).toBe(2);
    expect(run.done).toBe(false);
    expect(run.phase).toBe("convening");
    expect(result.current.activeCorr).toBe(corr);
  });
});

describe("ingestCouncilEvent", () => {
  it("ignores an event that is not a council event, or that names no correlation", () => {
    const corr = "wc-ingest-ignored";
    startCouncilRun(corr, "q", [{ seat: "Elder 1", model: "m1" }], 0);
    const before = useCouncilStoreSnapshot();
    const fold = foldCalls();

    ingestCouncilEvent(ev("tool.result", corr, {}));
    ingestCouncilEvent({ kind: "council.opinion", payload: {} } as AgentEvent);

    const after = useCouncilStoreSnapshot();
    expect(after.runs[corr]).toBe(before.runs[corr]);
    expect(Object.keys(after.runs).sort()).toEqual(Object.keys(before.runs).sort());
    // …and the firehose's noise never reaches the reducer at all.
    expect(fold).not.toHaveBeenCalled();
  });

  it("folds an opinion into the run it names", () => {
    const corr = "wc-ingest-opinion";
    startCouncilRun(corr, "q", [{ seat: "Elder 1", model: "m1" }], 0);

    ingestCouncilEvent(ev("council.member.started", corr, { seat: "Elder 1", round: 0 }));
    ingestCouncilEvent(ev("council.opinion", corr, { seat: "Elder 1", model: "m1", round: 0, text: "Yes." }));

    const run = useCouncilStoreSnapshot().runs[corr];
    expect(run.opinions).toHaveLength(1);
    expect(run.opinions[0].text).toBe("Yes.");
    expect(Object.keys(run.thinking)).toHaveLength(0);
  });

  it("creates the run when the event names one this browser has never seen", () => {
    // The whole point of wiring the ingest at the APP level: a deliberation that
    // began before this page mounted still assembles.
    const corr = "wc-ingest-unknown";
    ingestCouncilEvent(ev("council.convened", corr, { question: "Why?", seats: [{ seat: "A", model: "m1" }], rounds: 1 }));

    const state = useCouncilStoreSnapshot();
    expect(state.runs[corr].question).toBe("Why?");
    expect(state.runs[corr].seats).toEqual([{ seat: "A", model: "m1" }]);
    expect(state.activeCorr).toBe(corr);
  });

  it("keeps the active run when a later event belongs to another one", () => {
    const first = "wc-ingest-active-1";
    const second = "wc-ingest-active-2";
    startCouncilRun(first, "q1", [{ seat: "A", model: "m1" }], 0);
    // A `council.convened` takes the active slot; an opinion does not steal it.
    ingestCouncilEvent(ev("council.convened", second, { question: "q2", seats: [] }));

    expect(useCouncilStoreSnapshot().activeCorr).toBe(second);

    // …and an opinion for the FIRST run must not steal the slot back: the store
    // keeps watching the run the operator is looking at, whichever run the
    // firehose happens to be talking about.
    ingestCouncilEvent(ev("council.opinion", first, { seat: "A", model: "m1", round: 0, text: "late" }));
    expect(useCouncilStoreSnapshot().activeCorr).toBe(second);
  });
});

describe("applyCouncilResult", () => {
  it("upgrades the event-clipped opinions and completes the run", () => {
    const corr = "wc-apply-1";
    startCouncilRun(corr, "q", [{ seat: "A", model: "m1" }], 0);
    ingestCouncilEvent(ev("council.opinion", corr, { seat: "A", model: "m1", round: 0, text: "clip" }));

    applyCouncilResult(corr, {
      consensus: "The full verdict.",
      dissent: "A disagrees.",
      asOf: "2026-12-05",
      brief: "RESEARCH BRIEF",
      opinions: [{ seat: "A", model: "m1", round: 0, text: "the complete answer" }],
    });

    const run = useCouncilStoreSnapshot().runs[corr];
    expect(run.opinions).toHaveLength(1);
    expect(run.opinions[0].text).toBe("the complete answer");
    expect(run.consensus).toBe("The full verdict.");
    expect(run.dissent).toBe("A disagrees.");
    expect(run.asOf).toBe("2026-12-05");
    expect(run.brief).toBe("RESEARCH BRIEF");
    expect(run.done).toBe(true);
    expect(run.phase).toBe("done");
  });

  it("keeps the opinions the events delivered when the answer carries none", () => {
    const corr = "wc-apply-2";
    startCouncilRun(corr, "q", [{ seat: "A", model: "m1" }], 0);
    ingestCouncilEvent(ev("council.opinion", corr, { seat: "A", model: "m1", round: 0, text: "from the stream" }));

    applyCouncilResult(corr, { consensus: "Verdict.", opinions: [] });

    const run = useCouncilStoreSnapshot().runs[corr];
    expect(run.opinions).toHaveLength(1);
    expect(run.opinions[0].text).toBe("from the stream");
  });

  it("does nothing at all for a run it has never seen", () => {
    const before = useCouncilStoreSnapshot();
    applyCouncilResult("wc-apply-never", { consensus: "x" });
    const after = useCouncilStoreSnapshot();
    expect(after.runs["wc-apply-never"]).toBeUndefined();
    expect(after.activeCorr).toBe(before.activeCorr);
  });
});

describe("hydrateCouncilRun", () => {
  it("folds the journal oldest-first and finishes the run", () => {
    const corr = "wc-hydrate-1";
    const fold = foldCalls();
    // The journal answers newest-first; the fold must still advance the phases.
    hydrateCouncilRun(corr, [
      ev("council.consensus", corr, { consensus: "SQLite for a single node." }, 12),
      ev("council.opinion", corr, { seat: "A", model: "m1", round: 0, text: "SQLite." }, 11),
      ev("council.convened", corr, { question: "Postgres or SQLite?", seats: [{ seat: "A", model: "m1" }], rounds: 1 }, 10),
    ]);

    // The ORDER is the rule, and the finished run cannot show it: a replay is
    // forced done at the end, so the phases it walked through are gone. Only the
    // calls can say which way the journal was folded.
    expect(fold.mock.calls.map((c) => c[1].seq)).toEqual([10, 11, 12]);

    const state = useCouncilStoreSnapshot();
    const run = state.runs[corr];
    expect(run.question).toBe("Postgres or SQLite?");
    expect(run.opinions[0].text).toBe("SQLite.");
    expect(run.consensus).toBe("SQLite for a single node.");
    expect(run.done).toBe(true);
    expect(state.activeCorr).toBe(corr);
  });

  it("finishes a replay whose consensus event was pruned, so it cannot spin forever", () => {
    const corr = "wc-hydrate-2";
    hydrateCouncilRun(corr, [
      ev("council.member.started", corr, { seat: "A", round: 0 }, 3),
      ev("council.convened", corr, { question: "q", seats: [{ seat: "A", model: "m1" }] }, 2),
    ]);

    const run = useCouncilStoreSnapshot().runs[corr];
    expect(run.done).toBe(true);
    expect(run.phase).toBe("done");
    expect(Object.keys(run.thinking)).toHaveLength(0);
  });

  it("skips the events that are not council events", () => {
    const corr = "wc-hydrate-3";
    const fold = foldCalls();
    hydrateCouncilRun(corr, [
      ev("tool.result", corr, { output: "noise" }, 5),
      ev("council.convened", corr, { question: "q", seats: [] }, 4),
    ]);
    const run = useCouncilStoreSnapshot().runs[corr];
    expect(run.question).toBe("q");
    expect(run.opinions).toHaveLength(0);
    // The journal is the whole firehose for that correlation, not just the
    // council's share of it: only the council's events are folded.
    expect(fold.mock.calls.map((c) => c[1].kind)).toEqual(["council.convened"]);
  });
});

describe("useCouncilStore", () => {
  it("re-renders a subscriber when the store changes", () => {
    const corr = "wc-subscribe-1";
    const { result } = renderHook(() => useCouncilStore());
    expect(result.current.runs[corr]).toBeUndefined();

    act(() => {
      startCouncilRun(corr, "q", [{ seat: "A", model: "m1" }], 0);
    });

    expect(result.current.runs[corr].question).toBe("q");
  });
});

describe("genCouncilCorr", () => {
  it("mints an id the daemon's sanitizeCorr accepts, and a fresh one each time", () => {
    const a = genCouncilCorr();
    const b = genCouncilCorr();
    expect(a.startsWith("wc-")).toBe(true);
    // sanitizeCorr allows plain [A-Za-z0-9_-] only.
    expect(a).toMatch(/^wc-[A-Za-z0-9_-]+$/);
    expect(b).toMatch(/^wc-[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
  });
});

/** The store's current state, read outside React. */
function useCouncilStoreSnapshot() {
  const { result } = renderHook(() => useCouncilStore());
  return result.current;
}
