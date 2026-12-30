import { describe, expect, it } from "vitest";
import { tell } from "@/components/v2/observe/story";
import { callPaths } from "./callpaths";

describe("callPaths", () => {
  it("names every file of a read", () => {
    expect(callPaths({ op: "read", paths: ["a.txt", "b.txt"] })).toBe("a.txt, b.txt");
    expect(callPaths({ op: "read", path: "a.txt", paths: ["b.txt", 3, " "] })).toBe("a.txt, b.txt");
  });
  it("leaves other calls to the caller", () => {
    for (const args of [{ path: "a.txt" }, { paths: [] }, { paths: "a" }, null, undefined, "x"]) expect(callPaths(args)).toBe("");
  });
  it("is what a run's story says about the call", () => {
    const step = tell({ kind: "tool.invoked", payload: { tool: "file", input: { op: "read", paths: ["a.txt", "b.txt"] } } } as never);
    expect(step?.detail).toBe("a.txt, b.txt");
  });
});
