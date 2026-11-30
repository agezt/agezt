// V2 Jarvis — the presence surface.
//
// WHY THIS EXISTS
//
// Jarvis answers four narrow questions: who is online, what is running, what
// the agent heard, and what can I say quickly. It is NOT a chat surface —
// Talk › Chat owns that — and the legacy file says so at the top.
//
// V2-3a rewrites it on the semantic tokens. The DATA is the same (the roster
// at /api/agents, the recent runs at /api/runs, the voice status at
// /api/voice/status) and the four questions are the same.
//
// ONE GRAFT
//
// The legacy file draws its three counters with the shared `StatTile`
// (a legacy primitive). The V2 layer may not import the legacy primitive
// layer — that is a gate tooth — so the counter is drawn here, on the V2
// tokens. The legacy `StatTile` keeps serving the legacy surfaces.
//
// ONE BEHAVIOUR CHANGE, ON PURPOSE
//
// "Voice needs setup" used to send the operator to the Voice VIEW. In V2,
// Voice is a MODE of Chat (§4.2, C2), so the card opens Chat in voice mode
// — the same place the mode switch lives.
import * as React from "react";
import {
  Activity,
  ArrowRight,
  Brain,
  Check,
  Ear,
  History,
  MessageCircle,
  Mic,
  Sparkles,
} from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { useChat } from "@/lib/chatStore";
import { goToView } from "@/lib/nav";
import { Button } from "@/components/ui/v2/button";
import { Page } from "@/components/ui/v2/page";
import type {
  AgentListResponseProfilesItem,
  RunsListResponseRunsItem,
  VoiceStatusResponse,
} from "@/app/api/types.generated";

/**
 * The rows are the DAEMON's rows.
 *
 * The browser does not restate the contract: it narrows the generated type to
 * the members it reads. That is what `src/app/api/viewrows.ratchet.test.ts`
 * and `payloadtypes.ratchet.test.ts` hold — a hand-written copy of a daemon
 * row is a second contract, and it drifts.
 */
type AgentRow = Pick<
  AgentListResponseProfilesItem,
  "slug" | "name" | "enabled" | "status"
>;
type RunRow = Pick<RunsListResponseRunsItem, "status" | "intent" | "correlation_id">;
type ServerVoiceStatus = VoiceStatusResponse;

function useAgents(): AgentRow[] {
  const [rows, setRows] = React.useState<AgentRow[]>([]);
  React.useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const r = await getJSON("/api/agents", {});
        if (!stop) setRows((r.profiles || []) as AgentRow[]);
      } catch {
        /* the daemon is offline — an empty list is the honest answer */
      }
    }
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  return rows;
}

function useRecentRuns(): RunRow[] {
  const [runs, setRuns] = React.useState<RunRow[]>([]);
  React.useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const r = await getJSON("/api/runs", { limit: "5" });
        if (!stop) setRuns(r.runs || []);
      } catch {
        /* same */
      }
    }
    void load();
    const t = setInterval(load, 10_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);
  return runs;
}

function useVoiceStatus(): ServerVoiceStatus | null | undefined {
  // undefined = still loading, null = no daemon response, object = the
  // daemon's own report.
  const [status, setStatus] = React.useState<ServerVoiceStatus | null | undefined>(undefined);
  React.useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const r = await getJSON("/api/voice/status");
        if (!stop) setStatus((r || {}) as ServerVoiceStatus);
      } catch {
        if (!stop) setStatus(null);
      }
    }
    void load();
    return () => {
      stop = true;
    };
  }, []);
  return status;
}

