// @vitest-environment jsdom
// The V2 World row — Knowledge › World — and the shared dialogs the legacy
// page opens too.
//
// WHAT THIS FILE IS
//
// V2-3f-2 is the second slice of Knowledge: it moves the World surface onto
// the V2 layer (`components/v2/knowledge/world.tsx`), moves its rules and
// wire views UP into `lib/world.ts` (R2: the V2 layer may not import a
// feature), and writes the three write forms ONCE as Radix dialogs
// (`components/v2/knowledge/world-dialogs.tsx`) that BOTH shells open — the
// legacy page keeps no hand-rolled modal of its own.
//
// So this file pins:
//
//   - the V2 surface: what it reads, what it draws, what it POSTs, and every
//     state a failed, empty or windowed read lands on;
//   - the three dialogs: their fields, their validation and their payloads;
//   - the operations log: the daemon's REAL row fields (`op` · `what` ·
//     `label` · `ts_unix_ms`) instead of the legacy `entity_type`/`field`
//     names the daemon never sent, plus its cursor's load-more and errors;
//   - the wiring: `App.tsx` renders WorldV2 under `?v2=1`, the legacy shell
//     still imports the legacy page, and the legacy page reads the shared
//     rules and the shared dialogs.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, postAction, toast, confirm, downloadText, pager } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  postAction: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  downloadText: vi.fn(),
  pager: {
    paged: [] as Record<string, unknown>[],
    error: null as string | null,
    loading: false,
    loadMore: vi.fn(),
    loadingMore: false,
    moreError: null as string | null,
    hasMore: false,
    reload: vi.fn(),
    lastLimit: 0,
  },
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

vi.mock("@/app/export", () => ({
  downloadText: (...a: unknown[]) => downloadText(...a),
}));

vi.mock("@/app/cursor-pager", () => ({
  useWorldLogPager: (limit: number) => {
    pager.lastLimit = limit;
    return pager;
  },
}));

// The graph itself is React Flow; a stub keeps this file on the World row's
// contract and lets the test read exactly which entities and edges it got.
vi.mock("@/components/WorldGraph", () => ({
  WorldGraph: ({ entities, edges }: { entities: unknown[]; edges: unknown[] }) => (
    <div data-testid="world-graph">{`${entities.length}/${edges.length}`}</div>
  ),
}));

import { WorldV2 } from "@/components/v2/knowledge/world";
import { fmtDateTime } from "@/app/utils";
import {
  worldExportJSON,
  worldForgetEntityConfirm,
  worldForgetRelationConfirm,
  worldImportSummary,
  worldImportTone,
} from "@/lib/world";

// ───────────────────────────── the fixtures ─────────────────────────────

const WORLD = {
  count: 3,
  entities: [
    { id: "e1", name: "Ada", kind: "person", weight: 3, aliases: ["the boss"], attrs: { role: "owner" } },
    { id: "e2", name: "AGEZT", kind: "project" },
    { id: "e3", name: "kernel", kind: "repo" },
  ],
  edges: [{ id: "r1", from: "e1", verb: "owns", to: "e2" }],
  relation_count: 1,
};

