// @vitest-environment jsdom
// The World page: the picture and both lists, the search and the kinds, the three forms,
// the questions before something is forgotten, files, and the history.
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

vi.mock("@/components/feedback", () => ({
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

const THINGS = "People and things";
const CONNECTIONS = "Connections";
const HISTORY = "History of the world";

/** The page is there once something is listed. */
const loaded = () => screen.findByRole("list", { name: THINGS });
const list = (name: string) => screen.getByRole("list", { name });
const rowsOf = (name: string) => within(list(name)).getAllByRole("listitem");

/** Open a menu by its button's name and pick an item. */
function pick(menu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: menu }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
}

/** Choose from one of the selects of a dialog. */
function choose(label: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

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

describe("WorldV2 — what is known, and how it connects", () => {
  it("draws the picture, everything by name and the connections as sentences", async () => {
    render(<WorldV2 />);
    await loaded();

    expect(screen.getByRole("heading", { level: 1, name: "World" })).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/world");
    expect(screen.getByTestId("world-graph").textContent).toBe("3/1");

    const [ada, agezt] = rowsOf(THINGS);
    expect(ada.textContent).toBe("Ada, also the bossrole: ownerPerson, 1 connection");
    expect(agezt.textContent).toBe("AGEZTProject, 1 connection");
    expect(rowsOf(THINGS)[2].textContent).toBe("kernelRepo");
    expect(within(ada).getByRole("button", { name: "Change Ada" })).toBeTruthy();

    expect(rowsOf(CONNECTIONS).map((li) => li.textContent)).toEqual(["Ada owns AGEZT"]);
    // three fit without a search box or a "more" button
    expect(screen.queryByRole("button", { name: /Show .* more/ })).toBeNull();
    expect(screen.queryByLabelText("Search people and things")).toBeNull();
  });

  it("names both ends and falls back to the raw value for an unknown id", async () => {
    getJSON.mockResolvedValue({
      entities: WORLD.entities,
      edges: [
        { id: "r1", from: "e1", verb: "depends_on", to: "e2" },
        { id: "r2", from: "e1", verb: "knows", to: "ghost" },
      ],
      relation_count: 2,
    });
    render(<WorldV2 />);
    await loaded();
    expect(rowsOf(CONNECTIONS).map((li) => li.textContent)).toEqual(["Ada depends on AGEZT", "Ada knows ghost"]);
  });

  it("counts connections from relation_count, and from the rows when it is absent", async () => {
    const heading = () => screen.getByRole("heading", { name: "How they connect" }).parentElement!.textContent;
    getJSON.mockResolvedValue({ ...WORLD, relation_count: 5 });
    const first = render(<WorldV2 />);
    await loaded();
    expect(heading()).toContain("5");
    first.unmount();

    getJSON.mockResolvedValue({
      entities: WORLD.entities,
      edges: [WORLD.edges[0], { id: "r2", from: "e3", verb: "relates_to", to: "e1" }],
    });
    render(<WorldV2 />);
    await loaded();
    expect(heading()).toContain("2");
  });

  it("does not say that nothing is connected when only the count came", async () => {
    getJSON.mockResolvedValue({ entities: WORLD.entities, edges: [], relation_count: 5 });
    render(<WorldV2 />);
    await loaded();
    expect(screen.getByText("The connections did not come with this answer.")).toBeTruthy();
    expect(screen.queryByText("Nothing is connected yet.")).toBeNull();
  });

  it("shows the loading state until the first read settles and disables Refresh meanwhile", async () => {
    const d = deferred<unknown>();
    getJSON.mockReturnValueOnce(d.promise);
    render(<WorldV2 />);

    expect(screen.getByText("Loading world…")).toBeTruthy();
    const refresh = () => screen.getByRole("button", { name: "Refresh world model" }) as HTMLButtonElement;
    expect(refresh().disabled).toBe(true);
    await act(async () => d.resolve(WORLD));
    await loaded();
    expect(screen.queryByText("Loading world…")).toBeNull();
    expect(refresh().disabled).toBe(false);
  });

  it("says what failed and reads again from Try again and from Refresh", async () => {
    getJSON.mockRejectedValueOnce(new Error("daemon down")).mockResolvedValueOnce(WORLD);
    render(<WorldV2 />);

    expect(await screen.findByText("The world could not be read")).toBeTruthy();
    expect(screen.getByText("daemon down")).toBeTruthy();
    expect(screen.queryByText("Nobody and nothing yet")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await loaded();
    expect(screen.queryByText("The world could not be read")).toBeNull();
    expect(getJSON).toHaveBeenCalledTimes(2);

    getJSON.mockResolvedValueOnce({ entities: [], edges: [], relation_count: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Refresh world model" }));
    expect(await screen.findByText("Nobody and nothing yet")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(3);
    expect(pager.reload).toHaveBeenCalled();
  });

  it("keeps the page while it is read again, and when that fails", async () => {
    getJSON.mockResolvedValueOnce(WORLD).mockRejectedValueOnce(new Error("daemon down"));
    render(<WorldV2 />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Refresh world model" }));
    expect(screen.queryByText("Loading world…")).toBeNull();
    expect(await screen.findByText("daemon down")).toBeTruthy();
    expect(rowsOf(THINGS)).toHaveLength(3);
  });
});

describe("WorldV2 — the kinds, the search and the picture", () => {
  it("filters by kind and back to all", async () => {
    render(<WorldV2 />);
    await loaded();

    const chips = screen.getByRole("group", { name: "Filter entities by kind" });
    expect(within(chips).getByRole("button", { name: /^All/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(chips).getByRole("button", { name: /^Project/ }));
    expect(within(chips).getByRole("button", { name: /^Project/ }).getAttribute("aria-pressed")).toBe("true");
    expect(rowsOf(THINGS).map((li) => li.textContent)).toEqual(["AGEZTProject, 1 connection"]);

    fireEvent.click(within(chips).getByRole("button", { name: /^All/ }));
    expect(rowsOf(THINGS)).toHaveLength(3);
  });

  it("offers no kinds when everything is of one kind", async () => {
    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { id: "e2", name: "Bob", kind: "person" },
      ],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await loaded();
    expect(screen.queryByRole("group", { name: "Filter entities by kind" })).toBeNull();
    expect(screen.getByText("Nothing is connected yet.")).toBeTruthy();
  });

  it("draws the picture only with two that have an id, and offers no change without one", async () => {
    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { name: "Ghost", kind: "person" },
      ],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await loaded();
    expect(screen.queryByTestId("world-graph")).toBeNull();
    expect(within(screen.getByText("Ghost").closest("li")!).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: "Change Ada" })).toBeTruthy();
  });

  it("says so when the picture leaves some out", async () => {
    getJSON.mockResolvedValue({
      entities: Array.from({ length: 41 }, (_, i) => ({ id: `e${i}`, name: `E ${i}`, kind: "person" })),
      edges: [],
    });
    render(<WorldV2 />);
    await loaded();
    expect(screen.getByText("The 40 best connected of 41. The list below has them all.")).toBeTruthy();
  });

  it("says that nobody is known yet, and offers to add the first one", async () => {
    getJSON.mockResolvedValue({ entities: [], edges: [], relation_count: 0 });
    render(<WorldV2 />);

    expect(await screen.findByText("Nobody and nothing yet")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add something" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Connect two" })).toBeNull();
    expect(screen.queryByTestId("world-graph")).toBeNull();
    expect(screen.queryByRole("list", { name: THINGS })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "Export to a file" }).getAttribute("aria-disabled")).toBe("true");
  });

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

  it("searches names and kinds, together with the kind that is picked", async () => {
    getJSON.mockResolvedValue(FIVE);
    render(<WorldV2 />);
    const input = await screen.findByLabelText("Search people and things");

    fireEvent.change(input, { target: { value: "repo" } });
    await waitFor(() => expect(rowsOf(THINGS)).toHaveLength(2));
    expect(within(list(THINGS)).getByText("kernel")).toBeTruthy();
    expect(within(list(THINGS)).queryByText("Alice")).toBeNull();

    fireEvent.change(input, { target: { value: "zzz" } });
    expect(await screen.findByText("Nothing matches “zzz”.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: THINGS })).toBeNull();

    const chips = screen.getByRole("group", { name: "Filter entities by kind" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Project/ }));
    expect(await screen.findByText("Nothing matches “zzz” among “project”.")).toBeTruthy();
  });
});

describe("WorldV2 — forgetting entities and relations", () => {
  it("confirms entity forget with the shared sentence, posts world/forget and reloads", async () => {
    render(<WorldV2 />);
    await loaded();

    pick("More for Ada", "Forget");

    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/world/forget", { id: "e1" }));
    expect(confirm).toHaveBeenCalledWith(worldForgetEntityConfirm("Ada"));
    expect(toast).toHaveBeenCalledWith("Forgot “Ada”", "success");
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("does not post when the confirmation is declined", async () => {
    confirm.mockResolvedValue(false);
    render(<WorldV2 />);
    await loaded();

    pick("More for Ada", "Forget");
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).not.toHaveBeenCalled();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("toasts a failed entity forget and does not reload", async () => {
    postAction.mockRejectedValueOnce(new Error("forget failed"));
    render(<WorldV2 />);
    await loaded();

    pick("More for Ada", "Forget");
    await waitFor(() => expect(toast).toHaveBeenCalledWith("forget failed", "error"));
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("confirms relation forget naming the edge, posts world/forget and reloads", async () => {
    render(<WorldV2 />);
    await loaded();

    pick("More for Ada owns AGEZT", "Forget this connection");

    await waitFor(() => expect(postAction).toHaveBeenCalledWith("/api/world/forget", { id: "r1" }));
    expect(confirm).toHaveBeenCalledWith(worldForgetRelationConfirm("Ada", "owns", "AGEZT"));
    expect(toast).toHaveBeenCalledWith("Connection forgotten", "success");
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });
});

describe("WorldV2 — the forms", () => {
  const openAdd = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add something" }));
    return screen.findByRole("dialog", { name: "Add something" });
  };

  it("adds one of the chosen kind and closes on success", async () => {
    render(<WorldV2 />);
    await loaded();
    const dialog = await openAdd();

    const kinds = within(dialog).getByRole("group", { name: "What it is" });
    expect(within(kinds).getByRole("button", { name: "Person" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(kinds).getByRole("button", { name: "Repo" }));

    const name = within(dialog).getByLabelText("Name");
    const add = within(dialog).getByRole("button", { name: "Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(name, { target: { value: "   " } });
    expect(add.disabled).toBe(true);
    fireEvent.change(name, { target: { value: "  agezt  " } });
    fireEvent.click(add);

    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/world/add", { name: "agezt", kind: "repo" }));
    expect(toast).toHaveBeenCalledWith("Added “agezt”", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("adds on Enter, a person unless told otherwise", async () => {
    render(<WorldV2 />);
    await loaded();
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.keyDown(within(dialog).getByLabelText("Name"), { key: "Enter" });
    await waitFor(() => expect(postJSON).toHaveBeenCalledWith("/api/world/add", { name: "Ada", kind: "person" }));
  });

  it("closes from Close without posting, and stays open when the add fails", async () => {
    render(<WorldV2 />);
    await loaded();
    fireEvent.click(within(await openAdd()).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();

    postJSON.mockRejectedValueOnce(new Error("nope"));
    const dialog = await openAdd();
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("nope", "error"));
    expect(screen.getByRole("dialog", { name: "Add something" })).toBeTruthy();
  });

  it("connects two with the chosen verb, and says the sentence first", async () => {
    render(<WorldV2 />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Connect two" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect two" });
    const connect = within(dialog).getByRole("button", { name: "Connect" }) as HTMLButtonElement;
    expect(connect.disabled).toBe(true);

    choose("First", "Ada");
    choose("Second", "Ada");
    expect(within(dialog).getByText("Choose two different ones.")).toBeTruthy();
    expect(connect.disabled).toBe(true);

    choose("Second", "AGEZT");
    choose("How", "depends on");
    expect(within(dialog).getByText("It will say: Ada depends on AGEZT.")).toBeTruthy();
    fireEvent.click(connect);
    await waitFor(() =>
      expect(postAction).toHaveBeenCalledWith("/api/world/relate", { from: "Ada", verb: "depends_on", to: "AGEZT" }),
    );
    expect(toast).toHaveBeenCalledWith("Ada depends on AGEZT", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("cannot connect with only one known", async () => {
    getJSON.mockResolvedValue({ entities: [{ id: "e1", name: "Solo", kind: "person" }], edges: [], relation_count: 0 });
    render(<WorldV2 />);
    await loaded();
    expect((screen.getByRole("button", { name: "Connect two" }) as HTMLButtonElement).disabled).toBe(true);
  });

  const openEdit = async (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: `Change ${name}` }));
    return screen.findByRole("dialog", { name });
  };
  const field = (dialog: HTMLElement, label: string) => within(dialog).getByLabelText(label) as HTMLInputElement;

  it("shows what is known, saves the whole of it and reads again", async () => {
    render(<WorldV2 />);
    await loaded();
    const dialog = await openEdit("Ada");

    expect(field(dialog, "Other names").value).toBe("the boss");
    expect(field(dialog, "Fact 1, what").value).toBe("role");
    expect(field(dialog, "Fact 1, value").value).toBe("owner");
    // what the daemon knows it by is there to read, not to change
    expect(within(dialog).getByText("Person")).toBeTruthy();
    expect(within(dialog).getByText("e1")).toBeTruthy();
    expect(within(dialog).getByText(/^3; it grows/)).toBeTruthy();

    fireEvent.change(field(dialog, "Other names"), { target: { value: " the boss ,  , lead " } });
    fireEvent.change(field(dialog, "Fact 1, value"), { target: { value: "chief" } });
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

  it("adds and removes facts and posts only those that remain", async () => {
    render(<WorldV2 />);
    await loaded();
    const dialog = await openEdit("Ada");

    fireEvent.click(within(dialog).getByRole("button", { name: "Add a fact" }));
    fireEvent.change(field(dialog, "Fact 2, what"), { target: { value: "tz" } });
    fireEvent.change(field(dialog, "Fact 2, value"), { target: { value: "UTC" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove fact 1" }));
    expect(field(dialog, "Fact 1, what").value).toBe("tz");

    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/world/edit", { id: "e1", aliases: ["the boss"], attrs: { tz: "UTC" } }),
    );
  });

  it("fills in several names and facts in order, and hints when there are none", async () => {
    getJSON.mockResolvedValue({
      entities: [
        { id: "e1", name: "Ada", kind: "person", aliases: ["a", "b"], attrs: { brief: "morning", tz: "UTC" } },
        { id: "e2", name: "X", kind: "person", attrs: {} },
      ],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await loaded();

    const ada = await openEdit("Ada");
    expect(field(ada, "Other names").value).toBe("a, b");
    expect([1, 2].map((i) => [field(ada, `Fact ${i}, what`).value, field(ada, `Fact ${i}, value`).value])).toEqual([
      ["brief", "morning"],
      ["tz", "UTC"],
    ]);
    fireEvent.click(within(ada).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(within(await openEdit("X")).getByText(/^None yet/)).toBeTruthy();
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
    await loaded();

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [fakeFile(fileText)] } });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Imported 2 entries and 1 connection", "success"),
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
    await loaded();

    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [fakeFile(fileText)] },
    });

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Imported 1 of 2 entries and 0 of 1 connection", "success"),
    );
    expect(postJSON).toHaveBeenCalledTimes(2);
  });

  it("says that an unreadable file could not be imported and posts nothing", async () => {
    const { container } = render(<WorldV2 />);
    await loaded();

    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [fakeFile("not json")] },
    });

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0]).toMatch(/^Could not import the file:/);
    expect(toast.mock.calls[0][1]).toBe("error");
    expect(postJSON).not.toHaveBeenCalled();
    expect(postAction).not.toHaveBeenCalled();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("opens the hidden file picker from the menu", async () => {
    const { container } = render(<WorldV2 />);
    await loaded();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => {});
    pick("More actions", "Import from a file");
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("exports the same document worldExportJSON writes", async () => {
    render(<WorldV2 />);
    await loaded();

    pick("More actions", "Export to a file");
    expect(downloadText).toHaveBeenCalledTimes(1);
    const [name, text, mime] = downloadText.mock.calls[0];
    expect(name).toBe("agezt-world.json");
    expect(mime).toBe("application/json");
    expect(JSON.parse(text)).toEqual(JSON.parse(worldExportJSON(WORLD.entities, WORLD.edges)));
  });

  it("agrees with the shared summary and tone helpers on every import outcome", () => {
    const partial = { entities: 2, importedEntities: 1, relations: 1, importedRelations: 0 };
    expect(worldImportSummary(partial)).toBe("Imported 1 of 2 entries and 0 of 1 connection");
    expect(worldImportTone(partial)).toBe("success");
    expect(worldImportTone({ entities: 1, importedEntities: 0, relations: 0, importedRelations: 0 })).toBe("error");
  });
});

describe("WorldV2 — the history", () => {
  const row = (label: string, over = {}) => ({ seq: 1, op: "create", what: "entity", label, ts_unix_ms: 1, ...over });

  it("tells each operation as a sentence and never prints a field of the wrong type", async () => {
    pager.paged = [
      row("e1 owns e2", { seq: 9, what: "relation", ts_unix_ms: 1700000000000 }),
      row("Notes [project]", { seq: 8, ts_unix_ms: null }),
      { seq: 7, op: 42, what: "entity", label: "typed wrong" },
      { seq: 6, entity_type: "entity", entity_id: "e1", field: "name" },
    ];
    render(<WorldV2 />);
    await loaded();

    expect(pager.lastLimit).toBe(50);
    const said = rowsOf(HISTORY).map((li) => li.querySelector("span")!.textContent);
    expect(said).toEqual([
      "Learned: Ada owns AGEZT",
      "Learned: Notes (project)",
      "Changed: typed wrong",
      "Changed: something without a name",
    ]);
    expect(rowsOf(HISTORY)[0].querySelector("time")!.textContent).not.toBe("");
    expect(rowsOf(HISTORY)[1].querySelector("time")!.textContent).toBe("");
  });

  it("loads the next part, says when it is busy and keeps the rows when that fails", async () => {
    pager.paged = [row("Ada")];
    pager.hasMore = true;
    const first = render(<WorldV2 />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Load 50 more" }));
    expect(pager.loadMore).toHaveBeenCalledTimes(1);
    first.unmount();

    pager.loadingMore = true;
    const second = render(<WorldV2 />);
    await loaded();
    expect((screen.getByRole("button", { name: "Loading…" }) as HTMLButtonElement).disabled).toBe(true);
    second.unmount();

    pager.loadingMore = false;
    pager.moreError = "more failed";
    render(<WorldV2 />);
    await loaded();
    expect(screen.getByText("Could not load more: more failed")).toBeTruthy();
    expect(rowsOf(HISTORY)).toHaveLength(1);
  });

  it("tells empty, not loaded so far, loading and unread apart", async () => {
    const empty = "Nothing has been written yet.";
    const a = render(<WorldV2 />);
    await loaded();
    expect(screen.getByText(empty)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load 50 more" })).toBeNull();
    a.unmount();

    pager.hasMore = true;
    const b = render(<WorldV2 />);
    await loaded();
    expect(screen.getByText("Nothing in the part loaded so far.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 50 more" })).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();
    b.unmount();

    pager.hasMore = false;
    pager.loading = true;
    const c = render(<WorldV2 />);
    await loaded();
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();
    c.unmount();

    pager.loading = false;
    pager.error = "log down";
    render(<WorldV2 />);
    await loaded();
    expect(screen.getByText("The history could not be read: log down")).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();
  });

  it("keeps the rows it has while it is read again", async () => {
    pager.paged = [row("Ada")];
    pager.loading = true;
    render(<WorldV2 />);
    await loaded();
    expect(rowsOf(HISTORY)).toHaveLength(1);
  });
});

describe("WorldV2 — long lists", () => {
  const manyEntities = Array.from({ length: 61 }, (_, i) => ({ id: `e${i}`, name: `Entity ${i}`, kind: "person" }));
  const manyEdges = Array.from({ length: 61 }, (_, i) => ({ id: `r${i}`, from: `e${i}`, verb: "relates_to", to: "e1" }));
  const more = () => screen.queryAllByRole("button", { name: "Show 1 more" });

  it("shows sixty of each and the rest on request", async () => {
    getJSON.mockResolvedValue({ entities: manyEntities, edges: manyEdges, relation_count: manyEdges.length });
    render(<WorldV2 />);
    await loaded();
    expect(rowsOf(THINGS)).toHaveLength(60);
    expect(rowsOf(CONNECTIONS)).toHaveLength(60);
    expect(more()).toHaveLength(2);

    fireEvent.click(more()[0]);
    expect(rowsOf(THINGS)).toHaveLength(61);
    expect(rowsOf(CONNECTIONS)).toHaveLength(60);
    fireEvent.click(more()[0]);
    expect(rowsOf(CONNECTIONS)).toHaveLength(61);
    expect(more()).toHaveLength(0);
  });

  it("starts from the top again when the search or the kind changes", async () => {
    getJSON.mockResolvedValue({
      entities: [...manyEntities, { id: "p1", name: "Project One", kind: "project" }],
      edges: [],
      relation_count: 0,
    });
    render(<WorldV2 />);
    await loaded();
    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(rowsOf(THINGS)).toHaveLength(62);

    fireEvent.change(screen.getByLabelText("Search people and things"), { target: { value: "Entity" } });
    await waitFor(() => expect(rowsOf(THINGS)).toHaveLength(60));
    fireEvent.click(more()[0]);
    expect(rowsOf(THINGS)).toHaveLength(61);

    const chips = screen.getByRole("group", { name: "Filter entities by kind" });
    fireEvent.click(within(chips).getByRole("button", { name: /^Person/ }));
    await waitFor(() => expect(rowsOf(THINGS)).toHaveLength(60));
    expect(more()).toHaveLength(1);
  });
});

// ─────────────── one copy of the rules, one copy of the dialogs ───────────────

describe("the World row and its shared dialogs share one copy of the rules", () => {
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

  it("wires WorldV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/knowledge/world")');
    // the default export the lazy chunk hands the shell must be WorldV2 itself
    expect(app).toMatch(
      /import\("@\/components\/v2\/knowledge\/world"\)\.then\(\(m\) => \(\{ default: m\.WorldV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "world" \? \(\s*<WorldV2 \/>\s*\) :/);

  });
});