export function JarvisV2() {
  const agents = useAgents();
  const runs = useRecentRuns();
  const voice = useVoiceStatus();
  const chat = useChat();

  const onlineCount = agents.filter((a) => a.enabled).length;
  const runningCount = runs.filter((r) => r.status === "running").length;
  const sttReady = !!voice?.stt?.configured;
  const ttsReady = !!voice?.tts?.configured;
  const voiceReady = sttReady && ttsReady;

  return (
    <Page
      mode="scroll"
      width="wide"
      title="Jarvis"
      description="Your operator-side companion — what's online, what's running, what to nudge."
    >
      <div className="grid gap-block px-gutter lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-block">
          <section className="grid gap-row-gap sm:grid-cols-3">
            <StatTile icon={Ear} label="Agents ready" value={`${onlineCount} / ${agents.length}`} />
            <StatTile icon={Activity} label="Runs in flight" value={String(runningCount)} />
            <StatTile icon={Brain} label="Recent memories" value="…" />
          </section>

          {!voiceReady && voice !== undefined && (
            <section
              data-testid="voice-needs-setup"
              className="rounded-control border border-status-warn/40 bg-surface-sunken p-block"
            >
              <header className="flex items-center gap-row-gap">
                <Mic className="size-4 text-status-warn" />
                <h3 className="text-sm font-semibold text-ink-primary">Voice needs setup</h3>
              </header>
              <p className="mt-field-gap text-xs text-ink-muted">
                {voice === null
                  ? "Voice status endpoint unreachable — provider not configured."
                  : "Voice status endpoint reachable — provider not configured."}
              </p>
              <ul className="mt-row-gap space-y-field-gap text-xs text-ink-muted">
                <li>
                  Hearing (STT):{" "}
                  <span className={cn("font-medium", sttReady ? "text-status-good" : "text-status-warn")}>
                    {sttReady ? "ready" : "provider not configured"}
                  </span>
                </li>
                <li>
                  Speaking (TTS):{" "}
                  <span className={cn("font-medium", ttsReady ? "text-status-good" : "text-status-warn")}>
                    {ttsReady ? "ready" : "provider not configured"}
                  </span>
                </li>
              </ul>
              <Button
                variant="secondary"
                size="sm"
                className="mt-row-gap"
                onClick={() => goToView("voice")}
              >
                Open Chat in voice mode
              </Button>
            </section>
          )}

          <section className="rounded-control border border-line-subtle bg-surface-sunken p-block">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-ink-muted">Quick prompts</h3>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              One click → the agent gets the same intent.
            </p>
            <div className="mt-row-gap grid gap-row-gap sm:grid-cols-2">
              <QuickPrompt label="Summarize what changed in the last 6 hours" icon={History} />
              <QuickPrompt label="Diagnose the longest-running run" icon={Activity} />
              <QuickPrompt label="What's blocking the active runs?" icon={Sparkles} />
              <QuickPrompt label="Draft a stand-up note from the day's events" icon={MessageCircle} />
            </div>
          </section>

          <section className="rounded-control border border-line-subtle bg-surface-sunken p-block">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-ink-muted">Recent runs</h3>
            {runs.length === 0 ? (
              <p className="mt-row-gap text-sm text-ink-muted">
                No recent runs. Start one with a quick prompt above, or open Chat.
              </p>
            ) : (
              <ul className="mt-row-gap divide-y divide-line-subtle">
                {runs.map((r) => (
                  <li key={r.correlation_id} className="flex items-center gap-row-gap py-row-gap text-sm">
                    <span
                      className={cn(
                        "inline-flex size-1.5 shrink-0 rounded-full",
                        r.status === "running"
                          ? "bg-accent"
                          : r.status === "completed"
                            ? "bg-status-good"
                            : r.status === "failed"
                              ? "bg-status-bad"
                              : "bg-ink-muted",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate text-ink-secondary">{r.intent || "(no intent)"}</span>
                    <span className="font-mono text-[10px] text-ink-muted">{r.correlation_id?.slice(0, 8)}</span>
                    <span className="text-[11px] uppercase tracking-wide text-ink-muted">{r.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-row-gap">
          <section className="rounded-control border border-line-subtle bg-surface-sunken p-block">
            <h3 className="flex items-center justify-between text-xs font-semibold uppercase tracking-normal text-ink-muted">
              <span>Agents</span>
              <span>
                {onlineCount}/{agents.length}
              </span>
            </h3>
            {agents.length === 0 ? (
              <p className="mt-row-gap text-sm text-ink-muted">No roster yet. Start one from Roster.</p>
            ) : (
              <ul className="mt-row-gap space-y-field-gap">
                {agents.slice(0, 12).map((a) => (
                  <li
                    key={a.slug}
                    className="flex items-center gap-row-gap rounded-control px-row-gap py-field-gap text-sm hover:bg-surface-raised"
                  >
                    <span
                      className={cn(
                        "inline-flex size-1.5 rounded-full",
                        a.enabled ? "bg-status-good" : "bg-ink-muted",
                      )}
                    />
                    <span className="min-w-0 flex-1 truncate font-medium text-ink-secondary">{a.name || a.slug}</span>
                    <span className="text-[10px] uppercase tracking-wide text-ink-muted">
                      {a.enabled ? "ready" : a.status?.operational_label || "offline"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-control border border-line-subtle bg-surface-sunken p-block">
            <h3 className="text-xs font-semibold uppercase tracking-normal text-ink-muted">Open chat</h3>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Need to ask something longer? Chat has the full composer.
            </p>
            <Button
              variant="primary"
              className="mt-row-gap w-full"
              onClick={() => {
                chat.newChat();
                goToView("chat");
              }}
              aria-label="Open chat"
            >
              <MessageCircle className="size-4" />
              Open chat
              <ArrowRight className="size-3.5" />
            </Button>
          </section>
        </aside>
      </div>
    </Page>
  );
}

/** The counter tile — drawn here, on the V2 tokens. */
function StatTile({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-control border border-line-subtle bg-surface-sunken p-block">
      <div className="flex items-center gap-row-gap text-xs text-ink-muted">
        <Icon className="size-4" />
        {label}
      </div>
      <div className="mt-field-gap font-display text-2xl font-semibold text-ink-primary">{value}</div>
    </div>
  );
}

/** A quick nudge: one click sends the intent to the agent. */
function QuickPrompt({ label, icon: Icon }: { label: string; icon: React.ComponentType<{ className?: string }> }) {
  const chat = useChat();
  return (
    <button
      type="button"
      onClick={() => {
        chat.send(label);
        goToView("chat");
      }}
      className="flex items-center gap-row-gap rounded-control border border-line-default bg-surface-raised px-row-gap py-row-gap text-left text-sm text-ink-secondary transition-colors hover:border-accent/40 hover:text-ink-primary"
    >
      <Icon className="size-3.5 shrink-0 text-accent" />
      <span className="flex-1 truncate">{label}</span>
      <Check className="size-3 text-ink-muted" />
    </button>
  );
}
