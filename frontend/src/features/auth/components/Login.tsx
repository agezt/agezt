import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { Face } from "@/components/Face";
import { Button } from "@/components/ui/v2/button";
import { Input } from "@/components/ui/v2/input";
import { useConsoleName } from "@/lib/brand";

// The lock in front of the console.
//
// The token in the address loads the page; with a password set, every data route also
// needs the session that POST /api/login gives. AuthGate asks /api/authmeta and draws the
// lock INSTEAD of the app, so nothing is read before the login. With no password set the
// gate lets everything through.

/** The day strip's sky, standing up: night above, first light at the foot. */
const SKY = "linear-gradient(180deg, var(--sky-night) 0%, var(--sky-night) 30%, var(--sky-dusk) 62%, var(--sky-dawn) 88%, var(--sky-day) 100%)";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<"unknown" | "ok" | "need">("unknown");

  const probe = useCallback(() => {
    getJSON("/api/authmeta")
      .then((m) => setState(m.password_required && !m.authed ? "need" : "ok"))
      // A failing probe (no/!valid token, older daemon without the route) must
      // not lock the user out of an otherwise-usable console — fall through to
      // the app and let its own requests surface any real auth error.
      .catch(() => setState("ok"));
  }, []);

  useEffect(() => {
    probe();
  }, [probe]);

  if (state === "unknown") return <AuthProbeScreen />;
  if (state === "need") return <Login onAuthed={() => setState("ok")} />;
  return <>{children}</>;
}

export function Login({ onAuthed }: { onAuthed: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const { name } = useConsoleName();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    setErr("");
    try {
      await postJSON("/api/login", { password: pw });
      setPw("");
      // Verify the session is actually accepted by the DATA routes before
      // revealing the app. In strict mode (token AND session) — or against an
      // older daemon — a token-less password login mints a cookie but every
      // /api/* still 401s; surface that here instead of dropping the user into
      // an app that fails on every request. A failed probe is treated as
      // success (optimistic) so a transient blip never locks a usable console.
      try {
        const m = await getJSON("/api/authmeta");
        if (m.password_required && !m.authed) {
          setErr(
            "The password is right, but the daemon also wants the token (strict mode). Open the link with the token that the daemon prints when it starts.",
          );
          return;
        }
      } catch {
        /* probe failed — be optimistic; the app's own requests surface real errors */
      }
      onAuthed();
    } catch (e) {
      setErr((e as Error).message || "That did not work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[300] overflow-y-auto" style={{ background: SKY }}>
      <main className="mx-auto flex min-h-full w-full max-w-sm flex-col items-center justify-center p-4">
        {/* It sits on the edge of the card, asleep until the password is right. */}
        <Face slug="agezt" mood={busy ? "working" : err ? "trouble" : pw ? "idle" : "asleep"} size={112} className="-mb-3" />
        <form
          onSubmit={submit}
          className="relative w-full rounded-2xl bg-surface-raised p-gutter shadow-e3"
          aria-label="Console login"
        >
          <h1 className="truncate text-2xl font-semibold text-ink-primary">{name}</h1>
          <h2 className="mt-block text-lg font-semibold text-ink-primary">Console locked</h2>
          <p className="mt-1 text-sm text-ink-muted">Enter the password to wake it up.</p>
          <div className="relative mt-inline">
            <Input
              type={showPw ? "text" : "password"}
              value={pw}
              autoFocus
              autoComplete="current-password"
              onChange={(e) => {
                setPw(e.target.value);
                if (err) setErr("");
              }}
              placeholder="Password"
              aria-label="Console password"
              className="h-12 pr-12 text-base"
            />
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-1.5 top-1.5"
              onClick={() => setShowPw((v) => !v)}
              title={showPw ? "Hide password" : "Show password"}
              aria-label={showPw ? "Hide password" : "Show password"}
            >
              {showPw ? <EyeOff /> : <Eye />}
            </Button>
          </div>
          {err && (
            <p className="mt-row-gap text-sm text-status-bad" role="alert">
              {err}
            </p>
          )}
          <Button type="submit" variant="primary" className="mt-inline h-12 w-full" disabled={busy || !pw} aria-label="Unlock console">
            {busy ? "Checking…" : "Unlock"}
          </Button>
        </form>
      </main>
    </div>
  );
}

function AuthProbeScreen() {
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-surface-frame" role="status">
      <div className="flex items-center gap-row-gap text-sm text-ink-muted">
        <Face slug="nobody" shape="circle" mood="working" muted size={28} />
        <span>Checking console session</span>
      </div>
    </div>
  );
}
