// The Channels rules (`lib/channels.ts`) — what the V2 surface, the shared
// connect dialog and the legacy page all read. Every sentence, verdict,
// payload and reader is pinned here so the three consumers cannot drift.
import { describe, expect, it } from "vitest";
import {
  CHANNEL_ACCOUNT_NAME_PLACEHOLDER,
  CHANNEL_ACCOUNT_REMOVED_TOAST,
  CHANNEL_ACCOUNT_SLUG_ERROR,
  CHANNEL_GATEWAY_PROBE_FAILED,
  CHANNEL_NO_FIELDS,
  CHANNEL_OAUTH_AUTHORIZE_FAILED,
  CHANNEL_OAUTH_CLIENT_MISSING,
  CHANNEL_OAUTH_CONNECTED,
  CHANNEL_OAUTH_INSTANCE_MISSING,
  CHANNEL_OAUTH_OPENING,
  CHANNEL_OAUTH_START_FAILED,
  CHANNEL_OAUTH_TIMED_OUT,
  CHANNEL_OAUTH_WAITING,
  CHANNEL_QR_ALT,
  CHANNEL_QR_CAPTION,
  CHANNEL_QR_NO_IMAGE,
  CHANNEL_REMOVE_ACCOUNT_TITLE,
  CHANNEL_REMOVE_MESSAGE,
  CHANNEL_SAVE_HINT,
  CHANNEL_STEPS_TITLE,
  CHANNEL_TEST_LABEL,
  CHANNEL_TEST_NOT_LIVE_TOAST,
  CHANNEL_TEST_TEXT,
  CHANNELS_DELIVERY_EMPTY,
  CHANNELS_DELIVERY_END,
  CHANNELS_DELIVERY_FILTERED_EMPTY,
  CHANNELS_DELIVERY_LOADING,
  CHANNELS_DELIVERY_PAGE,
  CHANNELS_DELIVERY_TITLE,
  CHANNELS_EMPTY_HINT,
  CHANNELS_EMPTY_TITLE,
  CHANNELS_START_HERE,
  POPULAR_CHANNELS,
  channelAccountCountLabel,
  channelAccountNameError,
  channelAccountTitle,
  channelAccounts,
  channelCarriesMedia,
  channelCensus,
  channelCounts,
  channelDeliveryLoadMoreLabel,
  channelDeliveryMoreError,
  channelDeliveryRow,
  channelDirectionLabel,
  channelDraftSeed,
  channelFieldWrites,
  channelGatewayArgs,
  channelGatewayResult,
  channelGatewayVerdict,
  channelGridOrder,
  channelInstanceKey,
  channelIsOAuth,
  channelIsQR,
  channelMediaViews,
  channelNewAccount,
  channelOAuthConnectedToast,
  channelOAuthInstance,
  channelOAuthInstanceField,
  channelOAuthProblem,
  channelOAuthRedirectURI,
  channelOAuthStartPayload,
  channelOAuthStatusPayload,
  channelQrResult,
  channelQrVisible,
  channelRemoveConfirm,
  channelRemovePayload,
  channelProblems,
  channelRoundtrip,
  channelSaveToast,
  channelShowSteps,
  channelStatus,
  channelTestButtonTitle,
  channelTestFailedToast,
  channelTestPayload,
  channelTestSentToast,
  type ChannelAccount,
  type ChannelField,
  type ChannelRow,
} from "@/lib/channels";

function field(over: Partial<ChannelField> = {}): ChannelField {
  return {
    env: "AGEZT_TELEGRAM_TOKEN",
    label: "Bot token",
    secret: true,
    required: true,
    help: "",
    set: false,
    value: "",
    env_pinned: false,
    ...over,
  };
}

function row(over: Partial<ChannelRow> = {}): ChannelRow {
  return { kind: "telegram", display: "Telegram", ...over };
}

function account(over: Partial<ChannelAccount> = {}): ChannelAccount {
  return { label: "", ...over };
}

