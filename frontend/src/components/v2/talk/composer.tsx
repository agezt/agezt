// V2 composer — the input row of a conversation.
//
// WHY THIS EXISTS
//
// The legacy composer (`features/chat/impl/Chat.tsx`, the bottom third) is a
// textarea, a send button, three pickers (model, agent, execution profile),
// an attach button, a persona override, a saved-prompt launcher and a queue
// panel — each one a hand-rolled popover with its own open state, its own
// outside-click listener and its own Escape handling.
//
// V2-3a writes the row on the semantic tokens and moves the three pickers
// onto real primitives:
//
//   - the MODEL picker is a `Combobox` (a searchable listbox in a dialog) —
//     the plan listed Combobox as the primitive that lands with V2-3a's
//     pickers;
//   - the AGENT picker is the same `Combobox` over the roster;
//   - the EXECUTION PROFILE picker is a Radix `Select`, because it is a
//     short, fixed list with no search worth having.
//
// THE TWO GRAFTS
//
// The attach picker and the saved-prompt list are SHARED components used by
// other surfaces; they keep their own implementation until the shared
// components are migrated. Both are recorded as debt in the V2-3a evidence.
import { useEffect, useState } from "react";
import {
  Bot,
  ChevronDown,
  ListPlus,
  Paperclip,
  Send,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { Combobox, type ComboboxOption } from "@/components/ui/v2/combobox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/v2/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/v2/controls";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { Button } from "@/components/ui/v2/button";
import { AttachPicker } from "@/components/AttachPicker";
import { flattenModels, type ModelOption } from "@/lib/models";
import type { AttachRef } from "@/lib/attach";
import type { QueuedMsg } from "@/lib/queue";

/** The execution profiles the console offers out of the box. */
const EXEC_PROFILE_OPTIONS: { id: string; label: string }[] = [
  { id: "", label: "tool defaults" },
  { id: "local", label: "local" },
  { id: "warden", label: "warden" },
];

export function Composer({
  input,
  setInput,
  onKeyDown,
  doSend,
  busy,
  stop,
  model,
  setModel,
  activeModel,
  agent,
  setAgent,
  executionProfile,
  setExecutionProfile,
  conversationPersona,
  setConversationPersona,
  queue,
  removeQueued,
  reorderQueued,
  clearQueue,
  sendQueuedNow,
  attached,
  attachOpen,
  setAttachOpen,
  addAttachment,
  removeAttachment,
  onPickPrompt,
  compact,
}: {
  input: string;
  setInput: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  doSend: () => void;
  busy: boolean;
  stop: () => void;
  model: string;
  setModel: (v: string) => void;
  activeModel?: string;
  agent: string;
  setAgent: (v: string) => void;
  executionProfile: string;
  setExecutionProfile: (v: string) => void;
  conversationPersona: string;
  setConversationPersona: (v: string) => void;
  queue: QueuedMsg[];
  removeQueued: (id: string) => void;
  reorderQueued: (id: string, dir: -1 | 1) => void;
  clearQueue: () => void;
  sendQueuedNow: () => void;
  attached: AttachRef[];
  attachOpen: boolean;
  setAttachOpen: (v: boolean) => void;
  addAttachment: (ref: AttachRef) => void;
  removeAttachment: (id: string) => void;
  onPickPrompt?: (text: string) => void;
  /** The peek's narrow layout drops the labels. */
  compact?: boolean;
}) {
  return (
    <div className="flex flex-col gap-field-gap">
      {attachOpen && (
        <AttachPicker
          selectedIds={new Set(attached.map((r) => r.id))}
          onPick={addAttachment}
          onClose={() => setAttachOpen(false)}
        />
      )}

      {queue.length > 0 && (
        <QueuePanel
          queue={queue}
          busy={busy}
          onRemove={removeQueued}
          onUp={(id) => reorderQueued(id, -1)}
          onDown={(id) => reorderQueued(id, 1)}
          onClear={clearQueue}
          onSendNow={sendQueuedNow}
        />
      )}

      {/* The composer row: the pickers, the textarea and the send button. */}
      <div className="rounded-control border border-line-default bg-surface-raised p-field-gap">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          rows={2}
          placeholder={busy ? "Queue a follow-up…" : "Ask the agent…"}
          aria-label="Message the agent"
          className={cn(
            "w-full resize-none bg-transparent text-sm text-ink-primary outline-none placeholder:text-ink-muted",
            compact ? "max-h-24" : "max-h-40",
          )}
        />

        <div className="mt-field-gap flex flex-wrap items-center gap-row-gap">
          <ModelPicker value={model} onChange={setModel} activeModel={activeModel} compact={compact} />
          <AgentPicker value={agent} onChange={setAgent} compact={compact} />
          <ExecProfilePicker value={executionProfile} onChange={setExecutionProfile} compact={compact} />

          <button
            type="button"
            onClick={() => setAttachOpen(true)}
            title="Attach a file"
            aria-label="Attach a file"
            className="inline-flex h-7 items-center gap-row-gap rounded-control px-row-gap text-xs text-ink-muted transition-colors hover:bg-surface-sunken hover:text-ink-primary"
          >
            <Paperclip className="size-3.5" />
          </button>

          <PersonaPicker value={conversationPersona} onChange={setConversationPersona} />

          {onPickPrompt && <PromptLauncher onPick={onPickPrompt} />}

          <div className="ml-auto flex items-center gap-row-gap">
            {busy ? (
              <Button variant="danger" size="sm" onClick={stop} title="Stop">
                <Square className="size-3.5" />
                <span className="sr-only">Stop</span>
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={doSend}
                disabled={!input.trim()}
                title="Send"
              >
                <Send className="size-3.5" />
                <span className="sr-only">Send</span>
              </Button>
            )}
          </div>
        </div>

        {attached.length > 0 && (
          <div className="mt-field-gap flex flex-wrap items-center gap-row-gap">
            {attached.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-row-gap rounded-control border border-line-default px-row-gap py-0.5 text-xs text-ink-secondary"
              >
                <span className="max-w-[12rem] truncate">{r.label || r.id}</span>
                <button
                  type="button"
                  onClick={() => removeAttachment(r.id)}
                  aria-label={`Remove attachment ${r.label || r.id}`}
                  className="text-ink-muted transition-colors hover:text-status-bad"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The model picker — a searchable listbox over the daemon's catalog.
 *
 * Only credentialed providers are listed: a model whose provider has no key
 * cannot run, so offering it is a trap.
 */
function ModelPicker({
  value,
  onChange,
  activeModel,
  compact,
}: {
  value: string;
  onChange: (v: string) => void;
  activeModel?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ComboboxOption[]>([]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    getJSON("/api/catalog")
      .then((cat) => {
        if (!live) return;
        const models: ModelOption[] = flattenModels(cat);
        setOptions(
          models
            .filter((m) => m.credentialed)
            .map((m) => ({
              id: m.id,
              label: m.name || m.id,
              hint: m.providerName,
              group: m.providerName,
              keywords: `${m.id} ${m.providerId}`,
            })),
        );
      })
      .catch(() => setOptions([]));
    return () => {
      live = false;
    };
  }, [open]);

  const label = value || activeModel || "default";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Choose model"
        aria-label="Choose model"
        className="inline-flex h-7 max-w-[14rem] items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-row-gap text-xs text-ink-primary transition-colors hover:border-accent"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3 shrink-0 text-ink-muted" />
      </button>
      <Combobox
        open={open}
        onOpenChange={setOpen}
        title="Choose model"
        description="Search the catalog by model name, model id or provider."
        placeholder="Search models…"
        options={options}
        value={value}
        onChange={onChange}
        emptyLabel="no models in the catalog"
      />
      {compact && <span className="sr-only">{label}</span>}
    </>
  );
}

/** The agent picker — the roster, searchable. */
function AgentPicker({
  value,
  onChange,
  compact,
}: {
  value: string;
  onChange: (v: string) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ComboboxOption[]>([]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    getJSON("/api/agents")
      .then((r) => {
        if (!live) return;
        const profiles = (r.profiles || []) as { slug: string; name?: string; enabled?: boolean }[];
        setOptions([
          { id: "", label: "house assistant", hint: "the daemon default" },
          ...profiles
            .filter((p) => p.slug)
            .map((p) => ({
              id: p.slug,
              label: p.name || p.slug,
              hint: p.enabled === false ? "disabled" : undefined,
              group: "roster",
              keywords: p.slug,
            })),
        ]);
      })
      .catch(() => setOptions([]));
    return () => {
      live = false;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Choose agent"
        aria-label="Choose agent"
        className="inline-flex h-7 max-w-[12rem] items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-row-gap text-xs text-ink-primary transition-colors hover:border-accent"
      >
        <Bot className="size-3.5 shrink-0 text-ink-muted" />
        <span className="truncate">{value || "house"}</span>
        <ChevronDown className="size-3 shrink-0 text-ink-muted" />
      </button>
      <Combobox
        open={open}
        onOpenChange={setOpen}
        title="Choose agent"
        description="Search the roster by agent name or slug."
        placeholder="Search agents…"
        options={options}
        value={value}
        onChange={onChange}
        emptyLabel="no agents in the roster"
      />
      {compact && <span className="sr-only">{value || "house"}</span>}
    </>
  );
}

/** The execution profile — a short fixed list, so a Select is enough. */
function ExecProfilePicker({
  value,
  onChange,
  compact,
}: {
  value: string;
  onChange: (v: string) => void;
  compact?: boolean;
}) {
  const options = EXEC_PROFILE_OPTIONS.some((o) => o.id === value)
    ? EXEC_PROFILE_OPTIONS
    : [...EXEC_PROFILE_OPTIONS, { id: value, label: value }];
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Choose execution profile" title="Choose execution profile" className="h-7 w-auto">
        <Terminal className="size-3.5 shrink-0 text-ink-muted" />
        {!compact && (
          <SelectValue placeholder="exec" />
        )}
        {compact && <span className="sr-only">execution profile</span>}
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.id || "default"} value={o.id}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The conversation identity override: a per-thread identity that replaces the
 * daemon's default for every run in THIS conversation.
 */
function PersonaPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const active = value.trim().length > 0;

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDraft(value);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          title={active ? "This conversation has a custom identity" : "Set an identity for this conversation"}
          aria-label="Conversation identity"
          className={cn(
            "inline-flex h-7 items-center gap-row-gap rounded-control px-row-gap text-xs transition-colors",
            active ? "text-accent" : "text-ink-muted hover:text-ink-primary",
          )}
        >
          <Bot className="size-3.5" />
          <span className="hidden sm:inline">identity{active ? "" : ": default"}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <p className="text-xs text-ink-muted">
          Identity for <span className="text-ink-secondary">this conversation</span> — it overrides the
          daemon default identity for every run here. Leave it empty to use the default.
        </p>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          aria-label="Conversation identity"
          placeholder="e.g. You are a senior Go reviewer. Be blunt and specific…"
          className="mt-field-gap h-28 w-full resize-none rounded-control border border-line-default bg-surface-sunken p-row-gap font-mono text-xs text-ink-primary outline-none placeholder:text-ink-muted focus-visible:border-accent"
        />
        <div className="mt-field-gap flex items-center justify-end gap-row-gap">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
            disabled={!active && !draft.trim()}
          >
            Clear
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              onChange(draft.trim());
              setOpen(false);
            }}
          >
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The saved prompt library — one click from anywhere in a chat. */
function PromptLauncher({ onPick }: { onPick: (text: string) => void }) {
  const [prompts, setPrompts] = useState<{ title: string; text: string }[]>([]);

  useEffect(() => {
    let live = true;
    getJSON("/api/prompts")
      .then((r) => {
        if (live) setPrompts(r.prompts || []);
      })
      .catch(() => {
        /* prompts are optional */
      });
    return () => {
      live = false;
    };
  }, []);

  if (prompts.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Insert a saved prompt"
          aria-label="Insert a saved prompt"
          className="inline-flex h-7 items-center gap-row-gap rounded-control px-row-gap text-xs text-ink-muted transition-colors hover:text-ink-primary"
        >
          <Sparkles className="size-3.5" />
          <span className="hidden sm:inline">prompts</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-64 overflow-auto">
        {prompts.map((p, i) => (
          <DropdownMenuItem key={`${p.title}-${i}`} title={p.text} onSelect={() => onPick(p.text)}>
            {p.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The pending follow-ups, lined up while a run streams.
 *
 * The next one auto-sends when the run finishes; here the operator can reorder
 * it, drop one, clear the queue or — when idle — send the front now.
 */
function QueuePanel({
  queue,
  busy,
  onRemove,
  onUp,
  onDown,
  onClear,
  onSendNow,
}: {
  queue: QueuedMsg[];
  busy: boolean;
  onRemove: (id: string) => void;
  onUp: (id: string) => void;
  onDown: (id: string) => void;
  onClear: () => void;
  onSendNow: () => void;
}) {
  return (
    <div className="rounded-control border border-line-subtle bg-surface-sunken p-field-gap">
      <div className="mb-field-gap flex items-center gap-row-gap text-xs text-ink-muted">
        <ListPlus className="size-3.5" />
        <span className="font-medium text-ink-secondary">Queue</span>
        <span className="tabular-nums">{queue.length}</span>
        <span>{busy ? "next sends when this run finishes" : "idle — send the next now"}</span>
        <button
          type="button"
          onClick={onClear}
          className="ml-auto inline-flex items-center gap-row-gap text-xs transition-colors hover:text-status-bad"
          title="Clear the whole queue"
        >
          <Trash2 className="size-3" /> Clear
        </button>
      </div>
      <ol className="space-y-field-gap">
        {queue.map((m, i) => (
          <li key={m.id} className="flex items-center gap-row-gap rounded-control bg-surface-raised px-row-gap py-field-gap text-xs">
            <span className="w-4 shrink-0 text-center font-mono text-ink-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate text-ink-secondary" title={m.text}>
              {m.text}
            </span>
            {!busy && i === 0 && (
              <button
                type="button"
                onClick={onSendNow}
                className="shrink-0 text-accent transition-colors hover:underline"
                title="Send this now"
              >
                <Send className="size-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onUp(m.id)}
              disabled={i === 0}
              className="shrink-0 text-ink-muted transition-colors enabled:hover:text-ink-primary disabled:opacity-30"
              title="Move up"
            >
              <span aria-hidden>↑</span>
              <span className="sr-only">Move up</span>
            </button>
            <button
              type="button"
              onClick={() => onDown(m.id)}
              disabled={i === queue.length - 1}
              className="shrink-0 text-ink-muted transition-colors enabled:hover:text-ink-primary disabled:opacity-30"
              title="Move down"
            >
              <span aria-hidden>↓</span>
              <span className="sr-only">Move down</span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(m.id)}
              className="shrink-0 text-ink-muted transition-colors hover:text-status-bad"
              title="Remove"
            >
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