const ENTITIES_TABLE = "World entities matching the current filter";
const RELATIONS_TABLE = "Relations in the world model";
const LOG_TABLE = "World-model operations, newest first";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A File whose text() is guaranteed to exist in jsdom. */
function fakeFile(text: string): File {
  const f = new File([text], "world.json", { type: "application/json" });
  if (typeof f.text !== "function") {
    Object.defineProperty(f, "text", { value: () => Promise.resolve(text) });
  }
  return f;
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

afterEach(cleanup);

beforeEach(() => {
  getJSON.mockReset();
  getJSON.mockResolvedValue(WORLD);
  postJSON.mockReset();
  postJSON.mockResolvedValue({ id: "ent-new" });
  postAction.mockReset();
  postAction.mockResolvedValue({ forgotten: true });
  toast.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  downloadText.mockReset();
  pager.paged = [];
  pager.error = null;
  pager.loading = false;
  pager.loadMore.mockReset();
  pager.loadMore.mockResolvedValue(undefined);
  pager.loadingMore = false;
  pager.moreError = null;
  pager.hasMore = false;
  pager.reload.mockReset();
  pager.lastLimit = 0;
});

// ───────────────────────────── the page ─────────────────────────────

describe("WorldV2 — the entities, relations and counts", () => {
  it("draws the page, the counts, both tables, the breakdown and the graph", async () => {
    render(<WorldV2 />);

    expect(screen.getByRole("heading", { level: 1, name: "World" })).toBeTruthy();
    expect(screen.getByText("The agents' shared model of entities and how they relate")).toBeTruthy();
    expect(await screen.findByText("3 entities · 1 relations")).toBeTruthy();

    const refresh = screen.getByRole("button", { name: "Refresh world model" }) as HTMLButtonElement;
    expect(refresh.disabled).toBe(false);
    expect(getJSON).toHaveBeenCalledWith("/api/world");

    const entities = screen.getByRole("table", { name: ENTITIES_TABLE });
    expect(within(entities).getByText("Ada")).toBeTruthy();
    expect(within(entities).getByText("person")).toBeTruthy();
    expect(within(entities).getByText("w=3")).toBeTruthy();
    // two entities carry no weight → the em dash
    expect(within(entities).getAllByText("—")).toHaveLength(2);
    expect(within(entities).getByRole("button", { name: "Edit Ada" })).toBeTruthy();
    expect(within(entities).getByRole("button", { name: "Forget Ada" })).toBeTruthy();

    expect(screen.getByRole("heading", { level: 2, name: "Relations (1)" })).toBeTruthy();
    const relations = screen.getByRole("table", { name: RELATIONS_TABLE });
    const relCells = within(relations).getAllByRole("cell").map((c) => c.textContent);
    expect(relCells.slice(0, 3)).toEqual(["Ada", "owns", "AGEZT"]);
    expect(within(relations).getByRole("button", { name: "Forget relation Ada owns AGEZT" })).toBeTruthy();

    const breakdown = screen.getByRole("region", { name: "Entities by kind" });
    expect(within(breakdown).getByTitle("1 person")).toBeTruthy();
    expect(within(breakdown).getByTitle("1 project")).toBeTruthy();
    expect(within(breakdown).getByTitle("1 repo")).toBeTruthy();
    expect(within(breakdown).getAllByText("1")).toHaveLength(3);

    expect(screen.getByTestId("world-graph").textContent).toBe("3/1");
    // 3 entities is under the window → no "load more" footer, no search field
    expect(screen.queryByRole("button", { name: /Load .* more/ })).toBeNull();
    expect(screen.queryByLabelText("Filter entities")).toBeNull();
  });

  it("resolves relation endpoints by name and falls back to the raw value for an unknown id", async () => {
    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { id: "e2", name: "AGEZT", kind: "project" },
      ],
      edges: [
        { id: "r1", from: "e1", verb: "owns", to: "e2" },
        { id: "r2", from: "e1", verb: "knows", to: "ghost" },
      ],
      relation_count: 2,
    });
    render(<WorldV2 />);

    const relations = await screen.findByRole("table", { name: RELATIONS_TABLE });
    const rows = within(relations).getAllByRole("row");
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent).slice(0, 3)).toEqual([
      "Ada",
      "owns",
      "AGEZT",
    ]);
    expect(within(rows[2]).getAllByRole("cell").map((c) => c.textContent).slice(0, 3)).toEqual([
      "Ada",
      "knows",
      "ghost",
    ]);
  });

  it("counts relations from relation_count and falls back to the edge rows", async () => {
    getJSON.mockResolvedValue({
      ...WORLD,
      relation_count: 5,
    });
    const first = render(<WorldV2 />);
    expect(await screen.findByText("3 entities · 5 relations")).toBeTruthy();
    // the section heading counts the edge rows it actually draws
    expect(screen.getByRole("heading", { level: 2, name: "Relations (1)" })).toBeTruthy();
    first.unmount();

    getJSON.mockResolvedValue({
      entities: WORLD.entities,
      edges: [WORLD.edges[0], { id: "r2", from: "e3", verb: "relates_to", to: "e1" }],
    });
    render(<WorldV2 />);
    expect(await screen.findByText("3 entities · 2 relations")).toBeTruthy();
  });

  it("shows LoadingState until the first read settles and disables Refresh meanwhile", async () => {
    const d = deferred<unknown>();
    getJSON.mockReturnValueOnce(d.promise);
    render(<WorldV2 />);

    expect(screen.getByText("Loading world model…")).toBeTruthy();
    const refresh = screen.getByRole("button", { name: "Refresh world model" }) as HTMLButtonElement;
    expect(refresh.disabled).toBe(true);

    await act(async () => {
      d.resolve(WORLD);
    });
    expect(await screen.findByText("3 entities · 1 relations")).toBeTruthy();
    expect(screen.queryByText("Loading world model…")).toBeNull();
    expect((screen.getByRole("button", { name: "Refresh world model" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("shows the ErrorState and retries the read from Try again and from Refresh", async () => {
    getJSON.mockRejectedValueOnce(new Error("daemon down")).mockResolvedValueOnce(WORLD);
    render(<WorldV2 />);

    expect(await screen.findByText("The world model could not be read")).toBeTruthy();
    expect(screen.getByText("daemon down")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("3 entities · 1 relations")).toBeTruthy();
    expect(screen.queryByText("The world model could not be read")).toBeNull();
    expect(getJSON).toHaveBeenCalledTimes(2);

    getJSON.mockResolvedValueOnce({ entities: [], edges: [], relation_count: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Refresh world model" }));
    expect(await screen.findByText("No entities yet")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(3);
  });

  it("shows LoadingState label never over an already-loaded page", async () => {
    const d = deferred<unknown>();
    getJSON.mockReturnValueOnce(WORLD).mockReturnValueOnce(d.promise);
    render(<WorldV2 />);
    expect(await screen.findByText("3 entities · 1 relations")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Refresh world model" }));
    // the loaded page stays while the refresh is in flight
    expect(screen.getByText("3 entities · 1 relations")).toBeTruthy();
    expect(screen.queryByText("Loading world model…")).toBeNull();

    await act(async () => {
      d.resolve(WORLD);
    });
    expect(screen.getByRole("button", { name: "Refresh world model" })).toBeTruthy();
  });
});

describe("WorldV2 — the breakdown, the kind chips and the graph window", () => {
  it("filters entities by kind through the shared FilterChips row and back to all", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    const chips = screen.getByRole("group", { name: "Filter entities by kind" });
    expect(within(chips).getByRole("button", { name: /^all/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(chips).getByRole("button", { name: /^person/ }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(within(chips).getByRole("button", { name: /^project/ }));
    expect(within(chips).getByRole("button", { name: /^project/ }).getAttribute("aria-pressed")).toBe("true");

    const table = screen.getByRole("table", { name: ENTITIES_TABLE });
    expect(within(table).getByText("AGEZT")).toBeTruthy();
    expect(within(table).queryByText("Ada")).toBeNull();
    expect(within(table).getAllByRole("row")).toHaveLength(2);

    fireEvent.click(within(chips).getByRole("button", { name: /^all/ }));
    const back = screen.getByRole("table", { name: ENTITIES_TABLE });
    expect(within(back).getAllByRole("row")).toHaveLength(4);
  });

  it("hides the kind chips when every entity has the same kind", async () => {
    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { id: "e2", name: "Bob", kind: "person" },
      ],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await screen.findByText("2 entities · 0 relations");

    expect(screen.getByRole("region", { name: "Entities by kind" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Filter entities by kind" })).toBeNull();
  });

  it("draws the graph only with two entities and passes it only the identified ones", async () => {
    const first = render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");
    expect(screen.getByTestId("world-graph").textContent).toBe("3/1");
    first.unmount();

    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { name: "Ghost", kind: "person" },
      ],
      edges: [],
      relation_count: 0,
    });
    const second = render(<WorldV2 />);
    await screen.findByText("2 entities · 0 relations");
    expect(screen.getByTestId("world-graph").textContent).toBe("1/0");
    // an entity with no id has no edit/forget actions to offer
    const ghostRow = screen.getByText("Ghost").closest("tr")!;
    expect(within(ghostRow).queryByRole("button")).toBeNull();
    const adaRow = screen.getByText("Ada").closest("tr")!;
    expect(within(adaRow).getByRole("button", { name: "Edit Ada" })).toBeTruthy();
    second.unmount();

    getJSON.mockResolvedValue({
      entities: [{ id: "e1", name: "Ada", kind: "person" }],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await screen.findByText("1 entities · 0 relations");
    expect(screen.queryByTestId("world-graph")).toBeNull();
  });

  it("shows the empty state and disables the writes that need entities", async () => {
    getJSON.mockResolvedValue({ entities: [], edges: [], relation_count: 0 });
    render(<WorldV2 />);

    expect(await screen.findByText("No entities yet")).toBeTruthy();
    expect(
      screen.getByText(
        "The agent builds its world model as it learns about people, projects and systems — it'll fill in here.",
      ),
    ).toBeTruthy();

    expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Relate" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Add entity" }) as HTMLButtonElement).disabled).toBe(false);

    expect(screen.queryByRole("region", { name: "Entities by kind" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Filter entities by kind" })).toBeNull();
    expect(screen.queryByLabelText("Filter entities")).toBeNull();
    expect(screen.queryByTestId("world-graph")).toBeNull();
    expect(screen.queryByText(/Relations \(/)).toBeNull();
    expect(screen.queryByRole("table", { name: ENTITIES_TABLE })).toBeNull();
  });
});

describe("WorldV2 — searching entities", () => {
  const FIVE = {
    entities: [
      { id: "e1", name: "Alice", kind: "person" },
      { id: "e2", name: "Bob", kind: "person" },
      { id: "e3", name: "AGEZT", kind: "project" },
      { id: "e4", name: "kernel", kind: "repo" },
      { id: "e5", name: "webui", kind: "repo" },
    ],
    edges: [],
    relation_count: 0,
  };

  it("draws the search field only over four entities, filters and counts matches", async () => {
    getJSON.mockResolvedValue(FIVE);
    render(<WorldV2 />);
    const input = await screen.findByLabelText("Filter entities");
    expect(input.getAttribute("placeholder")).toBe("filter entities...");
    expect(screen.queryByText("2/5")).toBeNull();

    fireEvent.change(input, { target: { value: "repo" } });
    await waitFor(() => expect(screen.getByText("2/5")).toBeTruthy());
    const table = screen.getByRole("table", { name: ENTITIES_TABLE });
    expect(within(table).getByText("kernel")).toBeTruthy();
    expect(within(table).getByText("webui")).toBeTruthy();
    expect(within(table).queryByText("Alice")).toBeNull();

    fireEvent.change(input, { target: { value: "zzz" } });
    await waitFor(() => expect(screen.getByText("no entities match “zzz”")).toBeTruthy());
    expect(screen.getByText("0/5")).toBeTruthy();
    expect(screen.queryByRole("table", { name: ENTITIES_TABLE })).toBeNull();
  });

  it("adds the kind to the empty-match sentence when a kind filter is on", async () => {
    getJSON.mockResolvedValue(FIVE);
    render(<WorldV2 />);
    const input = await screen.findByLabelText("Filter entities");
    const chips = screen.getByRole("group", { name: "Filter entities by kind" });

    fireEvent.change(input, { target: { value: "zzz" } });
    fireEvent.click(within(chips).getByRole("button", { name: /^project/ }));
    await waitFor(() => expect(screen.getByText("no entities match “zzz” in project")).toBeTruthy());
    expect(screen.getByText("0/5")).toBeTruthy();
  });
});

describe("WorldV2 — forgetting entities and relations", () => {
  it("confirms entity forget with the shared sentence, posts world/forget and reloads", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Forget Ada" }));

    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/world/forget", { id: "e1" }));
    expect(confirm).toHaveBeenCalledWith(worldForgetEntityConfirm("Ada"));
    expect(toast).toHaveBeenCalledWith("Entity forgotten", "success");
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("does not post when the confirmation is declined", async () => {
    confirm.mockResolvedValue(false);
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Forget Ada" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("toasts a failed entity forget and does not reload", async () => {
    postAction.mockRejectedValueOnce(new Error("forget failed"));
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Forget Ada" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("forget failed", "error"));
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("confirms relation forget naming the edge, posts world/forget and reloads", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Forget relation Ada owns AGEZT" }));

    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/world/forget", { id: "r1" }));
    expect(confirm).toHaveBeenCalledWith(worldForgetRelationConfirm("Ada", "owns", "AGEZT"));
    expect(toast).toHaveBeenCalledWith("Relation forgotten", "success");
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });
});

describe("WorldV2 — the shared dialogs", () => {
  it("opens the Add dialog, adds the chosen kind and closes on success", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Add entity" }));
    const dialog = await screen.findByRole("dialog", { name: "Add entity" });
    expect(
      within(dialog).getByText("Teach the world model a new entity — a person, project, device or idea."),
    ).toBeTruthy();

    const kindGroup = within(dialog).getByRole("group", { name: "Entity kind" });
    expect(within(kindGroup).getByRole("button", { name: "person" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(kindGroup).getByRole("button", { name: "repo" }));

    const name = within(dialog).getByLabelText("Entity name") as HTMLInputElement;
    const add = within(dialog).getByRole("button", { name: "Add entity" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(name, { target: { value: "   " } });
    expect(add.disabled).toBe(true);
    fireEvent.change(name, { target: { value: "  agezt  " } });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);

    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/world/add", { name: "agezt", kind: "repo" }));
    expect(toast).toHaveBeenCalledWith("Added repo “agezt”", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("adds an entity on Enter with the default person kind", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Add entity" }));
    const dialog = await screen.findByRole("dialog", { name: "Add entity" });
    const name = within(dialog).getByLabelText("Entity name");
    fireEvent.change(name, { target: { value: "Ada" } });
    fireEvent.keyDown(name, { key: "Enter" });

    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/world/add", { name: "Ada", kind: "person" }));
  });

  it("closes the Add dialog from Close without posting", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Add entity" }));
    const dialog = await screen.findByRole("dialog", { name: "Add entity" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("opens the Relate dialog on the first two entities and posts the chosen verb", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Relate" }));
    const dialog = await screen.findByRole("dialog", { name: "Relate entities" });

    expect(
      within(within(dialog).getByRole("group", { name: "Relation from" }))
        .getByRole("button", { name: "Ada" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(within(dialog).getByRole("group", { name: "Relation to" }))
        .getByRole("button", { name: "AGEZT" })
        .getAttribute("aria-pressed"),
    ).toBe("true");

    const verbs = within(dialog).getByRole("group", { name: "Relation verb" });
    expect(within(verbs).getByRole("button", { name: "relates to" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(verbs).getByRole("button", { name: "owns" }));

    fireEvent.click(within(dialog).getByRole("button", { name: "Relate" }));
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/world/relate", {
        from: "Ada",
        verb: "owns",
        to: "AGEZT",
      }),
    );
    expect(toast).toHaveBeenCalledWith("Ada owns AGEZT", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("disables Relate when both ends are the same entity, and on the page below two entities", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");
    fireEvent.click(screen.getByRole("button", { name: "Relate" }));
    const dialog = await screen.findByRole("dialog", { name: "Relate entities" });

    fireEvent.click(
      within(within(dialog).getByRole("group", { name: "Relation to" })).getByRole("button", { name: "Ada" }),
    );
    expect((within(dialog).getByRole("button", { name: "Relate" }) as HTMLButtonElement).disabled).toBe(true);

    cleanup();
    getJSON.mockResolvedValue({
      entities: [{ id: "e1", name: "Solo", kind: "person" }],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await screen.findByText("1 entities · 0 relations");
    expect((screen.getByRole("button", { name: "Relate" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("opens the Edit dialog with the entity's aliases and attrs, saves the replaced state and reloads", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Edit Ada" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Ada" });
    expect(within(dialog).getByText("1 attribute · aliases set")).toBeTruthy();
    expect(within(dialog).getByText("2 facts")).toBeTruthy();

    const aliases = within(dialog).getByLabelText("Edit entity aliases") as HTMLInputElement;
    expect(aliases.value).toBe("the boss");
    expect((within(dialog).getByLabelText("Attribute key 1") as HTMLInputElement).value).toBe("role");
    expect((within(dialog).getByLabelText("Attribute value 1") as HTMLInputElement).value).toBe("owner");

    fireEvent.change(aliases, { target: { value: " the boss ,  , lead " } });
    fireEvent.change(within(dialog).getByLabelText("Attribute value 1"), { target: { value: "chief" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/world/edit", {
        id: "e1",
        aliases: ["the boss", "lead"],
        attrs: { role: "chief" },
      }),
    );
    expect(toast).toHaveBeenCalledWith("Updated “Ada”", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("adds and removes attribute rows in the Edit dialog and posts only the remaining attrs", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Edit Ada" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Ada" });

    fireEvent.click(within(dialog).getByRole("button", { name: "add attribute" }));
    expect(within(dialog).getByText("2 attributes · aliases set")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText("Attribute key 2"), { target: { value: "tz" } });
    fireEvent.change(within(dialog).getByLabelText("Attribute value 2"), { target: { value: "UTC" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove attribute 1" }));

    expect(within(dialog).getByText("1 attribute · aliases set")).toBeTruthy();
    expect((within(dialog).getByLabelText("Attribute key 1") as HTMLInputElement).value).toBe("tz");

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/world/edit", {
        id: "e1",
        aliases: ["the boss"],
        attrs: { tz: "UTC" },
      }),
    );
  });

  it("prefills several aliases and several attribute rows in order", async () => {
    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person", aliases: ["a", "b"], attrs: { brief: "morning", tz: "UTC" } },
      ],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await screen.findByText("1 entities · 0 relations");

    fireEvent.click(screen.getByRole("button", { name: "Edit Ada" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Ada" });
    expect((within(dialog).getByLabelText("Edit entity aliases") as HTMLInputElement).value).toBe("a, b");
    expect((within(dialog).getByLabelText("Attribute key 1") as HTMLInputElement).value).toBe("brief");
    expect((within(dialog).getByLabelText("Attribute value 1") as HTMLInputElement).value).toBe("morning");
    expect((within(dialog).getByLabelText("Attribute key 2") as HTMLInputElement).value).toBe("tz");
    expect((within(dialog).getByLabelText("Attribute value 2") as HTMLInputElement).value).toBe("UTC");
    expect(within(dialog).getByText("2 attributes · aliases set")).toBeTruthy();
    expect(within(dialog).getByText("4 facts")).toBeTruthy();
  });

  it("shows the empty-attribute hint in the Edit dialog when the entity has attrs none", async () => {
    getJSON.mockResolvedValue({
      entities: [{ id: "e1", name: "X", kind: "person", attrs: {} }],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await screen.findByText("1 entities · 0 relations");

    fireEvent.click(screen.getByRole("button", { name: "Edit X" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit X" });
    expect(within(dialog).getByText(/add a preference or constraint/)).toBeTruthy();
    expect(within(dialog).getByText("0 facts")).toBeTruthy();
    expect(within(dialog).getByText("no aliases")).toBeTruthy();
  });
});

describe("WorldV2 — Import and Export", () => {
  const fileText = JSON.stringify({
    version: 1,
    world: {
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { id: "e2", name: "Notes", kind: "project" },
      ],
      edges: [{ from: "e1", verb: "owns", to: "e2" }],
    },
  });

  it("imports a file through the shared rules, toasts the counts and reloads", async () => {
    const { container } = render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [fakeFile(fileText)] } });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Imported 2/2 entities + 1/1 relation", "success"),
    );
    expect(postJSON).toHaveBeenNthCalledWith(1, "/api/world/add", { name: "Ada", kind: "person" });
    expect(postJSON).toHaveBeenNthCalledWith(2, "/api/world/add", { name: "Notes", kind: "project" });
    expect(postAction).toHaveBeenCalledWith("/api/world/relate", { from: "Ada", verb: "owns", to: "Notes" });
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("keeps going when one row is rejected and toasts the partial counts", async () => {
    postJSON.mockRejectedValueOnce(new Error("bad entity")).mockResolvedValueOnce({ id: "ent-2" });
    postAction.mockRejectedValueOnce(new Error("bad relation"));
    const { container } = render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [fakeFile(fileText)] },
    });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Imported 1/2 entities + 0/1 relation", "success"),
    );
    expect(postJSON).toHaveBeenCalledTimes(2);
  });

  it("toasts Import failed for an unreadable file and posts nothing", async () => {
    const { container } = render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [fakeFile("not json")] },
    });

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0]).toMatch(/^Import failed:/);
    expect(toast.mock.calls[0][1]).toBe("error");
    expect(postJSON).not.toHaveBeenCalled();
    expect(postAction).not.toHaveBeenCalled();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("opens the hidden file picker from the Import button", async () => {
    const { container } = render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("exports the same document worldExportJSON writes", async () => {
    render(<WorldV2 />);
    await screen.findByText("3 entities · 1 relations");

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(downloadText).toHaveBeenCalledTimes(1);
    const [name, text, mime] = downloadText.mock.calls[0];
    expect(name).toBe("agezt-world.json");
    expect(mime).toBe("application/json");
    expect(JSON.parse(text)).toEqual(JSON.parse(worldExportJSON(WORLD.entities, WORLD.edges)));
  });

  it("agrees with the shared summary and tone helpers on every import outcome", () => {
    const partial = { entities: 2, importedEntities: 1, relations: 1, importedRelations: 0 };
    expect(worldImportSummary(partial)).toBe("Imported 1/2 entities + 0/1 relation");
    expect(worldImportTone(partial)).toBe("success");
    expect(worldImportTone({ entities: 1, importedEntities: 0, relations: 0, importedRelations: 0 })).toBe("error");
  });
});

describe("WorldV2 — the operations log", () => {
  it("draws the daemon's real op/what/label/ts fields and reads wrong-typed or legacy names as em dashes", async () => {
    pager.paged = [
      { seq: 9, op: "relate", what: "relation", label: "Ada wrote Notes", ts_unix_ms: 1700000000000 },
      { seq: 8, op: "add", what: "entity", label: "Added Notes", ts_unix_ms: null },
      { seq: 7, op: 42, what: "entity", label: "typed wrong" },
      { seq: 6, entity_type: "entity", entity_id: "e1", field: "name" },
    ];
    render(<WorldV2 />);

    const table = await screen.findByRole("table", { name: LOG_TABLE });
    expect(screen.getByRole("heading", { level: 2, name: /Operations log/ })).toBeTruthy();
    expect(screen.getByText("(4)")).toBeTruthy();
    expect(pager.lastLimit).toBe(50);

    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(5);

    const cells = (i: number) => within(rows[i]).getAllByRole("cell").map((c) => c.textContent);
    expect(cells(1)).toEqual(["relate", "relation", "Ada wrote Notes", fmtDateTime(1700000000000)]);
    expect(cells(2)).toEqual(["add", "entity", "Added Notes", "—"]);
    expect(cells(3)).toEqual(["—", "entity", "typed wrong", "—"]);
    expect(cells(4)).toEqual(["—", "—", "—", "—"]);
    expect(screen.queryByText(/entity_type/)).toBeNull();
  });

  it("offers the next page, calls loadMore and shows the disabled Loading… state", async () => {
    pager.paged = [{ seq: 1, op: "add", what: "entity", label: "Added Ada", ts_unix_ms: 1 }];
    pager.hasMore = true;
    const first = render(<WorldV2 />);

    const load = await screen.findByRole("button", { name: "Load 50 more operations" });
    expect((load as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(load);
    expect(pager.loadMore).toHaveBeenCalledTimes(1);
    first.unmount();

    pager.loadingMore = true;
    render(<WorldV2 />);
    const busy = await screen.findByRole("button", { name: "Loading…" });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows moreError beside the table and the load button", async () => {
    pager.paged = [{ seq: 1, op: "add", what: "entity", label: "Added Ada", ts_unix_ms: 1 }];
    pager.hasMore = true;
    pager.moreError = "more failed";
    render(<WorldV2 />);

    await screen.findByRole("table", { name: LOG_TABLE });
    expect(screen.getByText("more failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 50 more operations" })).toBeTruthy();
  });

  it("says 'no entries yet' when the log is empty and there is no further page", async () => {
    render(<WorldV2 />);
    expect(await screen.findByText("no entries yet")).toBeTruthy();
    expect(screen.queryByRole("table", { name: LOG_TABLE })).toBeNull();
    expect(screen.queryByRole("button", { name: /Load .* more operations/ })).toBeNull();
  });

  it("shows rows without a load button when the cursor has no further page", async () => {
    pager.paged = [{ seq: 1, op: "add", what: "entity", label: "Added Ada", ts_unix_ms: 1 }];
    render(<WorldV2 />);
    const table = await screen.findByRole("table", { name: LOG_TABLE });
    expect(within(table).getByText("Added Ada")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Load .* more operations/ })).toBeNull();
  });

  it("says the loaded pages are empty when the cursor still has more behind it", async () => {
    pager.hasMore = true;
    render(<WorldV2 />);
    expect(
      await screen.findByText("nothing in the loaded pages — load more to search further back"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 50 more operations" })).toBeTruthy();
    expect(screen.queryByRole("table", { name: LOG_TABLE })).toBeNull();
  });

  it("shows loading… on the first page with no rows, and keeps rows visible on a later page", async () => {
    pager.loading = true;
    const first = render(<WorldV2 />);
    expect(await screen.findByText("loading…")).toBeTruthy();
    expect(screen.queryByRole("table", { name: LOG_TABLE })).toBeNull();
    expect(screen.queryByText("no entries yet")).toBeNull();
    first.unmount();

    // while loading with rows already present the table stays; the count hides
    pager.paged = [{ seq: 1, op: "add", what: "entity", label: "Added Ada", ts_unix_ms: 1 }];
    render(<WorldV2 />);
    const table = await screen.findByRole("table", { name: LOG_TABLE });
    expect(within(table).getByText("Added Ada")).toBeTruthy();
    expect(screen.queryByText("(1)")).toBeNull();
  });

  it("shows a pager error instead of the table or the empty sentence", async () => {
    pager.error = "log down";
    render(<WorldV2 />);
    expect(await screen.findByText("log down")).toBeTruthy();
    expect(screen.queryByRole("table", { name: LOG_TABLE })).toBeNull();
    expect(screen.queryByText("no entries yet")).toBeNull();
    expect(screen.queryByRole("button", { name: /Load .* more operations/ })).toBeNull();
  });
});

describe("WorldV2 — the row windows", () => {
  const manyEntities = Array.from({ length: 61 }, (_, i) => ({
    id: `e${i}`,
    name: `Entity ${i}`,
    kind: "person",
  }));
  const manyEdges = Array.from({ length: 61 }, (_, i) => ({
    id: `r${i}`,
    from: `e${i}`,
    verb: "relates_to",
    to: "e1",
  }));

  it("windows entities and relations at 60 rows, grows on request and marks the end", async () => {
    getJSON.mockResolvedValue({
      entities: manyEntities,
      edges: manyEdges,
      relation_count: manyEdges.length,
    });
    render(<WorldV2 />);
    await screen.findByText("61 entities · 61 relations");

    const entities = screen.getByRole("table", { name: ENTITIES_TABLE });
    expect(within(entities).getAllByRole("row")).toHaveLength(61); // header + 60
    const relations = screen.getByRole("table", { name: RELATIONS_TABLE });
    expect(within(relations).getAllByRole("row")).toHaveLength(61); // header + 60

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more entities" }));
    expect(within(screen.getByRole("table", { name: ENTITIES_TABLE })).getAllByRole("row")).toHaveLength(62);
    expect(screen.getByText("— end of entities —")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load 1 more entities" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more relations" }));
    expect(within(screen.getByRole("table", { name: RELATIONS_TABLE })).getAllByRole("row")).toHaveLength(62);
    expect(screen.getByText("— end of relations —")).toBeTruthy();
  });

  it("restarts the entity window from the top whenever the search query changes", async () => {
    getJSON.mockResolvedValue({ entities: manyEntities, edges: [], relation_count: 0 });
    render(<WorldV2 />);
    await screen.findByText("61 entities · 0 relations");

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more entities" }));
    expect(screen.getByText("— end of entities —")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Filter entities"), { target: { value: "Entity" } });
    await waitFor(() =>
      expect(
        within(screen.getByRole("table", { name: ENTITIES_TABLE })).getAllByRole("row"),
      ).toHaveLength(61),
    );
    expect(screen.getByRole("button", { name: "Load 1 more entities" })).toBeTruthy();
    expect(screen.queryByText("— end of entities —")).toBeNull();
    expect(screen.getByText("61/61")).toBeTruthy();
  });

  it("restarts the entity window when the kind filter changes too", async () => {
    getJSON.mockResolvedValue({
      entities: [
        ...manyEntities,
        { id: "p1", name: "Project One", kind: "project" },
      ],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await screen.findByText("62 entities · 0 relations");

    fireEvent.click(screen.getByRole("button", { name: "Load 2 more entities" }));
    expect(screen.getByText("— end of entities —")).toBeTruthy();

    const chips = screen.getByRole("group", { name: "Filter entities by kind" });
    fireEvent.click(within(chips).getByRole("button", { name: /^person/ }));
    await waitFor(() =>
      expect(
        within(screen.getByRole("table", { name: ENTITIES_TABLE })).getAllByRole("row"),
      ).toHaveLength(61),
    );
    expect(screen.getByRole("button", { name: "Load 1 more entities" })).toBeTruthy();
  });
});

// ─────────────── one copy of the rules, one copy of the dialogs ───────────────

describe("the World row and the legacy page share one copy of the rules", () => {
  it("removed the legacy page's own types file and modal", () => {
    expect(existsSync("src/features/world/components/types.ts")).toBe(false);
    const page = readFileSync("src/features/world/components/page.tsx", "utf8");
    expect(page).toContain('from "@/lib/world"');
    expect(page).toContain('from "@/components/v2/knowledge/world-dialogs"');
    expect(page).not.toMatch(/function WorldModal\b/);
    expect(page).not.toMatch(/function WorldChipPicker\b/);
    expect(page).not.toContain('role="dialog"');
  });

  it("has the legacy barrel re-export the shared rules and dialogs", () => {
    const barrel = readFileSync("src/features/world/components/World.tsx", "utf8");
    expect(barrel).toContain('from "@/lib/world"');
    expect(barrel).toContain('from "@/components/v2/knowledge/world-dialogs"');
  });

  it("has the V2 surface and its dialogs read lib/world.ts and never a feature", () => {
    for (const file of ["world", "world-dialogs"]) {
      const src = readFileSync(`src/components/v2/knowledge/${file}.tsx`, "utf8");
      expect(src, `${file} reads the shared lib`).toContain('from "@/lib/world"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} writes no hand-rolled dialog`).not.toMatch(/<[^>]*role="dialog"/);
    }
    const dialogs = readFileSync("src/components/v2/knowledge/world-dialogs.tsx", "utf8");
    expect(dialogs).toContain("DialogContent");
    expect(dialogs).not.toMatch(/function WorldModal\b/);

    const world = readFileSync("src/components/v2/knowledge/world.tsx", "utf8");
    expect(world).toContain('from "./world-dialogs"');
  });

  it("keeps lib/world.ts free of feature and component imports", () => {
    const lib = readFileSync("src/lib/world.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    expect(lib).toContain('from "@/app/api"');
  });

  it("wires WorldV2 into the App's V2 dispatch beside the legacy shell's own", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/world")');
    // the default export the lazy chunk hands the shell must be WorldV2 itself
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/world"\)\.then\(\(m\) => \(\{ default: m\.WorldV2 \}\)\)/,
    );
    expect(app).toMatch(/v2 && active === "world" \? \(\s*<WorldV2 \/>\s*\) :/);

    const nav = readFileSync("src/nav.tsx", "utf8");
    expect(nav).toContain('import("@/features/world/components/World")');
  });
});
