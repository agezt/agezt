import { useCallback, useEffect, useState } from "react";
import { Scale, Users, Send, Loader2, Gavel, AlertTriangle, Pencil, Plus, History } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorText } from "@/components/JsonView";
import { useUI } from "@/components/ui/feedback";
import { Page } from "@/components/ui/page";
import { CouncilLiveView } from "@/components/v2/govern/council-live";
import { CouncilSeatsDialog } from "@/components/v2/govern/council-seats";
import { useCouncilStore, startCouncilRun, applyCouncilResult, genCouncilCorr, hydrateCouncilRun } from "@/lib/councilStore";
import { councilPastRow, COUNCIL_ROUND_CHOICES, type CouncilSeat } from "@/lib/council";
import type { AgentEvent } from "@/app/events";
import { fmtWhen } from "@/app/utils";

// Council of Elders view (M839): consult the multi-model panel (kernel/runtime
// M837). It shows which models sit on the council, takes a question, convenes the
// panel (each member opines, they deliberate seeing each other, the chair
// synthesizes), and renders the opinions + the consensus. The agent reaches the
// same engine via the `council` tool; this is the operator's seat at the table.
//
// WHAT MOVED OUT OF THIS FILE (V2-3d-4)
//
// Two things this page used to draw itself are now shared V2 components, and the
// legacy page renders the same two the V2 Council surface does:
//
//   - the seat editor was a hand-rolled `CouncilModal` — a div with
//     `role="dialog"`, a backdrop and no focus trap, no Escape, no scroll lock
//     and no focus restore. It is now `CouncilSeatsDialog` (Radix Dialog), so
//     this file's entry on the `ds.v2` hand-rolled-dialog ledger is gone;
//   - the deliberation was `CouncilLive` + `SeatNode`, and every seat's monogram
//     carried two raw `oklch()` hues that no theme could change. It is now
//     `CouncilLiveView`, so this file's entry on the `tokens.v2` raw-colour
//     ledger is gone too.
//
// The RULES this page reads live in `lib/council.ts` and `lib/councilStore.ts`;
// the V2 surface (`components/v2/govern/council.tsx`) reads the same copy, so the
// two cannot drift. What is left here is this page's own chrome: the seat badges,
// the question box, the round chips (whose `aria-pressed` buttons the legacy
// tests pin) and the past-convenings strip.
export function Council() {
  const ui = useUI();
  const [members, setMembers] = useState<CouncilSeat[]>([]);
  const [question, setQuestion] = useState("");
  const [rounds, setRounds] = useState(1);
  const [error, setError] = useState<string | null>(null);
  // The run this view follows: the one it started, else the store's active run so
  // returning to the page mid-deliberation resumes watching it (M987).
  const [corr, setCorr] = useState<string | null>(null);
  const { runs, activeCorr } = useCouncilStore();
  const shownCorr = corr ?? activeCorr;
  const run = shownCorr ? runs[shownCorr] ?? null : null;
  const asking = !!run && !run.done;

  // Seat editor state (M839: per-member model picker).
  const [seatsOpen, setSeatsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // Past convenings, read from the durable journal (they were unreachable once
  // the live stream moved on).
  const [past, setPast] = useState<AgentEvent[]>([]);
  const [replaying, setReplaying] = useState<string | null>(null);

  const loadPast = useCallback(() => {
    getJSON("/api/journal", { kind: "council.convened", limit: "20" })
      .then((d) => setPast(d.events || []))
      .catch(() => {});
  }, []);

  const loadMembers = useCallback(() => {
    return getJSON("/api/council/members")
      .then((d) => setMembers(d.members ?? []))
      .catch((e) => setError((e as Error).message));
  }, []);

  useEffect(() => {
    loadMembers();
    loadPast();
  }, [loadMembers, loadPast]);

  // Reload the history strip once a fresh deliberation finishes, so the run you
  // just watched is immediately re-openable.
  useEffect(() => {
    if (run?.done) loadPast();
  }, [run?.done, loadPast]);

  // Replay one past convening: pull its council.* events and fold them through
  // the same reducer the live view uses.
  async function replay(id: string) {
    if (!id || replaying) return;
    setReplaying(id);
    try {
      const d = await getJSON("/api/journal", {
        correlation_id: id,
        limit: "400",
      });
      hydrateCouncilRun(id, d.events || []);
      setCorr(id);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setReplaying(null);
    }
  }

  async function saveMembers(draft: CouncilSeat[]) {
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
      ui.toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  async function ask() {
    const q = question.trim();
    if (!q || asking) return;
    const newCorr = genCouncilCorr();
    setCorr(newCorr);
    setError(null);
    // Seed the run immediately so the live view appears at once, then convene.
    startCouncilRun(newCorr, q, members.map((m) => ({ seat: m.seat, model: m.model })), rounds);
    try {
      const res = await postJSON("/api/council/ask", { question: q, rounds, corr: newCorr });
      applyCouncilResult(newCorr, { ...res, asOf: res.as_of, brief: res.brief, opinions: res.opinions ?? [] });
    } catch (e) {
      // The deliberation streams over events independently of this POST, so if the
      // request times out but the verdict still arrived, the error is moot — only
      // surface it when no consensus landed.
      setError((e as Error).message);
      ui.toast((e as Error).message, "error");
    }
  }

  return (
    <Page
      icon={Scale}
      title="Council of Elders"
      mode="fill"
      width="wide"
      description={
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" />
          {members.length > 0 ? members.map((m) => m.seat).join(" · ") : "no keyed members"}
        </span>
      }
      actions={
        <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-xs" onClick={() => setSeatsOpen(true)}>
          <Pencil className="size-3" /> Edit
        </Button>
      }
    >
      {/* Member badges (view mode) */}
      {members.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {members.map((m) => (
            <Badge key={m.seat} variant="default" title={m.model}>
              {m.seat}: <span className="font-mono opacity-80">{m.model}</span>
            </Badge>
          ))}
        </div>
      )}

      {/* One seat is a monologue, not a council: the whole point is DIFFERENT
          models disagreeing, so say so instead of quietly degrading. */}
      {members.length === 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/5 px-3 py-2 text-sm">
          <AlertTriangle className="size-4 shrink-0 text-warn" />
          <span className="min-w-0 flex-1 text-foreground/85">
            One seat means one opinion — a council needs at least two different models to disagree and
            reach consensus.
          </span>
          <Button size="sm" variant="accent" onClick={() => setSeatsOpen(true)}>
            <Plus className="size-3.5" /> Add a seat
          </Button>
        </div>
      )}

      <div className="glass flex flex-col gap-2 rounded-xl p-3">
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") ask();
          }}
          placeholder="Put a hard question before the council… (⌘/Ctrl+Enter to convene)"
          aria-label="Council question"
          rows={3}
          className="w-full resize-y rounded-md border border-border bg-panel px-3 py-2 text-sm outline-none focus-visible:border-accent"
          disabled={asking}
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-panel p-1" aria-label="Deliberation rounds">
            {COUNCIL_ROUND_CHOICES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRounds(n)}
                disabled={asking}
                className={cn(
                  "h-6 min-w-7 rounded-md px-2 text-xs font-medium transition-colors",
                  rounds === n ? "bg-accent text-accent-foreground" : "text-muted hover:bg-card hover:text-foreground",
                )}
                aria-pressed={rounds === n}
                title={`${n} deliberation round${n === 1 ? "" : "s"}`}
              >
                {n}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted">deliberation rounds</span>
          <Button className="ml-auto" size="sm" onClick={ask} disabled={asking || !question.trim() || members.length === 0}>
            {asking ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
            {asking ? "Deliberating…" : "Convene"}
          </Button>
        </div>
      </div>

      {error && (!run || !run.done) && <ErrorText>{error}</ErrorText>}

      <div className="min-h-0 flex-1 space-y-3 overflow-auto">
        {run && <CouncilLiveView run={run} />}

        {!run && members.length === 0 && !error && (
          <div className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted">
            No keyed providers — add an API key for at least one provider and the council will convene.
          </div>
        )}

        {/* Past convenings — every deliberation is journaled, so re-open one and
            it renders exactly as it did live. */}
        {past.length > 0 && (
          <div className="glass rounded-xl p-3">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-normal text-muted">
              <History className="size-3.5" /> Past convenings
              <span className="tabular-nums opacity-70">{past.length}</span>
            </div>
            <ul className="divide-y divide-border/50">
              {past.map((e, i) => {
                const row = councilPastRow(e);
                const shown = !!row.corr && row.corr === shownCorr;
                return (
                  <li key={e.id || i}>
                    <button
                      onClick={() => replay(row.corr)}
                      disabled={!row.corr || replaying === row.corr}
                      className={cn(
                        "flex w-full items-center gap-2 py-1.5 text-left text-sm transition-colors hover:text-accent disabled:opacity-60",
                        shown && "text-accent",
                      )}
                      title={row.question || row.corr}
                    >
                      {replaying === row.corr ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-accent" />
                      ) : (
                        <Gavel className="size-3.5 shrink-0 text-muted" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{row.question || "(no question recorded)"}</span>
                      <span className="shrink-0 text-xs text-muted">
                        {row.seats > 0 ? `${row.seats} seat${row.seats === 1 ? "" : "s"}` : ""}
                        {row.rounds !== null ? ` · ${row.rounds}r` : ""}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-muted">{fmtWhen(e.ts_unix_ms)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <CouncilSeatsDialog
        open={seatsOpen}
        onOpenChange={setSeatsOpen}
        members={members}
        saving={saving}
        onSave={(draft) => void saveMembers(draft)}
      />
    </Page>
  );
}
