// @vitest-environment jsdom
// The Channels page: what is connected and what can be, the accounts of a channel, the
// form that connects one with the exact bodies it sends, and the list of deliveries.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";

const { getJSON, postJSON, toast, confirm, pager, pagerLimit } = vi.hoisted(() => ({
  getJSON: vi.fn(),
  postJSON: vi.fn(),
  toast: vi.fn(),
  confirm: vi.fn(),
  pagerLimit: { value: 0 },
  pager: {
    paged: [] as Record<string, unknown>[],
    error: null as string | null,
    reload: vi.fn(),
    loading: false,
    loadMore: vi.fn(),
    loadingMore: false,
    moreError: "",
    hasMore: false,
  },
}));

vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

vi.mock("@/components/feedback", () => ({
  useUI: () => ({
    toast: (...a: unknown[]) => toast(...a),
    confirm: (...a: unknown[]) => confirm(...a),
  }),
}));

vi.mock("@/app/cursor-pager", () => ({
  useWebhookLogPager: (limit: number) => {
    pagerLimit.value = limit;
    return pager;
  },
}));

import { fmtWhen } from "@/app/utils";
import { ChannelsV2 } from "@/components/v2/connect/channels";
import { ChannelConnectDialog } from "@/components/v2/connect/channels-dialogs";
import {
  CHANNEL_ACCOUNT_REMOVED_TOAST,
  CHANNEL_ACCOUNT_SLUG_ERROR,
  CHANNEL_OAUTH_CLIENT_MISSING,
  CHANNEL_OAUTH_INSTANCE_MISSING,
  CHANNEL_OAUTH_START_FAILED,
  CHANNEL_QR_ALT,
  CHANNEL_QR_CAPTION,
  CHANNEL_QR_NO_IMAGE,
  CHANNEL_TEST_NOT_LIVE_TOAST,
  CHANNEL_TEST_TEXT,
  CHANNELS_DELIVERY_EMPTY,
  CHANNELS_DELIVERY_END,
  CHANNELS_DELIVERY_FILTERED_EMPTY,
  CHANNELS_DELIVERY_LOADING,
  CHANNELS_DELIVERY_PAGE,
  CHANNELS_EMPTY_HINT,
  CHANNELS_EMPTY_TITLE,
  CHANNELS_START_HERE,
  channelRemoveConfirm,
  type ChannelRow,
} from "@/lib/channels";

