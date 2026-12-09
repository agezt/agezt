import { describe, expect, it } from "vitest";
import { splitCsv } from "@/lib/agentshared";

// splitCsv is the ONE reading of a comma/newline list an operator typed: the
// capability editor and the roster form both read it, so every branch of it is
// named here once.
describe("splitCsv", () => {
  it("reads a comma or newline list into one trimmed, de-duplicated list", () => {
    expect(splitCsv("")).toEqual([]);
    expect(splitCsv("   ")).toEqual([]);
    expect(splitCsv("shell")).toEqual(["shell"]);
    expect(splitCsv("shell, memory")).toEqual(["shell", "memory"]);
    expect(splitCsv("shell,memory")).toEqual(["shell", "memory"]);
    expect(splitCsv("shell\nmemory\r\nfetch")).toEqual(["shell", "memory", "fetch"]);
    expect(splitCsv("shell, , memory,")).toEqual(["shell", "memory"]);
    expect(splitCsv("shell, memory, SHELL")).toEqual(["shell", "memory"]);
    expect(splitCsv("  Shell  ,  shell ")).toEqual(["Shell"]);
  });
});
