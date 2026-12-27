import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { getJSON, postJSON } from "@/app/api";
import { Button } from "@/components/ui/v2/button";
import { Badge } from "@/components/ui/v2/button";
import { Input } from "@/components/ui/v2/input";
import { useUI } from "@/components/feedback";
import { Disclosure } from "@/components/ui/v2/disclosure";
import { cn } from "@/app/utils";
import { FieldRow } from "@/components/v2/admin/configcenter-field";
import type { Field, ValueEntry } from "@/lib/configcenter";
import { ApiKeyField } from "@/components/apikeys/index";
import type {
  ConfigSchemaResponse,
  ConfigSchemaResponseSectionsItem,
} from "@/app/api/types.generated";

import {
  STT_PROVIDERS,
  TTS_PROVIDERS,
  selectProvider,
  dialectOf,
  voicesFor,
  type SpeechProvider,
} from "@/features/voice/lib/voiceCatalog";

// Who listens and who talks. Each half is a provider, a model, a voice where there is a
// choice, and a key where the provider wants one. They are the AGEZT_STT_* and AGEZT_TTS_*
// settings; the raw fields are in the fold, for a server that is not in the list.

type SchemaSection = {
  id: ConfigSchemaResponseSectionsItem["id"];
  fields?: ConfigSchemaResponseSectionsItem["fields"];};
type SchemaResponse = {
  sections?: ConfigSchemaResponse["sections"];};

// FALLBACK mirrors kernel/settings/schema.go's "voice" section so the Advanced
// editor works even when the schema can't be fetched (older daemon / test).
const FALLBACK: Field[] = [
  { env: "AGEZT_STT_PROVIDER", label: "Transcription provider", type: "select", secret: false, required: false, apply: "restart", options: ["", "openai", "elevenlabs", "deepgram"], help: "Wire dialect; blank/openai = OpenAI-compatible." },
  { env: "AGEZT_STT_URL", label: "Transcription API URL", type: "text", secret: false, required: false, apply: "restart", help: "OpenAI-compatible API root for /audio/transcriptions." },
  { env: "AGEZT_STT_MODEL", label: "Transcription model", type: "text", secret: false, required: false, apply: "restart", help: "e.g. whisper-1, scribe_v2, nova-3." },
  { env: "AGEZT_STT_KEY", label: "Transcription API key", type: "password", secret: true, required: false, apply: "restart", help: "Bearer/API token for hosted APIs; empty for a local server." },
  { env: "AGEZT_TTS_PROVIDER", label: "Synthesis provider", type: "select", secret: false, required: false, apply: "restart", options: ["", "openai", "elevenlabs", "deepgram", "cartesia"], help: "Wire dialect; blank/openai = OpenAI-compatible." },
  { env: "AGEZT_TTS_URL", label: "Synthesis API URL", type: "text", secret: false, required: false, apply: "restart", help: "OpenAI-compatible API root for /audio/speech." },
  { env: "AGEZT_TTS_MODEL", label: "Synthesis model", type: "text", secret: false, required: false, apply: "restart", help: "e.g. tts-1, kokoro, eleven_multilingual_v2, aura-2-thalia-en, sonic-3.5." },
  { env: "AGEZT_TTS_VOICE", label: "Voice", type: "text", secret: false, required: false, apply: "restart", help: "voice name, an ElevenLabs/Cartesia voice_id, or blank for Deepgram." },
  { env: "AGEZT_TTS_KEY", label: "Synthesis API key", type: "password", secret: true, required: false, apply: "restart", help: "Bearer/API token for hosted APIs; empty for a local server." },
];

const CHOICE =
  "inline-flex min-h-8 max-w-full items-center gap-field-gap rounded-full border px-row-gap py-1 text-left text-sm outline-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-focus-ring";
const CHOSEN = "border-accent bg-accent/10 font-medium text-ink-primary";
const OPEN = "border-line-default text-ink-secondary hover:bg-surface-sunken";

type Half = "stt" | "tts";
const ENVS: Record<Half, { provider: string; url: string; model: string; voice?: string; key: string }> = {
  stt: { provider: "AGEZT_STT_PROVIDER", url: "AGEZT_STT_URL", model: "AGEZT_STT_MODEL", key: "AGEZT_STT_KEY" },
  tts: { provider: "AGEZT_TTS_PROVIDER", url: "AGEZT_TTS_URL", model: "AGEZT_TTS_MODEL", voice: "AGEZT_TTS_VOICE", key: "AGEZT_TTS_KEY" },
};

