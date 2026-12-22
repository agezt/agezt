// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Advanced, Disclosure } from "@/components/ui/v2/disclosure";

afterEach(cleanup);

describe("Disclosure", () => {
  it("keeps children mounted when collapsed (queryable) and reports the trigger collapsed", () => {
    render(
      <Disclosure summary="Details">
        <p>folded fact</p>
      </Disclosure>,
    );
    // Children are in the DOM even while collapsed (so tests + lazy data survive).
    expect(screen.getByText("folded fact")).toBeTruthy();
    const trigger = screen.getByRole("button", { name: /Details/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("toggles aria-expanded on click and names the region it controls", () => {
    render(
      <Disclosure summary="Diagnostics">
        <p>diag</p>
      </Disclosure>,
    );
    const trigger = screen.getByRole("button", { name: /Diagnostics/ });
    const region = document.getElementById(trigger.getAttribute("aria-controls") || "");
    expect(region).not.toBeNull();
    expect(region!.textContent).toContain("diag");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("honors defaultOpen", () => {
    render(
      <Disclosure summary="Open" defaultOpen>
        <p>shown</p>
      </Disclosure>,
    );
    expect(screen.getByRole("button", { name: /Open/ }).getAttribute("aria-expanded")).toBe("true");
  });

  it("follows the controlled open state and reports the next value", () => {
    const onOpenChange = vi.fn();
    render(
      <Disclosure summary="Controlled" open={false} onOpenChange={onOpenChange}>
        <p>body</p>
      </Disclosure>,
    );
    const trigger = screen.getByRole("button", { name: /Controlled/ });
    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    // The parent owns the state: a click without a re-render keeps it closed.
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("Advanced renders its label and is collapsed by default", () => {
    render(
      <Advanced>
        <p>power knobs</p>
      </Advanced>,
    );
    const trigger = screen.getByRole("button", { name: /Advanced/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("power knobs")).toBeTruthy();
  });
});
