// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Face } from "@/components/Face";
import { CREW_COLOURS, crewClass, faceShape, FACE_SHAPES } from "@/lib/agent";

afterEach(cleanup);
const mood = (c: HTMLElement) => c.querySelector("svg")?.getAttribute("data-mood");

describe("an agent's face", () => {
  it("shows the agent's state", () => {
    const { container, rerender } = render(<AgentAvatar slug="ops" />);
    expect(mood(container)).toBe("idle");
    rerender(<AgentAvatar slug="ops" status="running" />);
    expect(mood(container)).toBe("working");
    rerender(<AgentAvatar slug="ops" status="sleeping" />);
    expect(mood(container)).toBe("asleep");
  });

  it("takes a retired agent's colour away", () => {
    const { container } = render(<AgentAvatar slug="ops" status="retired" />);
    expect(container.querySelector("svg")?.getAttribute("style")).toContain("--line-control");
  });

  it("is decoration beside a name and an image where it stands alone", () => {
    const { container } = render(<Face slug="ops" />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    render(<Face slug="ops" mood="asking" label="Ops is asking" />);
    expect(screen.getByRole("img", { name: "Ops is asking" })).toBeTruthy();
  });

  it("keeps an agent's look and spreads many agents over every colour and shape", () => {
    expect(crewClass("ops")).toBe(crewClass("ops"));
    const slugs = Array.from({ length: 400 }, (_, i) => `agent-${i}`);
    expect(new Set(slugs.map(crewClass)).size).toBe(CREW_COLOURS);
    expect(new Set(slugs.map(faceShape)).size).toBe(FACE_SHAPES.length);
  });
});
