// V2 Setup — Admin › Setup (V2-3h).
//
// WHY THIS EXISTS
//
// Setup is the first-run wizard: sync the model catalog, set the console
// password, add a provider key, pick a model, build the fallback ladder /
// routing and optionally wire Telegram. The legacy page answered with glass
// cards, a legacy `<Button>` / `<Badge>` / `<Input>` vocabulary and every rule
// copied inline (the six steps, their arithmetic, the submit payloads, the
// input checks and the "what just happened" line).
//
// This is the same contract on the V2 layer:
//
//   - the rules moved UP to `lib/setup.ts` (R2) and the legacy page reads the
//     same copy: the step list and its arithmetic, the provider ranking, the
//     fallback ladder, the task routing merge, the checks and the payloads;
//   - the four check calls, the progress bar and the stepper are the V2
//     primitives (`Badge`, `Button`, `Page`);
//   - the provider key field and the ChatGPT sign-in card are the shared
//     `components/apikeys` widgets (one implementation, both shells);
//   - the wizard renders as a plain view under `<Page title="Setup">` and as
//     the full-screen first-run overlay when the App shell asks for it.
import * as React from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LockKeyhole,
  Plus,
  RefreshCw,
  Route,
  Search,
  Send,
  ShieldCheck,
  Wand2,
  Waypoints,
  X,
} from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { useUI } from "@/components/ui/feedback";
import { Badge, Button } from "@/components/ui/v2/button";
import { Page } from "@/components/ui/v2/page";
import { ApiKeyField, ChatGPTSignInCard } from "@/components/apikeys/index";
import {
  DEFAULT_WEB_PASSWORD,
  SETUP_CHATGPT_READY_TEXT,
  SETUP_KEYLESS_READY_TEXT,
  SETUP_KEY_SAVED_READY_TEXT,
  SETUP_OVERLAY_DETAIL,
  SETUP_OVERLAY_HEADING,
  SETUP_READY_TEXT,
  SETUP_STEPS,
  SETUP_STEP_COUNT,
  SETUP_STEP_ORDER,
  SETUP_STORED_READY_TEXT,
  defaultSetupFallbacks,
  providerKeyEnv,
  rankProviders,
  setupFallbackCandidates,
  setupKeyAddBody,
  setupKeyProblem,
  setupModelChain,
  setupModelConfigBody,
  setupPasswordConfigBody,
  setupPasswordProblem,
  setupPreviousStep,
  setupProviderBadge,
  setupProviderConfigBody,
  setupRoutingPlan,
  setupRoutingProblem,
  setupStepDetail,
  setupStepIndex,
  setupStepNumber,
  setupStepProgress,
  setupStepTitle,
  setupTaskSelection,
  setupTelegramAccountBodies,
  setupTelegramProblem,
  type SetupCatalog,
  type SetupChainsResp,
  type SetupProvider,
  type SetupRoutingMode,
  type SetupRoutingResp,
  type SetupStep,
} from "@/lib/setup";

const INPUT_CLASS =
  "h-control w-full rounded-control border border-line-control bg-surface-inset px-inline text-sm text-ink-primary outline-none placeholder:text-ink-muted focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50";

