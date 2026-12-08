// @vitest-environment jsdom
// The legacy Skills page.
//
// WHAT THIS FILE IS
//
// V2-3e-3 moves every rule the page drew into `lib/skills.ts` (tested in
// `src/lib/skills.test.ts`) and moves the author form into the SHARED dialog
// (`components/v2/fleet/skills-dialogs.tsx`, tested through the V2 row in
// `src/v2skills.test.tsx`). What is left here is the legacy LAYOUT's own
// behaviour — the cards, the stacked lifecycle bar, the two panels and the
// filter — and the one thing that must hold for a strangler: the page the
// console still serves opens the same dialog and reads the same rules.
//
// The rules are NOT re-tested here. A second copy of those assertions would be
// a second opinion about one rule, and the rule's own file is where a change to
// the rule has to be explained.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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
  authHeaders: (h?: HeadersInit) => new Headers(h),
}));

vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: (...a: unknown[]) => toast(...a), confirm: (...a: unknown[]) => confirm(...a) }),
}));

import { Skills } from "@/features/skills/components/Skills";

function metrics(m: Record<string, number> = {}) {
  return { failures: 0, last_used_ms: 0, shadow_evals: 0, shadow_wins: 0, successes: 0, uses: 0, ...m };
}

const LIBRARY = {
  skills: [
    {
      id: "s1",
      name: "deploy-release",
      status: "active",
      description: "ship a build",
      body: "step 1\nstep 2",
      triggers: ["deploy", "ship", "release", "tag"],
      metrics: metrics({ uses: 4, successes: 3 }),
    },
    { id: "s2", name: "triage-bug", status: "shadow", body: "label issues" },
    { id: "s3", name: "summarize-thread", status: "active", body: "tl;dr" },
    { id: "s4", name: "draft-standup", status: "draft", body: "morning note" },
    { id: "s5", name: "review-diff", status: "quarantined", body: "read a PR" },
  ],
};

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

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  postAction.mockReset();
  toast.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  postAction.mockResolvedValue({});
  postJSON.mockResolvedValue({ name: "deploy-release", status: "shadow" });
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/skills") return Promise.resolve(LIBRARY);
    if (path === "/api/skills/hygiene") return Promise.resolve({ idle: [] });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

afterEach(cleanup);

async function renderPage() {
  render(<Skills />);
  await waitFor(() => expect(screen.getByText("deploy-release")).toBeTruthy());
}

describe("the legacy skills page", () => {
  it("opens the SHARED author dialog, and Escape closes it", async () => {
    await renderPage();
    // The hand-rolled `SkillModal` this page used to draw is gone; what is left
    // is the one Radix implementation both shells open.
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Author skill/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(within(dialog).getByText("Author skill")).toBeTruthy();
    // The four folds are gone: six fields, drawn flat.
    expect(within(dialog).queryByRole("region")).toBeNull();

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("authors a skill through that dialog and closes it", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Author skill/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Skill name"), { target: { value: "deploy-release" } });
    fireEvent.change(within(dialog).getByLabelText("Body (the procedure)"), { target: { value: "ship it" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /Create skill/ }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/skill/import", { name: "deploy-release", body: "ship it" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("filters its cards once there are more than four, and counts what it matched", async () => {
    await renderPage();
    const input = screen.getByLabelText("Filter skills");
    expect(screen.queryByText("1/5")).toBeNull();
    fireEvent.change(input, { target: { value: "shadow" } });
    await waitFor(() => expect(screen.getByText("1/5")).toBeTruthy());
    fireEvent.change(input, { target: { value: "zzz" } });
    await waitFor(() => expect(screen.getByText(/no skills match/)).toBeTruthy());
  });

  it("draws a lifecycle bar whose segments add up, including the statuses it does not know", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/skills")
        return Promise.resolve({
          skills: [
            { id: "a", name: "one", status: "active", body: "x" },
            { id: "b", name: "two", status: "shadow", body: "x" },
            { id: "c", name: "three", status: "retired", body: "x" },
            { id: "d", name: "four", body: "x" },
          ],
        });
      if (path === "/api/skills/hygiene") return Promise.resolve({ idle: [] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<Skills />);
    await waitFor(() => expect(screen.getByText("one")).toBeTruthy());

    // The bar's segments are percentages of the whole library, so the two known
    // statuses plus the unknown segment must reach 100 — the property the
    // legacy bar broke by counting an unknown status and then not drawing it.
    const widths = Array.from(document.querySelectorAll<HTMLElement>("div[title]"))
      .map((el) => el.style.width)
      .filter((w) => w.endsWith("%"))
      .map((w) => Number(w.replace("%", "")));
    expect(widths.reduce((sum, w) => sum + w, 0)).toBeCloseTo(100, 5);

    expect(
      screen.getByText("2 skills carry a status this console does not know: 1 retired, 1 (none)."),
    ).toBeTruthy();
  });

  it("says how many proposals the workshop panel hid", async () => {
    const proposals = Array.from({ length: 7 }, (_, i) => ({
      id: `p${i}`,
      name: `proposal ${i}`,
      status: "draft",
      body: "steps",
    }));
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/skills") return Promise.resolve({ skills: proposals });
      if (path === "/api/skills/hygiene") return Promise.resolve({ idle: [] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<Skills />);
    await waitFor(() => expect(screen.getByText("Forge Workshop")).toBeTruthy());
    const panel = screen.getByText("Forge Workshop").closest("section")!;

    expect(within(panel).getByText("proposal 4")).toBeTruthy();
    expect(within(panel).queryByText("proposal 5")).toBeNull();
    expect(screen.getByText(/2 more proposals not shown/)).toBeTruthy();
  });

  it("says a failed hygiene read is a failure, and still draws the library", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/skills") return Promise.resolve(LIBRARY);
      if (path === "/api/skills/hygiene") return Promise.reject(new Error("hygiene unavailable"));
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<Skills />);
    await waitFor(() => expect(screen.getByText(/hygiene unavailable/)).toBeTruthy());
    expect(screen.getByText("could not be read")).toBeTruthy();
    expect(screen.getByText("deploy-release")).toBeTruthy();
  });

  it("retires an idle skill through the shared confirmation", async () => {
    getJSON.mockImplementation((path: string) => {
      if (path === "/api/skills") return Promise.resolve(LIBRARY);
      if (path === "/api/skills/hygiene")
        return Promise.resolve({ idle: [{ id: "s5", name: "review-diff", metrics: metrics() }] });
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    render(<Skills />);
    await waitFor(() => expect(screen.getByText("never used")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "retire" }));
    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(postAction).toHaveBeenCalledWith("/api/skill/quarantine", { id: "s5" });
  });

  it("says how many triggers a card hid instead of silently drawing three", async () => {
    await renderPage();
    expect(screen.getByText("triggers: deploy, ship, release +1 more")).toBeTruthy();
    expect(screen.getByText("all triggers: deploy, ship, release, tag")).toBeTruthy();
  });
});
