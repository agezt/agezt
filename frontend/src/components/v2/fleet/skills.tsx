// V2 Skills — the learned-procedure library, as a table.
//
// WHY THIS EXISTS
//
// The page answers one question: what has this fleet learned, what state is it
// in, and what is waiting for a gate? The legacy page answered it with a wall of
// glass cards — a badge, a name, a row of six icon buttons, a metadata line, a
// provenance line, a scan summary and a disclosure for the body, per skill —
// under two panels and a stacked bar.
//
// The shape was right and the pieces were not: the census lied (a skill with no
// status was counted as a draft, and a status this console does not know was
// counted and then dropped, so the bar did not add up), every panel that
// truncated said nothing about what it hid, and the scan and the parent diff ran
// for every visible card on every render — so a keystroke in the filter box
// re-diffed the whole library.
//
// So this is a TABLE of skills with the census in tiles above it:
//
//   - the tiles answer "what is in this library?" before the operator reads a
//     row — how many skills exist, how many are active, how many are still
//     being proven, how many are drafts, how many are quarantined, and how many
//     the hygiene read calls stale;
//   - a status this console does not know is NOT swallowed: it is counted
//     separately and named in a sentence under the tiles;
//   - a skill row says the same things the card said (status, owner, triggers,
//     usage, risk) in one line, and opens its own details — the stored fields,
//     the scanner's findings, the diff against the parent, the procedure body
//     and the actions;
//   - the Forge Workshop queue and the idle list are sections of their own,
//     above the table, because they are work waiting for a decision;
//   - every window that truncates SAYS what it hid.
//
// THE RULES ARE SHARED
//
// Every rule this row draws with — the census, every tone, the filter, the
// scanner, the diff, the window sizes, the confirmations and the import payload
// — comes from `lib/skills.ts`, which the legacy page reads too
// (`src/boundaries.test.ts`, R2). The reading, the writes and the busy state come
// from `use-skills.ts`, which the legacy page uses as well: this row draws the
// answers, it does not fetch them.
import * as React from "react";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  Pencil,
  RefreshCw,
  Search,
  Share2,
  ShieldX,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { fmtAgo, fmtTime } from "@/app/utils";
