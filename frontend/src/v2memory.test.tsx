// @vitest-environment jsdom
// The V2 Memory row — Knowledge › `memory` — and the two shared write dialogs
// the legacy page opens too.
//
// WHAT THIS FILE IS
//
// V2-3f-5 is the fifth and last slice of Knowledge: it moves the Memory
// surface (`components/v2/knowledge/memory.tsx`) and the two pieces that were
// trapped inside the legacy feature — the teach and revise forms
// (`memory-dialogs.tsx`) — onto the V2 layer, and moves the section's rules UP
// into `lib/memory.ts` (R2: the V2 layer may not import a feature). Memory is
// the only surface that writes, so this file pins every write path:
//
//   - the list: the cursor pager, the client-side search/scope filters over
//     the loaded pages, the type breakdown, the profile facets left out, the
//     loading / error / empty states and the brand-new brain;
//   - the writes: teach, revise (supersede), forget one, promote, bulk forget,
//     tidy, clean, prune, rebuild the profile, export and import — each with
//     its dry-run-first confirm and its toast;
//   - the shared Radix dialogs: the forms on V2 fields, the type picker, the
//     close button, and the revise dialog rendered only for a record;
//   - the write history: the `/api/memory_log` cursor pager drawn on V2
//     primitives, its empty/loading/error branches and the brand-new hide;
//   - the wiring: `App.tsx` renders MemoryV2 under `?v2=1`, the legacy shell
//     keeps its page, the ds.v2 ledger entry for the hand-rolled dialog is
//     gone, and both shells read the one copy of the rules.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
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

const OPS = [
  { seq: 1, op: "write", record_id: "m-1", agent: "operator", summary: "added a fact", ts_unix_ms: 1700000000000 },
];

