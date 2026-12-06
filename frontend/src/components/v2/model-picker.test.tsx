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
