// @vitest-environment jsdom
// The V2 stat tile's three additions — the line under the number, the live dot
// and the sparkline.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7b moved the AgentDetail shell onto this tile, and the shell's glance
// layer says three things the tile could not say before: WHEN the number was
// last seen (`sub`), whether it is live right now (`pulse`), and where it has
// been (`trend`). Those three are exactly what the legacy `MetricWidget`
// carried, so a tile that did not have them would have moved the surface and
// lost information. Nothing pinned them: the shell's own tests assert the sub
// line, but a mutation that dropped the dot or the sparkline would have
// survived every gate.
//
// The sparkline is also pinned for WHAT IT IS PAINTED WITH: the legacy widget
// spelled `var(--good)` and friends in the stroke, so a theme could not move
// it. This one is `currentColor`, which takes the tone's token.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StatTile } from "@/components/ui/v2/tiles";

afterEach(cleanup);

describe("the V2 stat tile", () => {
  it("prints the line under the number, and nothing when there is none", () => {
    const { unmount } = render(<StatTile label="Spend today" value="$0.0000" sub="uncapped" />);
    expect(screen.getByText("uncapped")).toBeTruthy();
    unmount();

    render(<StatTile label="Spend today" value="$0.0000" />);
    expect(screen.queryByText("uncapped")).toBeNull();
  });

  it("draws the live dot only for a live measurement", () => {
    const { container, unmount } = render(<StatTile label="Presence" value="running" />);
    expect(container.querySelector(".animate-pulse")).toBeNull();
    unmount();

    const live = render(<StatTile label="Presence" value="running" pulse />);
    expect(live.container.querySelectorAll(".animate-pulse")).toHaveLength(1);
  });

  it("draws the sparkline only when there is a trend to draw", () => {
    const { container, unmount } = render(<StatTile label="Runs" value={3} trend={[1]} />);
    // One point is not a line.
    expect(container.querySelector("svg")).toBeNull();
    unmount();

    const trended = render(<StatTile label="Runs" value={3} tone="accent" trend={[1, 4, 2]} />);
    const svg = trended.container.querySelector("svg");
    expect(svg).toBeTruthy();
    // Painted in the tone's own ink, so a theme that changes the tone moves the
    // line with it — the legacy widget's `var(--good)` stroke could not.
    expect(svg?.getAttribute("class")).toContain("text-accent");
    expect(svg?.innerHTML).toContain("currentColor");
    expect(svg?.innerHTML).not.toContain("var(--");
  });

  it("keeps the tooltip as the explanation of what the number counts", () => {
    const { container } = render(<StatTile label="Runs" value={3} hint="runs started as this agent" />);
    expect(container.firstElementChild?.getAttribute("title")).toBe("runs started as this agent");
  });
});
