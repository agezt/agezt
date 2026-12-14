// V2-3e-7f — the mailbox half of the Wiring tab, moved up out of
// `agentdetail/comms.tsx`.
//
// WHAT MOVED AND WHAT DID NOT
//
// V2-3e-7a already moved the mailbox RULES up to `lib/agentdetailcomms.ts` (the
// subjects, the two wake-arm refusals, the board selectors, the inbox priority
// summary) and left the tab behind, so this slice moves the drawing and nothing
// else: the four counts, the two composers, the priority band, the message list
// with its reply/ack pair and the causality lineage that says which run a
// message woke.
//
// THE ONE THING THIS FILE OWNS
//
// The tab's writes. They are `postJSON` calls the shell did not fold, because
// every one of them carries a fact only this panel knows — which message was
// replied to, which topic the operator typed. They report the daemon's own
// sentence through the toast provider and then ask the shell to refresh, so the
// list under the composer and the tab's badge cannot disagree.
import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CheckCheck,
  CornerDownRight,
  LifeBuoy,
  Mail,
  Megaphone,
  Send,
  Share2,
  Zap,
} from "lucide-react";
import { postJSON } from "@/app/api";
import { cn, clip, fmtAgo } from "@/app/utils";
import { Badge, Button } from "@/components/ui/v2/button";
import { EmptyState } from "@/components/ui/v2/page";
import { StatGrid, StatTile } from "@/components/ui/v2/tiles";
import { useUI } from "@/components/ui/feedback";
import { openIncident } from "@/lib/incidentnav";
import {
  escalationCausalityLineage,
  mailboxWakeFor,
  type AgentEscalation,
  type EscalationCausalityLineage,
  type MailboxWakeRef,
} from "@/lib/agentdetail";
import { type BoardMessage } from "@/lib/agentdetailshared";
import {
  agentInboxPrioritySummary,
  messageAckedBy,
  messageAckedByLabel,
  waitingForAgent,
} from "@/lib/agentdetailcomms";

/** The message list is windowed the same way the memory and skill lists are. */
const MESSAGE_ROW_WINDOW = 60;

/** The two composers' topic falls back to the daemon's own default. */
const DEFAULT_TOPIC = "dm";

/**
 * The causality lineage of one escalation message.
 *
 * It is rendered twice by the list — for a delegated message and for a doctor
 * one — because both are "this message caused a run"; the caller decides which
 * origin it is looking at and this component only draws the chain. Every hop
 * that has an id is a hand-off: the wake run opens in Activity, and the root,
 * parent and current incident open on the Incident page.
 */
function CommsCausalityLineage({
  slug,
  lineage,
  onFocusRun,
}: {
  slug: string;
  lineage: EscalationCausalityLineage;
  onFocusRun: (correlationId: string | undefined) => void;
}) {
  if (!lineage.origin) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-field-gap rounded-control bg-surface-sunken px-field-gap py-0.5 text-xs">
      <span
        className={cn(
          "inline-flex items-center gap-field-gap",
          lineage.origin === "delegated" ? "text-accent" : "text-ink-muted",
        )}
        title={`This escalation message woke ${slug}`}
      >
        <Zap className="size-3" />
        {lineage.label}
      </span>
      {lineage.wakeCorrelationId && (
        <button
          type="button"
          onClick={() => onFocusRun(lineage.wakeCorrelationId)}
          className="font-mono text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          title="Open the run this escalation woke in Activity"
        >
          run {clip(lineage.wakeCorrelationId, 24)}
        </button>
      )}
      {lineage.rootIncidentId && (
        <button
          type="button"
          onClick={() => openIncident(lineage.rootIncidentId!)}
          className="font-mono text-ink-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          title={
            lineage.rootAgent
              ? `Open the root incident (root ${lineage.rootAgent})`
              : "Open the root incident"
          }
        >
          root {clip(lineage.rootIncidentId, 18)}
        </button>
      )}
      {lineage.parentIncidentId &&
        lineage.parentIncidentId !== lineage.rootIncidentId &&
        lineage.parentIncidentId !== lineage.incidentId && (
          <button
            type="button"
            onClick={() => openIncident(lineage.parentIncidentId!)}
            className="font-mono text-ink-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            title="Open the parent (delegation hop) incident"
          >
            parent {clip(lineage.parentIncidentId, 18)}
          </button>
        )}
      {lineage.incidentId && lineage.incidentId !== lineage.rootIncidentId && (
        <button
          type="button"
          onClick={() => openIncident(lineage.incidentId!)}
          className="font-mono text-ink-muted hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          title="Open this agent's incident"
        >
          incident {clip(lineage.incidentId, 18)}
        </button>
      )}
      {lineage.nextOwner && <span className="font-mono text-ink-muted">→ {lineage.nextOwner}</span>}
    </span>
  );
}

