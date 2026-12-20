import { describe, it, expect } from "vitest";
import {
  CHAINS_DESCRIPTION,
  CHAINS_EMPTY_CHAIN_HINT,
  CHAINS_EMPTY_HINT,
  CHAINS_EMPTY_TITLE,
  CHAINS_TITLE,
  chainAgentsTitle,
  chainDeleteMessage,
  chainDeleteTitle,
  chainDuplicateModelToast,
  chainHasModel,
  chainHealth,
  chainHealthWarning,
  chainModelCountLabel,
  chainModelHealthLabel,
  chainModelHealthTitle,
  chainNames,
  chainRenameError,
  chainRenameTitle,
  chainTasksTitle,
  chainToggleDefault,
  chainUsageFor,
  chainUsageLabel,
  chainWithModel,
  chainsDangling,
  chainsDanglingSentence,
  chainsDirty,
  chainsSaveProblem,
  chainsSaveToast,
  chainsUsageMap,
  isChainRef,
  chainName,
  newChainName,
  chainRef,
  chainLabel,
  validateChainName,
  moveItem,
  removeAt,
  renameChain,
  deleteChain,
  type ChainUsageMap,
} from "@/lib/chains";
import type { ModelCatalog } from "@/lib/models";

describe("chain references", () => {
  it("isChainRef / chainName / chainRef round-trip", () => {
    expect(isChainRef("@fast")).toBe(true);
    expect(isChainRef("gpt-4o")).toBe(false);
    expect(isChainRef("@")).toBe(false); // bare prefix is not a reference
    expect(chainName("@fast")).toBe("fast");
    expect(chainName("gpt-4o")).toBe("");
    expect(chainRef("fast")).toBe("@fast");
  });

  it("chainLabel shows count for refs, passes plain ids through", () => {
    const chains = { fast: ["a", "b"] };
    expect(chainLabel("@fast", chains)).toBe("⛓ fast (2)");
    expect(chainLabel("@gone", chains)).toBe("⛓ gone"); // unknown chain: no count
    expect(chainLabel("gpt-4o", chains)).toBe("gpt-4o");
  });
});

describe("validateChainName", () => {
  it("accepts slugs, rejects bad names", () => {
    expect(validateChainName("fast-cheap")).toBeNull();
    expect(validateChainName("f1")).toBeNull();
    expect(validateChainName("")).toMatch(/required/);
    expect(validateChainName("  ")).toMatch(/required/);
    expect(validateChainName("Fast")).toBeTruthy(); // uppercase
    expect(validateChainName("-bad")).toBeTruthy(); // leading dash
    expect(validateChainName("a b")).toBeTruthy(); // space
    expect(validateChainName("@x")).toBeTruthy(); // @ not allowed
  });
});

describe("list ops", () => {
  it("moveItem swaps within bounds, no-op at edges", () => {
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]); // last down: no-op
    expect(moveItem(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]); // first up: no-op
  });
  it("removeAt drops by index", () => {
    expect(removeAt(["a", "b", "c"], 1)).toEqual(["a", "c"]);
  });
});

describe("map ops", () => {
  it("renameChain moves models under a new key", () => {
    const r = renameChain({ fast: ["a"], big: ["b"] }, "fast", "quick");
    expect(r).toEqual({ quick: ["a"], big: ["b"] });
  });
  it("renameChain is a no-op for same/missing key", () => {
    const c = { fast: ["a"] };
    expect(renameChain(c, "fast", "fast")).toBe(c);
    expect(renameChain(c, "nope", "x")).toBe(c);
  });
  it("deleteChain removes the key", () => {
    expect(deleteChain({ fast: ["a"], big: ["b"] }, "fast")).toEqual({ big: ["b"] });
  });
});

// ── the Routing page rules (V2-3g-2) ─────────────────────────────────────────

function catalog(credentialed: string[], unkeyed: string[] = []): ModelCatalog {
  return {
    provider_count: 2,
    providers: [
      {
        id: "keyed",
        name: "Keyed",
        credentialed: true,
        models: credentialed.map((id) => ({ id })),
      },
      {
        id: "free",
        name: "Free",
        credentialed: false,
        models: unkeyed.map((id) => ({ id })),
      },
    ],
  } as unknown as ModelCatalog;
}

describe("Routing copy", () => {
  it("pins the page and empty-state sentences", () => {
    expect(CHAINS_TITLE).toBe("Fallback Chains");
    expect(CHAINS_DESCRIPTION).toBe(
      "Named model ladders — pick @name anywhere a model is chosen, edit it here once",
    );
    expect(CHAINS_EMPTY_TITLE).toBe("No fallback chains yet");
    expect(CHAINS_EMPTY_HINT).toBe(
      "A chain is a reusable model ladder — define it once, pick @name anywhere a model is chosen.",
    );
    expect(CHAINS_EMPTY_CHAIN_HINT).toBe(
      "Empty chain — add at least one model before saving.",
    );
  });
});

