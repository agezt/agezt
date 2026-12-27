// Channels: the rules and the words of the page where a person connects Telegram, email
// and the others. Pure: no fetch and no DOM.
//
// The view types narrow the daemon's `/api/channels` row to the fields the console reads;
// the viewtypes and payloadtypes ratchets pin them to the generated catalog.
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
  WebhookLogResponseDeliveriesItem,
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

interface ChannelProbe {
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

// ── the copy ──────────────────────────────────────────────

// The ones most people want lead the list, so the likely answer is not somewhere in an
// alphabet of 34.
export const POPULAR_CHANNELS = ["telegram", "email", "slack", "discord", "whatsapp"];

export const CHANNELS_START_HERE = "Connect your first channel";
export const CHANNELS_EMPTY_TITLE = "No channels to connect";
export const CHANNELS_EMPTY_HINT = "This build of AGEZT carries no channels.";

export const CHANNEL_ACCOUNT_SLUG_ERROR =
  "An account name has lower-case letters, digits, - and _, and at most 32 of them";
export const CHANNEL_ACCOUNT_NAME_PLACEHOLDER = "For example work";
export const CHANNEL_SAVE_HINT = "Keys and tokens are kept in the vault. The change works after a restart of AGEZT.";
export const CHANNEL_NO_FIELDS = "There is nothing to fill in for this channel.";
export const CHANNEL_STEPS_TITLE = "How to get what you need";
export const CHANNEL_TEST_TEXT = "✅ AGEZT test message";
export const CHANNEL_TEST_NOT_LIVE_TOAST =
  "This account does not work yet. Finish its setup and restart AGEZT first.";
export const CHANNEL_ACCOUNT_REMOVED_TOAST = "Account removed. It stops after a restart of AGEZT.";
export const CHANNEL_REMOVE_ACCOUNT_TITLE = "Remove account";
export const CHANNEL_REMOVE_MESSAGE = "Its saved keys are deleted. It stops after a restart of AGEZT.";

export const CHANNEL_QR_ALT = "QR code to log in";
export const CHANNEL_QR_CAPTION = "In WhatsApp, open Linked devices and scan this. Then check the connection again.";
export const CHANNEL_QR_NO_IMAGE = "There is no QR code";
export const CHANNEL_GATEWAY_PROBE_FAILED = "The gateway did not answer";

export const CHANNEL_OAUTH_CLIENT_MISSING = "Enter the client ID and the client secret first";
export const CHANNEL_OAUTH_INSTANCE_MISSING = "Enter the address of your server first";
export const CHANNEL_OAUTH_OPENING = "Opening the sign-in…";
export const CHANNEL_OAUTH_WAITING = "Waiting for you in the new tab…";
export const CHANNEL_OAUTH_CONNECTED = "Connected";
export const CHANNEL_OAUTH_START_FAILED = "The sign-in could not start";
export const CHANNEL_OAUTH_AUTHORIZE_FAILED = "The sign-in failed";
export const CHANNEL_OAUTH_TIMED_OUT = "Nobody signed in, so it stopped waiting";

export const CHANNELS_DELIVERY_TITLE = "Recent deliveries";
export const CHANNELS_DELIVERY_PAGE = 50;
export const CHANNELS_DELIVERY_LOADING = "Loading…";
export const CHANNELS_DELIVERY_EMPTY = "Nothing was delivered yet.";
export const CHANNELS_DELIVERY_FILTERED_EMPTY =
  "Nothing among the newest ones. Load more to look further back.";
export const CHANNELS_DELIVERY_END = "That is all of them.";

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

/** A channel's name, with the account when there is a name for it: "Telegram (work)". */
export function channelNamed(display: string, label: string): string {
  return label ? `${display} (${label})` : display;
}

export interface ChannelStatusView {
  label: string;
  tone: "good" | "warn";
  /** It works: there is nothing to say, and the console draws no badge. */
  live: boolean;
}

// channelStatus is the one word on a channel or an account. What is wrong wins over what
// runs: a channel that cannot reach its service has a running process and gets nothing.
export function channelStatus(
  live?: boolean,
  configured?: boolean,
  roundtrip?: string,
): ChannelStatusView {
  const off = (label: string): ChannelStatusView => ({ label, tone: "warn", live: false });
  if (roundtrip === "not_connected") return off("Not connected");
  if (roundtrip === "not_delivered") return off("Last message lost");
  if (roundtrip === "stopped") return off("Stopped");
  if (configured && roundtrip === "restart_required") return off("Restart needed");
  if (configured && roundtrip === "needs_setup") return off("Setup not finished");
  if (live) return { label: "Working", tone: "good", live: true };
  return off(configured ? "Restart needed" : "Not set up");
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

/** What a channel can do, as one plain line under its name. */
export function channelAbility(row: Pick<ChannelRow, "duplex" | "media">): string {
  const m = row.media ?? {};
  const extra = [
    (m.image_in || m.image_out) && "pictures",
    (m.voice_in || m.voice_out) && "voice",
  ].filter(Boolean);
  const base = row.duplex ? "Chat both ways" : "Only sends to you";
  return extra.length ? `${base}, with ${extra.join(" and ")}` : base;
}

/** The channels a search finds, by name or by what the daemon says about them. */
export function channelFilter(rows: ChannelRow[], query: string): ChannelRow[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => `${r.kind} ${r.display} ${r.description ?? ""}`.toLowerCase().includes(q));
}

type ChannelMediaKind = "image" | "voice";
export interface ChannelMediaView {
  kind: ChannelMediaKind;
  title: string;
  direction: "in" | "out" | "both";
}

// channelMediaViews lists the non-text modalities a channel carries, each with
// the sentence naming its direction.
export function channelMediaViews(media?: MediaCaps): ChannelMediaView[] {
  if (!media) return [];
  const out: ChannelMediaView[] = [];
  const add = (kind: ChannelMediaKind, inbound?: boolean, outbound?: boolean) => {
    if (!inbound && !outbound) return;
    const word = kind === "image" ? "pictures" : "voice";
    const title = `${inbound ? "Receives" : "Sends"}${inbound && outbound ? " and sends" : ""} ${word}`;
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

// channelAccountCountLabel counts a channel's accounts (and how many are live).
export function channelAccountCountLabel(accounts: ChannelAccount[]): string {
  const live = accounts.filter((a) => channelStatus(a.live, a.configured, a.probe?.roundtrip_status).live && !a.probe?.problem).length;
  return `${accounts.length} account${accounts.length === 1 ? "" : "s"}, ${live === accounts.length ? "all" : live || "none"} working`;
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
      message: `${channelNamed(display, label)} is saved. It works after a restart of AGEZT.`,
      kind: "success",
    };
  }
  return { message: "No changes to save", kind: "info" };
}

// channelAccountTitle names the connect dialog: "Connect Telegram" or
// "Edit Telegram (work)".
export function channelAccountTitle(display: string, isNew: boolean, label: string): string {
  return `${isNew ? "Connect" : "Edit"} ${channelNamed(display, label)}`;
}

// channelShowSteps says whether the "How to get what you need" list starts open: only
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
    title: `Remove ${channelNamed(display, label)}?`,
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
  return `Test sent with ${channelNamed(display, label)}`;
}

