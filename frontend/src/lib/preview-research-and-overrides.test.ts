import { expect, it } from "vitest";
import * as files from "./files";
import * as artifacts from "./artifacts";
import * as knowledge from "./knowledge";
import * as agentdetailcapability from "./agentdetailcapability";
import * as agentdetail from "./agentdetail";

it("normalizes consecutive redundant separators and dot segments", () => {
  expect(files.joinPath("a", "./b")).toEqual("a/b");
  expect(files.joinPath("a", ".//./b")).toEqual("a/b");
});

it("does not treat MIME parameters as PDF media types", () => {
  expect(artifacts.isPdf({ id: "a", ref: "b", mime: "application/pdf" })).toEqual(true);
  expect(artifacts.isPdf({ id: "a", ref: "b", mime: "text/plain; name=notes.pdf" })).toEqual(false);
});

it("previews parameterized markdown as a document", () => {
  expect(artifacts.textKind({ id: "a", ref: "b", mime: "text/markdown" })).toEqual("markdown");
  expect(artifacts.textKind({ id: "a", ref: "b", mime: "text/markdown; charset=utf-8" })).toEqual("markdown");
});

it("keeps web pages with an encoding in the HTML category", () => {
  expect(artifacts.categoryOf({ id: "a", ref: "b", mime: "text/html" })).toEqual("html");
  expect(artifacts.categoryOf({ id: "a", ref: "b", mime: "text/html;charset=utf-8" })).toEqual("html");
});

it("unknown journal kinds get a neutral badge", () => {
  expect(knowledge.journalKindTone("other")).toEqual("neutral");
  expect(knowledge.journalKindTone("constructor")).toEqual("neutral");
});

it("displays research results containing only notes or claims", () => {
  expect(knowledge.researchHasResult({ markdown: "x" })).toEqual(true);
  expect(knowledge.researchHasResult({ notes: ["source unavailable"] })).toEqual(true);
  expect(knowledge.researchHasResult({ claims: [{ text: "x", verdict: "uncertain", note: "", source_ids: [] }] })).toBe(
    true,
  );
});

it("excludes internal addresses even on journal rows without a kind", () => {
  expect(knowledge.reflectSubjects([], [{ subject: "a.b", kind: "task" }])).toEqual([]);
  expect(knowledge.reflectSubjects([], [{ subject: "a.b" }])).toEqual([]);
});

it("avoids treating prefixed as a correction", () => {
  expect(knowledge.reflectCorrections([{ content: "fixed it" }], []).length).toEqual(1);
  expect(knowledge.reflectCorrections([{ content: "prefixed key" }], []).length).toEqual(0);
});

it("rejects partially numeric budgets", () => {
  expect(agentdetailcapability.usdToMcInput("$2")).toEqual(2000000000);
  expect(agentdetailcapability.usdToMcInput("2.0.5")).toEqual(null);
});

it("refuses budgets that overflow after conversion", () => {
  expect(agentdetailcapability.usdToMcInput("0.1")).toEqual(100000000);
  expect(agentdetailcapability.usdToMcInput("1e308")).toEqual(null);
});

it("rejects nondecimal runtime integers like the daemon", () => {
  expect(agentdetail.summarizeConfigOverrides({ AGEZT_MAX_ITER: "2" }).runtime[0].valid).toEqual(true);
  expect(agentdetail.summarizeConfigOverrides({ AGEZT_MAX_ITER: "1e2" }).runtime[0].valid).toEqual(false);
});

it("accepts Go duration zero and fractional seconds", () => {
  expect(agentdetail.summarizeConfigOverrides({ AGEZT_AUTO_CONTINUE_WAIT: "1s" }).runtime[0].valid).toEqual(true);
  expect(agentdetail.summarizeConfigOverrides({ AGEZT_AUTO_CONTINUE_WAIT: "0" }).runtime[0].valid).toEqual(true);
  expect(agentdetail.summarizeConfigOverrides({ AGEZT_AUTO_CONTINUE_WAIT: ".5s" }).runtime[0].valid).toEqual(true);
});
