// Communication channels — the Connect › Channels view's rules and view types
// (V2-3g-3).
//
// WHY THIS FILE EXISTS
//
// The Channels page carried its rules inline: the account normaliser, the
// status and roundtrip badges, the grid ordering, the census sentence, the
// connect form's slug rule, field-write builder, save / test / OAuth / gateway
// wording, the QR and gateway response readers and the delivery-log row
// normaliser. The V2 layer may not import a feature (R2), so those rules move
// UP here and BOTH shells read the same copy: the V2 surface
// (`components/v2/connect/channels.tsx`), the shared connect dialog (which the
// V2 surface AND the legacy page open) and the legacy page
// (`features/channels/components/page.tsx`).
//
// The view types move up with the rules. They narrow the daemon's
// `/api/channels` row to the fields the console reads — they are NOT a second
// contract (the viewtypes and payloadtypes ratchets pin them to the generated
// catalog).
//
// This module is pure (no fetch, no DOM): every sentence and decision below is
// unit-testable.
import type {
  ChannelAccountRemoveRequest,
  ChannelAccountSetRequest,
  ChannelListResponseChannelsItem,
  ChannelListResponseChannelsItemAccountsItem,
  ChannelListResponseChannelsItemAccountsItemFieldsItem,
  ChannelListResponseChannelsItemMedia,
  ChannelListResponseChannelsItemProbe,
  ChannelOauthStartRequest,
  ChannelOauthStatusRequest,
  SendRequest,
  WhatsappgwQrRequest,
  WhatsappgwStatusResponse,
} from "@/app/api/types.generated";

// ── the daemon's rows, narrowed to what the console reads ──────────────────

export type ChannelField = {
  env: ChannelListResponseChannelsItemAccountsItemFieldsItem["env"];
  label: ChannelListResponseChannelsItemAccountsItemFieldsItem["label"];
  secret: ChannelListResponseChannelsItemAccountsItemFieldsItem["secret"];
  required: ChannelListResponseChannelsItemAccountsItemFieldsItem["required"];
  help: ChannelListResponseChannelsItemAccountsItemFieldsItem["help"];
  set: ChannelListResponseChannelsItemAccountsItemFieldsItem["set"];
  value?: ChannelListResponseChannelsItemAccountsItemFieldsItem["value"];
  env_pinned: ChannelListResponseChannelsItemAccountsItemFieldsItem["env_pinned"];
};

export type MediaCaps = {
  image_in?: ChannelListResponseChannelsItemMedia["image_in"];
  voice_in?: ChannelListResponseChannelsItemMedia["voice_in"];
  image_out?: ChannelListResponseChannelsItemMedia["image_out"];
  voice_out?: ChannelListResponseChannelsItemMedia["voice_out"];
};

export interface ChannelProbe {
  accounts?: ChannelListResponseChannelsItemProbe["accounts"];
  configured_accounts?: ChannelListResponseChannelsItemProbe["configured_accounts"];
  live_accounts?: ChannelListResponseChannelsItemProbe["live_accounts"];
  roundtrip_status?: ChannelListResponseChannelsItemProbe["roundtrip_status"];
  roundtrip_ready?: ChannelListResponseChannelsItemProbe["roundtrip_ready"];
  mode?: ChannelListResponseChannelsItemProbe["mode"];
}

// One configured account-instance of a channel (default = empty label).
export type ChannelAccount = {
  label: ChannelListResponseChannelsItemAccountsItem["label"];
  configured?: ChannelListResponseChannelsItemAccountsItem["configured"];
  live?: ChannelListResponseChannelsItemAccountsItem["live"];
  probe?: ChannelListResponseChannelsItemAccountsItem["probe"];
  fields?: ChannelListResponseChannelsItemAccountsItem["fields"];
};

