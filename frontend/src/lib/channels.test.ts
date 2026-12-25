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
  channelAbility,
  channelFilter,
  channelNamed,
  channelDeliveryLoadMoreLabel,
  channelDeliveryMoreError,
  channelDeliveryRow,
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

  it("keeps the text of the test message", () => {
    expect(CHANNEL_TEST_TEXT).toBe("✅ AGEZT test message");
    expect(CHANNELS_DELIVERY_PAGE).toBe(50);
  });

  it("writes plain sentences: no dash asides, dot chains or arrows", () => {
    for (const text of [
      CHANNELS_START_HERE, CHANNELS_EMPTY_TITLE, CHANNELS_EMPTY_HINT, CHANNEL_ACCOUNT_SLUG_ERROR,
      CHANNEL_ACCOUNT_NAME_PLACEHOLDER, CHANNEL_SAVE_HINT, CHANNEL_NO_FIELDS, CHANNEL_STEPS_TITLE,
      CHANNEL_TEST_NOT_LIVE_TOAST, CHANNEL_ACCOUNT_REMOVED_TOAST, CHANNEL_REMOVE_ACCOUNT_TITLE,
      CHANNEL_REMOVE_MESSAGE, CHANNEL_QR_ALT, CHANNEL_QR_CAPTION, CHANNEL_QR_NO_IMAGE,
      CHANNEL_GATEWAY_PROBE_FAILED, CHANNEL_OAUTH_CLIENT_MISSING, CHANNEL_OAUTH_INSTANCE_MISSING,
      CHANNEL_OAUTH_OPENING, CHANNEL_OAUTH_WAITING, CHANNEL_OAUTH_CONNECTED, CHANNEL_OAUTH_START_FAILED,
      CHANNEL_OAUTH_AUTHORIZE_FAILED, CHANNEL_OAUTH_TIMED_OUT, CHANNELS_DELIVERY_TITLE,
      CHANNELS_DELIVERY_LOADING, CHANNELS_DELIVERY_EMPTY, CHANNELS_DELIVERY_FILTERED_EMPTY,
      CHANNELS_DELIVERY_END,
    ]) {
      expect(text).toMatch(/^[A-Z]/);
      expect(text).not.toMatch(/ — | · |→/);
    }
  });

  it("says on a removal and on a save that a restart is needed", () => {
    expect(CHANNEL_SAVE_HINT).toMatch(/after a restart/);
    expect(CHANNEL_REMOVE_MESSAGE).toMatch(/after a restart/);
    expect(CHANNEL_ACCOUNT_REMOVED_TOAST).toMatch(/after a restart/);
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

  it("channelStatus says what is off, and only a working one is live", () => {
    expect(channelStatus(true, true)).toEqual({ label: "Working", tone: "good", live: true });
    expect(channelStatus(true, true, "ready")).toEqual({ label: "Working", tone: "good", live: true });
    expect(channelStatus(true, false)).toEqual({ label: "Working", tone: "good", live: true });
    for (const live of [false, undefined]) {
      expect(channelStatus(live, true)).toEqual({ label: "Restart needed", tone: "warn", live: false });
    }
    // It runs with the old values until the restart.
    expect(channelStatus(true, true, "restart_required").label).toBe("Restart needed");
    expect(channelStatus(false, true, "needs_setup").label).toBe("Setup not finished");
    expect(channelStatus(false, false, "needs_setup")).toEqual({ label: "Not set up", tone: "warn", live: false });
    expect(channelStatus()).toEqual({ label: "Not set up", tone: "warn", live: false });
  });

  it("says of a channel that gets nothing why, and not that it is live", () => {
    expect(channelStatus(true, true, "not_connected").label).toBe("Not connected");
    expect(channelStatus(false, true, "stopped").label).toBe("Stopped");
    expect(channelStatus(true, true, "not_delivered").label).toBe("Last message lost");
    const bad = { label: "work", probe: { problem: "login refused" } } as ChannelAccount;
    expect(channelProblems([bad])).toEqual(["login refused"]);
    expect(channelProblems([{ label: "" }, bad])).toEqual(["work: login refused"]);
  });

  it("channelAccountCountLabel says how many of the accounts work", () => {
    expect(channelAccountCountLabel([account({ live: true })])).toBe("1 account, all working");
    expect(channelAccountCountLabel([account({ live: true }), account({ label: "b" })])).toBe("2 accounts, 1 working");
    expect(channelAccountCountLabel([account(), account({ label: "b" })])).toBe("2 accounts, none working");
    // A process that runs and cannot log in does not count.
    const stuck = account({ live: true, probe: { roundtrip_status: "not_connected" } as ChannelAccount["probe"] });
    expect(channelAccountCountLabel([stuck, account({ live: true })])).toBe("2 accounts, 1 working");
  });

  it("channelAbility says in one line what a channel can do", () => {
    expect(channelAbility({ duplex: true })).toBe("Chat both ways");
    expect(channelAbility({ duplex: false })).toBe("Only sends to you");
    expect(channelAbility({ duplex: true, media: { image_in: true } })).toBe("Chat both ways, with pictures");
    expect(channelAbility({ duplex: true, media: { image_out: true, voice_in: true } })).toBe(
      "Chat both ways, with pictures and voice",
    );
  });

  it("channelNamed puts the account beside the channel", () => {
    expect(channelNamed("Telegram", "")).toBe("Telegram");
    expect(channelNamed("Telegram", "work")).toBe("Telegram (work)");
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

  it("channelFilter looks at the name, the kind and the description, and keeps all without a query", () => {
    const some = [row({ kind: "sms", display: "SMS (Twilio)" }), row({ kind: "irc", display: "IRC", description: "any ircd" })];
    expect(channelFilter(some, " ")).toBe(some);
    expect(channelFilter(some, "twil").map((r) => r.kind)).toEqual(["sms"]);
    expect(channelFilter(some, "IRCD").map((r) => r.kind)).toEqual(["irc"]);
    expect(channelFilter(some, "zzz")).toEqual([]);
  });
});

describe("media views", () => {
  it("channelMediaViews lists each modality with its direction and hover sentence", () => {
    expect(channelMediaViews(undefined)).toEqual([]);
    expect(channelMediaViews({})).toEqual([]);
    expect(
      channelMediaViews({ image_in: true, image_out: true, voice_in: false, voice_out: true }),
    ).toEqual([
      { kind: "image", title: "Receives and sends pictures", direction: "both" },
      { kind: "voice", title: "Sends voice", direction: "out" },
    ]);
    expect(channelMediaViews({ image_out: true })).toEqual([
      { kind: "image", title: "Sends pictures", direction: "out" },
    ]);
    expect(channelMediaViews({ voice_in: true })).toEqual([
      { kind: "voice", title: "Receives voice", direction: "in" },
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
      message: "Telegram (work) is saved. It works after a restart of AGEZT.",
      kind: "success",
    });
    expect(channelSaveToast("Telegram", "", 1)).toEqual({
      message: "Telegram is saved. It works after a restart of AGEZT.",
      kind: "success",
    });
    expect(channelSaveToast("Telegram", "work", 0)).toEqual({
      message: "No changes to save",
      kind: "info",
    });
  });

  it("channelAccountTitle names the add and edit dialog", () => {
    expect(channelAccountTitle("Telegram", true, "")).toBe("Connect Telegram");
    expect(channelAccountTitle("Telegram", true, "work")).toBe("Connect Telegram (work)");
    expect(channelAccountTitle("Telegram", false, "")).toBe("Edit Telegram");
    expect(channelAccountTitle("Telegram", false, "bot2")).toBe("Edit Telegram (bot2)");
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
      title: "Remove Telegram (work)?",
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
    expect(channelTestSentToast("Telegram", "")).toBe("Test sent with Telegram");
    expect(channelTestSentToast("Telegram", "work")).toBe("Test sent with Telegram (work)");
    expect(channelTestFailedToast("Telegram", "boom")).toBe("Telegram: boom");
    expect(channelTestButtonTitle(true)).toBe("Send a test message now");
    expect(channelTestButtonTitle(false)).toBe("This account does not work yet");
    expect(channelTestButtonTitle()).toBe("This account does not work yet");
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
      message: "Slack (work) is connected. It works after a restart of AGEZT.",
      kind: "success",
    });
    expect(channelOAuthConnectedToast("Slack", "")).toEqual({
      message: "Slack is connected. It works after a restart of AGEZT.",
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
      text: "Logged in and ready",
    });
    expect(channelGatewayVerdict({ connected: true, status: "WORKING" })).toEqual({
      kind: "ok",
      text: "Logged in and ready",
    });
    expect(channelGatewayVerdict({ connected: false })).toEqual({
      kind: "warn",
      text: "Not logged in (scan the QR code)",
    });
    expect(channelGatewayVerdict({ connected: false, status: "SCAN_QR_CODE" })).toEqual({
      kind: "warn",
      text: "Not logged in (SCAN_QR_CODE)",
    });
    expect(channelGatewayVerdict({ status: "WORKING" })).toEqual({
      kind: "warn",
      text: "Not logged in (WORKING)",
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
    expect(channelDeliveryMoreError("boom")).toBe("Could not load more: boom");
  });
});
