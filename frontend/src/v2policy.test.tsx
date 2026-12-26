// @vitest-environment jsdom
// The Policy page and its dialogs: the sentence it opens with, what it never claims, the
// payloads its changes send, and the log.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";

const { getJSON, postAction, postJSON } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postAction: vi.fn(),
  postJSON: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

// `@/app/events` imports `eventsURLAsync` from the (mocked) api module, so it is
// mocked too: nothing on this surface subscribes to the live feed, and an
// unmocked import would fail on the missing named export.
vi.mock("@/app/events", () => ({
  useEvents: () => ({
    events: [],
    connected: true,
    lastEventAt: null,
    subscribe: () => () => {},
  }),
}));

import { PolicyV2 } from "@/components/v2/govern/policy";
import { PolicyTestForm, RedactionCheckForm } from "@/components/v2/govern/policy-dialogs";
import { UIProvider } from "@/components/feedback";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a dialog down.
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

/**
 * Five governed capabilities: three at the dominant L4, two exceptions.
 *
 * `fs.read` is chosen for the fold assertions because it appears NOWHERE else on
 * the page — the deny rules below name `shell.exec`, so asserting on that one
 * would be ambiguous.
 */
const SHOW = {
  ask_policy: "prompt",
  levels: {
    code_exec: "L0",
    "fs.read": "L4",
    "fs.write": "L4",
    "http.fetch": "L1",
    "shell.exec": "L4",
  },
  hard_deny: [
    { name: "runtime0", substring: "rm -rf", applies_to: ["shell.exec"] },
    { name: "floor-rm", substring: "rm -rf /", applies_to: null },
    { name: "format-disk", substring: "formatting a disk", applies_to: ["shell.exec"] },
  ],
};

/** Every capability at the same level — the uniform posture. */
const SHOW_UNIFORM = {
  ask_policy: "allow",
  levels: { "fs.read": "L4", "fs.write": "L4", "shell.exec": "L4" },
  hard_deny: [],
};

const STATS = {
  allowed: 41,
  denied: 9,
  hard_denied: 4,
  denial_rate: 0.18,
  total: 50,
  window_ms: 60_000,
  // Deliberately NOT the two exception capabilities: the breakdown renders a
  // bare capability name, and a cross-surface assertion on `code_exec` would
  // then be matching two different things.
  denied_by_capability: { "shell.exec": 6, "fs.write": 3 },
};

const LOG_PAGE_1 = {
  count: 2,
  next_cursor: "c1",
  decisions: [
    {
      seq: 2,
      ts_unix_ms: 1_700_000_002_000,
      allow: false,
      hard_denied: true,
      capability: "shell.exec",
      tool: "bash",
      reason: "blocked by runtime0",
      actor: "agent-run-2",
      correlation_id: "corr-2",
    },
    {
      seq: 1,
      ts_unix_ms: 1_700_000_001_000,
      allow: true,
      hard_denied: false,
      capability: "fs.read",
      tool: "fs",
      reason: "trusted",
      actor: "agent-run-1",
      correlation_id: "",
    },
  ],
};

const LOG_PAGE_2 = {
  count: 1,
  next_cursor: "",
  decisions: [
    {
      seq: 0,
      ts_unix_ms: 1_700_000_000_000,
      allow: false,
      hard_denied: false,
      capability: "code_exec",
      tool: "python",
      reason: "L0",
      actor: "agent-run-0",
      correlation_id: "corr-0",
    },
  ],
};

const DECISION = { decision: "allow", capability: "code_exec", level: "L0", reason: "blocked" };

/** Answer the daemon's reads by path, so a test can override exactly one of them. */
function route(path: string, params?: Record<string, string>): Promise<unknown> {
  if (path === "/api/edict_show") return Promise.resolve(SHOW);
  if (path === "/api/policy") return Promise.resolve(STATS);
  if (path === "/api/policy_log") {
    return Promise.resolve(params?.cursor ? LOG_PAGE_2 : LOG_PAGE_1);
  }
  if (path === "/api/edict/test") return Promise.resolve(DECISION);
  return Promise.reject(new Error(`unexpected GET ${path}`));
}

