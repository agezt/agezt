// Council: put one hard question before several models, and read the verdict.
//
// The run is followed through a store outside the page, so leaving while they talk and
// coming back goes on with it; an older one opens again from the journal. A list of seats
// that could not be read is said to be that, never "you have no seats".
import * as React from "react";
import { Plus } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import type { AgentEvent } from "@/app/events";
import { cn, fmtWhen } from "@/app/utils";
import { Face } from "@/components/Face";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableHeaderRow,
  TableRow,
} from "@/components/ui/v2/table";
import { CouncilLiveView, SEAT_MOOD } from "@/components/v2/govern/council-live";
import { CouncilSeatsDialog } from "@/components/v2/govern/council-seats";
import {
  COUNCIL_ROUND_CHOICES,
  councilPastRow,
  councilRoundsSentence,
  seatStatus,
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
        ui.toast(`Saved, but the daemon does not know: ${res.unknown_models.join(", ")}`, "info");
      } else {
        ui.toast("The council is saved", "success");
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
      // The verdict comes over the events, not over this request: a request that timed out
      // is an error only while no verdict has landed.
      setAskError(message(e));
      ui.toast(message(e), "error");
    }
  }

  const showAskError = askError && (!run || !run.done);

  return (
    <Page
      title="Council"
      description="Several models talk over one hard question and give you a verdict."
      className="gap-section"
    >
      {firstLoad ? (
        <LoadingState label="the council" />
      ) : (
        <>
          {membersError ? (
            <ErrorState
              title="The council's seats could not be read"
              message={`${membersError}. This does not mean that you have no seats.`}
              onRetry={() => void loadMembers()}
            />
          ) : members.length === 0 ? (
            <EmptyState
              title="Nobody sits on the council yet"
              description="Give at least two models a seat. A model needs a provider with a key."
              action={
                <Button variant="primary" onClick={() => setSeatsOpen(true)}>
                  <Plus className="size-4" /> Add a seat
                </Button>
              }
            />
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void ask();
              }}
              className="rounded-2xl border border-line-control bg-surface-raised p-field-gap shadow-e1 focus-within:ring-2 focus-within:ring-focus-ring"
            >
              <textarea
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void ask();
                }}
                placeholder="What is hard to decide?"
                aria-label="Council question"
                rows={2}
                className="field-sizing-content block max-h-60 w-full resize-none bg-transparent px-field-gap py-1.5 text-base text-ink-primary outline-none placeholder:text-ink-muted disabled:opacity-60"
                disabled={asking}
              />
              <div className="flex flex-wrap items-center gap-field-gap pl-field-gap">
                <span className="text-sm text-ink-muted">Rounds</span>
                <ToggleGroup
                  type="single"
                  value={String(rounds)}
                  onValueChange={(v) => v !== "" && setRounds(Number(v))}
                  disabled={asking}
                  aria-label="Deliberation rounds"
                  className="gap-0"
                >
                  {COUNCIL_ROUND_CHOICES.map((n) => (
                    <ToggleGroupItem key={n} value={String(n)} aria-label={`${n} rounds`}>
                      {n}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <span className="text-xs text-ink-muted">{councilRoundsSentence(rounds)}</span>
                <Button
                  type="submit"
                  variant="primary"
                  className="ml-auto rounded-xl"
                  title="Ctrl+Enter"
                  disabled={asking || !question.trim()}
                >
                  {asking ? "They are talking…" : "Ask the council"}
                </Button>
              </div>
            </form>
          )}

          {showAskError && (
            <ErrorState
              title="The council did not answer"
              message={`${askError}. They may still be talking: if a verdict comes, it shows up here.`}
            />
          )}

          {run && <CouncilLiveView run={run} />}

          {members.length > 0 && (
            <Section
              title="Who sits at the table"
              aside={
                <Button size="sm" onClick={() => setSeatsOpen(true)}>
                  Edit seats
                </Button>
              }
            >
              {/* Different models that disagree are the whole point. */}
              {members.length === 1 && (
                <div className="flex flex-wrap items-center gap-inline text-sm text-status-warn">
                  <p>One seat means one opinion. Two different models can disagree.</p>
                  <Button size="sm" onClick={() => setSeatsOpen(true)}>
                    Add a seat
                  </Button>
                </div>
              )}
              <Table caption="The seats on the council and the model that speaks for each">
                <TableHead>
                  <TableHeaderRow>
                    <TableHeaderCell>Seat</TableHeaderCell>
                    <TableHeaderCell>Model</TableHeaderCell>
                  </TableHeaderRow>
                </TableHead>
                <TableBody>
                  {members.map((m, i) => (
                    <TableRow key={`${m.seat}-${i}`}>
                      <TableCell>
                        <span className="flex items-center gap-inline">
                          <Face slug={m.seat} mood={asking ? SEAT_MOOD[seatStatus(run, m.seat)] : "idle"} size={32} />
                          <span className="min-w-0 break-words font-medium text-ink-primary">{m.seat}</span>
                        </span>
                      </TableCell>
                      <TableCell className="break-words text-ink-secondary">{m.model}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
          )}

          {/* Every question is in the journal, so an older one opens as it was. */}
          {past.length > 0 && (
            <Section title="Asked before">
              <ul aria-label="Questions asked before, newest first" className="divide-y divide-line-subtle">
                {past.map((e, i) => {
                  const row = councilPastRow(e);
                  const facts = [
                    row.seats > 0 && `${row.seats} ${row.seats === 1 ? "seat" : "seats"}`,
                    row.rounds !== null && `${row.rounds} ${row.rounds === 1 ? "round" : "rounds"}`,
                    fmtWhen(e.ts_unix_ms),
                  ].filter(Boolean);
                  return (
                    <li key={e.id || i}>
                      <button
                        type="button"
                        onClick={() => void replay(row.corr)}
                        disabled={!row.corr || replaying === row.corr}
                        aria-current={row.corr && row.corr === shownCorr ? "true" : undefined}
                        className={cn(
                          "-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-60",
                          row.corr && row.corr === shownCorr && "bg-surface-sunken",
                        )}
                      >
                        <span className="line-clamp-2 text-sm font-medium text-ink-primary">
                          {row.question || "The question was not recorded"}
                        </span>
                        <span className="block text-xs text-ink-muted">{facts.join(", ")}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Section>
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