type ApiOpts = {
  records?: MemRecord[];
  total?: number;
  next_cursor?: string;
  nextRecords?: MemRecord[];
  moreError?: string;
  memoryError?: string;
  audit?: unknown;
  logOps?: unknown[];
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

  it("shows each record's type, scope badge, confidence, content and attribution", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const list = screen.getByRole("list", { name: "Memory records" });
    const beta = within(list).getByText("beta").closest("li")!;
    expect(within(beta).getByText("PREference")).toBeTruthy();
    expect(within(beta).getByText("researcher")).toBeTruthy();
    expect(within(beta).getByText("agent")).toBeTruthy();
    expect(within(beta).getByText("source:agent")).toBeTruthy();
    expect(within(beta).queryByText(/upd\./)).toBeNull();

    const alpha = within(list).getByText("alpha").closest("li")!;
    expect(within(alpha).getByText("conf 90%")).toBeTruthy();
    expect(within(alpha).getByText("operator")).toBeTruthy();
    expect(within(alpha).getByText("source:operator")).toBeTruthy();
  });

  it("shows the type breakdown and the loaded-of-total count when the store has more pages", async () => {
    mockAPI({ records: RECORDS, total: 9, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    expect(screen.getByText(/FACT 1/)).toBeTruthy();
    expect(screen.getByText(/PREFERENCE 2/)).toBeTruthy();
    expect(screen.getByText(/2\/3/)).toBeTruthy();
    expect(screen.getByText(/3 of 9 loaded/)).toBeTruthy();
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
    expect(screen.getByText("Loading memories…")).toBeTruthy();

    await act(async () => {
      resolveList({ records: [RECORDS[0]], total: 1, count: 1 });
    });
    await screen.findByText("alpha");
    expect(screen.queryByText("Loading memories…")).toBeNull();
  });

  it("shows the empty state for an empty store and hides the diagnostics", async () => {
    mockAPI({ records: [], total: 0, audit: null, logOps: [] });
    render(<MemoryV2 />);

    expect(await screen.findByText("No memories yet")).toBeTruthy();
    expect(
      screen.getByText("As the agent works, it distills durable facts and preferences here — searchable and one-click to forget."),
    ).toBeTruthy();
    expect(screen.queryByText("Hygiene")).toBeNull();
    expect(screen.queryByText("Write history")).toBeNull();
    expect((screen.getByRole("button", { name: /Export/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("No profile yet — it builds up as you work, or click Rebuild to synthesize one now.")).toBeTruthy();
  });

  it("shows an error state with a retry that re-reads the list", async () => {
    mockAPI({ memoryError: "memory down" });
    render(<MemoryV2 />);

    expect(await screen.findByText("The memories could not be read")).toBeTruthy();
    expect(screen.getByText("memory down")).toBeTruthy();

    mockAPI({ records: RECORDS, total: 3, logOps: [] });
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await screen.findByText("alpha");
    expect(screen.queryByText("The memories could not be read")).toBeNull();
  });

  it("searches the loaded records and says when nothing matches", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const search = screen.getByLabelText("Search memories");
    fireEvent.change(search, { target: { value: "SECOND" } });
    expect(screen.getByText("beta")).toBeTruthy();
    expect(screen.queryByText("alpha")).toBeNull();
    expect(screen.getByText("1/3")).toBeTruthy();

    fireEvent.change(search, { target: { value: "zzz" } });
    expect(screen.queryByText("beta")).toBeNull();
    expect(screen.getByText("no memories match “zzz”")).toBeTruthy();
  });

  it("filters by scope through the chips and returns to all", async () => {
    mockAPI({ records: SCOPE_RECORDS, total: 2, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("deploy-url");

    const chips = screen.getByRole("group", { name: "Memory scope filter" });
    expect(within(chips).getByRole("button", { name: /All/ }).textContent).toContain("2");
    expect(within(chips).getByRole("button", { name: /Shared/ }).textContent).toContain("1");
    expect(within(chips).getByRole("button", { name: /researcher/ }).textContent).toContain("1");

    fireEvent.click(within(chips).getByRole("button", { name: /researcher/ }));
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

  it("pages through the list with the cursor and then shows the end marker", async () => {
    mockAPI({
      records: [RECORDS[0], RECORDS[1]],
      total: 3,
      next_cursor: "1000:m2",
      nextRecords: [{ id: "m3", subject: "gamma", content: "third fact", type: "FACT", created_ms: 500 }],
      logOps: [],
    });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Load 100 more memory" }));
    await waitFor(() =>
      expect(getJSON).toHaveBeenCalledWith("/api/memory", { limit: "100", cursor: "1000:m2" }),
    );
    await screen.findByText("gamma");
    expect(screen.getByText("— end of memory —")).toBeTruthy();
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

    fireEvent.click(screen.getByRole("button", { name: "Load 100 more memory" }));
    expect(await screen.findByText(/couldn't load more: page two down/)).toBeTruthy();
    expect(screen.getByText("alpha")).toBeTruthy();
  });
});

// ───────────────────────── the profile and the hygiene tiles ─────────────────────────

describe("MemoryV2 — the operator profile and hygiene", () => {
  it("draws the learned profile facets under the Operator Profile card", async () => {
    render(<MemoryV2 />);
    await screen.findByText("expertise");

    expect(screen.getByText("Operator Profile")).toBeTruthy();
    expect(screen.getByText("1 facet")).toBeTruthy();
    expect(screen.getByText(": Go and React.")).toBeTruthy();
    expect(
      screen.getByText(
        "What AGEZT has learned about you — injected into every run so it knows who it works for. Synthesized daily from your accumulated memory.",
      ),
    ).toBeTruthy();
  });

  it("reports an empty profile with zero facets", async () => {
    mockAPI({ records: [RECORDS[0]], total: 1, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("alpha");
    expect(screen.getByText("0 facets")).toBeTruthy();
    expect(screen.getByText("No profile yet — it builds up as you work, or click Rebuild to synthesize one now.")).toBeTruthy();
  });

  it("rebuilds the profile and toasts what it wrote", async () => {
    postAction.mockResolvedValue({ facets_written: 1, input_records: 5 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Rebuild/ }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/profile/rebuild", {}));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        memoryProfileRebuiltToast(1, 5).message,
        "success",
      ),
    );
    expect(toast).toHaveBeenCalledWith("Operator profile rebuilt: 1 facet from 5 memories", "success");
  });

  it("toasts an empty store as nothing to learn from yet", async () => {
    postAction.mockResolvedValue({ facets_written: 0, input_records: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Rebuild/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Nothing to learn from yet — no accumulated memory", "info"),
    );
  });

  it("draws the hygiene tiles from the audit and hides them for a brand-new brain", async () => {
    mockAPI({
      records: [RECORDS[0]],
      total: 1,
      audit: { usable: 1, expired: 2, suspended: 3, contradiction_load: 4 },
      logOps: [],
    });
    render(<MemoryV2 />);
    await screen.findByText("Hygiene");

    expect(screen.getByText("1 usable")).toBeTruthy();
    expect(screen.getByText("Usable")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.getByText("Suspended")).toBeTruthy();
    expect(screen.getByText("Conflict load")).toBeTruthy();
    expect(screen.getByText("4")).toBeTruthy();
  });

  it("keeps the hygiene tiles hidden while the brain has no usable memory", async () => {
    mockAPI({ records: [], total: 0, audit: { usable: 0, expired: 0 }, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText("No memories yet");
    expect(screen.queryByText("Hygiene")).toBeNull();
  });
});

// ───────────────────────────── the write flows ─────────────────────────────

describe("MemoryV2 — the row actions", () => {
  it("teaches a fact through the shared dialog and reloads", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Teach/ }));
    const dialog = await screen.findByRole("dialog", { name: "Teach memory" });
    fireEvent.change(within(dialog).getByLabelText("Memory content"), {
      target: { value: "  Owner is in Istanbul  " },
    });
    fireEvent.change(within(dialog).getByLabelText("Memory subject"), {
      target: { value: "Timezone" },
    });
    fireEvent.click(
      within(within(dialog).getByRole("group", { name: "Memory type" })).getByRole("button", {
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
    expect(toast).toHaveBeenCalledWith("Learned: “Timezone”", "success");
    await waitFor(() =>
      expect(
        getJSON.mock.calls.filter(([p, q]) => p === "/api/memory" && (q as { limit?: string })?.limit === "100")
          .length,
      ).toBeGreaterThan(1),
    );
  });

  it("toasts 'Memory added' when the teach dialog has no subject", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Teach/ }));
    const dialog = await screen.findByRole("dialog", { name: "Teach memory" });
    fireEvent.change(within(dialog).getByLabelText("Memory content"), { target: { value: "bare fact" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Remember it/ }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("Memory added", "success"));
  });

  it("keeps the teach dialog open and toasts when the add fails", async () => {
    postJSON.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Teach/ }));
    const dialog = await screen.findByRole("dialog", { name: "Teach memory" });
    fireEvent.change(within(dialog).getByLabelText("Memory content"), { target: { value: "x" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Remember it/ }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("nope", "error"));
    expect(screen.getByRole("dialog", { name: "Teach memory" })).toBeTruthy();
  });

  it("revises a record by superseding it through the shared dialog", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Revise alpha" }));
    const dialog = await screen.findByRole("dialog", { name: "Revise alpha" });
    const content = within(dialog).getByLabelText("Revise memory content") as HTMLTextAreaElement;
    expect(content.value).toBe("first fact");
    fireEvent.change(content, { target: { value: "  Owner is in Istanbul, UTC+3  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Save revision/ }));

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
    expect(toast).toHaveBeenCalledWith("Memory revised", "success");
  });

  it("forgets one record after a danger confirm and toasts it", async () => {
    postAction.mockResolvedValue({ forgotten: true });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Forget alpha" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Forget this memory?",
        message: "“alpha” will be permanently removed.",
        confirmLabel: "Forget",
        danger: true,
      }),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/memory/forget", { id: "m1" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Memory forgotten", "success"));
  });

  it("does not forget when the confirm is cancelled", async () => {
    confirm.mockResolvedValue(false);
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Forget alpha" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("reports a failed forget", async () => {
    postAction.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: "Forget alpha" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("forget failed: nope", "error"));
  });

  it("promotes a private record to the shared brain after confirm", async () => {
    postAction.mockResolvedValue({ id: "m2", promoted: true });
    render(<MemoryV2 />);
    await screen.findByText("beta");

    fireEvent.click(screen.getByRole("button", { name: "Share beta with every agent" }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Share this memory with every agent?",
        message:
          "“beta” is currently private to “researcher”. Promoting moves it into the shared memory all agents recall.",
        confirmLabel: "Share",
      }),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/memory/promote", { id: "m2" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Memory shared with every agent", "success"));
  });

  it("offers no promote control on a shared record", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");
    expect(screen.queryByRole("button", { name: "Share alpha with every agent" })).toBeNull();
  });

  it("exports a snapshot of the whole store, not just the loaded page", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Export/ }));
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
    fireEvent.click(screen.getByRole("button", { name: /Export/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("export failed: disk full", "error"));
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
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Imported 1/1 memory", "success"));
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

    await waitFor(() => expect(toast).toHaveBeenCalledWith("Imported 1/2 memories", "success"));
  });

  it("rejects a bad import file with a toast", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = { text: async () => "nope" } as unknown as File;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.stringMatching(/^Import failed: /), "error"),
    );
  });

  it("bulk-forgets the selection after a danger confirm, clears it and toasts the count", async () => {
    postJSON.mockResolvedValue({ forgotten: 2, not_found: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("checkbox", { name: "Select all loaded records" }));
    expect(screen.getByText("2 selected")).toBeTruthy();
    const toolbar = screen.getByRole("toolbar", { name: "Bulk memory actions" });
    expect(within(toolbar).getByText("2 selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Forget selected/ }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Forget 2 memory records?",
        message: "Soft-delete — the records stay recoverable until the next prune.",
        confirmLabel: "Forget",
        danger: true,
      }),
    );
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/memory/bulk_forget", { ids: ["m2", "m1"] }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Forgot 2 records", "success"));
    await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
  });

  it("lets the operator tick one record and clear the selection", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("checkbox", { name: "Select memory alpha" }));
    expect(screen.getByText("1 selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Clear selection/ }));
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("reports a failed bulk forget", async () => {
    postJSON.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("checkbox", { name: "Select all loaded records" }));
    fireEvent.click(screen.getByRole("button", { name: /Forget selected/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("bulk forget failed: nope", "error"));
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

    fireEvent.click(screen.getByRole("button", { name: /Tidy/ }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Tidy duplicate distilled notes?",
        message:
          "2 near-duplicate auto-distilled notes will be collapsed — the strongest note per subject is kept, the rest forgotten (reversible). Curated memories you wrote are never touched.",
        confirmLabel: "Tidy",
      }),
    );
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/memory/tidy", { dry_run: "false" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Collapsed 2 duplicate note(s)", "success"));
    expect(postAction).toHaveBeenCalledWith("/api/memory/tidy", { dry_run: "true" });
    expect(postAction).toHaveBeenCalledWith("/api/memory/tidy", { dry_run: "false" });
  });

  it("does not tidy when the dry run finds nothing", async () => {
    postAction.mockResolvedValueOnce({ collapsed: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Tidy/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Nothing to tidy — no duplicate distilled notes", "success"));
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

    fireEvent.click(screen.getByRole("button", { name: /Tidy/ }));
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

    fireEvent.click(screen.getByRole("button", { name: /Clean/ }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Clean low-value memories?",
        message:
          "2 records look like logs, transient notes, or low-value automatic memories. They will be permanently deleted because log output is not memory.",
        confirmLabel: "Delete",
      }),
    );
    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/memory/clean", { dry_run: "false" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Deleted 2 low-value record(s)", "success"));
    expect(postAction).toHaveBeenCalledWith("/api/memory/clean", { dry_run: "true" });
    expect(postAction).toHaveBeenCalledWith("/api/memory/clean", { dry_run: "false" });
  });

  it("does not clean when the dry run finds nothing", async () => {
    postAction.mockResolvedValueOnce({ rejected: 0, scanned: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Clean/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Nothing to clean — no low-value active memories found", "success"));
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

    fireEvent.click(screen.getByRole("button", { name: /Prune/ }));
    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith({
        title: "Prune old deleted memories?",
        message:
          "1 forgotten/superseded record older than 30 days will be permanently removed. Active memories are never touched.",
        confirmLabel: "Prune",
        danger: true,
      }),
    );
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/memory/prune", {
        older_than_days: "30",
        dry_run: "false",
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Pruned 1 record(s)", "success"));
    expect(postAction).toHaveBeenCalledWith("/api/memory/prune", { older_than_days: "30", dry_run: "true" });
    expect(postAction).toHaveBeenCalledWith("/api/memory/prune", { older_than_days: "30", dry_run: "false" });
  });

  it("does not prune when the dry run finds nothing", async () => {
    postAction.mockResolvedValueOnce({ prunable: 0 });
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Prune/ }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        "Nothing to prune — no soft-deleted records older than 30 days",
        "success",
      ),
    );
    expect(confirm).not.toHaveBeenCalled();
  });

  it("reports a failed tidy as '<op> failed: <reason>'", async () => {
    postAction.mockRejectedValueOnce(new Error("nope"));
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Tidy/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("tidy failed: nope", "error"));
  });
});