// One channel row: what the daemon reports for a kind, plus the account
// fallback the console synthesises for an older daemon.
export interface ChannelRow {
  kind: ChannelListResponseChannelsItem["kind"];
  display: ChannelListResponseChannelsItem["display"];
  description?: ChannelListResponseChannelsItem["description"];
  transport?: ChannelListResponseChannelsItem["transport"];
  duplex?: ChannelListResponseChannelsItem["duplex"];
  media?: MediaCaps;
  config_section?: ChannelListResponseChannelsItem["config_section"];
  docs_url?: ChannelListResponseChannelsItem["docs_url"];
  connect_method?: ChannelListResponseChannelsItem["connect_method"];
  setup_steps?: ChannelListResponseChannelsItem["setup_steps"];
  configured?: ChannelListResponseChannelsItem["configured"];
  live?: ChannelListResponseChannelsItem["live"];
  probe?: ChannelProbe;
  fields?: ChannelField[] | null;
  accounts?: ChannelAccount[] | null;
}

// ── the copy both shells share ──────────────────────────────────────────────

// POPULAR_CHANNELS are the ones operators wire first — they lead the grid (and
// the start-here chips) so the likely answer isn't buried in an alphabetical
// wall of ~34 identical "needs setup" cards.
export const POPULAR_CHANNELS = ["telegram", "email", "slack", "discord", "whatsapp"];

export const CHANNELS_START_HERE = "Nothing connected yet — start with one of these:";
export const CHANNELS_EMPTY_TITLE = "No channels";
export const CHANNELS_EMPTY_HINT = "The daemon reported no communication channels.";

export const CHANNEL_ACCOUNT_SLUG_ERROR =
  "Account name must be a slug: lowercase letters/digits/-/_ (max 32)";
export const CHANNEL_ACCOUNT_NAME_PLACEHOLDER = "e.g. work, personal — blank = default account";
export const CHANNEL_SAVE_HINT = "Secrets are stored in the vault. Restart to apply.";
export const CHANNEL_NO_FIELDS = "No configurable fields.";
export const CHANNEL_STEPS_TITLE = "What you'll need";
export const CHANNEL_TEST_LABEL = "Test:";
export const CHANNEL_TEST_TEXT = "✅ AGEZT test message";
export const CHANNEL_TEST_NOT_LIVE_TOAST =
  "Configure and restart first — the account must be live to test";
export const CHANNEL_ACCOUNT_REMOVED_TOAST = "Account removed — restart to apply";
export const CHANNEL_REMOVE_ACCOUNT_TITLE = "Remove account";
export const CHANNEL_REMOVE_MESSAGE = "This deletes the account's stored credentials. Restart to apply.";

export const CHANNEL_QR_ALT = "login QR";
export const CHANNEL_QR_CAPTION = "Scan with WhatsApp → Linked devices, then re-check.";
export const CHANNEL_QR_NO_IMAGE = "no QR available";
export const CHANNEL_GATEWAY_PROBE_FAILED = "probe failed";

export const CHANNEL_OAUTH_CLIENT_MISSING = "Enter the OAuth client id and client secret first";
export const CHANNEL_OAUTH_INSTANCE_MISSING = "Enter your instance URL first";
export const CHANNEL_OAUTH_OPENING = "Opening provider…";
export const CHANNEL_OAUTH_WAITING = "Waiting for you to authorize in the new tab…";
export const CHANNEL_OAUTH_CONNECTED = "Connected ✓";
export const CHANNEL_OAUTH_START_FAILED = "could not start OAuth";
export const CHANNEL_OAUTH_AUTHORIZE_FAILED = "authorization failed";
export const CHANNEL_OAUTH_TIMED_OUT = "timed out waiting for authorization";

export const CHANNELS_DELIVERY_TITLE = "Delivery log";
export const CHANNELS_DELIVERY_PAGE = 50;
export const CHANNELS_DELIVERY_LOADING = "loading…";
export const CHANNELS_DELIVERY_EMPTY = "no entries yet";
export const CHANNELS_DELIVERY_FILTERED_EMPTY =
  "nothing in the loaded pages — load more to search further back";
export const CHANNELS_DELIVERY_END = "— end of delivery log —";

// ── accounts and their status ───────────────────────────────────────────────

// channelInstanceKey addresses a channel account: bare kind for the default,
// "kind#label" for a named one.
export function channelInstanceKey(kind: string, label: string): string {
  return label ? `${kind}#${label}` : kind;
}

// channelAccounts returns a row's accounts, falling back to a synthetic default
// account built from the top-level fields (back-compat with an older daemon).
export function channelAccounts(r: ChannelRow): ChannelAccount[] {
  if (r.accounts && r.accounts.length) return r.accounts;
  return [{ label: "", configured: r.configured, live: r.live, fields: r.fields ?? [] }];
}

