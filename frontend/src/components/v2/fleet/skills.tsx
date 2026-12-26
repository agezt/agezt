// What the agents learned to do. New skills wait for a yes at the top; the rest is one list.
//
// The scan and the comparison with the version before are worked out once per library, not once
// per draw (`useSkillLibrary`). Whatever is cut short says how much is left out.
import * as React from "react";
import { Archive, ChevronDown, Pencil, Search, Share2, ShieldX, Undo2 } from "lucide-react";
import { cn, fmtDateTime } from "@/app/utils";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { FilterChips } from "@/components/ui/v2/filter-chips";
import { Input } from "@/components/ui/v2/input";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import { ActionsMenu, Facts, ReloadButton, Unread, Verbatim } from "@/components/v2/fleet/parts";
import { SkillAuthorDialog } from "@/components/v2/fleet/skills-dialogs";
import { useSkillLibrary, useSkills } from "@/components/v2/fleet/use-skills";
import { count, plain, whenPast } from "@/components/v2/fleet/words";
import {
  SKILL_CARD_WINDOW,
  SKILL_STATUS_ORDER,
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
  skillUnknownStatusSentence,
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

const STATUS_WORDS: Record<string, string> = {
  active: "In use",
  shadow: "Being tested",
  draft: "Draft",
  quarantined: "Quarantined",
  archived: "Archived",
};

const NO_STATUS = "No status";

function statusWord(status?: string): string {
  return status ? STATUS_WORDS[status] || plain(status) : NO_STATUS;
}

/** How a skill did so far, or nothing when there is nothing to say yet. */
function usage(skill: Skill): string[] {
  const m: Partial<NonNullable<Skill["metrics"]>> = skill.metrics || {};
  const said: string[] = [];
  if (m.shadow_evals) said.push(`worked in ${m.shadow_wins || 0} of ${count(m.shadow_evals, "test")}`);
  if (m.uses) {
    said.push(`used ${count(m.uses, "time")}`);
    if (m.successes != null && m.successes < m.uses) said.push(`${m.successes} went well`);
    if (m.last_used_ms) said.push(`last ${whenPast(m.last_used_ms)}`);
  } else if (skill.status === "active") {
    said.push("not used yet");
  }
  if (skill.agent) said.push(`only for ${skill.agent}`);
  return said;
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
  const [status, setStatus] = React.useState("all");
  const [openIds, setOpenIds] = React.useState<Record<string, boolean>>({});
  const [win, setWin] = React.useState(SKILL_CARD_WINDOW);

  React.useEffect(() => {
    setWin(SKILL_CARD_WINDOW);
  }, [q, status]);

  const list = skills || [];
  const census = skillStatusCensus(list);
  const unknownSentence = skillUnknownStatusSentence(census.unknown);
  const proposals = skillProposals(list);
  const proposalWindow = skillProposalWindow(proposals);
  const query = q.trim().toLowerCase();
  // The newest first: what an agent learned matters more here than what AGEZT brought.
  const matched = list
    .filter((s) => (status === "all" || s.status === status) && skillMatches(s, query))
    .sort((a, b) => (b.created_ms ?? 0) - (a.created_ms ?? 0));
  const keys = skillRowKeys(matched);
  const visible = matched.slice(0, win);
  const present = SKILL_STATUS_ORDER.filter((s) => census.counts[s] > 0);

  return (
    <Page
      title="Skills"
      description="What your agents learned to do."
      actions={
        <>
          <ReloadButton onClick={() => void reload()} loading={loading} />
          <Button variant="primary" onClick={() => setAuthoring("new")}>
            New skill
          </Button>
        </>
      }
    >
      {err ? (
        <ErrorState title="The skills could not be read" message={err} onRetry={() => void reload()} />
      ) : !skills ? (
        <LoadingState label="Skills" />
      ) : (
        <>
          {hygieneErr && (
            <Unread reads={[{ what: "which skills are not used any more", error: hygieneErr }]} onRetry={() => void reload()} />
          )}

          {proposals.length > 0 && (
            <Section title="Waiting for your yes" aside={proposals.length}>
              <ul aria-label="Skills waiting for your yes" className="divide-y divide-line-subtle">
                {proposalWindow.shown.map((skill) => {
                  const scan = scans.get(skill.id || "") || scanSkill(skill);
                  const diff = diffs.get(skill.id || "") ?? null;
                  return (
                    <li key={skill.id} className="flex flex-wrap items-center gap-x-inline gap-y-field-gap py-inline">
                      <div className="min-w-0 flex-1 basis-64">
                        <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
                          <span className="min-w-0 break-words font-medium text-ink-primary">{skill.name || "No name"}</span>
                          <Risk scan={scan} />
                        </p>
                        <p className="text-sm text-ink-muted">
                          {[
                            statusWord(skill.status),
                            ...usage(skill),
                            diff && diff.lines.length > 0 && `${diff.added} lines added and ${diff.removed} removed`,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      </div>
                      <span className="flex gap-field-gap">
                        <Button
                          size="sm"
                          disabled={isBusy(skill.id)}
                          onClick={() => act(skill, "promote")}
                          title={skill.status === "draft" ? "Start testing it" : "Let the agents use it"}
                        >
                          Approve
                        </Button>
                        <Button size="sm" variant="ghost" disabled={isBusy(skill.id)} onClick={() => act(skill, "reject")}>
                          Reject
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {proposalWindow.hidden > 0 && (
                <p className="text-sm text-ink-muted">
                  {count(proposalWindow.hidden, "more skill waits", "more skills wait")}. Find them in the list below.
                </p>
              )}
            </Section>
          )}

          {idle.length > 0 && (
            <Disclosure summary={`${count(idle.length, "skill was", "skills were")} not used lately`} summaryClassName="-ml-1.5 w-fit">
              <ul aria-label="Skills not used lately" className="divide-y divide-line-subtle">
                {idle.map((skill, i) => (
                  <li key={skill.id || `idle-${i}`} className="flex items-center gap-inline py-field-gap text-sm">
                    <span className="min-w-0 flex-1 break-words text-ink-primary">
                      {skill.name || "No name"} <span className="text-ink-muted">{skillIdleUses(skill.metrics)}</span>
                    </span>
                    <Button size="sm" variant="ghost" disabled={isBusy(skill.id)} onClick={() => act(skill, "retire")}>
                      Retire
                    </Button>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}

          {list.length === 0 ? (
            <EmptyState
              title="No skills yet"
              description="When an agent finds a good way to do something, it writes it down here. You can also write one yourself."
              action={<Button onClick={() => setAuthoring("new")}>Write a skill</Button>}
            />
          ) : (
            <Section title="All skills" aside={list.length}>
              {skillFilterOffered(list.length) && (
                <div className="flex flex-wrap items-center gap-inline">
                  <div className="relative min-w-0 flex-1 basis-56">
                    <Search className="pointer-events-none absolute left-inline top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
                    <Input
                      type="search"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search skills"
                      aria-label="Search skills"
                      className="pl-9"
                    />
                  </div>
                  {present.length > 1 && (
                    <FilterChips
                      ariaLabel="Show"
                      value={status}
                      onChange={setStatus}
                      items={[
                        { id: "all", label: "All" },
                        ...present.map((s) => ({ id: s as string, label: STATUS_WORDS[s], count: census.counts[s] })),
                      ]}
                    />
                  )}
                </div>
              )}

              {unknownSentence && <p className="text-sm text-ink-muted">{unknownSentence}</p>}
              {query && matched.length > 0 && (
                <p role="status" className="text-sm text-ink-muted">
                  {matched.length} of {count(list.length, "skill")}
                </p>
              )}

              {matched.length === 0 ? (
                <EmptyState
                  title={query ? `No skill matches “${q.trim()}”` : "No skill like that"}
                  description="The search looks at names, descriptions, agents, triggers and tools."
                  action={
                    <Button
                      onClick={() => {
                        setQ("");
                        setStatus("all");
                      }}
                    >
                      Show all skills
                    </Button>
                  }
                />
              ) : (
                <ul aria-label="All skills" className="divide-y divide-line-subtle">
                  {visible.map((skill, i) => {
                    const key = keys[i];
                    return (
                      <SkillRow
                        key={key}
                        skill={skill}
                        scan={scans.get(skill.id || "") || scanSkill(skill)}
                        diff={diffs.get(skill.id || "") ?? null}
                        open={!!openIds[key]}
                        busy={isBusy(skill.id)}
                        onToggle={() => setOpenIds((m) => ({ ...m, [key]: !m[key] }))}
                        onAct={(action) => void act(skill, action)}
                        onRevise={() => setAuthoring(skill)}
                      />
                    );
                  })}
                </ul>
              )}

              {matched.length > win && (
                <Button className="justify-self-start" onClick={() => setWin((w) => w + SKILL_CARD_WINDOW)}>
                  Show {matched.length - win} more
                </Button>
              )}
            </Section>
          )}
        </>
      )}

      <SkillAuthorDialog
        open={authoring !== null}
        onOpenChange={(open) => {
          if (!open) setAuthoring(null);
        }}
        initial={authoring === "new" ? null : authoring}
        onCreated={authored}
        onError={authorFailed}
      />
    </Page>
  );
}

/** Said only when the scan found something. */
function Risk({ scan }: { scan: SkillScanReport }) {
  if (scan.maxSeverity === "none") return null;
  return <Badge tone={BADGE_TONE[skillScanTone(scan.maxSeverity)]}>{plain(skillScanLabel(scan.maxSeverity))}</Badge>;
}

function SkillRow({
  skill,
  scan,
  diff,
  open,
  busy,
  onToggle,
  onAct,
  onRevise,
}: {
  skill: Skill;
  scan: SkillScanReport;
  diff: SkillDiffReport | null;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAct: (action: SkillAction) => void;
  onRevise: () => void;
}) {
  const id = React.useId();
  const name = skill.name || "No name";
  const usageLine = plain(usage(skill).join(", "));
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-labelledby={id}
        onClick={onToggle}
        className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
            <span id={id} className="min-w-0 break-words font-medium text-ink-primary">
              {name}
            </span>
            {skill.status !== "active" && (
              <Badge tone={BADGE_TONE[skillStatusTone(skill.status)]}>{statusWord(skill.status)}</Badge>
            )}
            <Risk scan={scan} />
          </span>
          {skill.description && <span className="line-clamp-2 text-sm text-ink-secondary">{skill.description}</span>}
          {usageLine && <span className="block text-sm text-ink-muted">{usageLine}</span>}
        </span>
        <ChevronDown className={cn("mt-1 size-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="grid gap-block pb-gutter pt-field-gap">
          <Findings report={scan} />
          {skill.body && <Verbatim>{skill.body}</Verbatim>}
          {diff && <DiffPreview diff={diff} />}
          <Facts
            rows={[
              ["Used for", (skill.triggers || []).join(", ")],
              ["Needs", (skill.tools_required || []).join(", ")],
              ["Files", (skill.resources || []).length > 0 && count((skill.resources || []).length, "file")],
              ["Version", skill.version],
              ["Added", skill.created_ms ? <span title={fmtDateTime(skill.created_ms)}>{whenPast(skill.created_ms)}</span> : ""],
              ["ID", skill.id && <Ref id={skill.id} />],
              ["Learned from", skill.source_event && <Ref id={skill.source_event} />],
              ["Made from", diff && <Ref id={diff.parentID} />],
            ]}
          />
          <SkillActions skill={skill} busy={busy} onAct={onAct} onRevise={onRevise} />
        </div>
      )}
    </li>
  );
}

function Ref({ id }: { id: string }) {
  return (
    <code className="font-mono text-xs" title={id}>
      {shortRef(id, 12)}
    </code>
  );
}

function SkillActions({
  skill,
  busy,
  onAct,
  onRevise,
}: {
  skill: Skill;
  busy: boolean;
  onAct: (action: SkillAction) => void;
  onRevise: () => void;
}) {
  if (!skill.id) return null;
  const waiting = skill.status === "draft" || skill.status === "shadow";
  return (
    <div className="flex flex-wrap items-center gap-field-gap">
      {waiting && (
        <Button size="sm" disabled={busy} onClick={() => onAct("promote")}>
          Approve
        </Button>
      )}
      {skill.body && (
        <Button size="sm" onClick={onRevise}>
          Revise
        </Button>
      )}
      <ActionsMenu
        of={`skill ${skill.name || "without a name"}`}
        actions={[
          !!skill.agent && { label: "Share with every agent", icon: Share2, disabled: busy, onSelect: () => onAct("share") },
          { label: "Undo its last change", icon: Undo2, disabled: busy, onSelect: () => onAct("revert") },
          waiting && { label: "Reject", icon: Archive, danger: true, disabled: busy, onSelect: () => onAct("reject") },
          skill.status === "active" && { label: "Quarantine", icon: ShieldX, danger: true, disabled: busy, onSelect: () => onAct("quarantine") },
        ]}
      />
    </div>
  );
}

function Findings({ report }: { report: SkillScanReport }) {
  if (report.count === 0) return null;
  const { shown, hidden } = skillScanFindingWindow(report);
  return (
    <div className="text-sm">
      <p className="font-medium text-ink-primary">
        {report.count === 1 ? "One thing to look at" : `${report.count} things to look at`} before you trust it
      </p>
      <ul className="mt-1 grid list-disc gap-1 pl-block text-ink-secondary">
        {shown.map((finding) => (
          <li key={finding.code}>
            {plain(finding.message)} <code className="font-mono text-xs text-ink-muted">{finding.code}</code>
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="mt-1 text-ink-muted">{count(hidden, "more finding")} not shown.</p>}
    </div>
  );
}

/** What changed since the version this one was made from. */
function DiffPreview({ diff }: { diff: SkillDiffReport }) {
  if (diff.lines.length === 0) {
    return <p className="text-sm text-ink-muted">The version it was made from, {shortRef(diff.parentID, 12)}, is not in this list.</p>;
  }
  if (diff.added === 0 && diff.removed === 0) {
    return <p className="text-sm text-ink-muted">Its steps are the same as in {diff.parentName || shortRef(diff.parentID, 12)}.</p>;
  }
  const { shown, hidden } = skillDiffWindow(diff.lines);
  return (
    <div className="grid gap-field-gap text-sm">
      <p className="text-ink-secondary">
        Compared with {diff.parentName || shortRef(diff.parentID, 12)}: <span className="text-status-good">{count(diff.added, "line")} added</span>,{" "}
        <span className="text-status-bad">{diff.removed} removed</span>
      </p>
      <Verbatim className="max-h-56">
        {shown.map((line, i) => (
          <div
            key={i}
            className={line.sign === "+" ? "text-status-good" : line.sign === "-" ? "text-status-bad" : "text-ink-muted"}
          >
            {line.sign} {line.text}
          </div>
        ))}
      </Verbatim>
      {hidden > 0 && <p className="text-ink-muted">{count(hidden, "more line")} not shown. These are the ones around the first change.</p>}
    </div>
  );
}
