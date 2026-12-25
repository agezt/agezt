// @vitest-environment jsdom
// The Data Lake page: the shelf, the records of one collection in each of its shapes, the
// search and the author filter, the form, and what each says when a read fails.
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

import { DataV2 } from "@/components/v2/knowledge/data";
import {
  dataDeleteConfirm,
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

const heading = (name: string) => screen.getByRole("heading", { name }).closest("section")!;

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

    expect(screen.getByRole("heading", { level: 1, name: "Data" })).toBeTruthy();
    expect(screen.getByText("The lists your agents keep for you, such as expenses, contacts and tasks.")).toBeTruthy();

    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    expect(within(rail()).getByText("Notes")).toBeTruthy();
    expect(within(rail()).getByText("3")).toBeTruthy();
    expect(within(rail()).getByText("Notes").closest("button")?.getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("heading", { level: 2, name: "Notes" })).toBeTruthy();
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

    expect(screen.getByText("Loading lists…")).toBeTruthy();
    const reload = screen.getByRole("button", { name: "Reload collections" }) as HTMLButtonElement;
    expect(reload.disabled).toBe(true);

    await act(async () => {
      d.resolve({ collections: [NOTES] });
    });
    await screen.findByRole("table", { name: NOTES_TABLE });
    expect(screen.queryByText("Loading lists…")).toBeNull();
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

    expect(await screen.findByText("The lists could not be read")).toBeTruthy();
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

  it("never shows the records of one collection under another", async () => {
    const slow = deferred<{ records: unknown[] }>();
    const logs = { ...NOTES, name: "logs", title: "Logs", count: 1 };
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES, logs] });
      if (params?.collection === "notes") return slow.promise;
      return Promise.resolve({ records: [{ id: "l1", fields: { title: "Log entry", body: "today" } }] });
    });
    render(<DataV2 />);
    await screen.findByText("Loading records…");
    fireEvent.click(within(rail()).getByText("Logs").closest("button")!);
    expect(await screen.findByText("Log entry")).toBeTruthy();

    // the answer for the notes comes after the person has moved on
    await act(async () => slow.resolve({ records: RECORDS }));
    expect(screen.getByText("Log entry")).toBeTruthy();
    expect(screen.queryByText("Ops note")).toBeNull();
  });

  it("keeps the open collection when a write to the last one ends late", async () => {
    const saving = deferred<object>();
    postAction.mockReturnValue(saving.promise);
    const logs = { ...NOTES, name: "logs", title: "Logs", count: 1 };
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES, logs] });
      return Promise.resolve({
        records: params?.collection === "notes" ? RECORDS : [{ id: "l1", fields: { title: "Log entry" } }],
      });
    });
    render(<DataV2 />);
    await screen.findByText("Ops note");
    fireEvent.click(screen.getByRole("button", { name: "Delete Ops note" }));
    await waitFor(() => expect(postAction).toHaveBeenCalled());
    fireEvent.click(within(rail()).getByText("Logs").closest("button")!);
    await screen.findByText("Log entry");

    await act(async () => saving.resolve({}));
    expect(toast).toHaveBeenCalledWith("Deleted", "success");
    expect(screen.getByText("Log entry")).toBeTruthy();
    expect(screen.queryByText("Paper")).toBeNull();
  });

  it("starts another collection without the author filter of the last one", async () => {
    const logs = { ...NOTES, name: "logs", title: "Logs", count: 1 };
    getJSON.mockImplementation((path: string, params?: Record<string, string>) => {
      if (path === "/api/data/collections") return Promise.resolve({ collections: [NOTES, logs] });
      return Promise.resolve({
        records: params?.collection === "notes" ? RECORDS : [{ id: "l1", fields: { title: "Log entry" }, created_by: "planner" }],
      });
    });
    render(<DataV2 />);
    await screen.findByText("Ops note");
    fireEvent.click(within(screen.getByRole("group", { name: "Filter records by agent" })).getByRole("button", { name: "Ops" }));
    fireEvent.click(within(rail()).getByText("Logs").closest("button")!);
    expect(await screen.findByText("Log entry")).toBeTruthy();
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
    expect(await screen.findByText("The lists could not be read")).toBeTruthy();
    expect(screen.getByText("refresh down")).toBeTruthy();
    // the table stays under the error
    expect(screen.getByRole("table", { name: NOTES_TABLE })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText("The lists could not be read")).toBeNull());
  });

  it("says there are no lists when the list is empty", async () => {
    serve([], []);
    render(<DataV2 />);

    expect(await screen.findByText("No lists yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: /add/i })).toBeNull();
  });

  it("shows the No records yet empty state for a collection with no rows", async () => {
    serve([NOTES], []);
    render(<DataV2 />);

    expect(await screen.findByText("Nothing in this list yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add the first one" }));
    expect(await screen.findByRole("dialog", { name: "Add to Notes" })).toBeTruthy();
  });

  it("says that a search found nothing instead of calling the list empty", async () => {
    getJSON.mockImplementation((path: string, params?: Record<string, string>) =>
      Promise.resolve(path === "/api/data/collections" ? { collections: [NOTES] } : { records: params?.search ? [] : RECORDS }),
    );
    render(<DataV2 />);
    await screen.findByText("Ops note");
    fireEvent.change(screen.getByLabelText("Search Notes"), { target: { value: "zzz" } });
    expect(await screen.findByText("Nothing here matches “zzz”.", {}, { timeout: 1500 })).toBeTruthy();
    expect(screen.queryByText("Nothing in this list yet")).toBeNull();
    expect(screen.getByLabelText("Search Notes")).toBeTruthy();
  });

  it("says when nothing is from the chosen author, and shows everything again on request", async () => {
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
    fireEvent.click(within(chips).getByRole("button", { name: "Ops" }));
    expect(screen.queryByText("Paper")).toBeNull();

    fireEvent.change(screen.getByLabelText(/^Search /), { target: { value: "paper" } });
    await waitFor(() => expect(query).toBe("paper"), { timeout: 1500 });
    expect(await screen.findByText(/Nothing here is from ops\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(screen.getByText("Paper")).toBeTruthy();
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

    const input = screen.getByLabelText(/^Search /);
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

  it("filters the visible rows through the writer FilterChips and back to everyone", async () => {
    render(<DataV2 />);
    await screen.findByText("Ops note");

    const chips = screen.getByRole("group", { name: "Filter records by agent" });
    expect(within(chips).getByRole("button", { name: "From anyone" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(chips).getByRole("button", { name: "Ops" }));
    expect(screen.getByText("Ops note")).toBeTruthy();
    expect(screen.getByText("Research note")).toBeTruthy();
    expect(screen.queryByText("Planner note")).toBeNull();
    expect(within(chips).getByRole("button", { name: "Ops" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(within(chips).getByRole("button", { name: "From anyone" }));
    expect(screen.getByText("Planner note")).toBeTruthy();
  });

  it("offers no authors when there is only one, or none is named", async () => {
    serve([NOTES], [{ id: "r1", fields: { title: "Orphan", body: "" }, created_by: "ops" }]);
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
    expect(cells.slice(0, 5)).toEqual(["2026-09-01", "seed", "a, b", '{"k":1}', "Yes"]);
    expect(within(rows[2]).getByText("No")).toBeTruthy();
  });

  it("says who a record is from, by name, with the rest on hover", async () => {
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const cells = (i: number) => within(within(table).getAllByRole("row")[i]).getAllByRole("cell");
    expect(within(table).getByRole("columnheader", { name: "From" })).toBeTruthy();
    // the last one to touch it signs the row
    expect(cells(2)[2].textContent).toBe("ops");
    expect(cells(2)[2].querySelector("[title]")!.getAttribute("title")).toMatch(/^Added by Researcher\. Changed by ops, /);
  });
});

// ───────────────────────────── the record dialog ─────────────────────────────

describe("DataV2 — the shared record dialog", () => {
  it("opens the Add dialog with the collection title, and the fields of the collection", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Add to Notes" });
    expect(within(dialog).getByText("What you leave empty stays empty.")).toBeTruthy();
    expect(within(dialog).getByLabelText(/^title/i)).toBeTruthy();
    expect(within(dialog).getByLabelText(/^body/i)).toBeTruthy();
  });

  it("inserts a new record through the dialog and says it was added", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Add to Notes" });
    fireEvent.change(within(dialog).getByLabelText(/^title/i), { target: { value: "New note" } });
    fireEvent.change(within(dialog).getByLabelText(/^body/i), { target: { value: "ship it" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/insert", {
        collection: "notes",
        record: { title: "New note", body: "ship it" },
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Added", "success"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON.mock.calls.filter((c) => c[0] === "/api/data/records").length).toBeGreaterThan(1);
  });

  it("edits a record, prefills its values and posts the update", async () => {
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: /^Change / }));

    const dialog = await screen.findByRole("dialog", { name: "Change “Ops note”" });
    expect(within(dialog).getByText("Record ID r1")).toBeTruthy();
    expect(within(dialog).getByText(/^Added by ops, /)).toBeTruthy();
    expect((within(dialog).getByLabelText(/^title/i) as HTMLInputElement).value).toBe("Ops note");
    expect((within(dialog).getByLabelText(/^body/i) as HTMLInputElement).value).toBe("disk");

    fireEvent.change(within(dialog).getByLabelText(/^title/i), { target: { value: "Changed" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "notes",
        id: "r1",
        record: { title: "Changed", body: "disk" },
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Saved", "success"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sends every declared field as its type", async () => {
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
    await screen.findByText("Nothing in this list yet");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Add to Log" });

    fireEvent.change(within(dialog).getByLabelText(/^date/i), { target: { value: "2026-09-05" } });
    fireEvent.change(within(dialog).getByLabelText(/^amount/i), { target: { value: "12.50" } });
    fireEvent.change(within(dialog).getByLabelText(/^count/i), { target: { value: "3" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Done" }));
    expect(within(dialog).getByText("Separate them with commas.")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^tags/i), { target: { value: " a, b ,, c " } });
    const noteField = within(dialog).getByLabelText(/^note/i);
    expect(noteField.tagName).toBe("TEXTAREA");
    fireEvent.change(noteField, { target: { value: "  hi  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));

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

  it("edits a day written in another spelling as text and sends it in the one spelling", async () => {
    serve(
      [{ ...NOTES, fields: [{ name: "date", type: "date", label: "Date" }, { name: "done", type: "bool", label: "Done" }] }],
      [{ id: "r1", fields: { date: "2026-9-5", done: "yes" } }],
    );
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    fireEvent.click(within(table).getByRole("button", { name: /^Change / }));
    const dialog = await screen.findByRole("dialog");
    // a date picker would show an empty day here, and saving would lose the stored one
    expect((within(dialog).getByLabelText("Date") as HTMLInputElement).value).toBe("2026-9-5");
    expect(within(dialog).getByRole("checkbox", { name: "Done" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "notes",
        id: "r1",
        record: { date: "2026-09-05", done: true },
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
    fireEvent.click(within(within(table).getAllByRole("row")[1]).getByRole("button", { name: /^Change / }));
    const dialog = await screen.findByRole("dialog", { name: "Change “2026-09-01”" });
    expect(within(dialog).getByLabelText("Date")).toBeTruthy();
    expect(within(dialog).getByLabelText("Note")).toBeTruthy();
  });

  it("closes on Cancel without posting, and on the built-in Close button", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    let dialog = await screen.findByRole("dialog", { name: "Add to Notes" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    dialog = await screen.findByRole("dialog", { name: "Add to Notes" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the dialog open and toasts the error when a save fails", async () => {
    postJSON.mockRejectedValueOnce(new Error("conflict"));
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    const dialog = await screen.findByRole("dialog", { name: "Add to Notes" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith("conflict", "error"));
    expect(screen.getByRole("dialog", { name: "Add to Notes" })).toBeTruthy();
  });
});

// ───────────────────────────── delete ─────────────────────────────

describe("DataV2 — deleting a record", () => {
  it("asks the shared confirmation, deletes on confirm and says so", async () => {
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: /^Delete / }));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm.mock.calls[0][0]).toEqual(dataDeleteConfirm(RECORDS[0]));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/data/delete", { collection: "notes", id: "r1" }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Deleted", "success"));
    expect(getJSON.mock.calls.filter((c) => c[0] === "/api/data/collections").length).toBeGreaterThan(1);
  });

  it("deletes nothing when the confirmation is declined", async () => {
    confirm.mockResolvedValueOnce(false);
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: /^Delete / }));

    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(postAction).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it("toasts the error and keeps the row when the delete fails", async () => {
    postAction.mockRejectedValueOnce(new Error("locked"));
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: NOTES_TABLE });
    const rows = within(table).getAllByRole("row");
    fireEvent.click(within(rows[1]).getByRole("button", { name: /^Delete / }));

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

    // EXACT, not `toContain`: "115,00" contains "15,00".
    const tile = (label: string) => screen.getByText(label).parentElement!.parentElement!.textContent;
    expect(tile("In total")).toBe("In total" + fmtMoney(115));
    expect(tile("This month")).toBe("This month" + fmtMoney(15));

    const cats = within(heading("Where it went")).getAllByRole("listitem");
    expect(cats.map((li) => li.textContent)).toEqual([`Travel${fmtMoney(100)}`, `Food${fmtMoney(15)}`]);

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

    expect(heading("To do").textContent).toContain("To do2");
    expect(heading("Done").textContent).toContain("Done1");
    expect(panelItems()).toHaveLength(3);
    const ship = screen.getByText("Ship").closest("li")!;
    expect(within(ship).getByText("High")).toBeTruthy();
    expect(within(ship).getByText(/^due 1 Oct/)).toBeTruthy();
    expect(within(ship).getByRole("button", { name: "Mark Ship done" })).toBeTruthy();
    expect(within(screen.getByText("Archive").closest("li")!).getByRole("button", { name: /^Mark .* not done$/ })).toBeTruthy();

    fireEvent.click(within(ship).getByRole("button", { name: /^Mark .* done$/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "tasks",
        id: "t1",
        record: { done: true },
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Saved", "success"));

    const doneRow = screen.getByText("Archive").closest("li")!;
    fireEvent.click(within(doneRow).getByRole("button", { name: /^Mark .* not done$/ }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/data/update", {
        collection: "tasks",
        id: "t3",
        record: { done: false },
      }),
    );
  });

  it("draws the calendar view with what comes up above the past, canonically dated", async () => {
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

    expect(heading("Coming up").textContent).toContain("Coming up2");
    expect(heading("Past").textContent).toContain("Past2");
    const today = screen.getByText("today-oct");
    const future = screen.getByText("future-oct");
    expect(today.compareDocumentPosition(future) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const past = screen.getByText("past-sep").closest("li")!;
    expect(past.textContent).toMatch(/^20 Sept?past-sep09:00, Room A$/);
    // what is no date is shown as it was written
    expect(screen.getByText("garbage-date").closest("li")!.textContent).toContain("xyz");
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
    expect(big.closest("li")!.textContent).toMatch(/^Big12 days in a rowweekly, last on 2 Sept?( 2026)?$/);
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
    expect(screen.getByText("Untitled")).toBeTruthy();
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

    const link = screen.getByRole("link", { name: "Safe" });
    expect(link.getAttribute("href")).toBe("https://example.com");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(screen.getByText("ref")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Unsafe" })).toBeNull();
    expect(screen.getByTitle("This address cannot be opened safely")).toBeTruthy();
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
    const card = ada.closest("li")!;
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
    created_by: i === 0 ? "planner" : "notes:corr-1",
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

  it("windows the table at 60 rows, grows on request", async () => {
    serve([MANY_COLLECTION], MANY);
    render(<DataV2 />);
    const table = await screen.findByRole("table", { name: "Records in Many" });
    expect(within(table).getAllByRole("row")).toHaveLength(61); // header + 60

    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));
    expect(within(screen.getByRole("table", { name: "Records in Many" })).getAllByRole("row")).toHaveLength(62);
    expect(screen.queryByRole("button", { name: "Show 1 more" })).toBeNull();
  });

  it("restarts the window from the top when the search query changes", async () => {
    serve([MANY_COLLECTION], MANY);
    render(<DataV2 />);
    await screen.findByRole("table", { name: "Records in Many" });

    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));

    fireEvent.change(screen.getByLabelText(/^Search /), { target: { value: "Note" } });
    await waitFor(
      () =>
        expect(
          within(screen.getByRole("table", { name: "Records in Many" })).getAllByRole("row"),
        ).toHaveLength(61),
      { timeout: 1500 },
    );
    expect(screen.getByRole("button", { name: "Show 1 more" })).toBeTruthy();
  });

  it("restarts the window when the writer filter changes", async () => {
    serve([MANY_COLLECTION], MANY);
    render(<DataV2 />);
    await screen.findByRole("table", { name: "Records in Many" });

    fireEvent.click(screen.getByRole("button", { name: "Show 1 more" }));

    const chips = screen.getByRole("group", { name: "Filter records by agent" });
    fireEvent.click(within(chips).getByRole("button", { name: "Planner" }));
    fireEvent.click(within(chips).getByRole("button", { name: "From anyone" }));
    expect(
      within(screen.getByRole("table", { name: "Records in Many" })).getAllByRole("row"),
    ).toHaveLength(61);
    expect(screen.getByRole("button", { name: "Show 1 more" })).toBeTruthy();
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

    expect(heading("To do").textContent).toContain("To do40");
    expect(heading("Done").textContent).toContain("Done30");
    expect(panelItems()).toHaveLength(60); // 40 pending + 20 done
    expect(screen.queryByText("D20")).toBeNull();
    expect(screen.getByText("D19")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
    expect(panelItems()).toHaveLength(70);
    expect(screen.getByText("D29")).toBeTruthy();
  });

  it("renders no window footer when the list fits inside 60 rows", async () => {
    render(<DataV2 />);
    await screen.findByRole("table", { name: NOTES_TABLE });
    expect(screen.queryByRole("button", { name: /^Show .* more$/ })).toBeNull();
  });
});

// ─────────────── one copy of the rules, one copy of the dialog ───────────────

describe("the Data row and its shared pieces share one copy of the rules", () => {
  it("moved the date helpers to lib", () => {
    expect(existsSync("src/lib/datalakedate.ts")).toBe(true);
    expect(existsSync("src/features/data/lib/datalakedate.ts")).toBe(false);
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

  it("wires DataV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/data")');
    // the default export the lazy chunk hands the shell must be DataV2 itself
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/data"\)\.then\(\(m\) => \(\{ default: m\.DataV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "data" \? \(\s*<DataV2 \/>\s*\) :/);


    const pins = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(pins).toContain("// @pin lib/data.ts:Collection | DataCollectionsResponseCollectionsItem | pinned=fields | own=");
  });
});
