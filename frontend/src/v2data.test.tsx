// @vitest-environment jsdom
// The V2 Data Lake row — Knowledge › Data & Files › `data` — and the shared
// record editor the legacy page opens too.
//
// WHAT THIS FILE IS
//
// V2-3f-3 is the third slice of Knowledge: it moves the Data Lake surface onto
// the V2 layer (`components/v2/knowledge/data.tsx`), moves its rules and wire
// views UP into `lib/data.ts` (R2: the V2 layer may not import a feature), and
// writes the one write form ONCE as a Radix dialog
// (`components/v2/knowledge/data-dialogs.tsx`) that BOTH shells open — the
// legacy page keeps no hand-rolled modal of its own.
//
// So this file pins:
//
//   - the V2 surface: what it reads, what it draws, what it POSTs, and every
//     state a failed, empty or windowed read lands on;
//   - the seven bespoke views and the inferred default table;
//   - the shared record editor: its fields, its coercion and its payloads;
//   - the wiring: `App.tsx` renders DataV2 under `?v2=1`, the legacy shell
//     still imports the legacy page, and the legacy page reads the shared
//     rules and opens the shared dialog.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, postAction, toast, confirm } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

import { DataV2 } from "@/components/v2/knowledge/data";
import {
  dataDeleteConfirm,
  dataRecordAttribution,
  dataRecordEditTitle,
  fmtMoney,
} from "@/lib/data";

// ───────────────────────────── the fixtures ─────────────────────────────

const NOTES_FIELDS = [
  { name: "title", type: "text", label: "title" },
  { name: "body", type: "text", label: "body" },
];

const NOTES: Record<string, unknown> = {
  name: "notes",
  title: "Notes",
  view: "table",
  desc: "Scratch notes",
  fields: NOTES_FIELDS,
  builtin: true,
  count: 3,
};

const RECORDS = [
  { id: "r1", fields: { title: "Ops note", body: "disk" }, created_by: "ops:corr-1", created_ms: 1000 },
  {
    id: "r2",
    fields: { title: "Research note", body: "paper" },
    created_by: "researcher:corr-2",
    updated_by: "ops:corr-3",
    updated_ms: 2000,
  },
  { id: "r3", fields: { title: "Planner note", body: "roadmap" }, created_by: "planner" },
];

const NOTES_TABLE = "Records in Notes";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Install a collections/records pair on the getJSON mock. */
function serve(cols: unknown[], records: unknown[]) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/data/collections") return Promise.resolve({ collections: cols });
    if (path === "/api/data/records") return Promise.resolve({ records });
    return Promise.resolve({});
  });
}

function rail() {
  return screen.getByRole("complementary", { name: "Collections" });
}

function tileText(label: string) {
  const el = screen.getByText(label);
  return el.parentElement?.parentElement?.textContent ?? "";
}

/** The list rows of the records panel (the collection rail's own <li> excluded). */
function panelItems() {
  const r = rail();
  return screen.getAllByRole("listitem").filter((li) => !r.contains(li));
}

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

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  getJSON.mockReset();
  serve([NOTES], RECORDS);
  postJSON.mockReset();
  postJSON.mockResolvedValue({ record: { id: "r-new" } });
  postAction.mockReset();
  postAction.mockResolvedValue({ ok: true });
  toast.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
});

// ───────────────────────────── the page ─────────────────────────────

