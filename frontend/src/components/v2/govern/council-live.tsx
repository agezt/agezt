// V2 Council live — the deliberation as it unfolds, written once, drawn by both shells.
//
// WHY THIS EXISTS
//
// The legacy page drew this itself, and one part of it was not a style problem:
// `SeatNode` painted every seat's monogram with two raw `oklch()` values
// (`oklch(0.6 0.14 ${hue} / 0.18)` and `oklch(0.7 0.15 ${hue})`, `hue = 250 +
// i * 47`) — the file's whole entry on the `tokens.v2` raw-colour ledger. Those
// hues were decoration: they carried no state the ring beside them did not
// already carry in words, no theme could change them, and no gate could check
// them. The V2-3c-6a canvas palette made the same move — fourteen unthemeable
// hues became four V2 tones.
//
// So the view moves here, on the semantic tokens, and the monogram's tone is the
// seat's STATE (`councilSeatTone`, in `lib/council.ts`) rather than its index.
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The legacy console page and the V2 Council surface both render THIS view. The
// legacy page is not deleted in this slice — the legacy console still has its own
// Council row — but the deliberation it shows is this one, so the two cannot
// disagree about what a round, an opinion or a seat's state looks like.
//
// WHAT DID NOT CHANGE
//
// It is still folded purely from the `council.*` event stream, so a run watched
// live and a run replayed from the journal render identically; the phase strip,
// the research brief, the verdict-first order and the "is deliberating…"
// placeholders are the same sentences.
import {
  AlertTriangle,
  Check,
  Gavel,
  Globe,
  Loader2,
  X,
} from "lucide-react";
import { cn } from "@/app/utils";
import { Markdown } from "@/components/Markdown";
import { Badge } from "@/components/ui/v2/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/v2/controls";
import {
  councilMonogram,
  councilSeatTone,
  currentRound,
  lastOpinionFor,
  opinionsByRound,
  progressLabel,
  roundLabel,
  seatStatus,
  type CouncilRun,
} from "@/lib/council";

/** The section heading every block in the transcript wears. */
const SECTION_TITLE = "text-xs font-semibold uppercase tracking-wider text-ink-muted";

/** One seat at the table: its monogram, its state, and what it speaks with. */
function SeatNode({ run, seat, model }: { run: CouncilRun; seat: string; model: string }) {
  const status = seatStatus(run, seat);
  const op = lastOpinionFor(run, seat);
  const tone = councilSeatTone(status);
  return (
    <div
      className={cn(
        "flex items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised px-row-gap py-field-gap",
        status === "thinking" && "shadow-e2",
        status === "waiting" && "opacity-70",
      )}
      title={op?.error ? `error: ${op.error}` : model}
    >
      <span
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
          tone === "accent" && "border-accent bg-accent/15 text-accent",
          tone === "good" && "border-status-good bg-status-good/15 text-status-good",
          tone === "bad" && "border-status-bad bg-status-bad/15 text-status-bad",
          tone === "muted" && "border-line-default bg-surface-sunken text-ink-muted",
        )}
      >
        {status === "thinking" ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : status === "error" ? (
          <X className="size-3.5" />
        ) : status === "done" ? (
          <Check className="size-3.5" />
        ) : (
          councilMonogram(seat)
        )}
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-xs font-semibold text-ink-primary">{seat}</span>
        <span className="truncate font-mono text-xs text-ink-muted">{model}</span>
      </span>
    </div>
  );
}

/**
 * The deliberation.
 *
 * `run` is the folded state from `lib/councilStore.ts`; this component holds none
 * of its own, which is why a replayed run and a live one look the same.
 */
export function CouncilLiveView({ run }: { run: CouncilRun }) {
  const round = currentRound(run);
  const groups = opinionsByRound(run);
  const thinkingNow = Object.values(run.thinking);

  return (
    <div className="grid gap-block">
      {/* Phase strip: where the deliberation is right now. */}
      <div className="flex flex-wrap items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised px-inline py-field-gap text-sm">
        {run.done ? (
          <Gavel className="size-4 text-accent" />
        ) : (
          <Loader2 className="size-4 animate-spin text-accent" />
        )}
        <span className="font-medium text-ink-primary">{progressLabel(run)}</span>
        {run.rounds > 0 && (
          <Badge tone="neutral" className="ml-auto">
            round {Math.min(round, run.rounds)} / {run.rounds}
          </Badge>
        )}
      </div>

      {/* Research brief: the dated web evidence every seat was grounded in. */}
      {run.brief && (
        <Accordion type="single" collapsible className="rounded-control border border-line-subtle bg-surface-raised px-inline">
          <AccordionItem value="brief" className="border-b-0">
            <AccordionTrigger>
              <span className="flex items-center gap-row-gap">
                <Globe className="size-4 text-accent" /> Research brief
                {run.asOf && <Badge tone="neutral">web · {run.asOf}</Badge>}
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed text-ink-secondary">
                {run.brief}
              </pre>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      {/* The table: each seat lights up as it takes its turn. */}
      {run.seats.length > 0 && (
        <div className="flex flex-wrap gap-row-gap">
          {run.seats.map((s, i) => (
            <SeatNode key={`${s.seat}-${i}`} run={run} seat={s.seat} model={s.model} />
          ))}
        </div>
      )}

      {/* Verdict first, once reached. */}
      {run.consensus && (
        <div className="rounded-control border border-accent/40 bg-accent/5 p-inline">
          <div className="mb-field-gap flex items-center gap-row-gap text-sm font-semibold text-accent">
            <Gavel className="size-4" /> Consensus
          </div>
          <Markdown source={run.consensus} className="text-sm text-ink-primary" />
          {run.dissent && (
            <div className="mt-block rounded-control border border-status-warn/40 bg-status-warn/10 p-row-gap">
              <div className="mb-field-gap flex items-center gap-row-gap text-xs font-semibold uppercase tracking-wider text-status-warn">
                <AlertTriangle className="size-3" /> Dissent
              </div>
              <Markdown source={run.dissent} className="text-xs text-ink-secondary" />
            </div>
          )}
        </div>
      )}

      {/* The path to the verdict: each round's opinions as they land, with live
          placeholders for the seats still mid-turn this round. */}
      {groups.map((g) => {
        const stillThinking = thinkingNow.filter((t) => t.round === g.round);
        return (
          <div key={g.round} className="grid gap-field-gap">
            <h3 className={SECTION_TITLE}>{roundLabel(g.round)}</h3>
            <div className="grid gap-field-gap md:grid-cols-2">
              {g.opinions.map((op, i) => (
                <div
                  key={`${op.seat}-${i}`}
                  className="rounded-control border border-line-subtle bg-surface-raised p-inline"
                >
                  <div className="mb-field-gap flex items-center gap-row-gap">
                    <span className="text-xs font-semibold text-ink-primary">{op.seat}</span>
                    <Badge tone="neutral" className="font-mono">
                      {op.model}
                    </Badge>
                  </div>
                  {op.error ? (
                    <span className="text-xs text-status-bad">error: {op.error}</span>
                  ) : (
                    <Markdown source={op.text} className="text-xs text-ink-secondary" />
                  )}
                </div>
              ))}
              {stillThinking.map((t) => (
                <div
                  key={`think-${t.seat}`}
                  className="flex items-center gap-row-gap rounded-control border border-line-subtle bg-surface-raised p-inline text-xs text-ink-muted"
                >
                  <Loader2 className="size-3.5 animate-spin text-accent" />
                  <span className="font-semibold text-ink-secondary">{t.seat}</span> is deliberating…
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
