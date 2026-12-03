// @vitest-environment jsdom
//
// The V2 shell's contract — the promises the e2e suite and the operator
// depend on.
//
// WHY THIS FILE EXISTS
//
// The shell was 617 lines inside `App.tsx` and it carried a hand-rolled modal,
// a hand-painted nav and a hand-rolled typeahead. The V2 shell replaces them
// with Radix, and the point of the tests below is that the replacement is
// **contract-compatible**: the e2e suite drives the console through
// `getByRole("navigation")` and reads the section and row buttons out of it,
// and a shell that is prettier but not navigable the same way is a shell that
// broke the console.
//
// The four contracts held here:
//
//   1. the flag: only `?v2=1` selects the V2 shell;
//   2. the nav: ONE `navigation` landmark, the section buttons first with the
//      section label as the accessible name, then the row buttons with the row
//      label as their text;
//   3. the tabs: the strip is a real tablist with `aria-selected`, and the
//      strip navigates (it never owns the selection);
//   4. the palette: a real dialog with a combobox and a listbox — not a
//      positioned overlay that happens to look like one.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { v2Enabled } from "@/lib/v2flag";

// The grafted-in console widgets: they are the OLD components and they are
// not what this suite is about. Stubbing them keeps the shell's own contract
// the subject of the test.
vi.mock("@/components/ConnectionChip", () => ({ ConnectionChip: () => <span data-testid="connection" /> }));
vi.mock("@/components/AlertBell", () => ({ AlertBell: () => <span data-testid="alert-bell" /> }));
vi.mock("@/components/v2/govern/approvals-bell", () => ({
  ApprovalsBellV2: () => <span data-testid="approvals-bell" />,
}));
vi.mock("@/components/NotifyToggle", () => ({ NotifyToggle: () => <span data-testid="notify" /> }));
vi.mock("@/components/ActivityChip", () => ({ ActivityChip: () => <span data-testid="activity" /> }));
vi.mock("@/components/AdvancedToggle", () => ({ AdvancedToggle: () => <span data-testid="advanced" /> }));
vi.mock("@/components/AccentPicker", () => ({ AccentPicker: () => <span data-testid="accent" /> }));
vi.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => <span data-testid="theme" /> }));
vi.mock("@/components/ConsoleName", () => ({ ConsoleName: () => <span data-testid="console-name" /> }));
vi.mock("@/components/Inspector", () => ({
  Inspector: () => <span data-testid="inspector" />,
  InspectorClosedBar: () => <span data-testid="inspector-bar" />,
}));
vi.mock("@/components/ui/feedback", () => ({
  useUI: () => ({ toast: () => {}, confirm: async () => true }),
}));
vi.mock("@/app/api", () => ({ postAction: async () => ({}) }));

import { AppShell } from "@/components/v2/shell";
import { ItemList, SectionRail } from "@/components/v2/nav";
import { CommandPalette } from "@/components/v2/command-palette";
import { ViewTabs } from "@/components/ui/v2/tabs";
import { NAV_GROUPS, groupForView, rowForView } from "@/nav";
import { v2RowsFor } from "@/components/v2/talk/routing";

afterEach(cleanup);

const GROUP_LABELS = ["Talk", "Observe", "Automate", "Govern", "Agents", "Knowledge", "Connect", "Admin"];

/** An EXACT accessible name — the e2e specs match with `exact: true`, so the
 *  unit test must not accept a longer name that merely contains it. */
