// Where an agent's work can run: on this computer, in a sandbox, in a container, elsewhere.
// Two groups answer the question, ready or not, and the checks below say what to fix.
import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/app/utils";
import { useUI } from "@/components/feedback";
import { Page, EmptyState, ErrorState, LoadingState, Section } from "@/components/ui/v2/page";
import { Badge, Button, type BadgeTone } from "@/components/ui/v2/button";
import { Disclosure } from "@/components/ui/v2/disclosure";
import {
  ExecutionBackendDialog,
  ExecutionPolicyDialog,
} from "@/components/v2/fleet/execution-profile-dialogs";
import { Facts, ReloadButton } from "@/components/v2/fleet/parts";
import { useExecutionProfileConfig } from "@/components/v2/fleet/use-execution-profile-config";
import { plain } from "@/components/v2/fleet/words";
import {
  checksByProfileID,
  checkStatusTone,
  executionProfileCheckSplit,
  executionProfileHost,
  type ExecutionProfile,
  type ExecutionProfileCheck,
} from "@/lib/executionprofiles";
import type { Tone } from "@/lib/tone";

const BADGE_TONE: Record<Tone, BadgeTone> = {
  muted: "neutral",
  accent: "accent",
  good: "good",
  warn: "warn",
  bad: "bad",
};

/** "not_routed" is how the daemon spells it. */
const words = (text?: string | null) => plain((text || "").replace(/_/g, " "));

export function ExecutionProfilesV2() {
  const ui = useUI();
  const {
    inventory,
    report,
    policy,
    draftPolicy,
    setDraftPolicy,
    backend,
    draftBackend,
    setDraftBackend,
    err,
    loading,
    savingPolicy,
    savingBackend,
    showPolicy,
    setShowPolicy,
    showBackend,
    setShowBackend,
    reload,
    savePolicy,
    saveBackend,
  } = useExecutionProfileConfig((message) => ui.toast(message, "error"));
  const [openIds, setOpenIds] = React.useState<Record<string, boolean>>({});

  const checks = report?.checks || [];
  const byProfile = checksByProfileID(checks);
  const routable = new Set(report?.routable_run_profiles || []);
  const profiles = inventory?.profiles || [];
  const host = executionProfileHost(inventory);
  const { problems, passing } = executionProfileCheckSplit(checks);
  // A warning about a place no run can use is not a problem yet; a failure always is.
  const pressing = problems.filter((c) => c.status === "fail" || !c.profile_id || routable.has(c.profile_id));
  const later = problems.filter((c) => !pressing.includes(c));
  const groups = [
    { title: "Ready to use", rows: profiles.filter((p) => routable.has(p.id || "")) },
    { title: "Not available for runs", rows: profiles.filter((p) => !routable.has(p.id || "")) },
  ];

  return (
    <Page
      title="Execution Profiles"
      description={host ? `Where an agent can work, on this ${host} computer or away from it.` : "Where an agent can work."}
      actions={
        <>
          <ReloadButton onClick={() => void reload()} loading={loading} />
          <Button onClick={() => setShowPolicy(true)}>Run policy</Button>
          <Button onClick={() => setShowBackend(true)}>Set up</Button>
        </>
      }
    >
      {err ? (
        <ErrorState title="The execution profiles could not be read" message={err} onRetry={() => void reload()} />
      ) : !inventory || !report ? (
        <LoadingState label="Execution profiles" />
      ) : (
        <>
          {profiles.length === 0 && (
            <EmptyState
              title="No execution profiles"
              description="This system offers no place to run an agent. It may have been built without one."
            />
          )}
          {groups.map(
            (g) =>
              g.rows.length > 0 && (
                <Section key={g.title} title={g.title} aside={g.rows.length}>
                  <ul aria-label={g.title} className="divide-y divide-line-subtle">
                    {g.rows.map((profile) => {
                      const id = profile.id || "profile";
                      return (
                        <ProfileRow
                          key={id}
                          profile={profile}
                          ready={routable.has(id)}
                          checks={byProfile[id] || []}
                          open={!!openIds[id]}
                          onToggle={() => setOpenIds((m) => ({ ...m, [id]: !m[id] }))}
                        />
                      );
                    })}
                  </ul>
                </Section>
              ),
          )}

          <Section title="Health checks" aside={pressing.length > 0 ? `${pressing.length} to look at` : undefined}>
            {checks.length === 0 ? (
              <p className="text-sm text-ink-muted">Nothing was checked.</p>
            ) : (
              <>
                {pressing.length === 0 ? (
                  <p className="text-sm text-ink-secondary">Nothing is wrong with the ones a run can use.</p>
                ) : (
                  <ul aria-label="Checks to look at" className="divide-y divide-line-subtle">
                    {pressing.map((check) => (
                      <CheckLine key={check.id || `${check.profile_id}-${check.title}`} check={check} />
                    ))}
                  </ul>
                )}
                {later.length > 0 && (
                  <Disclosure summary={`${later.length} about the ones a run cannot use`} summaryClassName="-ml-1.5 w-fit text-ink-muted">
                    <ul aria-label="Checks of the ones a run cannot use" className="divide-y divide-line-subtle">
                      {later.map((check) => (
                        <CheckLine key={check.id || `${check.profile_id}-${check.title}`} check={check} />
                      ))}
                    </ul>
                  </Disclosure>
                )}
                {passing.length > 0 && (
                  <Disclosure summary={`${passing.length} passed`} summaryClassName="-ml-1.5 w-fit text-ink-muted">
                    <ul aria-label="Checks that passed" className="divide-y divide-line-subtle">
                      {passing.map((check) => (
                        <CheckLine key={check.id || `${check.profile_id}-${check.title}`} check={check} />
                      ))}
                    </ul>
                  </Disclosure>
                )}
              </>
            )}
          </Section>
        </>
      )}

      <ExecutionPolicyDialog
        open={showPolicy}
        onOpenChange={setShowPolicy}
        policy={policy}
        draft={draftPolicy}
        onDraft={setDraftPolicy}
        saving={savingPolicy}
        onSave={() => void savePolicy()}
        selectable={report?.routable_run_profiles || []}
      />

      <ExecutionBackendDialog
        open={showBackend}
        onOpenChange={setShowBackend}
        backend={backend}
        draft={draftBackend}
        onDraft={setDraftBackend}
        saving={savingBackend}
        onSave={() => void saveBackend()}
      />
    </Page>
  );
}

