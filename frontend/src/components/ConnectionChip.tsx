import { useEffect, useState } from "react";
import { cn } from "@/app/utils";
import { connectionState, useEvents } from "@/app/events";

// ConnectionChip — the three-state "live / stale / disconnected" indicator
// that lives in the app header. Owns its own ticking clock so the App
// itself doesn't have to re-render every second; we re-read only the
// derived connectionState when (a) the underlying provider state changes
// (event arrives, socket opens/closes) or (b) our 1 s tick crosses the
// STALE_MS threshold.

const TICK_MS = 1_000;

const SAID = { live: "Connected", stale: "Connected, quiet", disconnected: "Not connected" } as const;

export function ConnectionChip() {
  const { connected, lastEventAt } = useEvents();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    // Re-tick every second so the age-label stays fresh. Cheap — setState of
    // a number once per second, and only this leaf component subscribes.
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const { state, label } = connectionState({ connected, lastEventAt }, now);

  return (
    <span
      className="inline-flex items-center gap-field-gap text-xs text-ink-muted"
      role="status"
      aria-live="polite"
      title={label}
      data-connection-state={state}
    >
      <span
        className={cn("size-2 rounded-full", state === "live" ? "bg-status-good" : state === "stale" ? "bg-line-control" : "bg-status-bad")}
        aria-hidden="true"
      />
      {SAID[state]}
    </span>
  );
}
