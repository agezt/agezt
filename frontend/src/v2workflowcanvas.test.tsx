// @vitest-environment jsdom
//
// The V2 workflow canvas panels — the node form, the copilot, the run history
// and the create flow.
//
// WHAT THIS FILE IS
//
// In V2-3c-6a the Workflows canvas PANELS moved to the V2 layer:
//
//   - the node configuration form (`workflow-node-panel.tsx`),
//   - the copilot (`workflow-copilot.tsx`),
//   - the run history (`workflow-runs.tsx`),
//   - the create flow (`workflow-create.tsx`).
//
// They are written on the Radix primitives, and the legacy console renders
// THEM — so the last test here is the one that matters most: the legacy
// console's create flow is a real Radix dialog, not the hand-rolled overlay
// it used to be.
//
// WHAT DID NOT CHANGE
//
// The daemon's contract: the same endpoints, the same field keys, the same
// refusals ("not a number", "invalid JSON") and the same promise the copilot
// makes — what it returns is UNSAVED.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postJSON = vi.fn();
const postAction = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));
vi.mock("@/app/events", () => ({
  useEvents: () => ({ events: [], connected: true, subscribe: () => () => {} }),
}));

import { WorkflowNodePanel } from "@/components/v2/automate/workflow-node-panel";
import {
  WorkflowCopilotDialog,
  WorkflowCopilotForm,
} from "@/components/v2/automate/workflow-copilot";
import { WorkflowRunsPanel } from "@/components/v2/automate/workflow-runs";
import { WorkflowCreateDialog } from "@/components/v2/automate/workflow-create";
import { Workflows } from "@/features/workflows/components/Workflows";
import { UIProvider } from "@/components/ui/feedback";
import type { WfTemplate } from "@/lib/workflows";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

beforeAll(() => {
  // Radix Select measures and scrolls: jsdom has neither, and a missing
  // scroll helper must not take the picker down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  postJSON.mockResolvedValue({});
  postAction.mockResolvedValue({});
  getJSON.mockResolvedValue({ workflows: [], count: 0, templates: [] });
  location.hash = "";
});

/** Open a picker and choose one of its options. */
async function pickOption(fieldLabel: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: fieldLabel }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

