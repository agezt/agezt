import { Face } from "@/components/Face";
import type { FaceMood } from "@/lib/agent";

const MOOD: Record<"running" | "sleeping" | "paused" | "retired", FaceMood> = {
  running: "working",
  sleeping: "asleep",
  paused: "asleep",
  retired: "asleep",
};

// AgentAvatar is an agent's face where a page knows the agent's state. It is always
// drawn beside the agent's name, so it stays hidden from assistive technology.
export function AgentAvatar({
  slug,
  size = 32,
  status,
  className,
}: {
  slug: string;
  name?: string;
  size?: number;
  status?: "running" | "sleeping" | "paused" | "retired";
  className?: string;
}) {
  return (
    <Face
      slug={slug}
      size={size}
      mood={status ? MOOD[status] : "idle"}
      muted={status === "retired"}
      className={className}
    />
  );
}