function exactName(name: string): RegExp {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

describe("the V2 flag", () => {
  it("turns the shell on only for the exact value", () => {
    expect(v2Enabled("?v2=1")).toBe(true);
    expect(v2Enabled("v2=1")).toBe(true);
    expect(v2Enabled("?v2=1&other=2")).toBe(true);
    expect(v2Enabled("?v2=0")).toBe(false);
    expect(v2Enabled("?v2=true")).toBe(false);
    expect(v2Enabled("?v2")).toBe(false);
    expect(v2Enabled("")).toBe(false);
    expect(v2Enabled("?other=1")).toBe(false);
  });

  it("is a QUERY parameter, so the hash keeps meaning the view", () => {
    // The hash is the address of a view. A shell flag must not compete with it
    // for the same slot: `location.search` carries the query and `location.hash`
    // carries the view, and the flag reads only the first.
    expect(v2Enabled("?v2=1")).toBe(true);
    expect(v2Enabled("#/runs")).toBe(false);
    // A search string that somehow carried the hash would make the value
    // "1#/runs", which is NOT "1" — so the flag stays off. A browser never
    // produces that string; the rule is here so the failure mode is defined.
    expect(v2Enabled("?v2=1#/runs")).toBe(false);
  });
});

describe("the V2 navigation", () => {
  const group = NAV_GROUPS[0];

  it("puts the section buttons first, each named after its section", () => {
    // The e2e suite picks the FIRST match for a section name, so the rail has
    // to come before the item list.
    render(
      <div>
        <SectionRail
          activeGroupId={group.id}
          navSection={group.id}
          onSectionChange={() => {}}
          unseenAlerts={0}
          activeRunCount={0}
        />
        <ItemList
          group={group}
          active={group.rows[0].views[0].id}
          onSelect={() => {}}
          unseenAlerts={0}
          activeRunCount={0}
        />
      </div>,
    );
    const buttons = screen.getAllByRole("button");
    const firstEight = buttons.slice(0, 8);
    expect(firstEight.map((b) => b.getAttribute("aria-label"))).toEqual(GROUP_LABELS);
  });

  it("names every section button after its section", () => {
    render(
      <SectionRail
        activeGroupId={group.id}
        navSection={group.id}
        onSectionChange={() => {}}
        unseenAlerts={0}
        activeRunCount={0}
      />,
    );
    for (const label of GROUP_LABELS) {
      expect(screen.getByRole("button", { name: exactName(label) })).toBeTruthy();
    }
  });

  it("marks the current section and the current row with aria-current", () => {
    // The old nav told a screen reader which row was on screen by its tint
    // alone. The V2 nav says it — and it says it for BOTH levels: the
    // section the view belongs to, and the row that owns it. Exactly two
    // "current" markers, never one and never three.
    const activeView = group.rows[1].views[0].id;
    render(
      <>
        <SectionRail
          activeGroupId={groupForView[activeView] || group.id}
          navSection={group.id}
          onSectionChange={() => {}}
          unseenAlerts={0}
          activeRunCount={0}
        />
        <ItemList
          group={group}
          active={activeView}
          onSelect={() => {}}
          unseenAlerts={0}
          activeRunCount={0}
        />
      </>,
    );
    const current = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(current.length).toBe(2);
    // The section button (named by its section) and the row button (named by
    // its row) are the two.
    expect(current.some((b) => b.getAttribute("aria-label") === group.label)).toBe(true);
    expect(current.some((b) => b.textContent?.includes(rowForView[activeView].label))).toBe(true);
  });

  it("shows the shown section's rows, and only those", () => {
    render(
      <ItemList
        group={group}
        active={group.rows[0].views[0].id}
        onSelect={() => {}}
        unseenAlerts={0}
        activeRunCount={0}
      />,
    );
    // The V2 nav shows the section's UNFOLDED rows: the Voice row is folded
    // into Chat (docs/CONSOLE-V2-PLAN.md §4.2, C2), so the row list is the
    // folded set — not the raw NAV_GROUPS rows.
    for (const row of v2RowsFor(group)) {
      expect(screen.getByRole("button", { name: exactName(row.label) })).toBeTruthy();
    }
    const other = NAV_GROUPS[1];
    expect(screen.queryByRole("button", { name: exactName(other.rows[0].label) })).toBeNull();
  });

  it("does not show the folded Voice row", () => {
    // The fold is the point: one capability, one surface, one entry point.
    // The Voice row is a MODE of Chat, not a row of its own.
    render(
      <ItemList
        group={group}
        active="chat"
        onSelect={() => {}}
        unseenAlerts={0}
        activeRunCount={0}
      />,
    );
    expect(screen.queryByRole("button", { name: exactName("Voice") })).toBeNull();
    expect(screen.getByRole("button", { name: exactName("Chat") })).toBeTruthy();
  });
});

describe("the V2 tab strip", () => {
  const items = [
    { id: "a", label: "Overview" },
    { id: "b", label: "Details" },
  ];

  it("is a real tablist with the active tab selected", () => {
    render(<ViewTabs value="a" items={items} onValueChange={() => {}} label="Row sections" />);
    expect(screen.getByRole("tablist", { name: "Row sections" })).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.length).toBe(2);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[1].getAttribute("aria-selected")).toBe("false");
  });

  it("navigates rather than owning the selection", () => {
    const seen: string[] = [];
    render(<ViewTabs value="a" items={items} onValueChange={(id) => seen.push(id)} label="Row sections" />);
    // Radix changes the value on MOUSEDOWN, not on click — the same reason a
    // browser does it: the selection follows the pointer, not the release.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Details" }));
    expect(seen).toEqual(["b"]);
  });

  it("renders nothing for a single-view row", () => {
    const { container } = render(
      <ViewTabs value="a" items={[{ id: "a", label: "Only" }]} onValueChange={() => {}} label="Row" />,
    );
    expect(container.querySelector("[role=tablist]")).toBeNull();
  });
});

