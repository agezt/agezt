// A polled read for the V2 Observe surfaces.
//
// WHY THIS EXISTS
//
// The console polls the daemon in three different shapes today: a `useEffect`
// with a `setInterval` and a `stop` flag (Mission Control), a `useEffect` with
// a `subscribe` (Runs), and a cursor pager (Runs' history). Each one re-decides
// what happens when the request fails, when it resolves after the component
// unmounted, and when the operator asks for a refresh.
//
// This is the one shape: a read that repeats on an interval, that keeps the
// LAST GOOD VALUE when a poll fails, and that reports the failure separately
// from the value.
//
// KEEPING THE LAST VALUE IS THE POINT
//
// A cockpit that zeroes its numbers when a poll blips reads as a healthy
// system with zeroes in it — which is the opposite of what the operator asked
// it. So a failed poll keeps the numbers and raises the error, and the surface
// says both: "these are the last values this page read, not a current
// reading".
import * as React from "react";
import { onSignedIn } from "@/app/api/signed-out";

export interface Polled<T> {
  /** The last value that was read successfully. Null before the first one. */
  data: T | null;
  /** The last failure, or null. */
  error: string | null;
  /** Whether a read is in flight right now. */
  loading: boolean;
  /** Read again now. */
  reload: () => void;
}

/**
 * A read that repeats every `intervalMs`.
 *
 * `key` re-runs the read when it changes — the surfaces use it for "the
 * operator asked for a different thing" (a different run, a different window)
 * and the effect treats it like a dependency.
 */
export function usePolled<T>(
  key: string,
  load: () => Promise<T>,
  intervalMs: number,
): Polled<T> {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [nonce, setNonce] = React.useState(0);

  React.useEffect(() => {
    let stopped = false;
    // An answer counts unless a newer one is already here. Dropping it as soon as a newer
    // request is on its way would leave a server slower than the interval without any.
    let started = 0;
    let shown = 0;
    setLoading(true);

    async function read() {
      const mine = ++started;
      try {
        const value = await load();
        if (stopped || mine < shown) return;
        shown = mine;
        setData(value);
        setError(null);
      } catch (e) {
        if (stopped || mine < shown) return;
        shown = mine;
        // The previous value stays. A blip is not a zero.
        setError((e as Error).message || String(e));
      } finally {
        if (!stopped) setLoading(false);
      }
    }

    void read();
    const timer = setInterval(() => void read(), intervalMs);
    // After a login the last answer is a refusal, and the next turn may be a minute away.
    const off = onSignedIn(() => void read());
    return () => {
      stopped = true;
      off();
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, intervalMs, nonce]);

  const reload = React.useCallback(() => setNonce((n) => n + 1), []);

  return { data, error, loading, reload };
}