describe("DataV2 — the collections and the records panel", () => {
  it("draws the page, the collection rail, the header and the records table", async () => {
    render(<DataV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "Data Lake" })).toBeTruthy();
    expect(screen.getByText("The structured collections agents build and fill")).toBeTruthy();

    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    expect(within(rail()).getByText("Notes")).toBeTruthy();
    expect(within(rail()).getByText("3")).toBeTruthy();
    expect(within(rail()).getByText("Notes").closest("button")?.getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("Scratch notes")).toBeTruthy();

    expect(getJSON).toHaveBeenCalledWith("/api/data/collections");
    expect(getJSON).toHaveBeenCalledWith("/api/data/records", { collection: "notes", limit: "500" });

    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(4); // header + 3 records
    expect(
      within(rows[1])
        .getAllByRole("cell")
        .slice(0, 2)
        .map((c) => c.textContent),
    ).toEqual(["Ops note", "disk"]);
    expect(within(rows[3]).getByText("Planner note")).toBeTruthy();
  });

  it("picks the first collection automatically and switches collections from the rail", async () => {
    const second = { ...NOTES, name: "logs", title: "Logs", count: 1, desc: "Daily log" };
    serve([NOTES, second], [
      { id: "r1", fields: { title: "Ops note", body: "disk" } },
      { id: "l1", fields: { title: "Log entry", body: "today" } },
    ]);
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    fireEvent.click(within(rail()).getByText("Logs").closest("button")!);
    await screen.findByRole("table", { name: "Records in Logs" });
    expect(getJSON).toHaveBeenCalledWith("/api/data/records", { collection: "logs", limit: "500" });
    expect(screen.getByText("Daily log")).toBeTruthy();
    expect(within(rail()).getByText("Logs").closest("button")?.getAttribute("aria-current")).toBe("true");
    expect(within(rail()).getByText("Notes").closest("button")?.getAttribute("aria-current")).toBeNull();
  });

  it("shows LoadingState until the first collections read settles and disables Reload meanwhile", async () => {
    const d = deferred<{ collections: unknown[] }>();
    getJSON.mockReturnValueOnce(d.promise);
    render(<DataV2 />);

    expect(screen.getByText("Loading collections…")).toBeTruthy();
    const reload = screen.getByRole("button", { name: "Reload collections" }) as HTMLButtonElement;
    expect(reload.disabled).toBe(true);

    await act(async () => {
      d.resolve({ collections: [NOTES] });
    });
    await screen.findByRole("table", { name: NOTES_TABLE });
    expect(screen.queryByText("Loading collections…")).toBeNull();
    expect((screen.getByRole("button", { name: "Reload collections" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows ErrorState with a retry when the collections read fails, and retries from Try again", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/data/collections") {
        if (fail) {
          fail = false;
          return Promise.reject(new Error("daemon down"));
        }
        return Promise.resolve({ collections: [NOTES] });
      }
      return Promise.resolve({ records: RECORDS });
    });
    render(<DataV2 />);

    expect(await screen.findByText("The data lake could not be read")).toBeTruthy();
    expect(screen.getByText("daemon down")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: NOTES_TABLE })).toBeTruthy();
  });

  it("shows ErrorState with a retry when the records read fails, and retries from Try again", async () => {
    let fail = true;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES] });
      if (path === "/api/data/records") {
        if (fail) {
          fail = false;
          return Promise.reject(new Error("records down"));
        }
        return Promise.resolve({ records: RECORDS });
      }
      return Promise.resolve({});
    });
    render(<DataV2 />);

    expect(await screen.findByText("The records could not be read")).toBeTruthy();
    expect(screen.getByText("records down")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: NOTES_TABLE })).toBeTruthy();
  });

  it("shows LoadingState while records arrive for the active collection", async () => {
    const d = deferred<{ records: unknown[] }>();
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES] });
      return d.promise;
    });
    render(<DataV2 />);

    expect(await screen.findByText("Loading records…")).toBeTruthy();
    await act(async () => {
      d.resolve({ records: RECORDS });
    });
    expect(await screen.findByRole("table", { name: NOTES_TABLE })).toBeTruthy();
  });

  it("reports a failed refresh beside the loaded collections and retries it", async () => {
    let fail = false;
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/data/collections") {
        if (fail) {
          fail = false;
          return Promise.reject(new Error("refresh down"));
        }
        return Promise.resolve({ collections: [NOTES] });
      }
      return Promise.resolve({ records: RECORDS });
    });
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    fail = true;
    fireEvent.click(screen.getByRole("button", { name: "Reload collections" }));
    expect(await screen.findByText("The collections could not be refreshed")).toBeTruthy();
    expect(screen.getByText("refresh down")).toBeTruthy();
    // the table stays under the error
    expect(screen.getByRole("table", { name: NOTES_TABLE })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("The collections could not be refreshed")).toBeNull());
  });

  it("shows the No collections empty state when the list is empty", async () => {
    serve([], []);
    render(<DataV2 />);

    expect(await screen.findByText("No collections")).toBeTruthy();
    expect(
      screen.getByText("Built-in collections seed at startup; agents can create more with the db tool."),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /add/i })).toBeNull();
  });

  it("shows the No records yet empty state for a collection with no rows", async () => {
    serve([NOTES], []);
    render(<DataV2 />);

    expect(await screen.findByText("No records yet")).toBeTruthy();
    expect(
      screen.getByText('Add one by hand, or ask an agent to fill "notes" with the db tool.'),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("button", { name: /add/i })).toBeTruthy();
  });

  it("shows the No records for this writer empty state when the writer filter hides every row", async () => {
    let query = "";
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES] });
      if (path === "/api/data/records") {
        query = params?.search ?? "";
        if (query) {
          return Promise.resolve({
            records: [{ id: "r2", fields: { title: "Paper", body: "x" }, created_by: "researcher:corr-2" }],
          });
        }
        return Promise.resolve({
          records: [
            { id: "r1", fields: { title: "Ops note", body: "disk" }, created_by: "ops:corr-1" },
            { id: "r2", fields: { title: "Paper", body: "x" }, created_by: "researcher:corr-2" },
          ],
        });
      }
      return Promise.resolve({});
    });
    render(<DataV2 />);
    await screen.findByText("Ops note");

    const chips = screen.getByRole("group", { name: "Filter records by agent" });
    fireEvent.click(within(chips).getByRole("button", { name: "ops" }));
    expect(screen.queryByText("Paper")).toBeNull();

    fireEvent.change(screen.getByLabelText("Search records"), { target: { value: "paper" } });
    await waitFor(() => expect(query).toBe("paper"), { timeout: 1500 });
    expect(await screen.findByText("No records for this writer")).toBeTruthy();
    expect(screen.getByText("Clear the writer filter or pick another agent.")).toBeTruthy();
  });
});