describe("the shared copy", () => {
  it("keeps the popular five in the order operators wire them", () => {
    expect(POPULAR_CHANNELS).toEqual(["telegram", "email", "slack", "discord", "whatsapp"]);
  });

  it("pins every sentence both shells show", () => {
    expect(CHANNELS_START_HERE).toBe("Nothing connected yet — start with one of these:");
    expect(CHANNELS_EMPTY_TITLE).toBe("No channels");
    expect(CHANNELS_EMPTY_HINT).toBe("The daemon reported no communication channels.");
    expect(CHANNEL_ACCOUNT_SLUG_ERROR).toBe(
      "Account name must be a slug: lowercase letters/digits/-/_ (max 32)",
    );
    expect(CHANNEL_ACCOUNT_NAME_PLACEHOLDER).toBe("e.g. work, personal — blank = default account");
    expect(CHANNEL_SAVE_HINT).toBe("Secrets are stored in the vault. Restart to apply.");
    expect(CHANNEL_NO_FIELDS).toBe("No configurable fields.");
    expect(CHANNEL_STEPS_TITLE).toBe("What you'll need");
    expect(CHANNEL_TEST_LABEL).toBe("Test:");
    expect(CHANNEL_TEST_TEXT).toBe("✅ AGEZT test message");
    expect(CHANNEL_TEST_NOT_LIVE_TOAST).toBe(
      "Configure and restart first — the account must be live to test",
    );
    expect(CHANNEL_ACCOUNT_REMOVED_TOAST).toBe("Account removed — restart to apply");
    expect(CHANNEL_REMOVE_ACCOUNT_TITLE).toBe("Remove account");
    expect(CHANNEL_REMOVE_MESSAGE).toBe(
      "This deletes the account's stored credentials. Restart to apply.",
    );
    expect(CHANNEL_QR_ALT).toBe("login QR");
    expect(CHANNEL_QR_CAPTION).toBe("Scan with WhatsApp → Linked devices, then re-check.");
    expect(CHANNEL_QR_NO_IMAGE).toBe("no QR available");
    expect(CHANNEL_GATEWAY_PROBE_FAILED).toBe("probe failed");
    expect(CHANNEL_OAUTH_CLIENT_MISSING).toBe("Enter the OAuth client id and client secret first");
    expect(CHANNEL_OAUTH_INSTANCE_MISSING).toBe("Enter your instance URL first");
    expect(CHANNEL_OAUTH_OPENING).toBe("Opening provider…");
    expect(CHANNEL_OAUTH_WAITING).toBe("Waiting for you to authorize in the new tab…");
    expect(CHANNEL_OAUTH_CONNECTED).toBe("Connected ✓");
    expect(CHANNEL_OAUTH_START_FAILED).toBe("could not start OAuth");
    expect(CHANNEL_OAUTH_AUTHORIZE_FAILED).toBe("authorization failed");
    expect(CHANNEL_OAUTH_TIMED_OUT).toBe("timed out waiting for authorization");
    expect(CHANNELS_DELIVERY_TITLE).toBe("Delivery log");
    expect(CHANNELS_DELIVERY_PAGE).toBe(50);
    expect(CHANNELS_DELIVERY_LOADING).toBe("loading…");
    expect(CHANNELS_DELIVERY_EMPTY).toBe("no entries yet");
    expect(CHANNELS_DELIVERY_FILTERED_EMPTY).toBe(
      "nothing in the loaded pages — load more to search further back",
    );
    expect(CHANNELS_DELIVERY_END).toBe("— end of delivery log —");
  });
});

