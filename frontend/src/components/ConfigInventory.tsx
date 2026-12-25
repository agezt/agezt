// What the daemon runs with right now: the settings that reached it by name, the folders it
// uses and a few facts. It answers "does AGEZT see what I set?", which the forms of the
// Config Center cannot, because a setting can also come from the environment.
import type { ReactNode } from "react";
import { LoadingState } from "@/components/ui/v2/page";
import { ErrorText } from "@/components/JsonView";
import { usePanel } from "@/lib/usePanel";

// The first group with a matching word wins, so the narrow ones stand before the broad ones
// ("ALLOW" of safety before "HTTP" of tools).
const CATEGORIES: { label: string; match: string[] }[] = [
  { label: "Provider and model", match: ["PROVIDER", "MODEL", "OLLAMA", "CATALOG", "PRICING", "CONTEXT"] },
  { label: "Channels", match: ["TELEGRAM", "SLACK", "DISCORD", "MATRIX", "EMAIL", "SMS", "WHATSAPP", "TEAMS", "WEBHOOK", "HOMEASSISTANT", "CHANNEL"] },
  { label: "Access", match: ["WEB_ADDR", "WEB_ALLOWED_HOSTS", "WEB_PASSWORD", "TUNNEL", "API_ADDR", "REST", "MULTITENANT", "PEERS", "MESH"] },
  { label: "Work and learning", match: ["SCHEDULE", "STANDING", "PULSE", "FORGE", "MEMORY", "REFLECT", "BRIEF", "WORLD", "SKILL"] },
  { label: "Safety", match: ["ALLOW_ALL", "EDICT", "APPROVAL", "ANOMALY", "HTTP_ALLOW", "BROWSER_ALLOW", "AWS", "FORCE_START"] },
  { label: "Tools and plugins", match: ["CODING", "ACP", "PLUGIN", "BROWSER", "HTTP", "TOOL", "ENV_INJECT", "ARTIFACT"] },
];
const OTHER = "Other";

function categorize(key: string): string {
  const k = key.replace(/^AGEZT_/, "");
  return CATEGORIES.find((c) => c.match.some((m) => k.includes(m)))?.label ?? OTHER;
}

export function ConfigInventory() {
  const { data, error } = usePanel<Record<string, any>>("/api/config");
  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <LoadingState label="Configuration" />;
  return <ConfigBody d={data} />;
}

function ConfigBody({ d }: { d: Record<string, any> }) {
  const set = Object.keys(d.env || {})
    .filter((k) => d.env[k])
    .sort();
  const groups = [...CATEGORIES.map((c) => c.label), OTHER]
    .map((label) => ({ label, keys: set.filter((k) => categorize(k) === label) }))
    .filter((g) => g.keys.length > 0);
  const paths = Object.entries((d.paths || {}) as Record<string, unknown>);
  const routing = Object.keys((d.routing || {}) as Record<string, unknown>);
  return (
    <div className="flex flex-col gap-section">
      <Facts
        label="Facts"
        rows={[
          ["Model", d.model || "None"],
          ["System prompt", d.system_prompt_set ? "Set" : "None"],
          ["Tools", d.tool_count ?? "Not known"],
          ["Plugins", d.plugin_count ?? "Not known"],
          ["When something needs your yes", d.ask_policy || "Not known"],
        ]}
      />
      <section aria-label="Settings it was given" className="flex flex-col gap-row-gap">
        <h3 className="text-base font-semibold text-ink-primary">Settings it was given</h3>
        {groups.length === 0 ? (
          <p className="text-sm text-ink-muted">None.</p>
        ) : (
          <Facts label="Names of the settings" mono rows={groups.map((g) => [g.label, g.keys.join(", ")])} />
        )}
      </section>
      {paths.length > 0 && (
        <section aria-label="Folders and files" className="flex flex-col gap-row-gap">
          <h3 className="text-base font-semibold text-ink-primary">Folders and files</h3>
          <Facts label="Paths" mono rows={paths.map(([k, v]) => [k.replaceAll("_", " "), String(v)])} />
        </section>
      )}
      {routing.length > 0 && (
        <p className="text-sm text-ink-muted">
          Routing is set for <span className="font-mono text-xs">{routing.join(", ")}</span>.
        </p>
      )}
    </div>
  );
}

function Facts({ label, rows, mono }: { label: string; rows: [string, ReactNode][]; mono?: boolean }) {
  return (
    <dl aria-label={label} className="grid gap-x-block gap-y-field-gap text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-muted">{k}</dt>
          <dd className={mono ? "mb-field-gap break-words font-mono text-xs leading-5 text-ink-secondary [overflow-wrap:anywhere] sm:mb-0" : "mb-field-gap text-ink-primary sm:mb-0"}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
