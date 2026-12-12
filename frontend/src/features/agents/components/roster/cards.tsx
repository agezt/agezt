import type { ReactNode } from "react";
import { Bot, ShieldCheck } from "lucide-react";
import { cn } from "@/app/utils";
import { agentIdentityKind, type AgentProfile } from "@/lib/agentshared";

// The roster card's own pills. The impact list and the cleanup toggle that used
// to live here moved to `components/v2/fleet/roster-dialogs.tsx` with the two
// confirmations that draw them (V2-3e-6a) — one implementation, both shells.

export function AgentKindBadge({ profile }: { profile: AgentProfile }) {
  const kind = agentIdentityKind(profile);
  if (kind === "system") {
    return (
      <IdentityPill className="bg-accent/15 text-accent" title="Shipped internal guardian — protected from removal">
        <ShieldCheck className="h-2.5 w-2.5" /> guardian
      </IdentityPill>
    );
  }
  if (kind === "subagent") {
    return (
      <IdentityPill className="bg-good/10 text-good" title="Managed sub-agent — woken by its parent/owner agent">
        <Bot className="h-2.5 w-2.5" /> managed sub-agent
      </IdentityPill>
    );
  }
  return (
    <IdentityPill title="User-created custom agent identity">
      <Bot className="h-2.5 w-2.5" /> custom
    </IdentityPill>
  );
}

export function IdentityPill({ children, className, title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn("inline-flex items-center gap-1 rounded-full bg-panel px-1.5 py-0.5 text-xs font-medium text-muted", className)}
    >
      {children}
    </span>
  );
}
