// SPDX-License-Identifier: MIT

package builtinchannels

// Package documentation lives in doc.go.

import (
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/platform/channelwire"
	"github.com/agezt/agezt/plugins/channels/chatwebhook"
)

// settled holds the channels that most people use and that are looked after first. Every
// other one is marked experimental, so a new channel starts as that.
var settled = map[string]bool{
	"telegram": true, "whatsapp": true, "whatsappgw": true, "slack": true,
	"discord": true, "email": true, "webhook": true,
}

// RegisterAll seeds the channel registry with the built-in manifests and the
// channelwire factories (Phase 2.1) for the migrated kinds. Called once at
// daemon start (idempotent — manifest registration replaces by Kind, factory
// Register replaces by kind).
func RegisterAll() {
	for _, m := range manifests {
		m.Experimental = !settled[m.Kind]
		channel.RegisterManifest(m)
	}
	channelwire.Register("telegram", buildTelegram)
	channelwire.Register("slack", buildSlack)
	channelwire.Register("email", buildEmail)
	channelwire.Register("discord", buildDiscord)
	channelwire.Register("matrix", buildMatrix)
	channelwire.Register("whatsapp", buildWhatsApp)
	channelwire.Register("webhook", buildWebhook)
	channelwire.Register("irc", buildIRC)
	channelwire.Register("twitch", buildTwitch)
	channelwire.Register("sms", buildSMS)
	channelwire.Register("signal", buildSignal)
	channelwire.Register("whatsappgw", buildWhatsAppGateway)
	channelwire.Register("imessage", buildIMessage)
	channelwire.Register("homeassistant", buildHomeAssistant)
	channelwire.Register("teams", buildTeams)
	channelwire.Register("nextcloudtalk", buildNextcloudTalk)
	channelwire.Register("nostr", buildNostr)
	channelwire.Register("zalo", buildZalo)
	channelwire.Register("qq", oneBotFactory("qq", "QQ"))
	channelwire.Register("wechat", oneBotFactory("wechat", "WECHAT"))
	channelwire.Register("line", buildLine)
	channelwire.Register("googlechat", chatWebhookFactory(chatwebhook.KindGoogleChat, "GOOGLECHAT"))
	channelwire.Register("mattermost", chatWebhookFactory(chatwebhook.KindMattermost, "MATTERMOST"))
	channelwire.Register("dingtalk", buildDingTalk)
	channelwire.Register("feishu", buildFeishu)
	channelwire.Register("wecom", buildWeCom)
	channelwire.Register("mastodon", buildMastodon)
	channelwire.Register("ntfy", buildNtfy)
	channelwire.Register("pushover", buildPushover)
	channelwire.Register("gotify", buildGotify)
	channelwire.Register("pushbullet", buildPushbullet)
	channelwire.Register("rocketchat", buildRocketChat)
	channelwire.Register("zulip", buildZulip)
	channelwire.Register("synology", buildSynology)
}