beforeAll(() => {
  // Radix measures and positions: jsdom has neither, and a missing helper must
  // not take a control down.
  Element.prototype.scrollIntoView = function () {};
  Element.prototype.hasPointerCapture = function () {
    return false;
  };
  Element.prototype.releasePointerCapture = function () {};
  if (!("ResizeObserver" in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

// ───────────────────────────── the fixtures ─────────────────────────────

const TELEGRAM_FIELDS = [
  {
    env: "AGEZT_TELEGRAM_TOKEN",
    label: "Bot token",
    secret: true,
    required: true,
    help: "From BotFather",
    set: false,
    value: "",
    env_pinned: false,
  },
  {
    env: "AGEZT_TELEGRAM_CHAT_ID",
    label: "Allowed chats",
    secret: false,
    required: false,
    help: "",
    set: false,
    value: "",
    env_pinned: false,
  },
];

function makeChannels(): ChannelRow[] {
  return [
    {
      kind: "whatsapp",
      display: "WhatsApp",
      description: "WhatsApp Cloud API",
      transport: "webhook",
      duplex: true,
      configured: false,
      probe: { roundtrip_status: "needs_setup", roundtrip_ready: false },
      fields: [
        {
          env: "AGEZT_WHATSAPP_ACCESS_TOKEN",
          label: "Access token",
          secret: true,
          required: true,
          help: "",
          set: false,
          value: "",
          env_pinned: false,
        },
      ],
    },
    {
      kind: "slack",
      display: "Slack",
      description: "Slack bot",
      transport: "webhook",
      duplex: true,
      configured: false,
      connect_method: "oauth",
      fields: [
        {
          env: "AGEZT_SLACK_TOKEN",
          label: "Bot token",
          secret: true,
          required: true,
          help: "",
          set: false,
          value: "",
          env_pinned: false,
        },
      ],
    },
    {
      kind: "email",
      display: "Email",
      description: "IMAP + SMTP mailbox",
      transport: "smtp",
      duplex: true,
      configured: true,
      live: true,
      accounts: [
        {
          label: "work",
          configured: true,
          live: true,
          probe: {
            configured: true,
            live: true,
            mode: "two_way",
            note: "",
            roundtrip_status: "ready",
            roundtrip_ready: true,
          },
          fields: [
            {
              env: "AGEZT_EMAIL_SMTP_PASSWORD",
              label: "SMTP password",
              secret: true,
              required: true,
              help: "",
              set: true,
              value: "",
              env_pinned: false,
            },
          ],
        },
        {
          label: "personal",
          configured: true,
          live: false,
          probe: {
            configured: true,
            live: false,
            mode: "two_way",
            note: "",
            roundtrip_status: "restart_required",
            roundtrip_ready: false,
          },
          fields: [],
        },
      ],
    },
    {
      kind: "whatsappgw",
      display: "WhatsApp (Gateway)",
      description: "WAHA/Evolution",
      transport: "rest",
      duplex: true,
      configured: true,
      live: false,
      fields: [
        {
          env: "AGEZT_WHATSAPPGW_URL",
          label: "Gateway URL",
          secret: false,
          required: false,
          help: "",
          set: true,
          value: "http://localhost:3000",
          env_pinned: false,
        },
        {
          env: "AGEZT_WHATSAPPGW_BACKEND",
          label: "Backend",
          secret: false,
          required: false,
          help: "",
          set: true,
          value: "waha",
          env_pinned: false,
        },
      ],
    },
    {
      kind: "telegram",
      display: "Telegram",
      description: "Telegram bot",
      transport: "long-poll",
      duplex: true,
      media: { image_in: true, image_out: true, voice_in: true },
      configured: true,
      live: true,
      probe: { roundtrip_status: "ready", roundtrip_ready: true, mode: "two_way" },
      docs_url: "https://core.telegram.org/bots",
      setup_steps: ["Open BotFather", "Copy the token"],
      fields: TELEGRAM_FIELDS,
    },
  ];
}

function mockAPI({
  channels = makeChannels(),
  channelsError,
}: {
  channels?: unknown;
  channelsError?: string;
} = {}) {
  getJSON.mockImplementation((path: string) => {
    if (path === "/api/channels") {
      if (channelsError) return Promise.reject(new Error(channelsError));
      return Promise.resolve({ channels });
    }
    return Promise.reject(new Error("unexpected GET " + path));
  });
}

beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  toast.mockReset();
  confirm.mockReset();
  pager.loadMore.mockReset();
  pager.paged = [];
  pager.error = null;
  pager.reload.mockReset();
  pager.loading = false;
  pager.loadingMore = false;
  pager.moreError = "";
  pager.hasMore = false;
  pagerLimit.value = 0;
  postJSON.mockResolvedValue({});
  confirm.mockResolvedValue(true);
  mockAPI();
});

afterEach(cleanup);

function region(name: string): HTMLElement {
  return screen.getByRole("region", { name });
}

async function waitLoaded(): Promise<void> {
  await screen.findByRole("heading", { level: 1, name: "Channels" });
  await screen.findAllByRole("list", { name: /^(Connected channels|Channels to connect)$/ });
}

/** The row of one account in an opened channel. */
function accountRow(channel: HTMLElement, name: string): HTMLElement {
  return within(channel).getByRole("listitem", { name });
}

// ───────────────────────────── the page and the grid ─────────────────────────────

describe("ChannelsV2 — the page and the channel grid", () => {
  it("lists the connected ones first, then the others with the usual choice in front", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const names = (list: string) =>
      within(screen.getByRole("list", { name: list }))
        .getAllByRole("listitem")
        .map((li) => li.querySelector("h3, button > span")?.textContent);
    expect(names("Connected channels")).toEqual(["Email", "Telegram", "WhatsApp (Gateway)"]);
    expect(names("Channels to connect")).toEqual(["Slack", "WhatsApp"]);
  });

  it("folds the experimental ones, and a search brings them out", async () => {
    mockAPI({
      channels: [
        { kind: "nostr", display: "Nostr", experimental: true, configured: false, duplex: true, fields: [] },
        { kind: "slack", display: "Slack", configured: false, duplex: true, fields: [] },
        { kind: "irc", display: "IRC", experimental: true, configured: true, live: true, duplex: true, fields: [] },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    const names = (list: string) =>
      within(screen.getByRole("list", { name: list, hidden: true }))
        .getAllByRole("button", { hidden: true })
        .map((b) => b.getAttribute("aria-label"));
    expect(names("Channels to connect")).toEqual(["Connect Slack"]);
    expect(names("Experimental channels")).toEqual(["Connect Nostr"]);
    expect(screen.getByRole("button", { name: "1 experimental channel" }).getAttribute("aria-expanded")).toBe("false");
    // One that is in use stays with the connected ones, and says what it is.
    expect(within(region("IRC")).getByText("Experimental")).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search channels" }), { target: { value: "nos" } });
    expect(names("Channels to connect")).toEqual(["Connect Nostr"]);
    expect(screen.queryByRole("list", { name: "Experimental channels", hidden: true })).toBeNull();
  });

  it("says a state only where something is off, and what the channel can do", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();

    const telegram = region("Telegram");
    expect(within(telegram).queryByText("Working")).toBeNull();
    expect(within(telegram).getByText("Chat both ways, with pictures and voice")).toBeTruthy();

    // Email runs, but one of its accounts waits for a restart: the count says it.
    expect(within(region("Email")).getByText("2 accounts, 1 working")).toBeTruthy();
    expect(within(region("WhatsApp (Gateway)")).getByText("Restart needed")).toBeTruthy();

    // Nothing is wrong with a channel nobody connected.
    const others = screen.getByRole("list", { name: "Channels to connect" });
    expect(within(others).queryByText(/not set up|setup/i)).toBeNull();
  });

  it("keeps the direction, the media, the transport and the help link behind Manage", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(
      within(telegram).getByText(
        "Chat both ways. Receives and sends pictures. Receives voice. Connection type: long-poll.",
      ),
    ).toBeTruthy();
    const link = within(telegram).getByRole("link", { name: "Help from Telegram" });
    expect(link.getAttribute("href")).toBe("https://core.telegram.org/bots");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
  });

  it("asks a fresh install to connect its first channel, and a click opens the form for it", async () => {
    mockAPI({
      channels: [
        { kind: "sms", display: "SMS", configured: false, duplex: false, fields: [] },
        { kind: "whatsapp", display: "WhatsApp", configured: false, duplex: true, fields: [] },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();

    expect(screen.getByRole("heading", { level: 2, name: CHANNELS_START_HERE })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Connected channels" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Connect WhatsApp" }));
    expect(await screen.findByRole("dialog", { name: "Connect WhatsApp" })).toBeTruthy();
  });

  it("keeps what was filled in before for a channel nobody finished", async () => {
    const started = TELEGRAM_FIELDS.map((f) =>
      f.env === "AGEZT_TELEGRAM_CHAT_ID" ? { ...f, set: true, value: "111,222" } : f,
    );
    mockAPI({ channels: [{ kind: "telegram", display: "Telegram", configured: false, duplex: true, fields: started }] });
    render(<ChannelsV2 />);
    await waitLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Connect Telegram" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect Telegram" });
    expect((within(dialog).getByLabelText("Allowed chats") as HTMLInputElement).value).toBe("111,222");
  });

  it("does not speak of a first channel once one is configured", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    expect(screen.queryByText(CHANNELS_START_HERE)).toBeNull();
  });

  it("finds a channel by its name and says when there is none", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const box = screen.getByRole("searchbox", { name: "Search channels" });
    fireEvent.change(box, { target: { value: "sla" } });
    expect(screen.getByRole("button", { name: "Connect Slack" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Connect WhatsApp" })).toBeNull();
    fireEvent.change(box, { target: { value: "zzz" } });
    expect(screen.getByText("No channel matches “zzz”.")).toBeTruthy();
    // A search among the others never hides what is connected.
    expect(region("Telegram")).toBeTruthy();
  });

  it("shows the loading state while the channel list is in flight", () => {
    getJSON.mockImplementation(() => new Promise(() => {}));
    render(<ChannelsV2 />);
    expect(screen.getByText("Loading Channels…")).toBeTruthy();
  });

  it("shows the error state with a retry that reloads, never an empty list", async () => {
    mockAPI({ channelsError: "channels offline" });
    render(<ChannelsV2 />);
    await screen.findByText("channels offline");
    expect(screen.queryByText(CHANNELS_EMPTY_TITLE)).toBeNull();

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitLoaded();
    expect(region("Telegram")).toBeTruthy();
  });

  it("shows the empty state when the daemon knows no channels", async () => {
    mockAPI({ channels: [] });
    render(<ChannelsV2 />);
    expect(await screen.findByText(CHANNELS_EMPTY_TITLE)).toBeTruthy();
    expect(screen.getByText(CHANNELS_EMPTY_HINT)).toBeTruthy();
    expect(screen.queryByText(CHANNELS_START_HERE)).toBeNull();
    expect(screen.queryByRole("list", { name: /Channels to connect|Connected/ })).toBeNull();
    expect(screen.getByRole("button", { name: /refresh/i })).toBeTruthy();
  });

  it("reloads the channel list on Refresh", async () => {
    mockAPI({ channels: [] });
    render(<ChannelsV2 />);
    await screen.findByText(CHANNELS_EMPTY_TITLE);

    mockAPI();
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitLoaded();
    expect(getJSON).toHaveBeenCalledTimes(2);
    expect(region("Telegram")).toBeTruthy();
  });
});

// ───────────────────────────── expanding a card and managing accounts ─────────────────────────────

describe("ChannelsV2 — the account manager", () => {
  it("expands and collapses a card with its Manage/Connect toggle", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    expect(within(telegram).queryByText("Add account")).toBeNull();
    expect(within(telegram).queryByText("Main account")).toBeNull();

    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(within(telegram).getByText("Main account")).toBeTruthy();
    expect(within(telegram).getByText("Add account")).toBeTruthy();
    expect(within(telegram).getByRole("button", { name: /edit/i })).toBeTruthy();
    expect(within(telegram).getByRole("button", { name: /send a test/i })).toBeTruthy();

    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(within(telegram).queryByText("Add account")).toBeNull();
  });

  it("lists each account with its own state, and says only what is off", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));

    expect(within(email).queryByText("Main account")).toBeNull();
    expect(within(accountRow(email, "work")).queryByText("Working")).toBeNull();
    expect(within(accountRow(email, "personal")).getByText("Restart needed")).toBeTruthy();

    // Both accounts are labelled: both carry a remove button.
    expect(within(email).getAllByRole("button", { name: "Remove account" })).toHaveLength(2);
  });

  it("keeps the recipient of one account out of the test of another", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    fireEvent.change(within(accountRow(email, "work")).getByLabelText("Test recipient"), {
      target: { value: "me@example.com" },
    });
    expect((within(accountRow(email, "personal")).getByLabelText("Test recipient") as HTMLInputElement).value).toBe("");
  });

  it("offers remove only on a labelled account and confirms before removing", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));
    expect(within(telegram).queryByRole("button", { name: "Remove account" })).toBeNull();

    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const workRow = accountRow(email, "work");
    fireEvent.click(within(workRow).getByRole("button", { name: "Remove account" }));

    await waitFor(() =>
      expect(confirm).toHaveBeenCalledWith(channelRemoveConfirm("Email", "work")),
    );
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/account/remove", {
        kind: "email",
        label: "work",
      }),
    );
    expect(toast).toHaveBeenCalledWith(CHANNEL_ACCOUNT_REMOVED_TOAST, "success");
    // The manager reloads after a removal.
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
  });

  it("does not remove when the confirm ask is declined, and toasts a failed removal", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const workRow = () => accountRow(email, "work");

    confirm.mockResolvedValueOnce(false);
    fireEvent.click(within(workRow()).getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(postJSON).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();

    confirm.mockResolvedValueOnce(true);
    postJSON.mockRejectedValueOnce(new Error("nope"));
    fireEvent.click(within(workRow()).getByRole("button", { name: "Remove account" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("nope", "error"));
    expect(toast).not.toHaveBeenCalledWith(CHANNEL_ACCOUNT_REMOVED_TOAST, "success");
  });

  it("sends a test message through a live account with the trimmed recipient", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const telegram = region("Telegram");
    fireEvent.click(within(telegram).getByRole("button", { name: /manage/i }));

    fireEvent.change(within(telegram).getByLabelText("Test recipient"), {
      target: { value: " 999 " },
    });
    fireEvent.click(within(telegram).getByRole("button", { name: /send a test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "telegram",
        to: "999",
        text: CHANNEL_TEST_TEXT,
      }),
    );
    expect(toast).toHaveBeenCalledWith("Test sent with Telegram", "success");
  });

  it("targets a labelled account and toasts the daemon's send failure", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const workRow = accountRow(email, "work");

    postJSON.mockRejectedValueOnce(new Error("boom"));
    fireEvent.click(within(workRow).getByRole("button", { name: /send a test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "email#work",
        to: "",
        text: CHANNEL_TEST_TEXT,
      }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Email: boom", "error"));
  });

  it("disables Send test for a non-live account and titles it with the reason", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    const email = region("Email");
    fireEvent.click(within(email).getByRole("button", { name: /manage/i }));
    const personalRow = accountRow(email, "personal");
    const workRow = accountRow(email, "work");

    const personalSend = within(personalRow).getByRole("button", { name: /send a test/i });
    expect((personalSend as HTMLButtonElement).disabled).toBe(true);
    expect(personalSend.getAttribute("title")).toBe(
      "This account does not work yet",
    );
    const workSend = within(workRow).getByRole("button", { name: /send a test/i });
    expect((workSend as HTMLButtonElement).disabled).toBe(false);
    expect(workSend.getAttribute("title")).toBe("Send a test message now");
  });

  it("hides the recipient input on an outbound-only channel", async () => {
    mockAPI({
      channels: [
        {
          kind: "sms",
          display: "SMS",
          duplex: false,
          configured: true,
          live: true,
          fields: [],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    const sms = region("SMS");
    expect(within(sms).getByText("Only sends to you")).toBeTruthy();
    fireEvent.click(within(sms).getByRole("button", { name: /manage/i }));
    expect(within(sms).queryByLabelText("Test recipient")).toBeNull();
    fireEvent.click(within(sms).getByRole("button", { name: /send a test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "sms",
        to: "",
        text: CHANNEL_TEST_TEXT,
      }),
    );
  });
});

// ───────────────────────────── the shared connect dialog ─────────────────────────────

describe("ChannelsV2 — the shared connect dialog", () => {
  async function openEdit(rowName: string): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const r = region(rowName);
    fireEvent.click(within(r).getByRole("button", { name: /manage|connect/i }));
    fireEvent.click(await within(r).findByRole("button", { name: /^edit$/i }));
    return screen.findByRole("dialog");
  }

  async function openAdd(rowName: string): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const first = screen.queryByRole("button", { name: `Connect ${rowName}` });
    if (first) {
      fireEvent.click(first);
      return screen.findByRole("dialog");
    }
    const r = region(rowName);
    fireEvent.click(within(r).getByRole("button", { name: /manage|connect/i }));
    fireEvent.click(await within(r).findByRole("button", { name: /add account/i }));
    return screen.findByRole("dialog");
  }

  it("names the dialog Add/Edit and shows the account label only when adding", async () => {
    const add = await openAdd("Telegram");
    expect(screen.getByRole("dialog", { name: "Connect Telegram" })).toBeTruthy();
    expect(within(add).getByLabelText("Account name")).toBeTruthy();
    expect(within(add).getByText(/Keys and tokens are kept in the vault\. The change works after a restart/)).toBeTruthy();
    fireEvent.click(within(add).getByRole("button", { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    cleanup();
    const edit = await openEdit("Telegram");
    expect(screen.getByRole("dialog", { name: "Edit Telegram" })).toBeTruthy();
    expect(within(edit).queryByLabelText("Account name")).toBeNull();
  });

  it("opens the setup steps for a new account and toggles them; edit starts collapsed", async () => {
    const add = await openAdd("Telegram");
    const toggle = within(add).getByRole("button", { name: /how to get what you need/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(add).getByText("Open BotFather")).toBeTruthy();
    expect(within(add).getByText("Copy the token")).toBeTruthy();
    const docs = within(add).getByRole("link", { name: /help from/i });
    expect(docs.getAttribute("href")).toBe("https://core.telegram.org/bots");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(within(add).queryByText("Open BotFather")).toBeNull();

    cleanup();
    const edit = await openEdit("Telegram");
    expect(
      within(edit).getByRole("button", { name: /how to get what you need/i }).getAttribute("aria-expanded"),
    ).toBe("false");
    expect(within(edit).queryByText("Open BotFather")).toBeNull();
  });

  it("says why an account cannot get in, instead of calling the channel live", async () => {
    const probe = { roundtrip_status: "not_connected", problem: "login refused" };
    mockAPI({
      channels: [
        {
          kind: "email",
          display: "Email",
          configured: true,
          live: true,
          probe,
          accounts: [{ label: "", configured: true, live: true, probe, fields: [] }],
        },
      ],
    });
    render(<ChannelsV2 />);
    expect((await screen.findByRole("alert")).textContent).toBe("login refused");
    expect(screen.getByText("Not connected")).toBeTruthy();
    expect(screen.queryByText("Working")).toBeNull();
  });

  it("says so when a channel has no configurable fields", async () => {
    mockAPI({
      channels: [
        { kind: "sms", display: "SMS", configured: true, live: true, fields: [] },
      ],
    });
    const dialog = await openEdit("SMS");
    expect(within(dialog).getByText("There is nothing to fill in for this channel.")).toBeTruthy();
  });

  it("labels each field, seeds non-secret values, masks stored secrets and marks pinned/required", async () => {
    mockAPI({
      channels: [
        {
          kind: "pinned",
          display: "Pinned",
          configured: true,
          fields: [
            {
              env: "AGEZT_PINNED",
              label: "Pinned key",
              secret: false,
              required: false,
              help: "Set by the environment",
              set: true,
              value: "envval",
              env_pinned: true,
            },
            {
              env: "AGEZT_TOKEN",
              label: "Required token",
              secret: true,
              required: true,
              help: "From the console",
              set: true,
              value: "stored-value",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    const dialog = await openEdit("Pinned");

    const pinned = within(dialog).getByLabelText("Pinned key") as HTMLInputElement;
    expect(pinned.disabled).toBe(true);
    expect(pinned.value).toBe("envval");
    expect(within(dialog).getByText("Set in the environment of AGEZT, so it cannot be changed here.")).toBeTruthy();
    expect(within(dialog).getByText("Set by the environment")).toBeTruthy();

    const token = within(dialog).getByLabelText("Required token") as HTMLInputElement;
    expect(token.type).toBe("password");
    expect(token.value).toBe("");
    expect(token.placeholder).toBe("Saved. Type to replace it.");
    expect(within(dialog).getByText("required")).toBeTruthy();
    expect(within(dialog).getByText("From the console")).toBeTruthy();
  });

  it("saves a new labelled account with its trimmed label and toasts the result", async () => {
    const dialog = await openAdd("Telegram");
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: "  bot2  " },
    });
    fireEvent.change(within(dialog).getByLabelText("Bot token"), {
      target: { value: "tok2" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));

    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
        kind: "telegram",
        label: "bot2",
        name: "AGEZT_TELEGRAM_TOKEN",
        value: "tok2",
      }),
    );
    expect(toast).toHaveBeenCalledWith("Telegram (bot2) is saved. It works after a restart of AGEZT.", "success");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("rejects a bad account slug before posting", async () => {
    const dialog = await openAdd("WhatsApp");
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: "Bad Name!" },
    });
    fireEvent.change(within(dialog).getByLabelText("Access token"), {
      target: { value: "EAAG-secret" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHANNEL_ACCOUNT_SLUG_ERROR, "error"));
    expect(postJSON).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("says 'No changes to save' when nothing was touched and reloads", async () => {
    mockAPI({
      channels: [
        {
          kind: "pinned",
          display: "Pinned",
          configured: true,
          fields: [
            {
              env: "AGEZT_TOKEN",
              label: "Required token",
              secret: true,
              required: true,
              help: "",
              set: false,
              value: "",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    const dialog = await openEdit("Pinned");
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("No changes to save", "info"));
    expect(postJSON).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(getJSON).toHaveBeenCalledTimes(2);
  });

  it("keeps the dialog open and toasts a failed save", async () => {
    const dialog = await openAdd("WhatsApp");
    fireEvent.change(within(dialog).getByLabelText("Access token"), {
      target: { value: "EAAG-secret" },
    });
    postJSON.mockRejectedValueOnce(new Error("denied"));
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("denied", "error"));
    expect(screen.getByRole("dialog", { name: "Connect WhatsApp" })).toBeTruthy();
    expect(getJSON).toHaveBeenCalledTimes(1);
  });

  it("closes on Cancel without saving", async () => {
    const dialog = await openAdd("WhatsApp");
    fireEvent.click(within(dialog).getByRole("button", { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(postJSON).not.toHaveBeenCalled();
  });

  it("posts the seeded non-secret fields when saving an edit", async () => {
    const dialog = await openEdit("WhatsApp (Gateway)");
    expect(within(dialog).getByLabelText("Gateway URL")).toHaveProperty(
      "value",
      "http://localhost:3000",
    );
    fireEvent.change(within(dialog).getByLabelText("Backend"), { target: { value: "evolution" } });
    fireEvent.click(within(dialog).getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("WhatsApp (Gateway) is saved. It works after a restart of AGEZT.", "success"));
    expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
      kind: "whatsappgw",
      label: "",
      name: "AGEZT_WHATSAPPGW_URL",
      value: "http://localhost:3000",
    });
    expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
      kind: "whatsappgw",
      label: "",
      name: "AGEZT_WHATSAPPGW_BACKEND",
      value: "evolution",
    });
    expect(postJSON).toHaveBeenCalledTimes(2);
  });
});

// ───────────────────────────── OAuth connect in the dialog ─────────────────────────────

describe("ChannelsV2 — the OAuth connect panel", () => {
  it("validates missing credentials before starting, then reports a start failure inline", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Connect Slack" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect Slack" });

    expect(within(dialog).getByRole("heading", { name: "Sign in with Slack" })).toBeTruthy();
    expect(within(dialog).queryByLabelText("Address of your server")).toBeNull();
    expect(within(dialog).getByText(/allow this address in it/)).toBeTruthy();
    expect(within(dialog).getByText(`${window.location.origin}/oauth/callback`)).toBeTruthy();
    expect(within(dialog).getByText("Or fill in a token you already have.")).toBeTruthy();

    const connect = within(dialog).getByRole("button", { name: /sign in with slack/i });
    fireEvent.click(connect);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_CLIENT_MISSING, "error"));
    expect(postJSON).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText("Client ID"), { target: { value: " cid " } });
    fireEvent.click(connect);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_CLIENT_MISSING, "error"),
    );
    expect(toast).toHaveBeenCalledTimes(2);
    expect(postJSON).not.toHaveBeenCalled();

    // Both credentials typed; the daemon answers without an authorize URL, so
    // the flow fails at once — no poll timer is started.
    fireEvent.change(within(dialog).getByLabelText("Client secret"), {
      target: { value: " csec " },
    });
    postJSON.mockResolvedValueOnce({});
    fireEvent.click(connect);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/start", {
        kind: "slack",
        label: "",
        client_id: "cid",
        client_secret: "csec",
        redirect_uri: `${window.location.origin}/oauth/callback`,
        instance_url: "",
      }),
    );
    expect(await within(dialog).findByText(CHANNEL_OAUTH_START_FAILED)).toBeTruthy();
    expect(within(dialog).getByRole("alert").textContent).toBe(CHANNEL_OAUTH_START_FAILED);
    expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_CLIENT_MISSING, "error");
  });

  it("checks the Mastodon instance URL and the account slug before starting", async () => {
    mockAPI({
      channels: [
        {
          kind: "mastodon",
          display: "Mastodon",
          configured: false,
          connect_method: "oauth",
          fields: [
            {
              env: "AGEZT_MASTODON_SERVER",
              label: "Instance URL",
              secret: false,
              required: true,
              help: "",
              set: false,
              value: "",
              env_pinned: false,
            },
            {
              env: "AGEZT_MASTODON_TOKEN",
              label: "Access token",
              secret: true,
              required: false,
              help: "",
              set: false,
              value: "",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Connect Mastodon" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect Mastodon" });

    const instance = within(dialog).getByLabelText("Address of your server") as HTMLInputElement;
    expect(instance.value).toBe("");
    expect(instance.placeholder).toBe("https://mastodon.social");

    fireEvent.change(within(dialog).getByLabelText("Client ID"), { target: { value: "cid" } });
    fireEvent.change(within(dialog).getByLabelText("Client secret"), {
      target: { value: "csec" },
    });
    const connect = within(dialog).getByRole("button", { name: /sign in with mastodon/i });

    // Missing instance URL.
    fireEvent.click(connect);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(CHANNEL_OAUTH_INSTANCE_MISSING, "error"),
    );
    expect(postJSON).not.toHaveBeenCalled();

    // Instance present, slug invalid.
    fireEvent.change(instance, { target: { value: " https://new.social " } });
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: "Bad!" },
    });
    fireEvent.click(connect);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(CHANNEL_ACCOUNT_SLUG_ERROR, "error"));
    expect(postJSON).not.toHaveBeenCalled();

    // Valid slug; start answers without an authorize URL → immediate failure.
    fireEvent.change(within(dialog).getByLabelText("Account name"), {
      target: { value: " work " },
    });
    postJSON.mockResolvedValueOnce({});
    fireEvent.click(connect);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/start", {
        kind: "mastodon",
        label: "work",
        client_id: "cid",
        client_secret: "csec",
        redirect_uri: `${window.location.origin}/oauth/callback`,
        instance_url: "https://new.social",
      }),
    );
    expect(await within(dialog).findByText(CHANNEL_OAUTH_START_FAILED)).toBeTruthy();
  });

  it("seeds the Mastodon instance from the stored field on edit", async () => {
    mockAPI({
      channels: [
        {
          kind: "mastodon",
          display: "Mastodon",
          configured: true,
          connect_method: "oauth",
          fields: [
            {
              env: "AGEZT_MASTODON_SERVER",
              label: "Instance URL",
              secret: false,
              required: true,
              help: "",
              set: true,
              value: "https://old.social",
              env_pinned: false,
            },
          ],
        },
      ],
    });
    render(<ChannelsV2 />);
    await waitLoaded();
    const mastodon = region("Mastodon");
    fireEvent.click(within(mastodon).getByRole("button", { name: /manage/i }));
    fireEvent.click(await within(mastodon).findByRole("button", { name: /^edit$/i }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Mastodon" });
    expect((within(dialog).getByLabelText("Address of your server") as HTMLInputElement).value).toBe(
      "https://old.social",
    );
    // The account's own instance field is seeded too, under the daemon's label.
    expect((within(dialog).getByLabelText("Instance URL") as HTMLInputElement).value).toBe(
      "https://old.social",
    );
  });

  it("opens the provider tab, polls until done, toasts the connection and closes", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Connect Slack" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect Slack" });

    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/channel/oauth/start") {
        return Promise.resolve({
          authorize_url: "https://slack.com/oauth/v2/authorize?x=1",
          state: "st-1",
        });
      }
      if (path === "/api/channel/oauth/status") return Promise.resolve({ status: "done" });
      return Promise.resolve({});
    });

    fireEvent.change(within(dialog).getByLabelText("Client ID"), { target: { value: "cid" } });
    fireEvent.change(within(dialog).getByLabelText("Client secret"), {
      target: { value: "csec" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /sign in with slack/i }));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        "https://slack.com/oauth/v2/authorize?x=1",
        "_blank",
        "noopener,noreferrer",
      ),
    );
    expect(await within(dialog).findByText(/Waiting for you in the new tab/)).toBeTruthy();

    await waitFor(
      () => expect(toast).toHaveBeenCalledWith("Slack is connected. It works after a restart of AGEZT.", "success"),
      { timeout: 4000 },
    );
    expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/status", { state: "st-1" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(getJSON).toHaveBeenCalledTimes(2));
    open.mockRestore();
  });

  it("shows the daemon's OAuth status error inline and stops polling", async () => {
    render(<ChannelsV2 />);
    await waitLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Connect Slack" }));
    const dialog = await screen.findByRole("dialog", { name: "Connect Slack" });

    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/channel/oauth/start") {
        return Promise.resolve({
          authorize_url: "https://slack.com/oauth/v2/authorize?x=1",
          state: "st-2",
        });
      }
      if (path === "/api/channel/oauth/status") {
        return Promise.resolve({ status: "error", error: "denied by user" });
      }
      return Promise.resolve({});
    });

    fireEvent.change(within(dialog).getByLabelText("Client ID"), { target: { value: "cid" } });
    fireEvent.change(within(dialog).getByLabelText("Client secret"), {
      target: { value: "csec" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /sign in with slack/i }));

    const error = await within(dialog).findByText("denied by user", undefined, { timeout: 4000 });
    expect(error.getAttribute("role")).toBe("alert");
    expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/status", { state: "st-2" });
    // Dialog stays open with the fields intact so the operator can retry.
    expect(screen.getByRole("dialog", { name: "Connect Slack" })).toBeTruthy();
    expect(toast).not.toHaveBeenCalledWith("Slack is connected. It works after a restart of AGEZT.", "success");
    open.mockRestore();
  });
});

