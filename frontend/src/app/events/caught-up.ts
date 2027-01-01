import { useEffect, useRef } from "react";
import { useEvents } from "@/app/events";

/**
 * useCaughtUp reads again when the stream comes back: what happened while it was away was
 * never sent to this page. A page that opens with the stream already there reads once, by
 * itself.
 */
export function useCaughtUp(read: () => void): void {
  const { connected } = useEvents();
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  }, [read]);
  const was = useRef(connected);
  useEffect(() => {
    if (connected && !was.current) latest.current();
    was.current = connected;
  }, [connected]);
}