describe("usage", () => {
  it("normalises a null usage map to an empty one", () => {
    expect(chainsUsageMap(null)).toEqual({});
    expect(chainsUsageMap(undefined)).toEqual({});
    const raw = { fast: { agents: ["a"] } };
    expect(chainsUsageMap(raw)).toBe(raw);
  });

  it("reads one chain's usage and ignores the dangling list or a missing entry", () => {
    const usage: ChainUsageMap = {
      fast: { agents: ["a"], tasks: ["t"], default: true },
      __dangling__: ["gone"],
    };
    expect(chainUsageFor(usage, "fast")).toEqual({
      agents: ["a"],
      tasks: ["t"],
      default: true,
    });
    // "__dangling__" is an ARRAY, not a usage record.
    expect(chainUsageFor(usage, "__dangling__")).toEqual({});
    expect(chainUsageFor(usage, "missing")).toEqual({});
  });

  it("lists the dangling names, and an absent or malformed value is empty", () => {
    expect(chainsDangling({ __dangling__: ["gone", "lost"] })).toEqual(["gone", "lost"]);
    expect(chainsDangling({})).toEqual([]);
    expect(chainsDangling({ __dangling__: { agents: ["a"] } as never })).toEqual([]);
  });

  it("words the dangling sentence for one name and for several", () => {
    expect(chainsDanglingSentence(["gone"])).toBe(
      "Dangling reference: @gone is used somewhere but no longer defined — those references fall through to the default chain. Create the chain or update the reference.",
    );
    expect(chainsDanglingSentence(["gone", "lost"])).toBe(
      "Dangling references: @gone, @lost are used somewhere but no longer defined — those references fall through to the default chain. Create the chains or update the reference.",
    );
  });

  it("words the usage labels and hover titles", () => {
    expect(chainUsageLabel(1, "agent")).toBe("1 agent");
    expect(chainUsageLabel(2, "agent")).toBe("2 agents");
    expect(chainUsageLabel(1, "task")).toBe("1 task");
    expect(chainUsageLabel(3, "task")).toBe("3 tasks");
    expect(chainAgentsTitle(["writer", "coder"])).toBe("Referenced by: writer, coder");
    expect(chainTasksTitle(["summarise"])).toBe("Task types: summarise");
  });
});