export interface ChannelStatusView {
  label: string;
  tone: "good" | "warn";
  live: boolean;
}

// channelStatus is the one status badge every shell draws for a row or an
// account: live wins, then configured-but-not-live (restart), then needs setup.
// Before all of them comes a channel that cannot reach its service, or gave up: its
// process runs, but nothing arrives.
export function channelStatus(
  live?: boolean,
  configured?: boolean,
  roundtrip?: string,
): ChannelStatusView {
  if (roundtrip === "not_connected") return { label: "not connected", tone: "warn", live: false };
  if (roundtrip === "not_delivered") return { label: "last message lost", tone: "warn", live: false };
  if (roundtrip === "stopped") return { label: "stopped", tone: "warn", live: false };
  if (live) return { label: "live", tone: "good", live: true };
  if (configured) return { label: "configured · restart", tone: "warn", live: false };
  return { label: "needs setup", tone: "warn", live: false };
}

export interface ChannelRoundtripView {
  label: string;
  title: string;
  tone: "good" | "warn";
}

// channelRoundtrip is the probe verdict beside the status badge. "setup first"
// next to "needs setup" is the same sentence twice, so only an
// already-configured channel that still cannot round-trip has news here.
export function channelRoundtrip(
  probe: ChannelProbe | undefined,
  configured?: boolean,
): ChannelRoundtripView | null {
  const status = probe?.roundtrip_status;
  if (!status) return null;
  if (status === "ready") return { label: "roundtrip ready", title: "ready", tone: "good" };
  // The status badge says these already, and channelProblems why.
  if (["not_connected", "not_delivered", "stopped"].includes(status)) return null;
  if (status === "restart_required") {
    return { label: "restart first", title: "restart required", tone: "warn" };
  }
  if (!configured) return null;
  return { label: "setup first", title: "setup required", tone: "warn" };
}

// channelProblems says why accounts receive nothing, naming them where there are more.
export function channelProblems(accounts: ChannelAccount[]): string[] {
  return accounts
    .filter((a) => a.probe?.problem)
    .map((a) =>
      accounts.length > 1 ? `${a.label || "default"}: ${a.probe?.problem}` : `${a.probe?.problem}`,
    );
}

// channelGridOrder sorts the grid: live first, then configured, then the
// popular kinds, then the long tail alphabetically. Returns a copy.
export function channelGridOrder(rows: ChannelRow[]): ChannelRow[] {
  const rank = (r: ChannelRow) =>
    r.live ? 0 : r.configured ? 1 : POPULAR_CHANNELS.includes(r.kind) ? 2 : 3;
  return [...rows].sort(
    (a, b) => rank(a) - rank(b) || a.display.localeCompare(b.display),
  );
}

export interface ChannelCounts {
  total: number;
  live: number;
  configured: number;
  roundtripReady: number;
  media: number;
}

// channelCarriesMedia says whether a channel carries any non-text modality.
export function channelCarriesMedia(media?: MediaCaps): boolean {
  return !!(media && (media.image_in || media.image_out || media.voice_in || media.voice_out));
}

export function channelCounts(rows: ChannelRow[]): ChannelCounts {
  let live = 0;
  let configured = 0;
  let roundtripReady = 0;
  let media = 0;
  for (const r of rows) {
    if (channelStatus(r.live, r.configured, r.probe?.roundtrip_status).live) live++;
    if (r.configured) configured++;
    if (r.probe?.roundtrip_status === "ready") roundtripReady++;
    if (channelCarriesMedia(r.media)) media++;
  }
  return { total: rows.length, live, configured, roundtripReady, media };
}

// channelCensus is the page subtitle: one line that carries all five counts.
export function channelCensus(rows: ChannelRow[]): string {
  const c = channelCounts(rows);
  return `${c.total} channels · ${c.live} live · ${c.configured} configured · ${c.roundtripReady} round-trip ready · ${c.media} carry media`;
}

type ChannelMediaKind = "image" | "voice";
export interface ChannelMediaView {
  kind: ChannelMediaKind;
  title: string;
  direction: "in" | "out" | "both";
}

