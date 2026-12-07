// page.tsx — the legacy Skills page. It draws the SAME rules as the V2 row
// (`components/v2/fleet/skills.tsx`) and opens the SAME author dialog
// (`components/v2/fleet/skills-dialogs.tsx`); what it keeps of its own is the
// legacy layout — a card per skill under two panels and a stacked lifecycle bar
// — and the legacy primitives the console still serves while the V2 flag is off.
//
// THE FORM IS NOT DRAWN HERE ANY MORE
//
// It was a hand-rolled `role="dialog"` (`SkillModal`) wrapping four disclosures
// (`SkillFormBlock`) and 200 lines of form state — the one entry
// `src/ds.v2.test.ts` still carried for this file. It is now the shared Radix
// dialog, opened from the same buttons, so a fix to a field is a fix to both
// shells and this page no longer carries a second copy of the contract.
//
// The reading, the writes, the busy state and the per-library scan/diff memo are
// not here either — `use-skills.ts` owns them for both shells.

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Share2,
  ShieldX,
  Sparkles,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn, fmtAgo, fmtTime } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Page } from "@/components/ui/page";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty";
import { ErrorText } from "@/components/JsonView";
import { SectionPanel } from "@/components/ui/section-panel";
import { LoadMoreFooter } from "@/components/ui/load-more-footer";
import { SkillAuthorDialog } from "@/components/v2/fleet/skills-dialogs";
import { useSkillLibrary, useSkills } from "@/components/v2/fleet/use-skills";
import {
  SKILL_CARD_WINDOW,
  SKILL_DIFF_WINDOW,
  SKILL_PROPOSAL_WINDOW,
  SKILL_SCAN_FINDING_WINDOW,
  SKILL_STATUS_ORDER,
  SKILL_TRIGGER_WINDOW,
  shortRef,
  skillDiffWindow,
  skillFilterOffered,
  skillIdleUses,
  skillMatches,
  skillProposalWindow,
  skillProposals,
  skillRowKeys,
  skillScanFindingWindow,
  skillScanLabel,
  skillScanTone,
  skillStatusCensus,
  skillStatusTone,
  skillTriggerWindow,
  skillUnknownStatusSentence,
  skillUsageSentence,
  type Skill,
  type SkillAction,
  type SkillDiffReport,
  type SkillScanReport,
} from "@/lib/skills";
import type { Tone } from "@/lib/tone";

/** The legacy badge speaks its own vocabulary; a tone is a meaning, not a class. */
function badgeVariant(tone: Tone): "default" | "good" | "warn" | "bad" | "accent" {
  return tone === "muted" ? "default" : tone;
}

// STATUS_BAR drives the lifecycle bar: the colour each status is drawn in. The
// ORDER and the COUNTS come from `lib/skills.ts` — this table is presentation.
const STATUS_BAR: Record<string, { bar: string; text: string }> = {
  active: { bar: "bg-good", text: "text-good" },
  shadow: { bar: "bg-accent", text: "text-accent" },
  draft: { bar: "bg-muted", text: "text-foreground" },
  quarantined: { bar: "bg-bad", text: "text-bad" },
  archived: { bar: "bg-panel", text: "text-muted" },
};

/**
 * The library's lifecycle health at a glance: a stacked proportion bar plus a
 * count chip per status.
 *
 * The bar carries a segment for the statuses this console does NOT know, so its
 * segments still add up to the total — the property the legacy bar broke by
 * counting an unknown status and then not drawing it.
 */
