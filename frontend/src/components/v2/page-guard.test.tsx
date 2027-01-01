// @vitest-environment jsdom
import { Suspense, lazy } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageGuard } from "./page-guard";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("keeps a page whose part is gone after an update from taking the console away", async () => {
  const Gone = lazy(() => Promise.reject(new TypeError("Failed to fetch dynamically imported module: /assets/old.js")));
  render(<><nav>menu</nav><PageGuard><Suspense><Gone /></Suspense></PageGuard></>);
  expect(await screen.findByText(/AGEZT was updated or is not running/)).toBeTruthy();
  expect(screen.getByText("menu")).toBeTruthy();
});

it("says what went wrong on a page that breaks", () => {
  const Broken = () => {
    throw new Error("no such row");
  };
  render(<PageGuard><Broken /></PageGuard>);
  expect(screen.getByText("no such row")).toBeTruthy();
  expect(screen.getByText(/other pages still work/)).toBeTruthy();
});