describe("accounts and their status", () => {
  it("channelInstanceKey addresses the default bare and a named account with #", () => {
    expect(channelInstanceKey("telegram", "")).toBe("telegram");
    expect(channelInstanceKey("telegram", "work")).toBe("telegram#work");
  });

  it("channelAccounts prefers the account list, else synthesises the default", () => {
    const accounts = [account({ label: "work" })];
    expect(channelAccounts(row({ accounts }))).toBe(accounts);
    expect(channelAccounts(row({ accounts: [] }))).toEqual([
      { label: "", configured: undefined, live: undefined, fields: [] },
    ]);
    const fields = [field()];
    expect(
      channelAccounts(row({ configured: true, live: false, fields, accounts: null })),
    ).toEqual([{ label: "", configured: true, live: false, fields }]);
  });

  it("channelStatus is live > configured·restart > needs setup", () => {
    expect(channelStatus(true, true)).toEqual({ label: "live", tone: "good", live: true });
    expect(channelStatus(true, false)).toEqual({ label: "live", tone: "good", live: true });
    expect(channelStatus(false, true)).toEqual({
      label: "configured · restart",
      tone: "warn",
      live: false,
    });
    expect(channelStatus(undefined, true)).toEqual({
      label: "configured · restart",
      tone: "warn",
      live: false,
    });
    expect(channelStatus(false, false)).toEqual({
      label: "needs setup",
      tone: "warn",
      live: false,
    });
    expect(channelStatus()).toEqual({ label: "needs setup", tone: "warn", live: false });
  });

  it("says of a channel that gets nothing why, and not that it is live", () => {
    expect(channelStatus(true, true, "not_connected").label).toBe("not connected");
    expect(channelStatus(false, true, "stopped").label).toBe("stopped");
    expect(channelStatus(true, true, "not_delivered").label).toBe("last message lost");
    expect(channelRoundtrip({ roundtrip_status: "not_connected" }, true)).toBeNull();
    const bad = { label: "work", probe: { problem: "login refused" } } as ChannelAccount;
    const rows = [{ kind: "email", display: "Email", live: true, probe: { roundtrip_status: "not_connected" } }];
    expect(channelCounts(rows as ChannelRow[]).live).toBe(0);
    expect(channelProblems([bad])).toEqual(["login refused"]);
    expect(channelProblems([{ label: "" }, bad])).toEqual(["work: login refused"]);
  });

  it("channelRoundtrip maps the probe verdict and hides setup-first on an unconfigured row", () => {
    expect(channelRoundtrip(undefined, true)).toBeNull();
    expect(channelRoundtrip({ roundtrip_ready: true }, true)).toBeNull();
    expect(channelRoundtrip({ roundtrip_status: "ready" }, false)).toEqual({
      label: "roundtrip ready",
      title: "ready",
      tone: "good",
    });
    expect(channelRoundtrip({ roundtrip_status: "restart_required" }, false)).toEqual({
      label: "restart first",
      title: "restart required",
      tone: "warn",
    });
    expect(channelRoundtrip({ roundtrip_status: "needs_setup" }, false)).toBeNull();
    expect(channelRoundtrip({ roundtrip_status: "needs_setup" }, undefined)).toBeNull();
    expect(channelRoundtrip({ roundtrip_status: "needs_setup" }, true)).toEqual({
      label: "setup first",
      title: "setup required",
      tone: "warn",
    });
  });

  it("channelAccountCountLabel appends the live count only when there is one", () => {
    expect(channelAccountCountLabel([account({ label: "a" })])).toBe("1 accounts");
    expect(channelAccountCountLabel([account({ live: true }), account({ label: "b" })])).toBe(
      "2 accounts · 1 live",
    );
    expect(channelAccountCountLabel([account(), account({ label: "b" })])).toBe("2 accounts");
  });

  it("channelDirectionLabel words the duplex flag", () => {
    expect(channelDirectionLabel(true)).toBe("two-way");
    expect(channelDirectionLabel(false)).toBe("outbound only");
    expect(channelDirectionLabel(undefined)).toBe("outbound only");
  });
});

describe("the grid order and the census", () => {
  const rows: ChannelRow[] = [
    row({ kind: "beta", display: "Beta" }),
    row({ kind: "slack", display: "Slack" }),
    row({ kind: "alpha", display: "Alpha", configured: true }),
    row({ kind: "zeta", display: "Zeta", live: true }),
    row({ kind: "delta", display: "Delta", live: true }),
  ];

  it("channelGridOrder sorts live, configured, popular, then alphabetically — as a copy", () => {
    const ordered = channelGridOrder(rows);
    expect(ordered.map((r) => r.display)).toEqual(["Delta", "Zeta", "Alpha", "Slack", "Beta"]);
    expect(ordered).not.toBe(rows);
    expect(rows.map((r) => r.display)).toEqual(["Beta", "Slack", "Alpha", "Zeta", "Delta"]);
  });

  it("channelCarriesMedia is true for any single modality", () => {
    expect(channelCarriesMedia(undefined)).toBe(false);
    expect(channelCarriesMedia({})).toBe(false);
    expect(channelCarriesMedia({ image_in: false, image_out: false, voice_in: false, voice_out: false })).toBe(false);
    expect(channelCarriesMedia({ image_in: true })).toBe(true);
    expect(channelCarriesMedia({ image_out: true })).toBe(true);
    expect(channelCarriesMedia({ voice_in: true })).toBe(true);
    expect(channelCarriesMedia({ voice_out: true })).toBe(true);
  });

  it("channelCounts tallies all five counts", () => {
    const counted = channelCounts([
      row({ live: true, configured: true, probe: { roundtrip_status: "ready" }, media: { image_in: true } }),
      row({ configured: true, probe: { roundtrip_status: "restart_required" } }),
      row({ probe: { roundtrip_status: "ready" }, media: { voice_out: true } }),
    ]);
    expect(counted).toEqual({ total: 3, live: 1, configured: 2, roundtripReady: 2, media: 2 });
    expect(channelCounts([])).toEqual({ total: 0, live: 0, configured: 0, roundtripReady: 0, media: 0 });
  });

  it("channelCensus is the one-line sentence carrying all five counts", () => {
    expect(
      channelCensus([
        row({ live: true, configured: true, probe: { roundtrip_status: "ready" }, media: { image_in: true } }),
        row({ kind: "email", display: "Email" }),
      ]),
    ).toBe("2 channels · 1 live · 1 configured · 1 round-trip ready · 1 carry media");
  });
});

