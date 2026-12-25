import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle, Info, X } from "lucide-react";
import { cn } from "@/app/utils";
import { Button } from "@/components/ui/v2/button";
import { Input } from "@/components/ui/v2/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/v2/dialog";

// A small, self-contained feedback layer so the app never falls back to the
// browser's alert()/confirm()/prompt() — every transient message is a toast,
// every "are you sure?" is a styled modal, and every one-line text ask is a
// styled input modal. One provider exposes all three via useUI().

type ToastKind = "success" | "error" | "info";
interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  target?: string;
  impact?: string;
  recovery?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export interface PromptOptions {
  title: string;
  message?: string;
  placeholder?: string;
  initial?: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

interface UI {
  /** Show a transient toast (auto-dismisses). */
  toast: (text: string, kind?: ToastKind) => void;
  /** Ask the user to confirm; resolves true if they confirm, false otherwise. */
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  /** Ask the user for one line of text; resolves the value, or null if cancelled. */
  prompt: (opts: PromptOptions) => Promise<string | null>;
}

const UICtx = createContext<UI | null>(null);

// useUI returns the toast + confirm helpers. Components must be rendered inside
// <UIProvider> (wired at the app root).
export function useUI(): UI {
  const c = useContext(UICtx);
  if (!c) throw new Error("useUI must be used within <UIProvider>");
  return c;
}

const TOAST_MS = 4200;

export function UIProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<{ opts: ConfirmOptions; resolve: (v: boolean) => void } | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<{ opts: PromptOptions; resolve: (v: string | null) => void } | null>(null);
  const seq = useRef(0);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  // Auto-dismiss timers must be cleared on unmount: a timer surviving the
  // provider fires setState against a torn-down tree (flaked vitest under CI
  // load via exactly that path).
  const timers = useRef<Set<number>>(new Set());
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending) window.clearTimeout(t);
      pending.clear();
    };
  }, []);

  const toast = useCallback(
    (text: string, kind: ToastKind = "info") => {
      const id = ++seq.current;
      setToasts((t) => [...t, { id, kind, text }]);
      const timer = window.setTimeout(() => {
        timers.current.delete(timer);
        dismiss(id);
      }, TOAST_MS);
      timers.current.add(timer);
    },
    [dismiss],
  );

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setPending({ opts, resolve })),
    [],
  );

  const settle = useCallback(
    (v: boolean) => {
      pending?.resolve(v);
      setPending(null);
    },
    [pending],
  );

  const prompt = useCallback(
    (opts: PromptOptions) => new Promise<string | null>((resolve) => setPendingPrompt({ opts, resolve })),
    [],
  );

  const settlePrompt = useCallback(
    (v: string | null) => {
      pendingPrompt?.resolve(v);
      setPendingPrompt(null);
    },
    [pendingPrompt],
  );

  return (
    <UICtx.Provider value={{ toast, confirm, prompt }}>
      {children}
      <Toaster toasts={toasts} onClose={dismiss} />
      {pending && <ConfirmModal opts={pending.opts} onResult={settle} />}
      {pendingPrompt && <PromptModal opts={pendingPrompt.opts} onResult={settlePrompt} />}
    </UICtx.Provider>
  );
}

const TOAST_STYLE: Record<ToastKind, { icon: typeof Info; tint: string }> = {
  success: { icon: CheckCircle2, tint: "text-status-good" },
  error: { icon: XCircle, tint: "text-status-bad" },
  info: { icon: Info, tint: "text-ink-muted" },
};

function Toaster({ toasts, onClose }: { toasts: Toast[]; onClose: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,24rem)] flex-col gap-field-gap">
      {toasts.map((t) => {
        const { icon: Icon, tint } = TOAST_STYLE[t.kind];
        return (
          <div
            key={t.id}
            className="toast-in glass pointer-events-auto flex items-start gap-row-gap rounded-xl py-row-gap pl-inline pr-field-gap text-sm"
            role="status"
          >
            <Icon className={cn("mt-0.5 size-5 shrink-0", tint)} aria-hidden />
            <span className="min-w-0 flex-1 break-words pt-px text-ink-primary">{t.text}</span>
            <button
              type="button"
              onClick={() => onClose(t.id)}
              className="shrink-0 rounded-md p-1 text-ink-muted outline-none transition-colors hover:text-ink-primary focus-visible:ring-2 focus-visible:ring-focus-ring"
              title="Dismiss"
              aria-label="Dismiss"
            >
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function PromptModal({ opts, onResult }: { opts: PromptOptions; onResult: (v: string | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(opts.initial ?? "");

  // Focus (and select) the input on open; Escape cancels through the Radix
  // dialog's own close request, and Enter submits via the input's key handler.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onResult(null);
      }}
    >
      <DialogContent size="sm" hideClose>
        <div className="px-gutter pt-gutter">
          <DialogTitle>{opts.title}</DialogTitle>
          <DialogDescription className={opts.message ? undefined : "sr-only"}>
            {opts.message || "Write it and confirm."}
          </DialogDescription>
          <Input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onResult(value);
            }}
            placeholder={opts.placeholder}
            aria-label={opts.title}
            className="mt-inline"
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onResult(null)}>
            {opts.cancelLabel || "Cancel"}
          </Button>
          <Button variant="primary" onClick={() => onResult(value)}>
            {opts.confirmLabel || "OK"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConfirmModal({ opts, onResult }: { opts: ConfirmOptions; onResult: (v: boolean) => void }) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  // Focus the confirm button on open; Escape cancels through Radix.
  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onResult(false);
      }}
    >
      <DialogContent
        size="sm"
        hideClose
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          confirmRef.current?.focus();
        }}
      >
        <div className="min-h-0 overflow-auto px-gutter pt-gutter">
          <DialogTitle>{opts.title}</DialogTitle>
          {/* What it is about stands first, in ink: it is the part to check. */}
          {opts.target && <p className="mt-field-gap break-words text-sm font-medium text-ink-primary">{opts.target}</p>}
          <DialogDescription className={opts.message ? "mt-field-gap" : "sr-only"}>
            {opts.message || "Confirm this action."}
          </DialogDescription>
          {opts.impact && <p className="mt-field-gap text-sm text-ink-secondary">{opts.impact}</p>}
          {opts.recovery && <p className="mt-field-gap text-sm text-ink-muted">{opts.recovery}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onResult(false)}>
            {opts.cancelLabel || "Cancel"}
          </Button>
          <Button
            ref={confirmRef}
            variant={opts.danger ? "danger" : "primary"}
            onClick={() => onResult(true)}
            className={opts.danger ? "bg-status-bad text-ink-inverted" : undefined}
          >
            {opts.confirmLabel || "Confirm"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
