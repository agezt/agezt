// The marketplace's rules, in one place.
//
// WHY THIS EXISTS
//
// The Marketplace row answers one question — what can this agent be GIVEN? —
// and answering it needs a handful of rules: which packs a filter leaves, how
// they are ordered, what a signing posture is called, what an install's stream
// said, and what the console says back. The legacy page owned every one of
// those rules inside its own component, which is exactly the shape the V2 layer
// cannot migrate (src/boundaries.test.ts, R2: the shared layer may not import a
// feature).
//
// So the rules live here, and BOTH surfaces read them: the V2 row
// (`components/v2/fleet/market.tsx`) and the legacy page
// (`features/market/components/page.tsx`), which the console still serves while
// the V2 flag is off. One copy of the rules, two renderings — the same
// discipline every migrated row in this repo follows.
import { ShieldAlert, ShieldCheck, type LucideIcon } from "lucide-react";
import { authHeaders, getJSON } from "@/app/api";
import type {
  ConsoleErrorResponse,
  MarketAddSourceResponse,
  MarketListResponsePacksItem,
  MarketShowResponse,
  MarketShowResponseVet,
} from "@/app/api/types.generated";
import { parseSSEChunk, type ChatFrame } from "@/lib/chat";

// ── the rows the surfaces read ─────────────────────────────────────────────

/**
 * A marketplace catalogue row joined with install state (kernel/market.Listing).
 *
 * `builtin` is deliberately NOT here: the daemon sends it, and no surface has
 * ever read it. A field a type carries and nobody reads is a field that can
 * change meaning without anyone noticing.
 */
export type Pack = {
  name: MarketListResponsePacksItem["name"];
  version: MarketListResponsePacksItem["version"];
  description?: MarketListResponsePacksItem["description"];
  category?: MarketListResponsePacksItem["category"];
  tags?: MarketListResponsePacksItem["tags"];
  signed?: MarketListResponsePacksItem["signed"];
  featured?: MarketListResponsePacksItem["featured"];
  downloads?: MarketListResponsePacksItem["downloads"];
  skill_count?: MarketListResponsePacksItem["skill_count"];
  mcp_count?: MarketListResponsePacksItem["mcp_count"];
  tool_count?: MarketListResponsePacksItem["tool_count"];
  marketplace?: MarketListResponsePacksItem["marketplace"];
  installed?: MarketListResponsePacksItem["installed"];
  update_available?: MarketListResponsePacksItem["update_available"];
};

/** A configured remote marketplace source (kernel/market.Source). */
export type MarketSource = {
  name: MarketAddSourceResponse["name"];
  url: MarketAddSourceResponse["url"];
  pubkey?: MarketAddSourceResponse["pubkey"];
};

/** The order the gallery can be read in. */
export type SortKey = "featured" | "popular" | "name";

/**
 * The pack's pre-install security review (kernel/market.VetReport). Purely
 * informational — installs are never blocked on it (default-allow posture).
 */
export type VetReport = {
  verdict: MarketShowResponseVet["verdict"];
  findings?: MarketShowResponseVet["findings"];
};

/** A pack's readable contents, for the "What's inside" panel and the detail view. */
export type PackDetails = {
  skills: NonNullable<MarketShowResponse["skills"]>;
  mcp_servers: NonNullable<MarketShowResponse["mcp_servers"]>;
  tools: NonNullable<MarketShowResponse["tools"]>;
  vet?: MarketShowResponse["vet"];
};

/** One marketplace install/uninstall progress step (kernel/market.Event). */
export interface MarketStep {
  stage: string; // skill | mcp | tool | done
  name?: string;
  ok: boolean;
  detail?: string;
}

// ── the guards ─────────────────────────────────────────────────────────────

// MARKET_PACK_WINDOW is how many pack rows render at once. /api/market has no
// cursor, so the whole catalogue arrives in one fetch — the window keeps a big
// catalogue from ballooning the DOM, and a load-more footer grows it
// client-side. It resets on every search/category/filter change. Category
// chips and the header counts stay computed over the FULL list.
export const MARKET_PACK_WINDOW = 60;

// MARKET_FEATURED_WINDOW is how many editor's picks the legacy gallery's front
// strip owns. A strip that grows with the catalogue stops being a front page.
// It stays module-private: no surface reads it, so no surface can disagree
// about it — the legacy page reads the PICKS, and `marketFeatured` is what says
// how many there are.
const MARKET_FEATURED_WINDOW = 6;

