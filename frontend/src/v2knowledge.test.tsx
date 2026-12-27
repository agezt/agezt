// @vitest-environment jsdom
// Research, Analyst and Reflect: what they read, what they draw, what they send, and
// what each says when a read fails or brings nothing.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, toast } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: vi.fn() }),
}));

vi.mock("@/components/v2/knowledge/who", async (original) => ({
  ...(await original<typeof import("@/components/v2/knowledge/who")>()),
  useAgentNames: () => new Map([["agent", "Researcher"]]),
}));

import { ResearchV2 } from "@/components/v2/knowledge/research";
import { AnalystV2 } from "@/components/v2/knowledge/analyst";
import { ReflectV2 } from "@/components/v2/knowledge/reflect";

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

  /** Type a question and press the button. */
  function ask(question: string) {
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: question } });
    fireEvent.click(screen.getByRole("button", { name: "Research it" }));
  }

  it("starts as one question box, with the counts folded and nothing to ask until there is a question", () => {
    render(<ResearchV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Research" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.getByRole("button", { name: "Options" }).getAttribute("aria-expanded")).toBe("false");

    const askBtn = screen.getByRole("button", { name: "Research it" }) as HTMLButtonElement;
    expect(askBtn.disabled).toBe(true);

    expect((screen.getByLabelText("Smaller questions") as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText("Sources") as HTMLInputElement).value).toBe("5");
    expect((screen.getByLabelText("Statements to check") as HTMLInputElement).value).toBe("5");
    expect(
      screen.getByRole("checkbox", { name: "Check the answer before showing it" }).getAttribute("aria-checked"),
    ).toBe("true");

    // A blank question is still no question.
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "   " } });
    expect(askBtn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Question"), { target: { value: "How does RAG work?" } });
    expect(askBtn.disabled).toBe(false);
  });

  it("POSTs the question and the default counts, then the answer is the page", async () => {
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

    const answer = screen.getByRole("article", { name: "Answer" });
    expect(within(answer).getByRole("heading", { level: 2, name: "How does RAG work?" })).toBeTruthy();
    expect(within(answer).getByText("Sub-question 1?")).toBeTruthy();
    expect(within(answer).getByText("a note")).toBeTruthy();
    const source = within(answer).getByRole("link", { name: "Source 1" });
    expect(source.getAttribute("href")).toBe("https://example.com");
    expect(within(answer).getByText("example.com").getAttribute("title")).toBe("https://example.com\nabc123");

    // The question box comes after the answer.
    expect(
      answer.compareDocumentPosition(screen.getByLabelText("Question")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("marks only the statements that did not hold up, and tells refuted from uncertain", async () => {
    postJSON.mockResolvedValue({
      ...ANSWER,
      claims: [...ANSWER.claims, { text: "Claim C", verdict: "uncertain", source_ids: ["s-1", "s-2"], note: "thin" }],
    });
    render(<ResearchV2 />);
    ask("How does RAG work?");

    expect(await screen.findByText("1 of 3 held up against the sources.")).toBeTruthy();
    const row = (text: string) => screen.getByText(text).closest("li")!.textContent;
    expect(row("Claim A")).toBe("Claim AChecked against s-1");
    expect(row("Claim B")).toBe("Claim BNames no sourceThe sources disagree");
    expect(row("Claim C")).toBe("Claim CChecked against s-1, s-2. thinNot certain");
  });

  it("opens the cited page from its mark in the answer", async () => {
    postJSON.mockResolvedValue({
      markdown: "It retrieves first [S1]. Then it writes [S2] [S9].",
      sources: [
        { id: "S1", url: "https://a.example/x_(y)" },
        { id: "S2", url: "javascript:alert(1)" },
      ],
    });
    render(<ResearchV2 />);
    ask("Q?");

    const mark = await screen.findByRole("link", { name: "S1" });
    expect(mark.getAttribute("href")).toBe("https://a.example/x_%28y%29");
    expect(screen.queryByRole("link", { name: "S2" })).toBeNull();
    expect(screen.queryByRole("link", { name: "S9" })).toBeNull();
    // A page that is not a web address is named, not linked.
    expect(screen.getAllByRole("link").every((a) => !a.getAttribute("href")!.startsWith("javascript"))).toBe(true);
  });

  it("sends the edited counts and an unchecked check", async () => {
    render(<ResearchV2 />);
    fireEvent.change(screen.getByLabelText("Smaller questions"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("Sources"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Statements to check"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Check the answer before showing it" }));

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
    const sub = screen.getByLabelText("Smaller questions") as HTMLInputElement;
    const sources = screen.getByLabelText("Sources") as HTMLInputElement;
    const claims = screen.getByLabelText("Statements to check") as HTMLInputElement;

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

  it("keeps the last eight questions, lists the others and brings one back on click", async () => {
    postJSON.mockImplementation(async (_url: string, body: { question: string }) => ({
      markdown: `Answer to: ${body.question}`,
    }));
    render(<ResearchV2 />);

    for (let i = 0; i < 9; i++) {
      ask(`q-${i}`);
      await screen.findByText(`Answer to: q-${i}`);
    }

    const before = screen.getByRole("heading", { name: "Asked before" }).closest("section")!;
    // eight are kept: the one on screen and the seven before it
    expect(within(before).getAllByRole("button")).toHaveLength(7);
    expect(within(before).queryByText("q-0")).toBeNull();
    expect(within(before).queryByText("q-8")).toBeNull();
    expect(within(before).getByText("q-1")).toBeTruthy();

    fireEvent.click(within(before).getByRole("button", { name: /q-3/ }));
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe("q-3");
    expect(screen.getByText("Answer to: q-3")).toBeTruthy();
    expect(within(before).getByText("q-8")).toBeTruthy();
  });

  it("shows the question and the loading state while the planner is in flight", async () => {
    const pending = deferred<Record<string, unknown>>();
    postJSON.mockReturnValue(pending.promise);
    render(<ResearchV2 />);

    ask("How does RAG work?");
    expect(screen.getByRole("heading", { level: 2, name: "How does RAG work?" })).toBeTruthy();
    expect(screen.getByText("Loading answer…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Researching…" }) as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      pending.resolve({ markdown: "Late answer" });
    });
    expect(await screen.findByText("Late answer")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Research it" })).toBeTruthy();
  });

  it("says why a question failed, keeps its text and asks it again on request", async () => {
    postJSON.mockRejectedValueOnce(new Error("planner offline"));
    render(<ResearchV2 />);

    ask("How does RAG work?");
    expect((await screen.findByRole("alert")).textContent).toContain("planner offline");
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe("How does RAG work?");
    expect((screen.getByRole("button", { name: "Research it" }) as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Answer to: How does RAG work?")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(postJSON).toHaveBeenCalledTimes(2);
  });

  it("names a source that has no title, and says when pages came without an answer", async () => {
    postJSON.mockResolvedValue({
      sources: [{ id: "s-2", url: "https://b.example/page" }, { hash: "h-3" }],
    });
    render(<ResearchV2 />);
    ask("Q?");

    expect(await screen.findByRole("link", { name: "b.example" })).toBeTruthy();
    expect(screen.getByText("2 pages")).toBeTruthy();
    expect(screen.getByText("Source 2")).toBeTruthy();
    expect(screen.getByText("h-3")).toBeTruthy();
    expect(screen.getByText("Pages were found, but no answer was written from them.")).toBeTruthy();
  });

  it("keeps the sections out when the daemon answers without them", async () => {
    postJSON.mockResolvedValue({ markdown: "Only answer" });
    render(<ResearchV2 />);
    ask("Q?");

    expect(await screen.findByText("Only answer")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Sources" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Checked statements" })).toBeNull();
    expect(screen.queryByRole("button", { name: "How it got there" })).toBeNull();
  });

  it("says that no answer came back when it carries nothing", async () => {
    postJSON.mockResolvedValue({});
    render(<ResearchV2 />);
    ask("Q?");

    expect(await screen.findByText("No answer came back")).toBeTruthy();
    expect(screen.getByText(/Nothing was found for “Q\?”/)).toBeTruthy();
  });
});

// ── Analyst ─────────────────────────────────────────────────────────────────

const EVENTS = [
  {
    ts_unix_ms: Date.now() - 1000,
    kind: "policy.decision",
    actor: "governor",
    subject: "warden",
    correlation_id: "corr-1",
    payload: { capability: "deploy", allow: false },
  },
  {
    ts_unix_ms: Date.now() - 2000,
    kind: "provider.fallback",
    actor: "router",
    correlation_id: "corr-2",
  },
  {
    ts_unix_ms: Date.now() - 3000,
    kind: "tool.invoked",
    actor: "agent",
    subject: "fs.read",
    correlation_id: "corr-3",
    payload: { tool: "fs" },
  },
  {
    ts_unix_ms: Date.now() - 4000,
    kind: "tool.invoked",
    actor: "agent",
    subject: "fs.write",
    correlation_id: "corr-4",
  },
  {
    ts_unix_ms: Date.now() - 5000,
    kind: "memory.written",
    actor: "agent",
    subject: "world",
    correlation_id: "corr-5",
  },
  {
    ts_unix_ms: Date.now() - 6000,
    kind: "task.failed",
  },
];

function mockJournal(events: unknown[] = [...EVENTS].reverse()) {
  getJSON.mockImplementation(async (path: string) => {
    if (path === "/api/journal") return { events };
    throw new Error(`unexpected read: ${path}`);
  });
}

describe("AnalystV2 — the journal as a diary", () => {
  beforeEach(() => mockJournal());

  const journal = () => screen.findByRole("group", { name: "Journal" });
  const rows = (el: HTMLElement) => within(el).getAllByRole("listitem");

  it("reads the journal at the initial limit and offers the search, the kinds and the limit", async () => {
    render(<AnalystV2 />);
    await journal();

    expect(screen.getByRole("heading", { level: 1, name: "Analyst" })).toBeTruthy();
    expect(screen.getByLabelText("Search the journal")).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "What happened" })).toBeTruthy();
    const limit = screen.getByLabelText("Entries to read") as HTMLInputElement;
    expect([limit.value, limit.min, limit.max]).toEqual(["50", "10", "500"]);
    expect(getJSON).toHaveBeenCalledWith("/api/journal", { limit: "50" });
  });

  it("tells each entry as a sentence with who did it, under its day, and marks only what went wrong", async () => {
    render(<AnalystV2 />);
    const j = await journal();

    expect(rows(j)).toHaveLength(6);
    expect(rows(j)[0].textContent).toContain("Denied deploy");
    expect(rows(j)[0].textContent).toContain("the choice of models");
    expect(rows(j)[2].textContent).toContain("Called fs");
    expect(rows(j)[2].textContent).toContain("Researcher");
    expect(within(j).getByText("Wrote a note: world")).toBeTruthy();
    // the machine spelling stays out of the list
    expect(j.textContent).not.toMatch(/tool\.invoked|memory\.written/);

    expect(within(rows(j)[5]).getByText("Work failed").className).toContain("text-status-bad");
    expect(within(rows(j)[0]).queryByText("Checked a rule")!.className).not.toContain("status-bad");
    expect(rows(j)[0].querySelector("time")!.textContent).toMatch(/\d/);
  });

  it("opens an entry to what was recorded, word for word", async () => {
    render(<AnalystV2 />);
    const j = await journal();
    const first = within(rows(j)[0]).getByRole("button");
    expect(first.getAttribute("aria-expanded")).toBe("false");
    expect(within(j).queryByText("policy.decision")).toBeNull();

    fireEvent.click(first);
    expect(first.getAttribute("aria-expanded")).toBe("true");
    for (const fact of ["policy.decision", "warden", "corr-1", "capability"]) {
      expect(within(rows(j)[0]).getByText(fact)).toBeTruthy();
    }
  });

  it("ranks the kinds and the actors of the loaded entries in plain words", async () => {
    render(<AnalystV2 />);
    await journal();
    const card = (title: string) => screen.getByRole("heading", { name: title }).closest("section")!;

    const kinds = within(card("What happens most")).getAllByRole("listitem");
    expect(kinds).toHaveLength(5);
    expect(kinds[0].textContent).toBe("Used a tool2");

    const actors = within(card("Who does most")).getAllByRole("listitem");
    expect(actors).toHaveLength(3);
    expect(actors[0].textContent).toBe("Researcher3");
    // the longest bar fills the track
    expect((actors[0].querySelector("[style]") as HTMLElement).style.width).toBe("100%");
  });

  it("filters by kind and back", async () => {
    render(<AnalystV2 />);
    const j = await journal();

    fireEvent.click(screen.getByRole("combobox", { name: "What happened" }));
    fireEvent.click(screen.getByRole("option", { name: "Used a tool (2)" }));
    await waitFor(() => expect(rows(j)).toHaveLength(2));
    expect(j.textContent).not.toContain("Denied deploy");

    fireEvent.click(screen.getByRole("combobox", { name: "What happened" }));
    fireEvent.click(screen.getByRole("option", { name: "Everything" }));
    await waitFor(() => expect(rows(j)).toHaveLength(6));
  });

  it("searches the entries and what they recorded, and says when nothing matches", async () => {
    render(<AnalystV2 />);
    await journal();
    const search = screen.getByLabelText("Search the journal");
    const shown = () => rows(screen.getByRole("group", { name: "Journal" }));

    fireEvent.change(search, { target: { value: "GOVERNOR" } });
    await waitFor(() => expect(shown()).toHaveLength(1));
    expect(shown()[0].textContent).toContain("Denied deploy");

    fireEvent.change(search, { target: { value: "corr-4" } });
    await waitFor(() => expect(shown()[0].textContent).toContain("Called a tool"));
    expect(shown()).toHaveLength(1);

    fireEvent.change(search, { target: { value: "zebra" } });
    expect(await screen.findByText("Nothing matches in the newest 6 entries.")).toBeTruthy();

    fireEvent.change(search, { target: { value: "" } });
    await waitFor(() => expect(shown()).toHaveLength(6));
  });

  it("says that nothing has happened when the journal is empty", async () => {
    mockJournal([]);
    render(<AnalystV2 />);
    expect(await screen.findByText("Nothing has happened yet")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Journal" })).toBeNull();
  });

  it("clamps the limit and reads with it only when asked to", async () => {
    render(<AnalystV2 />);
    await journal();

    const limit = screen.getByLabelText("Entries to read") as HTMLInputElement;
    fireEvent.change(limit, { target: { value: "900" } });
    expect(limit.value).toBe("500");
    expect(getJSON).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Read again" }));
    await waitFor(() => expect(getJSON).toHaveBeenNthCalledWith(2, "/api/journal", { limit: "500" }));

    fireEvent.change(limit, { target: { value: "4" } });
    expect(limit.value).toBe("10");
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(getJSON).toHaveBeenNthCalledWith(3, "/api/journal", { limit: "10" }));
  });

  it("names the read that failed and retries on demand", async () => {
    getJSON.mockRejectedValueOnce(new Error("journal down"));
    getJSON.mockImplementation(async () => ({ events: [...EVENTS].reverse() }));
    render(<AnalystV2 />);

    expect(await screen.findByText("The journal could not be read")).toBeTruthy();
    expect(screen.getByText("journal down")).toBeTruthy();
    expect(screen.queryByText("Nothing has happened yet")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await journal();
    expect(getJSON).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("The journal could not be read")).toBeNull();
  });

  it("keeps the entries it has when a later read fails", async () => {
    render(<AnalystV2 />);
    await journal();
    getJSON.mockRejectedValueOnce(new Error("journal down"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("journal down")).toBeTruthy();
    expect(rows(screen.getByRole("group", { name: "Journal" }))).toHaveLength(6);
  });

  it("shows the loading state on the first read and keeps the entries during a later one", async () => {
    const first = deferred<{ events: unknown[] }>();
    const second = deferred<{ events: unknown[] }>();
    getJSON.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<AnalystV2 />);

    expect(screen.getByText("Loading journal…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Refreshing…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => first.resolve({ events: EVENTS }));
    await journal();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect((screen.getByRole("button", { name: "Refreshing…" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("group", { name: "Journal" })).toBeTruthy();
    await act(async () => second.resolve({ events: EVENTS }));
    expect(screen.getByRole("button", { name: "Refresh" })).toBeTruthy();
  });
});

// ── Reflect ─────────────────────────────────────────────────────────────────

const REFLECT_MEM = {
  records: [
    {
      id: "m-1",
      last_seen_ms: Date.now() - 1000,
      subject: "world",
      content: "I learned that the agent prefers plain JSON responses.",
    },
    {
      id: "m-2",
      last_seen_ms: Date.now() - 2000,
      subject: "world",
      content: "Mistake — we should never write to /tmp directly.",
    },
    {
      id: "m-3",
      last_seen_ms: Date.now() - 3000,
      subject: "ops",
      content: "Nightly prune keeps things tidy.",
    },
    {
      id: "m-4",
      last_seen_ms: Date.now() - 4000,
      subject: "ops",
      content: "Daily prune is enough.",
    },
  ],
};

const REFLECT_JOUR = {
  events: [
    { ts_unix_ms: Date.now() - 1000, kind: "memory.written", actor: "agent", subject: "world" },
    { ts_unix_ms: Date.now() - 2000, kind: "policy.decision", actor: "governor", subject: "warden" },
    {
      ts_unix_ms: Date.now() - 3000,
      kind: "task.failed",
      actor: "agent",
      subject: "sched-1",
      payload: { error: "rolled back due to auth failure" },
    },
    {
      ts_unix_ms: Date.now() - 4000,
      kind: "channel.inbound",
      actor: "agent",
      subject: "world",
    },
  ],
};

const REFLECT_REPLACED = {
  events: [{ ts_unix_ms: Date.now(), kind: "memory.superseded", payload: { old_id: "m-3", new_id: "m-4" } }],
};

interface ReflectReads {
  mem?: unknown;
  jour?: unknown;
  replaced?: unknown;
  memError?: unknown;
  journalError?: unknown;
}

function mockReflectReads(reads: ReflectReads = {}) {
  getJSON.mockImplementation(async (path: string, params?: Record<string, string>) => {
    if (path === "/api/memory") {
      if (reads.memError !== undefined) throw reads.memError;
      return reads.mem ?? REFLECT_MEM;
    }
    if (path === "/api/journal") {
      if (reads.journalError !== undefined) throw reads.journalError;
      if (params?.kind === "memory.superseded") return reads.replaced ?? REFLECT_REPLACED;
      return reads.jour ?? REFLECT_JOUR;
    }
    throw new Error(`unexpected read: ${path}`);
  });
}

describe("ReflectV2 — what was learned and put right", () => {
  beforeEach(() => mockReflectReads());

  const part = (title: string) => screen.getByRole("heading", { name: title }).closest("section")!;
  const LESSON = "I learned that the agent prefers plain JSON responses.";

  it("reads the notes and the journal", async () => {
    render(<ReflectV2 />);
    expect(screen.getByRole("heading", { level: 1, name: "Reflect" })).toBeTruthy();
    expect(await screen.findByText(LESSON)).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/memory", { limit: "500" });
    expect(getJSON).toHaveBeenCalledWith("/api/journal", { limit: "500" });
    expect(getJSON).toHaveBeenCalledWith("/api/journal", { kind: "memory.superseded", limit: "50" });
  });

  it("draws the lessons, the corrections, what was replaced, the subjects and the decisions", async () => {
    render(<ReflectV2 />);
    await screen.findByText(LESSON);

    expect(within(part("Lessons")).getAllByRole("listitem")).toHaveLength(1);

    const corrections = part("Corrections");
    expect(within(corrections).getByText("Mistake — we should never write to /tmp directly.")).toBeTruthy();
    const fromJournal = within(corrections).getByText("Failed: rolled back due to auth failure");
    expect(fromJournal.closest("li")!.textContent).toContain("sched-1");

    const changed = within(part("Changed its mind")).getByText("Daily prune is enough.").closest("li")!;
    expect(changed.getAttribute("title")).toBe("Note m-4 took the place of m-3");

    const subjects = within(part("What comes up most")).getAllByRole("listitem");
    expect(subjects.map((li) => li.textContent)).toEqual(["world4", "ops2", "sched-11", "warden1"]);

    const decisions = part("Decisions and changes");
    expect(within(decisions).getAllByRole("listitem")).toHaveLength(3);
    expect(within(decisions).getByText("Wrote a note: world")).toBeTruthy();
    expect(within(decisions).getByText("the choice of models")).toBeTruthy();
    expect(within(decisions).queryByText(/Got a message/)).toBeNull();
    expect(within(decisions).getByText("Work failed").className).toContain("text-status-bad");
  });

  it("says there is nothing to look back on when both reads answer nothing", async () => {
    mockReflectReads({ mem: { records: [] }, jour: { events: [] }, replaced: { events: [] } });
    render(<ReflectV2 />);
    expect(await screen.findByText("Nothing to look back on yet")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
  });

  it("says which part is still empty once there is something", async () => {
    mockReflectReads({
      mem: { records: [{ id: "m", subject: "ops", content: "A plain fact." }] },
      jour: { events: [] },
      replaced: { events: [] },
    });
    render(<ReflectV2 />);
    expect(await screen.findByText("No lesson has been written down yet.")).toBeTruthy();
    expect(screen.getByText("Nothing had to be put right so far.")).toBeTruthy();
    expect(screen.getByText("No note has been replaced yet.")).toBeTruthy();
    expect(screen.getByText("None of that has happened yet.")).toBeTruthy();
  });

  it("reports failed notes without hiding the journal, and calls nothing unread empty", async () => {
    mockReflectReads({ memError: new Error("memory down") });
    render(<ReflectV2 />);

    expect(await screen.findByText("The notes could not be read")).toBeTruthy();
    expect(screen.getByText("memory down")).toBeTruthy();
    expect(screen.queryByText("The journal could not be read")).toBeNull();
    expect(within(part("Decisions and changes")).getByText("Failed: rolled back due to auth failure")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Lessons" })).toBeNull();
    expect(screen.queryByText("No lesson has been written down yet.")).toBeNull();
    expect(within(part("Changed its mind")).getByText("The note could not be read.")).toBeTruthy();
  });

  it("reports a failed journal without hiding the notes, and calls nothing unread empty", async () => {
    mockReflectReads({
      mem: { records: [{ id: "m-1", subject: "world", content: LESSON }] },
      journalError: "journal down",
    });
    render(<ReflectV2 />);

    expect(await screen.findByText("The journal could not be read")).toBeTruthy();
    expect(screen.getByText("journal down")).toBeTruthy();
    expect(screen.getByText(LESSON)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Decisions and changes" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Changed its mind" })).toBeNull();
    expect(screen.getByText("None in the notes; the journal could not be read.")).toBeTruthy();
  });

  it("retries both reads from Try again and from Refresh", async () => {
    let healthy = false;
    getJSON.mockImplementation(async (path: string) => {
      if (!healthy) throw new Error("down");
      if (path === "/api/memory") return REFLECT_MEM;
      if (path === "/api/journal") return REFLECT_JOUR;
      throw new Error(`unexpected read: ${path}`);
    });
    render(<ReflectV2 />);

    expect(await screen.findByText("The notes could not be read")).toBeTruthy();
    expect(screen.getByText("The journal could not be read")).toBeTruthy();

    healthy = true;
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
    expect(await screen.findByText(LESSON)).toBeTruthy();
    expect(screen.queryByText("The notes could not be read")).toBeNull();
    expect(screen.queryByText("The journal could not be read")).toBeNull();
    expect(getJSON).toHaveBeenCalledTimes(6);

    mockReflectReads({
      mem: { records: [{ id: "m-7", subject: "world", content: "I learned the refresh landed." }] },
      jour: { events: [] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("I learned the refresh landed.")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(9);
  });

  it("shows the loading state until the first read settles and keeps the page during a later one", async () => {
    const mem1 = deferred<unknown>();
    const mem2 = deferred<unknown>();
    getJSON
      .mockReturnValueOnce(mem1.promise)
      .mockResolvedValueOnce(REFLECT_JOUR)
      .mockResolvedValueOnce({ events: [] })
      .mockReturnValueOnce(mem2.promise)
      .mockResolvedValueOnce(REFLECT_JOUR)
      .mockResolvedValueOnce({ events: [] });
    render(<ReflectV2 />);

    expect(screen.getByText("Loading Reflect…")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Refreshing…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => mem1.resolve(REFLECT_MEM));
    expect(await screen.findByText(LESSON)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByRole("button", { name: "Refreshing…" })).toBeTruthy();
    expect(screen.getByText(LESSON)).toBeTruthy();
    expect(screen.queryByText("Loading Reflect…")).toBeNull();
    await act(async () => mem2.resolve({ records: [] }));
    expect(await screen.findByText("No lesson has been written down yet.")).toBeTruthy();
  });

  it("keeps only the kinds that are decisions or notes and caps them at thirty", async () => {
    const events = [
      ...Array.from({ length: 34 }, (_, i) => ({
        ts_unix_ms: Date.now() - i,
        kind: "memory.written",
        actor: "agent",
        subject: "world",
      })),
      { ts_unix_ms: Date.now(), kind: "channel.inbound", actor: "agent", subject: "world" },
      { ts_unix_ms: Date.now(), kind: "task.received", actor: "agent", subject: "world" },
    ];
    mockReflectReads({ mem: { records: [] }, jour: { events } });
    render(<ReflectV2 />);
    await screen.findByRole("heading", { name: "Decisions and changes" });

    const list = part("Decisions and changes");
    expect(within(list).getAllByRole("listitem")).toHaveLength(30);
    expect(within(list).queryByText(/Got a message|Took on work/)).toBeNull();
  });

  it("shows six lessons first and the rest on request, and caps the subjects at ten", async () => {
    const records = Array.from({ length: 12 }, (_, i) => ({ id: `m-${i}`, subject: `subject-${i}`, content: `Lesson ${i}` }));
    mockReflectReads({ mem: { records }, jour: { events: [] } });
    render(<ReflectV2 />);
    await screen.findByText("Lesson 0");

    expect(within(part("What comes up most")).getAllByRole("listitem")).toHaveLength(10);
    expect(within(part("Lessons")).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(part("Lessons")).getByRole("button", { name: "Show 6 more" }));
    expect(within(part("Lessons")).getAllByRole("listitem")).toHaveLength(12);
  });
});

// ── one copy of the rules, one copy of the views ────────────────────────────

describe("Research, Analyst and Reflect share one copy of the rules", () => {
  it("has every V2 surface read lib/knowledge.ts and never a feature", () => {
    for (const file of ["research", "analyst", "reflect"]) {
      const src = readFileSync(`src/components/v2/knowledge/${file}.tsx`, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/knowledge"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
    }
  });

  it("wires the three V2 surfaces into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/research")');
    expect(app).toContain('import("@/components/v2/knowledge/analyst")');
    expect(app).toContain('import("@/components/v2/knowledge/reflect")');
    expect(app).toMatch(
      /active === "research" \? \(\s*<ResearchV2 \/>\s*\) : active === "analyst" \? \(\s*<AnalystV2 \/>\s*\) : active === "reflect" \? \(\s*<ReflectV2 \/>\s*\) : null;/,
    );
    expect(app).toContain("knowledgeView ?");
    expect(app).toMatch(/knowledgeView \? \(\s*knowledgeView\s*\) : \(/);

  });
});