describe("media views", () => {
  it("channelMediaViews lists each modality with its direction and hover sentence", () => {
    expect(channelMediaViews(undefined)).toEqual([]);
    expect(channelMediaViews({})).toEqual([]);
    expect(
      channelMediaViews({ image_in: true, image_out: true, voice_in: false, voice_out: true }),
    ).toEqual([
      { kind: "image", title: "Image receive + send", direction: "both" },
      { kind: "voice", title: "Voice send", direction: "out" },
    ]);
    expect(channelMediaViews({ image_out: true })).toEqual([
      { kind: "image", title: "Image send", direction: "out" },
    ]);
    expect(channelMediaViews({ voice_in: true })).toEqual([
      { kind: "voice", title: "Voice receive", direction: "in" },
    ]);
  });
});

describe("the connect form's rules", () => {
  it("channelNewAccount clears every field value and set flag", () => {
    expect(
      channelNewAccount(row({ fields: [field({ value: "old", set: true }), field({ env: "E2", secret: false })] })),
    ).toEqual({
      label: "",
      fields: [
        field({ value: "", set: false }),
        field({ env: "E2", secret: false, value: "", set: false }),
      ],
    });
    expect(channelNewAccount(row({ fields: null }))).toEqual({ label: "", fields: [] });
    expect(channelNewAccount(row())).toEqual({ label: "", fields: [] });
  });

  it("channelDraftSeed seeds only non-secret values", () => {
    const seeded = channelDraftSeed(
      account({
        fields: [
          field({ env: "PUBLIC", secret: false, value: "hello" }),
          field({ env: "EMPTY", secret: false, value: "" }),
          field({ env: "SECRET", secret: true, value: "stored" }),
          field({ env: "NOVAL", secret: false }),
        ],
      }),
    );
    expect(seeded).toEqual({ PUBLIC: "hello" });
    expect(channelDraftSeed(account())).toEqual({});
  });

  it("channelAccountNameError allows blank and enforces a max-32 slug", () => {
    expect(channelAccountNameError("")).toBeNull();
    expect(channelAccountNameError("   ")).toBeNull();
    expect(channelAccountNameError("work")).toBeNull();
    expect(channelAccountNameError("a")).toBeNull();
    expect(channelAccountNameError("work_1-2")).toBeNull();
    expect(channelAccountNameError("a".repeat(32))).toBeNull();
    expect(channelAccountNameError("a".repeat(33))).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
    expect(channelAccountNameError("Work")).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
    expect(channelAccountNameError("-work")).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
    expect(channelAccountNameError("_work")).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
    expect(channelAccountNameError("work x")).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
    expect(channelAccountNameError("work.x")).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
  });

  it("channelFieldWrites skips pinned, untouched and blank secret fields", () => {
    const fields = [
      field({ env: "PINNED", env_pinned: true }),
      field({ env: "UNTOUCHED", secret: false }),
      field({ env: "BLANK_SECRET", secret: true }),
      field({ env: "SPACES_SECRET", secret: true }),
      field({ env: "NEW_SECRET", secret: true }),
      field({ env: "PLAIN", secret: false }),
    ];
    const writes = channelFieldWrites(
      account({ fields }),
      {
        PINNED: "x",
        BLANK_SECRET: "",
        SPACES_SECRET: "   ",
        NEW_SECRET: "tok",
        PLAIN: "",
      },
      "telegram",
      "work",
    );
    expect(writes).toEqual([
      { kind: "telegram", label: "work", name: "NEW_SECRET", value: "tok" },
      { kind: "telegram", label: "work", name: "PLAIN", value: "" },
    ]);
    expect(channelFieldWrites(account(), {}, "telegram", "")).toEqual([]);
  });

  it("channelSaveToast words the save result", () => {
    expect(channelSaveToast("Telegram", "work", 2)).toEqual({
      message: "Saved Telegram · work — restart to apply",
      kind: "success",
    });
    expect(channelSaveToast("Telegram", "", 1)).toEqual({
      message: "Saved Telegram — restart to apply",
      kind: "success",
    });
    expect(channelSaveToast("Telegram", "work", 0)).toEqual({
      message: "No changes to save",
      kind: "info",
    });
  });

  it("channelAccountTitle names the add and edit dialog", () => {
    expect(channelAccountTitle("Telegram", true, "")).toBe("Add Telegram");
    expect(channelAccountTitle("Telegram", true, "work")).toBe("Add Telegram · work");
    expect(channelAccountTitle("Telegram", false, "")).toBe("Edit Telegram");
    expect(channelAccountTitle("Telegram", false, "bot2")).toBe("Edit Telegram · bot2");
  });

  it("channelShowSteps opens the list only for a new account with setup steps", () => {
    expect(channelShowSteps(row({ setup_steps: ["one"] }), true)).toBe(true);
    expect(channelShowSteps(row({ setup_steps: ["one"] }), false)).toBe(false);
    expect(channelShowSteps(row({ setup_steps: [] }), true)).toBe(false);
    expect(channelShowSteps(row(), true)).toBe(false);
  });

  it("channelRemovePayload and channelRemoveConfirm build the removal ask", () => {
    expect(channelRemovePayload("telegram", "work")).toEqual({ kind: "telegram", label: "work" });
    expect(channelRemoveConfirm("Telegram", "work")).toEqual({
      title: "Remove Telegram · work?",
      message: CHANNEL_REMOVE_MESSAGE,
      confirmLabel: "Remove",
      danger: true,
    });
    expect(channelRemoveConfirm("Telegram", "")).toEqual({
      title: "Remove Telegram?",
      message: CHANNEL_REMOVE_MESSAGE,
      confirmLabel: "Remove",
      danger: true,
    });
  });

  it("channelTestPayload names the instance, trims the recipient and uses the fixed text", () => {
    expect(channelTestPayload("telegram", "", " 999 ")).toEqual({
      channel: "telegram",
      to: "999",
      text: CHANNEL_TEST_TEXT,
    });
    expect(channelTestPayload("telegram", "work", " 42 ")).toEqual({
      channel: "telegram#work",
      to: "42",
      text: CHANNEL_TEST_TEXT,
    });
    expect(channelTestSentToast("Telegram", "")).toBe("Test sent via Telegram");
    expect(channelTestSentToast("Telegram", "work")).toBe("Test sent via Telegram · work");
    expect(channelTestFailedToast("Telegram", "boom")).toBe("Telegram: boom");
    expect(channelTestButtonTitle(true)).toBe("Send a test message now");
    expect(channelTestButtonTitle(false)).toBe("Live accounts only — configure + restart first");
    expect(channelTestButtonTitle()).toBe("Live accounts only — configure + restart first");
  });
});