function ProfileRow({
  profile,
  ready,
  checks,
  open,
  onToggle,
}: {
  profile: ExecutionProfile;
  ready: boolean;
  checks: ExecutionProfileCheck[];
  open: boolean;
  onToggle: () => void;
}) {
  const id = React.useId();
  const asked = profile.requested_isolation || "unknown";
  const gets = profile.effective_isolation || "unknown";
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-labelledby={id}
        onClick={onToggle}
        className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-inline rounded-lg px-2 py-inline text-left outline-none transition-colors hover:bg-surface-sunken focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
            <span id={id} className="min-w-0 break-words font-medium text-ink-primary">
              {profile.name || profile.id || "No name"}
            </span>
            {ready && profile.degraded && <Badge tone="warn">Degraded</Badge>}
            {profile.experimental && <Badge>Experimental</Badge>}
          </span>
          {profile.summary && <span className="block text-sm text-ink-secondary">{profile.summary}</span>}
          {profile.degrade_reason && <span className="block text-sm text-ink-muted">{plain(profile.degrade_reason)}</span>}
        </span>
        <ChevronDown className={cn("mt-1 size-4 shrink-0 text-ink-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="grid gap-block pb-gutter pt-field-gap">
          <Facts
            rows={[
              ["ID", profile.id && <code className="font-mono text-xs">{profile.id}</code>],
              ["State", words(profile.status) || "Not known"],
              ["Runs go here", profile.routed ? "Yes" : "No"],
              ["Isolation", asked === gets ? words(gets) : `Asked for ${words(asked).toLowerCase()}, gets ${words(gets).toLowerCase()}`],
              ["Tools", (profile.tools || []).join(", ")],
              ["Runs with", (profile.backends || []).join(", ")],
              ["Limits", (profile.limits || []).join(", ")],
              ["Files", plain(profile.filesystem)],
              ["Network", plain(profile.network)],
              ["Secrets", plain(profile.secrets)],
              ["Afterwards", plain(profile.cleanup)],
            ]}
          />
          {checks.length > 0 && (
            <ul aria-label={`Checks of ${profile.name || profile.id}`} className="divide-y divide-line-subtle border-t border-line-subtle">
              {checks.map((check) => (
                <CheckLine key={check.id || check.title} check={check} />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function CheckLine({ check }: { check: ExecutionProfileCheck }) {
  const tone = checkStatusTone(check.status);
  return (
    <li className="py-field-gap text-sm">
      <p className="flex flex-wrap items-center gap-x-row-gap gap-y-1">
        <span className="min-w-0 break-words text-ink-primary">{plain(check.title || check.profile_id || "check")}</span>
        {tone !== "good" && <Badge tone={BADGE_TONE[tone]}>{plain(check.status || "unknown")}</Badge>}
      </p>
      {check.detail && <p className="break-words text-ink-muted">{check.detail}</p>}
      {check.backend && check.status === "ok" && (
        <p className="text-ink-muted">
          {check.backend} {check.backend_available ? "is on this computer" : "was not found on this computer"}
          {check.routed ? ", and runs go to it" : ""}
        </p>
      )}
      {check.next && (
        <p className="break-words text-ink-secondary">
          <span className="font-medium text-ink-primary">To fix it: </span>
          {check.next}
        </p>
      )}
    </li>
  );
}
