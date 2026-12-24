// The Health page's rules: what a check is called here and where to act on it. The
// verdicts are the daemon's (kernel/app/health); `agt doctor` prints the same ones.
import type { HealthCheckResponseChecksItem as HealthCheck } from "@/app/api/types.generated";

const CHECKS: Record<string, { label: string; view?: string; go?: string }> = {
  "model provider": { label: "Model provider", view: "setup", go: "Setup" },
  "model readiness": { label: "Default model", view: "models", go: "Models & Keys" },
  "halt state": { label: "Daemon", view: "mission", go: "Mission Control" },
  tools: { label: "Tools" },
  channels: { label: "Channels", view: "channels", go: "Channels" },
  "network exposure": { label: "Open to the network" },
  "aws creds": { label: "AWS credentials" },
  "sandbox (warden)": { label: "Command isolation", view: "sandbox", go: "Sandbox" },
  runs: { label: "Latest runs", view: "runs", go: "Runs" },
  "provider routing": { label: "Provider failures", view: "models", go: "Models & Keys" },
  "approvals (HITL)": { label: "Approvals", view: "approvals", go: "Approvals" },
  budget: { label: "Spending limit", view: "mission", go: "Spending limit" },
  "catalog freshness": { label: "Model prices", view: "models", go: "Models & Keys" },
  webhooks: { label: "Webhooks" },
  schedules: { label: "Schedules", view: "schedules", go: "Schedules" },
  standing: { label: "Standing orders", view: "standing", go: "Standing orders" },
  agents: { label: "Agents", view: "roster", go: "Roster" },
  "guardian noise": { label: "Guardian agents", view: "roster", go: "Roster" },
  disk: { label: "Disk space", view: "backup", go: "Backup" },
  netguard: { label: "Blocked connections", view: "sandbox", go: "Sandbox" },
  ratelimit: { label: "Rate limit" },
  mesh: { label: "Other nodes", view: "connections", go: "Connections" },
  "mesh-auth": { label: "Node tokens", view: "connections", go: "Connections" },
  "mesh-hops": { label: "Delegation limit" },
  "mesh-loops": { label: "Delegation loops", view: "connections", go: "Connections" },
};

export function healthLabel(name: string): string {
  return CHECKS[name]?.label ?? name;
}

/** Where to act on a check that did not pass. */
export function healthLink(name: string): { href: string; label: string } | null {
  const c = CHECKS[name];
  return c?.view ? { href: `#${c.view}`, label: c.go ?? c.label } : null;
}

/** Failures, then warnings, then what passed; an unknown verdict is a warning. */
export function sortHealth(checks: HealthCheck[]): { problems: HealthCheck[]; passed: HealthCheck[] } {
  const rest = checks.filter((c) => c.status !== "OK");
  return {
    problems: [...rest.filter((c) => c.status === "FAIL"), ...rest.filter((c) => c.status !== "FAIL")],
    passed: checks.filter((c) => c.status === "OK"),
  };
}