describe("OAuth connect", () => {
  it("channelIsQR / channelIsOAuth read the connect method", () => {
    expect(channelIsQR(row({ kind: "whatsappgw" }))).toBe(true);
    expect(channelIsQR(row({ connect_method: "qr" }))).toBe(true);
    expect(channelIsQR(row({ kind: "whatsapp", connect_method: "fields" }))).toBe(false);
    expect(channelIsQR(row())).toBe(false);
    expect(channelIsOAuth(row({ connect_method: "oauth" }))).toBe(true);
    expect(channelIsOAuth(row({ connect_method: "qr" }))).toBe(false);
    expect(channelIsOAuth(row())).toBe(false);
  });

  it("channelOAuthInstanceField / channelOAuthInstance read the Mastodon server", () => {
    expect(channelOAuthInstanceField("mastodon")).toBe("AGEZT_MASTODON_SERVER");
    expect(channelOAuthInstanceField("slack")).toBe("");
    const acct = account({
      fields: [field({ env: "AGEZT_MASTODON_SERVER", secret: false, value: "https://m.social" })],
    });
    expect(channelOAuthInstance(acct, "mastodon")).toBe("https://m.social");
    expect(channelOAuthInstance(account(), "mastodon")).toBe("");
    expect(channelOAuthInstance(acct, "slack")).toBe("");
  });

  it("channelOAuthRedirectURI builds the callback URL", () => {
    expect(channelOAuthRedirectURI("https://agezt.test")).toBe(
      "https://agezt.test/oauth/callback",
    );
    expect(channelOAuthRedirectURI("")).toBe("/oauth/callback");
  });

  it("channelOAuthProblem checks credentials, then the instance, then the slug", () => {
    expect(
      channelOAuthProblem("slack", "", { clientId: "", clientSecret: "", instance: "" }),
    ).toBe(CHANNEL_OAUTH_CLIENT_MISSING);
    expect(
      channelOAuthProblem("slack", "", { clientId: "cid", clientSecret: "  ", instance: "" }),
    ).toBe(CHANNEL_OAUTH_CLIENT_MISSING);
    expect(
      channelOAuthProblem("mastodon", "", { clientId: "cid", clientSecret: "csec", instance: " " }),
    ).toBe(CHANNEL_OAUTH_INSTANCE_MISSING);
    expect(
      channelOAuthProblem("mastodon", "Bad!", {
        clientId: "cid",
        clientSecret: "csec",
        instance: "https://m.social",
      }),
    ).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
    expect(
      channelOAuthProblem("mastodon", "", {
        clientId: "cid",
        clientSecret: "csec",
        instance: "https://m.social",
      }),
    ).toBeNull();
    expect(
      channelOAuthProblem("slack", "work", { clientId: "cid", clientSecret: "csec", instance: "" }),
    ).toBeNull();
    expect(
      channelOAuthProblem("slack", "Bad!", { clientId: "cid", clientSecret: "csec", instance: "" }),
    ).toBe(CHANNEL_ACCOUNT_SLUG_ERROR);
  });

  it("channelOAuthStartPayload trims every entered value", () => {
    expect(
      channelOAuthStartPayload(
        "mastodon",
        " work ",
        { clientId: " cid ", clientSecret: " csec ", instance: " https://m.social " },
        "https://agezt.test/oauth/callback",
      ),
    ).toEqual({
      kind: "mastodon",
      label: "work",
      client_id: "cid",
      client_secret: "csec",
      redirect_uri: "https://agezt.test/oauth/callback",
      instance_url: "https://m.social",
    });
    expect(channelOAuthStatusPayload("st-1")).toEqual({ state: "st-1" });
    expect(channelOAuthConnectedToast("Slack", "work")).toEqual({
      message: "Connected Slack · work — restart to apply",
      kind: "success",
    });
    expect(channelOAuthConnectedToast("Slack", "")).toEqual({
      message: "Connected Slack — restart to apply",
      kind: "success",
    });
  });
});