// channelMediaViews lists the non-text modalities a channel carries, each with
// the hover sentence naming its direction.
export function channelMediaViews(media?: MediaCaps): ChannelMediaView[] {
  if (!media) return [];
  const out: ChannelMediaView[] = [];
  const add = (kind: ChannelMediaKind, inbound?: boolean, outbound?: boolean) => {
    if (!inbound && !outbound) return;
    const word = kind === "image" ? "Image" : "Voice";
    const title = `${word} ${inbound ? "receive" : ""}${inbound && outbound ? " + " : ""}${outbound ? "send" : ""}`;
    out.push({
      kind,
      title,
      direction: inbound && outbound ? "both" : inbound ? "in" : "out",
    });
  };
  add("image", media.image_in, media.image_out);
  add("voice", media.voice_in, media.voice_out);
  return out;
}

// channelDirectionLabel words the duplex flag.
export function channelDirectionLabel(duplex?: boolean): string {
  return duplex ? "two-way" : "outbound only";
}

// channelAccountCountLabel counts a channel's accounts (and how many are live).
export function channelAccountCountLabel(accounts: ChannelAccount[]): string {
  const live = accounts.filter((a) => a.live && !a.probe?.problem).length;
  return `${accounts.length} accounts${live ? ` · ${live} live` : ""}`;
}

// channelNewAccount is the empty account the Add account action opens with:
// every field cleared and unset, so a save writes only what the operator types.
export function channelNewAccount(row: ChannelRow): ChannelAccount {
  return {
    label: "",
    fields: (row.fields ?? []).map((f) => ({ ...f, value: "", set: false })),
  };
}

// ── the connect form's rules ────────────────────────────────────────────────

// channelDraftSeed is the initial draft: non-secret fields that already carry a
// value. Secrets are never seeded — an empty secret input must not clobber a
// stored one.
export function channelDraftSeed(account: ChannelAccount): Record<string, string> {
  const seed: Record<string, string> = {};
  for (const f of account.fields ?? []) if (!f.secret && f.value) seed[f.env] = f.value;
  return seed;
}

// channelAccountNameError validates the account label: blank means the default
// account and is allowed; a non-blank name must be a slug.
export function channelAccountNameError(label: string): string | null {
  const lbl = label.trim();
  if (lbl && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(lbl)) return CHANNEL_ACCOUNT_SLUG_ERROR;
  return null;
}

// channelFieldWrites builds the /api/channel/account/set payloads for a save:
// pinned env fields are skipped, untouched fields are skipped, and an empty
// secret is skipped so a stored secret is not clobbered.
export type ChannelFieldWrite = Pick<
  ChannelAccountSetRequest,
  "kind" | "label" | "name" | "value"
>;

export function channelFieldWrites(
  account: ChannelAccount,
  draft: Record<string, string>,
  kind: string,
  label: string,
): ChannelFieldWrite[] {
  const writes: ChannelFieldWrite[] = [];
  for (const f of account.fields ?? []) {
    if (f.env_pinned) continue;
    const v = draft[f.env];
    if (v === undefined) continue;
    if (f.secret && v.trim() === "") continue;
    writes.push({ kind, label, name: f.env, value: v });
  }
  return writes;
}

export interface ChannelToast {
  message: string;
  kind: "success" | "info";
}

// channelSaveToast words the save result, singular and plural alike.
export function channelSaveToast(display: string, label: string, wrote: number): ChannelToast {
  if (wrote > 0) {
    return {
      message: `Saved ${display}${label ? ` · ${label}` : ""} — restart to apply`,
      kind: "success",
    };
  }
  return { message: "No changes to save", kind: "info" };
}

// channelAccountTitle names the connect dialog: "Add Telegram" or
// "Edit Telegram · work".
export function channelAccountTitle(display: string, isNew: boolean, label: string): string {
  return `${isNew ? "Add" : "Edit"} ${display}${label ? ` · ${label}` : ""}`;
}

// channelShowSteps says whether the "What you'll need" list starts open: only
// while adding a new account to a channel that has setup steps.
export function channelShowSteps(row: ChannelRow, isNew: boolean): boolean {
  return isNew && !!row.setup_steps?.length;
}

