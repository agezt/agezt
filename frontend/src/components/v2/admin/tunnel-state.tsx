// How the tunnel to the outside does: its address, or why it has none.
import * as React from "react";
import { getJSON, withToken } from "@/app/api";
import type { StatusResponseTunnel } from "@/app/api/types.generated";
import { Button } from "@/components/ui/v2/button";
import type { ConfigToastFn } from "./configcenter-field";

export function TunnelState({ toast }: { toast: ConfigToastFn }) {
  const [tunnel, setTunnel] = React.useState<StatusResponseTunnel | undefined>();
  const load = React.useCallback(async () => {
    try {
      setTunnel((await getJSON("/api/status")).tunnel);
    } catch {
      // The settings below work without it, and the next look may succeed.
    }
  }, []);
  React.useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [load]);

  if (!tunnel) return null;
  if (tunnel.problem) {
    return (
      <p role="status" className="max-w-prose break-words text-sm text-status-bad">
        The tunnel does not work: {tunnel.problem}
      </p>
    );
  }
  if (!tunnel.url) {
    return (
      <p role="status" className="text-sm text-ink-muted">
        {tunnel.service} is running, but has not said its address yet.
      </p>
    );
  }
  const url = tunnel.url;
  // An address that is only guessed may belong to somebody else.
  const key = tunnel.needs_token && !tunnel.guessed ? withToken(url) : "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(key || url);
      toast(key ? "Link copied. It holds the token: treat it like a password." : "Address copied", "success");
    } catch {
      toast("The address could not be copied", "error");
    }
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-inline gap-y-field-gap text-sm">
      <div className="min-w-0 flex-1">
        <p className="break-all font-medium text-ink-primary">{url}</p>
        <p className="max-w-prose text-ink-muted">
          {tunnel.guessed && "The command printed this address. Look before you open it. "}
          {tunnel.console
            ? tunnel.no_password
              ? "Whoever has the link with the token can use this console. Set a password."
              : tunnel.needs_token
                ? "To open the console there, you need the link with the token and the password."
                : "The password opens the console there."
            : `Leads to ${tunnel.target ?? "your own command"}.`}
        </p>
      </div>
      <Button size="sm" onClick={() => void copy()}>
        {key ? "Copy link" : "Copy address"}
      </Button>
    </div>
  );
}
