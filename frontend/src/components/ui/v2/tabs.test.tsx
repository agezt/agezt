// @vitest-environment jsdom
// The V2 tab strip's two additions — the count badge and the panels.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7b is the first surface that swaps PANELS under a `ViewTabs` strip (the
// AgentDetail shell), and the first that carries a COUNT on a tab. Both were
// additive: the shell's nav rows pass no children and no badge, and their
// behaviour must not move. Nothing pinned either addition, and the two things
// that could silently rot are the ones a test has to ask about:
//
//   - a strip with fewer than two items and no panels still renders NOTHING —
//     the guard a nav row with one view relies on;
//   - the panels are Radix `Tabs.Content`, so an inactive panel is not in the
//     DOM and the open one is announced as a `tabpanel` wired to its trigger.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ViewTabPanel, ViewTabs, type TabItem } from "@/components/ui/v2/tabs";

beforeAll(() => {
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

const ITEMS: TabItem[] = [
  { id: "overview", label: "Overview" },
  { id: "activity", label: "Activity" },
];

describe("the V2 tab strip", () => {
  it("renders nothing for a row with a single view and no panels", () => {
    const { container } = render(
      <ViewTabs value="only" items={[{ id: "only", label: "Only" }]} onValueChange={() => {}} label="One row" />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("renders a single-view strip when it has a panel to show", () => {
    // The guard above is for a nav row with one view and nothing under it. A
    // strip that carries a PANEL has something to draw even with one tab, and a
    // guard that hid it would hide the panel the surface asked for.
    render(
      <ViewTabs value="only" items={[{ id: "only", label: "Only" }]} onValueChange={() => {}} label="One row">
        <ViewTabPanel value="only">the only panel</ViewTabPanel>
      </ViewTabs>,
    );
    expect(screen.getByRole("tab", { name: "Only" })).toBeTruthy();
    expect(screen.getByText("the only panel")).toBeTruthy();
  });

  it("carries a count inside the trigger, and only where one is given", () => {
    render(
      <ViewTabs
        value="overview"
        items={[{ id: "overview", label: "Overview" }, { id: "activity", label: "Activity", badge: <span>3</span> }]}
        onValueChange={() => {}}
        label="Sections"
      />,
    );
    const tabs = within(screen.getByRole("tablist", { name: "Sections" })).getAllByRole("tab");
    expect(tabs[0].textContent).toBe("Overview");
    expect(tabs[1].textContent).toBe("Activity3");
  });

  it("keeps only the open panel in the DOM, and wires it to its trigger", () => {
    render(
      <ViewTabs value="overview" items={ITEMS} onValueChange={() => {}} label="Sections">
        <ViewTabPanel value="overview">the overview</ViewTabPanel>
        <ViewTabPanel value="activity">the activity</ViewTabPanel>
      </ViewTabs>,
    );

    expect(screen.getByText("the overview")).toBeTruthy();
    expect(screen.queryByText("the activity")).toBeNull();
    const panel = screen.getByRole("tabpanel");
    const trigger = screen.getByRole("tab", { name: "Overview" });
    expect(panel.getAttribute("aria-labelledby")).toBe(trigger.id);
    expect(trigger.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("switches panels through the strip's own onValueChange", async () => {
    const onValueChange = vi.fn();
    render(
      <ViewTabs value="overview" items={ITEMS} onValueChange={onValueChange} label="Sections">
        <ViewTabPanel value="overview">the overview</ViewTabPanel>
        <ViewTabPanel value="activity">the activity</ViewTabPanel>
      </ViewTabs>,
    );

    // A tab is selected on pointer-down — the event a real click starts with.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Activity" }));
    await waitFor(() => expect(onValueChange).toHaveBeenCalledWith("activity"));
  });
});
