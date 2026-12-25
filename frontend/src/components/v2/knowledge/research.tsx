// Research: one question, one careful answer.
//
// With no answer yet the page is the question box. Once there is one, the answer and
// its sources are the page and the box moves under them. A question that fails keeps
// the text in the box and says why.
import * as React from "react";
import { postJSON } from "@/app/api";
import { fmtClock } from "@/app/utils";
import { Markdown } from "@/components/Markdown";
import { Badge, Button } from "@/components/ui/v2/button";
import { Checkbox, Label } from "@/components/ui/v2/controls";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { Field, Form } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { EmptyState, ErrorState, LoadingState, Page, Section } from "@/components/ui/v2/page";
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
import { count } from "./words";

interface Asked {
  q: string;
  at: number;
  result: ResearchResult;
}

export function ResearchV2() {
  const [question, setQuestion] = React.useState("");
  const [maxSub, setMaxSub] = React.useState<number>(RESEARCH_DEFAULTS.subQuestions);
  const [maxSources, setMaxSources] = React.useState<number>(RESEARCH_DEFAULTS.sources);
  const [verify, setVerify] = React.useState(true);
  const [maxClaims, setMaxClaims] = React.useState<number>(RESEARCH_DEFAULTS.claims);
  const [asking, setAsking] = React.useState("");
  const [failed, setFailed] = React.useState("");
  const [shown, setShown] = React.useState<Asked | null>(null);
  const [history, setHistory] = React.useState<Asked[]>([]);
  const busy = asking !== "";

  async function ask() {
    const q = question.trim();
    if (!q || busy) return;
    setAsking(q);
    setFailed("");
    try {
      const r = await postJSON("/api/research/ask", {
        question: q,
        max_sub_questions: maxSub,
        max_sources: maxSources,
        verify,
        max_verify_claims: maxClaims,
      });
      const asked = { q, at: Date.now(), result: r || DEFAULT_RESEARCH_RESULT };
      setShown(asked);
      setHistory((h) => [asked, ...h].slice(0, RESEARCH_HISTORY_SIZE));
    } catch (e) {
      setFailed((e as Error).message);
    } finally {
      setAsking("");
    }
  }

  const box = (
    <Form onSubmit={ask} className="flex w-full max-w-3xl flex-col gap-field-gap">
      <div className="flex flex-col rounded-2xl border border-line-control bg-surface-raised p-field-gap shadow-e1 focus-within:ring-2 focus-within:ring-focus-ring">
        <label htmlFor="research-question" className="sr-only">
          Question
        </label>
        <textarea
          id="research-question"
          rows={3}
          className="w-full resize-y bg-transparent p-inline text-base text-ink-primary outline-none placeholder:text-ink-muted"
          placeholder="What is the best way to get from Istanbul to Lisbon in January?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={busy || !question.trim()}>
            {busy ? "Researching…" : "Research it"}
          </Button>
        </div>
      </div>
      <Disclosure summary="Options">
        <div className="grid gap-block px-field-gap pb-field-gap sm:grid-cols-3">
          <NumberField
            id="research-sub-questions"
            label="Smaller questions"
            hint="How many parts to split it into."
            value={maxSub}
            onChange={setMaxSub}
            bounds={RESEARCH_SUB_QUESTIONS}
          />
          <NumberField
            id="research-sources"
            label="Sources"
            hint="How many pages to read at most."
            value={maxSources}
            onChange={setMaxSources}
            bounds={RESEARCH_SOURCES}
          />
          <NumberField
            id="research-claims"
            label="Statements to check"
            hint="Read again against the sources."
            value={maxClaims}
            onChange={setMaxClaims}
            bounds={RESEARCH_CLAIMS}
          />
          <div className="flex items-center gap-field-gap sm:col-span-3">
            <Checkbox id="research-verify" checked={verify} onCheckedChange={(on) => setVerify(on === true)} />
            <Label htmlFor="research-verify">Check the answer before showing it</Label>
          </div>
        </div>
      </Disclosure>
    </Form>
  );

  const past = history.filter((h) => h !== shown);

  return (
    <Page
      title="Research"
      description="Ask something that takes reading. You get one answer, with the pages it came from."
      className="gap-section"
    >
      {!shown && box}

      {failed && <ErrorState title="The question could not be answered" message={failed} onRetry={() => void ask()} className="max-w-3xl" />}

      {busy ? (
        <div className="max-w-3xl">
          <h2 className="text-xl font-semibold text-ink-primary">{asking}</h2>
          <LoadingState label="answer" className="h-auto min-h-40 justify-start" />
          <p className="text-sm text-ink-muted">It reads several pages first, so this can take a few minutes.</p>
        </div>
      ) : (
        shown && <Answer asked={shown} />
      )}

      {shown && (
        <Section title="Ask again, or something else">{box}</Section>
      )}

      {past.length > 0 && (
        <Section title="Asked before" note="The last eight questions, kept while this page is open.">
          <ul className="max-w-3xl divide-y divide-line-subtle">
            {past.map((h) => (
              <li key={h.at + h.q}>
                <button
                  type="button"
                  onClick={() => {
                    setQuestion(h.q);
                    setShown(h);
                    setFailed("");
                  }}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-baseline justify-between gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <span className="line-clamp-2 min-w-0 text-sm text-ink-primary">{h.q}</span>
                  <span className="shrink-0 text-xs text-ink-muted">{fmtClock(h.at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Page>
  );
}

function NumberField({
  id,
  label,
  hint,
  value,
  onChange,
  bounds,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  onChange: (n: number) => void;
  bounds: { min: number; max: number };
}) {
  return (
    <Field id={id} label={label} description={hint}>
      <Input
        type="number"
        value={value}
        min={bounds.min}
        max={bounds.max}
        onChange={(e) => onChange(boundedCount(e.target.value, value, bounds.min, bounds.max))}
      />
    </Field>
  );
}

/** The answer cites its sources as [S1]; here each mark opens the page it stands for. */
function withLinks(markdown: string, sources: NonNullable<ResearchResult["sources"]>): string {
  return markdown.replace(/\](?=\[S\d+\])/g, "] ").replace(/\[(S\d+)\](?!\()/g, (mark, id: string) => {
    const url = sources.find((s) => s.id === id)?.url;
    return url ? `${mark}(${url.replace(/\(/g, "%28").replace(/\)/g, "%29")})` : mark;
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function Answer({ asked: { q, result } }: { asked: Asked }) {
  const parts = result.sub_questions || [];
  const sources = result.sources || [];
  const claims = result.claims || [];
  const notes = result.notes || [];

  if (!researchHasResult(result)) {
    return (
      <EmptyState
        title="No answer came back"
        description={`Nothing was found for “${q}”. Try other words, or allow more sources under Options.`}
        className="max-w-3xl"
      />
    );
  }

  return (
    <article className="grid gap-section lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]" aria-label="Answer">
      <div className="flex min-w-0 flex-col gap-block">
        <h2 className="text-xl font-semibold text-ink-primary">{q}</h2>
        {result.markdown ? (
          <Markdown source={withLinks(result.markdown, sources)} className="max-w-prose break-words text-base text-ink-primary" />
        ) : (
          <p className="text-sm text-ink-muted">Pages were found, but no answer was written from them.</p>
        )}

        {claims.length > 0 && (
          <Section
            title="Checked statements"
            className="mt-block"
            note={`${claims.filter((c) => c.verdict === "supported").length} of ${claims.length} held up against the sources.`}
          >
            <ul className="divide-y divide-line-subtle">
              {claims.map((c, i) => (
                <li key={i} className="flex flex-wrap items-start justify-between gap-x-inline gap-y-1 py-inline">
                  <div className="min-w-0 flex-1 basis-60 text-sm">
                    <p className="text-ink-primary">{c.text}</p>
                    <p className="text-xs text-ink-muted">
                      {c.source_ids && c.source_ids.length > 0
                        ? `Checked against ${c.source_ids.join(", ")}`
                        : "Names no source"}
                      {c.note && `. ${c.note}`}
                    </p>
                  </div>
                  {c.verdict !== "supported" && (
                    <Badge tone={c.verdict === "refuted" ? "bad" : "warn"}>
                      {c.verdict === "refuted" ? "The sources disagree" : "Not certain"}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        {(parts.length > 0 || notes.length > 0) && (
          <Disclosure summary="How it got there" className="mt-field-gap">
            <div className="flex flex-col gap-block px-field-gap py-field-gap text-sm">
              {parts.length > 0 && (
                <div>
                  <h3 className="font-semibold text-ink-primary">It split the question into</h3>
                  <ul className="mt-field-gap list-disc space-y-1 pl-5 text-ink-secondary">
                    {parts.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}
              {notes.length > 0 && (
                <div>
                  <h3 className="font-semibold text-ink-primary">Its own remarks</h3>
                  <ul className="mt-field-gap list-disc space-y-1 pl-5 text-ink-secondary">
                    {notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Disclosure>
        )}
      </div>

      {sources.length > 0 && (
        <Section title="Sources" aside={count(sources.length, "page")}>
          <ol className="flex flex-col gap-inline">
            {sources.map((s, i) => {
              const name = s.title || (s.url ? hostOf(s.url) : `Source ${i + 1}`);
              return (
                <li key={s.id || i} className="flex gap-inline text-sm">
                  <span className="w-7 shrink-0 tabular-nums text-ink-muted">{s.id || i + 1}</span>
                  <div className="min-w-0">
                    {s.url && /^https?:/i.test(s.url) ? (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="line-clamp-2 break-words font-medium text-ink-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring"
                      >
                        {name}
                      </a>
                    ) : (
                      <span className="line-clamp-2 break-words font-medium text-ink-primary">{name}</span>
                    )}
                    <p className="truncate text-xs text-ink-muted" title={[s.url, s.hash].filter(Boolean).join("\n")}>
                      {s.url ? (s.title ? hostOf(s.url) : s.url) : s.hash}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Section>
      )}
    </article>
  );
}