function StatusSummary({ skills }: { skills: Skill[] }) {
  const census = skillStatusCensus(skills);
  const present = SKILL_STATUS_ORDER.filter((s) => census.counts[s] > 0);
  const unknownSentence = skillUnknownStatusSentence(census.unknown);
  const chips = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs">
      {present.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", STATUS_BAR[s].bar)} />
          <span className={cn("font-semibold tabular-nums", STATUS_BAR[s].text)}>{census.counts[s]}</span>
          <span className="text-muted">{s}</span>
        </span>
      ))}
      {census.unknownTotal > 0 && (
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full bg-border" />
          <span className="font-semibold tabular-nums text-muted">{census.unknownTotal}</span>
          <span className="text-muted">unknown</span>
        </span>
      )}
    </div>
  );
  if (present.length < 2 && census.unknownTotal === 0) {
    // One status means one segment — a solid full-width bar saying only what
    // the chip beneath it already says. Keep the chip, drop the bar.
    return chips;
  }
  return (
    <div className="glass rounded-xl p-3">
      <div className="flex h-2.5 overflow-hidden rounded-full bg-panel">
        {present.map((s) => (
          <div
            key={s}
            className={cn("h-full transition-[width] duration-500", STATUS_BAR[s].bar)}
            style={{ width: `${(census.counts[s] / census.total) * 100}%` }}
            title={`${census.counts[s]} ${s}`}
          />
        ))}
        {census.unknownTotal > 0 && (
          <div
            className="h-full bg-border transition-[width] duration-500"
            style={{ width: `${(census.unknownTotal / census.total) * 100}%` }}
            title={`${census.unknownTotal} with a status this console does not know`}
          />
        )}
      </div>
      <div className="mt-2">{chips}</div>
      {unknownSentence && <p className="mt-2 px-1 text-xs text-muted">{unknownSentence}</p>}
    </div>
  );
}

function SkillProvenance({ skill, diff }: { skill: Skill; diff: SkillDiffReport | null }) {
  if (!skill.id && !skill.source_event && !skill.lineage?.length && !skill.resources?.length && !diff) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
      {skill.id && (
        <span title={skill.id}>
          hash <code className="rounded bg-panel px-1 py-0.5">{shortRef(skill.id, 12)}</code>
        </span>
      )}
      {skill.source_event && (
        <span title={skill.source_event}>
          source <code className="rounded bg-panel px-1 py-0.5">{shortRef(skill.source_event, 12)}</code>
        </span>
      )}
      {diff && (
        <span title={diff.parentID}>
          parent <code className="rounded bg-panel px-1 py-0.5">{shortRef(diff.parentID, 12)}</code>
        </span>
      )}
      {diff && diff.lines.length > 0 && (
        <span>
          diff <span className="text-good">+{diff.added}</span> <span className="text-bad">-{diff.removed}</span>
        </span>
      )}
      {skill.resources?.length ? (
        <span>
          {skill.resources.length} resource{skill.resources.length === 1 ? "" : "s"}
        </span>
      ) : null}
    </div>
  );
}

function SkillDiffPreview({ diff }: { diff: SkillDiffReport }) {
  if (diff.lines.length === 0) {
    return (
      <div className="rounded-md border border-border bg-panel p-2 text-[11px] text-muted">
        Parent {shortRef(diff.parentID, 12)} is not available in the current list.
      </div>
    );
  }
  if (diff.added === 0 && diff.removed === 0) {
    return (
      <div className="rounded-md border border-border bg-panel p-2 text-[11px] text-muted">
        No body changes from parent {shortRef(diff.parentID, 12)}.
      </div>
    );
  }
  const { shown, hidden } = skillDiffWindow(diff.lines);
  return (
    <div className="rounded-md border border-border bg-panel p-2">
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words text-[11px]">
        {shown.map((line, i) => (
          <div
            key={i}
            className={line.sign === "+" ? "text-good" : line.sign === "-" ? "text-bad" : "text-muted"}
          >
            {line.sign} {line.text}
          </div>
        ))}
      </pre>
      {hidden > 0 && (
        <p className="mt-1 text-[11px] text-muted">
          {hidden} more diff line{hidden === 1 ? "" : "s"} not shown — the preview holds {SKILL_DIFF_WINDOW} lines
          around the first change.
        </p>
      )}
    </div>
  );
}

