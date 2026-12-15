// @vitest-environment jsdom
// The V2 Thinking Partners — Research, Analyst and Reflect — and the one copy
// of the rules they share with the legacy pages.
//
// WHAT THIS FILE IS
//
// V2-3f-1 is the first slice of Knowledge: it moves the three Thinking
// Partners onto the V2 layer (`components/v2/knowledge/`), moves their types
// and rules UP into `lib/knowledge.ts` (R2: the V2 layer may not import a
// feature), and leaves the legacy pages in place for the legacy shell — now
// reading the same rules.
//
// So this file pins:
//
//   - the three V2 surfaces: what they read, what they draw, what they POST,
//     and every state a failed or empty read lands on;
//   - the wiring: `App.tsx` renders them under `?v2=1`, the legacy shell still
//     imports the legacy pages, and each legacy page reads `lib/knowledge.ts`
//     instead of carrying its own copy of the types.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import type { ReactNode } from "react";

const { getJSON, postJSON, toast } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: vi.fn() }),
}));

import { ResearchV2 } from "@/components/v2/knowledge/research";
import { AnalystV2 } from "@/components/v2/knowledge/analyst";
import { ReflectV2 } from "@/components/v2/knowledge/reflect";

const withUI = (node: ReactNode) => <div>{node}</div>;

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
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
  toast.mockReset();
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// ── Research ────────────────────────────────────────────────────────────────

const ANSWER = {
  markdown: "Answer to: How does RAG work?",
  sub_questions: ["Sub-question 1?"],
  sources: [{ id: "s-1", hash: "abc123", rank: 1, title: "Source 1", url: "https://example.com" }],
  claims: [
    { text: "Claim A", verdict: "supported", source_ids: ["s-1"], note: "" },
    { text: "Claim B", verdict: "refuted", source_ids: [], note: "" },
  ],
  notes: ["a note"],
  confidence: 0.8,
  cited_sources: 1,
  question: "How does RAG work?",
  verified: true,
  correlation_id: "corr-1",
};

