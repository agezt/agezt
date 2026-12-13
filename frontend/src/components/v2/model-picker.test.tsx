// @vitest-environment jsdom
// The shared V2 model picker — the one implementation every surface that chooses
// a model draws (the Talk composer and the Council's seat editor).
//
// WHY THIS FILE EXISTS
//
// V2-3d-4 moved the picker out of `components/v2/talk/composer.tsx` so the
// Council's seat editor could use the same one. A second copy would have been a
// second rule about WHICH models are offered, and that rule is not cosmetic: a
// model whose provider has no key cannot run, so offering it is a trap.
//
// Nothing pinned it. Both surfaces' tests answered `/api/catalog` with an empty
// catalog, so the filter that enforces the rule had nothing to filter and a
// mutation that deleted it would have survived every gate. This file pins it,
// and the three behaviours around it:
//
//   - only CREDENTIALED models are offered, and the id that comes back is the
//     model's id — not its display name;
//   - the catalog is read when the picker OPENS, not when it mounts: a surface
//     that draws one picker per seat must not fire one catalog read per seat per
//     render, and a stale list is worse than a fresh one;
//   - a catalog that cannot be read, or offers nothing runnable, says so instead
//     of crashing or silently offering a model that cannot run.
//
// V2-3e-6b adds the roster form, whose model field can hold a NAMED FALLBACK
// CHAIN (`@name`) as well as a model id. `allowChains` is additive and off by
// default, so the witnesses below pin BOTH arms: a surface that did not ask for
// chains is not offered one, and a surface that did gets the daemon's own
// references — never a chain's display name, which the governor cannot route.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { getJSON } = vi.hoisted(() => ({ getJSON: vi.fn() }));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
}));

import { ModelPicker } from "@/components/v2/model-picker";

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
// A BLOCK body, deliberately — not `() => getJSON.mockReset()`. Vitest calls a
// function a `beforeEach` RETURNS as a teardown once the test is over, so the
// expression form hands it the mock itself: with `mockRejectedValue` armed, that
// call answers with a rejected promise nobody handles, and every test in the
// file fails with the daemon's error — pointing at a hook that never threw.
beforeEach(() => {
  getJSON.mockReset();
});

/** One provider whose key is present, and one whose key is not. */
const CATALOG = {
  providers: [
    {
      id: "keyed-co",
      name: "Keyed Co",
      credentialed: true,
      models: [{ id: "runs-fine", name: "Runs Fine" }],
    },
    {
      id: "unkeyed-co",
      name: "Unkeyed Co",
      credentialed: false,
      models: [{ id: "cannot-run", name: "Cannot Run" }],
    },
  ],
};