function SkillScanSummary({ report }: { report: SkillScanReport }) {
  if (report.count === 0) return null;
  const { shown, hidden } = skillScanFindingWindow(report);
  return (
    <div className="mt-2 rounded-md border border-warn/30 bg-warn/5 px-2 py-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <AlertTriangle className="size-3.5 text-warn" />
        <Badge variant={badgeVariant(skillScanTone(report.maxSeverity))}>{skillScanLabel(report.maxSeverity)}</Badge>
        <span className="text-xs text-muted">
          {report.count} scanner finding{report.count === 1 ? "" : "s"}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {shown.map((f) => (
          <span
            key={f.code}
            title={f.message}
            className="rounded border border-border bg-panel px-1.5 py-0.5 text-[11px] text-muted"
          >
            {f.code}
          </span>
        ))}
      </div>
      {hidden > 0 && (
        <p className="mt-1 text-[11px] text-muted">
          {hidden} more finding{hidden === 1 ? "" : "s"} not shown — the first {SKILL_SCAN_FINDING_WINDOW} codes are
          drawn.
        </p>
      )}
    </div>
  );
}

function IconBtn({
  label,
  tone,
  icon: Icon,
  busy,
  onClick,
}: {
  label: string;
  tone: "good" | "bad" | "muted";
  icon: LucideIcon;
  busy?: boolean;
  onClick: () => void;
}) {
  const c = {
    good: "border-good text-good hover:bg-good",
    bad: "border-bad text-bad hover:bg-bad",
    muted: "border-border text-muted hover:border-accent",
  }[tone];
  return (
    <button
      onClick={onClick}
      disabled={busy}
      title={label}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded border px-1.5 text-xs transition-colors hover:text-white disabled:opacity-50",
        c,
      )}
    >
      <Icon className="size-3" /> {label}
    </button>
  );
}

