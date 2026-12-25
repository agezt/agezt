// @vitest-environment jsdom
// The Mind tab's skills list — the strings, the window and the share write.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7e moves the Mind tab up. The skills list is the memory list's twin —
// 60-row window, a share write, a 200-character clip — with one thing the twin
// does not have: a status badge. The legacy row coloured that badge with the
// RUN-status rule, so `quarantined` and `active` were the same grey word; the
// tone is asserted here so the mapping cannot quietly regress to grey.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { MindSkills } from "@/components/v2/fleet/agent-mind-skills";
import { type SkillLite } from "@/lib/agentdetail";

afterEach(cleanup);

function skill(over: Partial<SkillLite> = {}): SkillLite {
  return {
    id: "s1",
    name: "Alpha",
    description: "sorts the morning queue",
    status: "active",
    triggers: ["cron:0 3 * * *"],
    ...over,
  };
}

function list(props: Partial<React.ComponentProps<typeof MindSkills>> = {}) {
  return render(
    <MindSkills
      skills={[skill()]}
      busy={false}
      onAction={() => {}}
      onManage={() => {}}
      {...props}
    />,
  );
}

describe("the skills list's states", () => {
  it("waits with a labelled loading state, not an empty list", () => {
    list({ skills: null });

    expect(screen.getByText("Loading skills…")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("names the empty state and says how to leave it", () => {
    list({ skills: [] });

    expect(screen.getByText("No private skills")).toBeTruthy();
    expect(
      screen.getByText(
        "Skills authored privately for this agent appear here. Share one to make it available fleet-wide.",
      ),
    ).toBeTruthy();
  });
});

describe("the skills list's rows", () => {
  it("prints the status, the name, the description and every trigger", () => {
    list({ skills: [skill({ triggers: ["cron:0 3 * * *", "event:dm:ops"] })] });

    expect(screen.getByText("active")).toBeTruthy();
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("sorts the morning queue")).toBeTruthy();
    expect(screen.getByText("cron:0 3 * * *")).toBeTruthy();
    expect(screen.getByText("event:dm:ops")).toBeTruthy();
  });

  it("clips a description at 200 characters and no further", () => {
    list({ skills: [skill({ description: "b".repeat(300) })] });

    expect(screen.getByText(`${"b".repeat(199)}…`)).toBeTruthy();
    expect(screen.queryByText("b".repeat(300))).toBeNull();
  });

  it("colours the status by what it means, not by a run's vocabulary", () => {
    const { unmount } = list({ skills: [skill({ status: "active" })] });
    expect(screen.getByText("active").className).toContain("status-good");
    unmount();

    list({ skills: [skill({ status: "quarantined" })] });
    // The legacy badge came from the run-status rule, which knew neither word
    // and printed both in default grey. A quarantined bundle is the row an
    // operator is scanning for.
    expect(screen.getByText("quarantined").className).toContain("status-bad");
  });

  it("leaves a status this console does not know in the neutral tone", () => {
    list({ skills: [skill({ status: "unheard-of" })] });

    expect(screen.getByText("unheard-of").className).toContain("text-ink-secondary");
  });

  it("prints no badge for a skill with no status", () => {
    list({ skills: [skill({ status: undefined })] });

    expect(screen.queryByText("active")).toBeNull();
    expect(screen.getByText("Alpha")).toBeTruthy();
  });
});

describe("the skills list's share write", () => {
  it("posts the skill's id to the share path and names it in the sentence", () => {
    const onAction = vi.fn();
    list({ onAction });

    fireEvent.click(screen.getByTitle("Share with the whole fleet"));

    expect(onAction).toHaveBeenCalledWith("/api/skill/share", { id: "s1" }, "shared Alpha");
  });

  it("keeps the button's word visible, and refuses the write while one is in flight", () => {
    const onAction = vi.fn();
    list({ busy: true, onAction });

    expect(screen.getByText("Share")).toBeTruthy();
    const share = screen.getByTitle("Share with the whole fleet") as HTMLButtonElement;
    expect(share.disabled).toBe(true);
    fireEvent.click(share);
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe("the skills list's window", () => {
  function many(n: number): SkillLite[] {
    return Array.from({ length: n }, (_, i) => skill({ id: `s${i}`, name: `skill ${i}` }));
  }

  it("renders sixty rows and says how much list is left", () => {
    list({ skills: many(61) });

    expect(screen.getAllByRole("listitem")).toHaveLength(60);
    expect(screen.getByText("60 of 61 skills")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load 1 more" })).toBeTruthy();
  });

  it("grows one window at a time and says when the list is drained", () => {
    list({ skills: many(61) });

    fireEvent.click(screen.getByRole("button", { name: "Load 1 more" }));

    expect(screen.getAllByRole("listitem")).toHaveLength(61);
    expect(screen.getByText("— end of skills —")).toBeTruthy();
  });

  it("draws no load-more row for a list that fits the window", () => {
    list({ skills: many(3) });

    expect(screen.queryByRole("button", { name: /^Load / })).toBeNull();
  });
});

describe("the skills list's hand-off", () => {
  it("opens the Skills page", () => {
    const onManage = vi.fn();
    list({ onManage });

    fireEvent.click(screen.getByRole("button", { name: /Open Skills/ }));
    expect(onManage).toHaveBeenCalledWith("skills");
  });
});