export function VoiceSetup() {
  const { toast } = useUI();
  const [fields, setFields] = useState<Field[]>(FALLBACK);
  const [values, setValues] = useState<Record<string, ValueEntry>>({});
  const [busy, setBusy] = useState(false);

  const loadValues = useCallback(async () => {
    try {
      const v = await getJSON("/api/config/values");
      const map: Record<string, ValueEntry> = {};
      for (const f of v.fields || []) map[f.env] = f;
      setValues(map);
    } catch {
      /* degrade: keep last-known values */
    }
  }, []);

  const loadSchema = useCallback(async () => {
    try {
      const s = await getJSON("/api/config/schema");
      const sec = s.sections?.find((x) => x.id === "voice");
      if (sec?.fields?.length) setFields(sec.fields);
    } catch {
      /* keep FALLBACK */
    }
  }, []);

  const refresh = useCallback(() => {
    loadSchema();
    loadValues();
  }, [loadSchema, loadValues]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // saveConfig writes one field and refreshes — shared by every picker so the
  // restart-apply + env-pinned semantics stay identical to the Config Center.
  const saveConfig = useCallback(
    async (env: string, value: string, quiet = false) => {
      setBusy(true);
      try {
        const r = await postJSON("/api/config/set", { name: env, value });
        await loadValues();
        if (r?.env_pinned) toast(`${env} is set in the environment. Unset it there to change it here`, "info");
        else if (!quiet) toast("Saved. Restart to use it", "success");
        return true;
      } catch (e) {
        toast((e as Error).message, "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [loadValues, toast],
  );

  const isSet = useCallback((env: string) => !!values[env]?.set, [values]);
  const halfReady = useCallback(
    (half: Half, providers: SpeechProvider[]) => {
      const envs = ENVS[half];
      if (!isSet(envs.url)) return false; // without a model the daemon takes the usual one
      const selected = selectProvider(providers, values[envs.url]?.value, values[envs.provider]?.value);
      if (selected?.needsKey && !isSet(envs.key)) return false;
      if (half === "tts" && selected?.voiceFree && envs.voice && !isSet(envs.voice)) return false;
      return true;
    },
    [isSet, values],
  );
  const sttReady = halfReady("stt", STT_PROVIDERS);
  const ttsReady = halfReady("tts", TTS_PROVIDERS);
  const ready = sttReady && ttsReady;

  const fieldsByEnv = useMemo(() => {
    const m: Record<string, Field> = {};
    for (const f of fields) m[f.env] = f;
    return m;
  }, [fields]);

  return (
    <div>
      <div className="flex items-start justify-between gap-inline">
        <p className="max-w-prose text-sm text-ink-muted">
          {ready
            ? "It can hear you and talk back. A change takes effect after a restart."
            : "Choose who listens and who talks. Services on the web need a key; local ones run on this computer."}
        </p>
        <Button size="icon" variant="ghost" onClick={refresh} disabled={busy} aria-label="Refresh voice setup" title="Refresh">
          <RefreshCw className={busy ? "animate-spin" : undefined} />
        </Button>
      </div>

      <div className="mt-block grid gap-section">
        <SpeechHalf
          half="stt"
          title="Hearing"
          subtitle="Turns your speech into text."
          providers={STT_PROVIDERS}
          values={values}
          fieldsByEnv={fieldsByEnv}
          ready={sttReady}
          busy={busy}
          saveConfig={saveConfig}
          loadValues={loadValues}
          toast={toast}
        />
        <SpeechHalf
          half="tts"
          title="Voice"
          subtitle="Says the answers aloud."
          providers={TTS_PROVIDERS}
          values={values}
          fieldsByEnv={fieldsByEnv}
          ready={ttsReady}
          busy={busy}
          saveConfig={saveConfig}
          loadValues={loadValues}
          toast={toast}
        />
      </div>
    </div>
  );
}

function SpeechHalf({
  half,
  title,
  subtitle,
  providers,
  values,
  fieldsByEnv,
  ready,
  busy,
  saveConfig,
  loadValues,
  toast,
}: {
  half: Half;
  title: string;
  subtitle: string;
  providers: SpeechProvider[];
  values: Record<string, ValueEntry>;
  fieldsByEnv: Record<string, Field>;
  ready: boolean;
  busy: boolean;
  saveConfig: (env: string, value: string, quiet?: boolean) => Promise<boolean>;
  loadValues: () => Promise<void>;
  toast: (text: string, kind?: "success" | "error" | "info") => void;
}) {
  const envs = ENVS[half];
  const urlVal = values[envs.url]?.value || "";
  const modelVal = values[envs.model]?.value || "";
  const voiceVal = envs.voice ? values[envs.voice]?.value || "" : "";
  const dialectVal = values[envs.provider]?.value || "";
  const pinned = !!values[envs.url]?.env_pinned || !!values[envs.provider]?.env_pinned;

  const selected = selectProvider(providers, urlVal, dialectVal);
  const urlSet = !!values[envs.url]?.set;
  // Custom is active when an endpoint is configured that we don't recognise, or
  // the operator explicitly opened it.
  const [customOpen, setCustomOpen] = useState(false);
  const customActive = customOpen || (urlSet && !selected);

  // Pick a provider: write its dialect + base URL + a sensible default model
  // (and voice, unless the model carries it or it's a free-text id).
  async function pickProvider(p: SpeechProvider) {
    setCustomOpen(false);
    if (!(await saveConfig(envs.provider, dialectOf(p), true))) return;
    if (!(await saveConfig(envs.url, p.baseURL, true))) return;
    const keepModel = p.models.some((m) => m.id === modelVal) ? modelVal : p.models[0]?.id || "";
    if (keepModel && keepModel !== modelVal && !(await saveConfig(envs.model, keepModel, true))) return;
    if (envs.voice && !p.voiceInModel && !p.voiceFree) {
      const vs = voicesFor(p, keepModel);
      if (vs.length && !vs.some((x) => x.id === voiceVal) && !(await saveConfig(envs.voice, vs[0].id, true))) return;
    }
    toast(`${title}: ${p.name} chosen. Restart to use it`, "success");
  }

  async function pickModel(id: string) {
    if (!(await saveConfig(envs.model, id, true))) return;
    if (envs.voice && selected) {
      const vs = voicesFor(selected, id);
      if (vs.length && !vs.some((x) => x.id === voiceVal) && !(await saveConfig(envs.voice, vs[0].id, true))) return;
    }
    toast("Saved. Restart to use it", "success");
  }

  const voiceList = voicesFor(selected, modelVal);
  const advancedFields = [envs.provider, envs.url, envs.model, envs.voice, envs.key]
    .filter((e): e is string => !!e)
    .map((e) => fieldsByEnv[e])
    .filter((f): f is Field => !!f);

  return (
    <div className="flex flex-col">
      <div className="mb-row-gap">
        <div className="flex items-center gap-field-gap">
          <h4 className="text-lg font-semibold text-ink-primary">{title}</h4>
          {!ready && <Badge tone="warn">Not set up</Badge>}
        </div>
        <p className="text-sm text-ink-muted">{subtitle}</p>
      </div>

      {pinned ? (
        <p className="text-sm text-ink-secondary">
          Set from the environment (<code className="font-mono text-xs">{envs.url}</code>). Unset it there to choose here.
        </p>
      ) : (
        <>
          {/* Provider chooser */}
          <div className="flex flex-wrap gap-field-gap">
            {providers.map((p) => {
              const active = !customActive && selected?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={busy}
                  onClick={() => pickProvider(p)}
                  aria-pressed={active}
                  className={cn(CHOICE, active ? CHOSEN : OPEN)}
                >
                  {p.name}
                </button>
              );
            })}
            <button
              type="button"
              disabled={busy}
              onClick={() => setCustomOpen((o) => !o)}
              aria-pressed={customActive}
              className={cn(CHOICE, customActive ? CHOSEN : OPEN)}
            >
              Custom
            </button>
          </div>

          {/* Selected-provider detail: blurb, model + voice pickers, key */}
          {selected && !customActive && (
            <div className="mt-3 space-y-3">
              <p className="text-sm text-ink-muted">{selected.blurb}</p>

              <PickRow label="Model">
                <StyledSelect
                  value={selected.models.some((m) => m.id === modelVal) ? modelVal : selected.models[0]?.id || ""}
                  disabled={busy}
                  onChange={pickModel}
                  options={selected.models.map((m) => [m.id, m.label || m.id, m.note] as [string, string, string?])}
                />
              </PickRow>

              {/* Deepgram bakes the voice into the model — the Model row above
                  IS the voice picker, so no separate Voice row. */}
              {envs.voice && !selected.voiceInModel && (
                selected.voiceFree ? (
                  <PickRow label="Voice">
                    <Input
                      key={voiceVal}
                      defaultValue={voiceVal}
                      disabled={busy}
                      placeholder={selected.voiceHint || "voice id"}
                      className="font-mono"
                      onBlur={(e) => e.target.value.trim() !== voiceVal && saveConfig(envs.voice!, e.target.value.trim())}
                    />
                  </PickRow>
                ) : voiceList.length ? (
                  <PickRow label="Voice">
                    <StyledSelect
                      value={voiceList.some((x) => x.id === voiceVal) ? voiceVal : voiceList[0].id}
                      disabled={busy}
                      onChange={(id) => saveConfig(envs.voice!, id)}
                      options={voiceList.map((x) => [x.id, x.label || x.id] as [string, string])}
                    />
                  </PickRow>
                ) : (
                  <PickRow label="Voice">
                    <Input
                      key={voiceVal}
                      defaultValue={voiceVal}
                      disabled={busy}
                      placeholder="voice name (depends on your server)"
                      className="font-mono"
                      onBlur={(e) => e.target.value.trim() !== voiceVal && saveConfig(envs.voice!, e.target.value.trim())}
                    />
                  </PickRow>
                )
              )}

              {selected.needsKey ? (
                <KeyField env={envs.key} hint={selected.keyHint} link={selected.keyLink} entry={values[envs.key]} busy={busy} saveConfig={saveConfig} />
              ) : (
                <p className="text-sm text-ink-muted">No API key needed. It runs on this computer.</p>
              )}
            </div>
          )}

          {!selected && !customActive && <p className="mt-field-gap text-sm text-ink-muted">Choose one to start.</p>}
        </>
      )}

      {/* Advanced / custom endpoint — the raw fields, same as Config Center. */}
      <CustomEndpoint open={customActive} onToggle={() => setCustomOpen((o) => !o)} fields={advancedFields} values={values} loadValues={loadValues} toast={toast} />
    </div>
  );
}

function PickRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid items-start gap-field-gap sm:grid-cols-[4rem_minmax(0,1fr)]">
      <span className="pt-1.5 text-sm text-ink-muted">{label}</span>
      {children}
    </div>
  );
}

function StyledSelect({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: [string, string, string?][];
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-field-gap" role="group" aria-label="Voice option">
      {options.map(([v, label, note]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          title={note ? `${label} - ${note}` : label}
          className={cn(CHOICE, value === v ? CHOSEN : OPEN)}
        >
          <span className="truncate">{label}</span>
          {note && <span className="truncate text-sm text-ink-muted">{note}</span>}
        </button>
      ))}
    </div>
  );
}

function KeyField({
  env,
  hint,
  link,
  entry,
  busy,
  saveConfig,
}: {
  env: string;
  hint?: string;
  link?: string;
  entry?: ValueEntry;
  busy: boolean;
  saveConfig: (env: string, value: string, quiet?: boolean) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  // Shared inline API key input — same affordances as Connections / Setup.
  // Wraps the VoiceSetup-specific `saveConfig(env, value)` so the parent keeps
  // its quiet/restart semantics intact.
  async function commit(value: string) {
    const ok = await saveConfig(env, value);
    if (ok) setDraft("");
  }
  return (
    <ApiKeyField
      env={env}
      value={draft}
      onChange={setDraft}
      onSubmit={commit}
      isSet={!!entry?.set}
      pinned={!!entry?.env_pinned}
      busy={busy}
      hint={hint}
      link={link}
    />
  );
}

// CustomEndpoint reveals the raw AGEZT_*_URL/MODEL/VOICE/KEY fields for this half
// — power users and unlisted servers. Reuses Config Center's exact field editor.
function CustomEndpoint({
  open,
  onToggle,
  fields,
  values,
  loadValues,
  toast,
}: {
  open: boolean;
  onToggle: () => void;
  fields: Field[];
  values: Record<string, ValueEntry>;
  loadValues: () => Promise<void>;
  toast: (text: string, kind?: "success" | "error" | "info") => void;
}) {
  return (
    <div className="mt-field-gap">
      <Disclosure
        open={open}
        onOpenChange={onToggle}
        summary={<span className="font-normal text-ink-muted">Your own server</span>}
        summaryClassName="-mx-field-gap w-[calc(100%+1rem)]"
      >
        <div className="mt-1 space-y-3">
          {fields.map((f) => (
            <FieldRow key={f.env} field={f} entry={values[f.env]} onSaved={loadValues} toast={toast} />
          ))}
        </div>
      </Disclosure>
    </div>
  );
}
