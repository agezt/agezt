// One question before the council: the verdict first, then how they got there.
//
// It is drawn only from the `council.*` events (folded in lib/councilStore), so a run that
// is watched and one that is opened again from the journal look the same.
import { Markdown } from "@/components/Markdown";
import { Face } from "@/components/Face";
import { Disclosure } from "@/components/ui/v2/disclosure";
import type { FaceMood } from "@/lib/agent";
import {
  currentRound,
  lastOpinionFor,
  opinionsByRound,
  progressLabel,
  roundLabel,
  seatStatus,
  type CouncilRun,
  type SeatStatus,
} from "@/lib/council";

export const SEAT_MOOD: Record<SeatStatus, FaceMood> = {
  waiting: "asleep",
  thinking: "working",
  done: "idle",
  error: "trouble",
};

const SEAT_WORD: Record<SeatStatus, string> = {
  waiting: "waits",
  thinking: "is thinking",
  done: "has spoken",
  error: "could not answer",
};

export function CouncilLiveView({ run }: { run: CouncilRun }) {
  const round = currentRound(run);
  const thinking = Object.values(run.thinking);
  const modelOf = (seat: string) => run.seats.find((s) => s.seat === seat)?.model;

  return (
    <div className="grid gap-section">
      <section aria-label="The question" className="rounded-2xl bg-accent/5 p-gutter">
        <div className="flex flex-wrap items-center gap-x-inline gap-y-field-gap">
          {run.seats.length > 0 && (
            <ul className="flex -space-x-1.5">
              {run.seats.map((s, i) => {
                const status = seatStatus(run, s.seat);
                const failed = lastOpinionFor(run, s.seat)?.error;
                return (
                  <li key={`${s.seat}-${i}`} title={failed ? `${s.seat} could not answer: ${failed}` : `${s.seat} ${SEAT_WORD[status]}`}>
                    <Face slug={s.seat} mood={SEAT_MOOD[status]} size={36} label={`${s.seat} ${SEAT_WORD[status]}`} />
                  </li>
                );
              })}
            </ul>
          )}
          <p role="status" className="text-sm text-ink-muted">
            <span>{run.done && !run.consensus ? "It ended without a verdict" : progressLabel(run)}</span>
            {!run.done && run.rounds > 0 && round > 0 && <span> Round {Math.min(round, run.rounds)} of {run.rounds}.</span>}
          </p>
        </div>

        {run.question && <p className="mt-inline max-w-prose break-words text-base text-ink-secondary">{run.question}</p>}

        {run.consensus && (
          <>
            <h2 className="mt-inline text-xl font-semibold text-ink-primary">The verdict</h2>
            <Markdown source={run.consensus} className="mt-field-gap max-w-prose text-lg text-ink-primary [&>:first-child]:mt-0" />
            {run.dissent && (
              <div className="mt-block max-w-prose border-t border-line-default pt-inline">
                <h3 className="text-base font-semibold text-ink-primary">Who saw it differently</h3>
                <Markdown source={run.dissent} className="text-base text-ink-secondary" />
              </div>
            )}
          </>
        )}
      </section>

      {opinionsByRound(run).map((g) => (
        <section key={g.round} aria-label={roundLabel(g.round)}>
          <h3 className="text-lg font-semibold text-ink-primary">{roundLabel(g.round)}</h3>
          <ul className="mt-inline grid gap-block">
            {g.opinions.map((op, i) => (
              <li key={`${op.seat}-${i}`} className="flex gap-inline">
                <Face slug={op.seat} mood={op.error ? "trouble" : "idle"} size={32} />
                <div className="min-w-0 max-w-prose flex-1">
                  <Speaker seat={op.seat} model={op.model} />
                  {op.error ? (
                    <p className="text-sm text-status-bad">Could not answer: {op.error}</p>
                  ) : (
                    <Markdown source={op.text} className="text-base text-ink-primary" />
                  )}
                </div>
              </li>
            ))}
            {thinking
              .filter((t) => t.round === g.round)
              .map((t) => (
                <li key={`think-${t.seat}`} className="flex gap-inline">
                  <Face slug={t.seat} mood="working" size={32} />
                  <div>
                    <Speaker seat={t.seat} model={modelOf(t.seat)} />
                    <p className="text-sm text-ink-muted">Thinking…</p>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}

      {run.brief && (
        <Disclosure summary="What they were given to read" className="-mx-field-gap">
          <div className="px-field-gap">
            {run.asOf && <p className="text-sm text-ink-muted">From the web, on {run.asOf}.</p>}
            <p className="mt-field-gap max-w-prose whitespace-pre-wrap break-words text-sm text-ink-secondary">{run.brief}</p>
          </div>
        </Disclosure>
      )}
    </div>
  );
}

function Speaker({ seat, model }: { seat: string; model?: string }) {
  return (
    <p className="break-words text-sm">
      <span className="font-semibold text-ink-primary">{seat}</span>
      {model && <span className="text-ink-muted">, {model}</span>}
    </p>
  );
}