export function SetupV2({
  overlay = false,
  onDone,
  onSkip,
}: {
  /** rendered as a full-screen first-run layer (vs the plain nav view) */
  overlay?: boolean;
  onDone?: () => void;
  onSkip?: () => void;
}) {
  const ui = useUI();
  const [cat, setCat] = React.useState<SetupCatalog | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [step, setStep] = React.useState<SetupStep>("catalog");
  const [query, setQuery] = React.useState("");
  const [picked, setPicked] = React.useState<SetupProvider | null>(null);
  const [keyVal, setKeyVal] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [selectedModel, setSelectedModel] = React.useState("");
  const [fallbackModels, setFallbackModels] = React.useState<string[]>([]);
  const [fallbackInitFor, setFallbackInitFor] = React.useState("");
  const [routingMode, setRoutingMode] = React.useState<SetupRoutingMode>("tasks");
  const [routingInfo, setRoutingInfo] = React.useState<SetupRoutingResp | null>(null);
  const [chainsInfo, setChainsInfo] = React.useState<SetupChainsResp | null>(null);
  const [routingTasks, setRoutingTasks] = React.useState<string[]>([]);
  const [providerReadyText, setProviderReadyText] = React.useState(SETUP_READY_TEXT);
  const [telegramToken, setTelegramToken] = React.useState("");
  const [telegramChatID, setTelegramChatID] = React.useState("");
  const [pwVal, setPwVal] = React.useState("");
  const [pwVal2, setPwVal2] = React.useState("");

  const loadCatalog = React.useCallback(async () => {
    setLoading(true);
    try {
      const c = await getJSON("/api/catalog");
      setCat(c);
      // Skip straight past steps already satisfied so a re-open isn't tedious.
      if ((c.providers?.length ?? 0) > 0) setStep((s) => (s === "catalog" ? "access" : s));
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }, [ui]);

  React.useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const providers = React.useMemo(
    () => rankProviders(cat?.providers || [], query),
    [cat, query],
  );
  const fallbackCandidates = React.useMemo(
    () => setupFallbackCandidates(cat, picked?.id || "", selectedModel),
    [cat, picked?.id, selectedModel],
  );
  const effectiveFallbackModels = React.useMemo(
    () =>
      fallbackModels.length || fallbackInitFor === selectedModel
        ? fallbackModels
        : defaultSetupFallbacks(fallbackCandidates),
    [fallbackCandidates, fallbackInitFor, fallbackModels, selectedModel],
  );
  const modelChain = React.useMemo(
    () => setupModelChain(selectedModel, effectiveFallbackModels),
    [selectedModel, effectiveFallbackModels],
  );
  const routeTaskChoices = React.useMemo(
    () => setupTaskSelection(routingInfo?.task_types),
    [routingInfo?.task_types],
  );
  const effectiveRoutingTasks = React.useMemo(
    () =>
      routingTasks.length ? routingTasks : setupTaskSelection(routingInfo?.task_types),
    [routingInfo?.task_types, routingTasks],
  );
  const pickedKeyEnv = picked ? providerKeyEnv(picked) : null;
  const currentStep = SETUP_STEPS[Math.min(setupStepIndex(step), SETUP_STEP_COUNT - 1)];

  React.useEffect(() => {
    if (providers.length === 0) {
      if (query.trim()) setPicked(null);
      return;
    }
    if (!picked || !providers.some((p) => p.id === picked.id)) setPicked(providers[0]);
  }, [picked, providers, query]);

  React.useEffect(() => {
    if (step !== "routing" || !selectedModel || fallbackInitFor === selectedModel) return;
    setFallbackModels(defaultSetupFallbacks(fallbackCandidates));
    setFallbackInitFor(selectedModel);
  }, [fallbackCandidates, fallbackInitFor, selectedModel, step]);

  React.useEffect(() => {
    if (step !== "routing") return;
    let live = true;
    getJSON("/api/routing")
      .then((r) => {
        if (!live) return;
        setRoutingInfo(r);
        setRoutingTasks((cur) => (cur.length ? cur : setupTaskSelection(r.task_types)));
      })
      .catch(() => {
        if (live) setRoutingTasks((cur) => (cur.length ? cur : setupTaskSelection(undefined)));
      });
    getJSON("/api/chains")
      .then((c) => {
        if (live) setChainsInfo(c);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [step]);

  async function syncCatalog() {
    setBusy(true);
    try {
      await postJSON("/api/catalog/sync", {});
      await loadCatalog();
      setStep("access");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  // Called by the ChatGPT sign-in card after a successful OAuth. Picks the
  // chatgpt provider, reloads the catalog, and advances the wizard to the
  // model step (NOT routing — the operator still picks the model).
  const onChatGPTConnected = React.useCallback(async () => {
    setBusy(true);
    try {
      const fresh = await getJSON("/api/catalog").catch(() => null);
      if (fresh) {
        setCat(fresh);
        const gpt = fresh.providers?.find((p: SetupProvider) => p.id === "chatgpt");
        if (gpt) setPicked(gpt);
      }
      setSelectedModel("");
      setProviderReadyText(SETUP_CHATGPT_READY_TEXT);
      setStep("model");
    } finally {
      setBusy(false);
    }
  }, []);

  async function activatePickedProvider(readyText: string) {
    if (!picked) return;
    setBusy(true);
    try {
      await postJSON("/api/config/set", setupProviderConfigBody(picked.id));
      await postJSON("/api/provider/reload", {});
      const fresh = await getJSON("/api/catalog").catch(() => null);
      if (fresh) {
        setCat(fresh);
        setPicked(fresh.providers?.find((p: SetupProvider) => p.id === picked.id) || picked);
      }
      setProviderReadyText(readyText);
      setStep("model");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function applyKey() {
    if (!picked) return;
    if (picked.credentialed) {
      await activatePickedProvider(SETUP_STORED_READY_TEXT);
      return;
    }
    const env = pickedKeyEnv;
    if (env) {
      const key = keyVal.trim();
      const problem = setupKeyProblem(key);
      if (problem) {
        ui.toast(problem, "error");
        return;
      }
      setBusy(true);
      try {
        await postJSON("/api/provider/keys/add", setupKeyAddBody(picked.id, env, key));
        await postJSON("/api/config/set", setupProviderConfigBody(picked.id));
        await postJSON("/api/provider/reload", {});
        const fresh = await getJSON("/api/catalog").catch(() => null);
        if (fresh) {
          setCat(fresh);
          setPicked(fresh.providers?.find((p: SetupProvider) => p.id === picked.id) || picked);
        }
        setProviderReadyText(SETUP_KEY_SAVED_READY_TEXT);
        setKeyVal("");
        setStep("model");
      } catch (e) {
        ui.toast((e as Error).message, "error");
      } finally {
        setBusy(false);
      }
      return;
    }
    // Keyless/local provider (e.g. Ollama): just pin it.
    await activatePickedProvider(SETUP_KEYLESS_READY_TEXT);
  }

  async function applyModel(modelId: string) {
    setBusy(true);
    try {
      await postJSON("/api/config/set", setupModelConfigBody(modelId));
      setSelectedModel(modelId);
      setStep("routing");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  function toggleFallback(id: string) {
    setFallbackInitFor(selectedModel);
    setFallbackModels((cur) => {
      const base =
        cur.length || fallbackInitFor === selectedModel
          ? cur
          : defaultSetupFallbacks(fallbackCandidates);
      return base.includes(id) ? base.filter((m) => m !== id) : [...base, id];
    });
  }

  function toggleTask(task: string) {
    setRoutingTasks((cur) => {
      const base = cur.length ? cur : setupTaskSelection(routingInfo?.task_types);
      return base.includes(task) ? base.filter((t) => t !== task) : [...base, task];
    });
  }

  async function applyRouting() {
    if (!selectedModel) {
      ui.toast("pick a model first", "error");
      setStep("model");
      return;
    }
    const problem = setupRoutingProblem(routingMode, effectiveRoutingTasks);
    if (problem) {
      ui.toast(problem, "error");
      return;
    }
    if (routingMode === "simple") {
      setStep("telegram");
      return;
    }
    setBusy(true);
    try {
      const plan = setupRoutingPlan(
        chainsInfo,
        routingInfo,
        routingMode,
        modelChain,
        effectiveRoutingTasks,
      );
      await postJSON("/api/chains/set", plan.chainsBody);
      setChainsInfo({ chains: plan.chainsBody.chains, default: plan.chainsBody.default });
      if (plan.routingBody) {
        await postJSON("/api/routing/set", plan.routingBody);
        setRoutingInfo({
          task_types: routingInfo?.task_types ?? null,
          chains: plan.routingBody.chains,
        });
      }
      setStep("telegram");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function applyPassword() {
    const problem = setupPasswordProblem(pwVal, pwVal2);
    if (problem) {
      ui.toast(problem, "error");
      return;
    }
    setBusy(true);
    try {
      await postJSON("/api/config/set", setupPasswordConfigBody(pwVal.trim()));
      setPwVal("");
      setPwVal2("");
      setStep("provider");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function applyDefaultPassword() {
    setPwVal("");
    setPwVal2("");
    setStep("provider");
  }

  // commitTelegram is the per-field submit handed to ApiKeyField — fires when
  // the operator presses Enter or clicks Save. Setting the trimmed value into
  // state lets applyTelegram() (which validates both fields together) run.
  function commitTelegram(value: string) {
    setTelegramToken(value);
  }

  async function applyTelegram() {
    const token = telegramToken.trim();
    const chat = telegramChatID.trim();
    if (!token && !chat) {
      setStep("done");
      return;
    }
    const problem = setupTelegramProblem(telegramToken, telegramChatID);
    if (problem) {
      ui.toast(problem, "error");
      return;
    }
    setBusy(true);
    try {
      for (const body of setupTelegramAccountBodies(token, chat)) {
        await postJSON("/api/channel/account/set", body);
      }
      setTelegramToken("");
      setTelegramChatID("");
      setStep("done");
    } catch (e) {
      ui.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  function goBack() {
    const prev = setupPreviousStep(step);
    if (prev) setStep(prev);
  }

  function finishSetup() {
    if (onDone) {
      onDone();
      return;
    }
    // Drop the operator on the Overview (system health / dashboard), the
    // closest "ready to use" landing surface.
    if (location.hash.replace(/^#\/?/, "") !== "overview") location.hash = "overview";
  }

  const body = (
    <div className="mx-auto grid w-full max-w-5xl gap-block p-block lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="rounded-control border border-line-subtle bg-surface-raised p-block shadow-e1">
        <div className="flex items-start gap-row-gap">
          <div className="flex size-9 items-center justify-center rounded-control bg-accent/10 text-accent">
            <Wand2 className="size-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold leading-tight text-ink-primary">
              {SETUP_OVERLAY_HEADING}
            </h2>
            <p className="mt-1 text-xs text-ink-muted">{SETUP_OVERLAY_DETAIL}</p>
          </div>
        </div>

        <div className="mt-block rounded-control border border-line-subtle bg-surface-sunken px-inline py-row-gap">
          <div className="flex items-center justify-between gap-row-gap text-xs">
            <span className="font-medium text-ink-muted">
              Step {setupStepNumber(step)} / {SETUP_STEP_COUNT}
            </span>
            {step === "done" ? (
              <Badge tone="good">done</Badge>
            ) : (
              <Badge tone="accent">{currentStep.label}</Badge>
            )}
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line-subtle">
            <div
              className="h-full rounded-full bg-accent transition-all"
              style={{ width: `${setupStepProgress(step)}%` }}
            />
          </div>
        </div>

        <Stepper step={step} />
        {overlay && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-block"
            onClick={onSkip}
            aria-label="Skip setup"
          >
            <X className="size-3.5" /> Skip for now
          </Button>
        )}
      </aside>

      <div className="flex min-w-0 flex-col gap-block">
        <div className="flex flex-wrap items-center gap-row-gap">
          {step !== "catalog" && step !== "done" && (
            <Button size="sm" variant="ghost" onClick={goBack} aria-label="Back">
              <ArrowLeft className="size-3.5" /> Back
            </Button>
          )}
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase text-ink-muted">
              {setupStepDetail(step)}
            </div>
            <h3 className="font-display text-xl font-semibold leading-tight text-ink-primary">
              {setupStepTitle(step)}
            </h3>
          </div>
        </div>

        <div className="flex flex-col gap-block">
          {step === "catalog" && (
            <Card title="Model catalog">
              <p className="text-sm text-ink-muted">
                One-time offline sync of the provider/model list. No key needed.
              </p>
              <div className="mt-2 flex items-center gap-row-gap">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void syncCatalog()}
                  disabled={busy}
                  aria-label="Sync catalog"
                >
                  <RefreshCw className={cn("size-3.5", busy && "animate-spin")} /> Sync
                  models.dev
                </Button>
                {loading && <span className="text-xs text-ink-muted">checking…</span>}
              </div>
            </Card>
          )}

          {step === "access" && (
            <Card title="Console access">
              <div className="grid gap-block md:grid-cols-[1fr_1fr]">
                <div className="rounded-control border border-accent/40 bg-accent/5 p-block">
                  <div className="flex items-center gap-row-gap text-sm font-medium text-ink-primary">
                    <ShieldCheck className="size-4 text-accent" />
                    Default local password
                  </div>
                  <p className="mt-1 text-sm text-ink-muted">
                    The loopback console starts with{" "}
                    <code className="rounded bg-surface-sunken px-1 font-mono text-ink-primary">
                      {DEFAULT_WEB_PASSWORD}
                    </code>
                    . You can keep it for first run or replace it now.
                  </p>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void applyDefaultPassword()}
                    className="mt-3"
                    aria-label="Keep default password"
                  >
                    Keep default <ArrowRight className="size-3.5" />
                  </Button>
                </div>
                <div className="rounded-control border border-line-default bg-surface-sunken p-block">
                  <div className="flex items-center gap-row-gap text-sm font-medium text-ink-primary">
                    <LockKeyhole className="size-4 text-accent" />
                    Choose password
                  </div>
                  <div className="mt-2 flex flex-col gap-row-gap">
                    <input
                      type="password"
                      value={pwVal}
                      onChange={(e) => setPwVal(e.target.value)}
                      placeholder="new console password"
                      aria-label="Console password"
                      className={INPUT_CLASS}
                    />
                    <input
                      type="password"
                      value={pwVal2}
                      onChange={(e) => setPwVal2(e.target.value)}
                      placeholder="repeat password"
                      aria-label="Repeat console password"
                      className={INPUT_CLASS}
                    />
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void applyPassword()}
                      disabled={busy}
                      aria-label="Set console password"
                    >
                      {busy ? (
                        <RefreshCw className="size-3.5 animate-spin" />
                      ) : (
                        <ArrowRight className="size-3.5" />
                      )}{" "}
                      Set and continue
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {step === "provider" && (
            <Card title="Choose a provider">
              {/* Independent ChatGPT sign-in card. Same component Models & Keys
                  uses; OAuth completion picks chatgpt as the provider and
                  advances the wizard to the model step. */}
              <div className="mb-block">
                <ChatGPTSignInCard onChanged={() => void onChatGPTConnected()} compact />
              </div>

              <div className="flex items-center gap-row-gap rounded-control border border-line-default bg-surface-sunken px-row-gap">
                <Search className="size-3.5 text-ink-muted" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="search providers — minimax, anthropic, openai, ollama-local…"
                  aria-label="Search providers"
                  className="w-full bg-transparent py-field-gap text-sm text-ink-primary outline-none placeholder:text-ink-muted"
                />
              </div>
              <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto">
                {providers.slice(0, 40).map((p) => {
                  const badge = setupProviderBadge(p);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        className={cn(
                          "flex w-full items-center gap-row-gap rounded-control px-row-gap py-field-gap text-left text-sm hover:bg-accent/10",
                          picked?.id === p.id && "bg-accent/15",
                        )}
                        onClick={() => {
                          setPicked(p);
                          setSelectedModel("");
                          setFallbackModels([]);
                          setFallbackInitFor("");
                        }}
                        aria-label={`Pick ${p.id}`}
                      >
                        <span className="font-mono">{p.id}</span>
                        {badge === "keyed" && <Badge tone="good">keyed</Badge>}
                        {badge === "local" && <Badge tone="neutral">local</Badge>}
                        <span className="ml-auto text-xs text-ink-muted">
                          {p.model_count ?? 0} models
                        </span>
                      </button>
                    </li>
                  );
                })}
                {providers.length === 0 && (
                  <li className="rounded-control border border-dashed border-line-default bg-surface-sunken px-row-gap py-row-gap text-xs text-ink-muted">
                    No providers match this search.
                  </li>
                )}
              </ul>
              {picked && (
                <div className="mt-3 flex flex-col gap-row-gap border-t border-line-subtle pt-3">
                  {picked.credentialed ? (
                    <div className="rounded-control border border-status-good/30 bg-status-good/10 px-row-gap py-row-gap text-xs text-status-good">
                      A stored credential is already active for {picked.id}.
                    </div>
                  ) : pickedKeyEnv ? (
                    <ApiKeyField
                      env={pickedKeyEnv}
                      value={keyVal}
                      onChange={setKeyVal}
                      onSubmit={() => void applyKey()}
                      busy={busy}
                      hint="paste your key"
                      className="rounded-control border border-line-default bg-surface-sunken p-inline"
                      ariaLabel="API key"
                    />
                  ) : (
                    <p className="text-xs text-ink-muted">
                      {picked.id} is keyless (local) — nothing to paste.
                    </p>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    className="w-fit"
                    onClick={() => void applyKey()}
                    disabled={busy}
                  >
                    <ArrowRight className="size-3.5" /> Use {picked.id}
                  </Button>
                </div>
              )}
            </Card>
          )}

          {step === "model" && picked && (
            <Card title={`Pick a model for ${picked.id}`}>
              <ul className="max-h-60 space-y-1 overflow-y-auto">
                {(picked.models || []).slice(0, 60).map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className="flex w-full items-center gap-row-gap rounded-control px-row-gap py-field-gap text-left text-sm hover:bg-surface-sunken disabled:opacity-50"
                      onClick={() => void applyModel(m.id)}
                      disabled={busy}
                      aria-label={`Use model ${m.id}`}
                    >
                      <span className="font-mono">{m.id}</span>
                      {m.name && <span className="text-xs text-ink-muted">{m.name}</span>}
                    </button>
                  </li>
                ))}
                {(picked.models || []).length === 0 && (
                  <li className="text-xs text-ink-muted">
                    No models listed for this provider — re-sync the catalog.
                  </li>
                )}
              </ul>
            </Card>
          )}

          {step === "routing" && selectedModel && (
            <Card title="Fallbacks and routing">
              <div className="rounded-control border border-line-default bg-surface-sunken p-inline">
                <div className="flex items-center gap-row-gap text-xs">
                  <Route className="size-3.5 text-accent" />
                  <Badge tone="accent">primary</Badge>
                  <span className="min-w-0 truncate font-mono">{selectedModel}</span>
                </div>
                {modelChain.slice(1).map((m, i) => (
                  <div key={m} className="mt-1 flex items-center gap-row-gap pl-5 text-xs">
                    <Waypoints className="size-3 text-ink-muted" />
                    <Badge tone="neutral">fallback {i + 1}</Badge>
                    <span className="min-w-0 truncate font-mono">{m}</span>
                  </div>
                ))}
              </div>

              <div className="mt-3">
                <div className="mb-1 flex items-center gap-field-gap text-[11px] font-semibold uppercase text-ink-muted">
                  <Plus className="size-3" />
                  Fallback models
                </div>
                {fallbackCandidates.length > 0 ? (
                  <div className="grid gap-1 sm:grid-cols-2">
                    {fallbackCandidates.map((c) => {
                      const on = effectiveFallbackModels.includes(c.id);
                      return (
                        <button
                          key={`${c.provider_id}/${c.id}`}
                          type="button"
                          onClick={() => toggleFallback(c.id)}
                          aria-label={`${on ? "Remove" : "Add"} fallback ${c.id}`}
                          className={cn(
                            "flex min-w-0 items-center gap-row-gap rounded-control border px-row-gap py-field-gap text-left text-xs transition-colors",
                            on
                              ? "border-accent bg-accent/10"
                              : "border-line-default bg-surface-sunken hover:border-accent/60",
                          )}
                        >
                          <Check
                            className={cn(
                              "size-3.5 shrink-0",
                              on ? "text-accent" : "text-transparent",
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-mono">{c.id}</span>
                            <span className="block truncate text-xs text-ink-muted">
                              {c.provider_name || c.provider_id}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-control border border-dashed border-line-default bg-surface-sunken px-row-gap py-row-gap text-xs text-ink-muted">
                    No extra runnable models found yet.
                  </div>
                )}
              </div>

              <div className="mt-3 grid gap-field-gap sm:grid-cols-3">
                <ModeButton
                  active={routingMode === "simple"}
                  icon={Check}
                  title="Simple"
                  detail="primary model only"
                  onClick={() => setRoutingMode("simple")}
                />
                <ModeButton
                  active={routingMode === "default"}
                  icon={Waypoints}
                  title="Default chain"
                  detail="use this ladder globally"
                  onClick={() => setRoutingMode("default")}
                />
                <ModeButton
                  active={routingMode === "tasks"}
                  icon={Route}
                  title="Core routing"
                  detail="route selected task types"
                  onClick={() => setRoutingMode("tasks")}
                />
              </div>

              {routingMode === "tasks" && (
                <div className="mt-3 flex flex-wrap gap-field-gap">
                  {routeTaskChoices.map((task) => (
                    <button
                      key={task}
                      type="button"
                      onClick={() => toggleTask(task)}
                      aria-pressed={effectiveRoutingTasks.includes(task)}
                      aria-label={`Route ${task} through setup chain`}
                      className={cn(
                        "inline-flex items-center gap-field-gap rounded-full border px-2 py-1 text-xs transition-colors",
                        effectiveRoutingTasks.includes(task)
                          ? "border-accent bg-accent/10 text-accent"
                          : "border-line-default bg-surface-sunken text-ink-muted",
                      )}
                    >
                      <Check
                        className={cn(
                          "size-3",
                          effectiveRoutingTasks.includes(task)
                            ? "text-accent"
                            : "text-transparent",
                        )}
                      />
                      <span className="font-mono">{task}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-3 flex items-center gap-row-gap">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void applyRouting()}
                  disabled={busy}
                  aria-label={
                    routingMode === "simple" ? "Continue without routing" : "Save routing"
                  }
                >
                  {busy ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <ArrowRight className="size-3.5" />
                  )}{" "}
                  {routingMode === "simple" ? "Continue" : "Save routing"}
                </Button>
                <span className="text-xs text-ink-muted">
                  {modelChain.length} model{modelChain.length === 1 ? "" : "s"} in ladder
                </span>
              </div>
            </Card>
          )}

          {step === "telegram" && (
            <Card title="Telegram operator channel">
              <p className="text-sm text-ink-muted">
                Add a bot token and chat id if you want AGEZT to send operator notifications and
                receive messages after restart.
              </p>
              <div className="mt-3 grid gap-row-gap md:grid-cols-[1fr_1fr_auto] md:items-end">
                <ApiKeyField
                  env="AGEZT_TELEGRAM_BOT_TOKEN"
                  value={telegramToken}
                  onChange={setTelegramToken}
                  onSubmit={commitTelegram}
                  busy={busy}
                  hint="123456:ABC…"
                  link="https://t.me/BotFather"
                  ariaLabel="Telegram bot token"
                />
                <label className="flex flex-col gap-field-gap text-[11px] text-ink-muted">
                  Chat id or allowlist
                  <input
                    value={telegramChatID}
                    onChange={(e) => setTelegramChatID(e.target.value)}
                    placeholder="123456789 or 111,222"
                    aria-label="Telegram chat id"
                    className={INPUT_CLASS}
                  />
                </label>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => void applyTelegram()}
                  disabled={busy}
                  aria-label="Save Telegram"
                >
                  {busy ? (
                    <RefreshCw className="size-3.5 animate-spin" />
                  ) : (
                    <Send className="size-3.5" />
                  )}{" "}
                  Save
                </Button>
              </div>
              <div className="mt-3 flex items-center gap-row-gap">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setStep("done")}
                  aria-label="Skip Telegram"
                >
                  Skip Telegram
                </Button>
                <span className="text-xs text-ink-muted">
                  Telegram changes are stored now and become live after restart.
                </span>
              </div>
            </Card>
          )}

          {step === "done" && (
            <Card title="Setup complete">
              <p className="flex items-start gap-row-gap text-sm text-ink-secondary">
                <Check className="mt-0.5 size-4 shrink-0 text-status-good" />
                <span>
                  {providerReadyText}; model and routing are set. The daemon is ready to use the
                  selected model.
                </span>
              </p>
              <div className="mt-3 flex gap-row-gap">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={finishSetup}
                  aria-label="Start chatting"
                >
                  Start chatting <ArrowRight className="size-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setStep("provider")}
                  aria-label="Add another provider"
                >
                  Add another provider
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );

  if (overlay) {
    return (
      <div className="fixed inset-0 z-[200] flex items-start justify-center overflow-y-auto bg-surface-canvas/95 pt-10 backdrop-blur-sm">
        {body}
      </div>
    );
  }
  return (
    <Page icon={Wand2} title="Setup" width="full" mode="scroll">
      {body}
    </Page>
  );
}

function Stepper({ step }: { step: SetupStep }) {
  const at = SETUP_STEP_ORDER.indexOf(step);
  return (
    <ol className="mt-block grid gap-field-gap text-xs sm:grid-cols-5 lg:flex lg:flex-col">
      {SETUP_STEPS.map((s, i) => {
        const Icon = s.icon;
        const done = SETUP_STEP_ORDER.indexOf(s.id) < at;
        const cur = s.id === step;
        return (
          <li
            key={s.id}
            className={cn(
              "flex min-w-0 items-center gap-row-gap rounded-control border px-row-gap py-row-gap",
              done && "border-status-good/30 bg-status-good/10 text-status-good",
              cur && "border-accent/40 bg-accent/10 text-accent",
              !done && !cur && "border-line-default bg-surface-sunken text-ink-muted",
            )}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-control border bg-surface-raised",
                done && "border-status-good/40",
                cur && "border-accent/40",
                !done && !cur && "border-line-default",
              )}
            >
              {done ? <Check className="size-3.5" /> : <Icon className="size-3.5" />}
            </span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{s.label}</span>
              <span className="block truncate text-xs opacity-75">{s.detail}</span>
            </span>
            <span className="ml-auto hidden text-xs opacity-60 sm:inline lg:hidden">{i + 1}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ModeButton({
  active,
  icon: Icon,
  title,
  detail,
  onClick,
}: {
  active: boolean;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  detail: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-w-0 items-center gap-row-gap rounded-control border px-row-gap py-row-gap text-left transition-colors",
        active
          ? "border-accent bg-accent/10 text-accent"
          : "border-line-default bg-surface-sunken text-ink-muted hover:border-accent/60",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs">{detail}</span>
      </span>
    </button>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-control border border-line-subtle bg-surface-raised p-block">
      <div className="mb-2 text-xs font-semibold uppercase tracking-normal text-ink-muted">
        {title}
      </div>
      {children}
    </section>
  );
}
