import { expect, it } from "vitest";
import * as skills from "./skills";
import * as connections from "./connections";
import * as standing from "./standing";
import * as schedules from "./schedules";

it("counts future statuses even when they match object member names", () => {
  expect(skills.skillStatusCensus([{ status: "new" }]).unknownTotal).toEqual(1);
  expect(skills.skillStatusCensus([{ status: "constructor" }]).unknownTotal).toEqual(1);
});

it("avoids collisions with existing suffixed identifiers", () => {
  expect(new Set(skills.skillRowKeys([{ id: "a" }, { id: "a" }, { id: "b" }])).size).toEqual(3);
  expect(new Set(skills.skillRowKeys([{ id: "a" }, { id: "a" }, { id: "a#1" }])).size).toEqual(3);
});

it("comma-only match lists stay shared like the import payload", () => {
  expect(skills.skillDraftMatched({ ...skills.skillEmptyDraft(), triggers: " " })).toEqual(false);
  expect(skills.skillDraftMatched({ ...skills.skillEmptyDraft(), triggers: ", ," })).toEqual(false);
});

it("uses singular wording for one use", () => {
  expect(
    skills.skillIdleUses({ uses: 2, failures: 0, last_used_ms: 0, shadow_evals: 0, shadow_wins: 0, successes: 0 }),
  ).toEqual("2 uses");
  expect(
    skills.skillIdleUses({ uses: 1, failures: 0, last_used_ms: 0, shadow_evals: 0, shadow_wins: 0, successes: 0 }),
  ).toEqual("1 use");
});

it("trims the actual provider query as well as the empty check", () => {
  expect(connections.connectionFilter([{ id: "openai" }], "Open").length).toEqual(1);
  expect(connections.connectionFilter([{ id: "openai" }], " open ").length).toEqual(1);
});

it("derives an accepted environment name for numeric provider names", () => {
  expect(/^[A-Z][A-Z0-9_]*$/.test(connections.connectionCustomEnv("local", ""))).toEqual(true);
  expect(/^[A-Z][A-Z0-9_]*$/.test(connections.connectionCustomEnv("123-local", ""))).toEqual(true);
});

it("warns about a later every-minute cron trigger", () => {
  expect(
    standing.standingAttentionReasons(
      { id: "a", triggers: ["* * * * *"].map((schedule) => ({ type: "cron", schedule })) },
      null,
    ).length,
  ).toEqual(1);
  expect(
    standing.standingAttentionReasons(
      { id: "a", triggers: ["0 5 * * *", "* * * * *"].map((schedule) => ({ type: "cron", schedule })) },
      null,
    ).length,
  ).toEqual(1);
});

it("does not replay old target diagnostics during import", () => {
  expect(
    "target_error" in
      standing.parseStandingJSON(JSON.stringify([{ name: "a", triggers: [{ type: "event", subject: "go" }] }]))[0],
  ).toEqual(false);
  expect(
    "target_error" in
      standing.parseStandingJSON(
        JSON.stringify([{ name: "a", triggers: [{ type: "event", subject: "go" }], target_error: "old" }]),
      )[0],
  ).toEqual(false);
});

it("skips orders whose trigger list contains no actual trigger", () => {
  expect(
    standing.parseStandingJSON(
      JSON.stringify([
        { name: "ok", triggers: [{ type: "event", subject: "go" }] },
        { name: "bad", triggers: [] },
      ]),
    ).length,
  ).toEqual(1);
  expect(
    standing.parseStandingJSON(
      JSON.stringify([
        { name: "ok", triggers: [{ type: "event", subject: "go" }] },
        { name: "bad", triggers: [null] },
      ]),
    ).length,
  ).toEqual(1);
});

it("labels a disabled retired agent as retired", () => {
  expect(schedules.scheduleAgentStateLabel({ slug: "a", retired: true, enabled: true })).toEqual(" (retired)");
  expect(schedules.scheduleAgentStateLabel({ slug: "a", retired: true, enabled: false })).toEqual(" (retired)");
});

it("matches the trimmed agent reference used by the form", () => {
  expect(schedules.scheduleResumeIssue({ agent: "a" }, [{ slug: "a", enabled: true }])).toEqual("");
  expect(schedules.scheduleResumeIssue({ agent: " a " }, [{ slug: "a", enabled: true }])).toEqual("");
});

it("shows LLM usage even when an executor label is absent", () => {
  expect(schedules.scheduleFireMeta({ executor: "daemon", uses_llm: false }).some((x) => x.includes("no LLM"))).toEqual(
    true,
  );
  expect(schedules.scheduleFireMeta({ executor: "", uses_llm: false }).some((x) => x.includes("no LLM"))).toEqual(true);
});

it("preserves fractional-minute intervals when editing", () => {
  expect(Number(schedules.intervalParts(120).amount) * 60).toEqual(120);
  expect(Number(schedules.intervalParts(90).amount) * 60).toEqual(90);
});