describe("the shared V2 model picker", () => {
  it("offers only the models whose provider has a key", async () => {
    getJSON.mockResolvedValue(CATALOG);
    render(<ModelPicker value="" onChange={() => {}} label="Choose the model for Planner" />);

    fireEvent.click(screen.getByRole("button", { name: "Choose the model for Planner" }));
    const listbox = await screen.findByRole("listbox");

    expect(within(listbox).getByRole("option", { name: /Runs Fine/ })).toBeTruthy();
    // The trap the rule exists to avoid: a model that cannot run must not be a
    // choice, however good it looks in the catalog.
    expect(within(listbox).queryByRole("option", { name: /Cannot Run/ })).toBeNull();
  });

  it("chooses a model by its id, and closes", async () => {
    getJSON.mockResolvedValue(CATALOG);
    const onChange = vi.fn();
    render(<ModelPicker value="" onChange={onChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    fireEvent.click(await screen.findByRole("option", { name: /Runs Fine/ }));

    // The id is what the daemon routes on — the display name is not.
    expect(onChange).toHaveBeenCalledWith("runs-fine");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("reads the catalog when the picker opens, not when it mounts", async () => {
    getJSON.mockResolvedValue(CATALOG);
    render(<ModelPicker value="" onChange={() => {}} />);

    // The seat editor draws one picker per seat: a read at mount would be one
    // catalog read per seat per render.
    expect(getJSON).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/catalog"));
  });

  it("says so when the catalog offers nothing it can run", async () => {
    getJSON.mockResolvedValue({
      providers: [CATALOG.providers[1]],
    });
    render(<ModelPicker value="" onChange={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    expect(await screen.findByText("no models in the catalog")).toBeTruthy();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("offers nothing when the catalog cannot be read, instead of crashing", async () => {
    // The read fails. A picker that crashed here would take the whole seat
    // editor down with it; one that offered a stale list would offer a model the
    // daemon may no longer route. "Nothing" is the only honest answer.
    getJSON.mockRejectedValue(new Error("daemon unreachable"));
    render(<ModelPicker value="" onChange={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    expect(await screen.findByText("no models in the catalog")).toBeTruthy();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("names the seat it is choosing for, and shows what is chosen", () => {
    render(<ModelPicker value="gpt-4o" onChange={() => {}} label="Choose the model for Planner" />);

    const trigger = screen.getByRole("button", { name: "Choose the model for Planner" });
    expect(trigger.textContent).toContain("gpt-4o");
  });

  it("shows what the surface is running when nothing is chosen", () => {
    render(<ModelPicker value="" onChange={() => {}} activeModel="claude-opus" />);

    expect(screen.getByRole("button", { name: "Choose model" }).textContent).toContain("claude-opus");
  });
});

describe("the picker's named fallback chains", () => {
  /** Two chains, one of which runs a model this catalog also offers. */
  const CHAINS = {
    chains: {
      fast: ["runs-fine", "gpt-4o-mini"],
      thorough: ["cannot-run"],
      empty: null,
    },
    default: "fast",
  };

  /** Answer the catalog and the chains from their own paths. */
  function seed(chains: unknown = CHAINS) {
    getJSON.mockImplementation((path: string) =>
      Promise.resolve(path === "/api/chains" ? chains : CATALOG),
    );
  }

  it("offers no chain to a surface that did not ask for one", async () => {
    // The composer and the Council's seat editor choose a MODEL ID. A chain
    // offered to them would be a value their surface never meant to carry.
    seed();
    render(<ModelPicker value="" onChange={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");

    expect(within(listbox).queryByRole("group", { name: "Fallback chains" })).toBeNull();
    expect(within(listbox).queryByRole("option", { name: /fast/ })).toBeNull();
    // And the chains were never read at all — a surface that cannot hold one
    // pays nothing for the feature.
    await waitFor(() => expect(getJSON).toHaveBeenCalledWith("/api/catalog"));
    expect(getJSON).not.toHaveBeenCalledWith("/api/chains");
  });

  it("offers the daemon's own chains as @name references", async () => {
    seed();
    const onChange = vi.fn();
    render(<ModelPicker value="" onChange={onChange} allowChains />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");
    const group = await within(listbox).findByRole("group", { name: "Fallback chains" });

    // Name order, so the list does not reshuffle when the daemon answers.
    const names = within(group)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(names[0]).toContain("empty");
    expect(names[1]).toContain("fast");
    expect(names[2]).toContain("thorough");
    // A chain with a null ladder is a real chain with no models — the daemon
    // allows that, and the picker must not drop it or crash on it.
    expect(names[0]).toContain("0 models");
    expect(names[1]).toContain("2 models");
    expect(names[2]).toContain("1 model");

    fireEvent.click(within(group).getByRole("option", { name: /fast/ }));
    // The token is what the governor expands at run time — not the chain's name.
    expect(onChange).toHaveBeenCalledWith("@fast");
  });

  it("finds a chain by a model it would run", async () => {
    seed();
    render(<ModelPicker value="" onChange={() => {}} allowChains />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "gpt-4o-mini" } });

    // The chain that would run it is the only answer — the model itself is not
    // in this catalog, so without the chain's own models as search words the
    // operator would be told nothing matches.
    const options = await within(listbox).findAllByRole("option");
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain("fast");
  });

  it("keeps every model when the chains cannot be read", async () => {
    // Chains are an ADDITION to the catalog, never a precondition for it: a
    // daemon that cannot answer `/api/chains` must still offer every model it
    // can run, or a chains endpoint taking a moment would empty the picker.
    getJSON.mockImplementation((path: string) =>
      path === "/api/chains" ? Promise.reject(new Error("chains unavailable")) : Promise.resolve(CATALOG),
    );
    render(<ModelPicker value="" onChange={() => {}} allowChains />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");

    expect(within(listbox).getByRole("option", { name: /Runs Fine/ })).toBeTruthy();
    expect(within(listbox).queryByRole("group", { name: "Fallback chains" })).toBeNull();
  });

  it("names a chosen chain on the trigger, and reads nothing before the picker opens", () => {
    // The legacy picker read `/api/chains` at MOUNT to print the chain's model
    // count. This one does not — a surface that draws one picker per row must
    // not fire one read per row per render — so the trigger names the chain and
    // the count arrives with the first open.
    seed();
    render(<ModelPicker value="@fast" onChange={() => {}} allowChains />);

    expect(getJSON).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Choose model" }).textContent).toContain("⛓ fast");
  });
});

describe("the picker's daemon default", () => {
  // V2-3e-7c: the AgentDetail model card is the surface's ONLY model editor
  // now, so it must be able to do what the panel's own editor could — put an
  // agent back on the daemon's routing. That is the empty string, and it is
  // offered only to a surface whose field can hold it.
  it("offers no default to a surface that did not ask for one", async () => {
    getJSON.mockResolvedValue(CATALOG);
    render(<ModelPicker value="" onChange={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");

    // A composer must run a model: "no model" is not a value it can hold, and
    // offering it would be a choice the surface cannot honour.
    expect(within(listbox).queryByRole("option", { name: /Daemon default/ })).toBeNull();
  });

  it("leads the list with the default, and choosing it clears the override", async () => {
    getJSON.mockResolvedValue(CATALOG);
    const onChange = vi.fn();
    render(<ModelPicker value="runs-fine" onChange={onChange} allowDefault />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");
    const options = within(listbox).getAllByRole("option");

    // It LEADS: an operator clearing an override should not have to search for
    // the one choice that is not in the catalog.
    expect(options[0].textContent).toContain("Daemon default");
    fireEvent.click(options[0]);

    // The empty string IS "no override" on the wire.
    expect(onChange).toHaveBeenCalledWith("");
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  });

  it("says what the surface is currently running", async () => {
    getJSON.mockResolvedValue(CATALOG);
    render(<ModelPicker value="" onChange={() => {}} allowDefault activeModel="claude-opus" />);

    fireEvent.click(screen.getByRole("button", { name: "Choose model" }));
    const listbox = await screen.findByRole("listbox");

    expect(within(listbox).getByRole("option", { name: /Daemon default/ }).textContent).toContain(
      "currently claude-opus",
    );
  });
});