var manifests = []channel.Manifest{
	{
		Kind: "telegram", Display: "Telegram", Transport: "long-poll", Duplex: true,
		BannerLabel: "telegram", DisabledHint: "disabled (set AGEZT_TELEGRAM_TOKEN)",
		Description:   "A Telegram bot that you can write to and that writes to you.",
		ConfigSection: "telegram", RequiredEnv: []string{"AGEZT_TELEGRAM_TOKEN"},
		AllowlistEnv:  "AGEZT_TELEGRAM_CHAT_ID",
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true, ImageOut: true, VoiceOut: true},
		ConnectMethod: "token",
		SetupSteps: []string{
			"Open a chat with @BotFather in Telegram.",
			"Send /newbot and follow the prompts to name your bot.",
			"Copy the bot token it gives you into the Bot token field.",
			"Message your new bot, then add your chat id to Allowed chat IDs (get it from @userinfobot).",
		},
		DocsURL: "https://core.telegram.org/bots",
	},
	{
		Kind: "whatsapp", Display: "WhatsApp", Transport: "webhook", Duplex: true,
		BannerLabel: "whatsapp channel", DisabledHint: "disabled (set AGEZT_WHATSAPP_APP_SECRET + AGEZT_WHATSAPP_ACCESS_TOKEN)",
		Description:   "WhatsApp through Meta's own service. It needs a Meta business account.",
		ConfigSection: "whatsapp", RequiredEnv: []string{"AGEZT_WHATSAPP_ACCESS_TOKEN", "AGEZT_WHATSAPP_APP_SECRET", "AGEZT_WHATSAPP_PHONE_NUMBER_ID"},
		AddrEnv: "AGEZT_WHATSAPP_ADDR", AllowlistEnv: "AGEZT_WHATSAPP_NUMBERS", ApproversEnv: "AGEZT_WHATSAPP_APPROVERS", InboundEnv: []string{"AGEZT_WHATSAPP_ADDR"},
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true, ImageOut: true, VoiceOut: true},
		ConnectMethod: "token",
		SetupSteps: []string{
			"In Meta for Developers, create an app and add the WhatsApp product.",
			"Copy the access token and phone number ID from the API setup page.",
			"Copy the app secret from the app's settings. To write to the agent, also fill in the address for incoming messages.",
			"Add the numbers that may talk to the agent. WhatsApp (Gateway) is easier to set up.",
		},
		DocsURL: "https://developers.facebook.com/docs/whatsapp/cloud-api",
	},
	{
		Kind: "slack", Display: "Slack", Transport: "webhook", Duplex: true,
		BannerLabel: "slack", DisabledHint: "disabled (set AGEZT_SLACK_TOKEN)",
		Description:   "A Slack bot that writes to your channels and that you can write to.",
		ConfigSection: "slack", RequiredEnv: []string{"AGEZT_SLACK_TOKEN"},
		AddrEnv: "AGEZT_SLACK_ADDR", AllowlistEnv: "AGEZT_SLACK_CHANNELS", ApproversEnv: "AGEZT_SLACK_APPROVERS", InboundEnv: []string{"AGEZT_SLACK_ADDR", "AGEZT_SLACK_SIGNING_SECRET"},
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true, ImageOut: true, VoiceOut: true},
		ConnectMethod: "oauth",
		SetupSteps: []string{
			"Create a Slack app at api.slack.com/apps (From scratch).",
			"Add a chat:write bot scope, and the redirect URL shown on the Connect page.",
			"Copy the app's Client ID + Client Secret here, then Connect with Slack.",
			"Or install manually and paste the Bot User OAuth Token (xoxb-…) instead.",
			"To approve actions from Slack: add the im:write and im:history bot scopes and the message.im event, turn on the app's Messages tab, install or connect the app again, and put your member ID in Approvers.",
		},
		DocsURL: "https://api.slack.com/apps",
	},
	{
		Kind: "discord", Display: "Discord", Transport: "webhook", Duplex: true,
		BannerLabel: "discord", DisabledHint: "disabled (set AGEZT_DISCORD_TOKEN)",
		Description:   "A Discord bot that writes to your channels and answers commands.",
		ConfigSection: "discord", RequiredEnv: []string{"AGEZT_DISCORD_TOKEN"},
		AddrEnv: "AGEZT_DISCORD_ADDR", AllowlistEnv: "AGEZT_DISCORD_CHANNELS", ApproversEnv: "AGEZT_DISCORD_APPROVERS", InboundEnv: []string{"AGEZT_DISCORD_ADDR", "AGEZT_DISCORD_PUBLIC_KEY"},
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true, ImageOut: true, VoiceOut: true},
		ConnectMethod: "token",
		SetupSteps: []string{
			"Create an application at discord.com/developers, then add a Bot.",
			"Copy the Bot token into the token field.",
			"Invite the bot to your server with the bot scope and message permissions.",
			"Add the channel IDs the agent may post to in Allowed channels.",
			"To approve actions from Discord: put your user ID in Approvers, and allow direct messages from members of a server the bot is in.",
		},
		DocsURL: "https://discord.com/developers/docs",
	},
	{
		Kind: "matrix", Display: "Matrix", Transport: "long-poll", Duplex: true,
		BannerLabel: "matrix channel", DisabledHint: "disabled (set AGEZT_MATRIX_HOMESERVER + AGEZT_MATRIX_TOKEN)",
		Description:   "A Matrix account that writes to your rooms and that you can write to.",
		ConfigSection: "matrix", RequiredEnv: []string{"AGEZT_MATRIX_HOMESERVER", "AGEZT_MATRIX_TOKEN"},
		AddrEnv: "AGEZT_MATRIX_HOMESERVER", AllowlistEnv: "AGEZT_MATRIX_ROOMS", ApproversEnv: "AGEZT_MATRIX_APPROVERS",
		Media: channel.MediaCaps{ImageIn: true, VoiceIn: true, ImageOut: true, VoiceOut: true},
		SetupSteps: []string{
			"Make an account for the bot on your homeserver and copy its access token.",
			"Invite the bot to a room without encryption, join with its account, and add the room ID (!…) to Allowed rooms.",
			"To approve actions from Matrix: put your user ID (@you:server) in Approvers and accept the bot's invitation when the first request comes.",
		},
		DocsURL: "https://matrix.org",
	},
	{
		Kind: "sms", Display: "SMS (Twilio)", Transport: "webhook", Duplex: true,
		BannerLabel: "sms channel", DisabledHint: "disabled (set AGEZT_SMS_ACCOUNT_SID + AGEZT_SMS_AUTH_TOKEN)",
		Description:   "Text messages through Twilio.",
		ConfigSection: "sms", RequiredEnv: []string{"AGEZT_SMS_ACCOUNT_SID", "AGEZT_SMS_AUTH_TOKEN"},
		AddrEnv: "AGEZT_SMS_ADDR", AllowlistEnv: "AGEZT_SMS_NUMBERS", InboundEnv: []string{"AGEZT_SMS_ADDR"},
		DocsURL: "https://www.twilio.com/docs/messaging",
	},
	{
		Kind: "signal", Display: "Signal", Transport: "rest", Duplex: true,
		BannerLabel: "signal channel", DisabledHint: "disabled (set AGEZT_SIGNAL_API_URL + AGEZT_SIGNAL_NUMBER)",
		Description:   "Signal through a signal-cli server that you run.",
		ConfigSection: "signal", RequiredEnv: []string{"AGEZT_SIGNAL_API_URL", "AGEZT_SIGNAL_NUMBER"},
		AddrEnv: "AGEZT_SIGNAL_API_URL", AllowlistEnv: "AGEZT_SIGNAL_RECIPIENTS", ApproversEnv: "AGEZT_SIGNAL_APPROVERS",
		ConnectMethod: "gateway",
		SetupSteps: []string{
			"Run a signal-cli-rest-api gateway (Docker) and register/link your number there.",
			"Enter the gateway API URL and the Signal number (e.g. +1555…) below.",
			"Add the numbers the agent is allowed to talk to.",
		},
		DocsURL: "https://github.com/bbernhard/signal-cli-rest-api",
	},
	{
		Kind: "teams", Display: "Microsoft Teams", Transport: "webhook", Duplex: false,
		BannerLabel: "teams channel", DisabledHint: "disabled (set AGEZT_TEAMS_WEBHOOKS=name=url,...)",
		Description:   "Sends messages to Microsoft Teams.",
		ConfigSection: "teams", RequiredEnv: []string{"AGEZT_TEAMS_WEBHOOKS"},
		AllowlistEnv: "AGEZT_TEAMS_WEBHOOKS",
		DocsURL:      "https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook",
	},
	{
		Kind: "email", Display: "Email / SMTP", Transport: "smtp", Duplex: true,
		BannerLabel: "email channel", DisabledHint: "disabled (set AGEZT_EMAIL_SMTP_ADDR + AGEZT_EMAIL_FROM)",
		Description:   "Sends mail, and with an inbox also reads it and answers. Each account has its own server.",
		ConfigSection: "email", RequiredEnv: []string{"AGEZT_EMAIL_SMTP_ADDR", "AGEZT_EMAIL_FROM"},
		AddrEnv: "AGEZT_EMAIL_SMTP_ADDR", AllowlistEnv: "AGEZT_EMAIL_RECIPIENTS", InboundEnv: []string{"AGEZT_EMAIL_INBOX_ADDR"},
		ConnectMethod: "token",
		SetupSteps: []string{
			"Find your provider's SMTP host:port (e.g. smtp.gmail.com:587).",
			"For Gmail/Outlook, create an app password (not your login password).",
			"Enter the SMTP server, your from address, username and app password.",
			"Add the recipient addresses the agent is allowed to email.",
		},
	},
	{
		Kind: "homeassistant", Display: "Home Assistant", Transport: "rest", Duplex: false,
		BannerLabel: "homeassistant ch", DisabledHint: "disabled (set AGEZT_HOMEASSISTANT_URL + AGEZT_HOMEASSISTANT_TOKEN)",
		Description:   "Sends notifications through Home Assistant.",
		ConfigSection: "homeassistant", RequiredEnv: []string{"AGEZT_HOMEASSISTANT_URL", "AGEZT_HOMEASSISTANT_TOKEN"},
		AddrEnv: "AGEZT_HOMEASSISTANT_URL", AllowlistEnv: "AGEZT_HOMEASSISTANT_SERVICES",
		DocsURL: "https://www.home-assistant.io/integrations/notify",
	},
	{
		Kind: "webhook", Display: "Generic Webhook", Transport: "webhook", Duplex: true,
		BannerLabel: "webhook channel", DisabledHint: "disabled (set AGEZT_WEBHOOK_SECRET + AGEZT_WEBHOOK_ADDR)",
		Description:   "Connects a program of your own, with signed messages.",
		ConfigSection: "webhook", RequiredEnv: []string{"AGEZT_WEBHOOK_SECRET"},
		AddrEnv: "AGEZT_WEBHOOK_ADDR", AllowlistEnv: "AGEZT_WEBHOOK_CHANNELS", InboundEnv: []string{"AGEZT_WEBHOOK_ADDR", "AGEZT_WEBHOOK_SECRET"},
	},
	{
		Kind: "ntfy", Display: "ntfy", Transport: "rest", Duplex: false,
		BannerLabel:   "ntfy push",
		Description:   "Sends push notifications through ntfy.sh or a server of your own.",
		ConfigSection: "ntfy", RequiredEnv: []string{"AGEZT_NTFY_TOPIC"},
		DocsURL: "https://ntfy.sh",
	},
	{
		Kind: "pushover", Display: "Pushover", Transport: "rest", Duplex: false,
		BannerLabel:   "pushover push",
		Description:   "Sends push notifications to your phone through Pushover.",
		ConfigSection: "pushover", RequiredEnv: []string{"AGEZT_PUSHOVER_TOKEN", "AGEZT_PUSHOVER_USER"},
		DocsURL: "https://pushover.net",
	},
	{
		Kind: "gotify", Display: "Gotify", Transport: "rest", Duplex: false,
		BannerLabel:   "gotify push",
		Description:   "Sends push notifications through your own Gotify server.",
		ConfigSection: "gotify", RequiredEnv: []string{"AGEZT_GOTIFY_SERVER", "AGEZT_GOTIFY_TOKEN"},
		DocsURL: "https://gotify.net",
	},
	{
		Kind: "pushbullet", Display: "Pushbullet", Transport: "rest", Duplex: false,
		BannerLabel:   "pushbullet push",
		Description:   "Sends push notifications through Pushbullet.",
		ConfigSection: "pushbullet", RequiredEnv: []string{"AGEZT_PUSHBULLET_TOKEN"},
		DocsURL: "https://www.pushbullet.com",
	},
	{
		Kind: "googlechat", Display: "Google Chat", Transport: "webhook", Duplex: true,
		BannerLabel:   "googlechat (2way)",
		FixedTarget:   true,
		Description:   "Sends messages to a Google Chat space. With an address for incoming messages you can also write to the agent.",
		ConfigSection: "googlechat", RequiredEnv: []string{"AGEZT_GOOGLECHAT_WEBHOOK"},
		InboundEnv: []string{"AGEZT_GOOGLECHAT_ADDR", "AGEZT_GOOGLECHAT_TOKEN"},
		DocsURL:    "https://developers.google.com/chat/how-tos/webhooks",
	},
	{
		Kind: "mattermost", Display: "Mattermost", Transport: "webhook", Duplex: true,
		BannerLabel:   "mattermost (2way)",
		Description:   "Sends messages to a Mattermost channel. With an address for incoming messages you can also write to the agent.",
		ConfigSection: "mattermost", RequiredEnv: []string{"AGEZT_MATTERMOST_WEBHOOK"},
		InboundEnv: []string{"AGEZT_MATTERMOST_ADDR", "AGEZT_MATTERMOST_TOKEN"},
		DocsURL:    "https://developers.mattermost.com/integrate/webhooks/incoming/",
	},
	{
		Kind: "rocketchat", Display: "Rocket.Chat", Transport: "webhook", Duplex: false,
		BannerLabel:   "rocketchat push",
		Description:   "Sends messages to a Rocket.Chat channel.",
		ConfigSection: "rocketchat", RequiredEnv: []string{"AGEZT_ROCKETCHAT_WEBHOOK"},
		DocsURL: "https://docs.rocket.chat/docs/integrations",
	},
	{
		Kind: "mastodon", Display: "Mastodon", Transport: "rest", Duplex: true,
		BannerLabel:   "mastodon channel",
		Description:   "Posts on Mastodon, and answers when accounts you allow mention it.",
		ConfigSection: "mastodon", RequiredEnv: []string{"AGEZT_MASTODON_SERVER", "AGEZT_MASTODON_TOKEN"},
		InboundEnv: []string{"AGEZT_MASTODON_USERS"},
		AddrEnv:    "AGEZT_MASTODON_SERVER", AllowlistEnv: "AGEZT_MASTODON_USERS",
		ConnectMethod: "oauth",
		SetupSteps: []string{
			"In your Mastodon instance: Preferences → Development → New application.",
			"Give it read+write scopes; set the redirect URI shown on the Connect page.",
			"Copy the client key and client secret here, with your instance URL.",
			"Click Connect with Mastodon to authorize — or paste an access token manually.",
		},
		DocsURL: "https://docs.joinmastodon.org/client/token/",
	},
	{
		Kind: "zulip", Display: "Zulip", Transport: "rest", Duplex: false,
		BannerLabel:   "zulip push",
		Description:   "Sends messages to a Zulip stream.",
		ConfigSection: "zulip", RequiredEnv: []string{"AGEZT_ZULIP_SERVER", "AGEZT_ZULIP_EMAIL", "AGEZT_ZULIP_APIKEY", "AGEZT_ZULIP_STREAM"},
		DocsURL: "https://zulip.com/api/send-message",
	},
	{
		Kind: "feishu", Display: "Feishu / Lark", Transport: "webhook", Duplex: true,
		BannerLabel:   "feishu (2way)",
		Description:   "Sends messages to Feishu or Lark. With an app of your own you can also write to the agent.",
		ConfigSection: "feishu", RequiredEnv: []string{"AGEZT_FEISHU_WEBHOOK"},
		AddrEnv: "AGEZT_FEISHU_ADDR", AllowlistEnv: "AGEZT_FEISHU_USERS", InboundEnv: []string{"AGEZT_FEISHU_ADDR", "AGEZT_FEISHU_APP_ID", "AGEZT_FEISHU_VERIFY_TOKEN"},
		Media:   channel.MediaCaps{ImageIn: true, VoiceIn: true},
		DocsURL: "https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot",
	},
	{
		Kind: "dingtalk", Display: "DingTalk", Transport: "webhook", Duplex: true,
		BannerLabel:   "dingtalk (2way)",
		FixedTarget:   true,
		Description:   "Sends messages to a DingTalk group. With an address for incoming messages you can also write to the agent.",
		ConfigSection: "dingtalk", RequiredEnv: []string{"AGEZT_DINGTALK_WEBHOOK"},
		AddrEnv: "AGEZT_DINGTALK_ADDR", AllowlistEnv: "AGEZT_DINGTALK_USERS", InboundEnv: []string{"AGEZT_DINGTALK_ADDR", "AGEZT_DINGTALK_SECRET"},
		DocsURL: "https://open.dingtalk.com/document/robots/custom-robot-access",
	},
	{
		Kind: "wecom", Display: "WeChat Work (WeCom)", Transport: "webhook", Duplex: true,
		BannerLabel:   "wecom (2way)",
		Description:   "Sends messages to a WeCom group. With an app of your own you can also write to the agent.",
		ConfigSection: "wecom", RequiredEnv: []string{"AGEZT_WECOM_WEBHOOK"},
		AddrEnv: "AGEZT_WECOM_ADDR", AllowlistEnv: "AGEZT_WECOM_USERS", ApproversEnv: "AGEZT_WECOM_APPROVERS", InboundEnv: []string{"AGEZT_WECOM_ADDR", "AGEZT_WECOM_CORP_ID", "AGEZT_WECOM_TOKEN", "AGEZT_WECOM_AES_KEY"},
		Media:   channel.MediaCaps{ImageIn: true, VoiceIn: true},
		DocsURL: "https://developer.work.weixin.qq.com/document/path/91770",
	},
	{
		Kind: "qq", Display: "QQ", Transport: "webhook", Duplex: true,
		BannerLabel:   "qq channel",
		Description:   "QQ through a OneBot program that you run, such as NapCat or Lagrange.",
		ConfigSection: "qq", RequiredEnv: []string{"AGEZT_QQ_GATEWAY", "AGEZT_QQ_ADDR"},
		InboundEnv:    []string{"AGEZT_QQ_SECRET"},
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true},
		ConnectMethod: "gateway",
		DocsURL:       "https://github.com/botuniverse/onebot-11",
	},
	{
		Kind: "wechat", Display: "WeChat", Transport: "webhook", Duplex: true,
		BannerLabel:   "wechat channel",
		Description:   "A personal WeChat account through a program that you run and that speaks OneBot. WeChat has no official way for this.",
		ConfigSection: "wechat", RequiredEnv: []string{"AGEZT_WECHAT_GATEWAY", "AGEZT_WECHAT_ADDR"},
		InboundEnv:    []string{"AGEZT_WECHAT_SECRET"},
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true},
		ConnectMethod: "gateway",
		DocsURL:       "https://github.com/botuniverse/onebot-11",
	},
	{
		Kind: "nextcloudtalk", Display: "Nextcloud Talk", Transport: "webhook", Duplex: true,
		BannerLabel:   "nextcloud talk",
		Description:   "A bot in Nextcloud Talk that you can write to.",
		ConfigSection: "nextcloudtalk", RequiredEnv: []string{"AGEZT_NEXTCLOUDTALK_URL", "AGEZT_NEXTCLOUDTALK_SECRET"},
		InboundEnv: []string{"AGEZT_NEXTCLOUDTALK_ADDR"},
		AddrEnv:    "AGEZT_NEXTCLOUDTALK_URL",
		DocsURL:    "https://nextcloud-talk.readthedocs.io/en/latest/bots/",
	},
	{
		Kind: "nostr", Display: "Nostr", Transport: "socket", Duplex: true,
		BannerLabel:   "nostr channel",
		Description:   "Answers mentions and private messages on Nostr from the people you allow.",
		ConfigSection: "nostr", RequiredEnv: []string{"AGEZT_NOSTR_PRIVKEY", "AGEZT_NOSTR_RELAYS"},
		DocsURL: "https://github.com/nostr-protocol/nips/blob/master/01.md",
	},
	{
		Kind: "zalo", Display: "Zalo", Transport: "webhook", Duplex: true,
		BannerLabel:   "zalo channel",
		Description:   "A Zalo Official Account that you can write to.",
		ConfigSection: "zalo", RequiredEnv: []string{"AGEZT_ZALO_TOKEN", "AGEZT_ZALO_ADDR"},
		InboundEnv: []string{"AGEZT_ZALO_APP_ID", "AGEZT_ZALO_SECRET"},
		DocsURL:    "https://developers.zalo.me/docs/official-account",
	},
	{
		Kind: "synology", Display: "Synology Chat", Transport: "webhook", Duplex: false,
		BannerLabel:   "synology push",
		Description:   "Sends messages to Synology Chat.",
		ConfigSection: "synology", RequiredEnv: []string{"AGEZT_SYNOLOGY_WEBHOOK"},
		DocsURL: "https://kb.synology.com/DSM/help/Chat/chat_integration",
	},
	{
		Kind: "irc", Display: "IRC", Transport: "socket", Duplex: true,
		BannerLabel: "irc channel", DisabledHint: "disabled (set AGEZT_IRC_SERVER + AGEZT_IRC_NICK)",
		Description:   "Joins channels on an IRC server and answers there.",
		ConfigSection: "irc", RequiredEnv: []string{"AGEZT_IRC_SERVER", "AGEZT_IRC_NICK"},
		AddrEnv: "AGEZT_IRC_SERVER", AllowlistEnv: "AGEZT_IRC_CHANNELS",
		DocsURL: "https://modern.ircdocs.horse/",
	},
	{
		Kind: "twitch", Display: "Twitch", Transport: "socket", Duplex: true,
		BannerLabel: "twitch channel", DisabledHint: "disabled (set AGEZT_TWITCH_USERNAME + AGEZT_TWITCH_TOKEN)",
		Description:   "Reads your Twitch chat and answers there.",
		ConfigSection: "twitch", RequiredEnv: []string{"AGEZT_TWITCH_USERNAME", "AGEZT_TWITCH_TOKEN"},
		AllowlistEnv: "AGEZT_TWITCH_CHANNELS",
		DocsURL:      "https://dev.twitch.tv/docs/irc/",
	},
	{
		Kind: "whatsappgw", Display: "WhatsApp (Gateway)", Transport: "rest", Duplex: true,
		BannerLabel: "whatsapp gateway", DisabledHint: "disabled (set AGEZT_WHATSAPPGW_URL)",
		Description:   "WhatsApp through a WAHA or Evolution server that you run. You link it by scanning a QR code; no Meta business account is needed.",
		ConfigSection: "whatsappgw", RequiredEnv: []string{"AGEZT_WHATSAPPGW_URL"},
		InboundEnv: []string{"AGEZT_WHATSAPPGW_ADDR", "AGEZT_WHATSAPPGW_SECRET"},
		AddrEnv:    "AGEZT_WHATSAPPGW_URL", AllowlistEnv: "AGEZT_WHATSAPPGW_NUMBERS", ApproversEnv: "AGEZT_WHATSAPPGW_APPROVERS",
		ConnectMethod: "qr",
		SetupSteps: []string{
			"Run a WAHA or Evolution gateway (Docker one-liner on their docs).",
			"Enter the gateway URL (and API key, if you set one) below.",
			"Save, then scan the QR code with WhatsApp on your phone to link the session.",
		},
		DocsURL: "https://waha.devlike.pro/",
	},
	{
		Kind: "imessage", Display: "iMessage", Transport: "rest", Duplex: true,
		BannerLabel: "imessage channel", DisabledHint: "disabled (set AGEZT_IMESSAGE_URL)",
		Description:   "iMessage through BlueBubbles, a program that runs on a Mac of yours.",
		ConfigSection: "imessage", RequiredEnv: []string{"AGEZT_IMESSAGE_URL"},
		InboundEnv:    []string{"AGEZT_IMESSAGE_ADDR", "AGEZT_IMESSAGE_SECRET"},
		AddrEnv:       "AGEZT_IMESSAGE_URL",
		Media:         channel.MediaCaps{ImageIn: true, VoiceIn: true, ImageOut: true, VoiceOut: true},
		ConnectMethod: "gateway",
		DocsURL:       "https://bluebubbles.app/",
	},
	{
		Kind: "line", Display: "LINE", Transport: "webhook", Duplex: true,
		BannerLabel:   "line channel",
		Description:   "Sends messages through LINE. With an address for incoming messages you can also write to the agent.",
		ConfigSection: "line", RequiredEnv: []string{"AGEZT_LINE_TOKEN"},
		AddrEnv: "AGEZT_LINE_ADDR", AllowlistEnv: "AGEZT_LINE_USERS", ApproversEnv: "AGEZT_LINE_APPROVERS", InboundEnv: []string{"AGEZT_LINE_ADDR", "AGEZT_LINE_SECRET"},
		Media:   channel.MediaCaps{ImageIn: true, VoiceIn: true},
		DocsURL: "https://developers.line.biz/en/docs/messaging-api/",
	},
}
