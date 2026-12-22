// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { Input } from "@/components/ui/v2/input";

afterEach(cleanup);

describe("Input", () => {
  it("is a real text control that forwards its props and its ref", () => {
    const ref = React.createRef<HTMLInputElement>();
    render(<Input ref={ref} aria-label="Agent name" placeholder="e.g. researcher" value="" onChange={() => {}} />);
    const input = screen.getByRole("textbox", { name: "Agent name" });
    expect(ref.current).toBe(input);
    expect(input.getAttribute("placeholder")).toBe("e.g. researcher");
  });

  it("reports what the operator types", () => {
    const seen: string[] = [];
    render(<Input aria-label="Slug" onChange={(e) => seen.push(e.target.value)} />);
    fireEvent.change(screen.getByRole("textbox", { name: "Slug" }), { target: { value: "ops" } });
    expect(seen).toEqual(["ops"]);
  });

  it("lets a caller's className extend the primitive's own classes", () => {
    render(<Input aria-label="Key" className="font-mono" />);
    const input = screen.getByRole("textbox", { name: "Key" });
    expect(input.className).toContain("font-mono");
    expect(input.className).toContain("text-ink-primary");
  });
});
