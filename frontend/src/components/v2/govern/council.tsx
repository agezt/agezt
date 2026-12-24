// V2 Council — the operator's seat at the table, as a page an operator can read.
//
// WHY THIS EXISTS
//
// The legacy page is a header, a row of seat badges, a question box and a
// transcript, and it works. Three things in it are wrong rather than ugly:
//
//   - a FAILED membership read read as "No keyed providers — add an API key for
//     at least one provider and the council will convene." That is a sentence
//     about keys, printed when the daemon did not answer. An operator whose
//     daemon is restarting is told to go and buy an API key;
//   - the round count was six buttons with a tooltip, and one of them was a lie:
//     `0` does not mean "nothing happens" — the opening round always runs, and
//     the daemon answers `rounds <= 0` with its default of one deliberation
//     round. Nothing on the page said what a count meant, and the one count the
//     daemon rewrites was offered as if it were a choice;
//   - a one-seat council was flagged in a banner, but nothing said what a seat
//     IS: which models sit at the table, in one place, with the control that
//     changes them.
//
// So this surface prints the seats as a TABLE (seat → model, with the editor one
// click away), says what the round count means, and reports a failed read as a
// failed read.
//
// WHAT CHANGED, AND WHAT DID NOT
//
//   - the daemon's contract is untouched: `/api/council/members`,
//     `/api/council/set`, `/api/council/ask`, `/api/journal`;
//   - the rules are shared with the legacy page through `lib/council.ts` and
//     `lib/councilStore.ts` (R2: the V2 layer may not import a feature);
//   - the seat editor is the shared `CouncilSeatsDialog`, and the deliberation is
//     the shared `CouncilLiveView` — the legacy page renders the same two;
//   - the run is still followed through the module-level store, so leaving the
//     page mid-deliberation and coming back resumes it, and a past convening is
//     still re-openable from the journal.
import * as React from "react";
import {
  AlertTriangle,
  Gavel,
  History,
  Loader2,
  Plus,
  Scale,
  Send,
  Users,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import type { AgentEvent } from "@/app/events";
import { fmtWhen } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { EmptyState, ErrorState, LoadingState, Page } from "@/components/ui/v2/page";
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
import { CouncilLiveView } from "@/components/v2/govern/council-live";
import { CouncilSeatsDialog } from "@/components/v2/govern/council-seats";
import {
  COUNCIL_ROUND_CHOICES,
  councilPastRow,
  councilRoundsSentence,
  type CouncilSeat,
} from "@/lib/council";
import {
  applyCouncilResult,
  genCouncilCorr,
  hydrateCouncilRun,
  startCouncilRun,
  useCouncilStore,
} from "@/lib/councilStore";
import { RUN_EVENTS_LIMIT } from "@/lib/rundetail";

/** The section heading every block on this page wears. */
const SECTION_TITLE = "text-xs font-semibold uppercase tracking-wider text-ink-muted";

/** The textarea the question is typed into. */
const QUESTION_CLASS =
  "w-full resize-y rounded-control border border-line-default bg-surface-sunken p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent disabled:opacity-60";

/** The reason a rejected read is reported with. */
function message(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

export function CouncilV2() {
  const ui = useUI();
  const [members, setMembers] = React.useState<CouncilSeat[]>([]);
  const [membersError, setMembersError] = React.useState<string | null>(null);
  const [firstLoad, setFirstLoad] = React.useState(true);
  const [question, setQuestion] = React.useState("");
  const [rounds, setRounds] = React.useState(1);
  const [askError, setAskError] = React.useState<string | null>(null);
  const [seatsOpen, setSeatsOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [past, setPast] = React.useState<AgentEvent[]>([]);
  const [replaying, setReplaying] = React.useState<string | null>(null);

  // The run this view follows: the one it started, else the store's active run —
  // so returning to the page mid-deliberation resumes watching it.
  const [corr, setCorr] = React.useState<string | null>(null);
  const { runs, activeCorr } = useCouncilStore();
  const shownCorr = corr ?? activeCorr;
  const run = shownCorr ? runs[shownCorr] ?? null : null;
  const asking = !!run && !run.done;

  const loadMembers = React.useCallback(async () => {
    try {
      const d = await getJSON("/api/council/members");
      setMembers(d.members ?? []);
      setMembersError(null);
    } catch (e) {
      // NOT an empty list: "the daemon did not answer" and "you have no keys"
      // are different sentences, and the legacy page printed the second one for
      // the first condition.
      setMembersError(message(e));
    } finally {
      setFirstLoad(false);
    }
  }, []);

  const loadPast = React.useCallback(async () => {
    try {
      const d = await getJSON("/api/journal", { kind: "council.convened", limit: "20" });
      setPast([...(d.events || [])].reverse());
    } catch {
      // The history strip is an extra: a journal that cannot be read must not
      // take the page down with it.
    }
  }, []);

  React.useEffect(() => {
    void loadMembers();
    void loadPast();
  }, [loadMembers, loadPast]);

  // Reload the history strip once a fresh deliberation finishes, so the run you
  // just watched is immediately re-openable.
  React.useEffect(() => {
    if (run?.done) void loadPast();
  }, [run?.done, loadPast]);

  async function replay(id: string) {
    if (!id || replaying) return;
    setReplaying(id);
    try {
      const d = await getJSON("/api/journal", { correlation_id: id, limit: RUN_EVENTS_LIMIT });
      hydrateCouncilRun(id, d.events || []);
      setCorr(id);
    } catch (e) {
      ui.toast(message(e), "error");
    } finally {
      setReplaying(null);
    }
  }

  async function saveSeats(draft: CouncilSeat[]) {
    if (saving) return;
    setSaving(true);
    try {
      const res = await postJSON("/api/council/set", {
        members: draft.map((m) => ({ seat: m.seat, model: m.model })),
      });
      await loadMembers();
      setSeatsOpen(false);
      if (res.unknown_models?.length) {
        ui.toast(`Saved — unknown models: ${res.unknown_models.join(", ")}`, "info");
      } else {
        ui.toast("Council membership updated", "success");
      }
    } catch (e) {
      // The dialog stays up: the operator's draft is still in it.
      ui.toast(message(e), "error");
    } finally {
      setSaving(false);
    }
  }

  async function ask() {
    const q = question.trim();
    if (!q || asking) return;
    const newCorr = genCouncilCorr();
    setCorr(newCorr);
    setAskError(null);
    // Seed the run immediately so the live view appears at once, then convene.
    startCouncilRun(newCorr, q, members.map((m) => ({ seat: m.seat, model: m.model })), rounds);
    try {
      const res = await postJSON("/api/council/ask", { question: q, rounds, corr: newCorr });
      applyCouncilResult(newCorr, {
        ...res,
        asOf: res.as_of,
        brief: res.brief,
        opinions: res.opinions ?? [],
      });
    } catch (e) {
      // The deliberation streams over events independently of this POST, so if the
      // request timed out but the verdict still arrived, the error is moot — only
      // surface it when no consensus landed.
      setAskError(message(e));
      ui.toast(message(e), "error");
    }
  }

  const showAskError = askError && (!run || !run.done);

  return (
    <Page
      icon={Scale}
      title="Council of Elders"
      description="Put a hard question before a panel of different models and read the path to their verdict."
      width="wide"
      actions={
        <Button variant="secondary" onClick={() => setSeatsOpen(true)}>
          <Users className="size-3.5" /> Edit seats
        </Button>
      }
    >
      {firstLoad ? (
        <LoadingState label="the council" />
      ) : (
        <>
          <StatGrid>
            <StatTile
              icon={Users}
              label="seats"
              tone={members.length > 1 ? "accent" : members.length === 1 ? "warn" : "muted"}
              value={members.length}
              hint="The named models that deliberate as a panel"
            />
            <StatTile
              icon={Gavel}
              label="deliberation rounds"
              tone="muted"
              value={rounds}
              hint="Rounds on top of the opening round, which always runs"
            />
            <StatTile
              icon={History}
              label="past convenings"
              tone="muted"
              value={past.length}
              hint="The most recent council.convened events the journal still holds"
            />
          </StatGrid>

          {/* One seat is a monologue, not a council: the whole point is DIFFERENT
              models disagreeing, so say so instead of quietly degrading. */}
          {membersError ? (
            <ErrorState
              title="The council membership could not be read"
              message={`${membersError} — an empty table here would mean you have no keyed providers.`}
              onRetry={() => void loadMembers()}
            />
          ) : members.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No seats are configured"
              description="Add an API key for at least one provider and give the council a seat, and it will convene."
              action={
                <Button variant="primary" onClick={() => setSeatsOpen(true)}>
                  <Plus className="size-3.5" /> Add a seat
                </Button>
              }
            />
          ) : members.length === 1 ? (
            <div className="flex flex-wrap items-center gap-row-gap rounded-control border border-status-warn/40 bg-status-warn/5 px-inline py-field-gap text-sm">
              <AlertTriangle className="size-4 shrink-0 text-status-warn" />
              <span className="min-w-0 flex-1 text-ink-secondary">
                One seat means one opinion — a council needs at least two different models to disagree and
                reach consensus.
              </span>
              <Button size="sm" variant="primary" onClick={() => setSeatsOpen(true)}>
                <Plus className="size-3.5" /> Add a seat
              </Button>
            </div>
          ) : null}

          {members.length > 0 && (
            <section className="grid gap-field-gap">
              <div className="flex flex-wrap items-center justify-between gap-field-gap">
                <h2 className={SECTION_TITLE}>Who sits at the table</h2>
                <Badge tone="neutral">{members.length} seats</Badge>
              </div>
              <Table caption="The seats on the council and the model that speaks for each">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell className="w-64">Seat</TableHeaderCell>
                    <TableHeaderCell>Model</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {members.map((m, i) => (
                    <TableRow key={`${m.seat}-${i}`}>
                      <TableCell className="truncate font-medium">{m.seat}</TableCell>
                      <TableCell mono>{m.model}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          )}

          {/* The question, the round count and the one action that starts it. */}
          <section className="grid gap-field-gap rounded-control border border-line-subtle bg-surface-raised p-inline">
            <textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void ask();
              }}
              placeholder="Put a hard question before the council… (⌘/Ctrl+Enter to convene)"
              aria-label="Council question"
              rows={3}
              className={QUESTION_CLASS}
              disabled={asking}
            />
            <div className="flex flex-wrap items-center gap-row-gap">
              <ToggleGroup
                type="single"
                value={String(rounds)}
                onValueChange={(v) => v !== "" && setRounds(Number(v))}
                disabled={asking}
                aria-label="Deliberation rounds"
              >
                {COUNCIL_ROUND_CHOICES.map((n) => (
                  <ToggleGroupItem key={n} value={String(n)} aria-label={`${n} rounds`}>
                    {n}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <span className="text-xs text-ink-muted">{councilRoundsSentence(rounds)}</span>
              <Button
                className="ml-auto"
                variant="primary"
                onClick={() => void ask()}
                disabled={asking || !question.trim() || members.length === 0}
              >
                {asking ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
                {asking ? "Deliberating…" : "Convene"}
              </Button>
            </div>
          </section>

          {showAskError && (
            <ErrorState
              title="The council did not answer"
              message={`${askError} — the deliberation streams over events on its own, so a verdict may still arrive.`}
            />
          )}

          {run && <CouncilLiveView run={run} />}

          {/* Past convenings — every deliberation is journaled, so re-open one and
              it renders exactly as it did live. */}
          {past.length > 0 && (
            <section className="grid gap-field-gap">
              <div className="flex flex-wrap items-center justify-between gap-field-gap">
                <h2 className={SECTION_TITLE}>Past convenings</h2>
                <Badge tone="neutral">{past.length} in the journal</Badge>
              </div>
              <Table caption="The council convenings the journal still holds, newest first">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell>Question</TableHeaderCell>
                    <TableHeaderCell className="w-28">Seats</TableHeaderCell>
                    <TableHeaderCell className="w-28">Rounds</TableHeaderCell>
                    <TableHeaderCell className="w-40">When</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {past.map((e, i) => {
                    const row = councilPastRow(e);
                    const shown = !!row.corr && row.corr === shownCorr;
                    return (
                      <TableRow key={e.id || i} className={shown ? "bg-accent/5" : undefined}>
                        <TableCell className="truncate">
                          <button
                            type="button"
                            onClick={() => void replay(row.corr)}
                            disabled={!row.corr || replaying === row.corr}
                            title={row.question || row.corr}
                            className="flex w-full items-center gap-row-gap text-left text-sm text-ink-primary transition-colors hover:text-accent disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                          >
                            {replaying === row.corr ? (
                              <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" />
                            ) : (
                              <Gavel className="size-3.5 shrink-0 text-ink-muted" />
                            )}
                            <span className="truncate">{row.question || "(no question recorded)"}</span>
                          </button>
                        </TableCell>
                        <TableCell mono>{row.seats > 0 ? `${row.seats}` : "—"}</TableCell>
                        <TableCell mono>{row.rounds === null ? "—" : `${row.rounds}`}</TableCell>
                        <TableCell mono>{fmtWhen(e.ts_unix_ms) || "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </section>
          )}
        </>
      )}

      <CouncilSeatsDialog
        open={seatsOpen}
        onOpenChange={setSeatsOpen}
        members={members}
        saving={saving}
        onSave={(draft) => void saveSeats(draft)}
      />
    </Page>
  );
}