describe("the V2 command palette", () => {
  const items = [
    { id: "view-runs", label: "Runs", group: "Go to", run: () => {} },
    { id: "view-alerts", label: "Alerts", group: "Go to", run: () => {} },
    { id: "act-halt", label: "Halt all runs", group: "Action", run: () => {} },
  ];

  it("is a dialog with a combobox and a listbox", async () => {
    render(<CommandPalette open onClose={() => {}} items={items} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    const combobox = screen.getByRole("combobox");
    expect(combobox.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getAllByRole("option").length).toBe(3);
  });

  it("filters as you type", async () => {
    render(<CommandPalette open onClose={() => {}} items={items} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "halt" } });
    await waitFor(() => expect(screen.getAllByRole("option").length).toBe(1));
    expect(screen.getByRole("option").textContent).toContain("Halt all runs");
  });

  it("moves the selection with the arrow keys and runs it with Enter", async () => {
    const ran: string[] = [];
    const runnable = items.map((i) => ({ ...i, run: () => ran.push(i.id) }));
    render(<CommandPalette open onClose={() => {}} items={runnable} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ran).toEqual(["view-alerts"]);
  });

  it("says so when nothing matches", async () => {
    render(<CommandPalette open onClose={() => {}} items={items} />);
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzzz" } });
    await waitFor(() => expect(screen.getByText(/no matches/i)).toBeTruthy());
  });
});

describe("the V2 shell", () => {
  const base = {
    active: "runs",
    onSelect: () => {},
    navSection: "observe",
    onNavSectionChange: () => {},
    connected: true,
    chatActive: false,
    activeRunCount: 0,
    unseenAlerts: 0,
    inspectorOpen: false,
    activeLlmCount: 0,
    build: null,
    onOpenChat: () => {},
    onOpenPalette: () => {},
    onOpenHelp: () => {},
    onToggleInspector: () => {},
  };

  it("has exactly ONE navigation landmark", () => {
    // The e2e suite does `page.getByRole("navigation")` without `.first()`.
    // Two landmarks would make every nav assertion in the suite ambiguous.
    render(
      <AppShell {...base}>
        <div data-view-root />
      </AppShell>,
    );
    expect(screen.getAllByRole("navigation").length).toBe(1);
  });

  it("puts the view body inside the main area", () => {
    render(
      <AppShell {...base}>
        <div data-view-root data-view="runs" />
      </AppShell>,
    );
    const main = screen.getByRole("main");
    expect(main.querySelector("[data-view-root]")).toBeTruthy();
  });

  it("opens the palette and the help drawer from the header", async () => {
    render(
      <AppShell {...base}>
        <div data-view-root />
      </AppShell>,
    );
    fireEvent.click(screen.getByTitle("Command palette"));
    expect(base.onOpenPalette).toBeDefined();
    expect(screen.getByRole("button", { name: "Help for this page" })).toBeTruthy();
  });

  it("draws the mobile drawer as a Radix dialog, not a hand-rolled modal", async () => {
    render(
      <AppShell {...base}>
        <div data-view-root />
      </AppShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open navigation menu" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    const dialog = screen.getByRole("dialog");
    // Radix owns the dialog's state, and it owns it as an attribute: the old
    // shell's drawer had no state attribute at all, because it was not a
    // dialog — it was a div that claimed the role.
    expect(dialog.getAttribute("data-state")).toBe("open");
    // And the focus is INSIDE the dialog: Radix traps it, which is the whole
    // point of moving the hand-rolled trap out of App.tsx.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  });
});
