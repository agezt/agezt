// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

const getJSON = vi.fn();
const postJSON = vi.fn();
vi.mock("@/app/api", () => ({
  getJSON: (...a: unknown[]) => getJSON(...a),
  postJSON: (...a: unknown[]) => postJSON(...a),
}));

import { Channels } from "@/features/channels/components/Channels";
import { UIProvider } from "@/components/ui/feedback";

const withUI = (node: ReactNode) => <UIProvider>{node}</UIProvider>;

const CHANNELS = [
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
    fields: [
      { env: "AGEZT_TELEGRAM_TOKEN", label: "Bot token", secret: true, required: true, set: true },
      { env: "AGEZT_TELEGRAM_CHAT_ID", label: "Allowed chats", set: false, value: "" },
    ],
  },
  {
    kind: "whatsapp",
    display: "WhatsApp",
    description: "WhatsApp Cloud API",
    transport: "webhook",
    duplex: true,
    configured: false,
    probe: { roundtrip_status: "needs_setup", roundtrip_ready: false, mode: "two_way" },
    fields: [{ env: "AGEZT_WHATSAPP_ACCESS_TOKEN", label: "Access token", secret: true, required: true, set: false }],
  },
];

afterEach(cleanup);
beforeEach(() => {
  getJSON.mockReset();
  postJSON.mockReset();
  getJSON.mockResolvedValue({ channels: CHANNELS });
  postJSON.mockResolvedValue({});
});

const WGW_ONLY = [
  {
    kind: "whatsappgw",
    display: "WhatsApp (Gateway)",
    description: "WAHA/Evolution",
    transport: "rest",
    duplex: true,
    configured: true,
    live: false,
    fields: [
      { env: "AGEZT_WHATSAPPGW_URL", label: "Gateway URL", set: true, value: "http://localhost:3000" },
      { env: "AGEZT_WHATSAPPGW_BACKEND", label: "Backend", set: true, value: "waha" },
    ],
  },
];

