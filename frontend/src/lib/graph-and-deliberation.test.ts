import { expect, it } from "vitest";
import * as world from "./world";
import * as market from "./market";
import * as council from "./council";
import * as conductor from "./conductor";

it("counts custom entity kinds without inherited values", () => {
  expect(world.kindBreakdown([{ name: "a", kind: "place" }])[0].count).toEqual(1);
  expect(world.kindBreakdown([{ name: "a", kind: "constructor" }])[0].count).toEqual(1);
});

it("resolves exported entity IDs consistently with trimmed endpoints", () => {
  expect(
    world.parseWorldJSON(
      JSON.stringify({ entities: [{ id: "b", name: "Bob" }], edges: [{ from: "b", verb: "owns", to: "Cat" }] }),
    ).relations[0].from,
  ).toEqual("Bob");
  expect(
    world.parseWorldJSON(
      JSON.stringify({ entities: [{ id: " b ", name: "Bob" }], edges: [{ from: " b ", verb: "owns", to: "Cat" }] }),
    ).relations[0].from,
  ).toEqual("Bob");
});

it("rejects blank or identical trimmed endpoints", () => {
  expect(world.worldRelateValid("a", "b")).toEqual(true);
  expect(world.worldRelateValid("  ", "b")).toEqual(false);
});

it("replaces only endpoint ids and leaves the verb intact", () => {
  expect(world.worldLogWords({ op: "create", what: "relation", label: "a owns b" }, { a: "Ada", b: "book" })).toEqual(
    "Learned: Ada owns book",
  );
  expect(
    world.worldLogWords({ op: "create", what: "relation", label: "a owns b" }, { a: "Ada", b: "book", owns: "Sam" }),
  ).toEqual("Learned: Ada owns book");
});

it("displays the missing identifier when its name was never stored", () => {
  expect(world.worldName("unknown", {})).toEqual("unknown");
  expect(world.worldName("constructor", {})).toEqual("constructor");
});

it("keeps a single all filter even if the catalog includes all", () => {
  expect(
    market.marketCategories([{ name: "x", version: "1", category: "tools" }]).filter((x) => x === "all").length,
  ).toEqual(1);
  expect(
    market.marketCategories([{ name: "x", version: "1", category: "all" }]).filter((x) => x === "all").length,
  ).toEqual(1);
});

it("late replay of an older round cannot replace the newest opinion", () => {
  expect(
    council.lastOpinionFor(
      council.newCouncilRun("c", 0, {
        opinions: [0, 1].map((round) => ({ round, seat: "A", model: "m", text: "ok" })),
      }),
      "A",
    )?.round,
  ).toEqual(1);
  expect(
    council.lastOpinionFor(
      council.newCouncilRun("c", 0, {
        opinions: [1, 0].map((round) => ({ round, seat: "A", model: "m", text: "ok" })),
      }),
      "A",
    )?.round,
  ).toEqual(1);
});

it("waits for a new turn instead of showing the prior round as done", () => {
  expect(
    council.seatStatus(
      council.newCouncilRun("c", 0, {
        opinions: [{ seat: "a", round: 0, text: "ok", model: "m" }],
        thinking: { b: { seat: "b", round: 0 } },
      }),
      "a",
    ),
  ).toEqual("done");
  expect(
    council.seatStatus(
      council.newCouncilRun("c", 0, {
        opinions: [{ seat: "a", round: 0, text: "ok", model: "m" }],
        thinking: { b: { seat: "b", round: 1 } },
      }),
      "a",
    ),
  ).toEqual("waiting");
});

it("a repeated start does not reopen a landed opinion", () => {
  expect(
    council.seatStatus(
      council.foldCouncilEvent(
        council.newCouncilRun("c", 0, { opinions: [{ seat: "a", round: 0, text: "ok", model: "m" }] }),
        { kind: "council.member.started", payload: { seat: "b", round: 0 } },
        2,
      ),
      "a",
    ),
  ).toEqual("done");
  expect(
    council.seatStatus(
      council.foldCouncilEvent(
        council.newCouncilRun("c", 0, { opinions: [{ seat: "a", round: 0, text: "ok", model: "m" }] }),
        { kind: "council.member.started", payload: { seat: "a", round: 0 } },
        2,
      ),
      "a",
    ),
  ).toEqual("done");
});

it("late convening does not rewind a completed council", () => {
  expect(
    council.foldCouncilEvent(council.newCouncilRun("c", 0, { done: true, phase: "done" }), { kind: "council.brief" }, 2)
      .phase,
  ).toEqual("done");
  expect(
    council.foldCouncilEvent(
      council.newCouncilRun("c", 0, { done: true, phase: "done" }),
      { kind: "council.convened" },
      2,
    ).phase,
  ).toEqual("done");
});

it("a partial journal with an opinion has already convened", () => {
  expect(
    council.foldCouncilEvent(
      council.newCouncilRun("c", 0),
      { kind: "council.member.started", payload: { seat: "a", round: 0, text: "yes" } },
      1,
    ).phase,
  ).toEqual("deliberating");
  expect(
    council.foldCouncilEvent(
      council.newCouncilRun("c", 0),
      { kind: "council.opinion", payload: { seat: "a", round: 0, text: "yes" } },
      1,
    ).phase,
  ).toEqual("deliberating");
});

it("a rejected verifier step never reports verified", () => {
  expect(
    conductor
      .progressLabel(
        conductor.foldConductorEvent(
          conductor.newConductorRun("c", 0),
          { kind: "conductor.step", payload: { role: "verifier", verdict: "pass" } },
          1,
        ),
      )
      .startsWith("Verified"),
  ).toEqual(true);
  expect(
    conductor
      .progressLabel(
        conductor.foldConductorEvent(
          conductor.newConductorRun("c", 0),
          { kind: "conductor.step", payload: { role: "verifier", verdict: "fail" } },
          1,
        ),
      )
      .startsWith("Verified"),
  ).toEqual(false);
});

it("duplicate starts preserve the completed conductor phase", () => {
  expect(
    conductor.foldConductorEvent(
      conductor.newConductorRun("c", 0, { phase: "done", done: true }),
      { kind: "conductor.step" },
      1,
    ).phase,
  ).toEqual("done");
  expect(
    conductor.foldConductorEvent(
      conductor.newConductorRun("c", 0, { phase: "done", done: true }),
      { kind: "conductor.started" },
      1,
    ).phase,
  ).toEqual("done");
});
