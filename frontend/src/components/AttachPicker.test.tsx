// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { getJSON } = vi.hoisted(() => ({ getJSON: vi.fn() }));
vi.mock("@/app/api", () => ({ getJSON }));

import { AttachPicker } from "@/components/AttachPicker";

afterEach(() => {
  cleanup();
  getJSON.mockReset();
});

const settle = () => new Promise((r) => setTimeout(r, 40));

it("reads an empty list once, and says that it is empty", async () => {
  getJSON.mockResolvedValue({ skills: [] });
  render(<AttachPicker selectedIds={new Set()} onPick={() => {}} onClose={() => {}} />);
  expect(await screen.findByText("There are none yet.")).toBeTruthy();
  await settle();
  expect(getJSON).toHaveBeenCalledTimes(1);
});

it("says that a list could not be read, and reads it again only when asked", async () => {
  getJSON.mockRejectedValue(new Error("offline"));
  render(<AttachPicker selectedIds={new Set()} onPick={() => {}} onClose={() => {}} />);
  expect((await screen.findByRole("alert")).textContent).toContain("offline");
  expect(screen.queryByText("There are none yet.")).toBeNull();
  await settle();
  expect(getJSON).toHaveBeenCalledTimes(1);
  getJSON.mockResolvedValue({ skills: [] });
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("There are none yet.")).toBeTruthy();
});
