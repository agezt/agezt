// @vitest-environment jsdom
// The Memory page: the notes and the filters over them, every write with the question it
// asks first, the folds beside the notes, and the two forms.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, postAction, toast, confirm, downloadText } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  downloadText: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/app/export", () => ({
  downloadText: (...a: unknown[]) => downloadText(...a),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

vi.mock("@/components/v2/knowledge/who", async (original) => ({
  ...(await original<typeof import("@/components/v2/knowledge/who")>()),
  useAgentNames: () => new Map([["researcher", "Researcher"]]),
}));

import { MemoryV2 } from "@/components/v2/knowledge/memory";
import { ReviseFactDialog, TeachFactDialog } from "@/components/v2/knowledge/memory-dialogs";
import {
  memoryProfileRebuiltToast,
  memoryVisibleRecords,
  type MemRecord,
} from "@/lib/memory";

// ───────────────────────────── the fixtures ─────────────────────────────

const RECORDS: MemRecord[] = [
  {
    id: "m1",
    subject: "alpha",
    content: "first fact",
    type: "FACT",
    confidence: 0.9,
    created_ms: 1000,
    added_by: "operator",
    tags: { source: "operator" },
  },
  {
    id: "m2",
    subject: "beta",
    content: "second fact",
    type: "PREference",
    created_ms: 2000,
    added_by: "agent",
    updated_by: "agent",
    tags: { scope: "researcher", source: "agent" },
  },
  {
    id: "p1",
    subject: "operator profile: expertise",
    content: "Go and React.",
    type: "PREFERENCE",
    created_ms: 2500,
    tags: { source: "profile" },
  },
];

const SCOPE_RECORDS: MemRecord[] = [
  { id: "m-shared", subject: "deploy-url", content: "example.com", type: "FACT", tags: { source: "operator" } },
  { id: "m-priv", subject: "draft", content: "research notes", type: "FACT", tags: { source: "agent", scope: "researcher" } },
];

const OPS = [{ seq: 1, op: "create", id: "m-1", type: "FACT", subject: "release day", ts_unix_ms: 1700000000000 }];

type ApiOpts = {
  records?: MemRecord[];
  total?: number;
  next_cursor?: string;
  nextRecords?: MemRecord[];
  moreError?: string;
  memoryError?: string;
  audit?: unknown;
  logOps?: unknown[];
  logError?: string;
  log_cursor?: string;
  nextLogOps?: unknown[];
  nextLogError?: string;
};

function mockAPI(opts: ApiOpts = {}) {
  getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
    if (path === "/api/memory/audit") {
      return opts.audit === undefined ? Promise.resolve(null) : Promise.resolve(opts.audit);
    }
    if (path === "/api/memory_log") {
      if (params?.cursor) {
        if (opts.nextLogError) return Promise.reject(new Error(opts.nextLogError));
        return Promise.resolve({ ops: opts.nextLogOps ?? [], next_cursor: "" });
      }
      if (opts.logError) return Promise.reject(new Error(opts.logError));
      return Promise.resolve({ ops: opts.logOps ?? [], next_cursor: opts.log_cursor });
    }
    if (path === "/api/memory") {
      const count = (opts.records ?? []).length;
      if (params?.limit === "1") {
        return Promise.resolve({ records: [], total: opts.total ?? count, count: 0 });
      }
      if (params?.limit === "1000") {
        return Promise.resolve({ records: opts.records ?? [], total: opts.total ?? count, count });
      }
      if (params?.cursor) {
        if (opts.moreError) return Promise.reject(new Error(opts.moreError));
        return Promise.resolve({ records: opts.nextRecords ?? [], total: opts.total ?? count, count });
      }
      if (opts.memoryError) return Promise.reject(new Error(opts.memoryError));
      return Promise.resolve({
        records: opts.records ?? [],
        count,
        total: opts.total ?? count,
        next_cursor: opts.next_cursor,
      });
    }
    return Promise.resolve(null);
  });
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  downloadText.mockReset();
  postJSON.mockResolvedValue({ id: "m-new" });
  postAction.mockResolvedValue({});
  confirm.mockResolvedValue(true);
  mockAPI({ records: RECORDS, total: 3, logOps: [] });
});

