// V2 stat tiles — the number, its label, and what the number means.
//
// WHY THIS EXISTS
//
// The console had ONE metric widget (`components/ui/metric-widget.tsx`, 219
// lines) and three of the surfaces used it: Mission Control, the Budget
// cockpit and the Voice status bar. Each of them passed a `tone` prop that
// took the strings "good" | "warn" | "bad" | "accent" | "muted" — and each of
// them spelled the colours in its own way. The result was three tiles that
// measured the same idea and looked like three different ideas: one had a
// coloured left border, one had a coloured icon, one tinted the whole plate.
//
// The V2 tile is ONE tile: a plate, a label, a number, and a tone that speaks
// in the console's semantic tokens (`--status-good`, `--status-warn`,
// `--status-bad`, `--accent`, `--ink-muted`) so a tone means the same thing
// in both themes and in every surface.
//
// The tone is carried by the VALUE and the icon plate, never by the label:
// a muted label with a red number is unreadable at a glance, and a red label
// with a red number reads as an alarm about the label rather than the
// measurement.
import * as React from "react";
import { cn } from "@/app/utils";

/** How a measurement reads at a glance. */
export type StatTone = "muted" | "accent" | "good" | "warn" | "bad";

/** The class each tone contributes to the value. */
const VALUE_TONE: Record<StatTone, string> = {
  muted: "text-ink-primary",
  accent: "text-accent",
  good: "text-status-good",
  warn: "text-status-warn",
  bad: "text-status-bad",
};

/** The class each tone contributes to the icon plate. */
const PLATE_TONE: Record<StatTone, string> = {
  muted: "bg-surface-sunken text-ink-muted",
  accent: "bg-accent/10 text-accent",
  good: "bg-status-good/10 text-status-good",
  warn: "bg-status-warn/10 text-status-warn",
  bad: "bg-status-bad/10 text-status-bad",
};

/**
 * One measurement.
 *
 * The value is a React node so a surface can print a number and its unit
 * ("$0.42", "12 runs") without the tile knowing about either.
 *
 * `sub`, `pulse` and `trend` are the three things a cockpit tile may say BEYOND
 * the number, and they are what the legacy `MetricWidget` carried: the line
 * under the number ("active 3m ago", "cap $5.00"), the live dot, and the
 * sparkline. A surface that moves onto this tile must not lose them, so they
 * live here — one tile, not a tile and a second tile for the same measurement.
 */
export function StatTile({
  icon: Icon,
  label,
  value,
  tone = "muted",
  hint,
  sub,
  pulse = false,
  trend,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
  tone?: StatTone;
  /** The tooltip — what this measurement actually counts. */
  hint?: string;
  /** The line under the number: when it was last seen, what its ceiling is. */
  sub?: React.ReactNode;
  /** A pulsing dot beside the label — the measurement is live right now. */
  pulse?: boolean;
  /** A sparkline of the same measurement over the recent past. */
  trend?: number[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-field-gap rounded-control border border-line-subtle bg-surface-raised p-inline",
        className,
      )}
      title={hint}
    >
      <div className="flex items-center gap-field-gap">
        {Icon && (
          <span
            className={cn(
              "flex size-6 shrink-0 items-center justify-center rounded-control",
              PLATE_TONE[tone],
            )}
          >
            <Icon className="size-3.5" />
          </span>
        )}
        <span className="truncate text-xs font-medium text-ink-muted">{label}</span>
        {pulse && (
          <span
            className={cn("size-1.5 shrink-0 animate-pulse rounded-full bg-current", VALUE_TONE[tone])}
            aria-hidden
          />
        )}
        {trend && trend.length >= 2 && (
          <TrendSparkline data={trend} tone={tone} className="ml-auto" />
        )}
      </div>
      <span
        className={cn(
          "truncate font-display text-xl font-semibold tabular-nums",
          VALUE_TONE[tone],
        )}
      >
        {value}
      </span>
      {sub && <span className="truncate text-xs text-ink-muted">{sub}</span>}
    </div>
  );
}

/**
 * The sparkline — the same numbers, drawn.
 *
 * It is painted in `currentColor` and takes its colour from the tone class, so
 * a theme that changes the tone changes the line too; the legacy widget spelled
 * `var(--good)` and friends in the stroke and a theme could not move it.
 */
function TrendSparkline({
  data,
  tone,
  className,
}: {
  data: number[];
  tone: StatTone;
  className?: string;
}) {
  const width = 64;
  const height = 28;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const span = max - min || 1;
  const stepX = width / (data.length - 1);
  const pts = data.map((v, i) => {
    const x = i * stepX;
    const y = height - ((v - min) / span) * (height - 4) - 2;
    return [x, y] as const;
  });
  const path = pts
    .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const area = `${path} L${width},${height} L0,${height} Z`;
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      className={cn("shrink-0 opacity-70", VALUE_TONE[tone], className)}
    >
      <path d={area} fill="currentColor" fillOpacity="0.1" />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * The tile grid.
 *
 * Four across on a wide screen, two on a tablet, one on a phone — the same
 * responsive answer for every cockpit, so the Monitor and the Budget view do
 * not have to agree on it separately.
 */
export function StatGrid({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-field-gap sm:grid-cols-2 lg:grid-cols-4", className)}>
      {children}
    </div>
  );
}

/**
 * A label/value row — the small definition list the cockpit's side rail
 * prints (daemon version, build, agent count).
 *
 * It is a `dl` because that is what it is: a set of terms and their values.
 */
export function StatRow({
  icon: Icon,
  label,
  value,
  mono,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  label: React.ReactNode;
  value: React.ReactNode;
  mono?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-row-gap", className)}>
      <dt className="flex min-w-0 items-center gap-field-gap text-xs text-ink-muted">
        {Icon && <Icon className="size-3 shrink-0" />}
        <span className="truncate">{label}</span>
      </dt>
      <dd className={cn("truncate text-sm text-ink-primary", mono && "font-mono text-xs")}>{value}</dd>
    </div>
  );
}