// channelRemovePayload is the /api/channel/account/remove body.
export function channelRemovePayload(kind: string, label: string): ChannelAccountRemoveRequest {
  return { kind, label };
}

// channelRemoveConfirm is the confirm dialog a labelled account's removal asks.
export interface ChannelRemoveConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
}

export function channelRemoveConfirm(display: string, label: string): ChannelRemoveConfirm {
  return {
    title: `Remove ${display}${label ? ` · ${label}` : ""}?`,
    message: CHANNEL_REMOVE_MESSAGE,
    confirmLabel: "Remove",
    danger: true,
  };
}

// channelTestPayload is the /api/send body a test message posts: the channel
// instance key names the account, the recipient is trimmed, and the text is the
// fixed probe message.
export function channelTestPayload(
  kind: string,
  label: string,
  to: string,
): Pick<SendRequest, "channel" | "to" | "text"> {
  return {
    channel: channelInstanceKey(kind, label),
    to: to.trim(),
    text: CHANNEL_TEST_TEXT,
  };
}

export function channelTestSentToast(display: string, label: string): string {
  return `Test sent via ${display}${label ? ` · ${label}` : ""}`;
}

export function channelTestFailedToast(display: string, message: string): string {
  return `${display}: ${message}`;
}

export function channelTestButtonTitle(live?: boolean): string {
  return live
    ? "Send a test message now"
    : "Live accounts only — configure + restart first";
}

// ── OAuth connect ───────────────────────────────────────────────────────────

// channelIsQR marks a gateway channel (the WhatsApp QR pair or any qr-method
// channel).
export function channelIsQR(row: ChannelRow): boolean {
  return row.connect_method === "qr" || row.kind === "whatsappgw";
}

// channelIsOAuth marks a channel that can "Connect with X" instead of pasting
// a token.
export function channelIsOAuth(row: ChannelRow): boolean {
  return row.connect_method === "oauth";
}

// channelOAuthInstanceField is the env var an OAuth channel needs before it
// can start (Mastodon's instance URL); every other channel has none.
export function channelOAuthInstanceField(kind: string): string {
  return kind === "mastodon" ? "AGEZT_MASTODON_SERVER" : "";
}

// channelOAuthInstance seeds the instance input from the account's stored
// field value ("" when the channel has no instance field or no value).
export function channelOAuthInstance(account: ChannelAccount, kind: string): string {
  const field = channelOAuthInstanceField(kind);
  if (!field) return "";
  return (account.fields ?? []).find((f) => f.env === field)?.value || "";
}

// channelOAuthRedirectURI is the callback URL the OAuth app must allow.
export function channelOAuthRedirectURI(origin: string): string {
  return origin ? `${origin}/oauth/callback` : "/oauth/callback";
}

// channelOAuthProblem validates the three inputs an OAuth start needs, in the
// order the operator types them: the client credentials, then the instance
// URL, then the account name slug.
export function channelOAuthProblem(
  kind: string,
  label: string,
  oauth: { clientId: string; clientSecret: string; instance: string },
): string | null {
  if (!oauth.clientId.trim() || !oauth.clientSecret.trim()) return CHANNEL_OAUTH_CLIENT_MISSING;
  if (channelOAuthInstanceField(kind) && !oauth.instance.trim()) return CHANNEL_OAUTH_INSTANCE_MISSING;
  return channelAccountNameError(label);
}

// channelOAuthStartPayload is the trimmed /api/channel/oauth/start body.
export type ChannelOAuthStartBody = Pick<
  ChannelOauthStartRequest,
  "kind" | "label" | "client_id" | "client_secret" | "redirect_uri" | "instance_url"
>;

export function channelOAuthStartPayload(
  kind: string,
  label: string,
  oauth: { clientId: string; clientSecret: string; instance: string },
  redirectURI: string,
): ChannelOAuthStartBody {
  return {
    kind,
    label: label.trim(),
    client_id: oauth.clientId.trim(),
    client_secret: oauth.clientSecret.trim(),
    redirect_uri: redirectURI,
    instance_url: oauth.instance.trim(),
  };
}

// channelOAuthStatusPayload is the /api/channel/oauth/status body.
export function channelOAuthStatusPayload(state: string): ChannelOauthStatusRequest {
  return { state };
}