afterEach(cleanup);

/** Open a menu by its button's name and pick an item. */
function pick(menu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: menu }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

/** The row of a note, found by its text. */
function note(text: string) {
  return screen.getByText(text).closest("li")!;
}

beforeAll(() => {
  // Radix measures and positions, and jsdom has neither.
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

// ───────────────────────────── the record list ─────────────────────────────

describe("MemoryV2 — the record list", () => {
  it("loads the first page, keeps profile facets out of the list and sorts newest first", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const list = screen.getByRole("list", { name: "Memory records" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("beta");
    expect(items[1].textContent).toContain("alpha");
    expect(within(list).queryByText(/Go and React/)).toBeNull();
    expect(getJSON).toHaveBeenCalledWith("/api/memory", { limit: "100" });
  });

  it("puts the text first, then what it is about, its kind, who wrote it and who may see it", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const beta = note("second fact");
    expect(beta.querySelector("p")!.textContent).toBe("second fact");
    for (const fact of ["beta", "Preference", "only Researcher"]) expect(within(beta).getByText(fact)).toBeTruthy();
    // certainty is said only when there is some doubt or it is known at all
    expect(beta.textContent).not.toContain("sure");

    const alpha = note("first fact");
    expect(within(alpha).getByText("90% sure")).toBeTruthy();
    expect(within(alpha).getByText("Fact")).toBeTruthy();
    expect(within(alpha).getByText("you")).toBeTruthy();
    expect(alpha.textContent).not.toContain("only");
  });

  it("says how much of the store is loaded while there is more, and counts the kinds under Upkeep", async () => {
    mockAPI({ records: RECORDS, total: 9, next_cursor: "c", audit: { usable: 9 }, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    // eight of the nine are notes; the ninth is a fact about the person
    expect(await screen.findByText("8 notes, looking at the newest 2")).toBeTruthy();
    const state = screen.getByLabelText("State of the notes");
    expect(state.textContent).toContain("Fact notes loaded1");
    expect(state.textContent).toContain("Preference notes loaded2");
  });

  it("shows the loading state until the first page arrives", async () => {
    let resolveList!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      resolveList = resolve;
    });
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/memory" && params?.limit === "100") return pending;
      if (path === "/api/memory") return Promise.resolve({ records: [], total: 1, count: 0 });
      if (path === "/api/memory/audit") return Promise.resolve(null);
      if (path === "/api/memory_log") return Promise.resolve({ ops: [] });
      return Promise.resolve(null);
    });
    render(<MemoryV2 />);
    expect(screen.getByText("Loading notes…")).toBeTruthy();

    await act(async () => {
      resolveList({ records: [RECORDS[0]], total: 1, count: 1 });
    });
    await screen.findByText("alpha");
    expect(screen.queryByText("Loading notes…")).toBeNull();
  });

  it("shows the empty state for an empty store and hides the diagnostics", async () => {
    mockAPI({ records: [], total: 0, audit: null, logOps: [] });
    render(<MemoryV2 />);

    expect(await screen.findByText("No notes yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Upkeep/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();
    expect(screen.queryByLabelText("Search memories")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /Export/ }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Nothing yet. It is put together from the notes once a day.")).toBeTruthy();
  });

  it("shows an error state with a retry that re-reads the list", async () => {
    mockAPI({ memoryError: "memory down" });
    render(<MemoryV2 />);

    expect(await screen.findByText("The notes could not be read")).toBeTruthy();
    expect(screen.getByText("memory down")).toBeTruthy();
    // an unread store is never shown as an empty one
    expect(screen.queryByText("No notes yet")).toBeNull();

    mockAPI({ records: RECORDS, total: 3, logOps: [] });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText("alpha");
    expect(screen.queryByText("The notes could not be read")).toBeNull();
  });

  it("searches the loaded records and says when nothing matches", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const search = screen.getByLabelText("Search memories");
    fireEvent.change(search, { target: { value: "SECOND" } });
    expect(screen.getByText("beta")).toBeTruthy();
    expect(screen.queryByText("alpha")).toBeNull();
    expect(screen.getByText("1 found")).toBeTruthy();

    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.queryByText("beta")).toBeNull();
    expect(screen.getByText("No note matches “zzz”.")).toBeTruthy();
  });

  it("keeps the older notes in reach when nothing loaded matches", async () => {
    mockAPI({
      records: [RECORDS[0]],
      total: 2,
      next_cursor: "c",
      nextRecords: [{ id: "m3", subject: "gamma", content: "third fact", type: "FACT", created_ms: 500 }],
      logOps: [],
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.change(screen.getByLabelText("Search memories"), { target: { value: "third" } });
    expect(screen.getByText("No note matches “third”. Older notes are not loaded yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load 100 more notes" }));
    expect(await screen.findByText("third fact")).toBeTruthy();
  });

  it("filters by scope through the chips and returns to all", async () => {
    mockAPI({ records: SCOPE_RECORDS, total: 2, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("deploy-url");

    const chips = screen.getByRole("group", { name: "Memory scope filter" });
    expect(within(chips).getByRole("button", { name: /All/ }).textContent).toContain("2");
    expect(within(chips).getByRole("button", { name: /Shared/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /Researcher/ }).textContent).toContain("1");

    fireEvent.click(within(chips).getByRole("button", { name: /Researcher/ }));
    expect(screen.queryByText("deploy-url")).toBeNull();
    expect(screen.getByText("draft")).toBeTruthy();

    fireEvent.click(within(chips).getByRole("button", { name: /Shared/ }));
    expect(screen.getByText("deploy-url")).toBeTruthy();
    expect(screen.queryByText("draft")).toBeNull();

    fireEvent.click(within(chips).getByRole("button", { name: /All/ }));
    expect(screen.getByText("deploy-url")).toBeTruthy();
    expect(screen.getByText("draft")).toBeTruthy();
  });

  it("has no scope chips when every record is shared", async () => {
    mockAPI({ records: [SCOPE_RECORDS[0]], total: 1, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("deploy-url");
    expect(screen.queryByRole("group", { name: "Memory scope filter" })).toBeNull();
  });

  it("pages through the list with the cursor until there is no more", async () => {
    mockAPI({
      records: [RECORDS[0], RECORDS[1]],
      total: 3,
      next_cursor: "1000:m2",
      nextRecords: [{ id: "m3", subject: "gamma", content: "third fact", type: "FACT", created_ms: 500 }],
      logOps: [],
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Load 100 more notes" }));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/memory", { limit: "100", cursor: "1000:m2" }),
    );
    await screen.findByText("gamma");
    expect(screen.queryByRole("button", { name: /Load 100 more/ })).toBeNull();
  });

  it("reports a failed load-more without dropping the loaded records", async () => {
    mockAPI({
      records: [RECORDS[0], RECORDS[1]],
      total: 3,
      next_cursor: "1000:m2",
      moreError: "page two down",
      logOps: [],
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Load 100 more notes" }));
    expect(await screen.findByText(/Could not load more: page two down/)).toBeTruthy();
    expect(screen.getByText("alpha")).toBeTruthy();
  });
});

// ───────────────────────── the profile and the hygiene tiles ─────────────────────────

describe("MemoryV2 — what they know about you, and the upkeep", () => {
  it("shows what was learned about the person in its own fold", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    expect(screen.getByRole("button", { name: "What they know about you" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByLabelText("What they know about you", { selector: "dl" }).textContent).toBe("ExpertiseGo and React.");
  });

  it("says nothing is known yet, but not while older notes are unread", async () => {
    mockAPI({ records: [RECORDS[0]], total: 1, logOps: [] });
    const { unmount } = render(<MemoryV2 />);
    await screen.findByText("alpha");
    expect(screen.getByText("Nothing yet. It is put together from the notes once a day.")).toBeTruthy();
    unmount();

    mockAPI({ records: [RECORDS[0]], total: 200, next_cursor: "c", logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("alpha");
    expect(screen.getByText("Nothing in the notes loaded so far.")).toBeTruthy();
  });

  it("writes the profile again and says what it wrote", async () => {
    postAction.mockResolvedValue({ facets_written: 1, input_records: 5 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Write it again now" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/profile/rebuild", {}));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(memoryProfileRebuiltToast(1, 5).message, "success"));
  });

  it("says an empty store has nothing to learn from", async () => {
    postAction.mockResolvedValue({ facets_written: 0, input_records: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Write it again now" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("There are no notes to learn from yet", "info"));
  });

  it("shows the state of the notes from the audit, with conflicts marked on the closed fold", async () => {
    mockAPI({
      records: [RECORDS[0]],
      total: 1,
      audit: { usable: 1, expired: 2, suspended: 3, contradiction_load: 4 },
      logOps: [],
    });
    render(<MemoryV2 />);
    expect(await screen.findByRole("button", { name: /Upkeep\s*4 conflicts/ })).toBeTruthy();
    // The notes and their state are two reads, and either may come first.
    await waitFor(() =>
      expect(screen.getByLabelText("State of the notes").textContent).toBe(
        "In use1Out of date2Set aside3Conflicts between notes4Fact notes1",
      ),
    );
  });

  it("says so when the state could not be read", async () => {
    mockAPI({ records: [RECORDS[0]], total: 1, audit: null, logOps: [] });
    render(<MemoryV2 />);
    expect(await screen.findByText("The state of the notes could not be read.")).toBeTruthy();
    expect(screen.queryByLabelText("State of the notes")).toBeNull();
  });

  it("keeps the upkeep hidden while there is nothing to keep", async () => {
    mockAPI({ records: [], total: 0, audit: { usable: 0, expired: 0 }, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("No notes yet");
    expect(screen.queryByRole("button", { name: /Upkeep/ })).toBeNull();
  });
});

// ───────────────────────────── the write flows ─────────────────────────────

describe("MemoryV2 — the row actions", () => {
  it("teaches a fact through the shared dialog and reloads", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Teach something" }));
    const dialog = await screen.findByRole("dialog", { name: "Teach your agents something" });
    fireEvent.change(within(dialog).getByLabelText("Note"), {
      target: { value: "  Owner is in Istanbul  " },
    });
    fireEvent.change(within(dialog).getByLabelText("What it is about"), {
      target: { value: "Timezone" },
    });
    fireEvent.click(
      within(within(dialog).getByRole("group", { name: "Kind of note" })).getByRole("button", {
        name: /preference/i,
      }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: /Remember it/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/memory/add", {
        content: "Owner is in Istanbul",
        subject: "Timezone",
        type: "PREFERENCE",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast).toHaveBeenCalledWith("Learned “Timezone”", "success");
    await waitFor(() =>
      expect(
        getJSON.mock.calls.filter(([p, q]) => p === "/api/memory" && (q as { limit?: string })?.limit === "100")
          .length,
      ).toBeGreaterThan(1),
    );
  });

  it("toasts 'Note added' when the teach dialog has no subject", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Teach something" }));
    const dialog = await screen.findByRole("dialog", { name: "Teach your agents something" });
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "bare fact" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Remember it/ }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("Note added", "success"));
  });

  it("keeps the teach dialog open and toasts when the add fails", async () => {
    postJSON.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Teach something" }));
    const dialog = await screen.findByRole("dialog", { name: "Teach your agents something" });
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "x" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Remember it/ }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("nope", "error"));
    expect(screen.getByRole("dialog", { name: "Teach your agents something" })).toBeTruthy();
  });

  it("revises a record by superseding it through the shared dialog", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Change alpha" }));
    const dialog = await screen.findByRole("dialog", { name: "Change “alpha”" });
    const content = within(dialog).getByLabelText("Note") as HTMLTextAreaElement;
    expect(content.value).toBe("first fact");
    fireEvent.change(content, { target: { value: "  Owner is in Istanbul, UTC+3  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/memory/supersede", {
        old_id: "m1",
        content: "Owner is in Istanbul, UTC+3",
        subject: "alpha",
        type: "FACT",
        confidence: 0.9,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast).toHaveBeenCalledWith("Note changed", "success");
  });

  it("forgets one record after a danger confirm and toasts it", async () => {
    postAction.mockResolvedValue({ forgotten: true });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    pick("More for alpha", "Forget");
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Forget this note?",
        message: "Agents stop using “alpha” at once. It is deleted for good when old notes are cleared out.",
        confirmLabel: "Forget",
        danger: true,
      }),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/memory/forget", { id: "m1" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Note forgotten", "success"));
  });

  it("does not forget when the confirm is cancelled", async () => {
    confirm.mockResolvedValue(false);
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    pick("More for alpha", "Forget");
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("reports a failed forget", async () => {
    postAction.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    pick("More for alpha", "Forget");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Could not forget the note: nope", "error"));
  });

  it("promotes a private record to the shared brain after confirm", async () => {
    postAction.mockResolvedValue({ id: "m2", promoted: true });
    render(<MemoryV2 />);
    await screen.findByText("beta");

    pick("More for beta", "Share with every agent");
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Share this note with every agent?",
        message:
          "“beta” is only used by Researcher now. Shared notes are used by all of them.",
        confirmLabel: "Share",
      }),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/memory/promote", { id: "m2" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Note shared with every agent", "success"));
  });

  it("offers no promote control on a shared record", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");
    fireEvent.keyDown(screen.getByRole("button", { name: "More for alpha" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Forget" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Share with every agent" })).toBeNull();
  });

  it("exports a snapshot of the whole store, not just the loaded page", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    pick("More actions", "Export all notes to a file");
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/memory", { limit: "1000" }));
    await waitFor(() => expect(downloadText).toHaveBeenCalled());
    expect(downloadText).toHaveBeenCalledWith(
      "agezt-memory.json",
      JSON.stringify({ version: 1, memory: RECORDS }, null, 2),
      "application/json",
    );
  });

  it("reports a failed export", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/memory" && params?.limit === "1000") return Promise.reject(new Error("disk full"));
      if (path === "/api/memory/audit") return Promise.resolve(null);
      if (path === "/api/memory_log") return Promise.resolve({ ops: [] });
      return Promise.resolve({ records: RECORDS, total: 3, count: 3 });
    });
    pick("More actions", "Export all notes to a file");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Could not export the notes: disk full", "error"));
  });

  it("imports memories from a json file and reports how many landed", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      text: async () => JSON.stringify([{ content: "imported fact", subject: "imported" }, { content: " " }]),
    } as unknown as File;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/memory/add", {
        content: "imported fact",
        subject: "imported",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Imported 1 note", "success"));
  });

  it("skips a rejected item and still counts the rest", async () => {
    postJSON.mockRejectedValueOnce(new Error("bad one")).mockResolvedValueOnce({ id: "m-ok" });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = {
      text: async () => JSON.stringify([{ content: "one" }, { content: "two" }]),
    } as unknown as File;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(toast).toHaveBeenCalledWith("Imported 1 of 2 notes", "success"));
  });

  it("rejects a bad import file with a toast", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = { text: async () => "nope" } as unknown as File;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Could not import the file: /), "error"),
    );
  });

  it("bulk-forgets the selection after a danger confirm, clears it and toasts the count", async () => {
    postJSON.mockResolvedValue({ forgotten: 2, not_found: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all loaded records" }));
    expect(screen.getByText("2 selected")).toBeTruthy();
    expect(screen.getByRole("toolbar", { name: "Bulk memory actions" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Forget selected/ }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Forget 2 notes?",
        message: "Agents stop using them at once. They are deleted for good when old notes are cleared out.",
        confirmLabel: "Forget",
        danger: true,
      }),
    );
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/memory/bulk_forget", { ids: ["m2", "m1"] }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Forgot 2 notes", "success"));
    await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
  });

  it("lets the operator tick one record and clear the selection", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect((screen.getByRole("button", { name: "Forget selected" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Select memory alpha" }));
    expect(screen.getByText("1 selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("reports a failed bulk forget", async () => {
    postJSON.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all loaded records" }));
    fireEvent.click(screen.getByRole("button", { name: /Forget selected/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Could not forget the notes: nope", "error"));
  });
});

describe("MemoryV2 — the hygiene writes", () => {
  it("tidies duplicate notes through dry-run then execute", async () => {
    postAction.mockImplementation((path: string, body: { dry_run?: string }) => {
      if (path === "/api/memory/tidy" && body?.dry_run === "true") return Promise.resolve({ collapsed: 2 });
      if (path === "/api/memory/tidy" && body?.dry_run === "false") return Promise.resolve({ collapsed: 2 });
      return Promise.resolve({});
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Merge duplicates" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Merge duplicate notes?",
        message:
          "2 automatic notes say nearly the same as another one. The best note on each subject stays and the rest are forgotten. Notes you wrote are not touched.",
        confirmLabel: "Merge",
      }),
    );
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/memory/tidy", { dry_run: "false" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Merged 2 duplicate notes", "success"));
    expect(postAction).toHaveBeenCalledWith("/api/memory/tidy", { dry_run: "true" });
    expect(postAction).toHaveBeenCalledWith("/api/memory/tidy", { dry_run: "false" });
  });

  it("does not tidy when the dry run finds nothing", async () => {
    postAction.mockResolvedValueOnce({ collapsed: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Merge duplicates" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Nothing to merge: no automatic notes repeat each other", "success"));
    expect(confirm).not.toHaveBeenCalled();
    expect(postAction).toHaveBeenCalledTimes(1);
  });

  it("does not execute tidy when the confirm is cancelled", async () => {
    confirm.mockResolvedValue(false);
    postAction.mockImplementation((path: string, body: { dry_run?: string }) =>
      Promise.resolve(path === "/api/memory/tidy" && body?.dry_run === "true" ? { collapsed: 1 } : { collapsed: 1 }),
    );
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Merge duplicates" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).toHaveBeenCalledTimes(1);
  });

  it("cleans low-value memories through dry-run then execute", async () => {
    postAction.mockImplementation((path: string, body: { dry_run?: string }) => {
      if (path === "/api/memory/clean" && body?.dry_run === "true") return Promise.resolve({ rejected: 2, scanned: 4 });
      if (path === "/api/memory/clean" && body?.dry_run === "false") return Promise.resolve({ removed: 2 });
      return Promise.resolve({});
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Delete weak notes" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Delete weak notes for good?",
        message:
          "2 automatic notes look like a log or a passing remark. This cannot be undone.",
        confirmLabel: "Delete",
      }),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/memory/clean", { dry_run: "false" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Deleted 2 weak notes", "success"));
    expect(postAction).toHaveBeenCalledWith("/api/memory/clean", { dry_run: "true" });
    expect(postAction).toHaveBeenCalledWith("/api/memory/clean", { dry_run: "false" });
  });

  it("does not clean when the dry run finds nothing", async () => {
    postAction.mockResolvedValueOnce({ rejected: 0, scanned: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Delete weak notes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Nothing to delete: no weak notes found", "success"));
    expect(confirm).not.toHaveBeenCalled();
  });

  it("prunes old deleted records through dry-run then execute", async () => {
    postAction.mockImplementation((path: string, body: { dry_run?: string }) => {
      if (path === "/api/memory/prune" && body?.dry_run === "true") return Promise.resolve({ prunable: 1 });
      if (path === "/api/memory/prune" && body?.dry_run === "false") return Promise.resolve({ pruned: 1 });
      return Promise.resolve({});
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Delete forgotten notes" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Delete old forgotten notes for good?",
        message:
          "1 note was forgotten or replaced more than 30 days ago. This cannot be undone. Notes in use are not touched.",
        confirmLabel: "Delete for good",
        danger: true,
      }),
    );
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/memory/prune", {
        older_than_days: "30",
        dry_run: "false",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Deleted 1 old note for good", "success"));
    expect(postAction).toHaveBeenCalledWith("/api/memory/prune", { older_than_days: "30", dry_run: "true" });
    expect(postAction).toHaveBeenCalledWith("/api/memory/prune", { older_than_days: "30", dry_run: "false" });
  });

  it("does not prune when the dry run finds nothing", async () => {
    postAction.mockResolvedValueOnce({ prunable: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Delete forgotten notes" }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Nothing to delete: no note was forgotten more than 30 days ago",
        "success",
      ),
    );
    expect(confirm).not.toHaveBeenCalled();
  });

  it("reports a failed tidy as 'Could not <do it>: <reason>'", async () => {
    postAction.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Merge duplicates" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Could not merge the duplicates: nope", "error"));
  });
});

