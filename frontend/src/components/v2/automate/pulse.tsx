// The heartbeat: how often the daemon looks around by itself, what it looks at, and how
// much of it reaches a person.
import * as React from "react";
import { Plus, RefreshCw, X } from "lucide-react";
import { getJSON, postAction } from "@/app/api";
import { useUI } from "@/components/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field, Form } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { Section } from "@/components/ui/v2/page";
import { useNow } from "@/components/v2/observe/people";
import { every, moment, plural, sentence } from "@/components/v2/observe/words";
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
  type PulseDial,
  type PulseStatus,
} from "@/lib/autonomy";
import { CHOICE } from "./parts";

const DIALS: Record<PulseDial, { label: string; says: string }> = {
  quiet: { label: "Only alerts", says: "You hear from it only when something is wrong." },
  balanced: { label: "What matters", says: "You hear about what is worth knowing. The rest is collected." },
  chatty: { label: "Everything", says: "You hear about all it notices, the small things too." },
};

/** What an observer looks at. */
function watched(name: string): string {
  if (name === "self:health") return "Its own health";
  if (name === "system:reaper") return "Dead or stuck agents";
  if (name === "system:disk") return "Disk space";
  if (name.startsWith("probe:")) return `The command “${name.slice(6)}”`;
  return name;
}

