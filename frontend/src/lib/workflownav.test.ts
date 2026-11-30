// @vitest-environment jsdom
//
// workflownav — the address of a workflow's canvas.
//
// WHAT THIS FILE HOLDS DOWN
//
// The address space gained ONE new shape in V2-3c-5: `#workflows/<name>`.
// The rules that make it safe are worth pinning:
//
//   1. it is a LIST address with a name under it — the Workflows row stays one
//      row, and the nav surface count does not move;
//   2. `_new` is the CREATE flow and can never be a workflow's name, because
//      a workflow's name must start with a lowercase letter or a digit;
//   3. leaving the canvas lands on the LIST (`#workflows`), not on an empty
//      hash — an empty hash resolves to the console's fallback view, which is
//      not "back to the list".
import { describe, it, expect, beforeEach } from "vitest";
import {
  WORKFLOW_HASH_PREFIX,
  WORKFLOW_LIST,
  WORKFLOW_NEW,
  closeWorkflow,
  openWorkflow,
  openWorkflowCreate,
  workflowCreateRequested,
  workflowNameFromHash,
} from "@/lib/workflownav";

describe("workflownav", () => {
  beforeEach(() => {
    location.hash = "";
  });

  it("workflowNameFromHash extracts the workflow name from the route", () => {
    expect(workflowNameFromHash("#workflows/nightly")).toBe("nightly");
    expect(workflowNameFromHash("#/workflows/nightly")).toBe("nightly");
    expect(workflowNameFromHash("workflows/nightly")).toBe("nightly");
  });

  it("returns null for the list address and for a blank selection", () => {
    expect(workflowNameFromHash("#workflows")).toBeNull();
    expect(workflowNameFromHash("#workflows/")).toBeNull();
    expect(workflowNameFromHash("#runs")).toBeNull();
    expect(workflowNameFromHash("")).toBeNull();
    // A hash LONGER than the prefix, and not one of ours, is not a workflow:
    // reading past the prefix would carve a name out of it.
    expect(workflowNameFromHash("#some-long-view")).toBeNull();
  });

  it("round-trips a name that needs encoding", () => {
    const name = "build/deploy";
    openWorkflow(name);
    expect(location.hash).toContain(WORKFLOW_HASH_PREFIX);
    // The name is percent-encoded: it comes from the daemon and may carry
    // characters that are not legal in a hash path.
    expect(location.hash).toContain("build%2Fdeploy");
    expect(workflowNameFromHash(location.hash)).toBe(name);
  });

  it("names the create flow with the reserved name", () => {
    expect(WORKFLOW_NEW).toBe("_new");
    openWorkflowCreate();
    expect(location.hash).toContain(WORKFLOW_HASH_PREFIX + WORKFLOW_NEW);
    expect(workflowCreateRequested(location.hash)).toBe(true);
    expect(workflowCreateRequested("#workflows/nightly")).toBe(false);
  });

  it("closing the canvas lands on the list, not on an empty hash", () => {
    openWorkflow("nightly");
    closeWorkflow();
    // An emptied hash would resolve to the console's fallback view.
    expect(location.hash).toBe("#" + WORKFLOW_LIST);
    expect(workflowNameFromHash(location.hash)).toBeNull();
  });

  it("closing leaves an ordinary view alone", () => {
    location.hash = "#runs";
    closeWorkflow();
    expect(location.hash).toBe("#runs");
  });
});
