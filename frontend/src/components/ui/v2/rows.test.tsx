// @vitest-environment jsdom
// The V2 detail row — the rule it carries, and the one thing it must not do.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7c is the first panel that moves up (the AgentDetail Model panel), and
// it prints its facts through this row. The row has exactly one rule of its
// own — an absent value prints nothing — and that rule is easy to break in the
// two directions that both look correct: a row that prints an empty value (the
// operator reads a fact that was never said) and a row that treats `0` as
// absent (the operator is told a number is missing when it is zero).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DetailRow } from "@/components/ui/v2/rows";

afterEach(cleanup);

describe("the V2 detail row", () => {
  it("prints the label and the value beside it", () => {
    const { container } = render(<DetailRow label="task type" value="ops" />);

    expect(screen.getByText("task type")).toBeTruthy();
    expect(screen.getByText("ops")).toBeTruthy();
    // The label LEADS: a row that printed the value first would still contain
    // both words, and a reader would have to guess which is which.
    expect(container.textContent).toBe("task typeops");
  });

  it("prints nothing when the daemon did not say", () => {
    const { container } = render(
      <>
        <DetailRow label="null value" value={null} />
        <DetailRow label="undefined value" value={undefined} />
        <DetailRow label="blank value" value="" />
      </>,
    );

    expect(container.innerHTML).toBe("");
  });

  it("prints a zero, because a zero is an answer", () => {
    render(<DetailRow label="fallback hops" value={0} />);

    expect(screen.getByText("0")).toBeTruthy();
  });

  it("prints a value that is a node, not only text", () => {
    render(<DetailRow label="primary model" value={<span data-testid="chip">gpt-5</span>} />);

    expect(screen.getByTestId("chip").textContent).toBe("gpt-5");
  });
});
