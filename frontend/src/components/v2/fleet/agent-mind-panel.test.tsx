// @vitest-environment jsdom
// The Mind panel — who the agent IS (soul, standing instructions, the durable
// tasklist) and what it CARRIES (memory, skills, files), moved up out of
// `features/agents/components/agentdetail/MindTab.tsx` in V2-3e-7e.
//
// WHY THIS FILE EXISTS
//
// Three things can go wrong in a port like this, and each one gets tests:
//
//   1. the WORDS change — every sentence the operator reads is pinned, because
//      a rename is a silent change to a surface that has shipped;
//   2. the WRITES change — five task transitions, the composer's two scopes,
//      the lifecycle edit and the two promote/share calls are payload-pinned,
//      not "it did something";
//   3. the DEBT comes back — 7a filed the native `<select>` at
//      `MindTab.tsx:123`, and the panel draws the shared Radix `Select`
//      instead, so the picker is asserted to be a real listbox rather than a
//      hand-rolled control.
//
// The three list facets get their own files (`agent-mind-memory.test.tsx`, …);
// what is tested HERE is that the panel hands each one the right fold and keeps
// the three of them off the DOM until its facet is open.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";

const mocked = vi.hoisted(() => ({ postJSON: vi.fn(), getJSON: vi.fn() }));
vi.mock("@/app/api", () => ({
  postJSON: (...a: unknown[]) => mocked.postJSON(...a),
  getJSON: (...a: unknown[]) => mocked.getJSON(...a),
}));
const postJSON = mocked.postJSON;

import { AgentMindPanel } from "@/components/v2/fleet/agent-mind-panel";
import { UIProvider } from "@/components/feedback";
import { type AgentProfile } from "@/lib/agentshared";
import {
  type AgentConfigOverrideSummary,
  type MemoryRecord,
  type SkillLite,
} from "@/lib/agentdetail";

