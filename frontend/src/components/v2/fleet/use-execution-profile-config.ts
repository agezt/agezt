// The execution-profiles data machine — ONE copy, both shells.
//
// WHY THIS EXISTS
//
// V2-3e-2b shares the rules (`lib/executionprofiles.ts`) and shares the two
// forms (`execution-profile-dialogs.tsx`) between the V2 row and the legacy
// page, and then left the reading, the drafts, the poll and the two saves
// written twice. That last copy is not harmless: the drafts' refresh rule was
// wrong in BOTH files in the same way — `reload()` assigned the new server
// values to the refs BEFORE the state updaters ran, so by the time an updater
// asked "has the operator touched this draft?" the ref already held the value
// the draft was being compared against, every draft read as touched, and no
// draft ever refreshed. A backend fold whose values arrived after mount never
// opened, and the policy dialog kept the values it was opened with.
//
// One rule, one copy. The fix lives here and cannot be half-applied again.
import * as React from "react";
import { getJSON, postJSON } from "@/app/api";
import {
  executionProfileBackendFromConfigValues,
  executionProfileBackendMerge,
  executionProfileBackendWrites,
  executionProfileEmptyBackend,
  executionProfilePolicyFromConfigValues,
  executionProfilePolicyMerge,
  executionProfilePolicyWrites,
  type ExecutionProfileBackendValues,
  type ExecutionProfileHealthReport,
  type ExecutionProfileInventory,
  type ExecutionProfilePolicyValues,
} from "@/lib/executionprofiles";

/** The poll both shells already ran — the answers here are live. */
const POLL_MS = 10000;

export function useExecutionProfileConfig(onSaveError?: (message: string) => void) {
  const [inventory, setInventory] = React.useState<ExecutionProfileInventory | null>(null);
  const [report, setReport] = React.useState<ExecutionProfileHealthReport | null>(null);
  const [policy, setPolicy] = React.useState<ExecutionProfilePolicyValues>({
    allow: "",
    deny: "",
    allowPinned: false,
    denyPinned: false,
  });
  const [draftPolicy, setDraftPolicy] = React.useState({ allow: "", deny: "" });
  const [backend, setBackend] = React.useState<ExecutionProfileBackendValues>(
    executionProfileEmptyBackend,
  );
  const [draftBackend, setDraftBackend] = React.useState<ExecutionProfileBackendValues>(
    executionProfileEmptyBackend,
  );
  const [err, setErr] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [savingPolicy, setSavingPolicy] = React.useState(false);
  const [savingBackend, setSavingBackend] = React.useState(false);
  const [showPolicy, setShowPolicy] = React.useState(false);
  const [showBackend, setShowBackend] = React.useState(false);

  // The last values the DAEMON held. Each FIELD of a draft is replaced by a
  // fresh read only when that field would write nothing — the one definition of
  // "the operator has not touched it" that cannot disagree with the Save
  // button, and the reason a Save never offers to write a value the operator
  // never edited.
  const policyRef = React.useRef(policy);
  const backendRef = React.useRef(backend);
  const onSaveErrorRef = React.useRef(onSaveError);
  onSaveErrorRef.current = onSaveError;

  async function reload() {
    setLoading(true);
    const [inv, health, configValues] = await Promise.allSettled([
      getJSON("/api/execution_profiles"),
      getJSON("/api/execution_profile_check"),
      getJSON("/api/config/values"),
    ]);
    if (inv.status === "fulfilled") setInventory(inv.value);
    if (health.status === "fulfilled") setReport(health.value);
    if (configValues.status === "fulfilled") {
      const fields = configValues.value.fields || [];
      const nextPolicy = executionProfilePolicyFromConfigValues(fields);
      const nextBackend = executionProfileBackendFromConfigValues(fields);
      // The PREVIOUS server values, captured now: a state updater runs later,
      // and by then the refs already hold the new ones — comparing against
      // those would decide every draft is touched and never refresh one.
      const prevPolicy = policyRef.current;
      const prevBackend = backendRef.current;
      setDraftPolicy((draft) => executionProfilePolicyMerge(prevPolicy, draft, nextPolicy));
      setDraftBackend((draft) => executionProfileBackendMerge(prevBackend, draft, nextBackend));
      policyRef.current = nextPolicy;
      backendRef.current = nextBackend;
      setPolicy(nextPolicy);
      setBackend(nextBackend);
    }
    const errors = [inv, health, configValues]
      .filter((r): r is PromiseRejectedResult => r.status === "rejected")
      .map((r) => (r.reason as Error).message);
    setErr(errors.length ? errors.join("; ") : null);
    setLoading(false);
  }

  function fail(e: unknown) {
    const message = (e as Error).message;
    if (onSaveErrorRef.current) onSaveErrorRef.current(message);
    else setErr(message);
  }

  async function savePolicy() {
    const writes = executionProfilePolicyWrites(policy, draftPolicy);
    if (writes.length === 0) return;
    setSavingPolicy(true);
    try {
      await Promise.all(writes.map(([name, value]) => postJSON("/api/config/set", { name, value })));
      await reload();
      setShowPolicy(false);
    } catch (e) {
      fail(e);
    } finally {
      setSavingPolicy(false);
    }
  }

  async function saveBackend() {
    const writes = executionProfileBackendWrites(backend, draftBackend);
    if (writes.length === 0) return;
    setSavingBackend(true);
    try {
      await Promise.all(writes.map(([name, value]) => postJSON("/api/config/set", { name, value })));
      await reload();
      setShowBackend(false);
    } catch (e) {
      fail(e);
    } finally {
      setSavingBackend(false);
    }
  }

  React.useEffect(() => {
    void reload();
    const id = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(id);
  }, []);

  return {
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
  };
}