describe("the editor's derived rules", () => {
  it("sorts chain names for display", () => {
    expect(chainNames({ beta: ["m"], alpha: ["m"], gamma: ["m"] })).toEqual([
      "alpha",
      "beta",
      "gamma",
    ]);
    expect(chainNames({})).toEqual([]);
  });

  it("reports dirty when either the chains or the default changed", () => {
    const c = { fast: ["a"] };
    expect(chainsDirty(c, { fast: ["a"] }, "fast", "fast")).toBe(false);
    expect(chainsDirty({ fast: ["a", "b"] }, c, "", "")).toBe(true);
    expect(chainsDirty(c, c, "fast", "")).toBe(true);
    expect(chainsDirty(c, c, "", "fast")).toBe(true);
  });

  it("finds a free new-chain name", () => {
    expect(newChainName({})).toBe("new-chain");
    expect(newChainName({ "new-chain": [] })).toBe("new-chain-2");
    expect(newChainName({ "new-chain": [], "new-chain-2": [] })).toBe("new-chain-3");
    expect(newChainName({ other: [] })).toBe("new-chain");
  });

  it("toggles the default: tapping the default clears it, tapping another sets it", () => {
    expect(chainToggleDefault("fast", "fast")).toBe("");
    expect(chainToggleDefault("fast", "slow")).toBe("slow");
    expect(chainToggleDefault("", "fast")).toBe("fast");
  });

  it("validates the whole draft before a save", () => {
    expect(chainsSaveProblem({ fast: ["a"], slow: ["b"] })).toBeNull();
    // A bad slug wins over an empty chain: the name loop runs first.
    expect(chainsSaveProblem({ Fast: ["a"], empty: [] })).toBe(
      "“Fast”: use lower-case letters, digits, and dashes (e.g. fast-cheap)",
    );
    expect(chainsSaveProblem({ fast: ["a"], empty: [], "new-chain": [] })).toBe(
      "Add at least one model to: empty, new-chain",
    );
  });

  it("builds the save toast: a count on success, the unknown models as info", () => {
    expect(chainsSaveToast({ chain_count: 1 })).toEqual({
      message: "Saved 1 fallback chain",
      kind: "success",
    });
    expect(chainsSaveToast({ chain_count: 2 })).toEqual({
      message: "Saved 2 fallback chains",
      kind: "success",
    });
    expect(chainsSaveToast({ chain_count: 0 })).toEqual({
      message: "Saved 0 fallback chains",
      kind: "success",
    });
    // The wire type always carries a number; an absent count still reads as 0.
    expect(chainsSaveToast({ chain_count: undefined as unknown as number })).toEqual({
      message: "Saved 0 fallback chains",
      kind: "success",
    });
    expect(chainsSaveToast({ chain_count: 2, unknown_models: ["ghost", "fog"] })).toEqual({
      message: "Saved — but 2 model(s) aren't in the catalog: ghost, fog",
      kind: "info",
    });
  });

  it("adds a model only when it is new to the ladder", () => {
    const c = { fast: ["a"] };
    expect(chainHasModel(c, "fast", "a")).toBe(true);
    expect(chainHasModel(c, "fast", "b")).toBe(false);
    expect(chainHasModel(c, "missing", "a")).toBe(false);

    expect(chainWithModel(c, "fast", "b")).toEqual({ fast: ["a", "b"] });
    expect(chainWithModel(c, "none", "b")).toEqual({ fast: ["a"], none: ["b"] });
    // A duplicate or an empty id returns the SAME map.
    expect(chainWithModel(c, "fast", "a")).toBe(c);
    expect(chainWithModel(c, "fast", "")).toBe(c);
    expect(chainDuplicateModelToast("fast", "a")).toBe("a is already in “fast”");
  });

  it("validates a rename: the slug first, then the collision", () => {
    const c = { fast: ["a"], slow: ["b"] };
    expect(chainRenameError(c, "quick")).toBeNull();
    expect(chainRenameError(c, "slow")).toBe("A chain named “slow” already exists");
    expect(chainRenameError(c, "Quick")).toBe(
      "use lower-case letters, digits, and dashes (e.g. fast-cheap)",
    );
    expect(chainRenameError(c, "")).toBe("name required");
    expect(chainRenameTitle("fast")).toBe("Rename chain “fast”");
  });

  it("words the delete question from who still references the chain", () => {
    expect(chainDeleteTitle("fast")).toBe("Delete chain “fast”?");
    expect(chainDeleteMessage("fast", {})).toBe(
      "References to @fast will fall through to the default chain (or the daemon model).",
    );
    expect(chainDeleteMessage("fast", { agents: ["writer"] })).toBe(
      "Still referenced by 1 agent (writer) — those will fall through to the default chain (or the daemon model).",
    );
    expect(chainDeleteMessage("fast", { tasks: ["summarise", "plan"] })).toBe(
      "Still referenced by 2 tasks (summarise, plan) — those will fall through to the default chain (or the daemon model).",
    );
    expect(chainDeleteMessage("fast", { default: true })).toBe(
      "Still referenced by the default chain — those will fall through to the default chain (or the daemon model).",
    );
    expect(
      chainDeleteMessage("fast", {
        agents: ["writer", "coder"],
        tasks: ["summarise"],
        default: true,
      }),
    ).toBe(
      "Still referenced by 2 agents (writer, coder) and 1 task (summarise) and the default chain — those will fall through to the default chain (or the daemon model).",
    );
  });

  it("counts models in words", () => {
    expect(chainModelCountLabel([])).toBe("0 models");
    expect(chainModelCountLabel(["a"])).toBe("1 model");
    expect(chainModelCountLabel(["a", "b"])).toBe("2 models");
  });
});

describe("chain health", () => {
  const cat = catalog(["good", "second"], ["nokey"]);

  it("is ok without a catalog, for an empty ladder, or when the primary runs", () => {
    expect(chainHealth(null, ["whatever"])).toBe("ok");
    expect(chainHealth(undefined, ["whatever"])).toBe("ok");
    expect(chainHealth(cat, [])).toBe("ok");
    expect(chainHealth(cat, ["good", "second"])).toBe("ok");
  });

  it("is primary when the primary cannot run but a later model can", () => {
    expect(chainHealth(cat, ["nokey", "good"])).toBe("primary");
    expect(chainHealth(cat, ["unknown-model", "good"])).toBe("primary");
  });

  it("is all when no model in the chain has a keyed provider", () => {
    expect(chainHealth(cat, ["nokey", "unknown-model"])).toBe("all");
    expect(chainHealth(cat, ["nokey"])).toBe("all");
  });

  it("words the warning and is silent when ok", () => {
    expect(chainHealthWarning("ok")).toBeNull();
    expect(chainHealthWarning("primary")).toBe(
      "The primary model can't run (no keyed provider) — a fallback will be used first.",
    );
    expect(chainHealthWarning("all")).toBe(
      "No model in this chain has a keyed provider — runs using it will fall through to the daemon default.",
    );
  });

  it("labels one model's health and explains it", () => {
    expect(chainModelHealthLabel("ok")).toBeNull();
    expect(chainModelHealthLabel("nokey")).toBe("no key");
    expect(chainModelHealthLabel("unknown")).toBe("unknown");
    expect(chainModelHealthTitle("ok")).toBe("A keyed provider can run this model");
    expect(chainModelHealthTitle("nokey")).toBe(
      "No keyed provider — add an API key under Models",
    );
    expect(chainModelHealthTitle("unknown")).toBe("Not in the catalog — check the model id");
  });
});
