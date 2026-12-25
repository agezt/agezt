// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { HealthV2 } from "@/components/v2/observe/health";
import { healthLink, sortHealth } from "@/lib/health";
import { NAV } from "@/nav";

let answer: () => Promise<unknown>;
vi.mock("@/app/api", () => ({ getJSON: (path: string) => (path === "/api/health" ? answer() : Promise.reject(new Error(path))) }));
afterEach(cleanup);

const ok = { name: "tools", status: "OK", detail: "30 registered" };
const warn = { name: "model provider", status: "WARN", detail: "none set up", hint: "run it" };
const fail = { name: "disk", status: "FAIL", detail: "1% free", hint: "free some" };

describe("health", () => {
  it("shows what needs someone first, with where to act", async () => {
    answer = () => Promise.resolve({ checks: [ok, warn, fail] });
    render(<HealthV2 />);
    const rows = within(await screen.findByRole("list", { name: "Needs attention" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Disk spaceBroken1% freeFree someBackup",
      "Model providerWorth a lookNone set upRun itSetup",
    ]);
    expect(screen.getByRole("link", { name: "Setup" }).getAttribute("href")).toBe("#setup");
    expect(within(screen.getByRole("list", { name: "Fine" })).getByText("30 registered")).toBeTruthy();
    expect(screen.queryByText("All is well")).toBeNull();
  });

  it("does not call a daemon that gave no answer healthy, and tries again", async () => {
    answer = () => Promise.reject(new Error("504"));
    render(<HealthV2 />);
    expect(await screen.findByText("The checks could not be made")).toBeTruthy();
    expect(screen.queryByText("All is well")).toBeNull();
    answer = () => Promise.resolve({ checks: [ok] });
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("All is well")).toBeTruthy();
  });

  it("does not call it well when nothing was checked", async () => {
    answer = () => Promise.resolve({ checks: [] });
    render(<HealthV2 />);
    expect(await screen.findByText("Nothing was checked")).toBeTruthy();
    expect(screen.queryByText("All is well")).toBeNull();
  });

  it("counts a verdict it does not know as a problem, and links only to pages that exist", () => {
    expect(sortHealth([{ name: "x", status: "ODD", detail: "" }]).problems).toHaveLength(1);
    for (const name of ["model provider", "provider routing", "budget", "schedules", "standing", "agents", "disk", "mesh", "netguard", "approvals (HITL)", "channels", "halt state"]) {
      expect(NAV.some((v) => `#${v.id}` === healthLink(name)?.href), name).toBe(true);
    }
  });
});
