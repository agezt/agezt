import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import { useEvents } from "@/app/events";
import { useUI } from "@/components/feedback";
import { useAgents } from "@/components/v2/observe/people";
import { cn } from "@/app/utils";
import {
  notifyEnabled,
  setNotifyEnabled,
  notifySupported,
  notifyPermission,
  notifyEventClassify,
} from "@/lib/notify";

// useDesktopNotifications fires a browser notification for each high-signal event
// (approval/failure/halt/budget) while the operator has opted in AND granted
// permission. Subscribes to the LIVE stream only (no journal backfill), so it
// never replays old events on load. Mounted once near the app root.
function useDesktopNotifications(enabled: boolean) {
  const { name } = useAgents();
  const { subscribe } = useEvents();
  useEffect(() => {
    if (!enabled) return;
    return subscribe((e) => {
      if (!notifyEnabled() || notifyPermission() !== "granted") return;
      const n = notifyEventClassify(e, name);
      if (!n) return;
      try {
        const note = new Notification(n.title, { body: n.body, tag: n.tag });
        note.onclick = () => {
          window.focus();
          if (location.hash.replace(/^#\/?/, "") !== n.hash) location.hash = n.hash;
          note.close();
        };
      } catch {
        /* a browser that throws on construction — give up silently */
      }
    });
  }, [subscribe, enabled, name]);
}

// NotifyToggle is the header control to turn proactive desktop notifications on
// or off. Enabling requests Notification permission (a user gesture); the icon
// reflects on / off / blocked. It also drives the firing hook via shared state.
export function NotifyToggle() {
  const ui = useUI();
  const [on, setOn] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission>("default");

  useEffect(() => {
    setOn(notifyEnabled());
    setPerm(notifyPermission());
  }, []);

  useDesktopNotifications(on && perm === "granted");

  if (!notifySupported()) return null;

  async function toggle() {
    if (on) {
      setNotifyEnabled(false);
      setOn(false);
      ui.toast("Desktop notifications off", "success");
      return;
    }
    let p = notifyPermission();
    if (p === "default") {
      p = await Notification.requestPermission();
      setPerm(p);
    }
    if (p !== "granted") {
      ui.toast("Notifications are blocked in your browser settings", "error");
      return;
    }
    setNotifyEnabled(true);
    setOn(true);
    ui.toast("Desktop notifications on: for approvals, failures and when everything stops", "success");
  }

  const blocked = perm === "denied";
  const Icon = blocked ? BellOff : on ? BellRing : Bell;
  return (
    <button
      onClick={toggle}
      disabled={blocked}
      title={
        blocked
          ? "Notifications blocked in browser settings"
          : on
            ? "Desktop notifications are on"
            : "Turn on desktop notifications"
      }
      aria-label="Toggle desktop notifications"
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-control outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring",
        blocked
          ? "text-ink-muted opacity-60"
          : on
            ? "text-accent"
            : "text-ink-muted hover:text-ink-primary",
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
