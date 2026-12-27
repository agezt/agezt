// Signing in with a ChatGPT subscription instead of pasting an API key: one row for
// Models & Keys and for Setup. It opens the sign-in in a new tab, asks the daemon until
// that is done, and tells its caller through `onChanged`.
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { postJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { useUI } from "@/components/feedback";

export interface ChatGPTSignInCardProps {
  /**
   * Called whenever the connected state changes (connect, disconnect, or
   * initial mount with an existing connection). Caller usually reloads the
   * catalog / picks the ChatGPT provider as default.
   */
  onChanged?: () => void;
  /**
   * Called only when the person has just signed in here. `onChanged` also fires for a
   * connection that was there before, which must not move a wizard on by itself.
   */
  onSignedIn?: () => void;
  /** Compact presentation — drops the bottom status line. */
  compact?: boolean;
  /** Override the polling timeout in seconds (default 180s). */
  pollTimeoutSec?: number;
}

/**
 * Connect a ChatGPT plan as a provider, without an API key. This is the sign-in that
 * OpenAI offers to open-source apps on the person's own computer.
 */
export function ChatGPTSignInCard({ onChanged, onSignedIn, compact = false, pollTimeoutSec = 180 }: ChatGPTSignInCardProps) {
  const { toast } = useUI();
  const [connected, setConnected] = useState(false);
  const [email, setEmail] = useState("");
  // False for a login taken over from the Codex CLI.
  const [official, setOfficial] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  // The sign-in page, for when the browser did not open the new tab.
  const [signInURL, setSignInURL] = useState("");
  // The row grows while it waits, and in Setup it is the last thing on the page.
  const rowRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (signInURL) rowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [signInURL]);

  // `connectedRef` mirrors `connected` so callbacks fired inside async loops
  // see the latest value. Without this, `refresh()` would always read the
  // `connected` from the render that scheduled it — a stale-closure trap that
  // could fire `onChanged` on every status poll instead of only on edges.
  const connectedRef = useRef(false);
  useEffect(() => {
    connectedRef.current = connected;
  }, [connected]);

  // In-flight OAuth flow. `abortRef.current` becomes true when the user clicks
  // Cancel or the component unmounts; the polling loop in signIn() exits on
  // the next tick instead of running out the full timeout.
  const abortRef = useRef(false);

  // Latest onChanged ref so the polling loop doesn't capture a stale one.
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  const onSignedInRef = useRef(onSignedIn);
  useEffect(() => {
    onSignedInRef.current = onSignedIn;
  }, [onSignedIn]);

  const refresh = useCallback(async () => {
    try {
      const r = await postJSON("/api/provider/oauth/status", { state: "" });
      const wasConnected = connectedRef.current;
      const nowConnected = !!r.connected;
      setConnected(nowConnected);
      setEmail(r.email || "");
      setOfficial(r.official !== false);
      if (nowConnected && !wasConnected) onChangedRef.current?.();
    } catch {
      /* unauthenticated console or daemon down — leave as disconnected */
    }
  }, []);

  // Initial mount + whenever the daemon URL changes (rare).
  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Cancel any in-flight polling on unmount so navigating away mid-OAuth
  // doesn't keep the loop running in the background.
  useEffect(() => {
    return () => {
      abortRef.current = true;
    };
  }, []);

  function cancel() {
    abortRef.current = true;
    setStatus("");
    setSignInURL("");
    setBusy(false);
  }

  async function signIn() {
    setBusy(true);
    setStatus("Opening ChatGPT…");
    abortRef.current = false;
    try {
      const r = await postJSON(
        "/api/provider/oauth/start",
        { provider: "chatgpt" },
      );
      if (!r.authorize_url || !r.state) throw new Error("could not start sign-in");
      window.open(r.authorize_url, "_blank", "noopener,noreferrer");
      setSignInURL(r.authorize_url);
      setStatus("Sign in on the page that opened in a new tab. This page goes on by itself.");
      const iters = Math.max(1, Math.floor(pollTimeoutSec / 2));
      for (let i = 0; i < iters; i += 1) {
        if (abortRef.current) return;
        await new Promise((res) => setTimeout(res, 2000));
        if (abortRef.current) return;
        const st = await postJSON("/api/provider/oauth/status", { state: r.state });
        if (st.status === "done") {
          toast("Connected ChatGPT", "success");
          setStatus("");
          await refresh();
          onChangedRef.current?.();
          onSignedInRef.current?.();
          return;
        }
        if (st.status === "error") throw new Error(st.error || "authorization failed");
      }
      throw new Error("timed out waiting for authorization");
    } catch (e) {
      if (!abortRef.current) {
        setStatus("");
        toast((e as Error).message, "error");
      }
    } finally {
      if (!abortRef.current) {
        setBusy(false);
        setSignInURL("");
      }
    }
  }

  async function importCodex() {
    setBusy(true);
    try {
      const r = await postJSON(
        "/api/provider/oauth/import",
        {},
      );
      if (!r.connected) throw new Error("no Codex CLI login found");
      toast("Imported ChatGPT login from Codex CLI", "success");
      await refresh();
      onChangedRef.current?.();
      onSignedInRef.current?.();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await postJSON("/api/provider/oauth/logout", {});
      toast("Disconnected ChatGPT", "info");
      setConnected(false);
      setEmail("");
      onChangedRef.current?.();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section ref={rowRef} aria-label="ChatGPT" className="scroll-m-block flex flex-wrap items-center gap-x-block gap-y-inline">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-medium text-ink-primary">
          {connected ? "ChatGPT is connected" : "Do you pay for ChatGPT?"}
        </p>
        <p className="break-words text-sm text-ink-muted">
          {connected
            ? email || "Your plan is used, without an API key."
            : "A Go, Plus, Pro or Business plan works here, without an API key. Your agents use its allowance, also when they work on their own."}
        </p>
        {connected && !official && (
          <p className="mt-1 text-sm text-status-warn">
            This is the login of the Codex CLI. OpenAI does not support it here, so it can stop working. Sign in once more to replace it.
          </p>
        )}
        {!compact && status && (
          <p className="mt-1 text-sm text-ink-secondary" aria-live="polite">
            {status}
          </p>
        )}
        {signInURL && (
          <p className="mt-1 text-sm text-ink-secondary">
            No new tab?{" "}
            <a href={signInURL} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
              Open the sign-in page
            </a>
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-field-gap">
        {connected && official ? (
          <Button variant="ghost" onClick={disconnect} disabled={busy} aria-label="Disconnect ChatGPT">
            Disconnect
          </Button>
        ) : (
          <>
            {connected ? (
              <Button variant="ghost" onClick={disconnect} disabled={busy} aria-label="Disconnect ChatGPT">
                Disconnect
              </Button>
            ) : (
              <Button variant="ghost" onClick={importCodex} disabled={busy} title="Uses the login that `codex login` made on this computer">
                Import from Codex CLI
              </Button>
            )}
            {busy && (
              <Button variant="ghost" onClick={cancel} aria-label="Cancel ChatGPT sign-in">
                Cancel
              </Button>
            )}
            <Button onClick={signIn} disabled={busy}>
              {busy && <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />} Continue with ChatGPT
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
