// The trigger chip — "what makes this run", as one word with an icon.
//
// WHY THIS EXISTS
//
// The chip was written inside `features/agents/components/Fleet.tsx` and
// re-exported from there; two surfaces already drew it (the fleet card and the
// agent's Wiring tab). V2-3e-7d moves the Overview panel up, the panel draws the
// same chip over the same triggers, and R2 (`src/boundaries.test.ts`) forbids
// `components/` from importing a feature. So the chip moves — and it moves
// WHOLE, with the map of seven icons it switches on, because a chip in the V2
// layer drawing an icon map still living in a feature is a move in name only.
//
// WHY IT IS A PRIMITIVE AND NOT A FEATURE COMPONENT
//
// It carries no read, no write and no rule: a mode, a label, an icon, a title.
// That is the same shape as `components/ui/v2/rows.tsx` — the presentational
// piece three layers share — and `src/ds.v2.test.ts` holds it to existing
// exactly once, with the surfaces that render it named in one place.
import {
  CalendarClock,
  Infinity as InfinityIcon,
  MousePointerClick,
  Share2,
  Timer,
  Webhook,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { type TriggerMode } from "@/lib/fleet";

/**
 * The icon each trigger mode wears.
 *
 * Exported because the fleet card's drill-in lists the same seven modes with
 * more words beside each one; two maps would let the card and the chip disagree
 * about what a `cadence` looks like.
 */
export const TRIGGER_ICON: Record<TriggerMode, LucideIcon> = {
  cron: CalendarClock,
  event: Zap,
  webhook: Webhook,
  cadence: Timer,
  continuous: InfinityIcon,
  manual: MousePointerClick,
  delegation: Share2,
};

/**
 * One trigger, compact.
 *
 * The label is the daemon's own text (`0 3 * * *`, `dm:ops`) and it is
 * monospaced because it IS an identifier: truncation is safe here only because
 * the whole `mode · label` pair is the title, so a clip loses nothing.
 */
export function TriggerChip({ mode, label }: { mode: TriggerMode; label: string }) {
  const Icon = TRIGGER_ICON[mode];
  return (
    <span
      title={`${mode} · ${label}`}
      className="inline-flex max-w-full items-center gap-field-gap rounded-control bg-surface-sunken px-field-gap py-0.5 text-xs text-ink-secondary"
    >
      <Icon className="size-2.5 shrink-0 text-ink-muted" aria-hidden />
      <span className="truncate font-mono">{label}</span>
    </span>
  );
}