// ──────────────────────── search, writer filter, table ────────────────────────

describe("DataV2 — search, the writer filter and the default table", () => {
  it("debounces search and sends the trimmed query, then clears it when blank", async () => {
    const calls: (Record<string, string> | undefined)[] = [];
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES] });
      calls.push(params);
      return Promise.resolve({ records: RECORDS });
    });
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    const input = screen.getByLabelText("Search records");
    fireEvent.change(input, { target: { value: "  disk  " } });
    // not fired synchronously: the debounce owns the request
    expect(calls.some((p) => p?.search === "disk")).toBe(false);
    await waitFor(
      () =>
        expect(calls.some((p) => p?.collection === "notes" && p?.limit === "500" && p?.search === "disk")).toBe(true),
      { timeout: 1500 },
    );

    fireEvent.change(input, { target: { value: "   " } });
    await waitFor(
      () => expect(calls.some((p) => p?.collection === "notes" && p && !("search" in p))).toBe(true),
      { timeout: 1500 },
    );
  });

  it("filters the visible rows through the writer FilterChips and back to all writers", async () => {
    render(<DataV2 />);
    await screen.findByText("Ops note");

    const chips = screen.getByRole("group", { name: "Filter records by agent" });
    expect(within(chips).getByRole("button", { name: "All writers" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(chips).getByRole("button", { name: "ops" }));
    expect(screen.getByText("Ops note")).toBeTruthy();
    expect(screen.getByText("Research note")).toBeTruthy();
    expect(screen.queryByText("Planner note")).toBeNull();
    expect(within(chips).getByRole("button", { name: "ops" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(chips).getByRole("button", { name: "All writers" }));
    expect(screen.getByText("Planner note")).toBeTruthy();
  });

  it("omits the writer FilterChips group when no record names a writer", async () => {
    serve([NOTES], [{ id: "r1", fields: { title: "Orphan", body: "" } }]);
    render(<DataV2 />);
    await screen.findByText("Orphan");
    expect(screen.queryByRole("group", { name: "Filter records by agent" })).toBeNull();
  });

  it("infers table columns from the record keys when the schema declares none", async () => {
    serve(
      [{ name: "log", title: "Log", view: "table", desc: "", fields: null, builtin: false, count: 2 }],
      [
        {
          id: "l1",
          fields: { date: "2026-09-01", note: "seed", tags: ["a", "b"], meta: { k: 1 }, ok: true },
        },
        { id: "l2", fields: { date: "2026-09-02", note: "more", ok: false } },
      ],
    );
    render(<DataV2 />);

    const table = await screen.findByRole("table", { name: "Records in Log" });
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual(["date", "note", "tags", "meta", "ok", "Actions"]);

    const rows = within(table).getAllByRole("row");
    const cells = within(rows[1])
      .getAllByRole("cell")
      .map((c) => c.textContent);
    expect(cells.slice(0, 5)).toEqual(["2026-09-01", "seed", "a, b", '{"k":1}', "✓"]);
    expect(within(rows[2]).getByText("✗")).toBeTruthy();
  });

  it("prints the writer badge with attribution and the detailed edit tooltip", async () => {
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    const researchRow = rows[2];

    const badge = within(researchRow).getByText("ops:corr-3");
    expect(badge.getAttribute("title")).toBe(dataRecordAttribution(RECORDS[1]));
    const edit = within(researchRow).getByRole("button", { name: "edit record" });
    expect(edit.getAttribute("title")).toBe(dataRecordEditTitle(RECORDS[1]));
  });
});

// ───────────────────────────── the record dialog ─────────────────────────────

describe("DataV2 — the shared record dialog", () => {
  it("opens the Add dialog with the collection title, fields and view description", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    const dialog = await screen.findByRole("dialog", { name: "Add Notes record" });
    expect(within(dialog).getByText("table · 2 fields")).toBeTruthy();
    expect(within(dialog).getByLabelText(/^title/)).toBeTruthy();
    expect(within(dialog).getByLabelText(/^body/)).toBeTruthy();
  });

  it("inserts a new record through the dialog and toasts record added", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    const dialog = await screen.findByRole("dialog", { name: "Add Notes record" });
    fireEvent.change(within(dialog).getByLabelText(/^title/), { target: { value: "New note" } });
    fireEvent.change(within(dialog).getByLabelText(/^body/), { target: { value: "ship it" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /add/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/insert", {
        collection: "notes",
        record: { title: "New note", body: "ship it" },
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("record added", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON.mock.calls.filter((c) => c[0] === "/api/data/records").length).toBeGreaterThan(1);
  });

  it("edits a record, prefills its values and posts the update", async () => {
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: "edit record" }));

    const dialog = await screen.findByRole("dialog", { name: "Edit Notes record" });
    expect(within(dialog).getByText("table · 2 fields · id r1")).toBeTruthy();
    expect((within(dialog).getByLabelText(/^title/) as HTMLInputElement).value).toBe("Ops note");
    expect((within(dialog).getByLabelText(/^body/) as HTMLInputElement).value).toBe("disk");

    fireEvent.change(within(dialog).getByLabelText(/^title/), { target: { value: "Changed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "notes",
        id: "r1",
        record: { title: "Changed", body: "disk" },
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("record updated", "success"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("coerces every declared field type on submit, canonicalizing dates at the source", async () => {
    serve(
      [
        {
          name: "log",
          title: "Log",
          view: "table",
          fields: [
            { name: "date", type: "date", label: "date" },
            { name: "amount", type: "money", label: "amount" },
            { name: "count", type: "number", label: "count" },
            { name: "done", type: "bool", label: "done" },
            { name: "tags", type: "tags", label: "tags" },
            { name: "note", type: "note", label: "note" },
          ],
          builtin: false,
          count: 0,
        },
      ],
      [],
    );
    render(<DataV2 />);
    await screen.findByText("No records yet");
    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    const dialog = await screen.findByRole("dialog", { name: "Add Log record" });

    fireEvent.change(within(dialog).getByLabelText(/^date/), { target: { value: "2026-9-5" } });
    fireEvent.change(within(dialog).getByLabelText(/^amount/), { target: { value: "12.50" } });
    fireEvent.change(within(dialog).getByLabelText(/^count/), { target: { value: "3" } });
    fireEvent.change(within(dialog).getByLabelText(/^done/), { target: { value: "yes" } });
    expect(within(dialog).getByLabelText(/^done/).getAttribute("placeholder")).toBe("true / false");
    expect(within(dialog).getByLabelText(/^tags/).getAttribute("placeholder")).toBe("comma,separated");
    fireEvent.change(within(dialog).getByLabelText(/^tags/), { target: { value: " a, b ,, c " } });
    const noteField = within(dialog).getByLabelText(/^note/);
    expect(noteField.tagName).toBe("TEXTAREA");
    fireEvent.change(noteField, { target: { value: "  hi  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: /add/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/insert", {
        collection: "log",
        record: {
          date: "2026-09-05",
          amount: 12.5,
          count: 3,
          done: true,
          tags: ["a", "b", "c"],
          note: "hi",
        },
      }),
    );
  });

  it("infers the dialog fields from the record's keys when the schema has none", async () => {
    serve(
      [{ name: "log", title: "Log", view: "table", fields: null, builtin: false, count: 1 }],
      [{ id: "l1", fields: { date: "2026-09-01", note: "seed" } }],
    );
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: "Records in Log" });
    fireEvent.click(within(within(table).getAllByRole("row")[1]).getByRole("button", { name: "edit record" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Log record" });
    expect(within(dialog).getByLabelText("date")).toBeTruthy();
    expect(within(dialog).getByLabelText("note")).toBeTruthy();
  });

  it("closes on Cancel without posting, and on the built-in Close button", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });
    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    let dialog = await screen.findByRole("dialog", { name: "Add Notes record" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    dialog = await screen.findByRole("dialog", { name: "Add Notes record" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the dialog open and toasts the error when a save fails", async () => {
    postJSON.mockRejectedValueOnce(new Error("conflict"));
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });
    fireEvent.click(screen.getByRole("button", { name: /add/i }));
    const dialog = await screen.findByRole("dialog", { name: "Add Notes record" });
    fireEvent.click(within(dialog).getByRole("button", { name: /add/i }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("conflict", "error"));
    expect(screen.getByRole("dialog", { name: "Add Notes record" })).toBeTruthy();
  });
});

// ───────────────────────────── delete ─────────────────────────────

describe("DataV2 — deleting a record", () => {
  it("asks the shared confirmation, deletes on confirm and toasts record deleted", async () => {
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: "delete record" }));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toEqual(dataDeleteConfirm(RECORDS[0]));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/data/delete", { collection: "notes", id: "r1" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("record deleted", "success"));
    expect(getJSON.mock.calls.filter((c) => c[0] === "/api/data/collections").length).toBeGreaterThan(1);
  });

  it("deletes nothing when the confirmation is declined", async () => {
    confirm.mockResolvedValueOnce(false);
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: "delete record" }));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(postAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("toasts the error and keeps the row when the delete fails", async () => {
    postAction.mockRejectedValueOnce(new Error("locked"));
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: "delete record" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("locked", "error"));
    expect(screen.getByText("Ops note")).toBeTruthy();
  });
});

// ───────────────────────────── bespoke views ─────────────────────────────

describe("DataV2 — the bespoke views", () => {
  it("draws the expense view: metrics, category bars and the recent list", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-06T12:00:00Z"));
    serve(
      [
        {
          name: "expenses",
          title: "Expenses",
          view: "expense",
          fields: [
            { name: "date", type: "date", label: "Date" },
            { name: "item", type: "text", label: "Item" },
            { name: "amount", type: "money", label: "Amount" },
            { name: "category", type: "text", label: "Category" },
          ],
          builtin: true,
          count: 3,
        },
      ],
      [
        { id: "a", fields: { date: "2026-09-05", item: "canon", amount: 10, category: "food" } },
        { id: "b", fields: { date: "2026-9-20", item: "noncanon", amount: 5, category: "food" } },
        { id: "c", fields: { date: "2026-8-15", item: "older", amount: 100, category: "travel" } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("canon");

    // EXACT, not `toContain`: "115,00" contains "15,00", so a substring check
    // lets the Total value satisfy the This-month tile (m156 escaped on it).
    expect(tileText("Total")).toBe("Total" + fmtMoney(115));
    expect(tileText("This month")).toBe("This month" + fmtMoney(15));
    expect(tileText("Records")).toBe("Records3");

    const cats = screen.getByRole("region", { name: "Expenses by category" });
    const catItems = within(cats).getAllByRole("listitem");
    expect(catItems.map((li) => li.textContent)).toEqual([
      `travel${fmtMoney(100)}`,
      `food${fmtMoney(15)}`,
    ]);

    const noncanon = screen.getByText("noncanon");
    const canon = screen.getByText("canon");
    const older = screen.getByText("older");
    // newest day first: 2026-9-20, then 2026-09-05, then 2026-8-15
    expect(noncanon.compareDocumentPosition(canon) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(canon.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(noncanon.closest("li")!.textContent).toContain("food");
  });

  it("draws the tasks view, splits pending above done and toggles done via update", async () => {
    serve(
      [
        {
          name: "tasks",
          title: "Tasks",
          view: "tasks",
          fields: [
            { name: "title", type: "text", label: "Title" },
            { name: "done", type: "bool", label: "Done" },
            { name: "priority", type: "text", label: "Priority" },
            { name: "due", type: "date", label: "Due" },
          ],
          builtin: true,
          count: 3,
        },
      ],
      [
        { id: "t1", fields: { title: "Ship", done: false, priority: "high", due: "2026-10-01" } },
        { id: "t2", fields: { title: "Review", done: "no" } },
        { id: "t3", fields: { title: "Archive", done: "yes" } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("Ship");

    expect(screen.getByText("To do · 2")).toBeTruthy();
    expect(screen.getByText("Done · 1")).toBeTruthy();
    expect(panelItems()).toHaveLength(3);
    const ship = screen.getByText("Ship").closest("li")!;
    expect(within(ship).getByText("high")).toBeTruthy();
    expect(within(ship).getByText("2026-10-01")).toBeTruthy();
    expect(within(ship).getByRole("button", { name: "mark done" })).toBeTruthy();
    expect(within(screen.getByText("Archive").closest("li")!).getByRole("button", { name: "mark not done" })).toBeTruthy();

    fireEvent.click(within(ship).getByRole("button", { name: "mark done" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "tasks",
        id: "t1",
        record: { done: true },
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("record updated", "success"));

    const doneRow = screen.getByText("Archive").closest("li")!;
    fireEvent.click(within(doneRow).getByRole("button", { name: "mark not done" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "tasks",
        id: "t3",
        record: { done: false },
      }),
    );
  });

  it("draws the calendar view with Upcoming above Past, canonically dated", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-05T12:00:00Z"));
    serve(
      [
        {
          name: "calendar",
          title: "Calendar",
          view: "calendar",
          fields: [
            { name: "date", type: "date", label: "Date" },
            { name: "title", type: "text", label: "Title" },
            { name: "time", type: "text", label: "Time" },
            { name: "location", type: "text", label: "Location" },
          ],
          builtin: true,
          count: 4,
        },
      ],
      [
        { id: "p", fields: { date: "2026-9-20", title: "past-sep", time: "09:00", location: "Room A" } },
        { id: "u", fields: { date: "2026-10-20", title: "future-oct" } },
        { id: "t", fields: { date: "2026-10-05", title: "today-oct" } },
        { id: "g", fields: { date: "xyz", title: "garbage-date" } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("past-sep");

    expect(screen.getByText("Upcoming · 2")).toBeTruthy();
    expect(screen.getByText("Past · 2")).toBeTruthy();
    const today = screen.getByText("today-oct");
    const future = screen.getByText("future-oct");
    expect(today.compareDocumentPosition(future) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const past = screen.getByText("past-sep").closest("li")!;
    // the day plate prints the stored spelling's tail, not a rewritten date
    expect(within(past).getByText("9-20")).toBeTruthy();
    expect(within(past).getByText("09:00")).toBeTruthy();
    expect(within(past).getByText("· Room A")).toBeTruthy();
    // garbage date keys to "" and lands in Past, not Upcoming
    expect(screen.getByText("garbage-date").closest("ul")!.textContent).not.toContain("today-oct");
  });

  it("draws the habits view ordered by streak", async () => {
    serve(
      [
        {
          name: "habits",
          title: "Habits",
          view: "habits",
          fields: [
            { name: "name", type: "text", label: "Name" },
            { name: "streak", type: "number", label: "Streak" },
            { name: "cadence", type: "text", label: "Cadence" },
            { name: "last", type: "date", label: "Last" },
          ],
          builtin: true,
          count: 3,
        },
      ],
      [
        { id: "a", fields: { name: "Small", streak: 3, cadence: "daily", last: "2026-09-01" } },
        { id: "b", fields: { name: "Big", streak: 12, cadence: "weekly", last: "2026-09-02" } },
        { id: "c", fields: { name: "Zero", streak: 0 } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("Big");

    const big = screen.getByText("Big");
    const small = screen.getByText("Small");
    expect(big.compareDocumentPosition(small) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const card = big.closest<HTMLElement>("div.rounded-control")!;
    expect(within(card).getByText("12")).toBeTruthy();
    expect(within(card).getByText("day streak")).toBeTruthy();
    expect(within(card).getByText("weekly")).toBeTruthy();
    expect(within(card).getByText("· last 2026-09-02")).toBeTruthy();
  });

  it("draws the notes view with cards, untitled fallback and tags", async () => {
    serve(
      [
        {
          name: "notes",
          title: "Notes",
          view: "notes",
          fields: [
            { name: "title", type: "text", label: "Title" },
            { name: "body", type: "note", label: "Body" },
            { name: "tags", type: "tags", label: "Tags" },
          ],
          builtin: true,
          count: 2,
        },
      ],
      [
        { id: "n1", fields: { title: "Idea", body: "line one", tags: ["a", "b"] } },
        { id: "n2", fields: { body: "no title", tags: "c, d" } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("Idea");

    expect(screen.getByText("line one")).toBeTruthy();
    expect(screen.getByText("untitled")).toBeTruthy();
    expect(screen.getByText("no title")).toBeTruthy();
    for (const tag of ["a", "b", "c", "d"]) expect(screen.getByText(tag)).toBeTruthy();
  });

  it("draws the bookmarks view with safe links only and blocks non-navigable urls", async () => {
    serve(
      [
        {
          name: "bookmarks",
          title: "Bookmarks",
          view: "bookmarks",
          fields: [
            { name: "title", type: "text", label: "Title" },
            { name: "url", type: "text", label: "URL" },
            { name: "tags", type: "tags", label: "Tags" },
          ],
          builtin: true,
          count: 2,
        },
      ],
      [
        { id: "b1", fields: { title: "Safe", url: "https://example.com", tags: ["ref"] } },
        { id: "b2", fields: { title: "Unsafe", url: "javascript:alert(1)" } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("Safe");

    const link = screen.getByRole("link", { name: /example\.com/ });
    expect(link.getAttribute("href")).toBe("https://example.com");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(screen.getByText("ref")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /javascript/i })).toBeNull();
    expect(screen.getByTitle("blocked non-navigable URL")).toBeTruthy();
  });

  it("draws the contacts view ordered by name with mailto and phone", async () => {
    serve(
      [
        {
          name: "contacts",
          title: "Contacts",
          view: "contacts",
          fields: [
            { name: "name", type: "text", label: "Name" },
            { name: "company", type: "text", label: "Company" },
            { name: "email", type: "text", label: "Email" },
            { name: "phone", type: "text", label: "Phone" },
          ],
          builtin: true,
          count: 2,
        },
      ],
      [
        { id: "c2", fields: { name: "Zed", company: "Zedco", email: "zed@example.com", phone: "555-2" } },
        { id: "c1", fields: { name: "Ada", company: "Analytical", email: "ada@example.com", phone: "555-1" } },
      ],
    );
    render(<DataV2 />);
    await screen.findByText("Ada");

    const ada = screen.getByText("Ada");
    const zed = screen.getByText("Zed");
    expect(ada.compareDocumentPosition(zed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const card = ada.closest<HTMLElement>("div.rounded-control")!;
    expect(within(card).getByText("Analytical")).toBeTruthy();
    const mail = within(card).getByRole("link", { name: /ada@example\.com/ });
    expect(mail.getAttribute("href")).toBe("mailto:ada@example.com");
    expect(within(card).getByText("555-1")).toBeTruthy();
  });
});

// ───────────────────────────── the windows ─────────────────────────────

describe("DataV2 — the 60-row window", () => {
  const MANY = Array.from({ length: 61 }, (_, i) => ({
    id: `r${i}`,
    fields: { title: `Note ${i}`, body: "body" },
    created_by: "notes:corr-1",
  }));

  const MANY_COLLECTION = {
    name: "many",
    title: "Many",
    view: "table",
    fields: [
      { name: "title", type: "text", label: "title" },
      { name: "body", type: "text", label: "body" },
    ],
    builtin: true,
    count: 61,
  };

  it("windows the table at 60 rows, grows on request and marks the end", async () => {
    serve([MANY_COLLECTION], MANY);
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: "Records in Many" });
    expect(within(table).getAllByRole("row")).toHaveLength(61); // header + 60

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more records" }));
    expect(within(screen.getByRole("table", { name: "Records in Many" })).getAllByRole("row")).toHaveLength(62);
    expect(screen.getByText("— end of records —")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load 1 more records" })).toBeNull();
  });

  it("restarts the window from the top when the search query changes", async () => {
    serve([MANY_COLLECTION], MANY);
    render(<DataV2 />);
    await screen.findByRole("table", { name: "Records in Many" });

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more records" }));
    expect(screen.getByText("— end of records —")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Search records"), { target: { value: "Note" } });
    await waitFor(
      () =>
        expect(
          within(screen.getByRole("table", { name: "Records in Many" })).getAllByRole("row"),
        ).toHaveLength(61),
      { timeout: 1500 },
    );
    expect(screen.getByRole("button", { name: "Load 1 more records" })).toBeTruthy();
    expect(screen.queryByText("— end of records —")).toBeNull();
  });

  it("restarts the window when the writer filter changes", async () => {
    serve([MANY_COLLECTION], MANY);
    render(<DataV2 />);
    await screen.findByRole("table", { name: "Records in Many" });

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more records" }));
    expect(screen.getByText("— end of records —")).toBeTruthy();

    const chips = screen.getByRole("group", { name: "Filter records by agent" });
    fireEvent.click(within(chips).getByRole("button", { name: "notes" }));
    expect(
      within(screen.getByRole("table", { name: "Records in Many" })).getAllByRole("row"),
    ).toHaveLength(61);
    expect(screen.getByRole("button", { name: "Load 1 more records" })).toBeTruthy();
  });

  it("budgets the tasks view's pending and done sections inside one window", async () => {
    const tasksCollection = {
      name: "tasks",
      title: "Tasks",
      view: "tasks",
      fields: [
        { name: "title", type: "text", label: "Title" },
        { name: "done", type: "bool", label: "Done" },
      ],
      builtin: true,
      count: 70,
    };
    const records = [
      ...Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, fields: { title: `P${i}`, done: false } })),
      ...Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, fields: { title: `D${i}`, done: true } })),
    ];
    serve([tasksCollection], records);
    render(<DataV2 />);
    await screen.findByText("P0");

    expect(screen.getByText("To do · 40")).toBeTruthy();
    expect(screen.getByText("Done · 30")).toBeTruthy();
    expect(panelItems()).toHaveLength(60); // 40 pending + 20 done
    expect(screen.queryByText("D20")).toBeNull();
    expect(screen.getByText("D19")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Load 10 more records" }));
    expect(panelItems()).toHaveLength(70);
    expect(screen.getByText("D29")).toBeTruthy();
    expect(screen.getByText("— end of records —")).toBeTruthy();
  });

  it("renders no window footer when the list fits inside 60 rows", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });
    expect(screen.queryByRole("button", { name: /Load .* more records/ })).toBeNull();
    expect(screen.queryByText("— end of records —")).toBeNull();
  });
});

// ─────────────── one copy of the rules, one copy of the dialog ───────────────

describe("the Data row and the legacy page share one copy of the rules", () => {
  it("moved the date helpers to lib and the legacy page onto the shared rules and dialog", () => {
    expect(existsSync("src/lib/datalakedate.ts")).toBe(true);
    expect(existsSync("src/features/data/lib/datalakedate.ts")).toBe(false);
    const page = readFileSync("src/features/data/components/page.tsx", "utf8");
    expect(page).toContain('from "@/lib/data"');
    expect(page).toContain('from "@/components/v2/knowledge/data-dialogs"');
    expect(page).not.toMatch(/function RecordEditor\b/);
    expect(page).not.toContain('role="dialog"');
    expect(page).not.toContain('from "../lib/datalakedate"');
    expect(page).not.toMatch(/\b(localMonthKey|localDayKey|dayKey|monthKey|canonicalDate)\(/);
  });

  it("has the legacy barrel re-export the shared rules and dialog", () => {
    const barrel = readFileSync("src/features/data/components/Data.tsx", "utf8");
    expect(barrel).toContain('from "@/lib/data"');
    expect(barrel).toContain('from "@/components/v2/knowledge/data-dialogs"');
  });

  it("has the V2 surface and its dialog read lib/data.ts and never a feature", () => {
    for (const file of ["data", "data-dialogs"]) {
      const src = readFileSync(`src/components/v2/knowledge/${file}.tsx`, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/data"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} writes no hand-rolled dialog`).not.toMatch(/<[^>]*role="dialog"/);
    }
    const dialogs = readFileSync("src/components/v2/knowledge/data-dialogs.tsx", "utf8");
    expect(dialogs).toContain("DialogContent");
    expect(dialogs).not.toMatch(/function RecordEditor\b/);

    const data = readFileSync("src/components/v2/knowledge/data.tsx", "utf8");
    expect(data).toContain('from "./data-dialogs"');
  });

  it("keeps lib/data.ts free of feature and component imports", () => {
    const lib = readFileSync("src/lib/data.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    expect(lib).toContain('from "@/lib/datalakedate"');
  });

  it("wires DataV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/data")');
    // the default export the lazy chunk hands the shell must be DataV2 itself
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/data"\)\.then\(\(m\) => \(\{ default: m\.DataV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "data" \? \(\s*<DataV2 \/>\s*\) :/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/data/components/Data")');

    const pins = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(pins).toContain("// @pin lib/data.ts:Collection | DataCollectionsResponseCollectionsItem | pinned=fields | own=");
  });
});