// ───────────────────────────── the gateway QR / probe pair ─────────────────────────────

describe("ChannelsV2 — the gateway QR and connection probe", () => {
  async function openGatewayEdit(): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const gw = region("WhatsApp (Gateway)");
    fireEvent.click(within(gw).getByRole("button", { name: /manage/i }));
    fireEvent.click(await within(gw).findByRole("button", { name: /^edit$/i }));
    return screen.findByRole("dialog", { name: "Edit WhatsApp (Gateway)" });
  }

  async function openGatewayAdd(): Promise<HTMLElement> {
    render(<ChannelsV2 />);
    await waitLoaded();
    const gw = region("WhatsApp (Gateway)");
    fireEvent.click(within(gw).getByRole("button", { name: /manage/i }));
    fireEvent.click(await within(gw).findByRole("button", { name: /add account/i }));
    return screen.findByRole("dialog", { name: "Connect WhatsApp (Gateway)" });
  }

  it("keeps Check connection disabled and Show QR hidden until a gateway URL is typed", async () => {
    const dialog = await openGatewayAdd();
    const check = within(dialog).getByRole("button", { name: /check connection/i });
    expect((check as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).queryByRole("button", { name: /show qr/i })).toBeNull();

    fireEvent.change(within(dialog).getByLabelText("Gateway URL"), {
      target: { value: "http://gw:3000" },
    });
    expect((check as HTMLButtonElement).disabled).toBe(false);
    expect(within(dialog).getByRole("button", { name: /show qr/i })).toBeTruthy();
  });

  it("probes the gateway with the seeded fields, shows the verdict, and hides Show QR when ready", async () => {
    const dialog = await openGatewayEdit();
    const check = within(dialog).getByRole("button", { name: /check connection/i });
    expect(within(dialog).getByRole("button", { name: /show qr/i })).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: true, connected: true, status: "WORKING" });
    fireEvent.click(check);
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/whatsappgw/status", {
        url: "http://localhost:3000",
        backend: "waha",
        session: "",
        key: "",
      }),
    );
    expect(await within(dialog).findByText("Logged in and ready")).toBeTruthy();
    // Connected: there is no QR to scan any more.
    expect(within(dialog).queryByRole("button", { name: /show qr/i })).toBeNull();
  });

  it("shows the not-logged-in verdict and the probe failure fallbacks", async () => {
    const dialog = await openGatewayEdit();
    const check = within(dialog).getByRole("button", { name: /check connection/i });

    postJSON.mockResolvedValueOnce({ ok: true, connected: false, status: "SCAN_QR_CODE" });
    fireEvent.click(check);
    expect(await within(dialog).findByText("Not logged in (SCAN_QR_CODE)")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /show qr/i })).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: false, error: "gateway down" });
    fireEvent.click(check);
    expect(await within(dialog).findByText("gateway down")).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: false });
    fireEvent.click(check);
    expect(await within(dialog).findByText("The gateway did not answer")).toBeTruthy();

    postJSON.mockRejectedValueOnce(new Error("network"));
    fireEvent.click(check);
    expect(await within(dialog).findByText("network")).toBeTruthy();

    postJSON.mockRejectedValueOnce(new Error(""));
    fireEvent.click(check);
    expect(await within(dialog).findByText("The gateway did not answer")).toBeTruthy();
  });

  it("disables Check connection while the probe is in flight", async () => {
    const dialog = await openGatewayEdit();
    const check = within(dialog).getByRole("button", { name: /check connection/i });
    let resolve!: (v: unknown) => void;
    postJSON.mockImplementationOnce(() => new Promise((res) => (resolve = res)));
    fireEvent.click(check);
    await waitFor(() => expect((check as HTMLButtonElement).disabled).toBe(true));
    resolve({ ok: true, connected: false, status: "SCAN_QR_CODE" });
    expect(await within(dialog).findByText("Not logged in (SCAN_QR_CODE)")).toBeTruthy();
    expect((check as HTMLButtonElement).disabled).toBe(false);
  });

  it("renders the QR image inline with its caption", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANS";
    postJSON.mockImplementation((path: string) =>
      path === "/api/whatsappgw/qr"
        ? Promise.resolve({ ok: true, qr: png })
        : Promise.resolve({ ok: true, connected: false, status: "SCAN_QR_CODE" }),
    );
    const dialog = await openGatewayEdit();
    fireEvent.click(within(dialog).getByRole("button", { name: /show qr/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/whatsappgw/qr", {
        url: "http://localhost:3000",
        backend: "waha",
        session: "",
        key: "",
      }),
    );
    const img = (await within(dialog).findByAltText(CHANNEL_QR_ALT)) as HTMLImageElement;
    expect(img.src).toBe(png);
    expect(within(dialog).getByText(CHANNEL_QR_CAPTION)).toBeTruthy();
  });

  it("shows the QR failure sentence when the daemon returns no image or the call fails", async () => {
    const dialog = await openGatewayEdit();
    const show = within(dialog).getByRole("button", { name: /show qr/i });

    postJSON.mockResolvedValueOnce({ ok: true, qr: "" });
    fireEvent.click(show);
    expect(await within(dialog).findByText(CHANNEL_QR_NO_IMAGE)).toBeTruthy();

    postJSON.mockResolvedValueOnce({ ok: false, error: "qr unavailable" });
    fireEvent.click(show);
    expect(await within(dialog).findByText("qr unavailable")).toBeTruthy();

    postJSON.mockRejectedValueOnce(new Error("net"));
    fireEvent.click(show);
    expect(await within(dialog).findByText("net")).toBeTruthy();
  });
});