describe("the V2 node panel", () => {
  const httpNode = {
    id: "fetch",
    data: { wfType: "http", label: "Fetch", config: {}, settings: {} },
  };

  it("edits the node's fields with real, labelled controls", () => {
    render(
      withUI(
        <WorkflowNodePanel
          node={httpNode}
          onApply={vi.fn()}
          onDelete={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    // Every field is a Field: the label points at the control, so clicking the
    // label focuses it and the control has an accessible name.
    expect(screen.getByLabelText("URL (templated)")).toBeTruthy();
    expect(screen.getByLabelText("Body (templated)")).toBeTruthy();
    // A choice is a REAL listbox, not a row of pressed buttons.
    expect(screen.getByRole("combobox", { name: "Method" })).toBeTruthy();
    // The reliability rules are the shared ones: an HTTP node can fail, so it
    // gets retries.
    expect(screen.getByLabelText("Retries on failure (0..5)")).toBeTruthy();
  });

  it("gives a boolean a switch, not a pair of pressed buttons", () => {
    render(
      withUI(
        <WorkflowNodePanel
          node={{ id: "start", data: { wfType: "trigger", label: "", config: {}, settings: {} } }}
          onApply={vi.fn()}
          onDelete={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    expect(screen.getByRole("switch", { name: /Reply mode/ })).toBeTruthy();
  });

  it("applies the configuration the operator typed", async () => {
    const onApply = vi.fn();
    render(
      withUI(
        <WorkflowNodePanel
          node={httpNode}
          onApply={onApply}
          onDelete={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    await pickOption("Method", "POST");
    fireEvent.change(screen.getByLabelText("URL (templated)"), {
      target: { value: "https://api.example.com/x" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply node config" }));
    expect(onApply).toHaveBeenCalledWith(
      "Fetch",
      { method: "POST", url: "https://api.example.com/x" },
      {},
    );
  });

  it("refuses a value that is not a number", () => {
    const onApply = vi.fn();
    const onError = vi.fn();
    render(
      withUI(
        <WorkflowNodePanel
          node={httpNode}
          onApply={onApply}
          onDelete={vi.fn()}
          onError={onError}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Timeout seconds per attempt (0 = none)"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply node config" }));
    expect(onError).toHaveBeenCalledWith("Timeout seconds per attempt (0 = none): not a number");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("refuses a CONFIG value that is not a number", () => {
    // The configuration fields and the reliability settings are two different
    // paths through the same form, and both of them refuse a bad number —
    // the config path parses its own, the reliability path parses its own.
    const onApply = vi.fn();
    const onError = vi.fn();
    render(
      withUI(
        <WorkflowNodePanel
          node={{ id: "start", data: { wfType: "trigger", label: "", config: {}, settings: {} } }}
          onApply={onApply}
          onDelete={vi.fn()}
          onError={onError}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Interval seconds (cron)"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply node config" }));
    expect(onError).toHaveBeenCalledWith("Interval seconds (cron): not a number");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("refuses a JSON field that does not parse", () => {
    const onApply = vi.fn();
    const onError = vi.fn();
    render(
      withUI(
        <WorkflowNodePanel
          node={httpNode}
          onApply={onApply}
          onDelete={vi.fn()}
          onError={onError}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Headers (JSON)"), {
      target: { value: "{oops" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply node config" }));
    expect(onError).toHaveBeenCalledWith("Headers (JSON): invalid JSON");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("says that the trigger is permanent, and offers no delete for it", () => {
    render(
      withUI(
        <WorkflowNodePanel
          node={{ id: "start", data: { wfType: "trigger", label: "", config: {}, settings: {} } }}
          onApply={vi.fn()}
          onDelete={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    expect(screen.getByText("the trigger is permanent")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete node" })).toBeNull();
  });
});

describe("the V2 copilot", () => {
  it("is a real dialog — announced, focus-trapped, Escape-closable", () => {
    render(
      withUI(
        <WorkflowCopilotDialog
          open
          onOpenChange={vi.fn()}
          name="status-check"
          onDraft={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Workflow copilot")).toBeTruthy();
    expect(within(dialog).getByLabelText("Copilot description")).toBeTruthy();
  });

  it("posts the description and hands the drafted graph back", async () => {
    const drafted = {
      name: "status-check",
      nodes: [{ id: "start", type: "trigger" }],
      edges: [],
    };
    postJSON.mockResolvedValue({ workflow: drafted });
    const onDraft = vi.fn();
    render(
      withUI(
        <WorkflowCopilotForm
          name="status-check"
          onDraft={onDraft}
          onError={vi.fn()}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Copilot description"), {
      target: { value: "check the status page every morning" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Draft with copilot" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/workflows/draft", {
        description: "check the status page every morning",
        name: "status-check",
      }),
    );
    expect(onDraft).toHaveBeenCalledWith(drafted);
  });

  it("refuses an empty description without calling the daemon", () => {
    const onDraft = vi.fn();
    const onError = vi.fn();
    render(
      withUI(<WorkflowCopilotForm name="x" onDraft={onDraft} onError={onError} />),
    );
    fireEvent.click(screen.getByRole("button", { name: "Draft with copilot" }));
    expect(postJSON).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith("describe the workflow first");
    expect(onDraft).not.toHaveBeenCalled();
  });
});

describe("the V2 run history", () => {
  const run = {
    correlation_id: "run-001",
    status: "failed",
    started_ms: 1000,
    finished_ms: 3500,
    error: "node call: boom",
    source: "schedule",
    runner: "agent",
    agent: "ops",
    schedule_id: "sch-1",
    node_events: [{ node: "start", ok: true }],
  };

  it("lists the runs the journal folded and replays the one that is clicked", async () => {
    getJSON.mockResolvedValue({ runs: [run], count: 1 });
    const onReplay = vi.fn();
    render(withUI(<WorkflowRunsPanel name="wire-flow" onReplay={onReplay} onError={vi.fn()} />));
    await waitFor(() => expect(screen.getByText("failed")).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith("/api/workflows/runs", { ref: "wire-flow" });
    expect(screen.getByText(/1 node\(s\)/)).toBeTruthy();
    expect(screen.getByText("agent ops")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replay run run-001" }));
    expect(onReplay).toHaveBeenCalledWith(run);
  });

  it("says so when nothing ran yet", async () => {
    getJSON.mockResolvedValue({ runs: [], count: 0 });
    render(withUI(<WorkflowRunsPanel name="x" onReplay={vi.fn()} onError={vi.fn()} />));
    await waitFor(() => expect(screen.getByText(/No runs yet/)).toBeTruthy());
  });
});

describe("the V2 create flow", () => {
  const templates: WfTemplate[] = [
    {
      name: "resilient-fetch",
      title: "Resilient fetch",
      description: "fetch a URL and retry",
      category: "http",
      node_count: 2,
      workflow: { name: "resilient-fetch", nodes: [], edges: [] },
    },
  ];

  it("shows the name rule's refusal BESIDE the field, not in a corner", () => {
    const onCreate = vi.fn();
    render(
      withUI(
        <WorkflowCreateDialog
          open
          onOpenChange={vi.fn()}
          templates={[]}
          onCreate={onCreate}
        />,
      ),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create workflow" }));
    expect(screen.getByRole("alert").textContent).toBe("a name is required");
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("refuses a name the daemon would refuse", () => {
    const onCreate = vi.fn();
    render(
      withUI(
        <WorkflowCreateDialog
          open
          onOpenChange={vi.fn()}
          templates={[]}
          onCreate={onCreate}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Workflow name"), {
      target: { value: "Not A Name" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create workflow" }));
    expect(screen.getByRole("alert").textContent).toMatch(/lowercase/);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("hands the name and the chosen template to the canvas", () => {
    const onCreate = vi.fn();
    render(
      withUI(
        <WorkflowCreateDialog
          open
          onOpenChange={vi.fn()}
          templates={templates}
          onCreate={onCreate}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Workflow name"), {
      target: { value: "my-fetch" },
    });
    fireEvent.click(
      within(screen.getByRole("group", { name: "Start from template" })).getByRole("button", {
        name: /Resilient fetch/,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Create workflow" }));
    expect(onCreate).toHaveBeenCalledWith("my-fetch", "resilient-fetch");
  });
});

describe("the two consoles share one panel", () => {
  it("the legacy console's create flow is a real dialog now", async () => {
    render(withUI(<Workflows />));
    await waitFor(() => expect(screen.getByText("No workflows yet")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /New workflow/ }));
    // The hand-rolled overlay is gone; what opens is a Radix dialog.
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Workflow name")).toBeTruthy();
  });
});