import { Page, EmptyState, ErrorState, LoadingState } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { SkillAuthorDialog } from "@/components/v2/fleet/skills-dialogs";
import { useSkillLibrary, useSkills } from "@/components/v2/fleet/use-skills";
import {
  SKILL_CARD_WINDOW,
  SKILL_DIFF_WINDOW,
  SKILL_PROPOSAL_WINDOW,
  SKILL_SCAN_FINDING_WINDOW,
  SKILL_TRIGGER_WINDOW,
  shortRef,
  scanSkill,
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

const BADGE_TONE: Record<Tone, BadgeTone> = {
  muted: "neutral",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

/** The scanner's findings, and what the summary hid. */
function ScanSummary({ report }: { report: SkillScanReport }) {
  if (report.count === 0) return null;
  const { shown, hidden } = skillScanFindingWindow(report);
  return (
    <div className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs">
      <div className="flex flex-wrap items-center gap-row-gap">
        <AlertTriangle className="size-3.5 text-ink-muted" />
        <Badge tone={BADGE_TONE[skillScanTone(report.maxSeverity)]}>{skillScanLabel(report.maxSeverity)}</Badge>
        <span className="text-ink-muted">
          {report.count} scanner finding{report.count === 1 ? "" : "s"}
        </span>
      </div>
      <div className="mt-field-gap flex flex-wrap gap-field-gap">
        {shown.map((finding) => (
          <span
            key={finding.code}
            title={finding.message}
            className="rounded-control border border-line-default bg-surface-raised px-field-gap py-0.5 font-mono text-[11px] text-ink-secondary"
          >
            {finding.code}
          </span>
        ))}
      </div>
      {hidden > 0 && (
        <p className="mt-field-gap text-ink-muted">
          {hidden} more finding{hidden === 1 ? "" : "s"} not shown — the first {SKILL_SCAN_FINDING_WINDOW} codes are
          drawn.
        </p>
      )}
    </div>
  );
}

/** A skill's body against the version it was revised from. */
function DiffPreview({ diff }: { diff: SkillDiffReport }) {
  if (diff.lines.length === 0) {
    return (
      <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
        Parent {shortRef(diff.parentID, 12)} is not available in the current list.
      </p>
    );
  }
  if (diff.added === 0 && diff.removed === 0) {
    return (
      <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
        No body changes from parent {shortRef(diff.parentID, 12)}.
      </p>
    );
  }
  const { shown, hidden } = skillDiffWindow(diff.lines);
  return (
    <div className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap">
      <p className="text-xs text-ink-muted">
        <span className="text-status-good">+{diff.added}</span> <span className="text-status-bad">-{diff.removed}</span>{" "}
        against {diff.parentName || shortRef(diff.parentID, 12)}
      </p>
      <pre className="mt-field-gap max-h-56 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]">
        {shown.map((line, i) => (
          <div
            key={i}
            className={
              line.sign === "+" ? "text-status-good" : line.sign === "-" ? "text-status-bad" : "text-ink-muted"
            }
          >
            {line.sign} {line.text}
          </div>
        ))}
      </pre>
      {hidden > 0 && (
        <p className="mt-field-gap text-xs text-ink-muted">
          {hidden} more diff line{hidden === 1 ? "" : "s"} not shown — the preview holds {SKILL_DIFF_WINDOW} lines
          around the first change.
        </p>
      )}
    </div>
  );
}

/** The actions one skill offers, in the words the shared confirmation uses. */
function SkillActions({
  skill,
  busy,
  onAct,
  onRevise,
}: {
  skill: Skill;
  busy: boolean;
  onAct: (skill: Skill, action: SkillAction) => void;
  onRevise: (skill: Skill) => void;
}) {
  const proposal = skill.status === "draft" || skill.status === "shadow";
  return (
    <div className="flex flex-wrap items-center gap-row-gap">
      {skill.id && skill.body && (
        <Button variant="ghost" size="sm" onClick={() => onRevise(skill)} title="Revise this skill">
          <Pencil className="size-3.5" />
          Revise
        </Button>
      )}
      {skill.id && skill.agent && (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => onAct(skill, "share")}
          title="Share this skill with every agent"
        >
          <Share2 className="size-3.5" />
          Share
        </Button>
      )}
      {skill.id && proposal && (
        <>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onAct(skill, "promote")}
            title="Advance this proposal's gate"
          >
            <Check className="size-3.5" />
            Apply
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => onAct(skill, "reject")}
            title="Reject this proposal"
          >
            <X className="size-3.5" />
            Reject
          </Button>
        </>
      )}
      {skill.id && skill.status === "active" && (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => onAct(skill, "quarantine")}
          title="Quarantine this skill"
        >
          <ShieldX className="size-3.5" />
          Quarantine
        </Button>
      )}
      {skill.id && (
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => onAct(skill, "revert")}
          title="Revert this skill"
        >
          <Undo2 className="size-3.5" />
          Revert
        </Button>
      )}
    </div>
  );
}

