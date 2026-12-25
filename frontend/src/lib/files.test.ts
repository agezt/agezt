// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";

// We mock the api module so we can drive useFileTree through both the success
// branch and the HTTPError / 404 path. The mock is hoisted before the
// import of `files.ts`, which vitest requires for the spies to be in place when
// the module evaluates.
vi.mock("@/app/api", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    HTTPError: class HTTPError extends Error {
      status: number;
      url: string;
      constructor(status: number, url: string, message: string) {
        super(message);
        this.name = "HTTPError";
        this.status = status;
        this.url = url;
      }
    },
    getJSON: vi.fn(),
  };
});

import { HTTPError, getJSON } from "@/app/api";
import { useFileTree, basename, isPathSafe, joinPath, parentPath, __resetTreeCacheForTest } from "./files";
import type { FileNode, FileTreeResponse } from "./files";
import type { FilesTreeResponse, FilesTreeResponseNodesItem } from "@/app/api/types.generated";

// The browser's file-tree view is the CATALOGUE's row.
//
// The console's file-tree answer is declared in the contract
// (kernel/contract/consoleapi) and the catalogue is generated from that
// declaration. These assertions do not run; they COMPILE: if the view ever
// spells the row by hand again — or promises a member the row does not carry,
// or narrows one it does — the typecheck gate says so.
//
// The one member the view adds is `children`: the daemon lists ONE directory
// at a time, and the browser walks the tree by loading a folder's children
// when it opens it. That structure is the browser's own.
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends (<T>() => T extends Y ? 1 : 2)
  ? true
  : false;
/** Expect fails the typecheck when its argument is not true. */
type Expect<T extends true> = T;

type _fileNodeIsTheRow = Expect<
  Equal<FileNode, FilesTreeResponseNodesItem & { children?: FileNode[] }>
>;
type _fileNodeNames = Expect<Equal<keyof FileNode, keyof FilesTreeResponseNodesItem | "children">>;
type _fileNodeTypes = Expect<
  Equal<FilesTreeResponseNodesItem["name"], FileNode["name"]> &
  Equal<FilesTreeResponseNodesItem["path"], FileNode["path"]> &
  Equal<FilesTreeResponseNodesItem["type"], FileNode["type"]> &
  Equal<FilesTreeResponseNodesItem["size"], FileNode["size"]> &
  Equal<FilesTreeResponseNodesItem["modified_ms"], FileNode["modified_ms"]>
>;
type _fileTreeNames = Expect<Equal<keyof FileTreeResponse, "root" | "nodes">>;
type _fileTreeRoot = Expect<Equal<FilesTreeResponse["root"], FileTreeResponse["root"]>>;

const mockedGetJSON = vi.mocked(getJSON);

beforeEach(() => {
  mockedGetJSON.mockReset();
  __resetTreeCacheForTest();
});

afterEach(() => {
  cleanup();
});

describe("files path helpers", () => {
  it("isPathSafe rejects absolute, drive-prefixed, and NUL paths", () => {
    expect(isPathSafe("notes/x.md")).toBe(true);
    expect(isPathSafe("")).toBe(true);
    expect(isPathSafe("/etc/passwd")).toBe(false);
    expect(isPathSafe("C:\\Windows")).toBe(false);
    expect(isPathSafe("notes/x\0y")).toBe(false);
  });

  it("isPathSafe rejects '..' segments", () => {
    expect(isPathSafe("../foo")).toBe(false);
    expect(isPathSafe("a/../b")).toBe(false);
    expect(isPathSafe("a/..hidden")).toBe(true); // '..' as a prefix of a name is fine
  });

  it("joinPath concatenates and normalises", () => {
    expect(joinPath("a", "b/c")).toBe("a/b/c");
    expect(joinPath("a/", "/b")).toBe("a/b");
    expect(joinPath("", "b")).toBe("b");
    expect(joinPath("a", "")).toBe("a");
    expect(joinPath("a", "./b")).toBe("a/b");
  });

  it("parentPath returns '' for root and prefix for everything else", () => {
    expect(parentPath("")).toBe("");
    expect(parentPath("a")).toBe("");
    expect(parentPath("a/b")).toBe("a");
    expect(parentPath("a/b/c")).toBe("a/b");
  });

  it("basename returns the leaf only", () => {
    expect(basename("")).toBe("");
    expect(basename("a")).toBe("a");
    expect(basename("a/b/c.md")).toBe("c.md");
  });
});

describe("useFileTree hook", () => {
  it("returns the parsed tree when getJSON resolves", async () => {
    const fixture = { root: "", nodes: [{ name: "x", path: "x", type: "file" as const }] };
    mockedGetJSON.mockResolvedValueOnce(fixture);
    const { result } = renderHook(() => useFileTree(""));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.data).toEqual(fixture);
  });

  it("says a folder is not there, and never makes one up", async () => {
    mockedGetJSON.mockRejectedValueOnce(new HTTPError(404, "/api/files/tree?path=", "Not Found"));
    const { result } = renderHook(() => useFileTree(""));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe("This folder is not there.");
  });

  it("surfaces a non-404 HTTPError as a human error message", async () => {
    mockedGetJSON.mockRejectedValueOnce(new HTTPError(500, "/api/files/tree?path=", "boom"));
    const { result } = renderHook(() => useFileTree(""));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe("boom");
  });

  it("surfaces a plain Error (network failure, parse error) as-is", async () => {
    mockedGetJSON.mockRejectedValueOnce(new Error("network down"));
    const { result } = renderHook(() => useFileTree(""));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBe("network down");
  });
});

describe("HTTPError typed error", () => {
  it("preserves status, url, and message", () => {
    const e = new HTTPError(403, "/api/status", "Forbidden");
    expect(e).toBeInstanceOf(Error);
    expect(e.status).toBe(403);
    expect(e.url).toBe("/api/status");
    expect(e.message).toBe("Forbidden");
    expect(e.name).toBe("HTTPError");
  });
});
