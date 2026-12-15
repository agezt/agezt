// V2 Research — the first Thinking Partner.
//
// WHY THIS EXISTS
//
// Research is a single-shot planner: the operator asks a question, the daemon
// drafts sub-questions, gathers sources and verifies its claims before it
// answers. The legacy page already did that, but it was built on the legacy
// primitive layer (a native `<textarea>`, a native checkbox, the legacy
// `Button`), so a V2 surface could not reuse it, and it had no V2 page
// scaffold or state primitives.
//
// This is the same contract on the V2 layer:
//
//   - the question, the three counts and the verify toggle sit in one `Form`,
//     each control wired through a `Field` (or a labelled Radix `Checkbox`);
//   - the counts clamp through the shared `boundedCount`, so typing a partial
//     number does not snap the field;
//   - the answer is drawn by the shared section card: the answer text, the
//     sub-questions, the sources, the verified claims (green for supported,
//     amber otherwise) and the transcript disclosure;
//   - the sidebar keeps the last eight questions for a one-click replay;
//   - the states are the V2 `LoadingState` / `EmptyState`, and a failed POST is
//     the same toast the legacy page raised.
//
// The rules and the response view moved UP to `lib/knowledge.ts` (R2) and the
// legacy page reads the same copy.
import * as React from "react";
import { BookOpen, ChevronDown, ChevronRight, FileText, Sparkles } from "lucide-react";
import { postJSON } from "@/app/api";
import { cn, fmtTime } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Checkbox, Label } from "@/components/ui/v2/controls";
import { Field, Form } from "@/components/ui/v2/field";
import { EmptyState, LoadingState, Page } from "@/components/ui/v2/page";
import {
  DEFAULT_RESEARCH_RESULT,
  RESEARCH_CLAIMS,
  RESEARCH_DEFAULTS,
  RESEARCH_HISTORY_SIZE,
  RESEARCH_SOURCES,
  RESEARCH_SUB_QUESTIONS,
  boundedCount,
  researchHasResult,
  type ResearchResult,
} from "@/lib/knowledge";

/** One past question the sidebar can replay. */
interface PastQuestion {
  q: string;
  at: number;
  result: ResearchResult;
}