// ───────────────────────────── the shared dialogs ─────────────────────────────

describe("MemoryV2 — the shared write dialogs", () => {
  it("closes the teach dialog through its close button without posting", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Teach something" }));
    const dialog = await screen.findByRole("dialog", { name: "Teach your agents something" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("renders TeachFactDialog only while open and posts through its form", async () => {
    const onAdded = vi.fn();
    const onError = vi.fn();
    const { rerender } = render(
      <TeachFactDialog open={false} onOpenChange={() => {}} onAdded={onAdded} onError={onError} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(<TeachFactDialog open onOpenChange={() => {}} onAdded={onAdded} onError={onError} />);
    const dialog = await screen.findByRole("dialog", { name: "Teach your agents something" });
    const submit = within(dialog).getByRole("button", { name: /Remember it/ }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "UTC+3" } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/memory/add", { content: "UTC+3", subject: "", type: "FACT" }),
    );
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(""));
  });

  it("renders ReviseFactDialog only for a record, named after it, and prefills the form", async () => {
    const { rerender } = render(
      <ReviseFactDialog record={null} onOpenChange={() => {}} onRevised={() => {}} onError={() => {}} />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    rerender(
      <ReviseFactDialog record={RECORDS[0]} onOpenChange={() => {}} onRevised={() => {}} onError={() => {}} />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Change “alpha”" });
    expect((within(dialog).getByLabelText("What it is about") as HTMLInputElement).value).toBe("alpha");
    expect((within(dialog).getByLabelText("Note") as HTMLTextAreaElement).value).toBe("first fact");
    expect(within(dialog).getByText("90%")).toBeTruthy();
    expect(within(dialog).getByText("m1")).toBeTruthy();
    expect(within(dialog).getByText("every agent")).toBeTruthy();
    // the promise that nothing is overwritten
    expect(within(dialog).getByText("Your text takes its place. The old one stays in the history.")).toBeTruthy();

    const content = within(dialog).getByLabelText("Note");
    fireEvent.change(content, { target: { value: "   " } });
    expect((within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("names the dialog plainly when the note has no subject", async () => {
    render(
      <ReviseFactDialog
        record={{ id: "mem-1", content: "bare" }}
        onOpenChange={() => {}}
        onRevised={() => {}}
        onError={() => {}}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Change this note" });
    expect((within(dialog).getByLabelText("Note") as HTMLTextAreaElement).value).toBe("bare");
  });
});

// ───────────────────────────── the write history ─────────────────────────────

describe("MemoryV2 — the history", () => {
  it("says what was written and pages it with the cursor", async () => {
    mockAPI({
      records: RECORDS,
      total: 3,
      logOps: OPS,
      log_cursor: "50:1",
      nextLogOps: [{ seq: 2, op: "supersede", id: "m-9", type: "", subject: "→ m1" }],
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const rows = await screen.findByRole("list", { name: "Write history entries" });
    const first = within(rows).getAllByRole("listitem");
    expect(first).toHaveLength(1);
    expect(first[0].textContent).toContain("Learned: release day");
    expect(first[0].getAttribute("title")).toBe("m-1");

    fireEvent.click(screen.getByRole("button", { name: "Load 50 more" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/memory_log", { limit: "50", cursor: "50:1" }));
    // the note that took over is named, not its id
    await waitFor(() => expect(within(rows).getAllByRole("listitem")[1].textContent).toContain("Replaced: alpha"));
    expect(screen.queryByRole("button", { name: "Load 50 more" })).toBeNull();
  });

  it("says that nothing was written when the log is empty and drained", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");
    expect(await screen.findByText("Nothing has been written yet.")).toBeTruthy();
  });

  it("does not call the log empty while older entries exist", async () => {
    mockAPI({ records: RECORDS, total: 3, logOps: [], log_cursor: "50:1" });
    render(<MemoryV2 />);
    expect(await screen.findByText("Nothing in the part loaded so far.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 50 more" })).toBeTruthy();
  });

  it("does not call the log empty when it could not be read", async () => {
    mockAPI({ records: RECORDS, total: 3, logError: "log locked" });
    render(<MemoryV2 />);
    expect(await screen.findByText("The history could not be read: log locked")).toBeTruthy();
    expect(screen.queryByText("Nothing has been written yet.")).toBeNull();
  });

  it("reports a failed load of the next part", async () => {
    mockAPI({ records: RECORDS, total: 3, logOps: OPS, log_cursor: "50:1", nextLogError: "log down" });
    render(<MemoryV2 />);
    await screen.findByText("Learned: release day");

    fireEvent.click(screen.getByRole("button", { name: "Load 50 more" }));
    expect(await screen.findByText("Could not load more: log down")).toBeTruthy();
    expect(screen.getByText("Learned: release day")).toBeTruthy();
  });

  it("is hidden while nobody has taught them anything", async () => {
    mockAPI({ records: [], total: 0, audit: null, logOps: OPS });
    render(<MemoryV2 />);
    await screen.findByText("No notes yet");
    expect(screen.queryByRole("button", { name: "History" })).toBeNull();
  });
});

// ─────────────── one copy of the rules, one copy of the dialogs ───────────────

describe("the Memory row and its shared dialogs share one copy of the rules", () => {
  it("has the V2 surface and its two shared dialogs read lib/memory and never a feature", () => {
    for (const file of ["memory", "memory-dialogs"]) {
      const src = readFileSync(`src/components/v2/knowledge/${file}.tsx`, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/memory"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} writes no hand-rolled dialog`).not.toMatch(/<[^>]*role="dialog"/);
    }
    const dialogs = readFileSync("src/components/v2/knowledge/memory-dialogs.tsx", "utf8");
    expect(dialogs).toContain("DialogContent");
    expect(dialogs).toContain("DialogTitle");
    expect(dialogs).toContain("export function TeachFactDialog");
    expect(dialogs).toContain("export function ReviseFactDialog");
    expect(dialogs).not.toContain('from "@/components/ui/disclosure"');

    const surface = readFileSync("src/components/v2/knowledge/memory.tsx", "utf8");
    expect(surface).toContain('from "./memory-dialogs"');
    expect(surface).toContain("TeachFactDialog");
    expect(surface).toContain("ReviseFactDialog");
    expect(surface).not.toContain('from "@/components/LogHistoryPanel"');
    expect(surface).not.toContain('from "@/components/ui/segmented"');
  });

  it("keeps lib/memory.ts free of feature and component imports", () => {
    expect(existsSync("src/lib/memory.ts")).toBe(true);
    const lib = readFileSync("src/lib/memory.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    expect(lib).toContain("export function parseMemoryJSON");
    expect(lib).toContain("export function memoryVisibleRecords");
    expect(lib).toContain("export function memoryScopes");
    expect(lib).toContain("export function memoryByType");
    expect(lib).toContain("export function memoryBrandNew");
    expect(lib).toContain("export function memoryTeachPayload");
    expect(lib).toContain("export function memorySupersedePayload");
    expect(lib).toContain('MemoryListResponseRecordsItem["id"]');
  });

  it("wires MemoryV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/memory")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/memory"\)\.then\(\(m\) => \(\{ default: m\.MemoryV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "memory" \? \(\s*<MemoryV2 \/>\s*\) :/);

  });

  it("paid the hand-rolled dialog debt on the ds.v2 ledger and kept the payload pin", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).not.toContain('"features/memory/components/page.tsx": 1');
    expect(ds).toContain("const LEDGER: Record<string, number> = {};");

    const pins = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(pins).toContain("// @pin lib/knowledge.ts:MemoryEvent | MemoryListResponseRecordsItem");
  });

  it("makes the search haystack drop absent fields so 'undefined' never matches", () => {
    const bare: MemRecord = { id: "b", content: "plain" };
    expect(memoryVisibleRecords([bare], "undefined", null)).toEqual([]);
    expect(memoryVisibleRecords([bare], "plain", null)).toEqual([bare]);
  });
});
