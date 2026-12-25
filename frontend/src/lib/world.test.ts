// The world's rules: counting, finding, reading a file, the questions and the picture.
import { beforeEach, describe, expect, it, vi } from "vitest";

const { postJSON, postAction } = vi.hoisted(() => ({
  postJSON: vi.fn(),
  postAction: vi.fn(),
}));

vi.mock("@/app/api", () => ({
  postJSON: (...a: unknown[]) => postJSON(...a),
  postAction: (...a: unknown[]) => postAction(...a),
}));

import {
  WORLD_KINDS,
  WORLD_ROW_WINDOW,
  WORLD_VERBS,
  entityMatches,
  filterEntities,
  importWorldText,
  kindBreakdown,
  parseWorldJSON,
  worldAliases,
  worldAttrs,
  worldEmptyMatch,
  worldEntityNames,
  worldExportJSON,
  worldForgetEntityConfirm,
  worldForgetRelationConfirm,
  worldImportSummary,
  worldImportTone,
  worldGraphEntities,
  worldLayout,
  worldLogOp,
  worldLogWords,
  worldRelateLabel,
  worldRelateValid,
  worldRelationCount,
  type WorldEntity,
} from "@/lib/world";

beforeEach(() => {
  postJSON.mockReset();
  postAction.mockReset();
  postJSON.mockResolvedValue({ id: "ent-1" });
  postAction.mockResolvedValue({ id: "rel-1" });
});

describe("the constants the two shells draw from", () => {
  it("pins the row window and the kinds and verbs the forms offer", () => {
    expect(WORLD_ROW_WINDOW).toBe(60);
    expect(WORLD_KINDS).toEqual([
      "person",
      "project",
      "repo",
      "org",
      "account",
      "device",
      "channel",
      "topic",
      "task",
    ]);
    expect(WORLD_VERBS).toEqual([
      "relates_to",
      "owns",
      "depends_on",
      "member_of",
      "prefers",
      "assigned_to",
      "derived_from",
    ]);
  });
});

describe("kindBreakdown — counting entities by kind", () => {
  it("counts entities per kind, sorted by count then name, defaulting blank to 'entity'", () => {
    const ents: WorldEntity[] = [
      { name: "Alice", kind: "person" },
      { name: "Bob", kind: "person" },
      { name: "RepoX", kind: "project" },
      { name: "Unnamed" },
    ];
    expect(kindBreakdown(ents)).toEqual([
      { label: "person", count: 2 },
      { label: "entity", count: 1 },
      { label: "project", count: 1 },
    ]);
  });

  it("reads an empty kind string as 'entity' and answers [] for no entities", () => {
    expect(kindBreakdown([{ name: "X", kind: "" }])).toEqual([{ label: "entity", count: 1 }]);
    expect(kindBreakdown([])).toEqual([]);
  });
});

describe("entityMatches and filterEntities", () => {
  const ents: WorldEntity[] = [
    { name: "Ada", kind: "person", aliases: ["Countess"] },
    { name: "Babbage", kind: "person" },
    { name: "AnalyticalEngine", kind: "project" },
  ];

  it("matches on name, kind, or alias (case-insensitive), and the empty query matches all", () => {
    const e = { name: "AGEZT", kind: "project", aliases: ["the daemon"] };
    expect(entityMatches(e, "agezt")).toBe(true);
    expect(entityMatches(e, "project")).toBe(true);
    expect(entityMatches(e, "daemon")).toBe(true);
    expect(entityMatches(e, "nope")).toBe(false);
    expect(entityMatches(e, "")).toBe(true);
  });

  it("tolerates a missing or non-array aliases field", () => {
    const e = { name: "AGEZT", kind: "project", aliases: "not-an-array" as unknown as string[] };
    expect(entityMatches(e, "agezt")).toBe(true);
    expect(entityMatches(e, "agezt")).toBe(true);
    expect(entityMatches({ name: "Solo" }, "solo")).toBe(true);
  });

  it("narrows by exact kind", () => {
    expect(filterEntities(ents, "", "project").map((e) => e.name)).toEqual(["AnalyticalEngine"]);
  });

  it("composes the kind filter with the text query (name/kind/alias) and trims the query", () => {
    expect(filterEntities(ents, "countess", "").map((e) => e.name)).toEqual(["Ada"]);
    expect(filterEntities(ents, "  ADA  ", "").map((e) => e.name)).toEqual(["Ada"]);
    expect(filterEntities(ents, "ada", "project")).toHaveLength(0);
    expect(filterEntities(ents, "", "").map((e) => e.name)).toEqual(["Ada", "Babbage", "AnalyticalEngine"]);
  });

  it("treats a blank kind as every entity and a blank kind on an entity as 'entity'", () => {
    expect(filterEntities([{ name: "X" }], "", "entity").map((e) => e.name)).toEqual(["X"]);
    expect(filterEntities([{ name: "X" }], "", "person")).toHaveLength(0);
  });
});

