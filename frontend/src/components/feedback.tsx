import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, XCircle, Info, AlertTriangle, X } from "lucide-react";
import { cn } from "@/app/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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

const TOAST_STYLE: Record<ToastKind, { icon: typeof Info; ring: string; tint: string }> = {
  success: { icon: CheckCircle2, ring: "border-status-good/40", tint: "text-status-good" },
  error: { icon: XCircle, ring: "border-status-bad/40", tint: "text-status-bad" },
  info: { icon: Info, ring: "border-accent/40", tint: "text-accent" },
};

function Toaster({ toasts, onClose }: { toasts: Toast[]; onClose: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,22rem)] flex-col gap-2">
      {toasts.map((t) => {
        const s = TOAST_STYLE[t.kind];
        const Icon = s.icon;
        return (
          <div
            key={t.id}
            className={cn(
              "toast-in glass pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm",
              s.ring,
            )}
            role="status"
          >
            <Icon className={cn("mt-0.5 size-4 shrink-0", s.tint)} />
            <span className="min-w-0 flex-1 break-words text-ink-primary">{t.text}</span>
            <button
              onClick={() => onClose(t.id)}
              className="shrink-0 text-ink-muted transition-colors hover:text-ink-primary"
              title="Dismiss"
            >
              <X className="size-3.5" />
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
      <DialogContent size="sm" hideClose className="p-4">
        <DialogTitle className="text-sm font-semibold text-ink-primary">{opts.title}</DialogTitle>
        <DialogDescription
          className={opts.message ? "mt-1 text-sm text-ink-muted" : "sr-only"}
        >
          {opts.message || "Enter a value and confirm."}
        </DialogDescription>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") onResult(value);
          }}
          placeholder={opts.placeholder}
          className="mt-3 w-full rounded-md border border-line-default bg-surface-canvas px-3 py-1.5 text-sm text-ink-primary outline-none transition-colors focus:border-accent"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={() => onResult(null)}
            className="rounded-md border border-line-default px-3 py-1.5 text-sm text-ink-muted transition-colors hover:text-ink-primary"
          >
            {opts.cancelLabel || "Cancel"}
          </button>
          <button
            onClick={() => onResult(value)}
            className="rounded-md bg-gradient-to-br from-accent to-accent2 px-3 py-1.5 text-sm font-medium text-white transition-[filter] hover:brightness-110"
          >
            {opts.confirmLabel || "OK"}
          </button>
        </div>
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
        className="p-4"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          confirmRef.current?.focus();
        }}
      >
        <div className="flex items-start gap-2.5">
          {opts.danger && <AlertTriangle className="mt-0.5 size-5 shrink-0 text-status-bad" />}
          <div className="min-w-0">
            <DialogTitle className="text-sm font-semibold text-ink-primary">{opts.title}</DialogTitle>
            <DialogDescription
              className={opts.message ? "mt-1 block text-sm text-ink-muted" : "sr-only"}
            >
              {opts.message || "Confirm this action."}
            </DialogDescription>
            {(opts.target || opts.impact || opts.recovery) && (
              <dl className="mt-3 space-y-2 rounded-lg border border-line-default/70 bg-surface-canvas/45 p-2.5 text-xs">
                {opts.target && (
                  <div>
                    <dt className="font-semibold uppercase tracking-normal text-ink-muted">Target</dt>
                    <dd className="mt-0.5 break-words text-ink-primary">{opts.target}</dd>
                  </div>
                )}
                {opts.impact && (
                  <div>
                    <dt className="font-semibold uppercase tracking-normal text-ink-muted">Impact</dt>
                    <dd className="mt-0.5 break-words text-ink-primary">{opts.impact}</dd>
                  </div>
                )}
                {opts.recovery && (
                  <div>
                    <dt className="font-semibold uppercase tracking-normal text-ink-muted">Recovery</dt>
                    <dd className="mt-0.5 break-words text-ink-primary">{opts.recovery}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={() => onResult(false)}
            className="rounded-md border border-line-default px-3 py-1.5 text-sm text-ink-muted transition-colors hover:text-ink-primary"
          >
            {opts.cancelLabel || "Cancel"}
          </button>
          <button
            ref={confirmRef}
            onClick={() => onResult(true)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium text-white",
              opts.danger
                ? "bg-status-bad transition-colors hover:bg-status-bad/85"
                : "bg-gradient-to-br from-accent to-accent2 transition-[filter] hover:brightness-110",
            )}
          >
            {opts.confirmLabel || "Confirm"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
