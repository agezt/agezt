// @vitest-environment jsdom
// The V2 Policy row, the shared forms, and the legacy page that reads the same rules.
//
// WHAT THIS FILE IS
//
// V2-3d-2 turns the capability control center into a posture sentence plus the
// exceptions that break it, a hard-deny table that says why a rule cannot be
// removed, and a paged decision log whose rows open the run they came from. The
// five forms move to `components/v2/govern/policy-dialogs.tsx` behind Radix
// Dialog, and the rules move UP to `lib/policy.ts`.
//
// The last test in this file is the one that matters most: the legacy page and
// the V2 surface compute the SAME posture — the same dominant level, the same
// exceptions, the same folded majority. A copy would be a second implementation
// of the rule, and the two would drift.
//
// THE BEHAVIOUR IS THE SAME CONTRACT the legacy page had: the same endpoints,
// the same payloads, the same trimming of a deny substring, and the same
// refusal to call an unread policy an empty one.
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
import { Policy } from "@/features/policy/components/Policy";
import { UIProvider } from "@/components/ui/feedback";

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

/**
 * The posture sentence's full text.
 *
 * `getByText` joins only a node's DIRECT text children, and the sentence is
 * broken up by the spans that bold its number and its level — so the sentence
 * is found by its element and read as text.
 */
function postureText(): string {
  const p = screen.getByText(
    (_content, el) => el?.tagName === "P" && (el.textContent || "").includes("capabilities sit"),
  );
  return (p.textContent || "").replace(/\s+/g, " ").trim();
}

const EXCEPTIONS_TABLE = "The capabilities that do not sit at the dominant trust level";
const UNIFORM_TABLE = "The capabilities at the dominant trust level";
const DENY_TABLE = "The hard-deny rules blocking tool input outright";
const LOG_TABLE = "The policy decisions the engine already made";

