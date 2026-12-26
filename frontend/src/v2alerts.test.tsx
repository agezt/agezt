// @vitest-environment jsdom
// The Alerts page and the bell read one feed: what the page shows is what the bell
// counted, and looking at it clears the count.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AgentEvent } from "@/app/events";
import { useAlertFeed } from "@/app/alerts";
import { AlertBell } from "@/components/AlertBell";
import { AlertsV2 } from "@/components/v2/observe/alerts";

let live: (e: AgentEvent) => void = () => {};
const subscribe = (fn: (e: AgentEvent) => void) => {
  live = fn;
  return () => {};
};
vi.mock("@/app/events", () => ({ useEvents: () => ({ subscribe }) }));

let answer: () => Promise<unknown>;
vi.mock("@/app/api", () => ({ getJSON: (path: string) => (path === "/api/alerts" ? answer() : Promise.reject(new Error(path))) }));

const NOW = Date.now();
const failed = (seq: number, minutesAgo: number, reason: string): AgentEvent => ({
  seq,
  id: `e${seq}`,
  kind: "task.failed",
  ts_unix_ms: NOW - minutesAgo * 60_000,
  correlation_id: `run-${seq}`,
  payload: { reason },
});

const nameOf = (slug: string) => (slug === "builder" ? "Bob the Builder" : slug);

function Console({ page }: { page: boolean }) {
  const feed = useAlertFeed(nameOf);
  return (
    <>
      <AlertBell unseen={feed.unseen} />
      {page && <AlertsV2 feed={feed} />}
    </>
  );
}

describe("alerts", () => {
  it("names the agent whose repair failed", async () => {
    answer = async () => ({
      events: [{ seq: 9, id: "e9", kind: "info", subject: "doctor.auto_repair", ts_unix_ms: NOW, payload: { agent: "builder", mode: "degraded", phase: "failed", error: "timeout" } }],
      more: false,
    });
    render(<Console page />);
    expect(await screen.findByText("A doctor could not repair Bob the Builder")).toBeTruthy();
  });

  beforeEach(() => {
    localStorage.clear();
    answer = async () => ({ events: [failed(1, 60, "the model refused")], more: false });
  });
  afterEach(cleanup);

  it("counts what happened while the console was closed, until it is looked at", async () => {
    const { rerender, unmount } = render(<Console page={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alerts, 1 new" }));
    expect(location.hash).toBe("#alerts");

    rerender(<Console page />);
    expect(screen.getByText("the model refused")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "New" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the run" }).getAttribute("href")).toBe("#runs/run-1");
    expect(await screen.findByRole("button", { name: "Alerts" })).toBeTruthy();

    // Another problem comes in on another page, and a new window remembers the look.
    rerender(<Console page={false} />);
    act(() => live(failed(2, 0, "again")));
    expect(screen.getByRole("button", { name: "Alerts, 1 new" })).toBeTruthy();
    unmount();
    render(<Console page />);
    expect(await screen.findByText("the model refused")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "New" })).toBeNull();
  });

  it("says when nothing went wrong, and does not say it when it could not find out", async () => {
    answer = async () => ({ events: [], more: false });
    render(<Console page />);
    expect(await screen.findByText("No alerts")).toBeTruthy();
    cleanup();

    answer = async () => {
      throw new Error("down");
    };
    render(<Console page />);
    expect((await screen.findByRole("alert")).textContent).toContain("down");
    expect(screen.queryByText("No alerts")).toBeNull();
  });
});
