// V2 policy dialogs — the five policy forms, written once, opened by both surfaces.
//
// WHY THIS EXISTS
//
// The legacy Policy page carried FIVE modals behind ONE hand-rolled
// `PolicyModal` (a div with `role="dialog"`, its own Escape listener and its
// own backdrop click): the ask mode, a capability's trust level, a new
// hard-deny rule, a dry-run decision and the redaction probe. That one div was
// the file's whole entry on the `ds.v2` hand-rolled-dialog ledger.
//
// So the modals move here, onto Radix Dialog — focus trap, Escape, scroll
// lock, focus restore and `aria-modal`, done once instead of by hand:
//
//   - the two FIXED enumerations (the three ask modes, the five trust levels)
//     are Radix ToggleGroups: real radiogroups, one tab stop, arrow keys;
//   - the two DYNAMIC name lists (which capability a rule is scoped to, which
//     capability a dry run probes) stay a chip grid of `aria-pressed` buttons.
//     That is not a preference — it is the contract the legacy tests pin
//     (`within(getByLabelText("Test capability")).getByRole("button", {name})`
//     reads `aria-pressed`), and a Radix single-select ToggleGroup renders
//     `role="radio"` with `aria-checked` and no `aria-pressed` at all.
//
// ONE IMPLEMENTATION, TWO SURFACES
//
// The legacy console page and the V2 Policy surface both render THESE forms and
// THESE dialogs. The legacy page is not deleted in this slice — the legacy
// console still has its own Policy row — but its forms are these components, so
// the two surfaces cannot drift and there is no second copy of the rule that
// builds a deny spec or folds a decision into a verdict anywhere in the tree.
//
// WHAT DID NOT CHANGE
//
// The daemon arguments, the endpoints, the trimming of the deny substring, the
// refusal to probe an empty redaction text, and the accessible names the legacy
// tests read (`Deny rule substring`, `Test capability`, `Test input`,
// `Redaction test text`, `Deny rule capability scope`).
import * as React from "react";
import { EyeOff, FlaskConical, Plus, RefreshCw } from "lucide-react";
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
import {
  POLICY_LEVELS,
  POLICY_MODES,
  policyDecisionOutcome,
  policyDenyRuleSpec,
  policyDenyRuleValid,
  policyLevelLabel,
  policyLevelShort,
  policyLevelTone,
  policyModeLabel,
  policyModeTone,
  policyRedactOutcome,
  type PolicyDecision,
  type PolicyRedaction,
} from "@/lib/policy";

/** The chip a dynamic name list draws — pressed or not. */
function chipClass(on: boolean): string {
  return cn(
    "rounded-control border px-row-gap py-1 text-xs transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
    on
      ? "border-accent bg-accent/15 text-accent"
      : "border-line-default bg-surface-raised text-ink-muted hover:text-ink-primary",
  );
}

/** The scroll-safe box a chip grid lives in. */
const CHIP_BOX =
  "flex max-h-32 flex-wrap gap-field-gap overflow-auto rounded-control border border-line-subtle bg-surface-sunken p-field-gap";

/** The monospace control the three single-line fields share. */
const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap font-mono text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent";

// ───────────────────────────── Ask mode ─────────────────────────────