describe("parseWorldJSON — normalising an exported world file", () => {
  const exported = {
    version: 1,
    world: {
      entities: [
        {
          id: "e-alice",
          kind: "person",
          name: "Alice",
          weight: 3,
          created_ms: 1,
          aliases: ["al", "  "],
          attrs: { role: "owner", bad: 7 },
        },
        { id: "e-proj", kind: "project", name: "AGEZT", last_seen_ms: 9 },
        { id: "e-empty", name: "  " }, // nameless → dropped
      ],
      edges: [
        { id: "r-1", from: "e-alice", verb: "owns", to: "e-proj", weight: 2 },
        { id: "r-2", from: "e-alice", verb: "missing_target", to: "e-ghost" }, // unresolved target → kept as raw id
        { id: "r-3", from: "e-alice", verb: "  ", to: "e-proj" }, // blank verb → dropped
      ],
    },
  };

  it("reads the {world:{…}} wrapper and the bare {entities,edges} shape", () => {
    expect(parseWorldJSON(JSON.stringify(exported)).entities).toHaveLength(2);
    expect(parseWorldJSON(JSON.stringify(exported.world)).entities).toHaveLength(2);
  });

  it("keeps name/kind/aliases/attrs, drops kernel id/weight/timestamps and blank aliases/non-string attrs", () => {
    const { entities } = parseWorldJSON(JSON.stringify(exported));
    expect(entities[0]).toEqual({ name: "Alice", kind: "person", aliases: ["al"], attrs: { role: "owner" } });
    expect(entities[0]).not.toHaveProperty("id");
    expect(entities[0]).not.toHaveProperty("weight");
    expect(entities[1]).toEqual({ name: "AGEZT", kind: "project" });
  });

  it("omits an entity's empty aliases and attrs fields entirely", () => {
    const { entities } = parseWorldJSON(
      JSON.stringify({ entities: [{ name: "X", aliases: [" "], attrs: {} }, { name: "Y", attrs: { n: 1 } }] }),
    );
    expect(entities[0]).toEqual({ name: "X" });
    expect(entities[1]).toEqual({ name: "Y" });
  });

  it("resolves relation endpoints from entity ids back to names", () => {
    const { relations } = parseWorldJSON(JSON.stringify(exported));
    // First edge resolves both ids → names; second keeps the raw id for the unknown target.
    expect(relations[0]).toEqual({ from: "Alice", verb: "owns", to: "AGEZT" });
    expect(relations[1]).toEqual({ from: "Alice", verb: "missing_target", to: "e-ghost" });
  });

  it("skips a relation with a blank verb or missing endpoint", () => {
    const { relations } = parseWorldJSON(JSON.stringify(exported));
    expect(relations.map((r) => r.verb)).toEqual(["owns", "missing_target"]);
    const bare = parseWorldJSON(
      JSON.stringify({
        entities: [{ name: "Bob" }],
        edges: [{ from: "", verb: "owns", to: "Bob" }, { from: "Bob", verb: "owns", to: "" }],
      }),
    );
    expect(bare.relations).toEqual([]);
  });

  it("treats from/to as names when no matching id exists (hand-written file)", () => {
    const { relations } = parseWorldJSON(
      JSON.stringify({
        entities: [{ name: "Bob" }, { name: "Carol" }],
        edges: [{ from: "Bob", verb: "knows", to: "Carol" }],
      }),
    );
    expect(relations[0]).toEqual({ from: "Bob", verb: "knows", to: "Carol" });
  });

  it("reads a `relations` array when the file carries no `edges`", () => {
    const { relations } = parseWorldJSON(
      JSON.stringify({
        entities: [{ name: "Bob" }, { name: "Carol" }],
        relations: [{ from: "Bob", verb: "knows", to: "Carol" }],
      }),
    );
    expect(relations).toEqual([{ from: "Bob", verb: "knows", to: "Carol" }]);
  });

  it("answers no relations for a missing or malformed edges list", () => {
    expect(parseWorldJSON(JSON.stringify({ entities: [{ name: "Bob" }] })).relations).toEqual([]);
    expect(parseWorldJSON(JSON.stringify({ entities: [{ name: "Bob" }], edges: "nope" })).relations).toEqual([]);
    expect(
      parseWorldJSON(JSON.stringify({ entities: [{ name: "Bob" }], edges: [null, 7, []] })).relations,
    ).toEqual([]);
  });

  it("skips malformed entity rows instead of failing the whole file", () => {
    const { entities } = parseWorldJSON(
      JSON.stringify({ entities: [null, 5, [], { name: "Bob", kind: "  person  " }] }),
    );
    expect(entities).toEqual([{ name: "Bob", kind: "person" }]);
  });

  it("throws on invalid JSON, a shape with no entities array, or no valid entities", () => {
    expect(() => parseWorldJSON("nope")).toThrow();
    expect(() => parseWorldJSON('{"foo":1}')).toThrow(/entities array/);
    expect(() => parseWorldJSON('{"entities":[{}]}')).toThrow(/no valid entities/);
    expect(() => parseWorldJSON(JSON.stringify({ entities: [] }))).toThrow(/no valid entities/);
  });
});

