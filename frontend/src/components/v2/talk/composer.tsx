// The box a message is written in, with what decides who answers and how: the agent, the
// model, where commands run, and an identity for this one conversation.
//
// While a run is going, Enter lines the message up; it is sent when the run ends.
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  ChevronDown,
  ImagePlus,
  Paperclip,
  Square,
  Terminal,
  UserPen,
  X,
} from "lucide-react";
import { cn } from "@/app/utils";
import { getJSON } from "@/app/api";
import { Face } from "@/components/Face";
import { Combobox, type ComboboxOption } from "@/components/ui/v2/combobox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/v2/controls";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/v2/dropdown-menu";
import { Button } from "@/components/ui/v2/button";
import { ModelPicker } from "@/components/v2/model-picker";
import { AttachPicker } from "@/components/AttachPicker";
import type { AttachRef } from "@/lib/attach";
import { picturesAmong } from "@/lib/pictures";
import type { QueuedMsg } from "@/lib/queue";
import { HOUSE_FACE } from "./names";

/** Where the commands of a run are carried out. */
const PLACES: { id: string; label: string }[] = [
  { id: "", label: "Where each tool normally runs" },
  { id: "local", label: "On this computer" },
  { id: "warden", label: "In a restricted process" },
];

/** A choice in the row under the text: quiet until it is reached for. */
const QUIET =
  "inline-flex h-8 min-w-0 items-center gap-field-gap rounded-lg px-field-gap text-xs text-ink-muted outline-none transition-colors hover:bg-surface-sunken hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring data-[state=open]:bg-surface-sunken";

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
  agentName,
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
  pictures,
  addPictures,
  removePicture,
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
  /** What `agent` is called; for "" the name of the console's own assistant. */
  agentName: string;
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
  pictures: string[];
  addPictures: (files: File[]) => void;
  removePicture: (index: number) => void;
  onPickPrompt?: (text: string) => void;
  /** The peek: narrower, so the choices show without their words. */
  compact?: boolean;
}) {
  const ready = input.trim().length > 0 || pictures.length > 0;
  const fileRef = useRef<HTMLInputElement>(null);
  /** Takes the pictures among what was pasted or dropped, and leaves the rest alone. */
  function take(e: React.ClipboardEvent | React.DragEvent, files: FileList) {
    const found = picturesAmong(files);
    if (!found.length) return;
    e.preventDefault();
    addPictures(found);
  }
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

      <div
        className="rounded-2xl border border-line-control bg-surface-raised p-field-gap shadow-e1 focus-within:ring-2 focus-within:ring-focus-ring"
        onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
        onDrop={(e) => take(e, e.dataTransfer.files)}
      >
        {pictures.length > 0 && (
          <ul className="flex flex-wrap gap-field-gap px-field-gap pt-1">
            {pictures.map((src, i) => (
              <li key={i} className="relative">
                <img src={src} alt={`Picture ${i + 1} to send`} className="size-16 rounded-lg border border-line-hairline object-cover" />
                <button
                  type="button"
                  onClick={() => removePicture(i)}
                  aria-label={`Remove picture ${i + 1}`}
                  className="absolute -right-1.5 -top-1.5 rounded-full border border-line-control bg-surface-raised p-0.5 text-ink-secondary outline-none hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {attached.length > 0 && (
          <ul className="flex flex-wrap gap-field-gap px-field-gap pt-1">
            {attached.map((r) => (
              <li
                key={r.id}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface-inset py-0.5 pl-row-gap pr-1 text-xs text-ink-secondary"
              >
                <span className="max-w-[12rem] truncate">{r.label || r.id}</span>
                <button
                  type="button"
                  onClick={() => removeAttachment(r.id)}
                  aria-label={`Remove attachment ${r.label || r.id}`}
                  className="rounded-full p-0.5 text-ink-muted outline-none hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(e) => take(e, e.clipboardData.files)}
          rows={compact ? 1 : 2}
          placeholder={busy ? "What should come after this?" : `Ask ${agentName}`}
          aria-label="Message the agent"
          className={cn(
            "field-sizing-content block w-full resize-none bg-transparent px-field-gap py-1.5 text-base text-ink-primary outline-none placeholder:text-ink-muted",
            compact ? "max-h-32" : "max-h-60",
          )}
        />

        <div className="mt-1 flex items-center gap-0.5">
          <AgentPicker value={agent} name={agentName} onChange={setAgent} compact={compact} />
          {/* The picker is shared and draws a frame; in here it is one of the quiet ones. */}
          <span className="min-w-0 shrink [&>button]:h-8 [&>button]:max-w-full [&>button]:rounded-lg [&>button]:border-transparent [&>button]:bg-transparent [&>button]:text-ink-muted hover:[&>button]:bg-surface-sunken">
            <ModelPicker value={model} onChange={setModel} activeModel={activeModel} compact={compact} />
          </span>
          <PlacePicker value={executionProfile} onChange={setExecutionProfile} />
          <PersonaPicker value={conversationPersona} onChange={setConversationPersona} />
          {onPickPrompt && <PromptLauncher onPick={onPickPrompt} />}
          <button type="button" onClick={() => setAttachOpen(true)} title="Attach a skill, a memory or a run" aria-label="Attach a skill, a memory or a run" className={QUIET}>
            <Paperclip className="size-4 shrink-0" />
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} title="Add a picture" aria-label="Add a picture" className={QUIET}>
            <ImagePlus className="size-4 shrink-0" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            data-testid="picture-input"
            onChange={(e) => {
              const found = picturesAmong(e.target.files);
              e.target.value = ""; // the same picture can be chosen again
              if (found.length) addPictures(found);
            }}
          />

          <div className="ml-auto flex shrink-0 items-center gap-field-gap">
            {busy && (
              <Button variant="danger" size="icon" className="rounded-xl" onClick={stop} aria-label="Stop" title="Stop">
                <Square />
              </Button>
            )}
            {(!busy || ready) && (
              <Button
                variant="primary"
                size="icon"
                className="rounded-xl"
                onClick={doSend}
                disabled={!ready}
                aria-label={busy ? "Send after this" : "Send"}
                title={busy ? "Send after this" : "Send"}
              >
                <ArrowUp />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Who answers: the console's own assistant, or one of the agents. */
function AgentPicker({
  value,
  name,
  onChange,
  compact,
}: {
  value: string;
  name: string;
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
        setOptions([
          { id: "", label: "The console's own assistant", hint: "when nobody else is chosen" },
          ...(r.profiles ?? [])
            .filter((p) => p.slug)
            .map((p) => ({
              id: p.slug,
              label: p.name || p.slug,
              hint: p.enabled === false ? "paused" : undefined,
              group: "Agents",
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
      <button type="button" onClick={() => setOpen(true)} title={`${name} answers. Choose another`} aria-label="Choose agent" className={QUIET}>
        <Face slug={value || HOUSE_FACE} size={20} />
        <span className={cn("max-w-[10rem] truncate", compact ? "sr-only" : "max-sm:sr-only")}>{name}</span>
        <ChevronDown className="size-3 shrink-0" />
      </button>
      <Combobox
        open={open}
        onOpenChange={setOpen}
        title="Choose agent"
        description="Search the agents by name."
        placeholder="Search agents"
        options={options}
        value={value}
        onChange={onChange}
        emptyLabel="No agent found"
      />
    </>
  );
}

/** Where commands run. A profile this list does not know shows under its own name. */
function PlacePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const options = PLACES.some((o) => o.id === value) ? PLACES : [...PLACES, { id: value, label: value }];
  const label = options.find((o) => o.id === value)!.label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Choose execution profile"
          title={`Commands run: ${label.toLowerCase()}`}
          className={cn(QUIET, value && "text-accent")}
        >
          <Terminal className="size-4 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>Where commands run</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.id} value={o.id}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** An identity for this one conversation, in place of the usual one. */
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
          title={active ? "This conversation has its own identity" : "Give this conversation its own identity"}
          aria-label="Conversation identity"
          className={cn(QUIET, active && "text-accent")}
        >
          <UserPen className="size-4 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <p className="text-sm text-ink-secondary">
          Who should answer in this conversation? It replaces the usual identity here. Empty means the usual one.
        </p>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          aria-label="Conversation identity"
          placeholder="You are a patient travel planner. Offer two options at most."
          className="mt-field-gap h-28 w-full resize-none rounded-control border border-line-control bg-surface-raised p-row-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring"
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

/** The saved prompts. Drawn only when there are some. */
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
          className={QUIET}
        >
          <Bookmark className="size-4 shrink-0" />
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

/** What was written while a run was going, in the order it will be sent. */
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
    <section aria-label="Waiting messages" className="rounded-2xl bg-surface-sunken p-inline">
      <div className="flex flex-wrap items-center gap-field-gap text-sm text-ink-muted">
        <span>{busy ? "Sent when this run ends:" : "Not sent yet:"}</span>
        <div className="ml-auto flex gap-field-gap">
          {!busy && (
            <Button size="sm" onClick={onSendNow}>
              Send the first now
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        </div>
      </div>
      <ol className="mt-1">
        {queue.map((m, i) => (
          <li key={m.id} className="flex items-center gap-1 text-sm">
            <span className="min-w-0 flex-1 truncate text-ink-primary" title={m.text}>
              {m.text}
            </span>
            {queue.length > 1 && (
              <>
                <Button variant="ghost" size="icon" className="size-8" onClick={() => onUp(m.id)} disabled={i === 0} aria-label="Move up" title="Move up">
                  <ArrowUp />
                </Button>
                <Button variant="ghost" size="icon" className="size-8" onClick={() => onDown(m.id)} disabled={i === queue.length - 1} aria-label="Move down" title="Move down">
                  <ArrowDown />
                </Button>
              </>
            )}
            <Button variant="ghost" size="icon" className="size-8" onClick={() => onRemove(m.id)} aria-label="Remove" title="Remove">
              <X />
            </Button>
          </li>
        ))}
      </ol>
    </section>
  );
}