/** The three orders the gallery offers, in the order the picker lists them. */
export const MARKET_SORTS: { id: SortKey; label: string }[] = [
  { id: "featured", label: "Featured" },
  { id: "popular", label: "Most installed" },
  { id: "name", label: "Name" },
];

// ── what a pack IS, said once ──────────────────────────────────────────────

/** compactCount renders 1_200 → "1.2k" for the download signal. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(1)}m`;
}

/** How a pack's contents split — the three numbers every surface prints. */
export function marketPackContents(p: Pack): { skills: number; mcp: number; tools: number } {
  return {
    skills: p.skill_count ?? 0,
    mcp: p.mcp_count ?? 0,
    tools: p.tool_count ?? 0,
  };
}

/**
 * The census the tiles above the V2 table are drawn from.
 *
 * It is computed over the FULL catalogue, never over the render window — a
 * tile that counted only the rows on screen would change its number when the
 * operator pressed "load more".
 */
export function marketCensus(packs: Pack[] | null | undefined): {
  packs: number;
  installed: number;
  signed: number;
  updates: number;
} {
  const all = packs ?? [];
  let installed = 0;
  let signed = 0;
  let updates = 0;
  for (const p of all) {
    if (p.installed) installed++;
    if (p.signed) signed++;
    if (p.update_available) updates++;
  }
  return { packs: all.length, installed, signed, updates };
}

/** The page's own sentence about the catalogue — both surfaces lead with it. */
export function marketCatalogueSentence(packs: Pack[] | null | undefined): string {
  const c = marketCensus(packs);
  return `${c.packs} pack${c.packs === 1 ? "" : "s"} · ${c.installed} installed`;
}

/** The sources panel's sentence about how many remote marketplaces are wired. */
export function marketSourceSentence(count: number): string {
  return `${count} configured source${count === 1 ? "" : "s"}`;
}

// ── what the gallery SHOWS ─────────────────────────────────────────────────

/** The category chips: "all" plus every category the catalogue actually has. */
export function marketCategories(packs: Pack[] | null | undefined): string[] {
  const seen = new Set<string>();
  for (const p of packs ?? []) if (p.category) seen.add(p.category);
  return ["all", ...Array.from(seen).sort()];
}

/** Whether any filter is on — the strip only fronts the UNFILTERED gallery. */
export function marketFilterActive(query: string, category: string, installedOnly: boolean): boolean {
  return query.trim() !== "" || category !== "all" || installedOnly;
}

/** The editor's picks the legacy front strip owns. */
export function marketFeatured(packs: Pack[] | null | undefined): Pack[] {
  return (packs ?? []).filter((p) => p.featured).slice(0, MARKET_FEATURED_WINDOW);
}

/** What a filter row carries — the four inputs every gallery surface holds. */
export type MarketFilters = {
  query: string;
  category: string;
  installedOnly: boolean;
  sort: SortKey;
};

// The three orders, as comparators. Each falls back to the pack's name, so a
// catalogue with equal keys is not a catalogue whose order changes on reload.
const SORT: Record<SortKey, (a: Pack, b: Pack) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  popular: (a, b) => (b.downloads ?? 0) - (a.downloads ?? 0) || a.name.localeCompare(b.name),
  featured: (a, b) =>
    Number(!!b.featured) - Number(!!a.featured) ||
    (b.downloads ?? 0) - (a.downloads ?? 0) ||
    a.name.localeCompare(b.name),
};

/**
 * The packs a gallery shows: the filters applied, then the order asked for.
 *
 * It does NOT remove the front strip's picks. The strip is a LAYOUT decision —
 * the legacy gallery draws its picks above the grid and must not print them
 * twice — so the exclusion belongs to the surface that draws the strip, not to
 * the rule that says which packs match. A surface with no strip (the V2 table)
 * shows every match.
 */
export function marketVisiblePacks(
  packs: Pack[] | null | undefined,
  filters: MarketFilters,
): Pack[] {
  const q = filters.query.trim().toLowerCase();
  const list = (packs ?? []).filter((p) => {
    if (filters.installedOnly && !p.installed) return false;
    if (filters.category !== "all" && p.category !== filters.category) return false;
    if (!q) return true;
    const hay = `${p.name} ${p.description ?? ""} ${(p.tags || []).join(" ")}`.toLowerCase();
    return hay.includes(q);
  });
  return [...list].sort(SORT[filters.sort]);
}