// ───────────────────────────── the delivery log ─────────────────────────────

describe("ChannelsV2 — the delivery log", () => {
  async function renderWithPager(over: Partial<typeof pager> = {}): Promise<void> {
    Object.assign(pager, over);
    render(<ChannelsV2 />);
    await waitLoaded();
  }

  it("asks the pager for 50 rows and shows the loading state", async () => {
    await renderWithPager({ loading: true });
    expect(pagerLimit.value).toBe(CHANNELS_DELIVERY_PAGE);
    const section = screen.getByRole("region", { name: "Recent deliveries" });
    expect(within(section).getByText(CHANNELS_DELIVERY_LOADING)).toBeTruthy();
  });

  it("shows the empty state when there are no entries", async () => {
    await renderWithPager();
    const section = screen.getByRole("region", { name: "Recent deliveries" });
    expect(within(section).getByText(CHANNELS_DELIVERY_EMPTY)).toBeTruthy();
    expect(within(section).queryByText(CHANNELS_DELIVERY_END)).toBeNull();
    expect(within(section).queryByRole("button", { name: /load .* more/i })).toBeNull();
  });

  it("says that the log could not be read instead of calling it empty", async () => {
    await renderWithPager({ error: "journal locked" });
    const section = screen.getByRole("region", { name: "Recent deliveries" });
    expect(within(section).getByText("journal locked")).toBeTruthy();
    expect(within(section).queryByText(CHANNELS_DELIVERY_EMPTY)).toBeNull();
    fireEvent.click(within(section).getByRole("button", { name: "Try again" }));
    expect(pager.reload).toHaveBeenCalledTimes(1);
  });

  it("shows the filtered-empty line and Load 50 more when older pages exist", async () => {
    await renderWithPager({ hasMore: true });
    const section = screen.getByRole("region", { name: "Recent deliveries" });
    expect(within(section).getByText(CHANNELS_DELIVERY_FILTERED_EMPTY)).toBeTruthy();
    const more = within(section).getByRole("button", { name: "Load 50 more" });
    fireEvent.click(more);
    expect(pager.loadMore).toHaveBeenCalledTimes(1);
    expect(within(section).queryByText(CHANNELS_DELIVERY_END)).toBeNull();
  });

  it("disables Load 50 more while loading and shows the more-error alert", async () => {
    await renderWithPager({
      hasMore: true,
      loadingMore: true,
      moreError: "boom",
    });
    const section = screen.getByRole("region", { name: "Recent deliveries" });
    const more = within(section).getByRole("button", { name: CHANNELS_DELIVERY_LOADING });
    expect((more as HTMLButtonElement).disabled).toBe(true);
    expect(within(section).getByRole("alert").textContent).toBe("Could not load more: boom");
  });

  it("renders each delivery row with its status badge and time", async () => {
    const ts = 1700000000000;
    await renderWithPager({
      paged: [
        { seq: 2, url: "https://ok.example.com/x", event_kind: "task.failed", ok: true, status: 200, attempts: 1, ts_unix_ms: ts },
        { seq: 1, url: "https://bad.example.com/x", event_kind: "halt", ok: false, status: 500, attempts: 3, ts_unix_ms: ts },
      ],
    });
    const section = screen.getByRole("region", { name: "Recent deliveries" });
    expect(within(section).getByText("2")).toBeTruthy();
    const list = within(section).getByRole("list", { name: "Delivery log entries" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("ok.example.com")).toBeTruthy();
    expect(within(items[0]).getByText("about: Work failed")).toBeTruthy();
    expect(within(items[0]).queryByText(/did not arrive/i)).toBeNull();
    expect(within(items[0]).getByText(fmtWhen(ts))).toBeTruthy();
    expect(within(items[1]).getByText("bad.example.com")).toBeTruthy();
    expect(within(items[1]).getByText("about: Everything was stopped")).toBeTruthy();
    expect(within(items[1]).getByText("Did not arrive: it answered 500")).toBeTruthy();
    expect(within(section).getByText(CHANNELS_DELIVERY_END)).toBeTruthy();
  });
});

// ───────────────────────────── the wiring and the one copy of the rules ─────────────────────────────

describe("ChannelsV2 — the wiring and the one copy of the rules", () => {
  it("wires ChannelsV2 into the App's dispatch", () => {
    const app = readFileSync("src/App.tsx", "utf8");
    expect(app).toContain('import("@/components/v2/connect/channels")');
    expect(app).toMatch(
      /import\("@\/components\/v2\/connect\/channels"\)\.then\(\(m\) => \(\{ default: m\.ChannelsV2 \}\)\)/,
    );
    expect(app).toMatch(/active === "channels" \? \(\s*<ChannelsV2 \/>\s*\) :/);
    expect(app).toMatch(/active === "chains" \? \(\s*<ChainsV2 \/>\s*\) :/);
    expect(app).toContain("connectView ?");

  });

  it("keeps the rules and view types in lib/channels.ts, free of features and components", () => {
    const lib = readFileSync("src/lib/channels.ts", "utf8");
    expect(lib).not.toContain("@/features/");
    expect(lib).not.toContain("@/components/");
    for (const fn of [
      "channelInstanceKey",
      "channelAccounts",
      "channelStatus",
      "channelGridOrder",
      "channelAbility",
      "channelFilter",
      "channelMediaViews",
      "channelAccountCountLabel",
      "channelNewAccount",
      "channelDraftSeed",
      "channelAccountNameError",
      "channelFieldWrites",
      "channelSaveToast",
      "channelAccountTitle",
      "channelShowSteps",
      "channelRemovePayload",
      "channelRemoveConfirm",
      "channelTestPayload",
      "channelTestSentToast",
      "channelTestFailedToast",
      "channelTestButtonTitle",
      "channelIsQR",
      "channelIsOAuth",
      "channelOAuthInstanceField",
      "channelOAuthInstance",
      "channelOAuthRedirectURI",
      "channelOAuthProblem",
      "channelOAuthStartPayload",
      "channelOAuthStatusPayload",
      "channelOAuthConnectedToast",
      "channelGatewayArgs",
      "channelGatewayResult",
      "channelGatewayVerdict",
      "channelQrResult",
      "channelQrVisible",
      "channelDeliveryRow",
      "channelDeliveryLoadMoreLabel",
      "channelDeliveryMoreError",
    ]) {
      expect(lib, `lib/channels.ts exports ${fn}`).toContain(`export function ${fn}`);
    }
    expect(lib).toContain(
    );
    expect(lib).toContain("export interface ChannelRow");
    expect(lib).toContain("export type ChannelField");
    expect(lib).toContain("export type MediaCaps");
    expect(lib).toContain("interface ChannelProbe");
    expect(lib).toContain("export type ChannelAccount");
    expect(lib).toContain("export type ChannelFieldWrite = Pick<");
    expect(lib).toContain("export type ChannelOAuthStartBody = Pick<");
    expect(lib).toContain('export type ChannelGatewayArgs = Pick<WhatsappgwQrRequest');
    expect(lib).toContain("export type ChannelGatewayResult = Pick<");
  });

  it("has the V2 surface read lib/channels.ts and import no feature or legacy primitive", () => {
    for (const file of ["channels.tsx", "channels-dialogs.tsx"]) {
      const src = readFileSync(`src/components/v2/connect/${file}`, "utf8");
      expect(src, `${file} reads the shared rules`).toContain('from "@/lib/channels"');
      expect(src, `${file} imports no feature (R2)`).not.toContain("@/features/");
      expect(src, `${file} borrows no legacy primitive`).not.toContain("@/components/ui/button");
      expect(src, `${file} borrows no legacy page`).not.toContain("@/components/ui/page");
      expect(src, `${file} borrows no legacy card`).not.toContain("@/components/ui/card");
      expect(src, `${file} hand-rolls no interactive role`).not.toMatch(
        /role="(menu|listbox|switch|combobox|button)"/,
      );
      expect(src, `${file} uses no legacy flat colour`).not.toMatch(
        /\b(bg|text|border)-(card|panel|foreground|muted|background)\b/,
      );
    }
    const surface = readFileSync("src/components/v2/connect/channels.tsx", "utf8");
    expect(surface).toContain('from "./channels-dialogs"');
    expect(surface).toContain("ChannelConnectDialog");
    expect(surface).toMatch(/<Page[\s\S]{0,200}title="Channels"/);
    expect(surface).toContain("channelAbility(r)");
    expect(surface).toContain("channelGridOrder(rows || [])");
    expect(surface).toContain("channelAccounts(row)");
    expect(surface).toContain("channelDeliveryRow(raw)");
    expect(surface).toContain("useWebhookLogPager(CHANNELS_DELIVERY_PAGE)");
  });

  it("writes the connect dialog once and the surface opens it", () => {
    const dialogs = readFileSync("src/components/v2/connect/channels-dialogs.tsx", "utf8");
    const surface = readFileSync("src/components/v2/connect/channels.tsx", "utf8");

    expect(dialogs).toContain("export function ChannelConnectDialog");
    expect(dialogs).toContain('from "@/components/ui/v2/dialog"');
    expect(dialogs).toContain("channelOAuthProblem");
    expect(dialogs).toContain("channelFieldWrites");
    expect(dialogs).toContain("channelGatewayArgs");
    expect(dialogs).toContain("channelQrResult");
    expect(dialogs).toContain("OAUTH_POLL_ATTEMPTS = 75");
    expect(dialogs).toContain("OAUTH_POLL_MS = 2000");

    expect(surface).toContain("ChannelConnectDialog");

  });

  it("points the view-type ratchets at lib/channels.ts and deletes types.ts", () => {
    expect(existsSync("src/features/channels/components/types.ts")).toBe(false);

    const payload = readFileSync("src/app/api/payloadtypes.ratchet.test.ts", "utf8");
    expect(payload).toContain('import type { ChannelRow } from "@/lib/channels"');
    expect(payload).toContain(
      "// @pin lib/channels.ts:ChannelRow | ChannelListResponseChannelsItem | pinned=media,probe,fields,accounts | own=",
    );
    expect(payload).not.toContain("@/features/channels/components/types");

    const view = readFileSync("src/app/api/viewtypes.ratchet.test.ts", "utf8");
    expect(view).toContain('import type { ChannelRow } from "@/lib/channels"');
    expect(view).not.toContain("@/features/channels/components/types");
  });

  it("covers components/v2/connect/ in the ds.v2 MIGRATED list and leaves no ledger entry", () => {
    const ds = readFileSync("src/ds.v2.test.ts", "utf8");
    expect(ds).toContain('"components/v2/connect/"');
    expect(ds).not.toMatch(/^\s*"features\/channels\/components\/page\.tsx":\s*\d/m);
  });
});
