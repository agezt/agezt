// @vitest-environment jsdom
// The trigger chip — one mode, one label, one icon.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7d moved the chip (and the map of seven icons it switches on) out of
// `features/agents/components/Fleet.tsx` into the V2 primitive layer, because the
// Overview panel draws it and R2 forbids `components/` from importing a feature.
// `src/ds.v2.test.ts` holds it to existing exactly once; this file holds it to
// still meaning what it meant:
//
//   * every mode the daemon can report has an icon — a mode with no entry would
//     render `undefined` as a component and crash the surface that drew it;
//   * the whole `mode · label` pair is the title, which is what makes the
//     truncated label safe.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { TRIGGER_ICON, TriggerChip } from "@/components/ui/v2/trigger-chip";

afterEach(cleanup);

/** The seven modes `lib/fleet.ts` can name. */
const MODES = ["cron", "event", "webhook", "cadence", "continuous", "manual", "delegation"] as const;

describe("TriggerChip", () => {
  it("has an icon for every mode the daemon can report", () => {
    expect(Object.keys(TRIGGER_ICON).sort()).toEqual([...MODES].sort());
    for (const mode of MODES) {
      expect(TRIGGER_ICON[mode], mode).toBeTruthy();
    }
  });

  it("prints the daemon's own label and keeps the pair as the title", () => {
    render(<TriggerChip mode="cron" label="0 3 * * *" />);

    expect(screen.getByText("0 3 * * *")).toBeTruthy();
    // The label is clipped on a narrow card; the title is what a clip loses.
    expect(screen.getByTitle("cron · 0 3 * * *")).toBeTruthy();
  });

  it("draws the mode's icon, hidden from the accessibility tree", () => {
    const { container } = render(<TriggerChip mode="event" label="dm:ops" />);

    const icon = container.querySelector("svg");
    expect(icon?.getAttribute("class") ?? "").toContain("lucide-zap");
    // The icon repeats the title; announced twice it would be noise.
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
  });

  it("switches the icon with the mode, not with the label", () => {
    const { container } = render(<TriggerChip mode="delegation" label="0 3 * * *" />);

    expect(container.querySelector("svg")?.getAttribute("class") ?? "").toContain("lucide-share");
  });
});