beforeAll(() => {
  // Radix measures and positions with APIs jsdom does not implement; a missing
  // helper must not take the panel down.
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

beforeEach(() => {
  postJSON.mockReset();
  postJSON.mockResolvedValue(undefined);
  mocked.getJSON.mockReset();
  mocked.getJSON.mockResolvedValue({ files: [] });
});
afterEach(cleanup);

const NO_OVERRIDES: AgentConfigOverrideSummary = { runtime: [], generic: [] };

/** A quiet, ordinary agent: every test moves ONE fact away from this. */
const PROFILE: AgentProfile = { id: "01", slug: "ops", enabled: true, soul: "Operate.", model: "gpt-5" };

function panel(over: Partial<React.ComponentProps<typeof AgentMindPanel>> = {}) {
  return render(
    <UIProvider>
      <AgentMindPanel
        slug="ops"
        profile={PROFILE}
        overrides={NO_OVERRIDES}
        memory={[]}
        skills={[]}
        busy={false}
        taskBusy={null}
        onSaveExecProfile={() => {}}
        onMutateTask={() => {}}
        onAddTask={() => {}}
        onAction={() => {}}
        onChanged={() => {}}
        onManage={() => {}}
        {...over}
      />
    </UIProvider>,
  );
}

/** The radios of one picker — the V2 `ToggleGroup`, not a pressed-button grid. */
function picker(name: string) {
  return within(screen.getByRole("radiogroup", { name }));
}

/** Open a row's menu and return one of its items. */
function menuItem(of: string, item: string): HTMLElement {
  const trigger = screen.getByRole("button", { name: `Actions for ${of}`, hidden: true });
  if (trigger.getAttribute("aria-expanded") !== "true") {
    const other = screen.queryByRole("menu");
    if (other) fireEvent.keyDown(other, { key: "Escape" });
    fireEvent.keyDown(trigger, { key: "Enter" });
  }
  return screen.getByRole("menuitem", { name: item });
}

const TASKS = [
  { id: "t1", title: "check queue", scope: "cycle" as const, status: "todo" },
  { id: "t2", title: "drain queue", scope: "cycle" as const, status: "doing" },
  { id: "t3", title: "fix deploy", scope: "cycle" as const, status: "blocked" },
  { id: "t4", title: "write report", scope: "total" as const, status: "done" },
];

describe("the facet strip", () => {
  it("opens on the soul, because the identity is the first thing read", () => {
    panel();

    const soul = screen.getByRole("tab", { name: /Soul/ });
    expect(soul.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Who it is")).toBeTruthy();
  });

  it("carries all four facets, always, in one order", () => {
    panel();

    const strip = within(screen.getByRole("tablist", { name: "Mind facets" })).getAllByRole("tab");
    expect(strip.map((t) => (t.textContent || "").replace(/\d+/g, "").trim())).toEqual([
      "Soul",
      "Memory",
      "Skills",
      "Files",
    ]);
  });

  it("counts a list only after its read answered", () => {
    // `undefined` is not zero: a badge that says 0 before the read lands is a
    // number the operator would act on. The exact name only matches when no
    // badge is drawn.
    panel({ memory: null, skills: null });

    expect(screen.getByRole("tab", { name: "Memory" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Skills" })).toBeTruthy();
  });

  it("prints the size of each list once it has one", () => {
    panel({
      memory: [{ id: "m1" }, { id: "m2" }] as MemoryRecord[],
      skills: [{ id: "s1", name: "Alpha" }] as SkillLite[],
    });

    expect(screen.getByRole("tab", { name: /Memory\s*2/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Skills\s*1/ })).toBeTruthy();
  });

  it("draws one facet at a time — a closed facet is not in the DOM", () => {
    panel();

    expect(screen.queryByText("Files of its skills")).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Files/ }));
    expect(screen.getByText("Files of its skills")).toBeTruthy();
    // …and the soul it replaced is gone, not hidden behind it.
    expect(screen.queryByText("Operate.")).toBeNull();
  });
});

describe("the soul facet", () => {
  it("prints the soul as one block, never as a paragraph", () => {
    panel({ profile: { ...PROFILE, soul: "Line one.\nLine two." } });

    const pre = document.querySelector("pre");
    expect(pre?.textContent).toBe("Line one.\nLine two.");
  });

  it("folds a soul longer than a dozen lines behind its own count", () => {
    // Twelve lines is the boundary the tab has always used: at twelve the text
    // is drawn, at thirteen it is counted and folded.
    panel({ profile: { ...PROFILE, soul: Array(12).fill("line").join("\n") } });
    expect(document.querySelector("pre")).toBeTruthy();
    expect(screen.queryByText(/Read all/)).toBeNull();

    cleanup();
    panel({ profile: { ...PROFILE, soul: Array(13).fill("line").join("\n") } });
    expect(document.querySelector("pre")).toBeNull();
    fireEvent.click(screen.getByText("Read all 13 lines"));
    expect(document.querySelector("pre")?.textContent).toContain("line");
  });

  it("says an agent with no soul inherits the daemon's", () => {
    panel({ profile: { ...PROFILE, soul: "" } });

    expect(
      screen.getByText("Nothing written. It behaves like the main agent."),
    ).toBeTruthy();
  });

  it("lists the standing instructions when there are any", () => {
    panel({ profile: { ...PROFILE, instructions: ["stay quiet", "never page at night"] } });

    expect(screen.getByText("Rules it always follows")).toBeTruthy();
    expect(screen.getByText("stay quiet")).toBeTruthy();
    expect(screen.getByText("never page at night")).toBeTruthy();
  });

  it("draws no instruction block at all when there are none", () => {
    panel();

    expect(screen.queryByText("Rules it always follows")).toBeNull();
  });
});

describe("the durable tasklist", () => {
  it("splits the board by scope, because the daemon retires them differently", () => {
    panel({ profile: { ...PROFILE, tasklist: TASKS } });

    expect(screen.getByRole("heading", { name: /^Every round/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /^Once/ })).toBeTruthy();
    // The every-cycle group holds the three cycle tasks and their summary.
    expect(screen.getByText("1 todo, 1 doing, 1 blocked")).toBeTruthy();
    // The total group holds its own, and does not borrow the other's numbers.
    expect(screen.getByText("1 done")).toBeTruthy();
    expect(screen.getByText("write report")).toBeTruthy();
  });

  it("leaves a retired task off the board instead of drawing it greyed out", () => {
    panel({
      profile: {
        ...PROFILE,
        tasklist: [{ id: "t9", title: "old chore", scope: "cycle", status: "retired" }],
      },
    });

    expect(screen.queryByText("old chore")).toBeNull();
  });

  it("says a group is empty rather than drawing nothing", () => {
    panel();

    expect(screen.getAllByText("None.")).toHaveLength(2);
  });

  it("wears the shared tone: blocked is the row an operator is looking for", () => {
    panel({ profile: { ...PROFILE, tasklist: TASKS } });

    const blocked = screen.getByText("fix deploy").closest("li")!;
    expect(within(blocked).getByText("Blocked").className).toContain("text-status-bad");
    const doing = screen.getByText("drain queue").closest("li")!;
    expect(within(doing).getByText("Doing").className).toContain("text-accent");
  });

  it("walks a task through all four statuses and then removes it", () => {
    const onMutateTask = vi.fn();
    panel({ profile: { ...PROFILE, tasklist: TASKS }, onMutateTask });

    for (const [button, status] of [
      ["Mark as doing", "doing"],
      ["Mark as done", "done"],
      ["Mark as blocked", "blocked"],
      ["Put away", "retired"],
    ] as const) {
      fireEvent.click(menuItem("task check queue", button));
      expect(onMutateTask).toHaveBeenLastCalledWith("t1", "update", status);
    }

    fireEvent.click(menuItem("task check queue", "Remove"));
    expect(onMutateTask).toHaveBeenLastCalledWith("t1", "remove");
  });

  it("locks the change that is in flight and leaves the others live", () => {
    panel({ profile: { ...PROFILE, tasklist: TASKS }, taskBusy: "update:t1:done" });

    expect(menuItem("task check queue", "Mark as done").getAttribute("aria-disabled")).toBe("true");
    expect(menuItem("task check queue", "Mark as doing").getAttribute("aria-disabled")).toBeNull();
  });

  it("adds a task with the scope the operator picked", () => {
    const onAddTask = vi.fn();
    panel({ onAddTask });

    const input = screen.getByLabelText("New agent task") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "  check queue  " } });
    fireEvent.click(picker("New task scope").getByRole("radio", { name: "Once" }));
    fireEvent.click(screen.getByRole("button", { name: /Add task/ }));

    // Trimmed, because the daemon would take the spaces as part of the title.
    expect(onAddTask).toHaveBeenCalledWith("check queue", "total");
    // And the box is ready for the next one instead of still holding this one.
    expect(input.value).toBe("");
  });

  it("refuses to add a task with no title", () => {
    panel();

    const add = screen.getByRole("button", { name: /Add task/ }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("New agent task"), { target: { value: "   " } });
    expect(add.disabled).toBe(true);
  });

  it("locks the composer while its own add is in flight", () => {
    panel({ taskBusy: "add:cycle" });

    fireEvent.change(screen.getByLabelText("New agent task"), { target: { value: "x" } });
    const add = screen.getByRole("button", { name: /Add task/ }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
  });
});

describe("the lifecycle contract", () => {
  it("saves the mode and the cycle budget through the profile edit", async () => {
    const onChanged = vi.fn();
    panel({
      profile: { ...PROFILE, lifecycle: { mode: "persistent", completed_cycles: 1 } },
      onChanged,
    });

    fireEvent.click(picker("Agent lifecycle mode").getByRole("radio", { name: /Cycle/ }));
    fireEvent.change(screen.getByLabelText("Agent max cycles"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: /Save lifecycle/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/agents/edit", {
        ref: "ops",
        profile: expect.objectContaining({
          // The rest of the profile rides along — an edit is not a rewrite of
          // the fields it does not name.
          soul: "Operate.",
          lifecycle: {
            mode: "cycle",
            retire_on_complete: false,
            max_cycles: 4,
            completed_cycles: 1,
          },
        }),
      }),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it("reads a persistent mode with a cycle budget as cycle, not persistent", () => {
    // The daemon has no "persistent up to N cycles" — a budget IS the cycle
    // mode, and the form says so instead of sending a contradiction.
    panel({ profile: { ...PROFILE, lifecycle: { mode: "persistent", completed_cycles: 0 } } });

    fireEvent.change(screen.getByLabelText("Agent max cycles"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: /Save lifecycle/ }));

    return waitFor(() =>
      expect(postJSON.mock.calls[0][1].profile.lifecycle.mode).toBe("cycle"),
    );
  });

  it("makes a one-shot of the one-shot mode, and closes the budget field", () => {
    panel({ profile: { ...PROFILE, lifecycle: { mode: "cycle", max_cycles: 5 } } });

    fireEvent.click(picker("Agent lifecycle mode").getByRole("radio", { name: /One-shot/ }));
    // It works once, so there is no number of rounds to give.
    expect(screen.queryByLabelText("Agent max cycles")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Save lifecycle/ }));
    return waitFor(() =>
      expect(postJSON.mock.calls[0][1].profile.lifecycle).toEqual({
        mode: "retire_on_complete",
        retire_on_complete: true,
        max_cycles: 0,
        completed_cycles: 0,
      }),
    );
  });

  it("refuses a negative budget, and says which field is wrong", () => {
    panel({ profile: { ...PROFILE, lifecycle: { mode: "cycle", max_cycles: 2 } } });

    fireEvent.change(screen.getByLabelText("Agent max cycles"), { target: { value: "-3" } });

    expect(screen.getByText("The number of rounds must be 0 or more.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Save lifecycle/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("offers Save only when something changed", () => {
    // No cycle budget, so the mode IS the mode: a persistent choice is a real
    // change from `cycle`.
    panel({ profile: { ...PROFILE, lifecycle: { mode: "cycle", max_cycles: 0 } } });

    expect(screen.queryByRole("button", { name: /Save lifecycle/ })).toBeNull();

    fireEvent.click(picker("Agent lifecycle mode").getByRole("radio", { name: /Persistent/ }));
    expect((screen.getByRole("button", { name: /Save lifecycle/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("reports the daemon's refusal instead of a success", async () => {
    postJSON.mockRejectedValueOnce(new Error("agents/edit: refused"));
    const onChanged = vi.fn();
    panel({
      profile: { ...PROFILE, lifecycle: { mode: "cycle", max_cycles: 0 } },
      onChanged,
    });

    fireEvent.click(picker("Agent lifecycle mode").getByRole("radio", { name: /Persistent/ }));
    fireEvent.click(screen.getByRole("button", { name: /Save lifecycle/ }));

    expect(await screen.findByText("agents/edit: refused")).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe("the execution isolation picker", () => {
  it("shows the daemon's own answer when the profile names no isolation", () => {
    panel();

    expect(screen.getByLabelText("Execution isolation profile").textContent).toContain(
      "Each tool decides",
    );
  });

  it("is a real listbox, not the native select 7a filed against this tab", async () => {
    panel();

    fireEvent.click(screen.getByLabelText("Execution isolation profile"));
    const listbox = await screen.findByRole("listbox");
    expect(
      within(listbox)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Each tool decides", "On this computer", "Warden sandbox", "Container"]);
  });

  it("saves the picked isolation profile", async () => {
    const onSaveExecProfile = vi.fn();
    panel({ onSaveExecProfile });

    fireEvent.click(screen.getByLabelText("Execution isolation profile"));
    fireEvent.click(await screen.findByRole("option", { name: "Warden sandbox" }));

    expect(onSaveExecProfile).toHaveBeenCalledWith("warden");
  });

  it("sends an empty string for the daemon's default, not the sentinel", async () => {
    // Radix cannot carry "" as a value, so the panel travels under a sentinel
    // and maps it back: the profile keeps the empty value it always had.
    const onSaveExecProfile = vi.fn();
    panel({ profile: { ...PROFILE, execution_profile: "warden" }, onSaveExecProfile });

    fireEvent.click(screen.getByLabelText("Execution isolation profile"));
    fireEvent.click(await screen.findByRole("option", { name: "Each tool decides" }));

    expect(onSaveExecProfile).toHaveBeenCalledWith("");
  });

  it("locks the picker while the panel is writing", () => {
    panel({ busy: true });

    expect((screen.getByLabelText("Execution isolation profile") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

describe("the policy and override blocks", () => {
  it("says an agent without a policy may use everything", () => {
    panel();

    expect(screen.getByText("Every tool that is not forbidden")).toBeTruthy();
    expect(screen.queryByText("May not use")).toBeNull();
  });

  it("shows the allowlist, and no denylist when nothing is on it", () => {
    panel({ profile: { ...PROFILE, tool_allow: ["memory", "shell"], tool_deny: [] } });

    expect(screen.getByText("May use")).toBeTruthy();
    expect(screen.getByText("memory, shell")).toBeTruthy();
    expect(screen.queryByText("May not use")).toBeNull();
  });

  it("names the denylist beside an open allowlist", () => {
    panel({ profile: { ...PROFILE, tool_allow: [], tool_deny: ["notify"] } });

    expect(screen.getByText("Every tool that is not forbidden")).toBeTruthy();
    expect(screen.getByText("notify")).toBeTruthy();
  });

  it("prints the runtime overrides with the verdict the daemon gave them", () => {
    panel({
      overrides: {
        runtime: [
          {
            key: "AGEZT_MODE",
            value: "quiet",
            valid: true,
            label: "applied",
            effect: "notifications are batched",
            issue: "",
          },
          {
            key: "AGEZT_BAD",
            value: "nope",
            valid: false,
            label: "",
            effect: "",
            issue: "unknown mode",
          },
        ],
        generic: [{ key: "FOO", value: "bar" }],
      } as AgentConfigOverrideSummary,
    });

    expect(screen.getByText("Settings of its own")).toBeTruthy();
    expect(screen.getByText("AGEZT_MODE=quiet")).toBeTruthy();
    expect(screen.getByText("Notifications are batched")).toBeTruthy();
    // An invalid override is drawn as invalid, with the reason beside it.
    expect(screen.getByText("Not valid")).toBeTruthy();
    expect(screen.getByText("Unknown mode")).toBeTruthy();
    expect(screen.getByText("FOO=bar")).toBeTruthy();
  });

  it("draws no override block when there is nothing to say", () => {
    panel();

    expect(screen.queryByText("Settings of its own")).toBeNull();
  });

  it("draws the override block for a profile that names overrides of its own", () => {
    panel({ profile: { ...PROFILE, config_overrides: { AGEZT_MODE: "quiet" } } });

    expect(screen.getByText("Settings of its own")).toBeTruthy();
  });
});

describe("the facts the tab has always carried", () => {
  it("prints the scope, the workdir, the retry policy and the self-repair state", () => {
    panel({
      profile: {
        ...PROFILE,
        memory_scope: "agent",
        workdir: "/srv/ops",
        retry_policy: { max_attempts: 3 },
        health_policy: { doctor_agent: "guardian-doctor" },
        self_repair: { enabled: true, max_attempts: 2 },
      },
    });

    expect(screen.getByText("Memory", { selector: "dt" })).toBeTruthy();
    expect(screen.getByText("agent")).toBeTruthy();
    expect(screen.getByText("/srv/ops")).toBeTruthy();
    expect(screen.getByText("guardian-doctor")).toBeTruthy();
    expect(screen.getByText("Yes, up to 2 times")).toBeTruthy();
  });

  it("falls back to the slug for a scope, and says what is not set", () => {
    panel();

    // The daemon's default scope IS the agent, so the panel says the agent.
    expect(screen.getByText("ops")).toBeTruthy();
    expect(screen.getByText("Repairs itself").nextElementSibling?.textContent).toBe("No");
    expect(screen.getByText("Doctor").nextElementSibling?.textContent).toBe("None");
    expect(screen.getByText("The shared workspace")).toBeTruthy();
  });
});

describe("the hand-offs out of the tab", () => {
  it("opens the Roster from the soul facet", () => {
    const onManage = vi.fn();
    panel({ onManage });

    fireEvent.click(screen.getByRole("button", { name: /Edit in Roster/ }));
    expect(onManage).toHaveBeenCalledWith("roster");
  });

  it("hands the memory facet to the Memory page", () => {
    const onManage = vi.fn();
    panel({ memory: [{ id: "m1" }] as MemoryRecord[], onManage });

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Memory/ }));
    fireEvent.click(screen.getByRole("button", { name: /Open Memory/ }));
    expect(onManage).toHaveBeenCalledWith("memory");
  });

  it("hands the skills facet to the Skills page", () => {
    const onManage = vi.fn();
    panel({ skills: [{ id: "s1", name: "Alpha" }] as SkillLite[], onManage });

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Skills/ }));
    fireEvent.click(screen.getByRole("button", { name: /Open Skills/ }));
    expect(onManage).toHaveBeenCalledWith("skills");
  });

  it("promotes a memory record through the panel's write, and names the outcome", () => {
    const onAction = vi.fn();
    panel({ memory: [{ id: "m1", subject: "deploys" }] as MemoryRecord[], onAction });

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Memory/ }));
    fireEvent.click(screen.getByTitle("Promote to shared memory"));

    expect(onAction).toHaveBeenCalledWith("/api/memory/promote", { id: "m1" }, "promoted to shared");
  });

  it("shares a private skill, and says which one was shared", () => {
    const onAction = vi.fn();
    panel({ skills: [{ id: "s1", name: "Alpha" }] as SkillLite[], onAction });

    fireEvent.mouseDown(screen.getByRole("tab", { name: /Skills/ }));
    fireEvent.click(screen.getByRole("button", { name: /Share/ }));

    expect(onAction).toHaveBeenCalledWith("/api/skill/share", { id: "s1" }, "shared Alpha");
  });
});

describe("the port itself", () => {
  it("moved the four widgets instead of copying them", () => {
    // The legacy names must not exist here: a `LifecycleConfigEditor` beside
    // the panel would be the second copy the move was meant to prevent.
    const src = readFileSync("src/components/v2/fleet/agent-mind-panel.tsx", "utf8");
    for (const legacy of ["AgentTaskList", "ToolPolicyBox", "LifecycleConfigEditor", "ConfigOverrideBox"]) {
      expect(src, legacy).not.toContain(`function ${legacy}(`);
      expect(src, legacy).not.toContain(`<${legacy}`);
    }
    expect(src).not.toContain("@/features/");
  });

  it("draws no native select — the debt 7a filed is paid here", () => {
    const src = readFileSync("src/components/v2/fleet/agent-mind-panel.tsx", "utf8");
    // Comments are stripped first, exactly as `ds.v2.test.ts` counts: this file
    // NAMES the element it removed, and a gate that counts prose would fail on
    // its own explanation. What is left is the code.
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .map((line) => line.replace(/(^|[^:])\/\/.*$/, "$1"))
      .join("\n");
    expect(code.match(/<\/?select[\s>]/g)).toBeNull();
    expect(src).toContain("@/components/ui/v2/select");
  });
});