describe("worldExportJSON — one serializer for both shells", () => {
  it("writes the {version, world:{entities, edges}} document parseWorldJSON reads back", () => {
    const ents: WorldEntity[] = [{ id: "e1", name: "Ada", kind: "person" }];
    const edges = [{ id: "r1", from: "e1", verb: "owns", to: "e2" }];
    const text = worldExportJSON(ents, edges);
    expect(JSON.parse(text)).toEqual({ version: 1, world: { entities: ents, edges } });
    expect(text).toContain("\n"); // pretty-printed for a human reading the file
    const back = parseWorldJSON(text);
    expect(back.entities).toEqual([{ name: "Ada", kind: "person" }]);
    expect(back.relations).toEqual([{ from: "Ada", verb: "owns", to: "e2" }]);
  });
});

describe("worldEntityNames and worldRelationCount", () => {
  it("maps entity ids to names and skips entities without an id", () => {
    expect(
      worldEntityNames([
        { id: "e1", name: "Ada" },
        { id: "e2", name: "AGEZT" },
        { name: "NoId" },
      ]),
    ).toEqual({ e1: "Ada", e2: "AGEZT" });
    expect(worldEntityNames([])).toEqual({});
  });

  it("prefers relation_count, including zero, and falls back to the edge rows", () => {
    expect(worldRelationCount({ relation_count: 5, edges: [{}, {}] })).toBe(5);
    expect(worldRelationCount({ relation_count: 0, edges: [{}, {}] })).toBe(0);
    expect(worldRelationCount({ relation_count: null, edges: [{}, {}] })).toBe(2);
    expect(worldRelationCount({ edges: [{}, {}, {}] })).toBe(3);
    expect(worldRelationCount({ edges: null })).toBe(0);
    expect(worldRelationCount({})).toBe(0);
  });
});

describe("the sentence and form rules", () => {
  it("spells the empty-match sentence with the trimmed query and the kind", () => {
    expect(worldEmptyMatch("", "")).toBe("Nothing matches.");
    expect(worldEmptyMatch("  ada ", "")).toBe("Nothing matches “ada”.");
    expect(worldEmptyMatch("", "person")).toBe("Nothing matches among “person”.");
    expect(worldEmptyMatch("zzz", "repo")).toBe("Nothing matches “zzz” among “repo”.");
  });

  it("splits aliases on commas, trims them and drops blanks", () => {
    expect(worldAliases(" ada k ,  , the lead ")).toEqual(["ada k", "the lead"]);
    expect(worldAliases("")).toEqual([]);
    expect(worldAliases(" , ")).toEqual([]);
  });

  it("builds attrs from trimmed key/value rows, dropping blank keys or values", () => {
    expect(
      worldAttrs([
        { k: " role ", v: " owner " },
        { k: "tz", v: "  " },
        { k: "  ", v: "UTC" },
        { k: "", v: "" },
      ]),
    ).toEqual({ role: "owner" });
    expect(worldAttrs([])).toEqual({});
  });

  it("validates a relation only when both endpoints are set and differ", () => {
    expect(worldRelateValid("Ada", "AGEZT")).toBe(true);
    expect(worldRelateValid("Ada", "Ada")).toBe(false);
    expect(worldRelateValid("", "AGEZT")).toBe(false);
    expect(worldRelateValid("Ada", "")).toBe(false);
    expect(worldRelateValid("", "")).toBe(false);
  });

  it("prints the relation toast sentence with the verb in words", () => {
    expect(worldRelateLabel("Ada", "relates_to", "AGEZT")).toBe("Ada relates to AGEZT");
    expect(worldRelateLabel("Ada", "owns", "AGEZT")).toBe("Ada owns AGEZT");
    expect(worldRelateLabel("Ada", "derived_from", "Notes")).toBe("Ada derived from Notes");
  });

  it("builds the entity forget confirmation with the entity's name when known", () => {
    expect(worldForgetEntityConfirm("Ada")).toEqual({
      title: "Forget “Ada”?",
      message: "Your agents stop knowing about it, and its connections go with it. You cannot take this back here.",
      confirmLabel: "Forget",
      danger: true,
    });
    expect(worldForgetEntityConfirm()).toEqual({
      title: "Forget this?",
      message: "Your agents stop knowing about it, and its connections go with it. You cannot take this back here.",
      confirmLabel: "Forget",
      danger: true,
    });
    expect(worldForgetEntityConfirm("")).toEqual(worldForgetEntityConfirm());
  });

  it("builds the relation forget confirmation naming the edge", () => {
    expect(worldForgetRelationConfirm("Ada", "depends_on", "AGEZT")).toEqual({
      title: "Forget this connection?",
      message: "“Ada depends on AGEZT” goes away. Both sides stay.",
      confirmLabel: "Forget",
      danger: true,
    });
  });
});