export function SkillsV2() {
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
  const [q, setQ] = React.useState("");
  const [openIds, setOpenIds] = React.useState<Record<string, boolean>>({});
  const [win, setWin] = React.useState(SKILL_CARD_WINDOW);

  // Reset the render window whenever the filter changes, so a new query always
  // starts from the top of its result set.
  React.useEffect(() => {
    setWin(SKILL_CARD_WINDOW);
  }, [q]);

  const list = skills || [];
  const census = skillStatusCensus(list);
  const unknownSentence = skillUnknownStatusSentence(census.unknown);
  const proposals = skillProposals(list);
  const proposalWindow = skillProposalWindow(proposals);
  const query = q.trim().toLowerCase();
  const matched = query ? list.filter((s) => skillMatches(s, query)) : list;
  const keys = React.useMemo(() => skillRowKeys(matched), [matched]);
  const visible = matched.slice(0, win);
  const offerFilter = skillFilterOffered(list.length);

  return (
    <Page
      icon={Sparkles}
      title="Skills"
      description="The reusable procedures this fleet has learned, and the gates they are waiting on."
      width="full"
      actions={
        <>
          <Button variant="primary" size="sm" onClick={() => setAuthoring("new")} title="Author a skill">
            <Pencil className="size-3.5" />
            Author skill
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reload()}
            disabled={loading}
            title="Reload"
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} />
          </Button>
        </>
      }
    >
      {err ? (
        <ErrorState message={err} onRetry={() => void reload()} />
      ) : !skills ? (
        <LoadingState label="Skills" />
      ) : (
        <>
          <StatGrid className="sm:grid-cols-3 lg:grid-cols-6">
            <StatTile
              icon={Sparkles}
              label="Skills"
              value={census.total}
              hint="Every skill in the library"
            />
            <StatTile
              icon={Check}
              label="Active"
              value={census.counts.active}
              tone={census.counts.active > 0 ? "good" : "muted"}
              hint="Skills the retrieval pool can reach"
            />
            <StatTile
              icon={Bot}
              label="Shadow"
              value={census.counts.shadow}
              tone={census.counts.shadow > 0 ? "accent" : "muted"}
              hint="Skills being proven before they go active"
            />
            <StatTile
              icon={Pencil}
              label="Draft"
              value={census.counts.draft}
              tone={census.counts.draft > 0 ? "warn" : "muted"}
              hint="Proposals that have not entered shadow yet"
            />
            <StatTile
              icon={ShieldX}
              label="Quarantined"
              value={census.counts.quarantined}
              tone={census.counts.quarantined > 0 ? "bad" : "muted"}
              hint="Skills pulled from the retrieval pool"
            />
            <StatTile
              icon={AlertTriangle}
              label="Idle"
              value={hygieneErr ? "?" : idle.length}
              tone={hygieneErr ? "warn" : idle.length > 0 ? "warn" : "muted"}
              hint="Skills the hygiene read calls stale"
            />
          </StatGrid>

          {unknownSentence && (
            <p className="rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs text-ink-muted">
              {unknownSentence}
            </p>
          )}

          {hygieneErr ? (
            <section className="space-y-field-gap">
              <div className="flex items-center gap-row-gap">
                <AlertTriangle className="size-4 text-status-warn" />
                <h2 className="text-sm font-semibold text-ink-primary">Idle skills</h2>
                <Badge tone="warn">could not be read</Badge>
              </div>
              <p className="text-xs text-ink-muted">
                {hygieneErr} — the library above is still the daemon&apos;s own answer, but the stale-skill read
                failed. An empty idle panel would have meant &ldquo;nothing is stale&rdquo;, which is not what a
                failed read means.
              </p>
              <Button variant="secondary" size="sm" onClick={() => void reload()} title="Read the idle skills again">
                <RefreshCw className="size-3.5" />
                Try again
              </Button>
            </section>
          ) : idle.length > 0 ? (
            <section className="space-y-field-gap">
              <div className="flex items-center gap-row-gap">
                <AlertTriangle className="size-4 text-ink-muted" />
                <h2 className="text-sm font-semibold text-ink-primary">Idle skills</h2>
                <Badge tone="warn">{idle.length} stale</Badge>
              </div>
              <ul className="space-y-field-gap">
                {idle.map((skill, i) => (
                  <li
                    key={skill.id || `idle-${i}`}
                    className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs"
                  >
                    <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">
                      {skill.name || "—"}
                    </span>
                    <span className="shrink-0 text-ink-muted">{skillIdleUses(skill.metrics)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy(skill.id)}
                      onClick={() => act(skill, "retire")}
                      title="Retire this idle skill"
                    >
                      <ShieldX className="size-3.5" />
                      Retire
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {proposals.length > 0 && (
            <section className="space-y-field-gap">
              <div className="flex items-center gap-row-gap">
                <Sparkles className="size-4 text-ink-muted" />
                <h2 className="text-sm font-semibold text-ink-primary">Forge Workshop</h2>
                <Badge tone="accent">{proposals.length} pending</Badge>
              </div>
              <ul className="space-y-field-gap">
                {proposalWindow.shown.map((skill) => {
                  const scan = scans.get(skill.id || "") || scanFallback(skill);
                  const diff = diffs.get(skill.id || "") ?? null;
                  return (
                    <li
                      key={skill.id}
                      className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-inline py-field-gap text-xs"
                    >
                      <Badge tone={BADGE_TONE[skillStatusTone(skill.status)]}>{skill.status || "(no status)"}</Badge>
                      <span className="min-w-0 flex-1 truncate font-medium text-ink-primary">
                        {skill.name || "—"}
                      </span>
                      <Badge tone={BADGE_TONE[skillScanTone(scan.maxSeverity)]}>
                        {skillScanLabel(scan.maxSeverity)}
                      </Badge>
                      {diff && diff.lines.length > 0 && (
                        <span className="shrink-0 text-ink-muted">
                          <span className="text-status-good">+{diff.added}</span>{" "}
                          <span className="text-status-bad">-{diff.removed}</span>
                        </span>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy(skill.id)}
                        onClick={() => act(skill, "promote")}
                        title="Advance this proposal's gate"
                      >
                        <Check className="size-3.5" />
                        Apply
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy(skill.id)}
                        onClick={() => act(skill, "reject")}
                        title="Reject this proposal"
                      >
                        <X className="size-3.5" />
                        Reject
                      </Button>
                    </li>
                  );
                })}
              </ul>
              {proposalWindow.hidden > 0 && (
                <p className="text-xs text-ink-muted">
                  {proposalWindow.hidden} more proposal{proposalWindow.hidden === 1 ? "" : "s"} not shown — the
                  workshop draws the first {SKILL_PROPOSAL_WINDOW}. Filter the table below to reach the rest.
                </p>
              )}
            </section>
          )}

          {list.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No skills learned yet"
              description="Skills are reusable procedures the agent distills from successful runs — it learns them with the skill tool, then proves them in shadow before they go active."
            />
          ) : (
            <>
              {offerFilter && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-inline top-1/2 size-3.5 -translate-y-1/2 text-ink-muted" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="filter skills..."
                    aria-label="Filter skills"
                    className="h-control w-full rounded-control border border-line-control bg-surface-inset pl-8 pr-12 text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                  />
                  {query && (
                    <span className="absolute right-inline top-1/2 -translate-y-1/2 text-xs tabular-nums text-ink-muted">
                      {matched.length}/{list.length}
                    </span>
                  )}
                </div>
              )}

              {matched.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title={`No skills match "${q.trim()}"`}
                  description="The filter reads names, descriptions, statuses, owners, triggers and required tools."
                />
              ) : (
                <Table caption="The skills this fleet has learned, and the state each one is in">
                  <TableHead>
                    <TableHeaderRow>
                      <TableHeaderCell className="w-[22rem]">Skill</TableHeaderCell>
                      <TableHeaderCell className="w-36">Status</TableHeaderCell>
                      <TableHeaderCell className="w-36">Owner</TableHeaderCell>
                      <TableHeaderCell className="w-48">Triggers</TableHeaderCell>
                      <TableHeaderCell className="w-56">Usage</TableHeaderCell>
                      <TableHeaderCell className="w-32">Risk</TableHeaderCell>
                    </TableHeaderRow>
                  </TableHead>
                  <TableBody>
                    {visible.map((skill, i) => {
                      const key = keys[i];
                      const scan = scans.get(skill.id || "") || scanFallback(skill);
                      const diff = diffs.get(skill.id || "") ?? null;
                      const expanded = !!openIds[key];
                      const triggers = skillTriggerWindow(skill.triggers);
                      const usage = skillUsageSentence(skill.metrics, skill.status);
                      return (
                        <React.Fragment key={key}>
                          <TableRow>
                            <TableCell>
                              <div className="flex min-w-0 flex-wrap items-center gap-row-gap">
                                <button
                                  type="button"
                                  aria-expanded={expanded}
                                  onClick={() => setOpenIds((m) => ({ ...m, [key]: !m[key] }))}
                                  title={`Show ${skill.name || "skill"}`}
                                  className="inline-flex items-center gap-field-gap font-medium text-ink-primary outline-none transition-colors hover:text-accent focus-visible:ring-2 focus-visible:ring-focus-ring"
                                >
                                  {skill.name || "—"}
                                  <ChevronDown className={expanded ? "size-3.5 rotate-180" : "size-3.5"} />
                                </button>
                                {skill.version != null && (
                                  <span className="text-xs text-ink-muted">v{skill.version}</span>
                                )}
                              </div>
                              {skill.description && (
                                <p className="mt-field-gap line-clamp-2 text-xs text-ink-muted">{skill.description}</p>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge tone={BADGE_TONE[skillStatusTone(skill.status)]}>
                                {skill.status || "(no status)"}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {skill.agent ? (
                                <Badge tone="accent" title={`private skill — only the "${skill.agent}" agent retrieves it`}>
                                  {skill.agent}
                                </Badge>
                              ) : (
                                <span className="text-xs text-ink-muted">shared</span>
                              )}
                            </TableCell>
                            <TableCell>
                              {triggers.shown.length === 0 ? (
                                <span className="text-xs text-ink-muted">—</span>
                              ) : (
                                <span className="flex flex-wrap items-center gap-field-gap">
                                  {triggers.shown.map((trigger) => (
                                    <span
                                      key={trigger}
                                      className="rounded-control border border-line-default bg-surface-sunken px-field-gap py-0.5 font-mono text-[11px] text-ink-secondary"
                                    >
                                      {trigger}
                                    </span>
                                  ))}
                                  {triggers.hidden > 0 && (
                                    <span
                                      className="text-[11px] text-ink-muted"
                                      title={`${triggers.hidden} more trigger${triggers.hidden === 1 ? "" : "s"}`}
                                    >
                                      +{triggers.hidden} more
                                    </span>
                                  )}
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              <span className={usage ? "text-xs text-ink-secondary" : "text-xs text-ink-muted"}>
                                {usage || "—"}
                              </span>
                            </TableCell>
                            <TableCell>
                              <Badge tone={BADGE_TONE[skillScanTone(scan.maxSeverity)]}>
                                {skillScanLabel(scan.maxSeverity)}
                              </Badge>
                            </TableCell>
                          </TableRow>
                          {expanded && (
                            <TableRow>
                              <TableCell colSpan={6}>
                                <div className="space-y-block">
                                  <dl className="grid gap-field-gap text-xs sm:grid-cols-[10rem_minmax(0,1fr)]">
                                    {skill.created_ms ? (
                                      <React.Fragment key="added">
                                        <dt className="text-ink-muted">added</dt>
                                        <dd className="min-w-0 text-ink-primary" title={fmtTime(skill.created_ms)}>
                                          {fmtAgo(skill.created_ms)}
                                        </dd>
                                      </React.Fragment>
                                    ) : null}
                                    {skill.id && (
                                      <React.Fragment key="hash">
                                        <dt className="text-ink-muted">hash</dt>
                                        <dd className="min-w-0 font-mono text-ink-primary" title={skill.id}>
                                          {shortRef(skill.id, 12)}
                                        </dd>
                                      </React.Fragment>
                                    )}
                                    {skill.source_event && (
                                      <React.Fragment key="source">
                                        <dt className="text-ink-muted">source</dt>
                                        <dd className="min-w-0 font-mono text-ink-primary" title={skill.source_event}>
                                          {shortRef(skill.source_event, 12)}
                                        </dd>
                                      </React.Fragment>
                                    )}
                                    {diff && (
                                      <React.Fragment key="parent">
                                        <dt className="text-ink-muted">parent</dt>
                                        <dd className="min-w-0 font-mono text-ink-primary" title={diff.parentID}>
                                          {shortRef(diff.parentID, 12)}
                                        </dd>
                                      </React.Fragment>
                                    )}
                                    {(skill.tools_required || []).length > 0 && (
                                      <React.Fragment key="tools">
                                        <dt className="text-ink-muted">tools required</dt>
                                        <dd className="min-w-0 text-ink-primary">
                                          {(skill.tools_required || []).join(", ")}
                                        </dd>
                                      </React.Fragment>
                                    )}
                                    {(skill.triggers || []).length > SKILL_TRIGGER_WINDOW && (
                                      <React.Fragment key="triggers">
                                        <dt className="text-ink-muted">all triggers</dt>
                                        <dd className="min-w-0 text-ink-primary">
                                          {(skill.triggers || []).join(", ")}
                                        </dd>
                                      </React.Fragment>
                                    )}
                                    {(skill.resources || []).length > 0 && (
                                      <React.Fragment key="resources">
                                        <dt className="text-ink-muted">resources</dt>
                                        <dd className="min-w-0 text-ink-primary">
                                          {(skill.resources || []).length} file
                                          {(skill.resources || []).length === 1 ? "" : "s"}
                                        </dd>
                                      </React.Fragment>
                                    )}
                                  </dl>

                                  <ScanSummary report={scan} />
                                  {diff && <DiffPreview diff={diff} />}

                                  {skill.body && (
                                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line-default bg-surface-sunken p-inline font-mono text-[11px] text-ink-secondary">
                                      {skill.body}
                                    </pre>
                                  )}

                                  <SkillActions
                                    skill={skill}
                                    busy={isBusy(skill.id)}
                                    onAct={(s, action) => void act(s, action)}
                                    onRevise={(s) => setAuthoring(s)}
                                  />
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </TableBody>
                </Table>
              )}

              {matched.length > win && (
                <div className="flex justify-center">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setWin((w) => w + SKILL_CARD_WINDOW)}
                    title="Draw more skills"
                  >
                    Show more skills ({matched.length - win} hidden)
                  </Button>
                </div>
              )}
            </>
          )}
        </>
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

/**
 * A scan for a row the memo has no entry for.
 *
 * `useSkillLibrary` keys by id, and a skill the daemon sent without one has no
 * key to be found under. Scanning it on the spot is cheap (one row, only when
 * it is drawn) and it keeps the row from claiming "clean" for a body nobody
 * scanned — the one answer this column must never guess.
 */
function scanFallback(skill: Skill): SkillScanReport {
  return scanSkill(skill);
}