export function channelTestFailedToast(display: string, message: string): string {
  return `${display}: ${message}`;
}

export function channelTestButtonTitle(live?: boolean): string {
  return live
    ? "Send a test message now"
    : "This account does not work yet";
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
    message: `${channelNamed(display, label)} is connected. It works after a restart of AGEZT.`,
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
  if (gw.connected) return { kind: "ok", text: "Logged in and ready" };
  return { kind: "warn", text: `Not logged in (${gw.status || "scan the QR code"})` };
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
  /** The host it went to: the rest of an address may hold a secret. */
  to: string;
  event: string;
  /** Why it did not arrive, or "" when it did. */
  failure: string;
  ts: number;
}

export function channelDeliveryRow(raw: WebhookLogResponseDeliveriesItem): ChannelDeliveryRow {
  let to = "an address that cannot be read";
  try {
    to = new URL(raw.url).host || to;
  } catch {
    // It stays unnamed.
  }
  // Older deliveries carry the whole address in the error, as in `Post "https://…": …`.
  const error = raw.error?.replace(/^\w+ "[^"]*": /, "").replace(/https?:\/\/\S+/g, "the address");
  const failure = raw.ok ? "" : raw.status ? `it answered ${raw.status}` : error || "no answer";
  return { seq: raw.seq, to, event: raw.event_kind, failure, ts: raw.ts_unix_ms };
}

export function channelDeliveryLoadMoreLabel(page: number = CHANNELS_DELIVERY_PAGE): string {
  return `Load ${page} more`;
}

export function channelDeliveryMoreError(message: string): string {
  return `Could not load more: ${message}`;
}