describe("Channels", () => {
  it("probes the WhatsApp gateway connection", async () => {
    getJSON.mockResolvedValue({ channels: WGW_ONLY });
    postJSON.mockResolvedValue({ ok: true, connected: true, status: "WORKING" });
    render(withUI(<Channels />));
    await screen.findByText("WhatsApp (Gateway)");
    fireEvent.click(screen.getByRole("button", { name: /manage/i })); // expand card
    fireEvent.click(await screen.findByRole("button", { name: /^edit$/i })); // open the account form
    fireEvent.click(await screen.findByRole("button", { name: /check connection/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/whatsappgw/status", expect.objectContaining({
        url: "http://localhost:3000",
        backend: "waha",
      })),
    );
    expect(await screen.findByText(/logged in & ready/i)).toBeTruthy();
  });

  it("renders the gateway QR inline", async () => {
    getJSON.mockResolvedValue({ channels: WGW_ONLY });
    const png = "data:image/png;base64,iVBORw0KGgoAAAANS";
    postJSON.mockImplementation((path: string) =>
      path === "/api/whatsappgw/qr" ? Promise.resolve({ ok: true, qr: png }) : Promise.resolve({ ok: true, connected: false, status: "SCAN_QR_CODE" }),
    );
    render(withUI(<Channels />));
    await screen.findByText("WhatsApp (Gateway)");
    fireEvent.click(screen.getByRole("button", { name: /manage/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^edit$/i }));
    fireEvent.click(await screen.findByRole("button", { name: /show qr/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/whatsappgw/qr", expect.objectContaining({ url: "http://localhost:3000", backend: "waha" })),
    );
    const img = (await screen.findByAltText("login QR")) as HTMLImageElement;
    expect(img.src).toBe(png);
  });

  it("lists channels with connected / needs-setup state", async () => {
    render(withUI(<Channels />));
    expect(await screen.findByText("Telegram")).toBeTruthy();
    expect(getJSON).toHaveBeenCalledWith("/api/channels");
    expect(screen.queryByText("Nothing connected yet — start with one of these:")).toBeNull();
    expect(screen.getByText("WhatsApp")).toBeTruthy();
    expect(screen.getByText("live")).toBeTruthy(); // telegram is running
    expect(screen.getByText("roundtrip ready")).toBeTruthy();
    expect(screen.getByText("needs setup")).toBeTruthy(); // whatsapp not configured
    // ...and only that. The probe used to add "setup first" beside it — the
    // same sentence twice, on every one of the ~34 unconfigured cards.
    expect(screen.queryByText("setup first")).toBeNull();
    // The five counts live in the page subtitle. They were briefly promoted to
    // a row of metric widgets as well, which put the same five numbers on
    // screen twice, one line apart.
    expect(
      screen.getByText(/2 channels · 1 live · 1 configured · 1 round-trip ready · \d+ carry media/),
    ).toBeTruthy();
  });

  it("sends a test message via a live account", async () => {
    render(withUI(<Channels />));
    await screen.findByText("Telegram");
    fireEvent.click(screen.getByRole("button", { name: /manage/i })); // expand → account list
    fireEvent.change(await screen.findByLabelText("Test recipient"), { target: { value: "999" } });
    fireEvent.click(screen.getByRole("button", { name: /send test/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/send", {
        channel: "telegram", // default account → bare kind
        to: "999",
        text: "✅ AGEZT test message",
      }),
    );
  });

  it("saves an account field via the channel-account API", async () => {
    render(withUI(<Channels />));
    await screen.findByText("WhatsApp");
    fireEvent.click(screen.getByRole("button", { name: /connect/i })); // expand (not configured)
    fireEvent.click(await screen.findByRole("button", { name: /^edit$/i })); // open the default account
    fireEvent.change(await screen.findByLabelText("Access token"), { target: { value: "EAAG-secret" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
        kind: "whatsapp",
        label: "",
        name: "AGEZT_WHATSAPP_ACCESS_TOKEN",
        value: "EAAG-secret",
      }),
    );
  });

  it("connects an oauth channel via Connect with X", async () => {
    const SLACK = [
      {
        kind: "slack",
        display: "Slack",
        description: "Slack bot",
        transport: "webhook",
        duplex: true,
        configured: false,
        connect_method: "oauth",
        fields: [{ env: "AGEZT_SLACK_TOKEN", label: "Bot token", secret: true, required: true, set: false }],
      },
    ];
    getJSON.mockResolvedValue({ channels: SLACK });
    postJSON.mockImplementation((path: string) => {
      if (path === "/api/channel/oauth/start") return Promise.resolve({ authorize_url: "https://slack.com/oauth/v2/authorize?x=1", state: "st-1" });
      if (path === "/api/channel/oauth/status") return Promise.resolve({ status: "done" });
      return Promise.resolve({});
    });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);

    render(withUI(<Channels />));
    // Nothing is configured, so the start-here hero ALSO renders a "Slack"
    // chip above the card — match on the multiple, then use the card button.
    await screen.findAllByText("Slack");
    fireEvent.click(screen.getByRole("button", { name: /connect/i })); // expand (not configured)
    fireEvent.click(await screen.findByRole("button", { name: /^edit$/i })); // open the account form
    fireEvent.change(await screen.findByLabelText("OAuth client id"), { target: { value: "cid" } });
    fireEvent.change(await screen.findByLabelText("OAuth client secret"), { target: { value: "csec" } });
    fireEvent.click(screen.getByRole("button", { name: /connect with slack/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/oauth/start", expect.objectContaining({
        kind: "slack", client_id: "cid", client_secret: "csec",
      })),
    );
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://slack.com/oauth/v2/authorize?x=1", "_blank", "noopener,noreferrer"));
    open.mockRestore();
  });

  it("adds a second labelled account", async () => {
    render(withUI(<Channels />));
    await screen.findByText("Telegram");
    fireEvent.click(screen.getByRole("button", { name: /manage/i }));
    fireEvent.click(await screen.findByRole("button", { name: /add account/i }));
    fireEvent.change(await screen.findByLabelText("Account name"), { target: { value: "bot2" } });
    fireEvent.change(await screen.findByLabelText("Bot token"), { target: { value: "tok2" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() =>
      expect(postJSON).toHaveBeenCalledWith("/api/channel/account/set", {
        kind: "telegram",
        label: "bot2",
        name: "AGEZT_TELEGRAM_TOKEN",
        value: "tok2",
      }),
    );
  });
});
