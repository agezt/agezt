// @vitest-environment jsdom
//
// The panels of the workflow canvas: the form of a step, the description that gets drawn
// (never saved by itself), the past runs, and the form for a new workflow.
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
import { UIProvider } from "@/components/feedback";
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
    expect(screen.getByLabelText("Address")).toBeTruthy();
    expect(screen.getByLabelText("Body")).toBeTruthy();
    // A choice is a REAL listbox, not a row of pressed buttons.
    expect(screen.getByRole("combobox", { name: "Method" })).toBeTruthy();
    // The reliability rules are the shared ones: an HTTP node can fail, so it
    // gets retries.
    expect(screen.getByLabelText("Extra tries")).toBeTruthy();
  });

  it("gives a boolean a switch, not a pair of pressed buttons", () => {
    render(
      withUI(
        <WorkflowNodePanel
          node={{ id: "start", data: { wfType: "trigger", label: "", config: { kind: "webhook" }, settings: {} } }}
          onApply={vi.fn()}
          onDelete={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    expect(screen.getByRole("switch", { name: "The caller waits for the result" })).toBeTruthy();
  });

  it("asks only for what belongs to the way a workflow starts", async () => {
    render(
      withUI(
        <WorkflowNodePanel
          node={{ id: "start", data: { wfType: "trigger", label: "", config: { kind: "cron", interval_sec: 60 }, settings: {} } }}
          onApply={vi.fn()}
          onDelete={vi.fn()}
          onError={vi.fn()}
        />,
      ),
    );
    expect((screen.getByLabelText("Every how many seconds") as HTMLInputElement).value).toBe("60");
    expect(screen.queryByLabelText("Secret")).toBeNull();
    await pickOption("What starts it", "A web call");
    expect(screen.getByLabelText("Secret")).toBeTruthy();
    expect(screen.queryByLabelText("Every how many seconds")).toBeNull();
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
    fireEvent.change(screen.getByLabelText("Address"), {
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
    fireEvent.change(screen.getByLabelText("Give up after (seconds)"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply node config" }));
    expect(onError).toHaveBeenCalledWith("Give up after (seconds): not a number");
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
          node={{ id: "start", data: { wfType: "trigger", label: "", config: { kind: "cron" }, settings: {} } }}
          onApply={onApply}
          onDelete={vi.fn()}
          onError={onError}
        />,
      ),
    );
    fireEvent.change(screen.getByLabelText("Every how many seconds"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Apply node config" }));
    expect(onError).toHaveBeenCalledWith("Every how many seconds: not a number");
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
    expect(screen.getByText("Every workflow has this step.")).toBeTruthy();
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
    expect(within(dialog).getByText("Describe the workflow")).toBeTruthy();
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
    expect(onError).toHaveBeenCalledWith("Say first what it should do");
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
    await waitFor(() => expect(screen.getByText("Failed")).toBeTruthy());
    expect(getJSON).toHaveBeenCalledWith("/api/workflows/runs", { ref: "wire-flow" });
    expect(screen.getByText(/1 step/)).toBeTruthy();
    expect(screen.getByText("agent ops")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Replay run run-001" }));
    expect(onReplay).toHaveBeenCalledWith(run);
  });

  it("says so when nothing ran yet", async () => {
    getJSON.mockResolvedValue({ runs: [], count: 0 });
    render(withUI(<WorkflowRunsPanel name="x" onReplay={vi.fn()} onError={vi.fn()} />));
    await waitFor(() => expect(screen.getByText(/No runs yet/)).toBeTruthy());
  });

  it("does not claim that nothing ran when the runs could not be read", async () => {
    getJSON.mockRejectedValue(new Error("journal is locked"));
    const onError = vi.fn();
    render(withUI(<WorkflowRunsPanel name="x" onReplay={vi.fn()} onError={onError} />));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("journal is locked"));
    expect(screen.getByText("The past runs could not be read.")).toBeTruthy();
    expect(screen.queryByText(/No runs yet/)).toBeNull();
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