/**
 * The engine-wide ask mode.
 *
 * The caller owns the open state and closes the dialog itself after the write
 * lands, so a failed write can leave the dialog up with the error toasted
 * instead of vanishing under the operator.
 */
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
            <DialogTitle>Ask mode</DialogTitle>
            <DialogDescription>
              What the engine does when a capability asks for a human.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="grid gap-field-gap">
          <ToggleGroup
            type="single"
            value={current}
            onValueChange={(value) => value && onPick(value)}
            disabled={busy}
            aria-label="Ask mode"
            className="grid w-full gap-field-gap"
          >
            {POLICY_MODES.map((mode) => (
              <ToggleGroupItem
                key={mode}
                value={mode}
                className="h-control w-full justify-between border-line-default px-inline"
              >
                <span className="text-sm font-medium text-ink-primary">{mode}</span>
                <Badge tone={policyModeTone(mode)}>{policyModeLabel(mode)}</Badge>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── Trust level ───────────────────────────

/** One capability's trust level. The caller closes it after the write lands. */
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
            <DialogTitle>{capability}</DialogTitle>
            <DialogDescription>
              Grant or restrict what this capability may do — the change is live at runtime.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="grid gap-field-gap">
          <ToggleGroup
            type="single"
            value={level}
            onValueChange={(value) => value && onPick(value)}
            disabled={busy}
            aria-label={`Trust level for ${capability}`}
            className="grid w-full gap-field-gap"
          >
            {POLICY_LEVELS.map((l) => (
              <ToggleGroupItem
                key={l.value}
                value={l.value}
                className="h-control w-full justify-between border-line-default px-inline"
              >
                <Badge tone={policyLevelTone(l.value)} title={policyLevelLabel(l.value)}>
                  {l.value}
                </Badge>
                <span className="text-xs text-ink-muted">{policyLevelShort(l.value)}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────── Hard-deny rule ──────────────────────────

/**
 * Add a runtime hard-deny rule — the safety floor that blocks any tool call
 * whose input contains a substring, optionally scoped to one capability.
 * Adding a rule only ever TIGHTENS policy.
 *
 * The accessible names are the legacy contract: the scope box is
 * "Deny rule capability scope" and the text control is "Deny rule substring".
 */
export function DenyAddForm({
  capabilities,
  onAdded,
  onError,
}: {
  capabilities: string[];
  onAdded: (rule: string) => void;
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
      setSubstring("");
      setScope("");
      onAdded(rule);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-block">
      <div className="grid gap-field-gap">
        <span className="text-xs font-medium text-ink-primary">Scope</span>
        <div role="group" aria-label="Deny rule capability scope" className={CHIP_BOX}>
          <button type="button" aria-pressed={scope === ""} onClick={() => setScope("")} className={chipClass(scope === "")}>
            all capabilities
          </button>
          {capabilities.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={scope === c}
              onClick={() => setScope(c)}
              className={cn(chipClass(scope === c), "font-mono")}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <Field
        id={`${uid}-substring`}
        label="Deny rule substring"
        description="A tool input containing this text is refused outright, whatever its trust level."
      >
        <input
          value={substring}
          onChange={(e) => setSubstring(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
          }}
          placeholder="substring to block (e.g. rm -rf)"
          aria-label="Deny rule substring"
          className={INPUT_CLASS}
        />
      </Field>

      <div className="flex items-center justify-between gap-row-gap">
        <span className="min-w-0 truncate text-xs text-ink-muted">
          {scope || "all"} blocks “{substring.trim() || "substring"}”
        </span>
        <Button size="sm" onClick={() => void add()} disabled={!valid || submitting} title="Add deny rule">
          {submitting ? <RefreshCw className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add
        </Button>
      </div>
    </div>
  );
}

/** The deny-add form, as a dialog. */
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
  onAdded: (rule: string) => void;
  onError: (msg: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>Add hard-deny rule</DialogTitle>
            <DialogDescription>
              Blocks matching tool input outright. This only tightens policy — nothing is loosened.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <DenyAddForm capabilities={capabilities} onAdded={onAdded} onError={onError} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────── Dry-run test ───────────────────────────

/**
 * Dry-run a policy decision: pick a capability and an optional input, and the
 * edict engine reports whether the agent would be allowed, asked or denied —
 * and via which hard-deny rule.
 *
 * Read-only (`eng.Decide` mutates nothing), so it is the safe way to answer
 * "why is this blocked?" or to check a rule's effect before and after adding it.
 */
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
        <span className="flex items-center gap-field-gap text-xs font-medium text-ink-primary">
          <FlaskConical className="size-3 text-accent" /> Capability
        </span>
        <div role="group" aria-label="Test capability" className={CHIP_BOX}>
          {capabilities.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={capability === c}
              onClick={() => setCapability(c)}
              className={cn(chipClass(capability === c), "font-mono")}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <Field
        id={`${uid}-input`}
        label="Test input"
        description="The tool input to judge. Leave it empty to probe the capability alone."
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void run();
          }}
          placeholder="input to probe (e.g. rm -rf /)"
          aria-label="Test input"
          className={INPUT_CLASS}
        />
      </Field>

      <div className="flex items-center justify-between gap-row-gap">
        <span className="min-w-0 truncate text-xs text-ink-muted">
          {capability || "capability"} · dry-run only
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void run()}
          disabled={!capability || running}
          title="Dry-run this decision"
        >
          {running ? <RefreshCw className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />} Test
        </Button>
      </div>

      {err && <p className="text-xs text-status-bad">{err}</p>}
      {outcome && result && (
        <div className="flex flex-wrap items-center gap-field-gap rounded-control border border-line-subtle bg-surface-sunken px-inline py-field-gap text-xs">
          <Badge tone={outcome.tone}>{outcome.label}</Badge>
          {result.level && (
            <Badge tone={policyLevelTone(result.level)} title={policyLevelLabel(result.level)}>
              {result.level}
            </Badge>
          )}
          {result.hard_denied && result.hard_deny_rule && (
            <span className="text-ink-muted">
              rule <span className="font-mono text-ink-secondary">{result.hard_deny_rule}</span>
            </span>
          )}
          {result.reason && <span className="truncate text-ink-muted">{result.reason}</span>}
        </div>
      )}
    </div>
  );
}

/** The dry-run form, as a dialog. */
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
            <DialogTitle>Test policy decision</DialogTitle>
            <DialogDescription>
              A dry run — the engine answers and changes nothing.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <PolicyTestForm capabilities={capabilities} />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

// ──────────────────────── Redaction probe ──────────────────────────

/**
 * Dry-run the LIVE secret redactor: paste text and see whether the scrubber
 * that guards outbound content would redact it, and into which categories
 * (`api_key`, `jwt`, …) or as a configured secret literal.
 *
 * The probe text rides the POST BODY, never a URL, so the secret cannot land in
 * an access log; the response returns only the REDACTED form and the category
 * names, never the matched secret. Lets an operator confirm "my key won't leak."
 */
export function RedactionCheckForm({ compact = false }: { compact?: boolean } = {}) {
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
    <div className={compact ? "grid gap-block" : "rounded-control border border-line-subtle bg-surface-raised p-inline"}>
      {!compact && (
        <div className="mb-block flex items-center gap-row-gap">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent/10 text-accent">
            <EyeOff className="size-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink-primary">Secret redaction</h3>
            <p className="text-xs text-ink-muted">
              check what the scrubber catches before it leaves the daemon
            </p>
          </div>
        </div>
      )}

      <Field
        id={`${uid}-text`}
        label="Redaction test text"
        description="The probe text is sent in the request body (never a URL) and the response shows only the redacted form."
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste text to test — e.g. a log line or message that might carry a key…"
          aria-label="Redaction test text"
          rows={4}
          className="w-full resize-y rounded-control border border-line-default bg-surface-sunken p-row-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
        />
      </Field>

      <div className="mt-field-gap flex items-center justify-end gap-row-gap">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void run()}
          disabled={!text.trim() || running}
          title="Test redaction"
        >
          {running ? <RefreshCw className="size-3.5 animate-spin" /> : <EyeOff className="size-3.5" />} Check
        </Button>
      </div>

      {err && <p className="mt-field-gap text-xs text-status-bad">{err}</p>}
      {result && outcome && (
        <div className="mt-block grid gap-field-gap">
          <div className="flex flex-wrap items-center gap-field-gap text-xs">
            <Badge tone={outcome.tone}>{outcome.label}</Badge>
            {result.categories?.map((c) => (
              <span
                key={c}
                className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-xs text-accent"
              >
                {c}
              </span>
            ))}
            {result.literal_hit && (
              <span className="text-xs text-ink-muted">matched a configured secret literal</span>
            )}
          </div>
          {result.would_redact && (
            <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-control border border-line-subtle bg-surface-sunken p-inline font-mono text-[11px] text-ink-secondary">
              {result.redacted}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

/** The redaction probe, as a dialog. */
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
            <DialogTitle>Secret redaction probe</DialogTitle>
            <DialogDescription>
              Paste text and see what the scrubber would remove before it leaves the daemon.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <RedactionCheckForm compact />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