// ── what a security posture IS CALLED ──────────────────────────────────────

/**
 * The trust chip's explanation.
 *
 * Signing is the primary trust signal (Ed25519 over canonical bytes): signed
 * means a publisher vouched for these exact bytes, unsigned means installable
 * but unattributed. The sentence is here because a chip that says "signed" in
 * one surface and "verified" in the other is two different promises.
 */
export function marketTrustTitle(signed?: boolean): string {
  return signed
    ? "Signed — publisher-attested bytes"
    : "Unsigned — installable, but no publisher signature";
}

type VetTone = { tone: "good" | "warn" | "bad"; label: string; icon: LucideIcon };

const VET_TONES: Record<string, VetTone> = {
  clean: { tone: "good", label: "Security: clean", icon: ShieldCheck },
  caution: { tone: "warn", label: "Security: review", icon: ShieldAlert },
  danger: { tone: "bad", label: "Security: risky", icon: ShieldAlert },
};

/**
 * How a pre-install review verdict reads.
 *
 * An unknown verdict is NOT clean and NOT risky — it is unreviewed, which is
 * what `caution` says. Falling back to the clean tone would paint a pack the
 * daemon could not classify as the safest thing on the page.
 */
export function marketVetTone(verdict: string | undefined): VetTone {
  return (verdict && VET_TONES[verdict]) || VET_TONES.caution;
}

/** The vet badge's tooltip: how many findings are behind the verdict. */
export function marketFindingTitle(findings: number): string {
  return findings > 0 ? `${findings} finding(s) — expand for detail` : "No risky patterns found";
}

/** How one finding's severity reads. Anything the daemon did not grade is neutral. */
export function marketFindingTone(severity: string | undefined): "bad" | "warn" | "neutral" {
  if (severity === "danger") return "bad";
  if (severity === "warn") return "warn";
  return "neutral";
}

// ── what a pack's README is ────────────────────────────────────────────────

// stripFrontmatter drops a leading YAML block so the rendered README shows the
// instructional body, not the raw metadata header.
function stripFrontmatter(md: string): string {
  const m = md.match(/^---\n[\s\S]*?\n---\n?/);
  return m ? md.slice(m[0].length) : md;
}

/**
 * The pack's README — the first skill's SKILL.md that actually has a body.
 *
 * A pack's first skill is not always its documented one, so the first
 * NON-EMPTY `skill_md` is the one that renders; a pack whose skills carry only
 * frontmatter has no README rather than an empty panel.
 */
export function marketReadme(details: PackDetails | null | undefined): string | undefined {
  const md = details?.skills
    ?.map((s) => s.skill_md)
    .find((body) => body && body.trim().length > 0);
  return md ? stripFrontmatter(md) : undefined;
}

// ── what the console SAYS ──────────────────────────────────────────────────

/** One transient message. The kinds are the feedback layer's own. */
export type MarketToast = { message: string; kind: "success" | "error" | "info" };

/**
 * What a successful install tells the operator.
 *
 * Three separate facts, three separate toasts: the install happened, the
 * security review tripped (the operator must be able to act on that without it
 * scrolling away), and the pack needs CLI tools the host does not have.
 */
export function marketInstallToasts(name: string, result: Record<string, unknown>): MarketToast[] {
  const out: MarketToast[] = [
    {
      message: result.unsigned ? `Installed ${name} (unsigned)` : `Installed ${name}`,
      kind: "success",
    },
  ];
  if (result.vet_verdict === "danger") {
    out.push({
      message: `${name} tripped the security review — open its details to see why`,
      kind: "error",
    });
  }
  const reqs = Array.isArray(result.tool_reqs) ? (result.tool_reqs as string[]) : [];
  if (reqs.length > 0) {
    out.push({
      message: `${name} needs CLI tools: ${reqs.join(", ")} — install them in Toolbox`,
      kind: "info",
    });
  }
  return out;
}

/** What a successful uninstall tells the operator. */
export function marketUninstallToasts(name: string): MarketToast[] {
  return [{ message: `Uninstalled ${name}`, kind: "success" }];
}