export function PulseControlV2() {
  const ui = useUI();
  const now = useNow(10_000);
  const [st, setSt] = React.useState<PulseStatus | null>(null);
  const [failed, setFailed] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [beating, setBeating] = React.useState(false);
  const [watchKind, setWatchKind] = React.useState<"" | "disk" | "probe">("");
  const [quietOpen, setQuietOpen] = React.useState(false);

  async function load() {
    try {
      setSt(await getJSON("/api/pulse"));
      setFailed("");
    } catch (e) {
      setFailed((e as Error).message);
    }
  }

  React.useEffect(() => {
    void load();
    const id = setInterval(load, 6000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggle() {
    if (!st) return;
    setBusy(true);
    try {
      await postAction(st.paused ? "/api/pulse/resume" : "/api/pulse/pause", {});
      ui.toast(
        st.paused ? "It looks around again" : "It no longer looks around by itself",
        "success",
      );
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  /** Works while it is paused too: this one time was asked for. */
  async function beatNow() {
    setBeating(true);
    try {
      await postAction("/api/pulse/beat", {});
      ui.toast("It looks around now", "success");
      setTimeout(load, 1500);
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBeating(false);
    }
  }

  /** After an error the change may still apply (it could not be saved), so what holds now
   *  is read either way. */
  async function setCadence(seconds: string) {
    try {
      await postAction("/api/pulse/cadence", { seconds });
      ui.toast(`It looks around ${every(Number(seconds))}`, "success");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
    await load();
  }

  async function setDial(dial: string) {
    try {
      await postAction("/api/pulse/dial", { dial });
      ui.toast(`It tells you: ${DIALS[dial as PulseDial].label.toLowerCase()}`, "success");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
    await load();
  }

  async function flushDigest() {
    try {
      const r = await postAction("/api/pulse/flush", {});
      const n = r?.flushed ?? 0;
      ui.toast(
        n > 0 ? `Sent ${plural(n, "message")}` : "Nothing was held back",
        n > 0 ? "success" : "info",
      );
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function removeObserver(name: string) {
    if (
      !(await ui.confirm({
        title: `Stop watching ${watched(name).toLowerCase()}?`,
        message: "It is no longer looked at. You can add it again.",
        confirmLabel: "Stop watching",
        danger: true,
      }))
    )
      return;
    try {
      await postAction("/api/pulse/unwatch", { name });
      ui.toast("It is no longer watched", "success");
      await load();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
  }

  async function clearQuiet() {
    try {
      await setQuiet("");
      ui.toast("Quiet hours are off", "success");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    }
    await load();
  }

  // Before the first answer nothing is known, so nothing is claimed.
  if (!st) {
    return failed ? (
      <Section title="Heartbeat">
        <p role="alert" className="text-sm text-status-bad">
          It could not be read ({failed}). It is tried again by itself.
        </p>
      </Section>
    ) : null;
  }
  if (!st.enabled) {
    return (
      <Section title="Heartbeat">
        <p className="text-sm text-ink-muted">
          It is turned off, so nothing is noticed between runs. To turn it on, set <code className="font-mono text-xs">AGEZT_PULSE</code> and
          start the daemon again.
        </p>
      </Section>
    );
  }

  const paused = !!st.paused;
  const curSec = pulseCadenceSeconds(st);
  const held = pulseDigestPending(st);
  const dial = pulseDial(st);
  const preset = (PULSE_CADENCE_PRESETS as readonly number[]).includes(curSec);

  return (
    <Section title="Heartbeat" aside={paused && <Badge tone="warn">Paused</Badge>}>
      {failed && (
        <p role="alert" className="text-sm text-status-bad">
          It could not be read again ({failed}). This is how it was the last time.
        </p>
      )}
      <p className="text-sm text-ink-secondary">
        {paused
          ? "It does not look around by itself. Agents work only when they are asked or due."
          : `It looks around ${curSec > 0 ? every(curSec) : "from time to time"}.`}
        {st.last_tick_ms ? ` Last look ${moment(st.last_tick_ms, now)}.` : ""}
        {st.beats ? ` ${plural(st.beats, "look")} since the start.` : ""}
      </p>
      <div className="flex flex-wrap gap-field-gap">
        <Button size="sm" onClick={() => void beatNow()} disabled={beating}>
          {beating && <RefreshCw className="size-3.5 animate-spin" />}
          Look now
        </Button>
        <Button size="sm" onClick={() => void toggle()} disabled={busy}>
          {paused ? "Resume" : "Pause"}
        </Button>
        {held > 0 && (
          <Button size="sm" onClick={() => void flushDigest()} title="These were held back to be sent together later">
            Send {plural(held, "held message")}
          </Button>
        )}
      </div>

      <Setting title="What it tells you" hint={DIALS[dial].says}>
        <ToggleGroup type="single" value={dial} onValueChange={(v) => v && void setDial(v)} aria-label="What it tells you">
          {PULSE_DIALS.map((d) => (
            <ToggleGroupItem key={d} value={d} className={CHOICE}>
              {DIALS[d].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Setting>

      <Setting title="How often" hint="Until the daemon starts again; then the default returns.">
        <ToggleGroup type="single" value={String(curSec)} onValueChange={(v) => v && void setCadence(v)} aria-label="How often it looks around">
          {!preset && curSec > 0 && <span className="px-inline text-sm text-ink-primary">Now {every(curSec)}</span>}
          {PULSE_CADENCE_PRESETS.map((s) => (
            <ToggleGroupItem key={s} value={String(s)} className={CHOICE} aria-label={sentence(every(s))}>
              {cadenceLabel(s).replace(/(\d+)(s|m|h)/, (_, n, u) => `${n} ${u === "m" ? "min" : u}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Setting>

      <Setting title="Quiet hours" hint={pulseQuietEnabled(st) ? "Only alerts come through then." : "Off. It may write to you at any hour."}>
        {pulseQuietEnabled(st) && <span className="text-sm font-medium text-ink-primary">{pulseQuietWindow(st).replace("–", " to ")}</span>}
        <Button size="sm" onClick={() => setQuietOpen(true)}>
          {pulseQuietEnabled(st) ? "Change" : "Set quiet hours"}
        </Button>
        {pulseQuietEnabled(st) && (
          <Button size="sm" variant="ghost" onClick={() => void clearQuiet()} aria-label="Turn off quiet hours">
            Turn off
          </Button>
        )}
      </Setting>

      <Setting title="What it watches">
        <ul className="w-full" aria-label="What it watches">
          {(st.observers ?? []).map((name, i) => (
            <li key={`${name}-${i}`} className="flex min-h-8 items-center justify-between gap-field-gap text-sm text-ink-primary" title={name}>
              {watched(name)}
              {pulseObserverRemovable(st, name) && (
                <Button size="icon" variant="ghost" className="size-8" onClick={() => void removeObserver(name)} aria-label={`Stop watching ${watched(name).toLowerCase()}`} title="Stop watching">
                  <X />
                </Button>
              )}
            </li>
          ))}
        </ul>
        <Button size="sm" onClick={() => setWatchKind("disk")}>
          <Plus className="size-3.5" /> Watch a disk
        </Button>
        <Button size="sm" onClick={() => setWatchKind("probe")}>
          <Plus className="size-3.5" /> Watch a command
        </Button>
      </Setting>

      <PulseWatchDiskDialog open={watchKind === "disk"} onOpenChange={(open) => setWatchKind(open ? "disk" : "")} onAdded={load} />
      <PulseWatchCommandDialog open={watchKind === "probe"} onOpenChange={(open) => setWatchKind(open ? "probe" : "")} onAdded={load} />
      <PulseQuietHoursDialog open={quietOpen} onOpenChange={setQuietOpen} onChanged={load} />
    </Section>
  );
}

function Setting({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-line-subtle pt-inline">
      <h3 className="text-sm font-medium text-ink-primary">{title}</h3>
      <div className="mt-field-gap flex flex-wrap items-center gap-field-gap">{children}</div>
      {hint && <p className="mt-field-gap text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/** `spec` is two hours of the day, such as "22-7"; an empty one turns quiet hours off. */
async function setQuiet(spec: string): Promise<string> {
  const r = await postAction("/api/pulse/quiet", { hours: spec });
  return r?.quiet ? `Quiet hours: ${r.quiet}` : "Quiet hours are off";
}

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
      await postAction("/api/pulse/watch", {
        path: path.trim(),
        min_pct: pct,
      });
      ui.toast(
        `It now watches ${path.trim()} and warns below ${pct}% free`,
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
            <DialogTitle>Watch a disk</DialogTitle>
            <DialogDescription>
              It looks at the free space every time and warns you when it gets low.
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form
          onSubmit={addWatch}
          noValidate
          className="grid gap-block px-gutter py-block"
        >
          <Field id="pulse-watch-path" label="Disk or folder" required>
            <Input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder={"C:\\ or /data"}
              className="font-mono"
            />
          </Field>
          <Field
            id="pulse-watch-pct"
            label="Warn when less than this is free, in percent"
            description="Between 1 and 99."
          >
            <Input
              type="number"
              min={1}
              max={99}
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="w-24"
            />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={addWatch} disabled={!path.trim() || busy}>
              <Plus className="size-4" />
              Watch
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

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
      await postAction("/api/pulse/probe", {
        name: name.trim(),
        command: command.trim(),
      });
      ui.toast(
        `It now watches ${name.trim()}`,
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
            <DialogTitle>Watch a command</DialogTitle>
            <DialogDescription>
              It runs this command every time and tells you when it starts to fail, or works again.
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form
          onSubmit={addProbe}
          noValidate
          className="grid gap-block px-gutter py-block"
        >
          <Field id="pulse-probe-name" label="Name" required>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="tests"
            />
          </Field>
          <Field id="pulse-probe-command" label="Command" required>
            <Input
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="make test"
              className="font-mono"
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
              <Plus className="size-4" />
              Watch
            </Button>
          </DialogFooter>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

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
      ui.toast(await setQuiet(spec.trim()), "success");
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
              During these hours only alerts reach you.
            </DialogDescription>
          </div>
        </DialogHeader>
        <Form onSubmit={save} noValidate className="grid gap-block px-gutter py-block">
          <Field
            id="pulse-quiet-window"
            label="From hour to hour"
            description="Two hours of the day with a dash: 22-7 is from ten at night to seven in the morning."
            required
          >
            <Input
              value={spec}
              onChange={(e) => setSpec(e.target.value)}
              placeholder="22-7"
              className="font-mono"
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