describe("ResearchV2 — the question and the answer", () => {
  beforeEach(() => {
    postJSON.mockResolvedValue(ANSWER);
  });

  /** Type a question and press Ask. */
  function ask(question: string) {
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "Ask Research" }));
  }

  it("draws the page heading, the badge, the field and a disabled Ask until a question is typed", () => {
    render(<ResearchV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Research" })).toBeTruthy();
    expect(screen.getByText("Thinking partner")).toBeTruthy();
    expect(screen.getByLabelText("Question")).toBeTruthy();
    expect(screen.getByPlaceholderText(/safest way to migrate/i)).toBeTruthy();

    const askBtn = screen.getByRole("button", { name: "Ask Research" }) as HTMLButtonElement;
    expect(askBtn.disabled).toBe(true);

    expect((screen.getByLabelText("Sub-questions") as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText("Sources") as HTMLInputElement).value).toBe("5");
    expect((screen.getByLabelText("Claims to verify") as HTMLInputElement).value).toBe("5");
    expect(screen.getByRole("checkbox", { name: "Verify claims" }).getAttribute("aria-checked")).toBe(
      "true",
    );

    expect(screen.getByText("No answer yet")).toBeTruthy();
    expect(
      screen.getByText("Ask a question to see sub-questions, sources, and verified claims."),
    ).toBeTruthy();
    expect(
      screen.getByText("Once you ask, the last eight questions land here for quick replay."),
    ).toBeTruthy();

    // A blank question is still no question.
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "   " } });
    expect(askBtn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Question"), {
      target: { value: "How does RAG work?" },
    });
    expect(askBtn.disabled).toBe(false);
  });

  it("POSTs the question and the default counts, then draws every section of the answer", async () => {
    render(<ResearchV2 />);
    ask("How does RAG work?");

    expect(await screen.findByText("Answer to: How does RAG work?")).toBeTruthy();
    expect(postJSON).toHaveBeenCalledWith("/api/research/ask", {
      question: "How does RAG work?",
      max_sub_questions: 3,
      max_sources: 5,
      verify: true,
      max_verify_claims: 5,
    });

    expect(screen.getByRole("heading", { level: 2, name: "Answer" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Sub-questions" })).toBeTruthy();
    expect(screen.getByText("Sub-question 1?")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Sources (1)" })).toBeTruthy();
    expect(screen.getByText("Source 1")).toBeTruthy();
    expect(screen.getByText("https://example.com")).toBeTruthy();
    expect(screen.getByText("abc123")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Verified claims (2)" })).toBeTruthy();
    expect(screen.getByText("Claim A")).toBeTruthy();
    expect(screen.getByText("Claim B")).toBeTruthy();
    expect(screen.getAllByText("1 source")).toHaveLength(1);

    // The supported claim is green, the refuted one amber.
    expect(screen.getByText("Claim A").closest("li")!.className).toContain(
      "border-status-good/30",
    );
    expect(screen.getByText("Claim B").closest("li")!.className).toContain(
      "border-status-warn/30",
    );
  });

  it("sends the edited counts and an unchecked verify toggle", async () => {
    render(<ResearchV2 />);
    fireEvent.change(screen.getByLabelText("Sub-questions"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("Sources"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Claims to verify"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Verify claims" }));
    expect(screen.getByRole("checkbox", { name: "Verify claims" }).getAttribute("aria-checked")).toBe(
      "false",
    );

    ask("How does RAG work?");
    await screen.findByText("Answer to: How does RAG work?");

    expect(postJSON).toHaveBeenCalledWith("/api/research/ask", {
      question: "How does RAG work?",
      max_sub_questions: 7,
      max_sources: 9,
      verify: false,
      max_verify_claims: 4,
    });
  });

  it("clamps every count into the planner's bounds", () => {
    render(<ResearchV2 />);
    const sub = screen.getByLabelText("Sub-questions") as HTMLInputElement;
    const sources = screen.getByLabelText("Sources") as HTMLInputElement;
    const claims = screen.getByLabelText("Claims to verify") as HTMLInputElement;

    expect(sub.min).toBe("1");
    expect(sub.max).toBe("8");
    expect(sources.min).toBe("1");
    expect(sources.max).toBe("20");
    expect(claims.min).toBe("1");
    expect(claims.max).toBe("20");

    fireEvent.change(sub, { target: { value: "99" } });
    expect(sub.value).toBe("8");
    fireEvent.change(sub, { target: { value: "0" } });
    expect(sub.value).toBe("1");
    fireEvent.change(sources, { target: { value: "99" } });
    expect(sources.value).toBe("20");
    fireEvent.change(sources, { target: { value: "-3" } });
    expect(sources.value).toBe("1");
    fireEvent.change(claims, { target: { value: "99" } });
    expect(claims.value).toBe("20");
  });

  it("keeps the last eight questions and replays one on click", async () => {
    postJSON.mockImplementation(async (_url: string, body: { question: string }) => ({
      markdown: `Answer to: ${body.question}`,
    }));
    render(<ResearchV2 />);

    for (let i = 0; i < 9; i++) {
      ask(`q-${i}`);
      await screen.findByText(`Answer to: q-${i}`);
    }

    const recent = screen.getByRole("heading", { name: "Recent questions" }).closest("section")!;
    const buttons = within(recent).getAllByRole("button");
    expect(buttons).toHaveLength(8);
    expect(within(recent).queryByText("q-0")).toBeNull();
    expect(within(recent).getByText("q-8")).toBeTruthy();
    expect(within(recent).getByText("q-1")).toBeTruthy();

    fireEvent.click(within(recent).getByRole("button", { name: /q-3/ }));
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe("q-3");
    expect(screen.getByText("Answer to: q-3")).toBeTruthy();
  });

  it("shows the loading state while the planner is in flight", async () => {
    const pending = deferred<Record<string, unknown>>();
    postJSON.mockReturnValue(pending.promise);
    render(<ResearchV2 />);

    ask("How does RAG work?");
    expect(screen.getByText("Loading answer…")).toBeTruthy();
    const busy = screen.getByRole("button", { name: "Researching…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);

    await act(async () => {
      pending.resolve({ markdown: "Late answer" });
    });
    expect(await screen.findByText("Late answer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ask Research" })).toBeTruthy();
  });

  it("toasts a failed planner call and re-enables Ask", async () => {
    postJSON.mockRejectedValue(new Error("planner offline"));
    render(<ResearchV2 />);

    ask("How does RAG work?");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("planner offline", "error"));
    const askBtn = screen.getByRole("button", { name: "Ask Research" }) as HTMLButtonElement;
    expect(askBtn.disabled).toBe(false);
    expect(screen.getByText("No answer yet")).toBeTruthy();
  });

  it("renders the source fallbacks, the plural count and the transcript disclosure", async () => {
    postJSON.mockResolvedValue({
      sources: [{ id: "s-2", url: "https://b.example" }, { id: "s-3", hash: "h-3" }],
      claims: [{ text: "Solo", verdict: "uncertain", source_ids: ["a", "b"], note: "" }],
      notes: ["line one", "line two"],
    });
    render(<ResearchV2 />);
    ask("Q?");

    expect(await screen.findByText("Sources (2)")).toBeTruthy();
    // The url is both the fallback title and the url line.
    expect(screen.getAllByText("https://b.example")).toHaveLength(2);
    expect(screen.getByText("Source 2")).toBeTruthy();
    expect(screen.getByText("h-3")).toBeTruthy();
    expect(screen.getByText("h-3").className).toContain("font-mono");
    expect(screen.getByText("Solo")).toBeTruthy();
    expect(screen.getByText("2 sources")).toBeTruthy();
    expect(screen.getByText("Solo").closest("li")!.className).toContain(
      "border-status-warn/30",
    );
    expect(screen.queryByRole("heading", { level: 2, name: "Answer" })).toBeNull();

    const toggle = screen.getByRole("button", { name: "Transcript (2)" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector("pre")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.querySelector("pre")!.textContent).toBe("line one\nline two");
  });

  it("keeps the sections out when the daemon answers without them", async () => {
    postJSON.mockResolvedValue({ markdown: "Only answer" });
    render(<ResearchV2 />);
    ask("Q?");

    expect(await screen.findByText("Only answer")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Answer" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: "Sub-questions" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: "Sources (0)" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: "Verified claims (0)" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Transcript/ })).toBeNull();
  });

  it("returns to the empty state when the answer carries nothing", async () => {
    postJSON.mockResolvedValue({});
    render(<ResearchV2 />);
    ask("Q?");

    await waitFor(() => expect(postJSON).toHaveBeenCalledTimes(1));
    await waitFor(() => {
      const recent = screen
        .getByRole("heading", { name: "Recent questions" })
        .closest("section")!;
      expect(within(recent).getByText("Q?")).toBeTruthy();
    });
    expect(screen.getByText("No answer yet")).toBeTruthy();
  });
});

// ── Analyst ─────────────────────────────────────────────────────────────────

const EVENTS = [
  {
    ts: Date.now() - 1000,
    kind: "policy.decision",
    actor: "governor",
    subject: "warden",
    correlation_id: "corr-1",
    note: "trust raised",
  },
  {
    ts: Date.now() - 2000,
    kind: "provider.fallback",
    actor: "router",
    correlation_id: "corr-2",
    note: "fallback",
  },
  {
    ts: Date.now() - 3000,
    kind: "tool.invoke",
    actor: "agent",
    subject: "fs.read",
    correlation_id: "corr-3",
    note: "read",
    data: { tool: "fs" },
  },
  {
    ts: Date.now() - 4000,
    kind: "tool.invoke",
    actor: "agent",
    subject: "fs.write",
    correlation_id: "corr-4",
    note: "write",
  },
  {
    ts: Date.now() - 5000,
    kind: "memory.write",
    actor: "agent",
    subject: "world",
    correlation_id: "corr-5",
  },
  {
    ts: Date.now() - 6000,
    kind: "run.fail",
  },
];

function mockJournal(events: unknown[] = EVENTS) {
  getJSON.mockImplementation(async (path: string) => {
    if (path === "/api/journal") return { events };
    throw new Error(`unexpected read: ${path}`);
  });
}

describe("AnalystV2 — the journal as a table", () => {
  beforeEach(() => mockJournal());

  const table = () =>
    screen.findByRole("table", { name: "Journal events matching the current filter" });

  it("draws the page, the badge and the controls, and reads the journal at the initial limit", async () => {
    render(<AnalystV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Analyst" })).toBeTruthy();
    expect(screen.getByText("Thinking partner")).toBeTruthy();
    expect(screen.getByLabelText("Pattern")).toBeTruthy();
    expect(screen.getByPlaceholderText("search kind, actor, subject, correlation_id…")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: /Kind/ })).toBeTruthy();

    const limit = screen.getByLabelText("Limit") as HTMLInputElement;
    expect(limit.value).toBe("50");
    expect(limit.min).toBe("10");
    expect(limit.max).toBe("500");

    await table();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/journal", { limit: "50" });
  });

  it("lists events in the V2 table with the shared tone badges and cell fallbacks", async () => {
    render(<AnalystV2 />);
    const t = await table();

    // one header row + six event rows
    expect(within(t).getAllByRole("row")).toHaveLength(7);
    expect(within(t).getByText("warden")).toBeTruthy();
    expect(within(t).getByText("governor")).toBeTruthy();
    expect(within(t).getByText("trust raised")).toBeTruthy();

    // a missing subject falls back to the correlation id; a missing note is a dash
    expect(within(t).getByText("corr-2")).toBeTruthy();
    expect(within(t).getAllByText("—").length).toBeGreaterThanOrEqual(4);

    // every kind badge speaks the shared tone NAME
    expect(within(t).getByText("policy.decision").closest("span")!.className).toContain(
      "text-status-warn",
    );
    expect(within(t).getByText("provider.fallback").closest("span")!.className).toContain(
      "text-status-bad",
    );
    expect(within(t).getAllByText("tool.invoke")[0].closest("span")!.className).toContain(
      "text-accent",
    );
    expect(within(t).getByText("run.fail").closest("span")!.className).toContain("text-status-bad");
    expect(within(t).getByText("memory.write").closest("span")!.className).toContain(
      "text-status-info",
    );

    // the When cell is a real time, not the dash fallback
    const firstRow = within(t).getAllByRole("row")[1];
    const whenCell = within(firstRow).getAllByRole("cell")[0];
    expect(whenCell.textContent!.trim()).not.toBe("");
    expect(whenCell.textContent!.trim()).not.toBe("—");
  });

  it("draws the kind and actor distributions from the loaded events", async () => {
    render(<AnalystV2 />);
    await table();

    const kindsCard = screen.getByRole("heading", { name: "Event kinds" }).closest("section")!;
    const actorsCard = screen.getByRole("heading", { name: "Top actors" }).closest("section")!;

    const kindRows = within(kindsCard).getAllByRole("listitem");
    expect(kindRows).toHaveLength(5);
    expect(within(kindRows[0]).getByText("tool.invoke")).toBeTruthy();
    expect(within(kindRows[0]).getByText("2")).toBeTruthy();

    const actorRows = within(actorsCard).getAllByRole("listitem");
    expect(actorRows).toHaveLength(3);
    expect(within(actorRows[0]).getByText("agent")).toBeTruthy();
    expect(within(actorRows[0]).getByText("3")).toBeTruthy();
    expect(within(actorsCard).queryByText("ghost")).toBeNull();
    expect(within(kindsCard).getByText(/snapshot/)).toBeTruthy();

    // the longest bar fills the track
    const bar = within(actorRows[0]).getByText("agent").nextElementSibling!
      .firstElementChild as HTMLElement;
    expect(bar.style.width).toBe("100%");
  });

  it("filters the table by kind with the Radix Select", async () => {
    render(<AnalystV2 />);
    const t = await table();

    fireEvent.click(screen.getByRole("combobox", { name: /Kind/ }));
    fireEvent.click(screen.getByRole("option", { name: "tool.invoke" }));

    await waitFor(() => expect(within(t).getAllByRole("row")).toHaveLength(3));
    expect(within(t).getAllByText("tool.invoke")).toHaveLength(2);
    expect(within(t).queryByText("policy.decision")).toBeNull();

    fireEvent.click(screen.getByRole("combobox", { name: /Kind/ }));
    fireEvent.click(screen.getByRole("option", { name: "All kinds" }));
    await waitFor(() => expect(within(t).getAllByRole("row")).toHaveLength(7));
  });

  it("filters the table by pattern across the row and its data", async () => {
    render(<AnalystV2 />);
    const t = await table();
    const pattern = screen.getByLabelText("Pattern");

    fireEvent.change(pattern, { target: { value: "GOVERNOR" } });
    await waitFor(() => expect(within(t).getAllByRole("row")).toHaveLength(2));
    expect(within(t).getByText("warden")).toBeTruthy();

    fireEvent.change(pattern, { target: { value: "corr-4" } });
    await waitFor(() => expect(within(t).getAllByRole("row")).toHaveLength(2));
    expect(within(t).getByText("fs.write")).toBeTruthy();

    fireEvent.change(pattern, { target: { value: "zebra" } });
    await waitFor(() => expect(within(t).getByText("No events match the filter.")).toBeTruthy());

    fireEvent.change(pattern, { target: { value: "" } });
    await waitFor(() => expect(within(t).getAllByRole("row")).toHaveLength(7));
  });

  it("shows the empty-filter row and the no-data distributions when nothing matches or no events exist", async () => {
    render(<AnalystV2 />);
    const t = await table();
    fireEvent.change(screen.getByLabelText("Pattern"), { target: { value: "no-such-thing" } });
    await waitFor(() => expect(within(t).getByText("No events match the filter.")).toBeTruthy());

    cleanup();
    mockJournal([]);
    render(<AnalystV2 />);
    const empty = await table();
    await waitFor(() => expect(screen.getAllByText("No data yet.")).toHaveLength(2));
    expect(within(empty).getByText("No events match the filter.")).toBeTruthy();
    expect(within(empty).getAllByRole("row")).toHaveLength(2);
  });

  it("clamps the limit field and re-reads with the clamped limit on Refresh", async () => {
    render(<AnalystV2 />);
    await table();

    const limit = screen.getByLabelText("Limit") as HTMLInputElement;
    fireEvent.change(limit, { target: { value: "900" } });
    expect(limit.value).toBe("500");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenNthCalledWith(2, "/api/journal", { limit: "500" }));

    fireEvent.change(limit, { target: { value: "4" } });
    expect(limit.value).toBe("10");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenNthCalledWith(3, "/api/journal", { limit: "10" }));
  });

  it("names the read that failed and retries on demand", async () => {
    getJSON.mockRejectedValueOnce(new Error("journal down"));
    getJSON.mockImplementation(async () => ({ events: EVENTS }));
    render(<AnalystV2 />);

    expect(await screen.findByText("The journal could not be read")).toBeTruthy();
    expect(screen.getByText("journal down")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await table();
    expect(getJSON).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("The journal could not be read")).toBeNull();
  });

  it("shows the loading state on the first read and Refreshing on a later one", async () => {
    const first = deferred<{ events: unknown[] }>();
    const second = deferred<{ events: unknown[] }>();
    getJSON.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<AnalystV2 />);

    expect(screen.getByText("Loading journal…")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Refreshing…" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    await act(async () => {
      first.resolve({ events: EVENTS });
    });
    await table();
    const refresh = screen.getByRole("button", { name: "Refresh" }) as HTMLButtonElement;
    expect(refresh.disabled).toBe(false);

    fireEvent.click(refresh);
    expect(
      (screen.getByRole("button", { name: "Refreshing…" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    // the table stays while the re-read is in flight
    expect(screen.getByRole("table")).toBeTruthy();

    await act(async () => {
      second.resolve({ events: EVENTS });
    });
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });
});

// ── Reflect ─────────────────────────────────────────────────────────────────

const REFLECT_MEM = {
  audit: [
    {
      id: "m-1",
      ts: Date.now() - 1000,
      subject: "world",
      content: "I learned that the agent prefers plain JSON responses.",
    },
    {
      id: "m-2",
      ts: Date.now() - 2000,
      subject: "world",
      content: "Mistake — we should never write to /tmp directly.",
    },
    {
      id: "m-3",
      ts: Date.now() - 3000,
      subject: "ops",
      content: "Nightly prune keeps things tidy.",
      superseded_by: "m-4",
    },
    {
      id: "m-4",
      ts: Date.now() - 4000,
      subject: "ops",
      content: "Daily prune is enough.",
      supersedes: "m-3",
    },
  ],
};

const REFLECT_JOUR = {
  events: [
    { ts: Date.now() - 1000, kind: "memory.write", actor: "agent", subject: "world" },
    { ts: Date.now() - 2000, kind: "policy.decision", actor: "governor", subject: "warden" },
    {
      ts: Date.now() - 3000,
      kind: "run.fail",
      actor: "agent",
      subject: "sched-1",
      note: "rolled back due to auth failure",
    },
    {
      ts: Date.now() - 4000,
      kind: "channel.message",
      actor: "agent",
      subject: "world",
      note: "hello there",
    },
  ],
};

interface ReflectReads {
  mem?: unknown;
  jour?: unknown;
  memError?: unknown;
  journalError?: unknown;
}

function mockReflectReads(reads: ReflectReads = {}) {
  getJSON.mockImplementation(async (path: string) => {
    if (path === "/api/memory/audit") {
      if (reads.memError !== undefined) throw reads.memError;
      return reads.mem ?? REFLECT_MEM;
    }
    if (path === "/api/journal") {
      if (reads.journalError !== undefined) throw reads.journalError;
      return reads.jour ?? REFLECT_JOUR;
    }
    throw new Error(`unexpected read: ${path}`);
  });
}

describe("ReflectV2 — what the daemon has been telling itself", () => {
  beforeEach(() => mockReflectReads());

  const card = (title: string) =>
    screen.getByRole("heading", { name: title }).closest("section")!;

  it("draws the page and reads the memory audit and the journal at the journal limit", async () => {
    render(<ReflectV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Reflect" })).toBeTruthy();
    expect(screen.getByText("Thinking partner")).toBeTruthy();

    expect(await screen.findByText("Lessons written")).toBeTruthy();
    // Wait for the read to settle: the Refresh button is only drawn once
    // `loading` is false. Asking synchronously here made this assertion race a
    // mutation that lets the cards render before the reads resolve (m151).
    expect(await screen.findByRole("button", { name: "Refresh" })).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/memory/audit");
    expect(getJSON).toHaveBeenCalledWith("/api/journal", { limit: "80" });
  });

  it("draws the four cards and the reflective journal list with their rows", async () => {
    render(<ReflectV2 />);
    await screen.findByText("Lessons written");

    const lessons = card("Lessons written");
    expect(
      within(lessons).getByText("I learned that the agent prefers plain JSON responses."),
    ).toBeTruthy();

    const corrections = card("Corrections");
    expect(
      within(corrections).getByText("Mistake — we should never write to /tmp directly."),
    ).toBeTruthy();
    expect(within(corrections).getByText("rolled back due to auth failure")).toBeTruthy();
    expect(within(corrections).getByText("sched-1")).toBeTruthy();

    const superseded = card("Superseded memories");
    expect(within(superseded).getByText("→ replaced by m-4")).toBeTruthy();
    expect(within(superseded).getByText("← replaces m-3")).toBeTruthy();

    const subjects = card("Top subjects");
    const subjectRows = within(subjects).getAllByRole("listitem");
    expect(subjectRows).toHaveLength(4);
    expect(within(subjectRows[0]).getByText("world")).toBeTruthy();
    expect(within(subjectRows[0]).getByText("4")).toBeTruthy();
    expect(within(subjectRows[1]).getByText("ops")).toBeTruthy();
    expect(within(subjectRows[1]).getByText("2")).toBeTruthy();

    const journalCard = card("Reflective journal entries");
    const entries = within(journalCard).getAllByRole("listitem");
    expect(entries).toHaveLength(3);
    expect(within(journalCard).getByText("memory.write")).toBeTruthy();
    expect(within(journalCard).getByText("policy.decision")).toBeTruthy();
    expect(within(journalCard).getByText("run.fail")).toBeTruthy();
    expect(within(journalCard).queryByText("channel.message")).toBeNull();
    expect(within(journalCard).getByText("governor")).toBeTruthy();
    // the kind badge speaks the shared tone
    expect(within(journalCard).getByText("run.fail").closest("span")!.className).toContain(
      "text-status-bad",
    );
  });

  it("reads memories.memories when audit is absent", async () => {
    mockReflectReads({
      mem: { memories: [{ id: "m-9", subject: "world", content: "I learned it from memories." }] },
      jour: { events: [] },
    });
    render(<ReflectV2 />);
    expect(await screen.findByText("I learned it from memories.")).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Reflective journal entries" }),
    ).toBeTruthy();
  });

  it("shows every card's empty sentence when both reads answer nothing", async () => {
    mockReflectReads({ mem: { audit: [] }, jour: { events: [] } });
    render(<ReflectV2 />);
    await screen.findByText("Lessons written");

    expect(screen.getByText("No explicit lessons captured yet.")).toBeTruthy();
    expect(screen.getByText("No corrections recorded yet.")).toBeTruthy();
    expect(screen.getByText("No supersede activity.")).toBeTruthy();
    expect(screen.getByText("No subjects yet.")).toBeTruthy();
    expect(
      screen.getByText(
        "The journal hasn't recorded any reflective events yet. Run a few policy decisions or memory writes to populate this.",
      ),
    ).toBeTruthy();
  });

  it("reports a failed memory read without hiding the journal", async () => {
    mockReflectReads({ memError: new Error("memory down") });
    render(<ReflectV2 />);

    expect(await screen.findByText("The memory audit could not be read")).toBeTruthy();
    expect(
      screen.getByText("memory down — the memory cards below are empty because the read failed."),
    ).toBeTruthy();
    expect(screen.queryByText("The journal could not be read")).toBeNull();

    const journalCard = card("Reflective journal entries");
    expect(
      within(journalCard).getByText("rolled back due to auth failure"),
    ).toBeTruthy();
    expect(screen.getByText("No explicit lessons captured yet.")).toBeTruthy();
  });

  it("reports a failed journal read without hiding the memory", async () => {
    mockReflectReads({ journalError: "journal down" });
    render(<ReflectV2 />);

    expect(await screen.findByText("The journal could not be read")).toBeTruthy();
    expect(
      screen.getByText("journal down — the journal list below is empty because the read failed."),
    ).toBeTruthy();
    expect(screen.queryByText("The memory audit could not be read")).toBeNull();
    expect(screen.getByText("I learned that the agent prefers plain JSON responses.")).toBeTruthy();
    expect(
      screen.getByText(
        "The journal hasn't recorded any reflective events yet. Run a few policy decisions or memory writes to populate this.",
      ),
    ).toBeTruthy();
  });

  it("retries both reads from Try again and from Refresh", async () => {
    let healthy = false;
    getJSON.mockImplementation(async (path: string) => {
      if (!healthy) throw new Error("down");
      if (path === "/api/memory/audit") return REFLECT_MEM;
      if (path === "/api/journal") return REFLECT_JOUR;
      throw new Error(`unexpected read: ${path}`);
    });
    render(<ReflectV2 />);

    expect(await screen.findByText("The memory audit could not be read")).toBeTruthy();
    expect(screen.getByText("The journal could not be read")).toBeTruthy();

    healthy = true;
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
    expect(
      await screen.findByText("I learned that the agent prefers plain JSON responses."),
    ).toBeTruthy();
    expect(screen.queryByText("The memory audit could not be read")).toBeNull();
    expect(screen.queryByText("The journal could not be read")).toBeNull();
    expect(getJSON).toHaveBeenCalledTimes(4);

    const nextMem = {
      audit: [{ id: "m-7", subject: "world", content: "I learned the refresh landed." }],
    };
    mockReflectReads({ mem: nextMem, jour: { events: [] } });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("I learned the refresh landed.")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(6);
  });

  it("shows LoadingState until the first read settles and Refreshing during a later one", async () => {
    const mem1 = deferred<unknown>();
    const jour1 = deferred<unknown>();
    const mem2 = deferred<unknown>();
    const jour2 = deferred<unknown>();
    getJSON
      .mockReturnValueOnce(mem1.promise)
      .mockReturnValueOnce(jour1.promise)
      .mockReturnValueOnce(mem2.promise)
      .mockReturnValueOnce(jour2.promise);
    render(<ReflectV2 />);

    expect(screen.getByText("Loading Reflect…")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Refreshing…" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    await act(async () => {
      mem1.resolve(REFLECT_MEM);
      jour1.resolve(REFLECT_JOUR);
    });
    await screen.findByText("Lessons written");
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByText("Refreshing…")).toBeTruthy();
    // the cards stay while the re-read is in flight
    expect(screen.getByText("Lessons written")).toBeTruthy();
    expect(screen.queryByText("Loading Reflect…")).toBeNull();

    await act(async () => {
      mem2.resolve({ audit: [] });
      jour2.resolve({ events: [] });
    });
    expect(await screen.findByText("No explicit lessons captured yet.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });

  it("keeps only the reflective journal kinds and caps the list at thirty", async () => {
    const events = [
      ...Array.from({ length: 34 }, (_, i) => ({
        ts: Date.now() - i,
        kind: "memory.write",
        actor: "agent",
        subject: "world",
      })),
      { ts: Date.now(), kind: "channel.message", actor: "agent", subject: "world", note: "hi" },
      { ts: Date.now(), kind: "run.start", actor: "agent", subject: "world" },
    ];
    mockReflectReads({ mem: { audit: [] }, jour: { events } });
    render(<ReflectV2 />);
    await screen.findByText("Reflective journal entries");

    const journalCard = card("Reflective journal entries");
    expect(within(journalCard).getAllByRole("listitem")).toHaveLength(30);
    expect(within(journalCard).queryByText("channel.message")).toBeNull();
    expect(within(journalCard).queryByText("run.start")).toBeNull();
  });

  it("caps the top subjects at ten", async () => {
    const audit = Array.from({ length: 12 }, (_, i) => ({
      id: `m-${i}`,
      ts: Date.now() - i,
      subject: `subject-${i}`,
      content: "plain fact",
    }));
    mockReflectReads({ mem: { audit }, jour: { events: [] } });
    render(<ReflectV2 />);
    await screen.findByText("Top subjects");

    expect(within(card("Top subjects")).getAllByRole("listitem")).toHaveLength(10);
  });
});

// ── one copy of the rules, one copy of the views ────────────────────────────

describe("the Thinking Partners share one copy of the rules", () => {
  it("has the legacy pages read lib/knowledge.ts instead of carrying their own types", () => {
    for (const file of ["Research", "Analyst", "Reflect"]) {
      const path = `src/features/knowledge/components/${file}.tsx`;
      expect(existsSync(path), `${path} still exists for the legacy shell`).toBe(true);
      const src = readFileSync(path, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/knowledge"');
      expect(src, `${file} declares no journal/memory/answer view of its own`).not.toMatch(
        /interface (JournalEvent|MemoryEvent|ResearchResult)/,
      );
    }
  });

  it("has every V2 surface read lib/knowledge.ts and never a feature", () => {
    for (const file of ["research", "analyst", "reflect"]) {
      const src = readFileSync(`src/components/v2/knowledge/${file}.tsx`, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/knowledge"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
    }
  });

  it("wires the three V2 surfaces into the App's V2 dispatch, beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/research")');
    expect(app).toContain('import("@/components/v2/knowledge/analyst")');
    expect(app).toContain('import("@/components/v2/knowledge/reflect")');
    expect(app).toMatch(
      /v2 && active === "research" \? \(\s*<ResearchV2 \/>\s*\) : v2 && active === "analyst" \? \(\s*<AnalystV2 \/>\s*\) : v2 && active === "reflect" \? \(\s*<ReflectV2 \/>\s*\) : null;/,
    );
    expect(app).toContain("v2KnowledgeView ?");
    expect(app).toMatch(/v2KnowledgeView \? \(\s*v2KnowledgeView\s*\) : \(/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/knowledge/components/Research")');
    expect(nav).toContain('import("@/features/knowledge/components/Analyst")');
    expect(nav).toContain('import("@/features/knowledge/components/Reflect")');
  });
});
