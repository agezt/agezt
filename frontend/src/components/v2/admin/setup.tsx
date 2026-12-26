// Setup: the few questions that make a new install work. A password, an AI service with
// its key, a model, what stands in for it, and Telegram for who wants it.
//
// It opens as a full-screen layer on the first run (`overlay`) and as a page after that.
// One question is on screen at a time; every answer is written when it is given, so
// leaving half way loses nothing.
import * as React from "react";
import { ArrowLeft, Check, RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { cn } from "@/app/utils";
import { Face } from "@/components/Face";
import { ChatGPTSignInCard } from "@/components/apikeys/index";
import { useUI } from "@/components/feedback";
import { Button } from "@/components/ui/v2/button";
import { Field } from "@/components/ui/v2/field";
import { Input } from "@/components/ui/v2/input";
import { LoadingState, Page } from "@/components/ui/v2/page";
import { SearchInput } from "@/components/ui/v2/search";
import { SecretInput } from "@/components/v2/connect/secret-input";
import type { FaceShape } from "@/lib/agent";
import { goToView } from "@/lib/nav";
import {
  DEFAULT_WEB_PASSWORD,
  SETUP_CHATGPT_READY_TEXT,
  SETUP_KEYLESS_READY_TEXT,
  SETUP_KEY_SAVED_READY_TEXT,
  SETUP_READY_TEXT,
  SETUP_STEP_COUNT,
  SETUP_STORED_READY_TEXT,
  SETUP_WELCOME_NEED,
  SETUP_WELCOME_TEXT,
  SETUP_WELCOME_TITLE,
  defaultSetupFallbacks,
  providerKeyEnv,
  setupFallbackCandidates,
  setupKeyAddBody,
  setupKeyProblem,
  setupModelChain,
  setupModelConfigBody,
  setupPasswordConfigBody,
  setupPasswordProblem,
  setupPreviousStep,
  setupProviderBadge,
  setupProviderChoices,
  setupProviderConfigBody,
  setupRoutingPlan,
  setupRoutingProblem,
  setupStepDetail,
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
  const [routingTasksInit, setRoutingTasksInit] = React.useState(false);
  const [providerReadyText, setProviderReadyText] = React.useState(SETUP_READY_TEXT);
  const [telegramToken, setTelegramToken] = React.useState("");
  const [telegramChatID, setTelegramChatID] = React.useState("");
  const [pwVal, setPwVal] = React.useState("");
  const [pwVal2, setPwVal2] = React.useState("");
  // The first run opens on a welcome, not on a question.
  const [welcome, setWelcome] = React.useState(overlay);
  const [modelQuery, setModelQuery] = React.useState("");
  const headingRef = React.useRef<HTMLHeadingElement>(null);
  const lastScreen = React.useRef("");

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

  const { shown: providers, total: providerTotal } = React.useMemo(
    () => setupProviderChoices(cat?.providers || [], query),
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
      routingTasks.length || routingTasksInit
        ? routingTasks
        : setupTaskSelection(routingInfo?.task_types),
    [routingInfo?.task_types, routingTasks, routingTasksInit],
  );
  const pickedKeyEnv = picked ? providerKeyEnv(picked) : null;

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

  // After a ChatGPT sign-in: its provider is picked and the next question is the model.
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
    setRoutingTasksInit(true);
    setRoutingTasks((cur) => {
      const base =
        cur.length || routingTasksInit ? cur : setupTaskSelection(routingInfo?.task_types);
      return base.includes(task) ? base.filter((t) => t !== task) : [...base, task];
    });
  }

  async function applyRouting() {
    if (!selectedModel) {
      ui.toast("Choose a model first", "error");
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
    goToView("chat");
  }

  // A new screen takes the focus to its heading, so the keyboard and a screen reader
  // start there and not on a button that is gone. The page itself does not steal it.
  const screen = welcome ? "welcome" : step;
  React.useEffect(() => {
    const before = lastScreen.current;
    lastScreen.current = screen;
    if (overlay || (before && before !== screen)) headingRef.current?.focus();
  }, [screen, overlay]);

  const Heading = overlay ? "h1" : "h2";
  // The first read decides where to begin; until then no step is shown, so the page does
  // not open on one question and jump to another.
  const starting = cat === null && loading;
  const providerName = picked ? picked.name || picked.id : "";
  const models = picked?.models || [];
  const mq = modelQuery.trim().toLowerCase();
  const modelHits = mq
    ? models.filter((m) => m.id.toLowerCase().includes(mq) || (m.name || "").toLowerCase().includes(mq))
    : models;

  const wizard = (
    <div className="flex w-full max-w-xl flex-col gap-section">
      <div className="flex flex-col gap-block">
        <div
          role="progressbar"
          aria-label="Setup progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(setupStepProgress(step))}
          aria-valuetext={`Step ${setupStepNumber(step)} of ${SETUP_STEP_COUNT}`}
          className="h-1 overflow-hidden rounded-full bg-surface-inset"
        >
          <div
            className="h-full rounded-full bg-ink-primary transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${setupStepProgress(step)}%` }}
          />
        </div>
        {step !== "catalog" && step !== "done" && (
          <Button size="sm" variant="ghost" onClick={goBack} className="-ml-row-gap w-fit">
            <ArrowLeft className="size-4" /> Back
          </Button>
        )}
        <div>
          {step === "done" && <Crew className="mb-block" />}
          <Heading
            ref={headingRef}
            tabIndex={-1}
            className={cn("font-display font-semibold text-ink-primary outline-none", overlay ? "text-2xl" : "text-xl")}
          >
            {setupStepTitle(step)}
          </Heading>
          <p className="mt-field-gap text-base text-ink-muted">{setupStepDetail(step)}</p>
        </div>
      </div>

      {step === "catalog" && (
        <div className="flex flex-wrap items-center gap-inline">
          <Button variant="primary" onClick={() => void syncCatalog()} disabled={busy}>
            {busy && <Spinner />}
            {busy ? "Getting the list…" : "Get the list"}
          </Button>
          {(cat?.providers?.length ?? 0) > 0 && (
            <Button variant="ghost" onClick={() => setStep("access")}>
              Keep the one I have
            </Button>
          )}
        </div>
      )}

      {step === "access" && (
        <form
          className="flex flex-col gap-block"
          onSubmit={(e) => {
            e.preventDefault();
            void applyPassword();
          }}
        >
          <Field id="setup-password" label="New password">
            <SecretInput what="password" value={pwVal} onChange={(e) => setPwVal(e.target.value)} />
          </Field>
          <Field id="setup-password-repeat" label="The same password again">
            <SecretInput what="repeated password" value={pwVal2} onChange={(e) => setPwVal2(e.target.value)} />
          </Field>
          <div className="flex flex-wrap items-center gap-field-gap">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy && <Spinner />} Save the password
            </Button>
            <Button variant="ghost" onClick={() => void applyDefaultPassword()} disabled={busy}>
              Keep the current one
            </Button>
          </div>
          <p className="text-sm text-ink-muted">
            A new install starts with the password{" "}
            <code className="rounded-control bg-surface-inset px-1.5 py-0.5 font-mono text-ink-primary">
              {DEFAULT_WEB_PASSWORD}
            </code>
            , which anyone can guess.
          </p>
        </form>
      )}

      {step === "provider" && (
        <div className="flex flex-col gap-block">
          <SearchInput
            label="Search providers"
            placeholder={`Search ${cat?.providers?.length ?? 0} services`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="sm:w-full"
          />
          {providers.length === 0 ? (
            <p className="text-sm text-ink-muted">No service matches this search.</p>
          ) : (
            <ul aria-label="AI services" className="divide-y divide-line-subtle border-y border-line-subtle">
              {providers.map((p) => {
                const on = picked?.id === p.id;
                const badge = setupProviderBadge(p);
                return (
                  <li key={p.id} className={cn(on && "-mx-inline rounded-xl bg-surface-sunken px-inline")}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setPicked(p);
                        setKeyVal("");
                        setSelectedModel("");
                        setFallbackModels([]);
                        setFallbackInitFor("");
                      }}
                      className="flex w-full items-center gap-inline rounded-control py-inline text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink-primary">{p.name || p.id}</span>
                      <span className="shrink-0 text-xs text-ink-muted">
                        {badge === "keyed" ? "Ready to use" : badge === "local" ? "Needs no key" : modelCount(p.model_count ?? 0)}
                      </span>
                    </button>
                    {on && (
                      <form
                        className="flex flex-col gap-inline pb-block"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void applyKey();
                        }}
                      >
                        {badge === "keyed" ? (
                          <p className="text-sm text-ink-muted">A key for {providerName} is already saved. Nothing to paste.</p>
                        ) : pickedKeyEnv ? (
                          <Field
                            id="setup-provider-key"
                            label="API key"
                            description={
                              <>
                                You make one on the website of {providerName}. It is kept on the computer where AGEZT runs.{" "}
                                {picked?.doc && /^https?:/.test(picked.doc) && (
                                  <a href={picked.doc} target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                                    Open their help
                                  </a>
                                )}
                              </>
                            }
                          >
                            <SecretInput
                              value={keyVal}
                              disabled={busy}
                              onChange={(e) => setKeyVal(e.target.value)}
                              placeholder="Paste your key"
                            />
                          </Field>
                        ) : (
                          <p className="text-sm text-ink-muted">{providerName} needs no key. Nothing to paste.</p>
                        )}
                        <Button type="submit" variant="primary" disabled={busy} className="w-fit">
                          {busy && <Spinner />} Use {providerName}
                        </Button>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {providerTotal > providers.length && (
            <p className="text-sm text-ink-muted">
              {query.trim()
                ? `These are the first ${providers.length} of ${providerTotal}. Type more of the name.`
                : "Yours is not here? Search for it."}
            </p>
          )}
          <ChatGPTSignInCard onSignedIn={() => void onChatGPTConnected()} />
        </div>
      )}

      {step === "model" && picked && (
        <div className="flex flex-col gap-block">
          {models.length > 8 && (
            <SearchInput
              label={`Search the models of ${providerName}`}
              value={modelQuery}
              onChange={(e) => setModelQuery(e.target.value)}
              className="sm:w-full"
            />
          )}
          {modelHits.length > 0 ? (
            <ul aria-label={`Models of ${providerName}`} className="divide-y divide-line-subtle border-y border-line-subtle">
              {modelHits.slice(0, MODEL_LIMIT).map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => void applyModel(m.id)}
                    disabled={busy}
                    aria-label={`Use model ${m.id}`}
                    className="group flex w-full items-center gap-inline rounded-control py-inline text-left outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink-primary">{m.name || m.id}</span>
                      {m.name && m.name !== m.id && (
                        <span className="block truncate font-mono text-xs text-ink-muted">{m.id}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-sm font-medium text-accent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none">
                      Use this one
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : models.length === 0 ? (
            <p className="text-sm text-ink-muted">
              No models are listed for {providerName}. Go back to the first step and get the list again.
            </p>
          ) : (
            <p className="text-sm text-ink-muted">No model matches this search.</p>
          )}
          {modelHits.length > MODEL_LIMIT && (
            <p className="text-sm text-ink-muted">
              These are the first {MODEL_LIMIT} of {modelHits.length}. Search for the others.
            </p>
          )}
        </div>
      )}

      {step === "routing" && selectedModel && (
        <div className="flex flex-col gap-section">
          <div role="group" aria-label="Use the stand-ins for" className="flex flex-col gap-field-gap">
            <Choice
              on={routingMode === "tasks"}
              title="For the main kinds of work"
              detail="Chat, code and the others you leave chosen below."
              onClick={() => setRoutingMode("tasks")}
            />
            <Choice
              on={routingMode === "default"}
              title="For everything"
              detail="Any work whose agent has no models of its own."
              onClick={() => setRoutingMode("default")}
            />
            <Choice
              on={routingMode === "simple"}
              title="Use only this model"
              detail="When it does not answer, the work fails."
              onClick={() => setRoutingMode("simple")}
            />
          </div>

          {routingMode !== "simple" && (
            <div className="flex flex-col gap-inline">
              <h3 className="text-base font-semibold text-ink-primary">Tried in this order</h3>
              <ol className="flex flex-col gap-field-gap text-sm text-ink-primary">
                {modelChain.map((m, i) => (
                  <li key={m} className="flex items-baseline gap-inline">
                    <span className="w-4 shrink-0 text-right tabular-nums text-ink-muted">{i + 1}</span>
                    <span className="min-w-0 break-words">{modelLabel(cat, m)}</span>
                  </li>
                ))}
              </ol>
              {fallbackCandidates.length > 0 ? (
                <div role="group" aria-label="Stand-in models" className="mt-field-gap grid gap-field-gap sm:grid-cols-2">
                  {fallbackCandidates.map((c) => {
                    const on = effectiveFallbackModels.includes(c.id);
                    return (
                      <button
                        key={`${c.provider_id}/${c.id}`}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleFallback(c.id)}
                        aria-label={`${on ? "Remove" : "Add"} stand-in ${c.id}`}
                        className={cn(CHOICE, on ? CHOICE_ON : CHOICE_OFF)}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-ink-primary">{c.name || c.id}</span>
                          <span className="block truncate text-xs text-ink-muted">{c.provider_name || c.provider_id}</span>
                        </span>
                        {on && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-ink-muted">
                  No other model is ready yet. Connect a second service later and it can stand in.
                </p>
              )}
            </div>
          )}

          {routingMode === "tasks" && (
            <div className="flex flex-col gap-inline">
              <h3 className="text-base font-semibold text-ink-primary">Kinds of work</h3>
              <div className="flex flex-wrap gap-field-gap">
                {routeTaskChoices.map((task) => {
                  const on = effectiveRoutingTasks.includes(task);
                  return (
                    <button
                      key={task}
                      type="button"
                      onClick={() => toggleTask(task)}
                      aria-pressed={on}
                      aria-label={`Use the stand-ins for ${task}`}
                      className={cn(
                        "inline-flex h-8 items-center rounded-full px-inline text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring",
                        on ? "bg-ink-primary font-medium text-ink-inverted" : "bg-surface-inset text-ink-secondary hover:text-ink-primary",
                      )}
                    >
                      {task}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <Button variant="primary" onClick={() => void applyRouting()} disabled={busy} className="w-fit">
            {busy && <Spinner />}
            {routingMode === "simple" ? "Go on" : "Save and go on"}
          </Button>
        </div>
      )}

      {step === "telegram" && (
        <form
          className="flex flex-col gap-block"
          onSubmit={(e) => {
            e.preventDefault();
            void applyTelegram();
          }}
        >
          <Field
            id="setup-telegram-token"
            label="Telegram bot token"
            description={
              <>
                Write to{" "}
                <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="font-medium text-accent hover:underline">
                  BotFather
                </a>{" "}
                on Telegram, make a bot, and paste the token it answers with.
              </>
            }
          >
            <SecretInput
              what="token"
              value={telegramToken}
              disabled={busy}
              onChange={(e) => setTelegramToken(e.target.value)}
            />
          </Field>
          <Field
            id="setup-telegram-chat"
            label="Telegram chat ID"
            description="Who may talk to your agents. Several IDs are separated by commas."
          >
            <Input value={telegramChatID} disabled={busy} onChange={(e) => setTelegramChatID(e.target.value)} placeholder="123456789" />
          </Field>
          <div className="flex flex-wrap items-center gap-field-gap">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy && <Spinner />} Save Telegram
            </Button>
            <Button variant="ghost" onClick={() => setStep("done")}>
              Not now
            </Button>
          </div>
          <p className="text-sm text-ink-muted">It starts to work after the next restart of AGEZT.</p>
        </form>
      )}

      {step === "done" && (
        <div className="flex flex-col gap-block">
          <p className="text-sm text-ink-primary">
            {providerReadyText}
            {selectedModel && (
              <>
                , and your agents think with <span className="font-medium">{modelLabel(cat, selectedModel)}</span>
              </>
            )}
            .
          </p>
          <div className="flex flex-wrap items-center gap-field-gap">
            <Button variant="primary" onClick={finishSetup}>
              Start chatting
            </Button>
            <Button variant="ghost" onClick={() => setStep("provider")}>
              Connect another service
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  const opening = (
    <div className="flex w-full max-w-xl flex-col items-start gap-block">
      <Crew />
      <h1 ref={headingRef} tabIndex={-1} className="font-display text-3xl font-semibold text-ink-primary outline-none">
        {SETUP_WELCOME_TITLE}
      </h1>
      <p className="text-lg text-ink-secondary">{SETUP_WELCOME_TEXT}</p>
      <p className="text-base text-ink-muted">{SETUP_WELCOME_NEED}</p>
      <Button variant="primary" onClick={() => setWelcome(false)} className="mt-field-gap h-11 px-gutter text-base">
        Get started
      </Button>
    </div>
  );

  if (overlay) {
    return (
      <section
        aria-label="First setup"
        // Above the console (z-40 at most) and below what setup itself opens: questions and
        // menus are z-50, messages z-100, and they are drawn at the end of <body>.
        className="fixed inset-0 z-[45] flex flex-col overflow-y-auto bg-surface-canvas px-gutter pb-section"
      >
        <div className="flex h-16 shrink-0 items-center justify-between">
          <span className="font-display text-lg font-bold text-ink-primary" aria-hidden>
            agezt
          </span>
          {step !== "done" && (
            <Button variant="ghost" onClick={onSkip}>
              Skip setup
            </Button>
          )}
        </div>
        <div className={cn("mx-auto flex w-full max-w-xl", welcome ? "my-auto" : "pt-section")}>
          {welcome ? opening : starting ? <Looking /> : wizard}
        </div>
      </section>
    );
  }
  return (
    <Page title="Setup" description="Go through the first questions again. What you do not change stays as it is.">
      {starting ? <Looking /> : wizard}
    </Page>
  );
}

const MODEL_LIMIT = 40;

const CHOICE =
  "flex min-w-0 items-center gap-inline rounded-xl border p-inline text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-focus-ring";
const CHOICE_ON = "border-accent bg-accent/10";
const CHOICE_OFF = "border-line-default bg-surface-raised hover:border-line-control";

const modelCount = (n: number) => `${n} model${n === 1 ? "" : "s"}`;

/** What the catalog calls a model; its id when the catalog has no name for it. */
function modelLabel(cat: SetupCatalog | null, id: string): string {
  // Several services list the same model, and some of them repeat the id as its name.
  for (const p of cat?.providers || []) {
    const hit = (p.models || []).find((m) => m.id === id);
    if (hit?.name && hit.name !== id) return hit.name;
  }
  return id;
}

function Spinner() {
  return <RefreshCw className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />;
}

function Looking() {
  return <LoadingState label="setup" className="w-full" />;
}

/** A few of the faces that will work here. */
function Crew({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-end gap-field-gap", className)} aria-hidden>
      {CREW.map(([slug, shape, size]) => (
        <Face key={slug} slug={slug} shape={shape} size={size} />
      ))}
    </div>
  );
}
const CREW: [string, FaceShape, number][] = [
  ["reporter", "circle", 56],
  ["agezt", "arch", 72],
  ["release", "drop", 56],
  ["guardian-health", "hexagon", 48],
];

/** One of several answers to the same question. */
function Choice({ on, title, detail, onClick }: { on: boolean; title: string; detail: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={cn(CHOICE, on ? CHOICE_ON : CHOICE_OFF)}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-ink-primary">{title}</span>
        <span className="block text-sm text-ink-muted">{detail}</span>
      </span>
      {on && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
    </button>
  );
}
