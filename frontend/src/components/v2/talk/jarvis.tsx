// Jarvis: somebody is here. A face, what it is doing now, and the things it can be asked
// with one press. The long conversation is Chat's; the numbers are Home's.
//
// What could not be read is said. "No agents yet" is only for a list that came back empty.
import { getJSON } from "@/app/api";
import { fmtWhen } from "@/app/utils";
import { Face } from "@/components/Face";
import { Badge, Button } from "@/components/ui/v2/button";
import { Page, Section } from "@/components/ui/v2/page";
import { outcome } from "@/components/v2/home/day";
import { usePolled } from "@/components/v2/observe/poll";
import { openAgent } from "@/lib/agentnav";
import { useChat } from "@/lib/chatStore";
import { humanizeIntent } from "@/lib/intent";
import { goToView } from "@/lib/nav";
import { openRun } from "@/lib/runnav";
import { useAskAfresh } from "./ask";
import { HOUSE_FACE, useAgentNames } from "./names";

const ASKS = [
  "Summarize what changed in the last 6 hours",
  "What is blocking the work that runs now?",
  "Look at the run that takes longest and tell me why",
  "Draft a stand-up note from today's events",
];

const RUNS = 5;
/** Read further back than is shown, so that long work is still counted as running. */
const RUNS_READ = 50;
const CREW = 12;

/** What it says about itself, from what is known. */
function presence(running: number | null): string {
  if (running === null) return "I am here.";
  if (running === 0) return "I am here, and nothing is running.";
  return running === 1 ? "I am here. One thing is running." : `I am here. ${running} things are running.`;
}

export function JarvisV2() {
  const chat = useChat();
  const ask = useAskAfresh();
  const nameOf = useAgentNames();
  const agents = usePolled("agents", () => getJSON("/api/agents", {}), 30_000);
  const runs = usePolled("recent-runs", () => getJSON("/api/runs", { limit: String(RUNS_READ) }), 10_000);
  const voice = usePolled("voice-status", () => getJSON("/api/voice/status"), 60_000);

  const recent = runs.data?.runs ?? [];
  const running = recent.filter((r) => outcome(r.status) === "running").length;
  const crew = agents.data?.profiles ?? [];
  const hears = !!voice.data?.stt?.configured;
  const speaks = !!voice.data?.tts?.configured;

  return (
    <Page title="Jarvis" className="gap-section">
      <section aria-label="Now" className="flex flex-col gap-gutter sm:flex-row sm:items-center">
        <Face slug={HOUSE_FACE} mood={running > 0 || chat.busy ? "working" : "idle"} size={136} />
        <div className="min-w-0">
          <p className="max-w-xl text-balance font-display text-2xl font-semibold tracking-tight text-ink-primary">
            {presence(runs.data ? running : null)}
          </p>
          <p className="mt-field-gap text-base text-ink-muted">What shall we do?</p>
          <div className="mt-block flex flex-wrap gap-field-gap">
            <Button
              variant="primary"
              onClick={() => {
                chat.newChat();
                goToView("chat");
              }}
            >
              Open chat
            </Button>
            {hears && <Button onClick={() => goToView("voice")}>Talk by voice</Button>}
          </div>
        </div>
      </section>

      <Section title="Ask me to">
        <ul className="-mx-row-gap grid sm:grid-cols-2 sm:gap-x-section">
          {ASKS.map((text) => (
            <li key={text}>
              <button
                type="button"
                onClick={() => ask(text)}
                className="w-full rounded-lg px-row-gap py-field-gap text-left text-base text-accent outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring"
              >
                {text}
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <div className="grid gap-section lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Section
          title="Lately"
          aside={
            <a href="#runs" className="font-medium text-accent hover:underline">
              All runs
            </a>
          }
        >
          {runs.error && <Unread what="the runs" stale={!!runs.data} onRetry={runs.reload} />}
          {runs.data && recent.length === 0 && (
            <p className="text-sm text-ink-muted">Nothing yet. Ask for something above, and it shows up here.</p>
          )}
          <ul className="divide-y divide-line-subtle">
            {recent.slice(0, RUNS).map((r) => {
              const o = outcome(r.status);
              return (
                <li key={r.correlation_id}>
                  <button
                    type="button"
                    onClick={() => openRun(r.correlation_id)}
                    className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    <Face
                      slug={r.agent || HOUSE_FACE}
                      mood={o === "running" ? "working" : o === "failed" ? "trouble" : "idle"}
                      size={32}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm font-medium text-ink-primary">{humanizeIntent(r.intent) || "Untitled work"}</span>
                      <span className="block text-xs text-ink-muted">
                        {[nameOf(r.agent), fmtWhen(r.started_unix_ms)].filter(Boolean).join(", ")}
                      </span>
                    </span>
                    {o !== "done" && (
                      <Badge tone={o === "failed" ? "bad" : o === "running" ? "accent" : "neutral"}>
                        {o === "failed" ? "Failed" : o === "running" ? "Running" : "Stopped"}
                      </Badge>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section
          title="Who can help"
          aside={
            <a href="#agents" className="font-medium text-accent hover:underline">
              All agents
            </a>
          }
        >
          {agents.error && <Unread what="the agents" stale={!!agents.data} onRetry={agents.reload} />}
          {agents.data && crew.length === 0 && (
            <p className="text-sm text-ink-muted">
              Nobody yet. Under Agents you can make one that does a job for you.
            </p>
          )}
          <ul className="-mx-2">
            {crew.slice(0, CREW).map((a) => (
              <li key={a.slug}>
                <button
                  type="button"
                  onClick={() => openAgent(a.slug)}
                  className="flex w-full items-center gap-inline rounded-lg px-2 py-field-gap text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <Face slug={a.slug} mood={a.enabled ? "idle" : "asleep"} size={28} />
                  <span className="min-w-0 flex-1 truncate text-sm text-ink-primary">{a.name || a.slug}</span>
                  {!a.enabled && <Badge>{a.status?.operational_label || "Paused"}</Badge>}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      {voice.data && !(hears && speaks) && (
        <Section title="Voice needs setup">
          <p className="max-w-prose text-sm text-ink-muted">
            {hears
              ? "I can hear you. To answer aloud in a natural voice I need a speech provider."
              : speaks
                ? "I can speak. To hear you I need a provider that turns speech into text."
                : "To hear you and to answer aloud I need a speech provider. Until then we write."}
          </p>
          <Button onClick={() => goToView("voice")} className="w-fit">
            Set up voice
          </Button>
        </Section>
      )}
      {voice.error && !voice.data && <Unread what="whether voice is ready" stale={false} onRetry={voice.reload} />}
    </Page>
  );
}

function Unread({ what, stale, onRetry }: { what: string; stale: boolean; onRetry: () => void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-field-gap text-sm text-status-bad">
      Could not read {what}.{stale && " What you see is from the last time it worked."}
      <Button size="sm" onClick={onRetry}>
        Try again
      </Button>
    </p>
  );
}
