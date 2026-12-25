// @vitest-environment jsdom
// The Mind tab's file panel — the workdir fact, the disclosure, and the one read
// this panel still makes itself.
//
// WHY THIS FILE EXISTS
//
// V2-3e-7e moves the Mind tab up. Two of its three lists are windows over data
// the shell already read; this one is the exception — it fires
// `/api/skill/files` per bundle, on expand, and it has three outcomes that must
// stay distinct: the paths, "This skill came without files.", and the read's own error. A
// panel that swallowed the failure into an empty list would report a broken
// bundle as an empty one, which is the defect these tests are here to prevent.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { getJSON } = vi.hoisted(() => ({ getJSON: vi.fn() }));
vi.mock("@/app/api", () => ({ getJSON: (...a: unknown[]) => getJSON(...a) }));

import { MindFiles } from "@/components/v2/fleet/agent-mind-files";

beforeEach(() => getJSON.mockReset());
afterEach(cleanup);

const SKILL = { id: "sk1", name: "Alpha" };

describe("the file panel's workdir", () => {
  it("prints the agent's own subdir", () => {
    render(<MindFiles workdir="/srv/ops" skills={[]} />);

    expect(screen.getByText("Work folder")).toBeTruthy();
    expect(screen.getByText("/srv/ops")).toBeTruthy();
  });

  it("says the workspace root is the answer when there is no subdir", () => {
    render(<MindFiles skills={[]} />);

    expect(screen.getByText("The shared workspace")).toBeTruthy();
  });
});

describe("the file panel's bundle list", () => {
  it("waits with a labelled loading state while the skills feed is out", () => {
    render(<MindFiles workdir="/srv/ops" skills={null} />);

    expect(screen.getByText("Loading skills…")).toBeTruthy();
  });

  it("says an agent with no bundles owns none, rather than drawing an empty list", () => {
    render(<MindFiles workdir="/srv/ops" skills={[]} />);

    expect(screen.getByText("Files of its skills")).toBeTruthy();
    expect(screen.getByText("It has no skills of its own.")).toBeTruthy();
  });
});

describe("the file panel's disclosure", () => {
  it("reads a bundle's files only when that row is opened", async () => {
    getJSON.mockResolvedValue({ files: ["SKILL.md", "scripts/run.sh"] });
    render(<MindFiles workdir="/srv/ops" skills={[SKILL]} />);

    // Closed: nothing was read, so nothing can be stale.
    expect(getJSON).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));

    await waitFor(() => expect(screen.getByText("SKILL.md")).toBeTruthy());
    expect(screen.getByText("scripts/run.sh")).toBeTruthy();
    // The payload is the contract: the daemon takes `{ id }` and nothing else.
    expect(getJSON).toHaveBeenCalledWith("/api/skill/files", { id: "sk1" });
  });

  it("closes again on a second press", async () => {
    getJSON.mockResolvedValue({ files: ["SKILL.md"] });
    render(<MindFiles workdir="/srv/ops" skills={[SKILL]} />);

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    await waitFor(() => expect(screen.getByText("SKILL.md")).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));
    expect(screen.queryByText("SKILL.md")).toBeNull();
  });

  it("says a bundle has no files instead of an empty block", async () => {
    getJSON.mockResolvedValue({ files: [] });
    render(<MindFiles workdir="/srv/ops" skills={[SKILL]} />);

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));

    await waitFor(() => expect(screen.getByText("This skill came without files.")).toBeTruthy());
  });

  it("shows the read's error text, not an empty list", async () => {
    // ONE rejection for the ONE read under test: a persistent `mockRejectedValue`
    // leaves a second rejected promise behind that nothing claims, and vitest
    // reports that as an unhandled error for this file.
    getJSON.mockRejectedValueOnce(new Error("skill bundle is unreadable"));
    render(<MindFiles workdir="/srv/ops" skills={[SKILL]} />);

    fireEvent.click(screen.getByRole("button", { name: "Alpha" }));

    await waitFor(() => expect(screen.getByText("skill bundle is unreadable")).toBeTruthy());
    // The failure is not reported as "no files": the two are different answers.
    expect(screen.queryByText("This skill came without files.")).toBeNull();
  });
});