beforeEach(() => {
  getJSON.mockReset();
  postAction.mockReset();
  postJSON.mockReset();
  getJSON.mockImplementation((path: string, params?: Record<string, string>) => route(path, params));
  postAction.mockResolvedValue({ ok: true });
  postJSON.mockResolvedValue({ enabled: true, would_redact: false, redacted: "", categories: [] });
});

/** How many times a path was read. */
function reads(path: string): number {
  return getJSON.mock.calls.filter(([p]) => p === path).length;
}

const EXCEPTIONS = "Set differently from the rest";
const UNIFORM = "Set like most";
const OWN = "Phrases you blocked";
const SHIPPED = "Phrases blocked by AGEZT itself";
const LOG = "Decisions";

const list = (name: string) => screen.findByRole("list", { name });
/** One row of a list, by a text in it. */
const rowOf = (el: HTMLElement, text: string) => within(el).getByText(text).closest("li") as HTMLElement;

describe("the V2 Policy surface", () => {
  it("opens with what agents may do, and lists what is set differently", async () => {
    render(withUI(<PolicyV2 />));
    const exceptions = await list(EXCEPTIONS);
    // The levels joined with the ask mode: this policy asks.
    expect(
      screen.getByText("Agents may do 3 of 5 things without asking, ask you before 1 more and may never do 1."),
    ).toBeTruthy();
    expect(within(rowOf(exceptions, "code_exec")).getByText("Never")).toBeTruthy();
    expect(within(rowOf(exceptions, "http.fetch")).getByText("Ask me")).toBeTruthy();
    // The rest is behind a fold that says how it is set.
    expect(within(exceptions).queryByText("fs.read")).toBeNull();
    const fold = screen.getByRole("button", { name: "The other 3: without asking" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(fold);
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(within(await list(UNIFORM)).getByText("fs.read")).toBeTruthy();
  });

  it("says plainly that agents may do everything, and keeps the list in a fold", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show" ? Promise.resolve(SHOW_UNIFORM) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    expect(await screen.findByText("Agents may do everything without asking you.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: EXCEPTIONS })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "All 3 things agents can do" }));
    expect(within(await list(UNIFORM)).getByText("shell.exec")).toBeTruthy();
  });

  it("warns that a thing set to ask runs anyway while asking is off", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show" ? Promise.resolve({ ...SHOW, ask_policy: "allow" }) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    expect(await screen.findByText(/One thing is set to ask, but asking is off, so it runs without a question/)).toBeTruthy();
    expect(screen.getByText("Agents may do 4 of 5 things without asking and may never do 1.")).toBeTruthy();
  });

  it("keeps the phrases that came with AGEZT apart, without a way to remove them", async () => {
    render(withUI(<PolicyV2 />));
    const own = await list(OWN);
    expect(within(own).getByRole("button", { name: "Stop blocking “rm -rf”" })).toBeTruthy();
    expect(within(own).getByText("Only for: shell.exec")).toBeTruthy();

    const fold = screen.getByRole("button", { name: "2 phrases blocked by AGEZT itself" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    const shipped = screen.getByRole("list", { name: SHIPPED });
    expect(within(shipped).getByText("rm -rf /").tagName).toBe("CODE");
    // A rule that reads the command has no phrase to show as one.
    expect(within(shipped).getByText("formatting a disk").tagName).toBe("SPAN");
    expect(within(shipped).getByText("In everything they do")).toBeTruthy();
    expect(within(shipped).queryByRole("button")).toBeNull();
    // Why there is no button.
    expect(screen.getByText(/cannot be removed here/)).toBeTruthy();
  });

  it("removes a runtime deny rule and re-reads the policy", async () => {
    render(withUI(<PolicyV2 />));
    const own = await list(OWN);
    const before = reads("/api/edict_show");

    fireEvent.click(within(own).getByRole("button", { name: "Stop blocking “rm -rf”" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/deny_rm", { name: "runtime0" }),
    );
    await waitFor(() => expect(reads("/api/edict_show")).toBeGreaterThan(before));
  });

  it("keeps the phrase when its removal does not land", async () => {
    postAction.mockRejectedValueOnce(new Error("deny_rm refused"));
    render(withUI(<PolicyV2 />));
    const own = await list(OWN);

    fireEvent.click(within(own).getByRole("button", { name: "Stop blocking “rm -rf”" }));
    await waitFor(() => expect(postAction).toHaveBeenCalled());
    // A write that did not land is not a write: the button comes back so the
    // operator can try again.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Stop blocking “rm -rf”" })).toBeTruthy(),
    );
  });

  it("does not call an unread policy an empty one", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show" ? Promise.reject(new Error("daemon down")) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    await waitFor(() => expect(screen.getByText("The policy could not be read")).toBeTruthy());
    expect(screen.getByText(/daemon down/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy();
    // Nothing on the page may read as an answer: no sentence, no empty policy, no phrases.
    expect(screen.queryByText(/^Agents /)).toBeNull();
    expect(screen.queryByText("Nothing is under a policy yet")).toBeNull();
    expect(screen.queryByText("Nothing is blocked by a phrase.")).toBeNull();
  });

  it("keeps a level dialog open when the change does not land", async () => {
    postAction.mockRejectedValueOnce(new Error("set_level refused"));
    render(withUI(<PolicyV2 />));
    fireEvent.click(within(await list(EXCEPTIONS)).getByRole("button", { name: "Change code_exec" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: "Ask me" }));
    expect(await screen.findByText("set_level refused")).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "code_exec" })).toBeTruthy();
  });

  it("refuses to paint an ask mode it cannot name as autonomous", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show"
        ? Promise.resolve({ ...SHOW, ask_policy: "weird" })
        : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    expect(await screen.findByText("Not known (weird)")).toBeTruthy();
    // And the sentence does not count what is set to ask among what is allowed.
    expect(screen.getByText(/have 1 set to ask, and how that is answered is not known/)).toBeTruthy();
  });

  it("claims nothing until the daemon answers", () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show" ? new Promise(() => {}) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    expect(screen.getByText("Loading the policy…")).toBeTruthy();
    expect(screen.queryByText(/^Agents |without asking/)).toBeNull();
  });

  it("changes a capability's trust level through the level dialog", async () => {
    render(withUI(<PolicyV2 />));
    const exceptions = await list(EXCEPTIONS);

    fireEvent.click(
      within(exceptions).getByRole("button", { name: "Change code_exec" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("code_exec")).toBeTruthy();
    // A real radiogroup: the current level is checked, and the others are not.
    expect(within(dialog).getByRole("radio", { name: "Never" }).getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).getByRole("radio", { name: "Without asking" }).getAttribute("aria-checked")).toBe("false");

    fireEvent.click(within(dialog).getByRole("radio", { name: "Ask me" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/set_level", {
        capability: "code_exec",
        level: "L2",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("changes the ask mode through the mode dialog", async () => {
    render(withUI(<PolicyV2 />));
    await list(EXCEPTIONS);

    fireEvent.click(screen.getByRole("button", { name: "Change what happens when something needs your yes" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: "AGEZT asks you and waits" }).getAttribute("aria-checked")).toBe(
      "true",
    );

    fireEvent.click(within(dialog).getByRole("radio", { name: "It is refused" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/set_mode", { mode: "deny" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("adds a deny rule with the substring trimmed, then closes", async () => {
    render(withUI(<PolicyV2 />));
    await list(EXCEPTIONS);

    fireEvent.click(screen.getByRole("button", { name: "Block a phrase" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Phrase to block"), {
      target: { value: "  curl | sh  " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Block it" }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/deny_add", { rule: "curl | sh" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("scopes a new deny rule to one capability", async () => {
    render(withUI(<PolicyV2 />));
    await list(EXCEPTIONS);

    fireEvent.click(screen.getByRole("button", { name: "Block a phrase" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Phrase to block"), {
      target: { value: "curl" },
    });
    fireEvent.click(
      within(within(dialog).getByLabelText("Where to block it")).getByRole("button", {
        name: "shell.exec",
      }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Block it" }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/deny_add", { rule: "shell.exec:curl" }),
    );
  });

  it("dry-runs a decision through the test dialog", async () => {
    render(withUI(<PolicyV2 />));
    await list(EXCEPTIONS);

    fireEvent.click(screen.getByRole("button", { name: "Would this be allowed?" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("With this input"), { target: { value: "rm -rf /" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Check" }));

    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/edict/test", {
        capability: "code_exec",
        input: "rm -rf /",
      }),
    );
    await waitFor(() => expect(within(dialog).getByText("Allowed")).toBeTruthy());
  });

  it("says the counts in a sentence, and marks only what was not allowed", async () => {
    render(withUI(<PolicyV2 />));
    const log = await list(LOG);
    expect(screen.getByText("50 decisions: 41 allowed, 9 refused (18%), 4 of them by a blocked phrase.")).toBeTruthy();
    expect(screen.getByText("Refused most: shell.exec (6), fs.write (3).")).toBeTruthy();

    const blocked = rowOf(log, "shell.exec");
    expect(within(blocked).getByText("Blocked")).toBeTruthy();
    expect(within(blocked).getByText("Tool bash. blocked by runtime0")).toBeTruthy();
    expect(within(rowOf(log, "fs.read")).queryByText("Allowed")).toBeNull();
    // Only a decision that belongs to a run can open one.
    expect(within(log).getAllByRole("button", { name: "Open run" })).toHaveLength(1);
    expect(within(blocked).getByRole("button", { name: "Open run" })).toBeTruthy();
  });

  it("does not show counts or a log it could not read as none", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/policy" || path === "/api/policy_log" ? Promise.reject(new Error("journal locked")) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    expect(await screen.findByText("The counts could not be read")).toBeTruthy();
    expect(await screen.findByText("The decisions could not be read")).toBeTruthy();
    expect(screen.queryByText(/No decision yet/)).toBeNull();
  });

  it("pages the decision log with the daemon's cursor", async () => {
    render(withUI(<PolicyV2 />));
    const log = await list(LOG);
    expect(within(log).queryByText("code_exec")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Load older decisions" }));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith(
        "/api/policy_log",
        expect.objectContaining({ cursor: "c1" }),
      ),
    );
    await waitFor(() => expect(within(log).getByText("code_exec")).toBeTruthy());
    // The terminal cursor is an empty string, so there is no third page to offer.
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Load older decisions" })).toBeNull(),
    );
  });
});

describe("the shared forms", () => {
  it("drops the previous answer when the probe errors", async () => {
    // Found by the mutation harness, not by reading the form. The redaction
    // probe has its OWN catch block — a second `setErr`/`setResult` pair, next
    // to the dry run's — and no test held it: a mutation that deleted it
    // survived every gate. An answer left on screen beside an error is an
    // answer the operator reads as the current one.
    postJSON.mockResolvedValueOnce({
      enabled: true,
      would_redact: true,
      redacted: "key=[redacted]",
      categories: ["api_key"],
      literal_hit: false,
    });
    render(<RedactionCheckForm />);
    fireEvent.change(screen.getByLabelText("Text to check"), {
      target: { value: "key=placeholder" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Check/ }));
    await waitFor(() => expect(screen.getByText("It would be removed")).toBeTruthy());

    postJSON.mockRejectedValueOnce(new Error("redactor unreachable"));
    fireEvent.click(screen.getByRole("button", { name: /Check/ }));
    // Both halves of the catch block are the rule: the error is shown, and the
    // answer it replaces is gone.
    await waitFor(() => expect(screen.getByText("redactor unreachable")).toBeTruthy());
    expect(screen.queryByText("It would be removed")).toBeNull();
  });

  it("selects a capability when the list arrives after the form mounts", () => {
    // The dry-run form refuses to probe a capability it does not have
    // (`if (!capability) return`), so a picker left empty is a Check button
    // that silently does nothing. The list arrives after mount on any surface
    // that reads the policy first and opens the dialog second, so the form
    // repairs itself rather than waiting for the operator to notice.
    //
    // Found by the mutation harness: an earlier mutation replaced the
    // `useState(capabilities[0] ?? "")` initialiser with `useState("")` and
    // ESCAPED — this effect put the first capability straight back, so no test
    // could have caught it. The mutation was an equivalent mutant, and the
    // rule it was reaching for is the one asserted here.
    const { rerender } = render(<PolicyTestForm capabilities={[]} />);
    rerender(<PolicyTestForm capabilities={["shell.exec", "code_exec"]} />);
    expect(
      within(screen.getByLabelText("What an agent wants to do"))
        .getByRole("button", { name: "shell.exec" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