export function channelOAuthConnectedToast(display: string, label: string): ChannelToast {
  return {
    message: `Connected ${display}${label ? ` · ${label}` : ""} — restart to apply`,
    kind: "success",
  };
}

// ── gateway QR / connection probe ───────────────────────────────────────────

// channelGatewayArgs reads the four gateway fields out of the live draft.
export type ChannelGatewayArgs = Pick<WhatsappgwQrRequest, "url" | "backend" | "session" | "key">;

export function channelGatewayArgs(draft: Record<string, string>): ChannelGatewayArgs {
  return {
    url: draft["AGEZT_WHATSAPPGW_URL"] || "",
    backend: draft["AGEZT_WHATSAPPGW_BACKEND"] || "",
    session: draft["AGEZT_WHATSAPPGW_SESSION"] || "",
    key: draft["AGEZT_WHATSAPPGW_KEY"] || "",
  };
}

export type ChannelGatewayResult = Pick<
  WhatsappgwStatusResponse,
  "connected" | "status" | "error"
>;

// channelGatewayResult turns the /api/whatsappgw/status answer into the state
// the probe row renders; a non-ok answer carries the daemon's error or the
// fixed probe failure sentence.
export function channelGatewayResult(r: {
  ok?: boolean;
  connected?: boolean;
  status?: string;
  error?: string;
}): ChannelGatewayResult {
  return {
    connected: r.connected,
    status: r.status,
    error: r.ok ? undefined : r.error || CHANNEL_GATEWAY_PROBE_FAILED,
  };
}

export interface ChannelGatewayVerdict {
  kind: "error" | "ok" | "warn";
  text: string;
}

// channelGatewayVerdict words the connection probe result; a probe that has
// neither run nor reported anything has no verdict to draw.
export function channelGatewayVerdict(gw: {
  connected?: boolean;
  status?: string;
  error?: string;
}): ChannelGatewayVerdict | null {
  if (gw.error) return { kind: "error", text: gw.error };
  if (gw.connected === undefined && !gw.status) return null;
  if (gw.connected) return { kind: "ok", text: "✓ logged in & ready" };
  return { kind: "warn", text: `not logged in (${gw.status || "scan the QR"})` };
}

export interface ChannelQrImage {
  img?: string;
  error?: string;
}

// channelQrResult reads the /api/whatsappgw/qr answer: a QR image when the
// daemon returned one, otherwise the daemon's error or the fixed sentence.
export function channelQrResult(r: {
  ok?: boolean;
  qr?: string;
  error?: string;
}): ChannelQrImage {
  if (r.ok && r.qr) return { img: r.qr };
  return { error: r.error || CHANNEL_QR_NO_IMAGE };
}

// channelQrVisible shows the QR button only once a gateway URL is typed and the
// gateway is not already logged in.
export function channelQrVisible(
  draft: Record<string, string>,
  gw: { connected?: boolean },
): boolean {
  return !!draft["AGEZT_WHATSAPPGW_URL"] && !gw.connected;
}

// ── the delivery log ────────────────────────────────────────────────────────

export interface ChannelDeliveryRow {
  seq: number;
  channel: string;
  event: string;
  statusCode: string;
  ok: boolean;
  ts?: number;
}

// channelDeliveryRow normalises one /api/webhook_log row for the delivery log:
// the status is good only on a 2xx code, and the fields are flattened to the
// strings the row prints.
export function channelDeliveryRow(
  raw: Record<string, unknown> & { seq?: number },
): ChannelDeliveryRow {
  const sc = typeof raw.status_code === "number" ? raw.status_code : Number(raw.status_code);
  const ok = !Number.isNaN(sc) && sc >= 200 && sc < 300;
  return {
    seq: typeof raw.seq === "number" ? raw.seq : 0,
    channel: String(raw.channel ?? ""),
    event: String(raw.event ?? ""),
    statusCode: String(raw.status_code ?? ""),
    ok,
    ts: typeof raw.ts_unix_ms === "number" ? raw.ts_unix_ms : undefined,
  };
}

export function channelDeliveryLoadMoreLabel(page: number = CHANNELS_DELIVERY_PAGE): string {
  return `Load ${page} more`;
}

export function channelDeliveryMoreError(message: string): string {
  return `couldn't load more: ${message}`;
}