export function ResearchV2() {
  const ui = useUI();
  const [question, setQuestion] = React.useState("");
  const [maxSub, setMaxSub] = React.useState<number>(RESEARCH_DEFAULTS.subQuestions);
  const [maxSources, setMaxSources] = React.useState<number>(RESEARCH_DEFAULTS.sources);
  const [verify, setVerify] = React.useState(true);
  const [maxClaims, setMaxClaims] = React.useState<number>(RESEARCH_DEFAULTS.claims);
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<ResearchResult>(DEFAULT_RESEARCH_RESULT);
  const [history, setHistory] = React.useState<PastQuestion[]>([]);

  async function ask() {
    const q = question.trim();
    if (!q) return;
    setBusy(true);
    try {
      const r = await postJSON("/api/research/ask", {
        question: q,
        max_sub_questions: maxSub,
        max_sources: maxSources,
        verify,
        max_verify_claims: maxClaims,
      });
      setResult(r || DEFAULT_RESEARCH_RESULT);
      setHistory((h) =>
        [{ q, at: Date.now(), result: r || DEFAULT_RESEARCH_RESULT }, ...h].slice(
          0,
          RESEARCH_HISTORY_SIZE,
        ),
      );
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page
      icon={Sparkles}
      title="Research"
      description="Ask a question. The daemon drafts sub-questions, gathers sources, and verifies its claims before answering."
      width="wide"
      actions={<Badge tone="accent">Thinking partner</Badge>}
    >
      <div className="flex flex-col gap-block px-gutter pb-section lg:flex-row">
        <aside className="flex w-full shrink-0 flex-col gap-block lg:w-64">
          <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
            <h2 className="text-sm font-semibold text-ink-primary">Recent questions</h2>
            {history.length === 0 ? (
              <p className="mt-field-gap text-xs text-ink-muted">
                Once you ask, the last eight questions land here for quick replay.
              </p>
            ) : (
              <ul className="mt-field-gap flex flex-col gap-field-gap">
                {history.map((h, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuestion(h.q);
                        setResult(h.result);
                      }}
                      className="w-full rounded-control bg-surface-sunken px-row-gap py-field-gap text-left text-xs text-ink-primary transition-colors hover:bg-accent/10 outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                    >
                      <span className="block truncate">{h.q}</span>
                      <span className="mt-0.5 block text-[10px] text-ink-muted">{fmtTime(h.at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-block">
          <section className="rounded-control border border-line-subtle bg-surface-raised p-section">
            <Form onSubmit={ask} className="flex flex-col gap-block">
              <Field id="research-question" label="Question">
                <textarea
                  id="research-question"
                  className="h-28 w-full resize-y rounded-control border border-line-default bg-surface-sunken p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
                  placeholder="e.g. What's the safest way to migrate the agent roster to the new key store?"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
              </Field>

              <div className="grid gap-field-gap sm:grid-cols-4">
                <NumberField
                  id="research-sub-questions"
                  label="Sub-questions"
                  value={maxSub}
                  onChange={setMaxSub}
                  min={RESEARCH_SUB_QUESTIONS.min}
                  max={RESEARCH_SUB_QUESTIONS.max}
                />
                <NumberField
                  id="research-sources"
                  label="Sources"
                  value={maxSources}
                  onChange={setMaxSources}
                  min={RESEARCH_SOURCES.min}
                  max={RESEARCH_SOURCES.max}
                />
                <NumberField
                  id="research-claims"
                  label="Claims to verify"
                  value={maxClaims}
                  onChange={setMaxClaims}
                  min={RESEARCH_CLAIMS.min}
                  max={RESEARCH_CLAIMS.max}
                />
                <div className="flex items-end">
                  <div className="flex h-control items-center gap-field-gap rounded-control border border-line-default bg-surface-sunken px-inline">
                    <Checkbox
                      id="research-verify"
                      checked={verify}
                      onCheckedChange={(checked) => setVerify(checked === true)}
                    />
                    <Label htmlFor="research-verify">Verify claims</Label>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-row-gap">
                <Button type="submit" variant="primary" disabled={busy || !question.trim()}>
                  {busy ? "Researching…" : "Ask Research"}
                </Button>
              </div>
            </Form>
          </section>

          <Result result={result} busy={busy} />
        </div>
      </div>
    </Page>
  );
}

/** One bounded count the planner accepts. */
function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  max,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
}) {
  return (
    <Field id={id} label={label}>
      <input
        id={id}
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(boundedCount(e.target.value, value, min, max))}
        className="h-control w-full rounded-control border border-line-default bg-surface-sunken px-row-gap text-sm text-ink-primary outline-none focus-visible:border-accent"
      />
    </Field>
  );
}

/** The answer — one moment of three states, then four sections. */
function Result({ result, busy }: { result: ResearchResult; busy: boolean }) {
  if (busy) {
    return <LoadingState label="answer" />;
  }

  const subQuestions = result.sub_questions || [];
  const sources = result.sources || [];
  const claims = result.claims || [];

  if (!researchHasResult(result)) {
    return (
      <EmptyState
        icon={Sparkles}
        title="No answer yet"
        description="Ask a question to see sub-questions, sources, and verified claims."
      />
    );
  }

  return (
    <div className="flex flex-col gap-block">
      {result.markdown && (
        <section className="rounded-control border border-line-subtle bg-surface-raised p-section">
          <h2 className="text-sm font-semibold text-ink-primary">Answer</h2>
          <p className="mt-field-gap whitespace-pre-wrap text-sm leading-relaxed text-ink-primary">
            {result.markdown}
          </p>
        </section>
      )}

      {subQuestions.length > 0 && (
        <AnswerSection icon={BookOpen} title="Sub-questions">
          <ul className="flex flex-col gap-field-gap">
            {subQuestions.map((sq, i) => (
              <li
                key={i}
                className="rounded-control border border-line-subtle bg-surface-sunken px-inline py-row-gap text-sm text-ink-primary"
              >
                <p className="font-medium">{sq}</p>
              </li>
            ))}
          </ul>
        </AnswerSection>
      )}

      {sources.length > 0 && (
        <AnswerSection icon={FileText} title={`Sources (${sources.length})`}>
          <ul className="grid gap-field-gap sm:grid-cols-2">
            {sources.map((s, i) => (
              <li
                key={s.id || i}
                className="rounded-control border border-line-subtle bg-surface-sunken px-inline py-row-gap text-xs transition-colors hover:border-accent/60"
              >
                <p className="line-clamp-2 font-medium text-ink-primary">
                  {s.title || s.url || `Source ${i + 1}`}
                </p>
                {s.url && <p className="mt-1 truncate text-[10px] text-ink-muted">{s.url}</p>}
                {s.hash && (
                  <p className="mt-1 truncate font-mono text-[10px] text-ink-muted">{s.hash}</p>
                )}
              </li>
            ))}
          </ul>
        </AnswerSection>
      )}

      {claims.length > 0 && (
        <AnswerSection icon={Sparkles} title={`Verified claims (${claims.length})`}>
          <ul className="flex flex-col gap-field-gap">
            {claims.map((c, i) => {
              const supported = c.verdict === "supported";
              return (
                <li
                  key={i}
                  className={cn(
                    "flex items-start gap-field-gap rounded-control border px-inline py-row-gap text-xs text-ink-primary",
                    supported
                      ? "border-status-good/30 bg-status-good/5"
                      : "border-status-warn/30 bg-status-warn/5",
                  )}
                >
                  {supported ? (
                    <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-status-good" />
                  ) : (
                    <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-status-warn" />
                  )}
                  <span className="flex-1">{c.text}</span>
                  {c.source_ids && c.source_ids.length > 0 && (
                    <span className="text-[10px] uppercase tracking-wide text-ink-muted">
                      {c.source_ids.length} source{c.source_ids.length === 1 ? "" : "s"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </AnswerSection>
      )}

      {result.notes && result.notes.length > 0 && <TranscriptView lines={result.notes} />}
    </div>
  );
}

/** One titled card of the answer. */
function AnswerSection({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-section">
      <h2 className="flex items-center gap-field-gap text-sm font-semibold text-ink-primary">
        <Icon className="size-4 text-accent" />
        {title}
      </h2>
      <div className="mt-field-gap">{children}</div>
    </section>
  );
}

/** The planner's own notes — a disclosure so they never bury the answer. */
function TranscriptView({ lines }: { lines: string[] }) {
  const [open, setOpen] = React.useState(false);
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-inline">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-field-gap text-left text-xs font-medium text-ink-muted transition-colors hover:text-ink-primary outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        Transcript ({lines.length})
      </button>
      {open && (
        <pre className="mt-field-gap max-h-48 overflow-auto rounded-control bg-surface-sunken p-row-gap text-[10px] leading-relaxed text-ink-secondary">
          {lines.join("\n")}
        </pre>
      )}
    </section>
  );
}
