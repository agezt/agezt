import { expect, it } from "vitest";
import * as chains from "./chains";
import * as setup from "./setup";
import * as models from "./models";
import * as world from "./world";
import * as configbackup from "./configbackup";
import * as workflowcanvas from "./workflowcanvas";
import * as utils from "../app/utils/utils";

function catalog(ids: string[]): models.ModelCatalog {
  return {
    provider_count: ids.length,
    providers: ids.map((id) => ({
      id,
      name: id,
      api: "",
      doc: "",
      env: [],
      family: "",
      credentialed: id === "picked",
      model_count: 1,
      models: [
        {
          id: "shared",
          name: "Shared",
          family: "series",
          context: id === "picked" ? 32 : 4,
          output: 0,
          reasoning: false,
          tool_call: false,
          strict_tool_args: false,
          grammar_constrained_decoding: false,
          schema_constrained_decoding: false,
        },
      ],
    })),
  };
}

it("ignores a missing source index when moving a model", () => {
  expect(chains.moveItem(["a", "b"], 1, 1)).toEqual(["a", "b"]);
  expect(chains.moveItem(["a", "b"], -1, 1)).toEqual(["a", "b"]);
});

it("ignores chain map insertion order when checking for changes", () => {
  expect(chains.chainsDirty({ a: ["x"], b: ["y"] }, { a: ["x"], b: ["y"] }, "", "")).toEqual(false);
  expect(chains.chainsDirty({ a: ["x"], b: ["y"] }, { b: ["y"], a: ["x"] }, "", "")).toEqual(false);
});

it("refuses to overwrite a different chain during rename", () => {
  expect(Object.keys(chains.renameChain({ a: ["x"], b: ["y"] }, "a", "c")).length).toEqual(2);
  expect(Object.keys(chains.renameChain({ a: ["x"], b: ["y"] }, "a", "b")).length).toEqual(2);
});

it("requires a nonblank model before saving a chain", () => {
  expect(chains.chainsSaveProblem({ a: [] }) !== null).toEqual(true);
  expect(chains.chainsSaveProblem({ a: ["  "] }) !== null).toEqual(true);
});

it("permits a valid unoccupied name inherited from Object", () => {
  expect(chains.chainRenameError({}, "fast") === null).toEqual(true);
  expect(chains.chainRenameError({}, "constructor") === null).toEqual(true);
});

it("ranks providers before deduplicating shared fallback IDs", () => {
  for (const ids of [
    ["picked", "other"],
    ["other", "picked"],
  ]) {
    const options = setup.setupFallbackCandidates(catalog(ids), "picked", "primary");
    expect(options.map((o) => o.provider_id)).toEqual(["picked"]);
  }
});

it("avoids listing a whitespace-padded primary as a fallback", () => {
  for (const primary of ["shared", " shared "]) {
    expect(setup.setupFallbackCandidates(catalog(["p"]), "p", primary)).toHaveLength(0);
  }
});

it("uses the selected credentialed context for a shared model", () => {
  for (const ids of [
    ["picked", "other"],
    ["other", "picked"],
  ]) {
    expect(models.findModelContext(catalog(ids), "shared")).toBe(32);
  }
});

it("matches a model by its catalog family", () => {
  const opts = models.flattenModels(catalog(["picked"]));
  expect(models.filterModels(opts, "shared")).toHaveLength(1);
  expect(models.filterModels(opts, "series")).toHaveLength(1);
});

it("skips whitespace-only relation endpoints", () => {
  expect(
    world.parseWorldJSON(
      JSON.stringify({ entities: [{ name: "a" }], relations: [{ from: "a", verb: "is", to: "" }] }),
    ).relations.length,
  ).toEqual(0);
  expect(
    world.parseWorldJSON(
      JSON.stringify({ entities: [{ name: "a" }], relations: [{ from: "a", verb: "is", to: "   " }] }),
    ).relations.length,
  ).toEqual(0);
});

it("rejects a nonempty prompt list containing only invalid entries", () => {
  expect(
    Object.hasOwn(configbackup.parseConfigBundle(JSON.stringify({ persona: "x", prompts: "bad" })), "prompts"),
  ).toEqual(false);
  expect(
    Object.hasOwn(configbackup.parseConfigBundle(JSON.stringify({ persona: "x", prompts: [null, 1] })), "prompts"),
  ).toEqual(false);
});

it("isolates template graph edits between new drafts", () => {
  const template = {
    name: "t",
    title: "Test",
    description: "",
    category: "examples",
    workflow: { name: "t", nodes: [{ id: "x", type: "trigger" }], edges: [] },
  };
  const draft = workflowcanvas.workflowDraft("a", template);
  if (!draft.nodes?.length) throw new Error("Missing draft nodes");
  draft.nodes[0].id = "y";
  expect(template.workflow.nodes[0].id).toBe("x");
});

it("includes requested fields that share built-in object names", () => {
  expect(
    Object.keys(JSON.parse(workflowcanvas.workflowInputDraft(["{{trigger.payload." + "a" + "}}"]) || "{}")),
  ).toEqual(["a"]);
  expect(
    Object.keys(
      JSON.parse(workflowcanvas.workflowInputDraft(["{{trigger.payload." + "constructor" + "}}"]) || "{}"),
    ),
  ).toEqual(["constructor"]);
});

it("zero width produces an empty label", () => {
  expect(utils.clip("hello", 1)).toEqual("…");
  expect(utils.clip("hello", 0)).toEqual("");
});

it("avoids showing invalid dates in timestamps", () => {
  expect(utils.fmtDateTime(0) === "").toEqual(true);
  expect(utils.fmtDateTime(100000000000000000000) === "").toEqual(true);
});
