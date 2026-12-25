import { describe, it, expect } from "vitest";
import {
  MODELS_TITLE,
  flattenModels,
  filterModels,
  groupByProvider,
  pinnedOptions,
  fmtContext,
  findModelContext,
  modelHealth,
  modelsAddKeyPayload,
  modelsAddKeyTitle,
  modelsCensus,
  modelsContextLabel,
  modelsCostLabel,
  modelsEmptyCopy,
  modelsFilterProviders,
  modelsOfferCount,
  modelsOfferOrder,
  modelsProviderCount,
  modelsProviderCountLabel,
  modelsProviderKeyEnv,
  modelsSortProviders,
  modelsSyncedMs,
  modelsSyncedToast,
  modelsSyncFailedToast,
  modelsTotalCount,
  type ModelCatalog,
  type Provider,
} from "@/lib/models";
import type {
  CatalogListResponseProvidersItem,
  CatalogListResponseProvidersItemModelsItem,
} from "@/app/api/types.generated";

// model builds a COMPLETE catalog model row — the daemon always sends every
// field of a model, so a fixture that leaves one out would be a fixture the
// daemon cannot produce.
function model(
  over: Partial<CatalogListResponseProvidersItemModelsItem> = {},
): CatalogListResponseProvidersItemModelsItem {
  return {
    id: "m",
    name: "m",
    family: "",
    context: 0,
    output: 0,
    reasoning: false,
    tool_call: false,
    strict_tool_args: false,
    grammar_constrained_decoding: false,
    schema_constrained_decoding: false,
    ...over,
  };
}

// provider builds a COMPLETE catalog provider row — same rule as model().
function provider(
  over: Partial<CatalogListResponseProvidersItem> = {},
): CatalogListResponseProvidersItem {
  return {
    id: "p",
    name: "p",
    api: "",
    doc: "",
    family: "",
    credentialed: false,
    model_count: 0,
    env: [],
    models: [],
    ...over,
  };
}