// ───────────────────────────── the shared dialogs ─────────────────────────────

describe("MemoryV2 — the shared write dialogs", () => {
  it("closes the teach dialog through its close button without posting", async () => {
    render(<MemoryV2 />);
    await screen.findByText("alpha");

    fireEvent.click(screen.getByRole("button", { name: /Teach/ }));
    const dialog = await screen.findByRole("dialog", { name: "Teach memory" });
    expect(within(dialog).getByText(/content-addressed/)).toBeTruthy();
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
    const dialog = await screen.findByRole("dialog", { name: "Teach memory" });
    const submit = within(dialog).getByRole("button", { name: /Remember it/ }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("Memory content"), { target: { value: "UTC+3" } });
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
    const dialog = await screen.findByRole("dialog", { name: "Revise alpha" });
    expect((within(dialog).getByLabelText("Revise memory subject") as HTMLInputElement).value).toBe("alpha");
    expect((within(dialog).getByLabelText("Revise memory content") as HTMLTextAreaElement).value).toBe("first fact");
    expect(within(dialog).getByText("90%")).toBeTruthy();
    // The audit promise is stated twice on purpose: the dialog's description
    // and the form's footnote. Pinning both keeps either from drifting.
    expect(
      within(dialog).getAllByText(
        "A revision writes a replacement record and keeps the previous version for audit.",
      ),
    ).toHaveLength(2);

    const content = within(dialog).getByLabelText("Revise memory content");
    fireEvent.change(content, { target: { value: "   " } });
    expect((within(dialog).getByRole("button", { name: /Save revision/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("names the revise dialog after 'memory' when the record has no subject", async () => {
    render(
      <ReviseFactDialog
        record={{ id: "mem-1", content: "bare" }}
        onOpenChange={() => {}}
        onRevised={() => {}}
        onError={() => {}}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Revise memory" });
    expect((within(dialog).getByLabelText("Revise memory content") as HTMLTextAreaElement).value).toBe("bare");
  });
});

// ───────────────────────────── the write history ─────────────────────────────

describe("MemoryV2 — write history", () => {
  it("lists the write log, counts it, and pages it with the cursor", async () => {
    mockAPI({
      records: RECORDS,
      total: 3,
      logOps: OPS,
      log_cursor: "50:1",
      nextLogOps: [{ seq: 2, op: "forget", record_id: "m-9", agent: "operator", summary: "forgot one" }],
    });
    render(<MemoryV2 />);
    await screen.findByText(/Write history/);

    expect(await screen.findByText("(1)")).toBeTruthy();
    const rows = screen.getByRole("list", { name: "Write history entries" });
    const first = within(rows).getAllByRole("listitem");
    expect(first).toHaveLength(1);
    expect(first[0].textContent).toContain("write");
    expect(first[0].textContent).toContain("m-1");
    expect(first[0].textContent).toContain("operator");
    expect(first[0].textContent).toContain("added a fact");

    fireEvent.click(screen.getByRole("button", { name: "Load 50 more" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/memory_log", { limit: "50", cursor: "50:1" }));
    await waitFor(() => expect(within(rows).getAllByRole("listitem")).toHaveLength(2));
    expect(screen.getByText("— end of write history —")).toBeTruthy();
  });

  it("shows 'no entries yet' when the log is empty and drained", async () => {
    mockAPI({ records: RECORDS, total: 3, logOps: [] });
    render(<MemoryV2 />);
    await screen.findByText(/Write history/);
    expect(screen.getByText("no entries yet")).toBeTruthy();
  });

  it("says so when the loaded log page is empty but older entries exist", async () => {
    mockAPI({ records: RECORDS, total: 3, logOps: [], log_cursor: "50:1" });
    render(<MemoryV2 />);
    await screen.findByText(/Write history/);
    expect(await screen.findByText("nothing in the loaded pages — load more to search further back")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 50 more" })).toBeTruthy();
  });

  it("reports a failed write-log load-more in the footer", async () => {
    mockAPI({ records: RECORDS, total: 3, logOps: OPS, log_cursor: "50:1", nextLogError: "log down" });
    render(<MemoryV2 />);
    await screen.findByText("(1)");

    fireEvent.click(screen.getByRole("button", { name: "Load 50 more" }));
    expect(await screen.findByText(/couldn't load more: log down/)).toBeTruthy();
  });

  it("hides the write history on a brand-new brain", async () => {
    mockAPI({ records: [], total: 0, audit: null, logOps: OPS });
    render(<MemoryV2 />);
    await screen.findByText("No memories yet");
    expect(screen.queryByText(/Write history/)).toBeNull();
  });
});

// ─────────────── one copy of the rules, one copy of the dialogs ───────────────

describe("the Memory row and the legacy page share one copy of the rules", () => {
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

  it("has the legacy page read the shared rules and open the shared dialogs", () => {
    const page = readFileSync("src/features/memory/components/page.tsx", "utf8");
    expect(page).toContain('from "@/lib/memory"');
    expect(page).toContain('from "@/components/v2/knowledge/memory-dialogs"');
    expect(page).toContain("TeachFactDialog");
    expect(page).toContain("ReviseFactDialog");
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toContain("MemoryModal");
    expect(page).not.toContain("MemoryFormBlock");
    expect(page).not.toMatch(/function (parseMemoryJSON|TeachFactForm|ReviseFactForm|MemoryTypePicker)\b/);
    expect(page).not.toContain("MEM_TYPES");
    expect(page).not.toMatch(/const (PROFILE_PREFIX|MEM_PAGE_SIZE|PRUNE_DAYS)\b/);
  });

  it("has the legacy barrel re-export the shared rules and the two forms", () => {
    const barrel = readFileSync("src/features/memory/components/Memory.tsx", "utf8");
    expect(barrel).toContain('from "@/lib/memory"');
    expect(barrel).toContain('from "@/components/v2/knowledge/memory-dialogs"');
    expect(barrel).toContain('export { Memory } from "./page"');
    expect(barrel).toContain("parseMemoryJSON");
    expect(barrel).toContain("TeachFactForm");
    expect(barrel).toContain("ReviseFactForm");
  });

  it("wires MemoryV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/memory")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/memory"\)\.then\(\(m\) => \(\{ default: m\.MemoryV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "memory" \? \(\s*<MemoryV2 \/>\s*\) :/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/memory/components/Memory")');
  });

  it("paid the hand-rolled dialog debt on the ds.v2 ledger and kept the payload pin", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).not.toContain('"features/memory/components/page.tsx": 1');
    expect(ds).toContain("V2-3f-5");

    const pins = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(pins).toContain("// @pin lib/knowledge.ts:MemoryEvent | MemoryListResponseRecordsItem");
  });

  it("makes the search haystack drop absent fields so 'undefined' never matches", () => {
    const bare: MemRecord = { id: "b", content: "plain" };
    expect(memoryVisibleRecords([bare], "undefined", null)).toEqual([]);
    expect(memoryVisibleRecords([bare], "plain", null)).toEqual([bare]);
  });
});
