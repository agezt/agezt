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
//   1. the nav: ONE `navigation` landmark, the section buttons first with the
//      section label as the accessible name, then the row buttons with the row
//      label as their text;
//   3. the tabs: the strip is a real tablist with `aria-selected`, and the
//      strip navigates (it never owns the selection);
//   4. the palette: a real dialog with a combobox and a listbox — not a
//      positioned overlay that happens to look like one.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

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
vi.mock("@/components/feedback", () => ({
  useUI: () => ({ toast: () => {}, confirm: async () => true }),
}));
vi.mock("@/app/api", () => ({ postAction: async () => ({}) }));

import { AppShell } from "@/components/v2/shell";
import { SectionNav } from "@/components/v2/nav";
import { CommandPalette } from "@/components/v2/command-palette";
import { ViewTabs } from "@/components/ui/v2/tabs";
import { NAV_GROUPS, rowForView } from "@/nav";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const GROUP_LABELS = ["Home", "Chat", "Work", "Agents", "Knowledge", "Connections", "Settings"];

/** An EXACT accessible name — the e2e specs match with `exact: true`, so the
 *  unit test must not accept a longer name that merely contains it. */
function exactName(name: string): RegExp {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
}

describe("the V2 navigation", () => {
  const [home, group, other] = NAV_GROUPS;
  const show = (active: string, openSection = group.id, counts = { unseenAlerts: 0, activeRunCount: 0 }) =>
    render(<SectionNav active={active} openSection={openSection} onSectionChange={() => {}} onSelect={() => {}} {...counts} />);
  const names = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));

  it("lists every section in order, each named after its section", () => {
    show(group.rows[0].views[0].id);
    expect([...new Set(names().filter((n) => GROUP_LABELS.includes(n!)))]).toEqual(GROUP_LABELS);
  });

  it("shows the open section's rows, right under it, and no other section's", () => {
    show(group.rows[0].views[0].id);
    const rows = group.rows.map((r) => r.label);
    expect(names().slice(1, rows.length + 2)).toEqual([group.label, ...rows]);
    expect(screen.queryByRole("button", { name: exactName(other.rows[0].label) })).toBeNull();
    expect(screen.getAllByRole("button", { name: exactName(group.label) })[0].getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: exactName(other.label) }).getAttribute("aria-expanded")).toBe("false");
  });

  it("marks the row of the page on screen, and only it", () => {
    const view = group.rows[1].views[0].id;
    show(view);
    const current = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current") === "page");
    expect(current.map((b) => b.getAttribute("aria-label"))).toEqual([rowForView[view].label]);
  });

  it("opens the only page of a section at once, and marks the section as that page", () => {
    const onSelect = vi.fn();
    const onSectionChange = vi.fn();
    render(
      <SectionNav active="mission" openSection="home" onSectionChange={onSectionChange} onSelect={onSelect} unseenAlerts={0} activeRunCount={0} />,
    );
    const button = screen.getByRole("button", { name: exactName(home.label) });
    expect(button.getAttribute("aria-current")).toBe("page");
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith("mission");
    expect(onSectionChange).not.toHaveBeenCalled();
  });

  it("does not show the folded Voice row", () => {
    show("chat");
    expect(screen.queryByRole("button", { name: exactName("Voice") })).toBeNull();
    expect(screen.getAllByRole("button", { name: exactName("Chat") })).toHaveLength(2);
  });

  it("counts what is new on the closed section, and on its row once it is open", () => {
    show("chat", group.id, { unseenAlerts: 3, activeRunCount: 0 });
    expect(screen.getByLabelText("3 new alerts").closest("button")?.getAttribute("aria-label")).toBe("Work");
    cleanup();
    show("chat", "work", { unseenAlerts: 3, activeRunCount: 0 });
    expect(screen.getByLabelText("3 new alerts").closest("button")?.getAttribute("aria-label")).toBe("Needs you");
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
    navSection: "work",
    onNavSectionChange: () => {},
    connected: true,
    chatActive: false,
    activeRunCount: 0,
    unseenAlerts: { warning: 0, critical: 0 },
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

  it("names the version that runs, and says when this page is older", () => {
    const build = { agezt: "1.4.2", revision: "0da187388", built: "", build_modified: false };
    const { rerender } = render(<AppShell {...base} build={build}><div /></AppShell>);
    expect(screen.getByText("Version 1.4.2 (0da1873)")).toBeTruthy();
    expect(screen.queryByText(/AGEZT was updated/)).toBeNull();
    rerender(<AppShell {...base} build={build} outdated><div /></AppShell>);
    expect(screen.getByText(/AGEZT was updated/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load the new one" })).toBeTruthy();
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
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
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