const cat: ModelCatalog = {
  provider_count: 2,
  providers: [
    provider({
      id: "openai",
      name: "OpenAI",
      credentialed: false,
      models: [
        model({ id: "gpt-4o", name: "GPT-4o", tool_call: true, reasoning: false, context: 128000, cost_input_usd_per_mtok: 5 }),
        model({ id: "o3", name: "o3", tool_call: true, reasoning: true, context: 200000 }),
      ],
    }),
    provider({
      id: "deepseek",
      name: "DeepSeek",
      credentialed: true,
      models: [model({ id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", tool_call: true, context: 1000000 })],
    }),
  ],
};

describe("flattenModels", () => {
  it("flattens every provider's models with capability + pricing", () => {
    const opts = flattenModels(cat);
    expect(opts).toHaveLength(3);
    const gpt = opts.find((o) => o.id === "gpt-4o")!;
    expect(gpt.providerName).toBe("OpenAI");
    expect(gpt.toolCall).toBe(true);
    expect(gpt.context).toBe(128000);
    expect(gpt.costInput).toBe(5);
  });

  it("returns empty for a null/empty catalog", () => {
    expect(flattenModels(null)).toEqual([]);
    expect(flattenModels({ provider_count: 0, providers: null })).toEqual([]);
  });
});

describe("filterModels", () => {
  it("matches id/name/provider, case-insensitive, AND across terms", () => {
    const opts = flattenModels(cat);
    expect(filterModels(opts, "deepseek").map((o) => o.id)).toEqual(["deepseek-v4-pro"]);
    expect(filterModels(opts, "openai o3").map((o) => o.id)).toEqual(["o3"]);
    expect(filterModels(opts, "")).toHaveLength(3);
  });
});

describe("groupByProvider", () => {
  it("groups by provider and floats credentialed providers first", () => {
    const groups = groupByProvider(flattenModels(cat));
    expect(groups.map((g) => g.providerId)).toEqual(["deepseek", "openai"]);
    expect(groups[0].credentialed).toBe(true);
    expect(groups[1].options).toHaveLength(2);
  });
});

describe("fmtContext", () => {
  it("renders context windows compactly", () => {
    expect(fmtContext(128000)).toBe("128K");
    expect(fmtContext(1000000)).toBe("1M");
    expect(fmtContext(0)).toBe("");
  });
});

describe("findModelContext", () => {
  it("finds a model's window by id across providers", () => {
    expect(findModelContext(cat, "gpt-4o")).toBe(128000);
    expect(findModelContext(cat, "deepseek-v4-pro")).toBe(1000000);
  });
  it("returns 0 for unknown models, blank ids, and a missing catalog", () => {
    expect(findModelContext(cat, "nope")).toBe(0);
    expect(findModelContext(cat, "")).toBe(0);
    expect(findModelContext(null, "gpt-4o")).toBe(0);
  });
});

describe("pinnedOptions", () => {
  it("resolves ids in order, preferring a credentialed provider", () => {
    const multi: ModelCatalog = {
      provider_count: 2,
      providers: [
        provider({ id: "unkeyed", credentialed: false, models: [model({ id: "shared-model" })] }),
        provider({ id: "keyed", credentialed: true, models: [model({ id: "shared-model" }), model({ id: "keyed-only" })] }),
      ],
    };
    const out = pinnedOptions(flattenModels(multi), ["keyed-only", "shared-model"]);
    expect(out.map((o) => o.id)).toEqual(["keyed-only", "shared-model"]);
    expect(out[1].providerId).toBe("keyed"); // credentialed match wins
  });

  it("skips unknown ids and dedupes repeats", () => {
    const out = pinnedOptions(flattenModels(cat), ["gpt-4o", "not-in-catalog", "gpt-4o"]);
    expect(out.map((o) => o.id)).toEqual(["gpt-4o"]);
  });

  it("returns empty for an empty id list", () => {
    expect(pinnedOptions(flattenModels(cat), [])).toEqual([]);
  });
});

describe("modelHealth", () => {
  it("ok when a credentialed provider serves the model", () => {
    expect(modelHealth(cat, "deepseek-v4-pro")).toBe("ok");
  });
  it("nokey when only an uncredentialed provider has it", () => {
    expect(modelHealth(cat, "gpt-4o")).toBe("nokey");
  });
  it("unknown when no provider lists the id", () => {
    expect(modelHealth(cat, "made-up-model")).toBe("unknown");
    expect(modelHealth(cat, "")).toBe("unknown");
    expect(modelHealth(null, "gpt-4o")).toBe("unknown");
  });
  it("prefers ok if any serving provider is credentialed", () => {
    const multi: ModelCatalog = {
      provider_count: 2,
      providers: [
        provider({ id: "unkeyed", credentialed: false, models: [model({ id: "shared" })] }),
        provider({ id: "keyed", credentialed: true, models: [model({ id: "shared" })] }),
      ],
    };
    expect(modelHealth(multi, "shared")).toBe("ok");
  });
});

// ── Models & Keys page rules (V2-3g-1) ──────────────────────────────────────

describe("modelsProviderKeyEnv", () => {
  it("prefers an API_KEY / KEY / TOKEN env name over the first entry", () => {
    expect(modelsProviderKeyEnv({ env: ["BASE_URL", "OPENAI_API_KEY"] })).toBe("OPENAI_API_KEY");
    expect(modelsProviderKeyEnv({ env: ["BASE_URL", "MY_TOKEN"] })).toBe("MY_TOKEN");
    expect(modelsProviderKeyEnv({ env: ["BASE_URL", "DEEPSEEK_KEY"] })).toBe("DEEPSEEK_KEY");
  });

  it("falls back to the first env when none looks like a key", () => {
    expect(modelsProviderKeyEnv({ env: ["CUSTOM_AUTH", "OTHER"] })).toBe("CUSTOM_AUTH");
  });

  it("returns null for a provider with no credential env", () => {
    expect(modelsProviderKeyEnv({ env: [] })).toBeNull();
    expect(modelsProviderKeyEnv({})).toBeNull();
    expect(modelsProviderKeyEnv({ env: null })).toBeNull();
  });
});

describe("modelsSyncedMs", () => {
  it("parses an RFC3339 timestamp to millis", () => {
    expect(modelsSyncedMs("2026-06-01T12:00:00Z")).toBe(Date.UTC(2026, 5, 1, 12, 0, 0));
  });

  it("treats the Go zero time as never synced", () => {
    expect(modelsSyncedMs("0001-01-01T00:00:00Z")).toBeNull();
  });

  it("returns null for absent or unparseable timestamps", () => {
    expect(modelsSyncedMs(undefined)).toBeNull();
    expect(modelsSyncedMs("")).toBeNull();
    expect(modelsSyncedMs("not-a-date")).toBeNull();
  });
});

describe("modelsContextLabel", () => {
  it("renders the page's context label: k-rounded, raw under 1k, dash for none", () => {
    expect(modelsContextLabel(64000)).toBe("64k");
    expect(modelsContextLabel(128000)).toBe("128k");
    expect(modelsContextLabel(1_000_000)).toBe("1M");
    expect(modelsContextLabel(1_048_576)).toBe("1M");
    expect(modelsContextLabel(1_500_000)).toBe("1.5M");
    expect(modelsContextLabel(999)).toBe("999");
    expect(modelsContextLabel(0)).toBe("—");
    expect(modelsContextLabel(undefined)).toBe("—");
    expect(modelsContextLabel(null)).toBe("—");
  });
});

describe("modelsCostLabel", () => {
  it("renders a dollar price with two decimals, dash for none or zero", () => {
    expect(modelsCostLabel(0.27)).toBe("$0.27");
    expect(modelsCostLabel(5)).toBe("$5.00");
    expect(modelsCostLabel(0)).toBe("—");
    expect(modelsCostLabel(undefined)).toBe("—");
    expect(modelsCostLabel(null)).toBe("—");
  });
});

describe("modelsSortProviders", () => {
  const providers: Provider[] = [
    provider({ id: "zeta", name: "Zeta", credentialed: true }),
    provider({ id: "alpha", name: "Alpha", credentialed: false }),
    provider({ id: "mid", name: "Mid", credentialed: true }),
    provider({ id: "beta", credentialed: false }),
    provider({ id: "a-nameless", name: "", credentialed: false }),
  ];

  it("floats keyed providers first, then sorts by name (id when unnamed)", () => {
    expect(modelsSortProviders(providers).map((p) => p.id)).toEqual([
      "mid",
      "zeta",
      "a-nameless",
      "alpha",
      "beta",
    ]);
  });

  it("does not mutate the array it is given", () => {
    const input = [...providers];
    const out = modelsSortProviders(input);
    expect(input.map((p) => p.id)).toEqual(providers.map((p) => p.id));
    expect(out).not.toBe(input);
  });
});

describe("modelsProviderCount / modelsProviderCountLabel", () => {
  it("prefers the loaded models over model_count", () => {
    const p = provider({ model_count: 9, models: [model({ id: "a" }), model({ id: "b" })] });
    expect(modelsProviderCount(p)).toBe(2);
  });

  it("falls back to model_count when no models are loaded", () => {
    expect(modelsProviderCount(provider({ model_count: 4, models: [] }))).toBe(4);
    expect(modelsProviderCount(provider({ model_count: 4, models: null }))).toBe(4);
    expect(modelsProviderCount(provider({ model_count: 0, models: [] }))).toBe(0);
  });

  it("singularizes exactly one model", () => {
    expect(modelsProviderCountLabel(provider({ models: [model({ id: "a" })] }))).toBe("1 model");
    expect(
      modelsProviderCountLabel(provider({ models: [model({ id: "a" }), model({ id: "b" })] })),
    ).toBe("2 models");
    expect(modelsProviderCountLabel(provider({ models: [] }))).toBe("0 models");
  });
});

describe("modelsTotalCount", () => {
  it("sums model_count when present and the loaded rows when the count is absent", () => {
    const total = modelsTotalCount([
      provider({ model_count: 5, models: [model({ id: "a" })] }),
      { id: "no-count", models: [model({ id: "b" }), model({ id: "c" })] },
    ]);
    expect(total).toBe(7);
  });

  it("counts a provider with no count and no models as zero", () => {
    expect(modelsTotalCount([{ id: "bare" }])).toBe(0);
    expect(modelsTotalCount([])).toBe(0);
  });
});

describe("modelsOfferOrder / modelsOfferCount", () => {
  const all = ["zeta", "openai", "alpha", "chatgpt", "anthropic", "groq"].map((id) => ({ id }));

  it("leads with the well-known services, and leaves out the ready ones and ChatGPT", () => {
    const some = all.map((p) => (p.id === "groq" ? { ...p, credentialed: true } : p));
    expect(modelsOfferOrder(some).map((p) => p.id)).toEqual(["anthropic", "openai", "alpha", "zeta"]);
  });

  it("shows the well-known ones, or a few of the rest when hardly any of them is left", () => {
    expect(modelsOfferCount(modelsOfferOrder(all))).toBe(3);
    expect(modelsOfferCount([{ id: "zeta" }, { id: "openai" }])).toBe(8);
  });
});

describe("modelsCensus", () => {
  it("reads as a sentence with the sync recency", () => {
    expect(modelsCensus(2, 2, Date.now())).toBe(
      "The list has 2 services with 2 models. It was updated from models.dev just now.",
    );
  });

  it("says never synced when the timestamp is absent", () => {
    expect(modelsCensus(2, 2, null)).toBe("The list has 2 services with 2 models. It was never updated from models.dev.");
  });

  it("groups the model count with the locale separator", () => {
    expect(modelsCensus(2, 2100, null)).toBe(
      "The list has 2 services with 2,100 models. It was never updated from models.dev.",
    );
  });
});

describe("modelsFilterProviders", () => {
  const list: Provider[] = [
    provider({
      id: "deepseek",
      name: "DeepSeek",
      credentialed: true,
      models: [model({ id: "deepseek-chat", name: "DeepSeek Chat" })],
    }),
    provider({
      id: "openai",
      name: "OpenAI",
      models: [
        model({ id: "gpt-4o", name: "GPT-4o" }),
        model({ id: "o3", name: "O3" }),
      ],
    }),
  ];

  it("returns the list unchanged for a blank query", () => {
    expect(modelsFilterProviders(list, "   ")).toBe(list);
  });

  it("keeps a provider whole when its id or name matches", () => {
    const byName = modelsFilterProviders(list, "deepseek");
    expect(byName).toHaveLength(1);
    expect(byName[0]).toBe(list[0]);
    const byId = modelsFilterProviders(list, "OPEN");
    expect(byId[0]).toBe(list[1]);
    expect(byId[0].models).toHaveLength(2);
  });

  it("matches a provider by its display name even when the id does not", () => {
    const renamed: Provider[] = [
      provider({ id: "ds", name: "DeepSeek", models: [model({ id: "deepseek-chat" })] }),
    ];
    const out = modelsFilterProviders(renamed, "deepseek");
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(renamed[0]);
  });

  it("matches a provider by its id even when the name does not", () => {
    const company: Provider[] = [
      provider({ id: "z-ai", name: "Zeta Labs", models: [model({ id: "z1" })] }),
    ];
    const out = modelsFilterProviders(company, "z-ai");
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(company[0]);
  });

  it("keeps only the matching models when the provider itself does not match", () => {
    const out = modelsFilterProviders(list, "gpt");
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("openai");
    expect(out[0].models!.map((m) => m.id)).toEqual(["gpt-4o"]);
    // A copy, not a mutation of the catalog row.
    expect(list[1].models).toHaveLength(2);
  });

  it("matches a model's name as well as its id, case-insensitively", () => {
    expect(modelsFilterProviders(list, "O3").map((p) => p.id)).toEqual(["openai"]);
    expect(modelsFilterProviders(list, "chat")[0].models!.map((m) => m.id)).toEqual([
      "deepseek-chat",
    ]);
    const named: Provider[] = [
      provider({ id: "openai", name: "OpenAI", models: [model({ id: "alpha-1", name: "Frontier" })] }),
    ];
    expect(
      modelsFilterProviders(named, "frontier").flatMap((p) => (p.models || []).map((m) => m.id)),
    ).toEqual(["alpha-1"]);
    const ids: Provider[] = [
      provider({ id: "openai", name: "OpenAI", models: [model({ id: "abc-1", name: "Something Else" })] }),
    ];
    expect(
      modelsFilterProviders(ids, "abc-1").flatMap((p) => (p.models || []).map((m) => m.id)),
    ).toEqual(["abc-1"]);
  });

  it("trims the query before matching", () => {
    expect(modelsFilterProviders(list, "  gpt  ").map((p) => p.id)).toEqual(["openai"]);
  });

  it("returns nothing when nothing matches", () => {
    expect(modelsFilterProviders(list, "no-such-model")).toEqual([]);
  });
});

describe("sync toasts", () => {
  it("names the provider and model counts", () => {
    expect(modelsSyncedToast(21, 210)).toBe("The list is up to date: 21 services, 210 models");
  });

  it("reports zero for absent counts", () => {
    expect(modelsSyncedToast(undefined, null)).toBe("The list is up to date: 0 services, 0 models");
  });

  it("prefixes a failure with Sync failed:", () => {
    expect(modelsSyncFailedToast("daemon unreachable")).toBe("The list could not be updated: daemon unreachable");
  });
});

describe("modelsEmptyCopy", () => {
  it("names the unmatched query while searching", () => {
    expect(modelsEmptyCopy("gpt")).toEqual({
      title: "Nothing found",
      description: "No service and no model matches “gpt”.",
    });
  });

  it("points at Sync when the catalog is empty", () => {
    expect(modelsEmptyCopy("")).toEqual({
      title: "The list is empty",
      description: "Get it from models.dev to see which AI services and models there are.",
    });
  });
});

describe("modelsAddKeyTitle / modelsAddKeyPayload", () => {
  it("names the dialog after the service", () => {
    expect(modelsAddKeyTitle("OpenAI")).toBe("Add a key for OpenAI");
    expect(MODELS_TITLE).toBe("Models & Keys");
  });

  it("trims label and value and carries the active flag", () => {
    expect(modelsAddKeyPayload("  work ", " sk-secret ", true)).toEqual({
      label: "work",
      value: "sk-secret",
      active: true,
    });
    expect(modelsAddKeyPayload("personal", "  sk-2  ", false)).toEqual({
      label: "personal",
      value: "sk-2",
      active: false,
    });
  });

  it("refuses a blank label or value", () => {
    expect(modelsAddKeyPayload("", "sk-1", false)).toBeNull();
    expect(modelsAddKeyPayload("   ", "sk-1", false)).toBeNull();
    expect(modelsAddKeyPayload("work", "", false)).toBeNull();
    expect(modelsAddKeyPayload("work", "   ", false)).toBeNull();
  });
});