describe("the V2 Policy surface", () => {
  it("leads with the posture sentence and the exceptions that break it", async () => {
    render(withUI(<PolicyV2 />));
    await waitFor(() => expect(screen.getByRole("table", { name: EXCEPTIONS_TABLE })).toBeTruthy());

    // The sentence names the SAME count and the SAME dominant level the table
    // was built from — they come out of one `policyPosture` call.
    expect(postureText()).toBe("2 capabilities sit outside the dominant level L4 · allow.");

    const exceptions = screen.getByRole("table", { name: EXCEPTIONS_TABLE });
    expect(within(exceptions).getByText("code_exec")).toBeTruthy();
    expect(within(exceptions).getByText("http.fetch")).toBeTruthy();
    // The uniform majority is folded, not listed beside the exceptions: the
    // table that would carry it is not on the page at all.
    expect(within(exceptions).queryByText("fs.read")).toBeNull();
    expect(screen.queryByRole("table", { name: UNIFORM_TABLE })).toBeNull();
  });

  it("says one honest sentence when nothing is an exception, and folds the whole list", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show" ? Promise.resolve(SHOW_UNIFORM) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    await waitFor(() => expect(postureText()).toBe("All 3 capabilities sit at L4 · allow."));

    expect(screen.queryByRole("table", { name: EXCEPTIONS_TABLE })).toBeNull();
    expect(screen.queryByRole("table", { name: UNIFORM_TABLE })).toBeNull();

    // The fold opens on request, and the folded rows are the uniform ones.
    fireEvent.click(screen.getByRole("button", { name: /All 3 capabilities — expand to adjust one/ }));
    await waitFor(() => expect(screen.getByRole("table", { name: UNIFORM_TABLE })).toBeTruthy());
    const uniform = screen.getByRole("table", { name: UNIFORM_TABLE });
    expect(within(uniform).getByText("fs.read")).toBeTruthy();
    expect(within(uniform).getByText("shell.exec")).toBeTruthy();
  });

  it("explains a deny rule it cannot remove instead of drawing a silent gap", async () => {
    render(withUI(<PolicyV2 />));
    const table = await screen.findByRole("table", { name: DENY_TABLE });

    expect(within(table).getByText("runtime0")).toBeTruthy();
    expect(within(table).getByText("floor-rm")).toBeTruthy();
    // Only the rule this console added may be removed…
    expect(within(table).getByRole("button", { name: "Remove the deny rule runtime0" })).toBeTruthy();
    expect(within(table).queryByRole("button", { name: /floor-rm/ })).toBeNull();
    // …and the one it may not says why, where the button would have been.
    expect(within(table).getByText("shipped by the daemon")).toBeTruthy();
    // A rule with no scope applies everywhere; a scoped one names its capability.
    expect(within(table).getByText("all capabilities")).toBeTruthy();
    expect(within(table).getByText("shell.exec")).toBeTruthy();
  });

  it("removes a runtime deny rule and re-reads the policy", async () => {
    render(withUI(<PolicyV2 />));
    const table = await screen.findByRole("table", { name: DENY_TABLE });
    const before = reads("/api/edict_show");

    fireEvent.click(within(table).getByRole("button", { name: "Remove the deny rule runtime0" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/deny_rm", { name: "runtime0" }),
    );
    await waitFor(() => expect(reads("/api/edict_show")).toBeGreaterThan(before));
  });

  it("keeps the dialog up when a write does not land", async () => {
    postAction.mockRejectedValueOnce(new Error("deny_rm refused"));
    render(withUI(<PolicyV2 />));
    const table = await screen.findByRole("table", { name: DENY_TABLE });

    fireEvent.click(within(table).getByRole("button", { name: "Remove the deny rule runtime0" }));
    await waitFor(() => expect(postAction).toHaveBeenCalled());
    // A write that did not land is not a write: the button comes back so the
    // operator can try again.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Remove the deny rule runtime0" })).toBeTruthy(),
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
  });

  it("refuses to paint an ask mode it cannot name as autonomous", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show"
        ? Promise.resolve({ ...SHOW, ask_policy: "weird" })
        : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    await waitFor(() => expect(screen.getByRole("table", { name: EXCEPTIONS_TABLE })).toBeTruthy());
    expect(screen.getByText("weird")).toBeTruthy();
    expect(screen.queryByText("autonomous")).toBeNull();
  });

  it("says the ask mode is unknown until the daemon answers", () => {
    // A policy that has not been read has not said it is autonomous.
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      path === "/api/edict_show" ? new Promise(() => {}) : route(path, params),
    );
    render(withUI(<PolicyV2 />));
    expect(screen.getByText("unknown")).toBeTruthy();
    expect(screen.queryByText("autonomous")).toBeNull();
  });

  it("changes a capability's trust level through the level dialog", async () => {
    render(withUI(<PolicyV2 />));
    const exceptions = await screen.findByRole("table", { name: EXCEPTIONS_TABLE });

    fireEvent.click(
      within(exceptions).getByRole("button", { name: "Change the trust level of code_exec" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("code_exec")).toBeTruthy();
    // A real radiogroup: the current level is checked, and the others are not.
    expect(within(dialog).getByRole("radio", { name: /L0/ }).getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).getByRole("radio", { name: /L4/ }).getAttribute("aria-checked")).toBe("false");

    fireEvent.click(within(dialog).getByRole("radio", { name: /L3/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/set_level", {
        capability: "code_exec",
        level: "L3",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("changes the ask mode through the mode dialog", async () => {
    render(withUI(<PolicyV2 />));
    await screen.findByRole("table", { name: EXCEPTIONS_TABLE });

    fireEvent.click(screen.getByRole("button", { name: "Policy mode" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: /prompt/ }).getAttribute("aria-checked")).toBe(
      "true",
    );

    fireEvent.click(within(dialog).getByRole("radio", { name: /deny/ }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/set_mode", { mode: "deny" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("adds a deny rule with the substring trimmed, then closes", async () => {
    render(withUI(<PolicyV2 />));
    await screen.findByRole("table", { name: EXCEPTIONS_TABLE });

    fireEvent.click(screen.getByRole("button", { name: /Add deny rule/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Deny rule substring"), {
      target: { value: "  curl | sh  " },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /Add/ }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/deny_add", { rule: "curl | sh" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("scopes a new deny rule to one capability", async () => {
    render(withUI(<PolicyV2 />));
    await screen.findByRole("table", { name: EXCEPTIONS_TABLE });

    fireEvent.click(screen.getByRole("button", { name: /Add deny rule/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Deny rule substring"), {
      target: { value: "curl" },
    });
    fireEvent.click(
      within(within(dialog).getByLabelText("Deny rule capability scope")).getByRole("button", {
        name: "shell.exec",
      }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: /Add/ }));

    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/edict/deny_add", { rule: "shell.exec:curl" }),
    );
  });

  it("dry-runs a decision through the test dialog", async () => {
    render(withUI(<PolicyV2 />));
    await screen.findByRole("table", { name: EXCEPTIONS_TABLE });

    fireEvent.click(screen.getByRole("button", { name: /Test decision/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Test input"), { target: { value: "rm -rf /" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Test/ }));

    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/edict/test", {
        capability: "code_exec",
        input: "rm -rf /",
      }),
    );
    await waitFor(() => expect(within(dialog).getByText("ALLOW")).toBeTruthy());
  });

  it("shows the counters, the denial breakdown and the decision log", async () => {
    render(withUI(<PolicyV2 />));
    const log = await screen.findByRole("table", { name: LOG_TABLE });

    expect(screen.getByText("41")).toBeTruthy();
    expect(screen.getByText("9")).toBeTruthy();
    expect(screen.getByText("18%")).toBeTruthy();

    const breakdown = screen.getByRole("table", {
      name: "The capabilities that were denied, most denied first",
    });
    const breakdownRows = within(breakdown).getAllByRole("row");
    // header + two capabilities, most denied first
    expect(breakdownRows).toHaveLength(3);
    expect(within(breakdownRows[1]).getByText("shell.exec")).toBeTruthy();
    expect(within(breakdownRows[2]).getByText("fs.write")).toBeTruthy();

    expect(within(log).getByText("DENY(hard)")).toBeTruthy();
    expect(within(log).getByText("allow")).toBeTruthy();
    expect(within(log).getByText("blocked by runtime0")).toBeTruthy();
    // Only a row that carries a correlation id can open its run.
    expect(within(log).getByRole("button", { name: "Open" })).toBeTruthy();
    expect(within(log).getAllByRole("button", { name: "Open" })).toHaveLength(1);
  });

  it("pages the decision log with the daemon's cursor", async () => {
    render(withUI(<PolicyV2 />));
    const log = await screen.findByRole("table", { name: LOG_TABLE });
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
    fireEvent.change(screen.getByLabelText("Redaction test text"), {
      target: { value: "key=sk-12345" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Check/ }));
    await waitFor(() => expect(screen.getByText("would redact")).toBeTruthy());

    postJSON.mockRejectedValueOnce(new Error("redactor unreachable"));
    fireEvent.click(screen.getByRole("button", { name: /Check/ }));
    // Both halves of the catch block are the rule: the error is shown, and the
    // answer it replaces is gone.
    await waitFor(() => expect(screen.getByText("redactor unreachable")).toBeTruthy());
    expect(screen.queryByText("would redact")).toBeNull();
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
      within(screen.getByLabelText("Test capability"))
        .getByRole("button", { name: "shell.exec" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("one implementation, two surfaces", () => {
  it("computes the SAME posture on the legacy page and the V2 surface", async () => {
    // The legacy page folds the uniform majority behind a Disclosure and the V2
    // surface behind an Accordion, but both fold the SAME rows: the same summary
    // sentence, the same two exceptions, and the same three folded capabilities.
    render(withUI(<Policy />));
    const legacyFold = await screen.findByRole("button", { name: /3 more at L4 · allow/ });
    expect(legacyFold.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("code_exec")).toBeTruthy();
    expect(screen.getByText("http.fetch")).toBeTruthy();
    // The legacy Disclosure keeps its children mounted while collapsed, so the
    // folded SET is read out of the region it controls.
    const folded = document.getElementById(legacyFold.getAttribute("aria-controls") || "");
    expect(folded).not.toBeNull();
    expect(within(folded as HTMLElement).getByText("fs.read")).toBeTruthy();
    expect(within(folded as HTMLElement).getByText("fs.write")).toBeTruthy();
    expect(within(folded as HTMLElement).getByText("shell.exec")).toBeTruthy();
    expect(within(folded as HTMLElement).queryByText("code_exec")).toBeNull();
    cleanup();

    render(withUI(<PolicyV2 />));
    const v2Fold = await screen.findByRole("button", { name: /3 more at L4 · allow/ });
    expect(v2Fold.getAttribute("aria-expanded")).toBe("false");
    const exceptions = screen.getByRole("table", { name: EXCEPTIONS_TABLE });
    expect(within(exceptions).getByText("code_exec")).toBeTruthy();
    expect(within(exceptions).getByText("http.fetch")).toBeTruthy();
    // Radix Accordion unmounts its content while closed, so the fold is the
    // ABSENCE of the table that would carry it.
    expect(screen.queryByRole("table", { name: UNIFORM_TABLE })).toBeNull();
  });

  it("refuses the same deny rule on both surfaces", async () => {
    render(withUI(<Policy />));
    await waitFor(() => expect(screen.getByText("runtime0")).toBeTruthy());
    // The legacy list draws its control from the shared rule, so there is ONE
    // remove button — the one for the rule this console added. A rule it may
    // not remove gets no control at all.
    expect(screen.getAllByRole("button", { name: /Remove this runtime deny rule/ })).toHaveLength(1);
    cleanup();

    render(withUI(<PolicyV2 />));
    const table = await screen.findByRole("table", { name: DENY_TABLE });
    expect(within(table).queryByRole("button", { name: /floor-rm/ })).toBeNull();
    expect(within(table).getByText("shipped by the daemon")).toBeTruthy();
    expect(within(table).getAllByRole("button", { name: /Remove the deny rule/ })).toHaveLength(1);
  });
});