describe("importWorldText — re-adding a world file", () => {
  const file = JSON.stringify({
    version: 1,
    world: {
      entities: [
        { id: "e1", name: "Ada", kind: "person" },
        { id: "e2", name: "Notes", kind: "project" },
      ],
      // Two relations, so "every relation" is a claim a one-relation loop cannot satisfy.
      edges: [
        { from: "e1", verb: "owns", to: "e2" },
        { from: "e2", verb: "derived_from", to: "e1" },
      ],
    },
  });

  it("posts every entity to world/add and every relation to world/relate, counting what was taken", async () => {
    const r = await importWorldText(file);
    expect(postJSON).toHaveBeenNthCalledWith(1, "/api/world/add", { name: "Ada", kind: "person" });
    expect(postJSON).toHaveBeenNthCalledWith(2, "/api/world/add", { name: "Notes", kind: "project" });
    expect(postAction).toHaveBeenNthCalledWith(1, "/api/world/relate", {
      from: "Ada",
      verb: "owns",
      to: "Notes",
    });
    expect(postAction).toHaveBeenNthCalledWith(2, "/api/world/relate", {
      from: "Notes",
      verb: "derived_from",
      to: "Ada",
    });
    expect(r).toEqual({ entities: 2, importedEntities: 2, relations: 2, importedRelations: 2 });
  });

  it("skips a row the daemon rejects and keeps going, counting what was taken", async () => {
    postJSON.mockRejectedValueOnce(new Error("bad entity")).mockResolvedValueOnce({ id: "ent-2" });
    postAction.mockRejectedValueOnce(new Error("bad relation"));
    const r = await importWorldText(file);
    expect(r).toEqual({ entities: 2, importedEntities: 1, relations: 2, importedRelations: 1 });
    // the second entity was still attempted after the first failed, and so was the second relation
    expect(postJSON).toHaveBeenCalledTimes(2);
    expect(postAction).toHaveBeenCalledTimes(2);
  });

  it("rejects the promise when the file itself cannot be parsed, posting nothing", async () => {
    await expect(importWorldText("not json")).rejects.toThrow();
    expect(postJSON).not.toHaveBeenCalled();
    expect(postAction).not.toHaveBeenCalled();
    await expect(importWorldText('{"entities":[]}')).rejects.toThrow(/no valid entities/);
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("skips relation writes for a file with no relations", async () => {
    const r = await importWorldText(JSON.stringify({ entities: [{ name: "Ada" }] }));
    expect(r).toEqual({ entities: 1, importedEntities: 1, relations: 0, importedRelations: 0 });
    expect(postAction).not.toHaveBeenCalled();
  });
});

describe("worldImportSummary and worldImportTone", () => {
  it("pluralises entities and prints the relation part only when the file had relations", () => {
    expect(
      worldImportSummary({ entities: 2, importedEntities: 2, relations: 1, importedRelations: 1 }),
    ).toBe("Imported 2 entries and 1 connection");
    expect(
      worldImportSummary({ entities: 1, importedEntities: 1, relations: 2, importedRelations: 1 }),
    ).toBe("Imported 1 entry and 1 of 2 connections");
    expect(
      worldImportSummary({ entities: 3, importedEntities: 1, relations: 0, importedRelations: 0 }),
    ).toBe("Imported 1 of 3 entries");
  });

  it("is success when anything was taken and error when nothing was", () => {
    expect(worldImportTone({ entities: 2, importedEntities: 1, relations: 0, importedRelations: 0 })).toBe(
      "success",
    );
    expect(worldImportTone({ entities: 2, importedEntities: 0, relations: 1, importedRelations: 1 })).toBe(
      "success",
    );
    expect(worldImportTone({ entities: 2, importedEntities: 0, relations: 0, importedRelations: 0 })).toBe(
      "error",
    );
  });
});

describe("worldLogOp — the real /api/world_log fields", () => {
  it("picks seq, op, what, label and ts_unix_ms from the row", () => {
    expect(
      worldLogOp({
        seq: 12,
        op: "relate",
        what: "relation",
        label: "Ada wrote Notes",
        ts_unix_ms: 1700000000000,
      }),
    ).toEqual({ seq: 12, op: "relate", what: "relation", label: "Ada wrote Notes", ts_unix_ms: 1700000000000 });
  });

  it("reads wrong-typed and missing fields as undefined — never as the string 'undefined'", () => {
    const row = worldLogOp({ seq: "12", op: 42, what: false, label: 7, ts_unix_ms: "1700000000000" });
    expect(row).toEqual({
      seq: undefined,
      op: undefined,
      what: undefined,
      label: undefined,
      ts_unix_ms: undefined,
    });
    expect(Object.values(worldLogOp({}))).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("does not read the legacy entity_type/entity_id/field names the daemon never sends", () => {
    expect(worldLogOp({ entity_type: "entity", entity_id: "e1", field: "name" })).toEqual({
      seq: undefined,
      op: undefined,
      what: undefined,
      label: undefined,
      ts_unix_ms: undefined,
    });
  });
});

describe("worldLogWords", () => {
  const names = { "ent-1": "Ada", "ent-2": "AGEZT" };

  it("tells an operation as a sentence and names both ends of a connection", () => {
    expect(worldLogWords({ op: "create", what: "entity", label: "Ada [person]" }, names)).toBe("Learned: Ada (person)");
    expect(worldLogWords({ op: "create", what: "relation", label: "ent-1 depends_on ent-2" }, names)).toBe(
      "Learned: Ada depends on AGEZT",
    );
    expect(worldLogWords({ op: "forget", what: "entity", label: "The old_laptop" }, names)).toBe("Forgot: The old_laptop");
  });

  it("does not print the hash of one that was forgotten", () => {
    const gone = "0a".repeat(32);
    expect(worldLogWords({ op: "create", what: "relation", label: `ent-1 owns ${gone}` }, names)).toBe(
      "Learned: Ada owns something forgotten",
    );
  });

  it("says so when the row carries no name, and reads an unknown operation off its own word", () => {
    expect(worldLogWords({ op: "forget", what: "relation", label: "" }, names)).toBe("Forgot: a connection");
    expect(worldLogWords({}, names)).toBe("Changed: something without a name");
    expect(worldLogWords({ op: "rewound", label: "Ada" }, names)).toBe("Rewound: Ada");
  });
});

describe("the picture of the world", () => {
  it("draws the best connected first, then the weightiest, and never one without an id", () => {
    const ents = [
      { id: "a", weight: 1 },
      { id: "b", weight: 9 },
      { id: "c", weight: 2 },
      { weight: 99 },
    ];
    expect(worldGraphEntities(ents, [{ from: "a", to: "c" }], 3).map((e) => e.id)).toEqual(["c", "a", "b"]);
    expect(worldGraphEntities(ents, [], 1).map((e) => e.id)).toEqual(["b"]);
  });

  it("puts no name on top of another, and draws the same picture every time", () => {
    const ids = Array.from({ length: 40 }, (_, i) => `e${i}`);
    const edges = ids.map((id, i) => ({ from: id, to: `e${(i * 7) % 5}` }));
    const box = { w: 100, h: 50 };
    const at = worldLayout(ids, edges, box);
    expect(worldLayout(ids, edges, box)).toEqual(at);
    for (const a of ids) {
      for (const b of ids) {
        if (a >= b) continue;
        const apart = Math.abs(at[a].x - at[b].x) >= box.w * 0.95 || Math.abs(at[a].y - at[b].y) >= box.h * 0.95;
        expect(apart, `${a} and ${b}`).toBe(true);
      }
    }
  });

  it("places one, two and unconnected names at real positions", () => {
    for (const ids of [["a"], ["a", "b"], ["a", "b", "c"]]) {
      const at = Object.values(worldLayout(ids, []));
      expect(at).toHaveLength(ids.length);
      for (const p of at) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
    }
    expect(worldLayout([], [])).toEqual({});
  });
});
