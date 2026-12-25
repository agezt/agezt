// V2 pulse console — the proactive heartbeat, on the V2 primitives.
//
// WHY THIS EXISTS
//
// The pulse console was one component with everything in it: the dial, the
// cadence, the observer set, the three forms (a disk watch, a command probe,
// quiet hours) and a hand-rolled `role="dialog"` modal wrapped around each
// form.
//
// The forms are the part that had to move. The hand-rolled modal is the one
// entry the `ds.v2` ledger still carries for
// `features/autonomy/components/Autonomy.tsx`, and a hand-rolled dialog is a
// hand-rolled focus trap, a hand-rolled Escape handler and a hand-rolled
// overlay — three chances to get the details subtly wrong, once per form.
//
// So the console moves here, onto the V2 primitives:
//
//   - the three forms are Radix Dialogs (focus trap, Escape, scroll lock,
//     focus restore, `aria-modal`, the portal);
//   - the dial and the cadence are Radix ToggleGroups — real radiogroups, not
//     a row of buttons with `aria-pressed`;
//   - every input is a `Field` (label + description + error wired with
//     `aria-describedby`).
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The V2 console renders this console, and the legacy console page renders
// THIS console too — so there is one implementation of the pulse rules, not
// two that could drift, and the legacy page's hand-rolled modal is gone with
// the forms.
//
// WHAT DID NOT CHANGE
//
// The daemon bodies, the endpoints, the clamps (a watch needs a path, a probe
// needs a name and a command, quiet hours need a window), the runtime-only
// nature of the cadence and the dial, and the fact that "Beat now" works even
// while the pulse is paused — an explicit one-off override.
//
// The derivations the console needs — the dial's fallback, the cadence label,
// the quiet window, the observer verdicts — live in `lib/autonomy.ts`, so a
// feature and a V2 surface can both reach them without importing each other
// (src/boundaries.test.ts, R2).
import * as React from "react";
import {
  Activity,
  Bell,
  Eye,
  Gauge,
  Heart,
  MessagesSquare,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  X,
  Zap,
} from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { cn, fmtWhen } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field, Form } from "@/components/ui/v2/field";
import {
  PULSE_CADENCE_PRESETS,
  PULSE_DIALS,
  cadenceLabel,
  pulseCadenceSeconds,
  pulseDigestPending,
  pulseDial,
  pulseObserverRemovable,
  pulseQuietEnabled,
  pulseQuietWindow,
  type PulseStatus,
} from "@/lib/autonomy";

/**
 * The pulse console.
 *
 * It renders nothing until the daemon has answered — a console that shows an
 * empty heartbeat before the first poll says "the pulse is off" when it is
 * only "the daemon has not answered yet".
 */
