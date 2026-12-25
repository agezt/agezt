// The five questions of the Policy page, each in its own dialog: what happens when a yes is
// needed, how free one capability is, a phrase to block, whether something would be
// allowed, and whether a secret would be removed.
//
// The levels and modes are radio groups. The capability lists are toggle buttons with
// `aria-pressed`: they are long, and a person scans them rather than walks them.
import * as React from "react";
import { RefreshCw } from "lucide-react";
import { getJSON, postAction, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/v2/controls";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/v2/dialog";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import {
  POLICY_LEVELS,
  POLICY_MODES,
  policyCapabilityTitle,
  policyDecisionOutcome,
  policyDenyRuleSpec,
  policyDenyRuleValid,
  policyLevelLabel,
  policyModeLabel,
  policyReason,
  policyRedactOutcome,
  type PolicyDecision,
  type PolicyRedaction,
} from "@/lib/policy";

/** The chip a dynamic name list draws — pressed or not. */
function chipClass(on: boolean): string {
  return cn(
    "rounded-full border px-inline py-1 text-sm transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
    on
      ? "border-transparent bg-ink-primary text-ink-inverted"
      : "border-line-default bg-surface-raised text-ink-secondary hover:text-ink-primary",
  );
}

/** The scroll-safe box a chip grid lives in. */
const CHIP_BOX =
  "flex max-h-44 flex-wrap gap-field-gap overflow-auto";

/** One answer of a radio group, as wide as the dialog. */
const ANSWER =
  "h-auto w-full justify-between gap-inline rounded-xl border-line-default bg-surface-raised px-inline py-row-gap text-left data-[state=on]:border-accent data-[state=on]:bg-accent/10";

/** The caller closes it once the change has landed, so a failed one leaves it open. */
export function PolicyModeDialog({
  open,
  onOpenChange,
  current,
  busy,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: string;
  busy: boolean;
  onPick: (mode: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>When something needs your yes</DialogTitle>
            <DialogDescription>This is for everything that is set to ask. It counts at once.</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="grid gap-field-gap">
          <ToggleGroup
            type="single"
            value={current}
            onValueChange={(value) => value && onPick(value)}
            disabled={busy}
            aria-label="When something needs your yes"
            className="grid w-full gap-field-gap"
          >
            {POLICY_MODES.map((mode) => (
              <ToggleGroupItem
                key={mode}
                value={mode}
                className={ANSWER}
              >
                <span className="text-sm font-medium text-ink-primary">{policyModeLabel(mode)}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** How free one capability is. The caller closes it once the change has landed. */
export function PolicyLevelDialog({
  open,
  onOpenChange,
  capability,
  level,
  busy,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capability: string;
  level: string;
  busy: boolean;
  onPick: (level: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>{policyCapabilityTitle(capability)}</DialogTitle>
            <DialogDescription>
              May your agents do this? The change counts at once. The three that ask are treated the same for now: AGEZT
              asks every time.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="grid gap-field-gap">
          <ToggleGroup
            type="single"
            value={level}
            onValueChange={(value) => value && onPick(value)}
            disabled={busy}
            aria-label={`How free: ${policyCapabilityTitle(capability)}`}
            className="grid w-full gap-field-gap"
          >
            {POLICY_LEVELS.map((l) => (
              <ToggleGroupItem
                key={l.value}
                value={l.value}
                className={ANSWER}
              >
                <span className="text-sm font-medium text-ink-primary">{l.label}</span>
                <span className="font-mono text-xs text-ink-muted">{l.value}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** A phrase to block, everywhere or for one capability. It only ever makes the policy stricter. */
function DenyAddForm({
  capabilities,
  onAdded,
  onError,
}: {
  capabilities: string[];
  /** Receives the phrase that is blocked now. */
  onAdded: (phrase: string) => void;
  onError: (msg: string) => void;
}) {
  const uid = React.useId();
  const [substring, setSubstring] = React.useState("");
  const [scope, setScope] = React.useState(""); // "" = all capabilities
  const [submitting, setSubmitting] = React.useState(false);

  const valid = policyDenyRuleValid(substring);

  async function add() {
    if (!valid) return;
    const rule = policyDenyRuleSpec(scope, substring);
    setSubmitting(true);
    try {
      await postAction("/api/edict/deny_add", { rule });
      onAdded(substring.trim());
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-block">
      <Field id={`${uid}-phrase`} label="Phrase to block" description="An action with this text in its input is refused.">
        <Input
          value={substring}
          onChange={(e) => setSubstring(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
          placeholder="git push --force"
          className="font-mono"
        />
      </Field>

      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Where</span>
        <div role="group" aria-label="Where to block it" className={CHIP_BOX}>
          <button type="button" aria-pressed={scope === ""} onClick={() => setScope("")} className={chipClass(scope === "")}>
            In everything they do
          </button>
          {capabilities.map((c) => (
            <button key={c} type="button" aria-pressed={scope === c} onClick={() => setScope(c)} title={c} className={chipClass(scope === c)}>
              {policyCapabilityTitle(c)}
            </button>
          ))}
        </div>
      </div>

      <Button variant="primary" className="justify-self-end" onClick={() => void add()} disabled={!valid || submitting}>
        {submitting && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Block it
      </Button>
    </div>
  );
}

export function PolicyDenyDialog({
  open,
  onOpenChange,
  capabilities,
  onAdded,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: string[];
  /** Receives the phrase that is blocked now. */
  onAdded: (phrase: string) => void;
  onError: (msg: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Block a phrase</DialogTitle>
            <DialogDescription>It is refused whatever else is allowed. You can remove it again.</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <DenyAddForm capabilities={capabilities} onAdded={onAdded} onError={onError} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Asks the policy what it would answer. It changes nothing (`eng.Decide` only reads). */
export function PolicyTestForm({ capabilities }: { capabilities: string[] }) {
  const uid = React.useId();
  const [capability, setCapability] = React.useState(capabilities[0] ?? "");
  const [input, setInput] = React.useState("");
  const [result, setResult] = React.useState<PolicyDecision | null>(null);
  const [running, setRunning] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  // Keep the picker valid if the capability list arrives/changes after mount.
  React.useEffect(() => {
    if (!capability && capabilities[0]) setCapability(capabilities[0]);
  }, [capabilities, capability]);

  async function run() {
    if (!capability) return;
    setRunning(true);
    try {
      const d = await getJSON("/api/edict/test", { capability, input });
      setResult(d);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
      setResult(null);
    } finally {
      setRunning(false);
    }
  }

  const outcome = result ? policyDecisionOutcome(result) : null;

  return (
    <div className="grid gap-block">
      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">What an agent wants to do</span>
        <div role="group" aria-label="What an agent wants to do" className={CHIP_BOX}>
          {capabilities.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={capability === c}
              onClick={() => {
                setCapability(c);
                setResult(null);
              }}
              title={c}
              className={chipClass(capability === c)}
            >
              {policyCapabilityTitle(c)}
            </button>
          ))}
        </div>
      </div>

      <Field
        id={`${uid}-input`}
        label="With this input"
        description="For example the command it would run. Leave it empty to ask about the action alone."
      >
        <Input
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setResult(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") void run();
          }}
          placeholder="rm -rf build"
          className="font-mono"
        />
      </Field>

      <Button variant="primary" className="justify-self-end" onClick={() => void run()} disabled={!capability || running}>
        {running && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Check
      </Button>

      <div aria-live="polite" className="empty:hidden">
        {err && <p className="text-sm text-status-bad">{err}</p>}
        {outcome && result && (
          <div className="flex flex-wrap items-center gap-field-gap text-sm text-ink-secondary">
            <Badge tone={outcome.tone}>{outcome.label}</Badge>
            <span className="min-w-0 break-words">
              {result.hard_denied && result.hard_deny_rule
                ? `By the blocked phrase ${result.hard_deny_rule}`
                : policyReason(result.reason) || (result.level ? policyLevelLabel(result.level) : "")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function PolicyTestDialog({
  open,
  onOpenChange,
  capabilities,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  capabilities: string[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Would this be allowed?</DialogTitle>
            <DialogDescription>AGEZT answers as it would answer an agent. Nothing is run.</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <PolicyTestForm capabilities={capabilities} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Asks the filter that guards what leaves AGEZT whether it would remove something from a
 * text. The text goes in the body of the request and never in an address, so it reaches no
 * access log; the answer holds the filtered text and the kinds it found, not the secret.
 */
export function RedactionCheckForm() {
  const uid = React.useId();
  const [text, setText] = React.useState("");
  const [result, setResult] = React.useState<PolicyRedaction | null>(null);
  const [running, setRunning] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  async function run() {
    if (!text.trim()) return;
    setRunning(true);
    try {
      setResult(await postJSON("/api/redact/test", { text }));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
      setResult(null);
    } finally {
      setRunning(false);
    }
  }

  const outcome = result ? policyRedactOutcome(result) : null;

  return (
    <div className="grid gap-block">
      <Field id={`${uid}-text`} label="Text to check">
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setResult(null);
          }}
          placeholder="Paste a message or a line of a log"
          rows={4}
          className="w-full resize-y rounded-control border border-line-control bg-surface-raised p-inline font-mono text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
        />
      </Field>
      <Button variant="primary" className="justify-self-end" onClick={() => void run()} disabled={!text.trim() || running}>
        {running && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Check
      </Button>

      <div aria-live="polite" className="grid gap-field-gap empty:hidden">
        {err && <p className="text-sm text-status-bad">{err}</p>}
        {result && outcome && (
          <>
            <div className="flex flex-wrap items-center gap-field-gap text-sm text-ink-secondary">
              <Badge tone={outcome.tone}>{outcome.label}</Badge>
              {[
                ...(result.categories ?? []).map((c) => c.replace(/_/g, " ")),
                ...(result.literal_hit ? ["one of your saved secrets"] : []),
              ].join(", ")}
            </div>
            {result.would_redact && (
              <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-surface-sunken p-inline font-mono text-xs text-ink-secondary">
                {result.redacted}
              </pre>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function PolicyRedactDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Would this secret be removed?</DialogTitle>
            <DialogDescription>
              AGEZT takes keys and passwords out of a text before it leaves. See what it would take out of yours.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <RedactionCheckForm />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