/** The composer band: a label, and whatever control the band holds. */
function Band({
  icon: Icon,
  label,
  tone = "neutral",
  action,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  tone?: "neutral" | "accent";
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-control border p-inline",
        tone === "accent"
          ? "border-accent/40 bg-accent/5"
          : "border-line-subtle bg-surface-sunken/40",
      )}
    >
      <div
        className={cn(
          "mb-field-gap flex items-center gap-field-gap text-xs font-semibold uppercase tracking-normal",
          tone === "accent" ? "text-accent" : "text-ink-muted",
        )}
      >
        <Icon className="size-3" /> {label}
        {action}
      </div>
      {children}
    </div>
  );
}

export function WiringComms({
  slug,
  messages,
  escalations,
  wokeMessages,
  onFocusRun,
  onManage,
  onChanged,
}: {
  slug: string;
  messages: BoardMessage[] | null;
  escalations: AgentEscalation[] | null;
  wokeMessages?: Record<string, MailboxWakeRef>;
  onFocusRun: (correlationId: string | undefined) => void;
  onManage: (view: string) => void;
  onChanged: () => void;
}) {
  const ui = useUI();
  const [topic, setTopic] = useState(DEFAULT_TOPIC);
  const [text, setText] = useState("");
  const [outTo, setOutTo] = useState("");
  const [outTopic, setOutTopic] = useState(DEFAULT_TOPIC);
  const [outText, setOutText] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [replyText, setReplyText] = useState("");
  const [busy, setBusy] = useState(false);

  const loadedMessages = messages || [];
  const waiting = waitingForAgent(loadedMessages, slug);
  const inboxPriority = agentInboxPrioritySummary(loadedMessages, slug);
  const escalationByMessage = useMemo(
    () =>
      new Map(
        (escalations || [])
          .filter((row) => row.message_id)
          .map((row) => [String(row.message_id), row] as const),
      ),
    [escalations],
  );

  if (!messages) return <p className="text-xs text-ink-muted">reading the mailbox…</p>;

  const sent = loadedMessages.filter((m) => m.from === slug).length;
  const received = loadedMessages.filter(
    (m) => m.to === slug || (m.to === "*" && m.from !== slug),
  ).length;
  const seen = loadedMessages.filter((m) => messageAckedBy(m, slug)).length;

  async function send() {
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    try {
      await postJSON("/api/board/send", {
        from: "operator",
        to: slug,
        topic: topic.trim() || DEFAULT_TOPIC,
        text: body,
      });
      setText("");
      ui.toast(`message sent to ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function sendAsAgent() {
    const body = outText.trim();
    const target = outTo.trim();
    if (!body || !target) return;
    setBusy(true);
    try {
      await postJSON("/api/board/send", {
        from: slug,
        to: target,
        topic: outTopic.trim() || DEFAULT_TOPIC,
        text: body,
      });
      setOutText("");
      ui.toast(`message sent from ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function ack(id: string) {
    setBusy(true);
    try {
      await postJSON("/api/board/ack", { id, by: slug });
      ui.toast(`message acknowledged for ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function reply(id: string) {
    const body = replyText.trim();
    if (!body) return;
    setBusy(true);
    try {
      await postJSON("/api/board/send", { from: slug, reply_to: id, text: body });
      setReplyTo("");
      setReplyText("");
      ui.toast(`reply sent as ${slug}`, "success");
      onChanged();
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-block">
      <StatGrid>
        <StatTile
          icon={Mail}
          label="waiting"
          value={waiting.length}
          tone={waiting.length > 0 ? "bad" : "muted"}
          hint="Messages addressed to this agent that nobody has acknowledged"
        />
        <StatTile icon={ArrowRight} label="received" value={received} />
        <StatTile icon={Send} label="sent" value={sent} />
        <StatTile
          icon={CheckCheck}
          label="seen"
          value={seen}
          tone={seen > 0 ? "good" : "muted"}
        />
      </StatGrid>

      <Band icon={Send} label="message this agent">
        <div className="flex flex-col gap-field-gap sm:flex-row">
          <input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            aria-label="Mailbox topic"
            placeholder="topic"
            className="h-8 rounded-control border border-line-default bg-surface-raised px-field-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring sm:w-32"
          />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) void send();
            }}
            aria-label="Mailbox message"
            placeholder={`to ${slug}`}
            className="h-8 min-w-0 flex-1 rounded-control border border-line-default bg-surface-raised px-field-gap text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
          <Button size="sm" onClick={send} disabled={busy || !text.trim()}>
            <Send className="size-3.5" /> Send
          </Button>
        </div>
      </Band>

      <Band icon={Share2} label="send as this agent" tone="accent">
        <div className="grid gap-field-gap sm:grid-cols-[9rem_9rem_1fr_auto]">
          <input
            value={outTo}
            onChange={(e) => setOutTo(e.target.value)}
            aria-label="Agent outbox recipient"
            placeholder="to agent or *"
            className="h-8 rounded-control border border-line-default bg-surface-raised px-field-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
          <input
            value={outTopic}
            onChange={(e) => setOutTopic(e.target.value)}
            aria-label="Agent outbox topic"
            placeholder="topic"
            className="h-8 rounded-control border border-line-default bg-surface-raised px-field-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
          <input
            value={outText}
            onChange={(e) => setOutText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) void sendAsAgent();
            }}
            aria-label="Agent outbox message"
            placeholder={`from ${slug}`}
            className="h-8 min-w-0 rounded-control border border-line-default bg-surface-raised px-field-gap text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
          />
          <Button
            size="sm"
            onClick={sendAsAgent}
            disabled={busy || !outTo.trim() || !outText.trim()}
          >
            <Send className="size-3.5" /> Send as agent
          </Button>
        </div>
      </Band>

      <Band
        icon={Mail}
        label="inbox priority summary"
        action={
          <Button className="ml-auto" variant="ghost" size="sm" onClick={() => onManage("board")}>
            Open board <ArrowUpRight className="size-3.5" />
          </Button>
        }
      >
        <div className="flex flex-wrap items-center gap-row-gap text-xs">
          <Badge
            tone={
              inboxPriority.tone === "good"
                ? "good"
                : inboxPriority.tone === "warn"
                  ? "warn"
                  : "neutral"
            }
          >
            {inboxPriority.label}
          </Badge>
          <span className="min-w-0 flex-1 text-ink-muted" title={inboxPriority.detail}>
            {inboxPriority.detail}
          </span>
        </div>
      </Band>

      {loadedMessages.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="No messages"
          description={`Board posts ${slug} sent, was addressed (to: ${slug}), or received as a broadcast appear here.`}
        />
      ) : (
        <ul className="grid gap-row-gap">
          {loadedMessages.slice(0, MESSAGE_ROW_WINDOW).map((m, i) => {
            const outbound = m.from === slug;
            const waitingHere = waiting.some((w) => w.id === m.id);
            const escalation = m.id ? escalationByMessage.get(m.id) : undefined;
            const woke = mailboxWakeFor(wokeMessages, m.id);
            const seenBy = messageAckedByLabel(m);
            return (
              <li
                key={m.id || i}
                className="rounded-control border border-line-subtle bg-surface-sunken/40 p-inline"
              >
                <div className="flex flex-wrap items-center gap-row-gap text-xs">
                  <Badge tone={outbound ? "good" : waitingHere ? "bad" : "neutral"}>
                    {outbound ? "sent" : m.to === "*" ? "broadcast" : "received"}
                  </Badge>
                  {m.from && (
                    <span className="font-mono text-xs text-ink-muted">from {m.from}</span>
                  )}
                  {m.to && (
                    <span className="inline-flex items-center gap-field-gap font-mono text-xs text-ink-muted">
                      {m.to === "*" ? <Megaphone className="size-3" /> : <ArrowRight className="size-3" />}
                      {m.to}
                    </span>
                  )}
                  {m.topic && (
                    <span className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-xs text-accent">
                      {m.topic}
                    </span>
                  )}
                  {m.reply_to && (
                    <span className="rounded-control bg-surface-sunken px-field-gap py-0.5 font-mono text-xs text-ink-muted">
                      reply
                    </span>
                  )}
                  {seenBy && (
                    <span
                      className="inline-flex items-center gap-field-gap rounded-control bg-status-good/10 px-field-gap py-0.5 text-xs text-status-good"
                      title={`acknowledged by ${seenBy}`}
                    >
                      <CheckCheck className="size-3" /> seen by {seenBy}
                    </span>
                  )}
                  {m.help && (
                    <span className="inline-flex items-center gap-field-gap rounded-control bg-status-bad/15 px-field-gap py-0.5 text-xs text-status-bad">
                      <LifeBuoy className="size-3" /> help
                    </span>
                  )}
                  {woke && (
                    <span
                      className="inline-flex items-center gap-field-gap rounded-control bg-accent/15 px-field-gap py-0.5 text-xs text-accent"
                      title={`This message woke ${slug}${woke.correlation_id ? ` · run ${woke.correlation_id}` : ""}`}
                    >
                      <Zap className="size-3" /> woke {slug}
                    </span>
                  )}
                  {(escalation?.origin_kind === "doctor" ||
                    escalation?.origin_kind === "delegated") && (
                    <CommsCausalityLineage
                      slug={slug}
                      lineage={escalationCausalityLineage(escalation)}
                      onFocusRun={onFocusRun}
                    />
                  )}
                  {waitingHere && (
                    <span className="ml-auto flex items-center gap-field-gap">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || !m.id}
                        title={`Reply as ${slug}`}
                        onClick={() => {
                          setReplyTo(replyTo === m.id ? "" : m.id || "");
                          setReplyText("");
                        }}
                      >
                        <CornerDownRight className="size-3.5" /> Reply
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy || !m.id}
                        title={`Acknowledge for ${slug}`}
                        onClick={() => m.id && ack(m.id)}
                      >
                        <CheckCheck className="size-3.5" /> Ack
                      </Button>
                    </span>
                  )}
                  <span
                    className={cn(
                      "font-mono text-xs text-ink-muted",
                      !waitingHere && "ml-auto",
                    )}
                  >
                    {fmtAgo(m.ts_unix_ms)}
                  </span>
                </div>
                {m.text && (
                  <div className="mt-field-gap whitespace-pre-wrap text-xs text-ink-muted">
                    {clip(m.text, 280)}
                  </div>
                )}
                {m.id && replyTo === m.id && (
                  <div className="mt-row-gap flex flex-col gap-field-gap rounded-control border border-line-subtle bg-surface-raised/60 p-field-gap sm:flex-row">
                    <input
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) void reply(m.id || "");
                      }}
                      aria-label={`Reply to ${m.id}`}
                      placeholder={`reply as ${slug}`}
                      className="h-8 min-w-0 flex-1 rounded-control border border-line-default bg-surface-raised px-field-gap text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
                    />
                    <Button
                      size="sm"
                      disabled={busy || !replyText.trim()}
                      onClick={() => reply(m.id || "")}
                    >
                      <CornerDownRight className="size-3.5" /> Send reply
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="justify-self-start"
        onClick={() => {
          location.hash = `board?agent=${encodeURIComponent(slug)}`;
        }}
      >
        Open Board <ArrowUpRight className="size-3.5" />
      </Button>
    </div>
  );
}