export function PulseControlV2() {
  const ui = useUI();
  const [st, setSt] = React.useState<PulseStatus | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [beating, setBeating] = React.useState(false);
  // Which watch form is open: a disk, a command, or none.
  const [watchKind, setWatchKind] = React.useState<"" | "disk" | "probe">("");
  const [quietOpen, setQuietOpen] = React.useState(false);

  async function load() {
    try {
      setSt(await getJSON("/api/pulse"));
    } catch {
      setSt(null);
    }
  }

  React.useEffect(() => {
    load();
    const id = setInterval(load, 6000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Pause or resume the heartbeat.
   *
   * Pausing suppresses NEW beats — the work already in flight finishes — and
   * the daemon goes reactive-only until it is resumed.
   */
  async function toggle() {
    if (!st) return;
    setBusy(true);
    try {
      await postAction(st.paused ? "/api/pulse/resume" : "/api/pulse/pause", {});
      ui.toast(
        st.paused
          ? "Pulse resumed - proactivity is back on"
          : "Pulse paused - the daemon is reactive-only",
        "success",
      );
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  /**
   * Fire one heartbeat on demand.
   *
   * The agent checks its observers and may raise an initiative immediately,
   * without waiting for the cadence. It works even while the pulse is paused:
   * an explicit one-off override.
   */
  async function beatNow() {
    setBeating(true);
    try {
      await postAction("/api/pulse/beat", {});
      ui.toast("Heartbeat triggered - the agent is checking in now", "success");
      setTimeout(load, 1500);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBeating(false);
    }
  }

  /**
   * Retune how often the agent checks in. An error may come after the change took
   * effect (it could not be saved), so the page shows what applies now either way.
   */
  async function setCadence(seconds: string) {
    try {
      await postAction("/api/pulse/cadence", { seconds });
      ui.toast(`Heartbeat now every ${cadenceLabel(Number(seconds))}`, "success");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
    await load();
  }

  /** Change how proactive/chatty the agent is. */
  async function setDial(dial: string) {
    try {
      await postAction("/api/pulse/dial", { dial });
      ui.toast(`Proactivity dial → ${dial}`, "success");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
    await load();
  }

  /** Deliver the briefs the pulse is holding now, instead of waiting. */
  async function flushDigest() {
    try {
      const r = await postAction("/api/pulse/flush", {});
      const n = r?.flushed ?? 0;
      ui.toast(
        n > 0 ? `Flushed ${n} held brief${n === 1 ? "" : "s"}` : "Nothing held in the digest",
        n > 0 ? "success" : "info",
      );
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  /**
   * Stop watching a disk or a command, without a restart.
   *
   * Only runtime-added observers offer this — the built-in `self:health`
   * observer cannot be removed.
   */
  async function removeObserver(name: string) {
    if (
      !(await ui.confirm({
        title: `Stop watching ${name}?`,
        message: "The agent will no longer check this on each beat.",
        confirmLabel: "Stop watching",
        danger: true,
      }))
    )
      return;
    try {
      await postAction("/api/pulse/unwatch", { name });
      ui.toast(`Stopped watching ${name}`, "success");
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  if (!st) return null;
  if (!st.enabled) {
    return (
      <div className="flex items-center gap-row-gap rounded-control border border-line-default bg-surface-raised px-block py-inline text-xs text-ink-muted">
        <RadioGlyph />
        Pulse is disabled on this daemon (set <code className="rounded bg-surface-sunken px-1">AGEZT_PULSE</code>{" "}
        to enable the proactive heartbeat).
      </div>
    );
  }

  const paused = !!st.paused;
  const curSec = pulseCadenceSeconds(st);
  const digest = pulseDigestPending(st);
  const observers = st.observers ?? [];

  return (
    <div className="rounded-control border border-line-default bg-surface-raised">
      <div className="flex flex-wrap items-center gap-row-gap px-block py-block">
        <Heart
          className={cn(
            "size-4",
            paused ? "text-ink-muted" : "animate-pulse fill-current text-status-bad",
          )}
        />
        <span className="text-sm font-semibold text-ink-primary">Proactive heartbeat</span>
        <Badge tone={paused ? "neutral" : "good"}>{paused ? "paused" : "running"}</Badge>
        <span className="text-xs text-ink-muted">
          {st.beats ?? 0} beat{st.beats === 1 ? "" : "s"}
          {st.observers != null
            ? ` · ${st.observers.length} observer${st.observers.length === 1 ? "" : "s"}`
            : ""}
          {st.last_tick_ms ? ` · last ${fmtWhen(st.last_tick_ms)}` : ""}
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-row-gap">
          {/* The dial: a real radiogroup, not a row of pressed buttons. */}
          <ToggleGroup
            type="single"
            value={pulseDial(st)}
            onValueChange={(v) => {
              if (v) void setDial(v);
            }}
            aria-label="Proactivity dial"
            title="How proactive the agent is (quiet=alerts only, chatty=digests too)"
            className="rounded-control border border-line-default bg-surface-sunken p-0.5"
          >
            {PULSE_DIALS.map((d) => (
              <ToggleGroupItem key={d} value={d} aria-label={d}>
                <Bell />
                {d}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {/* The cadence: the presets, plus the live value when it is not one. */}
          <ToggleGroup
            type="single"
            value={String(curSec)}
            onValueChange={(v) => {
              if (v) void setCadence(v);
            }}
            aria-label="Heartbeat cadence"
            title="How often the agent checks in (live; resets to the default on restart)"
            className="rounded-control border border-line-default bg-surface-sunken p-0.5"
          >
            {!PULSE_CADENCE_PRESETS.includes(curSec as (typeof PULSE_CADENCE_PRESETS)[number]) &&
              curSec > 0 && (
                <span className="inline-flex h-7 items-center gap-field-gap rounded-control bg-surface-raised px-row-gap text-xs text-ink-muted">
                  <Gauge />
                  {cadenceLabel(curSec)}
                </span>
              )}
            {PULSE_CADENCE_PRESETS.map((s) => (
              <ToggleGroupItem key={s} value={String(s)} aria-label={cadenceLabel(s)}>
                {cadenceLabel(s)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          {digest > 0 && (
            <Button
              variant="ghost"
              onClick={flushDigest}
              title="Deliver the briefs the agent is holding in its digest now"
            >
              <MessagesSquare />
              Flush digest ({digest})
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={beatNow}
            disabled={beating}
            title="Trigger one heartbeat now (think now)"
          >
            {beating ? <RefreshCw className="animate-spin" /> : <Zap />}
            Beat now
          </Button>
          <Button
            variant={paused ? "primary" : "ghost"}
            onClick={toggle}
            disabled={busy}
            title={paused ? "Resume the heartbeat" : "Pause the heartbeat"}
          >
            {busy ? (
              <RefreshCw className="animate-spin" />
            ) : paused ? (
              <Play />
            ) : (
              <Pause />
            )}
            {paused ? "Resume" : "Pause"}
          </Button>
        </div>
      </div>

      {/* The live observer set — each is polled on every beat. */}
      {observers.length > 0 && (
        <div className="flex flex-wrap items-center gap-field-gap border-t border-line-default px-block py-block text-xs text-ink-muted">
          <span>observers:</span>
          {observers.map((name, i) => (
            <span
              key={`${name}-${i}`}
              className="inline-flex items-center gap-field-gap rounded-control border border-line-default bg-surface-sunken px-row-gap py-0.5 font-mono"
            >
              {name}
              {pulseObserverRemovable(st, name) && (
                <button
                  type="button"
                  onClick={() => removeObserver(name)}
                  className="text-ink-muted transition-colors hover:text-status-bad"
                  title={`Stop watching ${name}`}
                  aria-label={`Stop watching ${name}`}
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* Add a watch — a disk, or a command the agent runs each beat. */}
      <div className="flex flex-wrap items-center gap-field-gap border-t border-line-default px-block py-block text-xs text-ink-muted">
        <span>watch:</span>
        <button
          type="button"
          onClick={() => setWatchKind("disk")}
          className="inline-flex items-center gap-field-gap text-accent transition-opacity hover:opacity-80"
          title="Have the agent watch a disk and alert when it's low on space"
        >
          <Eye className="size-3" /> a disk
        </button>
        <button
          type="button"
          onClick={() => setWatchKind("probe")}
          className="inline-flex items-center gap-field-gap text-accent transition-opacity hover:opacity-80"
          title="Have the agent run a command each beat and alert when its pass/fail flips (e.g. CI, a build)"
        >
          <Activity className="size-3" /> a command
        </button>
      </div>

      {/* Quiet hours: during the window only alert/act briefs break through. */}
      <div className="flex flex-wrap items-center gap-field-gap border-t border-line-default px-block py-block text-xs text-ink-muted">
        <span className="inline-flex items-center gap-field-gap">
          <Moon className="size-3" /> quiet hours:
        </span>
        {pulseQuietEnabled(st) ? (
          <>
            <span className="inline-flex items-center gap-field-gap rounded-control border border-line-default bg-surface-sunken px-row-gap py-0.5 font-mono">
              {pulseQuietWindow(st)}
              <button
                type="button"
                onClick={() => setQuiet("")}
                className="text-ink-muted transition-colors hover:text-status-bad"
                title="Turn off quiet hours"
                aria-label="Clear quiet hours"
              >
                <X className="size-3" />
              </button>
            </span>
            <span>only alerts break through</span>
          </>
        ) : (
          <span>off - the agent may notify any hour</span>
        )}
        <Button variant="ghost" className="ml-auto" onClick={() => setQuietOpen(true)}>
          <Moon /> Set
        </Button>
      </div>

      <PulseWatchDiskDialog
        open={watchKind === "disk"}
        onOpenChange={(open) => setWatchKind(open ? "disk" : "")}
        onAdded={load}
      />
      <PulseWatchCommandDialog
        open={watchKind === "probe"}
        onOpenChange={(open) => setWatchKind(open ? "probe" : "")}
        onAdded={load}
      />
      <PulseQuietHoursDialog
        open={quietOpen}
        onOpenChange={setQuietOpen}
        onChanged={load}
      />
    </div>
  );
}

/**
 * Set or clear quiet hours.
 *
 * `spec` is "START-END" on a 24h clock (e.g. "22-7"); an empty spec clears it.
 */
async function setQuiet(spec: string) {
  try {
    const r = await postAction("/api/pulse/quiet", { hours: spec });
    return r?.quiet ? `Quiet hours set to ${r.quiet}` : "Quiet hours cleared";
  } catch {
    return null;
  }
}

/** The pulse icon, used by the "the pulse is disabled" notice. */
function RadioGlyph() {
  return <Activity className="size-3.5" aria-hidden="true" />;
}

/**
 * The disk watch form.
 *
 * The agent alerts when free space on a path drops below the threshold. It
 * takes effect on the next beat.
 */
function PulseWatchDiskDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void | Promise<void>;
}) {
  const ui = useUI();
  const [path, setPath] = React.useState("");
  const [pct, setPct] = React.useState("10");
  const [busy, setBusy] = React.useState(false);

  async function addWatch() {
    if (!path.trim()) return;
    setBusy(true);
    try {
      const r = await postAction("/api/pulse/watch", {
        path: path.trim(),
        min_pct: pct,
      });
      ui.toast(
        `Now watching ${r?.observer || path.trim()} - alerts under ${pct}% free`,
        "success",
      );
      setPath("");
      setPct("10");
      onOpenChange(false);
      await onAdded();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Watch disk</DialogTitle>
            <DialogDescription>
              The agent checks this path on every beat and alerts when free space drops below the
              threshold.
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form
          onSubmit={addWatch}
          noValidate
          className="grid gap-block px-gutter py-block"
        >
          <Field id="pulse-watch-path" label="Disk path" required>
            <input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="path (e.g. / or C:\\)"
              className="h-control rounded-control border border-line-control bg-surface-sunken px-row-gap font-mono text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
          <Field
            id="pulse-watch-pct"
            label="Alert under %"
            description="Between 1 and 99."
          >
            <input
              type="number"
              min={1}
              max={99}
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="h-control w-24 rounded-control border border-line-control bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={addWatch} disabled={!path.trim() || busy}>
              <Plus />
              Watch
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The command-probe watch form.
 *
 * The agent runs the command on each beat and alerts when its pass/fail flips
 * — e.g. watch CI, or a build.
 */
function PulseWatchCommandDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: () => void | Promise<void>;
}) {
  const ui = useUI();
  const [name, setName] = React.useState("");
  const [command, setCommand] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function addProbe() {
    if (!name.trim() || !command.trim()) return;
    setBusy(true);
    try {
      const r = await postAction("/api/pulse/probe", {
        name: name.trim(),
        command: command.trim(),
      });
      ui.toast(
        `Now watching ${r?.observer || name.trim()} - alerts when it flips`,
        "success",
      );
      setName("");
      setCommand("");
      onOpenChange(false);
      await onAdded();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Watch command</DialogTitle>
            <DialogDescription>
              The agent runs this command on every beat and alerts when its pass/fail flips.
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form
          onSubmit={addProbe}
          noValidate
          className="grid gap-block px-gutter py-block"
        >
          <Field id="pulse-probe-name" label="Probe name" required>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="name (e.g. ci)"
              className="h-control rounded-control border border-line-control bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
          <Field id="pulse-probe-command" label="Probe command" required>
            <input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="command (e.g. make test)"
              className="h-control rounded-control border border-line-control bg-surface-sunken px-row-gap font-mono text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={addProbe}
              disabled={!name.trim() || !command.trim() || busy}
            >
              <Plus />
              Watch
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The quiet hours form.
 *
 * During the window only alert/act briefs break through, whatever the dial
 * says — so the agent does not ping the operator overnight.
 */
function PulseQuietHoursDialog({
  open,
  onOpenChange,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void | Promise<void>;
}) {
  const ui = useUI();
  const [spec, setSpec] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function save() {
    if (!spec.trim()) return;
    setBusy(true);
    try {
      const message = await setQuiet(spec.trim());
      if (message) ui.toast(message, "success");
      setSpec("");
      onOpenChange(false);
      await onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Quiet hours</DialogTitle>
            <DialogDescription>
              A 24h window on a 24h clock, like 22-7. Only alerts break through it.
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form onSubmit={save} noValidate className="grid gap-block px-gutter py-block">
          <Field
            id="pulse-quiet-window"
            label="Quiet hours window"
            description="START-END on a 24h clock."
            required
          >
            <input
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="22-7"
              className="h-control rounded-control border border-line-control bg-surface-sunken px-row-gap font-mono text-sm text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={!spec.trim() || busy}>
              Set
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