describe("the gateway QR and connection probe", () => {
  it("channelGatewayArgs maps the four gateway fields, missing to empty", () => {
    expect(
      channelGatewayArgs({
        AGEZT_WHATSAPPGW_URL: "http://localhost:3000",
        AGEZT_WHATSAPPGW_BACKEND: "waha",
        AGEZT_WHATSAPPGW_SESSION: "main",
        AGEZT_WHATSAPPGW_KEY: "k",
      }),
    ).toEqual({ url: "http://localhost:3000", backend: "waha", session: "main", key: "k" });
    expect(channelGatewayArgs({})).toEqual({ url: "", backend: "", session: "", key: "" });
  });

  it("channelGatewayResult carries the daemon's error only when the probe failed", () => {
    expect(
      channelGatewayResult({ ok: true, connected: true, status: "WORKING", error: "ignored" }),
    ).toEqual({ connected: true, status: "WORKING", error: undefined });
    expect(channelGatewayResult({ ok: false, connected: false, status: "X", error: "boom" })).toEqual(
      { connected: false, status: "X", error: "boom" },
    );
    expect(channelGatewayResult({ ok: false })).toEqual({
      connected: undefined,
      status: undefined,
      error: CHANNEL_GATEWAY_PROBE_FAILED,
    });
  });

  it("channelGatewayVerdict words every probe outcome", () => {
    expect(channelGatewayVerdict({ error: "boom", connected: true })).toEqual({
      kind: "error",
      text: "boom",
    });
    expect(channelGatewayVerdict({})).toBeNull();
    expect(channelGatewayVerdict({ status: "" })).toBeNull();
    expect(channelGatewayVerdict({ connected: true })).toEqual({
      kind: "ok",
      text: "✓ logged in & ready",
    });
    expect(channelGatewayVerdict({ connected: true, status: "WORKING" })).toEqual({
      kind: "ok",
      text: "✓ logged in & ready",
    });
    expect(channelGatewayVerdict({ connected: false })).toEqual({
      kind: "warn",
      text: "not logged in (scan the QR)",
    });
    expect(channelGatewayVerdict({ connected: false, status: "SCAN_QR_CODE" })).toEqual({
      kind: "warn",
      text: "not logged in (SCAN_QR_CODE)",
    });
    expect(channelGatewayVerdict({ status: "WORKING" })).toEqual({
      kind: "warn",
      text: "not logged in (WORKING)",
    });
  });

  it("channelQrResult returns the image or the daemon's / fixed failure sentence", () => {
    expect(channelQrResult({ ok: true, qr: "data:image/png;base64,AAA" })).toEqual({
      img: "data:image/png;base64,AAA",
    });
    expect(channelQrResult({ ok: false, qr: "x", error: "boom" })).toEqual({ error: "boom" });
    expect(channelQrResult({ ok: true, qr: "" })).toEqual({ error: CHANNEL_QR_NO_IMAGE });
    expect(channelQrResult({ ok: true, qr: "", error: "boom" })).toEqual({ error: "boom" });
    expect(channelQrResult({})).toEqual({ error: CHANNEL_QR_NO_IMAGE });
  });

  it("channelQrVisible needs a gateway URL and no logged-in gateway", () => {
    expect(channelQrVisible({ AGEZT_WHATSAPPGW_URL: "http://gw" }, {})).toBe(true);
    expect(channelQrVisible({ AGEZT_WHATSAPPGW_URL: "http://gw" }, { connected: false })).toBe(true);
    expect(channelQrVisible({ AGEZT_WHATSAPPGW_URL: "http://gw" }, { connected: true })).toBe(false);
    expect(channelQrVisible({}, {})).toBe(false);
    expect(channelQrVisible({ AGEZT_WHATSAPPGW_URL: "" }, {})).toBe(false);
  });
});