/** What a source add tells the operator — the sync it triggers is the point. */
export function marketSourceAddedToasts(): MarketToast[] {
  return [{ message: "Source added — syncing…", kind: "info" }];
}

/** What a source removal tells the operator. */
export function marketSourceRemovedToasts(name: string): MarketToast[] {
  return [{ message: `Removed ${name}`, kind: "success" }];
}

/**
 * What a sync tells the operator.
 *
 * A sync that answered is a success even when some sources failed — the
 * operator needs both facts, and a single error toast would hide the packs
 * that DID arrive.
 */
export function marketSyncToasts(res: { packs?: number; partial_error?: string }): MarketToast[] {
  const out: MarketToast[] = [{ message: `Synced ${res.packs ?? 0} pack(s)`, kind: "success" }];
  if (res.partial_error) {
    out.push({ message: `Some sources failed: ${res.partial_error}`, kind: "error" });
  }
  return out;
}

/**
 * The confirmation an uninstall asks for — ONE object, both surfaces.
 *
 * The sentence names what is quarantined and what is left alone, because
 * "uninstall" alone does not say that shared resources survive.
 */
export function marketUninstallConfirm(name: string): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Uninstall ${name}?`,
    message:
      "Its skills are quarantined and its MCP servers removed. Shared resources are left alone.",
    confirmLabel: "Uninstall",
    danger: true,
  };
}

/**
 * The confirmation a source removal asks for — ONE object, both surfaces.
 *
 * The sentence says what is dropped and what survives, because "remove source"
 * alone does not say that installed packs stay installed.
 */
export function marketRemoveSourceConfirm(name: string): {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
} {
  return {
    title: `Remove source ${name}?`,
    message: "Its cached catalogue is dropped. Already-installed packs stay installed.",
    confirmLabel: "Remove",
    danger: true,
  };
}

// ── the daemon's own endpoints ─────────────────────────────────────────────

// fetchPackDetails resolves one pack's contents (skills + MCP servers + CLI
// tools) plus its security review from the read-only show endpoint, for lazy
// on-open loading.
export async function fetchPackDetails(name: string, marketplace?: string): Promise<PackDetails> {
  const res = await getJSON("/api/market/show", {
    name,
    marketplace: marketplace || "",
  });
  return {
    skills: res.skills || [],
    mcp_servers: res.mcp_servers || [],
    tools: res.tools || [],
    vet: res.vet,
  };
}

/**
 * streamMarket POSTs to a market install/uninstall endpoint and yields each SSE
 * frame (open → per-item progress → done/error), reusing the shared SSE parser.
 */
export async function streamMarket(
  path: "/api/market/install" | "/api/market/uninstall",
  body: Record<string, unknown>,
  onFrame: (f: ChatFrame) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `HTTP ${res.status}`;
    try {
      // The console's error envelope: the console's OWN row, from the
      // generated catalogue — this view names no field of it by hand.
      const j = (await res.json()) as ConsoleErrorResponse;
      if (j?.error) msg = String(j.error);
    } catch {
      /* no JSON body */
    }
    throw new Error(msg);
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const { frames, rest } = parseSSEChunk(buf);
    buf = rest;
    for (const f of frames) onFrame(f);
  }
  // The parser only hands back a frame once it has seen the blank line that
  // ends it, so a stream that closes without its final separator leaves the
  // last frame sitting in the buffer — and the terminal `done` frame is the one
  // the caller reads the install's result out of. Terminating the tail here is
  // what makes that frame arrive instead of being dropped.
  buf += dec.decode();
  if (buf.trim()) {
    const { frames } = parseSSEChunk(`${buf}\n\n`);
    for (const f of frames) onFrame(f);
  }
}

/**
 * stepFromFrame extracts a MarketStep from a progress frame's payload, or null
 * for non-progress frames (open/done/error).
 */
export function stepFromFrame(f: ChatFrame): MarketStep | null {
  if (f.kind !== "market.install.progress" && f.kind !== "market.uninstall.progress") return null;
  const p = f.payload || {};
  return {
    stage: String(p.stage ?? ""),
    name: p.name ? String(p.name) : undefined,
    ok: Boolean(p.ok),
    detail: p.detail ? String(p.detail) : undefined,
  };
}