// Skills is the learned-procedure library: each skill is a card with its status,
// description, triggers, required tools, shadow/usage metrics and the full
// procedure body (expandable), plus its promote / quarantine / revert controls.
export function Skills() {
  const {
    skills,
    idle,
    err,
    hygieneErr,
    loading,
    authoring,
    setAuthoring,
    isBusy,
    act,
    authored,
    authorFailed,
    reload,
  } = useSkills();
  const { scans, diffs } = useSkillLibrary(skills);
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const [win, setWin] = useState(SKILL_CARD_WINDOW);

  // Reset the render window whenever the filter changes so a new query always
  // starts from the top of its result set.
  useEffect(() => {
    setWin(SKILL_CARD_WINDOW);
  }, [q]);

  const list = skills || [];
  const proposals = skillProposals(list);
  const proposalWindow = skillProposalWindow(proposals);
  const query = q.trim().toLowerCase();
  const shown = query ? list.filter((s) => skillMatches(s, query)) : list;
  const keys = useMemo(() => skillRowKeys(shown), [shown]);
  const offerFilter = skillFilterOffered(list.length);
  const scanOf = (skill: Skill) => scans.get(skill.id || "");
  const diffOf = (skill: Skill) => diffs.get(skill.id || "") ?? null;

  function run(skill: Skill, action: SkillAction) {
    void act(skill, action);
  }

  return (
    <Page
      icon={Sparkles}
      title="Skills"
      actions={
        <>
          <Button size="sm" onClick={() => setAuthoring("new")} title="Author a skill">
            <Plus className="size-3.5" /> Author skill
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void reload()} disabled={loading} title="Reload">
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </>
      }
    >
      {hygieneErr ? (
        <SectionPanel icon={AlertTriangle} title="Idle skills" status="could not be read" tone="warn">
          <p className="text-xs text-muted">
            {hygieneErr} — an empty idle panel would have meant &ldquo;nothing is stale&rdquo;, which is not what a
            failed read means.
          </p>
          <Button variant="ghost" size="sm" onClick={() => void reload()} title="Read the idle skills again">
            <RefreshCw className="size-3.5" /> Try again
          </Button>
        </SectionPanel>
      ) : idle.length > 0 ? (
        <SectionPanel icon={AlertTriangle} title="Idle skills" status={`${idle.length} stale`} tone="warn">
          <ul className="space-y-1">
            {idle.map((s, i) => (
              <li key={s.id || `idle-${i}`} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate font-medium text-foreground/85">{s.name}</span>
                <span className="shrink-0 text-xs text-muted">{skillIdleUses(s.metrics)}</span>
                <button
                  onClick={() => run(s, "retire")}
                  disabled={isBusy(s.id)}
                  className="shrink-0 rounded px-1.5 py-0.5 text-xs text-bad hover:bg-bad/10"
                >
                  retire
                </button>
              </li>
            ))}
          </ul>
        </SectionPanel>
      ) : null}

      {proposals.length > 0 && (
        <SectionPanel icon={Sparkles} title="Forge Workshop" status={`${proposals.length} pending`} tone="accent">
          <ul className="space-y-1.5">
            {proposalWindow.shown.map((s) => {
              const scan = scanOf(s);
              const diff = diffOf(s);
              return (
                <li key={s.id} className="flex items-center gap-2 text-xs">
                  <Badge variant={badgeVariant(skillStatusTone(s.status))}>{s.status || "(no status)"}</Badge>
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground/85">{s.name}</span>
                  {scan && (
                    <Badge variant={badgeVariant(skillScanTone(scan.maxSeverity))}>
                      {skillScanLabel(scan.maxSeverity)}
                    </Badge>
                  )}
                  {diff && diff.lines.length > 0 && (
                    <span className="shrink-0 text-[11px] text-muted">
                      <span className="text-good">+{diff.added}</span> <span className="text-bad">-{diff.removed}</span>
                    </span>
                  )}
                  <button
                    onClick={() => run(s, "promote")}
                    disabled={isBusy(s.id)}
                    className="shrink-0 rounded px-1.5 py-0.5 text-xs text-good hover:bg-good/10"
                  >
                    apply
                  </button>
                  <button
                    onClick={() => run(s, "reject")}
                    disabled={isBusy(s.id)}
                    className="shrink-0 rounded px-1.5 py-0.5 text-xs text-bad hover:bg-bad/10"
                  >
                    reject
                  </button>
                </li>
              );
            })}
          </ul>
          {proposalWindow.hidden > 0 && (
            <p className="mt-1.5 text-xs text-muted">
              {proposalWindow.hidden} more proposal{proposalWindow.hidden === 1 ? "" : "s"} not shown — the workshop
              draws the first {SKILL_PROPOSAL_WINDOW}.
            </p>
          )}
        </SectionPanel>
      )}

      {err ? (
        <ErrorText>{err}</ErrorText>
      ) : !skills ? (
        <SkeletonList count={4} lines={2} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No skills learned yet"
          hint={
            <>
              Skills are reusable procedures the agent distills from successful runs — it learns them with the{" "}
              <code className="rounded bg-panel px-1 py-0.5">skill</code> tool, then proves them in shadow before
              they go active.
            </>
          }
        />
      ) : (
        <div className="space-y-2">
          <StatusSummary skills={list} />
          {offerFilter && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="filter skills..."
                aria-label="Filter skills"
                className="h-8 w-full rounded-md border border-border bg-panel pl-7 pr-12 text-xs text-foreground outline-none focus-visible:border-accent"
              />
              {query && (
                <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">
                  {shown.length}/{list.length}
                </span>
              )}
            </div>
          )}
          {shown.length === 0 ? (
            <p className="px-1 py-2 text-xs text-muted">no skills match "{q.trim()}"</p>
          ) : (
            <>
              {shown.slice(0, win).map((s, i) => {
                const key = keys[i];
                const scan = scanOf(s);
                const diff = diffOf(s);
                const isOpen = !!openIds[key];
                const triggers = skillTriggerWindow(s.triggers);
                const usage = skillUsageSentence(s.metrics, s.status);
                const proposal = s.status === "draft" || s.status === "shadow";
                return (
                  <div key={key} className="glass rounded-xl p-3">
                    <div className="flex items-center gap-2">
                      <Badge variant={badgeVariant(skillStatusTone(s.status))}>{s.status || "(no status)"}</Badge>
                      <span className="truncate text-sm font-semibold">{s.name || "—"}</span>
                      {s.version != null && <span className="text-xs text-muted">v{s.version}</span>}
                      {s.agent && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-0.5 text-xs text-accent"
                          title={`private skill — only the "${s.agent}" agent retrieves it`}
                        >
                          <Bot className="size-2.5" /> {s.agent}
                        </span>
                      )}
                      <div className="ml-auto flex shrink-0 gap-1">
                        {s.id && s.body && (
                          <IconBtn label="revise" tone="muted" icon={Pencil} onClick={() => setAuthoring(s)} />
                        )}
                        {s.agent && s.id && (
                          <IconBtn
                            label="share"
                            tone="good"
                            icon={Share2}
                            busy={isBusy(s.id)}
                            onClick={() => run(s, "share")}
                          />
                        )}
                        {proposal && s.id && (
                          <>
                            <IconBtn
                              label="apply"
                              tone="good"
                              icon={Check}
                              busy={isBusy(s.id)}
                              onClick={() => run(s, "promote")}
                            />
                            <IconBtn
                              label="reject"
                              tone="bad"
                              icon={X}
                              busy={isBusy(s.id)}
                              onClick={() => run(s, "reject")}
                            />
                          </>
                        )}
                        {s.status === "active" && s.id && (
                          <IconBtn
                            label="quarantine"
                            tone="bad"
                            icon={ShieldX}
                            busy={isBusy(s.id)}
                            onClick={() => run(s, "quarantine")}
                          />
                        )}
                        {s.id && (
                          <IconBtn
                            label="revert"
                            tone="muted"
                            icon={Undo2}
                            busy={isBusy(s.id)}
                            onClick={() => run(s, "revert")}
                          />
                        )}
                      </div>
                    </div>

                    {s.description && <p className="mt-1.5 text-xs text-foreground/85">{s.description}</p>}

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                      {s.created_ms ? <span title={fmtTime(s.created_ms)}>added {fmtAgo(s.created_ms)}</span> : null}
                      {usage && (
                        <span className={s.status === "active" && !s.metrics?.uses ? "text-amber-500/80" : undefined}>
                          {usage}
                        </span>
                      )}
                      {triggers.shown.length > 0 && (
                        <span>
                          triggers: {triggers.shown.join(", ")}
                          {triggers.hidden > 0 && ` +${triggers.hidden} more`}
                        </span>
                      )}
                      {s.tools_required?.length ? <span>tools: {s.tools_required.join(", ")}</span> : null}
                      {(s.triggers || []).length > SKILL_TRIGGER_WINDOW && (
                        <span>all triggers: {(s.triggers || []).join(", ")}</span>
                      )}
                    </div>

                    <SkillProvenance skill={s} diff={diff} />
                    {scan && <SkillScanSummary report={scan} />}

                    {s.body && (
                      <>
                        <button
                          onClick={() => setOpenIds((m) => ({ ...m, [key]: !m[key] }))}
                          className="mt-2 flex items-center gap-1 text-[11px] text-muted hover:text-foreground"
                        >
                          {isOpen ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />} procedure
                        </button>
                        {isOpen && (
                          <div className="mt-1 space-y-2">
                            {diff && <SkillDiffPreview diff={diff} />}
                            <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-panel p-2 text-[11px] text-foreground/85">
                              {s.body}
                            </pre>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {shown.length > SKILL_CARD_WINDOW && (
                <LoadMoreFooter
                  hasMore={win < shown.length}
                  loadingMore={false}
                  onLoadMore={() => setWin((w) => w + SKILL_CARD_WINDOW)}
                  pageSize={Math.min(SKILL_CARD_WINDOW, Math.max(1, shown.length - win))}
                  label="skills"
                />
              )}
            </>
          )}
        </div>
      )}

      <SkillAuthorDialog
        open={authoring !== null}
        onOpenChange={(open) => {
          if (!open) setAuthoring(null);
        }}
        initial={authoring && authoring !== "new" ? authoring : null}
        onCreated={authored}
        onError={authorFailed}
      />
    </Page>
  );
}