describe("the delivery log", () => {
  it("channelDeliveryRow flattens a webhook_log row and badges only 2xx as good", () => {
    expect(
      channelDeliveryRow({
        seq: 5,
        channel: "telegram",
        event: "delivered",
        status_code: 204,
        ts_unix_ms: 1700000000000,
      }),
    ).toEqual({
      seq: 5,
      channel: "telegram",
      event: "delivered",
      statusCode: "204",
      ok: true,
      ts: 1700000000000,
    });
    expect(channelDeliveryRow({ status_code: 200 }).ok).toBe(true);
    expect(channelDeliveryRow({ status_code: 299 }).ok).toBe(true);
    expect(channelDeliveryRow({ status_code: 300 }).ok).toBe(false);
    expect(channelDeliveryRow({ status_code: 199 }).ok).toBe(false);
    expect(channelDeliveryRow({ status_code: "200" })).toEqual({
      seq: 0,
      channel: "",
      event: "",
      statusCode: "200",
      ok: true,
      ts: undefined,
    });
    expect(channelDeliveryRow({ status_code: "abc" }).ok).toBe(false);
    expect(channelDeliveryRow({})).toEqual({
      seq: 0,
      channel: "",
      event: "",
      statusCode: "",
      ok: false,
      ts: undefined,
    });
  });

  it("channelDeliveryLoadMoreLabel / channelDeliveryMoreError word the pager", () => {
    expect(channelDeliveryLoadMoreLabel()).toBe("Load 50 more");
    expect(channelDeliveryLoadMoreLabel(10)).toBe("Load 10 more");
    expect(channelDeliveryMoreError("boom")).toBe("couldn't load more: boom");
  });
});
