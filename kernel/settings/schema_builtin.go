// SPDX-License-Identifier: MIT

package settings

// Provenance: Settings built-in sections: builtinSections() (the giant
//             field-definition data block). Code extracted from schema.go during the
//             Day-62 god-file split. Public API unchanged.

// builtinSections is the typed, grouped, secret-flagged description the Config
// Center renders forms from and the server validates against. Every Env here is
// an existing AGEZT_* var already consumed at startup, so editing it (via the
// config store / vault + startup injection) changes real behaviour. Each section
// is tagged Source = SourceBuiltin so the UI can tell core config apart from
// skill/plugin-registered sections.
func builtinSections() []Section {
	pw := func(env, label, help string) Field {
		return Field{Env: env, Label: label, Type: TypePassword, Secret: true, Apply: ApplyRestart, Help: help}
	}
	secs := []Section{
		{
			ID: "provider", Name: "Provider & Model",
			Help: "The AI service and the model your agents think with. A change works at once. AGEZT does not choose a service for you: until one is set, agents cannot answer.",
			Fields: []Field{
				{Env: "AGEZT_PROVIDER", Label: "Service", Type: TypeText, Apply: ApplyLive, Help: "The name of the service in the model list, such as anthropic, openai or deepseek."},
				{Env: "AGEZT_MODEL", Label: "Default model", Type: TypeText, Apply: ApplyLive, Help: "The model agents use when nothing else says which. Blank = the one that Routing or a fallback chain gives."},
				{Env: "AGEZT_ANTHROPIC_THINKING_BUDGET", Label: "Anthropic thinking limit", Type: TypeNumber, Apply: ApplyRestart, Help: "How many tokens an Anthropic model may spend on thinking before it answers. This costs extra. Blank or 0 = no thinking."},
				{Env: "AGEZT_GOOGLE_THINKING_BUDGET", Label: "Google thinking limit", Type: TypeNumber, Apply: ApplyRestart, Help: "How many tokens a Gemini model may spend on thinking before it answers. Blank = no thinking."},
				{Env: "AGEZT_GOOGLE_VERTEX_THINKING_BUDGET", Label: "Vertex thinking limit", Type: TypeNumber, Apply: ApplyRestart, Help: "The same for Gemini models used through Vertex AI. Blank = no thinking."},
				{Env: "AGEZT_AZURE_API_VERSION", Label: "Azure OpenAI version", Type: TypeText, Apply: ApplyRestart, Help: "The version of Azure's interface to ask for. Blank = 2024-10-21. Change it only for a preview that needs a newer one."},
				{Env: "AGEZT_CHATGPT_OAUTH", Label: "ChatGPT sign-in", Type: TypePassword, Secret: true, ReadOnly: true, Apply: ApplyRestart,
					Help: "Shows whether you are signed in with ChatGPT. It cannot be typed here: use Sign in with ChatGPT on the Models & Keys page."},
			},
		},
		{
			ID: "embeddings", Name: "Memory Embeddings",
			Help: "Lets agents find notes by meaning, not only by similar words. Without it the search still forgives typing mistakes, is free and stays on this computer. A local Ollama does it for free; an online service costs a little. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_EMBED_URL", Label: "Address", Type: TypeText, Apply: ApplyRestart, Help: "Any service that works like OpenAI's, such as http://localhost:11434 (Ollama) or https://api.openai.com/v1."},
				{Env: "AGEZT_EMBED_MODEL", Label: "Model", Type: TypeText, Apply: ApplyRestart, Help: "For example nomic-embed-text (Ollama) or text-embedding-3-small (OpenAI)."},
				{Env: "AGEZT_EMBED_KEY", Label: "API key", Type: TypePassword, Secret: true, Apply: ApplyRestart, Help: "The key of an online service. Leave it empty for a local Ollama."},
			},
		},
		{
			ID: "voice", Name: "Voice (Speech)",
			Help: "Lets agents hear voice messages and speak their answers. Hearing and speaking are set up apart, and either works alone. It is easiest to set up on the Voice page. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_STT_PROVIDER", Label: "Hearing: service", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "openai", "elevenlabs", "deepgram"}, Help: "Blank or openai = any service that works like OpenAI's, with its address below. ElevenLabs and Deepgram need only a key."},
				{Env: "AGEZT_STT_URL", Label: "Hearing: address", Type: TypeText, Apply: ApplyRestart, Help: "For example http://localhost:8000 or https://api.openai.com/v1. Not needed for ElevenLabs and Deepgram."},
				{Env: "AGEZT_STT_MODEL", Label: "Hearing: model", Type: TypeText, Apply: ApplyRestart, Help: "e.g. whisper-1 (OpenAI), whisper-large-v3-turbo (Groq), scribe_v2 (ElevenLabs), nova-3 (Deepgram)."},
				{Env: "AGEZT_STT_KEY", Label: "Hearing: API key", Type: TypePassword, Secret: true, Apply: ApplyRestart, Help: "The key of an online service. Leave it empty for a server of your own."},
				{Env: "AGEZT_TTS_PROVIDER", Label: "Speaking: service", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "openai", "elevenlabs", "deepgram", "cartesia"}, Help: "Blank or openai = any service that works like OpenAI's, with its address below. ElevenLabs, Deepgram and Cartesia need only a key and a voice; with Deepgram the model is the voice."},
				{Env: "AGEZT_TTS_URL", Label: "Speaking: address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://api.openai.com/v1. Not needed for ElevenLabs, Deepgram and Cartesia."},
				{Env: "AGEZT_TTS_MODEL", Label: "Speaking: model", Type: TypeText, Apply: ApplyRestart, Help: "e.g. tts-1 (OpenAI), kokoro, eleven_multilingual_v2 (ElevenLabs), aura-2-thalia-en (Deepgram), sonic-3.5 (Cartesia)."},
				{Env: "AGEZT_TTS_VOICE", Label: "Speaking: voice", Type: TypeText, Apply: ApplyRestart, Help: "A name such as alloy, or the voice ID of ElevenLabs or Cartesia. Blank for Deepgram."},
				{Env: "AGEZT_TTS_KEY", Label: "Speaking: API key", Type: TypePassword, Secret: true, Apply: ApplyRestart, Help: "The key of an online service. Leave it empty for a server of your own."},
			},
		},
		{
			ID: "telegram", Name: "Telegram",
			Help: "A Telegram bot that you can write to. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_TELEGRAM_TOKEN", "Bot token", "From @BotFather."),
				{Env: "AGEZT_TELEGRAM_CHAT_ID", Label: "Allowed chat IDs", Type: TypeCSV, Apply: ApplyRestart, Help: "The chats that may talk to the agent and get its messages, separated by commas."},
				{Env: "AGEZT_TELEGRAM_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs that may answer approval requests, each in their private chat with the bot. Blank = the only private chat in the list above; with several, nobody."},
				{Env: "AGEZT_TELEGRAM_API_BASE", Label: "Own API server (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Only if you run a Telegram Bot API server yourself."},
			},
		},
		{
			ID: "email", Name: "Email / SMTP",
			Help: "Agents send mail, and with an inbox they also read it and answer. Only the addresses you allow are answered. Each account has its own server. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_EMAIL_SMTP_ADDR", Label: "Outgoing server", Type: TypeText, Apply: ApplyRestart, Help: "The SMTP server and its port, such as smtp.gmail.com:587."},
				{Env: "AGEZT_EMAIL_FROM", Label: "From address", Type: TypeText, Apply: ApplyRestart},
				{Env: "AGEZT_EMAIL_USERNAME", Label: "SMTP username", Type: TypeText, Apply: ApplyRestart},
				pw("AGEZT_EMAIL_PASSWORD", "Outgoing password", "Kept encrypted. Gmail and Outlook need an app password."),
				{Env: "AGEZT_EMAIL_RECIPIENTS", Label: "Allowed addresses", Type: TypeCSV, Apply: ApplyRestart, Help: "Who gets mail from the agent, and whose mail it acts on. Separated by commas."},
				{Env: "AGEZT_EMAIL_INBOX_ADDR", Label: "Inbox server", Type: TypeText, Apply: ApplyRestart, Help: "IMAP (such as imap.gmail.com:993) or POP3 (such as pop.gmail.com:995). Blank = it only sends."},
				{Env: "AGEZT_EMAIL_INBOX_PROTOCOL", Label: "Inbox protocol", Type: TypeText, Apply: ApplyRestart, Help: "imap (used when blank) or pop3."},
				{Env: "AGEZT_EMAIL_INBOX_USERNAME", Label: "Inbox username", Type: TypeText, Apply: ApplyRestart, Help: "Blank = the same as for outgoing mail."},
				pw("AGEZT_EMAIL_INBOX_PASSWORD", "Inbox password", "Blank = the same as for outgoing mail. Kept encrypted."),
				{Env: "AGEZT_EMAIL_INBOX_TLS", Label: "Inbox encryption", Type: TypeText, Apply: ApplyRestart, Help: "tls (used when blank), starttls or none."},
				{Env: "AGEZT_EMAIL_INBOX_POLL", Label: "Look for new mail every (seconds)", Type: TypeText, Apply: ApplyRestart, Help: "Blank = 60."},
				{Env: "AGEZT_EMAIL_INBOX_VERIFY", Label: "Check who really wrote", Type: TypeText, Apply: ApplyRestart, Help: "dkim (used when blank): mail counts only when the sender's domain signed it. off: anybody who writes an allowed address in the From line can give your agent orders."},
			},
		},
		{
			ID: "slack", Name: "Slack",
			Help: "Slack bot channel. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_SLACK_TOKEN", "Bot token", "xoxb-…"),
				pw("AGEZT_SLACK_SIGNING_SECRET", "Signing secret", "Required to verify inbound events."),
				{Env: "AGEZT_SLACK_CHANNELS", Label: "Allowed channels", Type: TypeCSV, Apply: ApplyRestart},
				{Env: "AGEZT_SLACK_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Member IDs (U…) that may answer approval requests, in a direct message with the app, by writing yes or no with the request's code. Blank = nobody. Needs the address for incoming messages and the message.im event."},
				{Env: "AGEZT_SLACK_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve /slack/events. Blank = it only sends."},
			},
		},
		{
			ID: "discord", Name: "Discord",
			Help: "Discord bot channel. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_DISCORD_TOKEN", "Bot token", ""),
				{Env: "AGEZT_DISCORD_APP_ID", Label: "App ID", Type: TypeText, Apply: ApplyRestart},
				pw("AGEZT_DISCORD_PUBLIC_KEY", "Public key", "For inbound webhook signature verification."),
				{Env: "AGEZT_DISCORD_CHANNELS", Label: "Allowed channels", Type: TypeCSV, Apply: ApplyRestart},
				{Env: "AGEZT_DISCORD_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs that may answer approval requests, with buttons in a direct message from the bot. Blank = nobody. Needs the address for incoming messages and the public key."},
				{Env: "AGEZT_DISCORD_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart},
			},
		},
		{
			ID: "whatsapp", Name: "WhatsApp",
			Help: "WhatsApp Cloud API channel (Meta). Restart to apply.",
			Fields: []Field{
				pw("AGEZT_WHATSAPP_ACCESS_TOKEN", "Access token", "Graph API bearer token."),
				pw("AGEZT_WHATSAPP_APP_SECRET", "App secret", "Verifies inbound webhook signatures."),
				{Env: "AGEZT_WHATSAPP_PHONE_NUMBER_ID", Label: "Phone number ID", Type: TypeText, Apply: ApplyRestart, Help: "The sender's phone-number ID for outbound."},
				{Env: "AGEZT_WHATSAPP_NUMBERS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated numbers who may give the agent orders."},
				{Env: "AGEZT_WHATSAPP_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Numbers from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_WHATSAPP_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the Meta webhook. Blank = it only sends."},
				pw("AGEZT_WHATSAPP_VERIFY_TOKEN", "Webhook verify token", "Echoed during Meta webhook verification."),
			},
		},
		{
			ID: "matrix", Name: "Matrix",
			Help: "Matrix channel (long-polls /sync). Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_MATRIX_HOMESERVER", Label: "Homeserver URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. https://matrix.org"},
				pw("AGEZT_MATRIX_TOKEN", "Access token", ""),
				{Env: "AGEZT_MATRIX_ROOMS", Label: "Allowed rooms", Type: TypeCSV, Apply: ApplyRestart},
				{Env: "AGEZT_MATRIX_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs (@you:server) that may answer approval requests, by writing yes or no with the request's code in a room the bot invites them to. Blank = nobody. Does not work where the homeserver encrypts every new room."},
			},
		},
		{
			ID: "sms", Name: "SMS (Twilio)",
			Help: "Twilio Programmable Messaging channel. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_SMS_ACCOUNT_SID", Label: "Account SID", Type: TypeText, Apply: ApplyRestart},
				pw("AGEZT_SMS_AUTH_TOKEN", "Auth token", ""),
				{Env: "AGEZT_SMS_FROM", Label: "From number", Type: TypeText, Apply: ApplyRestart, Help: "Your Twilio sender number, e.g. +15551234567."},
				{Env: "AGEZT_SMS_NUMBERS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart},
				{Env: "AGEZT_SMS_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "host:port for the signed Twilio webhook. Blank = it only sends."},
			},
		},
		{
			ID: "signal", Name: "Signal",
			Help: "Signal channel via a signal-cli REST gateway. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_SIGNAL_API_URL", Label: "signal-cli REST URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. http://localhost:8080"},
				{Env: "AGEZT_SIGNAL_NUMBER", Label: "Registered number", Type: TypeText, Apply: ApplyRestart, Help: "The number signal-cli is registered as."},
				{Env: "AGEZT_SIGNAL_RECIPIENTS", Label: "Allowed recipients", Type: TypeCSV, Apply: ApplyRestart},
				{Env: "AGEZT_SIGNAL_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Numbers from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				pw("AGEZT_SIGNAL_TOKEN", "API token (optional)", "If your signal-cli gateway requires bearer auth."),
			},
		},
		{
			ID: "teams", Name: "Microsoft Teams",
			Help: "Outbound Teams channel via Incoming Webhooks. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_TEAMS_WEBHOOKS", Label: "Incoming webhook URLs", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated Teams Incoming Webhook URLs to post to."},
			},
		},
		{
			ID: "homeassistant", Name: "Home Assistant",
			Help: "Outbound Home Assistant notify channel. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_HOMEASSISTANT_URL", Label: "Base URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. http://homeassistant.local:8123"},
				pw("AGEZT_HOMEASSISTANT_TOKEN", "Long-lived access token", ""),
				{Env: "AGEZT_HOMEASSISTANT_SERVICES", Label: "Notify services", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated notify service names to target."},
			},
		},
		{
			ID: "webhook", Name: "Generic Webhook",
			Help: "Vendor-neutral signed-JSON channel. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WEBHOOK_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "host:port to receive signed JSON. Blank = it only sends."},
				pw("AGEZT_WEBHOOK_SECRET", "Shared secret", "HMAC secret for inbound/outbound signatures."),
				{Env: "AGEZT_WEBHOOK_CHANNELS", Label: "Allowed channels", Type: TypeCSV, Apply: ApplyRestart},
				{Env: "AGEZT_WEBHOOK_OUTBOUND_URL", Label: "Outbound URL (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where to POST outbound messages."},
			},
		},
		{
			ID: "ntfy", Name: "ntfy",
			Help: "Outbound push notifications via ntfy.sh (or a self-hosted server). Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_NTFY_TOPIC", Label: "Topic", Type: TypeText, Apply: ApplyRestart, Help: "The ntfy topic to publish to."},
				{Env: "AGEZT_NTFY_SERVER", Label: "Server URL (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Defaults to https://ntfy.sh; set for a self-hosted server."},
				pw("AGEZT_NTFY_TOKEN", "Access token (optional)", "Bearer token for protected topics."),
			},
		},
		{
			ID: "pushover", Name: "Pushover",
			Help: "Outbound push notifications via Pushover. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_PUSHOVER_TOKEN", "Application token", "From your Pushover app."),
				{Env: "AGEZT_PUSHOVER_USER", Label: "User / group key", Type: TypeText, Apply: ApplyRestart},
			},
		},
		{
			ID: "gotify", Name: "Gotify",
			Help: "Outbound push via a self-hosted Gotify server. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_GOTIFY_SERVER", Label: "Server URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. https://gotify.example.com"},
				pw("AGEZT_GOTIFY_TOKEN", "App token", ""),
			},
		},
		{
			ID: "pushbullet", Name: "Pushbullet",
			Help: "Outbound push notifications via Pushbullet. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_PUSHBULLET_TOKEN", "Access token", "From Pushbullet account settings."),
			},
		},
		{
			ID: "googlechat", Name: "Google Chat",
			Help: "Google Chat. Outbound uses the space's Incoming Webhook. Add an inbound addr (and point a Chat app's endpoint at it) so you can also write to it. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_GOOGLECHAT_WEBHOOK", "Webhook URL", "The space's Incoming Webhook URL (outbound + replies)."),
				{Env: "AGEZT_GOOGLECHAT_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the Chat app's event webhook. Blank = it only sends"},
				{Env: "AGEZT_GOOGLECHAT_USERS", Label: "Allowed senders", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated sender emails who may give the agent orders"},
				pw("AGEZT_GOOGLECHAT_TOKEN", "Verify token (optional)", "if set, the endpoint URL must carry ?token=…"),
				{Env: "AGEZT_GOOGLECHAT_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /googlechat)"},
			},
		},
		{
			ID: "mattermost", Name: "Mattermost",
			Help: "Mattermost. Outbound uses an Incoming Webhook. Add an inbound addr (and a Mattermost outgoing webhook pointing at it) so you can also write to it. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_MATTERMOST_WEBHOOK", "Webhook URL", "The channel's Incoming Webhook URL (outbound + replies)."),
				{Env: "AGEZT_MATTERMOST_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the outgoing webhook. Blank = it only sends"},
				{Env: "AGEZT_MATTERMOST_USERS", Label: "Allowed usernames", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated user_names who may give the agent orders"},
				pw("AGEZT_MATTERMOST_TOKEN", "Outgoing-webhook token", "verifies the inbound outgoing-webhook POST"),
				{Env: "AGEZT_MATTERMOST_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /mattermost)"},
			},
		},
		{
			ID: "rocketchat", Name: "Rocket.Chat",
			Help: "Outbound messages via a Rocket.Chat Incoming Webhook. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_ROCKETCHAT_WEBHOOK", "Webhook URL", "The channel's Incoming Webhook URL."),
			},
		},
		{
			ID: "mastodon", Name: "Mastodon",
			Help: "Mastodon. Outbound posts (toots) need an access token with write:statuses. Add an acct allowlist so you can also write to it: the agent polls mention notifications (needs read:notifications) and replies as threaded toots. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_MASTODON_SERVER", Label: "Instance URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. https://mastodon.social"},
				pw("AGEZT_MASTODON_TOKEN", "Access token", "App token; write:statuses (post) + read:notifications (two-way)."),
				{Env: "AGEZT_MASTODON_USERS", Label: "Allowed accts", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated acct handles (e.g. alice@example.social) who may give the agent orders; enables mention polling"},
				{Env: "AGEZT_MASTODON_POLL", Label: "Look for messages every (seconds)", Type: TypeText, Apply: ApplyRestart, Help: "mention poll interval in seconds (default 60)"},
			},
		},
		{
			ID: "line", Name: "LINE",
			Help: "LINE Messaging API. Outbound push needs the channel access token. Add the channel secret + an inbound addr so you can also write to it (LINE posts a signed webhook; replies go via the reply token). Restart to apply.",
			Fields: []Field{
				pw("AGEZT_LINE_TOKEN", "Channel access token", "From the LINE Developers console."),
				{Env: "AGEZT_LINE_TO", Label: "Recipient ID (outbound)", Type: TypeText, Apply: ApplyRestart, Help: "User/group/room id to push briefs to."},
				pw("AGEZT_LINE_SECRET", "Channel secret", "Verifies the inbound webhook signature; enables two-way."),
				{Env: "AGEZT_LINE_USERS", Label: "Allowed user IDs", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated LINE userIds who may give the agent orders"},
				{Env: "AGEZT_LINE_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_LINE_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve LINE's webhook. Blank = it only sends"},
				{Env: "AGEZT_LINE_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /line)"},
			},
		},
		{
			ID: "zulip", Name: "Zulip",
			Help: "Outbound messages to a Zulip stream via a bot. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_ZULIP_SERVER", Label: "Server URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. https://yourorg.zulipchat.com"},
				{Env: "AGEZT_ZULIP_EMAIL", Label: "Bot email", Type: TypeText, Apply: ApplyRestart},
				pw("AGEZT_ZULIP_APIKEY", "Bot API key", ""),
				{Env: "AGEZT_ZULIP_STREAM", Label: "Stream", Type: TypeText, Apply: ApplyRestart},
				{Env: "AGEZT_ZULIP_TOPIC", Label: "Topic (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Defaults to 'agezt'."},
			},
		},
		{
			ID: "feishu", Name: "Feishu / Lark",
			Help: "Feishu/Lark. Outbound uses a custom bot webhook. Add app credentials + an inbound addr (and subscribe im.message.receive_v1) so you can also write to it. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_FEISHU_WEBHOOK", "Bot webhook URL", "The custom bot's webhook URL (outbound-only path)."),
				{Env: "AGEZT_FEISHU_APP_ID", Label: "App ID", Type: TypeText, Apply: ApplyRestart, Help: "Feishu app id; with the secret, fetches a tenant_access_token to reply."},
				pw("AGEZT_FEISHU_APP_SECRET", "App secret", "Feishu app secret."),
				pw("AGEZT_FEISHU_VERIFY_TOKEN", "Verification token", "From the event-subscription config; verifies inbound."),
				{Env: "AGEZT_FEISHU_CHAT", Label: "Default chat_id (briefs)", Type: TypeText, Apply: ApplyRestart, Help: "chat_id to push proactive briefs to."},
				{Env: "AGEZT_FEISHU_USERS", Label: "Allowed open_ids", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated sender open_ids who may give the agent orders"},
				{Env: "AGEZT_FEISHU_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the event webhook. Blank = it only sends"},
				{Env: "AGEZT_FEISHU_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /feishu)"},
			},
		},
		{
			ID: "dingtalk", Name: "DingTalk",
			Help: "DingTalk. Outbound uses a custom robot webhook. Add the robot secret + an inbound addr (enterprise robot outgoing webhook) so you can also write to it: replies go to each message's sessionWebhook. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_DINGTALK_WEBHOOK", "Robot webhook URL", "The custom robot's webhook URL (outbound + briefs)."),
				pw("AGEZT_DINGTALK_SECRET", "Robot secret", "Verifies the inbound timestamp+sign headers."),
				{Env: "AGEZT_DINGTALK_USERS", Label: "Allowed senders", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated senderStaffId / nick who may give the agent orders"},
				{Env: "AGEZT_DINGTALK_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the outgoing webhook. Blank = it only sends"},
				{Env: "AGEZT_DINGTALK_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /dingtalk)"},
			},
		},
		{
			ID: "wecom", Name: "WeChat Work (WeCom)",
			Help: "WeCom. Outbound uses a group robot webhook. Add app credentials + callback token/AES key + an inbound addr so you can also write to it (AES-encrypted app callback + message-send API). Restart to apply.",
			Fields: []Field{
				pw("AGEZT_WECOM_WEBHOOK", "Group robot webhook URL", "The group robot's webhook URL (outbound-only path)."),
				{Env: "AGEZT_WECOM_CORP_ID", Label: "Corp ID", Type: TypeText, Apply: ApplyRestart, Help: "WeCom corp id."},
				pw("AGEZT_WECOM_CORP_SECRET", "App secret", "App secret; with the corp id, fetches an access_token to reply."),
				{Env: "AGEZT_WECOM_AGENT_ID", Label: "Agent ID", Type: TypeText, Apply: ApplyRestart, Help: "the app's agent id."},
				pw("AGEZT_WECOM_TOKEN", "Callback token", "From the app's receive-message config; verifies the signature."),
				pw("AGEZT_WECOM_AES_KEY", "Callback EncodingAESKey", "43-char key; decrypts the inbound callback."),
				{Env: "AGEZT_WECOM_USERS", Label: "Allowed user IDs", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated user ids who may give the agent orders"},
				{Env: "AGEZT_WECOM_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_WECOM_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the app callback. Blank = it only sends"},
				{Env: "AGEZT_WECOM_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "callback route (default /wecom)"},
			},
		},
		{
			ID: "synology", Name: "Synology Chat",
			Help: "Outbound messages via a Synology Chat incoming webhook. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_SYNOLOGY_WEBHOOK", "Incoming webhook URL", "The Synology Chat integration's webhook URL."),
			},
		},
		{
			ID: "nostr", Name: "Nostr",
			Help: "Two-way Nostr over relays. Give the agent a secret key (hex or nsec) and relay URLs; it answers signed kind-1 mentions and NIP-04 encrypted DMs of its pubkey from allowlisted authors, replying threaded (public) or encrypted (DM). Restart to apply.",
			Fields: []Field{
				pw("AGEZT_NOSTR_PRIVKEY", "Secret key", "the agent's secret key as 64-char hex or nsec1…"),
				{Env: "AGEZT_NOSTR_RELAYS", Label: "Relays", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated wss:// relay URLs"},
				{Env: "AGEZT_NOSTR_AUTHORS", Label: "Allowed authors", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated author pubkeys (hex or npub1…) who may give the agent orders"},
			},
		},
		{
			ID: "nextcloudtalk", Name: "Nextcloud Talk",
			Help: "Two-way Nextcloud Talk via the Talk Bot API. Register a bot (occ talk:bot:install) with a shared secret, point its webhook at the inbound addr, and add the conversation tokens it may act in. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_NEXTCLOUDTALK_URL", Label: "Nextcloud URL", Type: TypeText, Apply: ApplyRestart, Help: "base URL, e.g. https://cloud.example.com (all replies go here)"},
				pw("AGEZT_NEXTCLOUDTALK_SECRET", "Bot shared secret", "the bot's shared secret; signs + verifies messages"),
				{Env: "AGEZT_NEXTCLOUDTALK_TOKENS", Label: "Allowed conversation tokens", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated conversation tokens the bot may act in (also brief targets)"},
				{Env: "AGEZT_NEXTCLOUDTALK_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the bot webhook. Blank = it only sends"},
				{Env: "AGEZT_NEXTCLOUDTALK_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /nextcloudtalk)"},
			},
		},
		{
			ID: "whatsappgw", Name: "WhatsApp (Gateway)",
			Help: "Easy WhatsApp via a self-hosted WAHA or Evolution gateway (Docker + QR login, no Meta Business account). Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WHATSAPPGW_URL", Label: "Gateway URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. http://localhost:3000 (WAHA) or your Evolution API URL"},
				{Env: "AGEZT_WHATSAPPGW_BACKEND", Label: "Backend", Type: TypeText, Apply: ApplyRestart, Help: "\"waha\" (default) or \"evolution\""},
				{Env: "AGEZT_WHATSAPPGW_SESSION", Label: "Session / instance", Type: TypeText, Apply: ApplyRestart, Help: "WAHA session or Evolution instance name (default \"default\")"},
				pw("AGEZT_WHATSAPPGW_KEY", "API key", "the gateway's API key (WAHA X-Api-Key / Evolution apikey)"),
				{Env: "AGEZT_WHATSAPPGW_NUMBERS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated numbers who may give the agent orders"},
				{Env: "AGEZT_WHATSAPPGW_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Numbers from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_WHATSAPPGW_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the gateway's webhook (two-way). Blank = it only sends"},
				{Env: "AGEZT_WHATSAPPGW_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /whatsappgw)"},
				pw("AGEZT_WHATSAPPGW_SECRET", "Webhook secret", "needed for two-way: the gateway must send it in X-Webhook-Secret; without one every incoming message is refused"),
			},
		},
		{
			ID: "imessage", Name: "iMessage",
			Help: "iMessage via a self-hosted BlueBubbles server (a Mac running BlueBubbles, https://bluebubbles.app). REST send + inbound webhook. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_IMESSAGE_URL", Label: "BlueBubbles URL", Type: TypeText, Apply: ApplyRestart, Help: "e.g. http://localhost:1234"},
				pw("AGEZT_IMESSAGE_PASSWORD", "Server password", "the BlueBubbles server password"),
				{Env: "AGEZT_IMESSAGE_METHOD", Label: "Send method", Type: TypeText, Apply: ApplyRestart, Help: "\"private-api\" (default) or \"apple-script\""},
				{Env: "AGEZT_IMESSAGE_ADDRESSES", Label: "Allowed addresses", Type: TypeCSV, Apply: ApplyRestart, Help: "Comma-separated phone/email who may give the agent orders"},
				{Env: "AGEZT_IMESSAGE_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "host:port to serve the BlueBubbles webhook (two-way). Blank = it only sends"},
				{Env: "AGEZT_IMESSAGE_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "webhook route (default /imessage)"},
				pw("AGEZT_IMESSAGE_SECRET", "Webhook secret", "needed for two-way: the gateway must send it in X-Webhook-Secret; without one every incoming message is refused"),
			},
		},
		{
			ID: "irc", Name: "IRC",
			Help: "Two-way IRC channel: connects to any ircd and joins channels. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_IRC_SERVER", Label: "Server", Type: TypeText, Apply: ApplyRestart, Help: "host:port, e.g. irc.libera.chat:6697"},
				{Env: "AGEZT_IRC_NICK", Label: "Nick", Type: TypeText, Apply: ApplyRestart, Help: "the bot's nick"},
				{Env: "AGEZT_IRC_CHANNELS", Label: "Channels", Type: TypeCSV, Apply: ApplyRestart, Help: "channels to join, e.g. #agezt (allowed by default)"},
				pw("AGEZT_IRC_PASSWORD", "Server password", "optional (PASS)"),
				{Env: "AGEZT_IRC_TLS", Label: "Force TLS", Type: TypeText, Apply: ApplyRestart, Help: "\"true\" to force TLS (auto for :6697)"},
				{Env: "AGEZT_IRC_ALLOWLIST", Label: "Extra allowed sources", Type: TypeCSV, Apply: ApplyRestart, Help: "extra nicks (for DMs) / channels"},
			},
		},
		{
			ID: "twitch", Name: "Twitch",
			Help: "Two-way Twitch chat (IRC). Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_TWITCH_USERNAME", Label: "Bot username", Type: TypeText, Apply: ApplyRestart, Help: "the bot account's login name"},
				pw("AGEZT_TWITCH_TOKEN", "OAuth token", "the chat OAuth token (\"oauth:\" prefix added if missing)"),
				{Env: "AGEZT_TWITCH_CHANNELS", Label: "Channels", Type: TypeCSV, Apply: ApplyRestart, Help: "lowercase #channels to join (allowed by default)"},
				{Env: "AGEZT_TWITCH_ALLOWLIST", Label: "Extra allowed sources", Type: TypeCSV, Apply: ApplyRestart, Help: "extra nicks / channels"},
			},
		},
		{
			ID: "interfaces", Name: "Console & APIs",
			Help: "The addresses at which AGEZT can be reached: this console and the programming interfaces. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WEB_ADDR", Label: "Console address", Type: TypeText, Apply: ApplyRestart, Help: "Where this console listens. Blank = 127.0.0.1:8787, for this computer only. off = no console."},
				{Env: "AGEZT_WEB_ALLOWED_HOSTS", Label: "Names the console answers to", Type: TypeCSV, Apply: ApplyRestart, Help: "Needed behind a proxy or tunnel: the host name people type, separated by commas. A tunnel started by AGEZT adds its own."},
				{Env: "AGEZT_WEB_OPEN", Label: "Open the browser at start", Type: TypeBool, Apply: ApplyRestart, Help: "On (used when blank): starting agezt.exe opens this console. Off: it only prints the address."},
				{Env: "AGEZT_WEB_PASSWORD", Label: "Console password", Type: TypePassword, Secret: true, Apply: ApplyLive,
					Help: "Type a new one to change it. It works at once. Without one, a console for this computer only uses a password made at the first start, printed once and kept in the file web-password in AGEZT's folder."},
				{Env: "AGEZT_WEB_PASSWORD_DEFAULT", Label: "Password made at the first start", Type: TypeBool, Apply: ApplyRestart,
					Help: "On (used when blank): it opens the console as long as you set none and only this computer can reach it. Off: only the link with the token opens it until you set a password."},
				{Env: "AGEZT_WEB_PASSWORD_STRICT", Label: "Ask for token and password", Type: TypeBool, Apply: ApplyRestart,
					Help: "On: every request needs both. Choose this when other computers can reach the console. Off: either of them opens it."},
				{Env: "AGEZT_API_ADDR", Label: "OpenAI-compatible API address", Type: TypeText, Apply: ApplyRestart, Help: "Other programs can use your agents as if they were OpenAI, for example at 127.0.0.1:8800. Blank = off."},
				{Env: "AGEZT_REST_ADDR", Label: "REST API address", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT's own API listens. Blank = off."},
				{Env: "AGEZT_AGENTGW_SOCKET", Label: "Agent gateway", Type: TypeText, Apply: ApplyRestart, Help: "Where programs that agents write reach AGEZT. Blank = a socket file in AGEZT's folder, which only your user can open. A network address works across computers but is not encrypted and does not check who calls: only for a network you trust."},
				pw("AGEZT_AGENTGW_TOKEN_SECRET", "Agent gateway key", "Signs the passes for the agent gateway. Blank = one is made for this install. Set it only when AGEZT and `agt` run on different computers."),
			},
		},
		{
			ID: "browser-actions", Name: "Browser Actions",
			Help: "Lets agents use a real browser: open pages, press buttons and fill in forms. Needs Node and Playwright on this computer. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_BROWSER_ACTIONS", Label: "Let agents use a browser", Type: TypeBool, Apply: ApplyRestart, Help: "On = agents get the tool browser.action, under the same rules as every other tool."},
				{Env: "AGEZT_BROWSER_ACTION_DRIVER", Label: "Driver file", Type: TypeText, Apply: ApplyRestart, Help: "The path of browse.mjs. Blank = the one that comes with AGEZT's source."},
				{Env: "AGEZT_BROWSER_ACTION_NODE", Label: "Node program", Type: TypeText, Apply: ApplyRestart, Help: "Blank = node."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOWED_HOSTS", Label: "Sites it may open", Type: TypeCSV, Apply: ApplyRestart, Help: "Separated by commas. Blank = every public site. Addresses in your own network stay blocked."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_ALL", Label: "Ignore the list of sites", Type: TypeBool, Apply: ApplyRestart, Help: "On = every public site, whatever the list says. Addresses in your own network stay blocked."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_LOOPBACK", Label: "Pages on this computer", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may open 127.0.0.1 and ::1."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_PRIVATE", Label: "Pages in your network", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may open private addresses, such as your router. The address where clouds keep a machine's secrets stays blocked."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_USER_PROFILE", Label: "Use a signed-in browser", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may use the browser folder below, with everything you are signed in to there."},
				{Env: "AGEZT_BROWSER_ACTION_USER_DATA_DIR", Label: "Folder of that browser", Type: TypeText, Apply: ApplyRestart, Help: "The Chromium user data folder. Agents cannot choose another."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_REMOTE_CDP", Label: "Use a browser that already runs", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may drive the browser at the address below."},
				{Env: "AGEZT_BROWSER_ACTION_REMOTE_CDP_URL", Label: "Address of that browser", Type: TypeText, Apply: ApplyRestart, Help: "Its DevTools address, such as http://127.0.0.1:9222. Agents cannot choose another."},
				{Env: "AGEZT_BROWSER_ACTION_SESSION_DIR", Label: "Folder for its sessions", Type: TypeText, Apply: ApplyRestart, Help: "Where cookies and sign-ins of the agents' own browser are kept. Blank = browser-sessions in AGEZT's folder."},
			},
		},
		{
			ID: "execution-profiles", Name: "Execution Profiles",
			Help: "Selectable run profiles for governed shell/code/peer execution. Policy, SSH, Kubernetes, env passthrough, secret file mount, and remote secret policy changes apply live; Docker/OCI and peer-mesh backend changes need a restart.",
			Fields: []Field{
				{Env: "AGEZT_EXEC_PROFILE_ALLOW", Label: "Allowed profiles", Type: TypeCSV, Apply: ApplyLive, Help: "Where a run may work, separated by commas: local, warden, docker, ssh, k8s, modal, daytona, remote-agezt or all. Blank = everywhere that is set up."},
				{Env: "AGEZT_EXEC_PROFILE_DENY", Label: "Denied profiles", Type: TypeCSV, Apply: ApplyLive, Help: "Where no run may work, with the same names. This wins over the list above."},
				{Env: "AGEZT_EXEC_ENV_LOCAL", Label: "Local env passthrough", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated non-secret host env var names copied into local shell/code_exec child processes. Secret-shaped names and AGEZT_* are denied here."},
				{Env: "AGEZT_EXEC_ENV_WARDEN", Label: "Warden env passthrough", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated non-secret host env var names copied into warden shell/code_exec child processes. Secret-shaped names and AGEZT_* are denied here."},
				{Env: "AGEZT_EXEC_ENV_DOCKER", Label: "Docker env passthrough", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated non-secret host env var names copied into Docker/OCI shell/code_exec child processes. Secret-shaped names and AGEZT_* are denied here."},
				{Env: "AGEZT_EXEC_SECRET_ENV_LOCAL", Label: "Local secret env passthrough", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated secret-shaped host env var names copied into local shell/code_exec child processes. AGEZT_* internal env vars are always blocked."},
				{Env: "AGEZT_EXEC_SECRET_ENV_WARDEN", Label: "Warden secret env passthrough", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated secret-shaped host env var names copied into warden shell/code_exec child processes. AGEZT_* internal env vars are always blocked."},
				{Env: "AGEZT_EXEC_SECRET_ENV_DOCKER", Label: "Docker secret env passthrough", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated secret-shaped host env var names copied into Docker/OCI shell/code_exec child processes. AGEZT_* internal env vars are always blocked."},
				{Env: "AGEZT_EXEC_SECRET_FILES_LOCAL", Label: "Local secret file mounts", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated vault keys mounted as temporary files for local shell/code_exec. Use KEY or KEY:filename. AGEZT_* keys are blocked."},
				{Env: "AGEZT_EXEC_SECRET_FILES_WARDEN", Label: "Warden secret file mounts", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated vault keys mounted as temporary files for warden shell/code_exec. Use KEY or KEY:filename. AGEZT_* keys are blocked."},
				{Env: "AGEZT_EXEC_SECRET_FILES_DOCKER", Label: "Docker secret file mounts", Type: TypeCSV, Apply: ApplyLive, Help: "Comma-separated vault keys mounted as temporary files for Docker/OCI shell/code_exec. Use KEY or KEY:filename. AGEZT_* keys are blocked."},
				{Env: "AGEZT_EXEC_REMOTE_SECRET_POLICY", Label: "Secrets for other computers", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "deny", "metadata"}, Help: "Blank or deny = other computers learn nothing about your secrets. metadata = they see the names, never the values."},
				{Env: "AGEZT_EXEC_SSH", Label: "Enable SSH profile", Type: TypeBool, Apply: ApplyLive, Help: "on = allow `agt run --exec-profile ssh` when a target is configured."},
				{Env: "AGEZT_EXEC_SSH_TARGET", Label: "SSH target", Type: TypeText, Apply: ApplyLive, Help: "Remote target in user@host form."},
				{Env: "AGEZT_EXEC_SSH_WORKDIR", Label: "SSH workdir", Type: TypeText, Apply: ApplyLive, Help: "Optional remote working directory for shell/code_exec."},
				{Env: "AGEZT_EXEC_SSH_IDENTITY", Label: "SSH identity file", Type: TypeText, Apply: ApplyLive, Help: "Optional private-key path passed to ssh -i."},
				{Env: "AGEZT_EXEC_SSH_PORT", Label: "SSH port", Type: TypeText, Apply: ApplyLive, Help: "Optional SSH port."},
				{Env: "AGEZT_EXEC_SSH_STRICT_HOST_KEY", Label: "SSH strict host key", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "yes", "no", "accept-new"}, Help: "StrictHostKeyChecking value passed to ssh. Blank leaves the local ssh default."},
				{Env: "AGEZT_EXEC_K8S", Label: "Enable Kubernetes profile", Type: TypeBool, Apply: ApplyLive, Help: "on = allow `agt run --exec-profile k8s` for shell/code_exec when a target pod is configured."},
				{Env: "AGEZT_EXEC_K8S_CONTEXT", Label: "Kubernetes context", Type: TypeText, Apply: ApplyLive, Help: "Optional kubectl --context value. Blank uses the current kubeconfig context."},
				{Env: "AGEZT_EXEC_K8S_NAMESPACE", Label: "Kubernetes namespace", Type: TypeText, Apply: ApplyLive, Help: "Optional kubectl namespace. Blank uses the current kubeconfig namespace."},
				{Env: "AGEZT_EXEC_K8S_POD", Label: "Kubernetes pod", Type: TypeText, Apply: ApplyLive, Help: "Existing pod name used for kubectl exec/cp routing."},
				{Env: "AGEZT_EXEC_K8S_CONTAINER", Label: "Kubernetes container", Type: TypeText, Apply: ApplyLive, Help: "Optional container name passed to kubectl exec -c."},
				{Env: "AGEZT_EXEC_K8S_WORKDIR", Label: "Kubernetes workdir", Type: TypeText, Apply: ApplyLive, Help: "Optional working directory inside the pod before running shell commands."},
				{Env: "AGEZT_EXEC_MODAL", Label: "Enable Modal profile", Type: TypeBool, Apply: ApplyLive, Help: "on = allow `agt run --exec-profile modal` for shell/code_exec through modal shell."},
				{Env: "AGEZT_EXEC_MODAL_REF", Label: "Modal ref", Type: TypeText, Apply: ApplyLive, Help: "Optional Modal function/class/sandbox ref passed to modal shell."},
				{Env: "AGEZT_EXEC_MODAL_IMAGE", Label: "Modal image", Type: TypeText, Apply: ApplyLive, Help: "Optional Modal image tag for modal shell when no ref is set."},
				{Env: "AGEZT_EXEC_MODAL_ENVIRONMENT", Label: "Modal environment", Type: TypeText, Apply: ApplyLive, Help: "Optional Modal environment passed as modal shell --env."},
				{Env: "AGEZT_EXEC_MODAL_ADD_PYTHON", Label: "Modal add Python", Type: TypeText, Apply: ApplyLive, Help: "Optional Python version passed as modal shell --add-python when no ref is set."},
				{Env: "AGEZT_EXEC_MODAL_WORKDIR", Label: "Modal workdir", Type: TypeText, Apply: ApplyLive, Help: "Optional directory to cd into inside the Modal shell before running commands."},
				{Env: "AGEZT_EXEC_DAYTONA", Label: "Enable Daytona profile", Type: TypeBool, Apply: ApplyLive, Help: "on = allow `agt run --exec-profile daytona` for shell/code_exec commands through daytona exec."},
				{Env: "AGEZT_EXEC_DAYTONA_SANDBOX", Label: "Daytona sandbox", Type: TypeText, Apply: ApplyLive, Help: "Existing Daytona sandbox id or name passed to daytona exec."},
				{Env: "AGEZT_EXEC_DAYTONA_WORKDIR", Label: "Daytona workdir", Type: TypeText, Apply: ApplyLive, Help: "Optional working directory passed as daytona exec --cwd."},
				{Env: "AGEZT_WARDEN_DOCKER", Label: "Enable Docker/OCI profile", Type: TypeBool, Apply: ApplyRestart, Help: "on = create a container-capable warden backend at daemon startup."},
				{Env: "AGEZT_WARDEN_DOCKER_RUNTIME", Label: "Docker/OCI runtime", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "docker", "podman"}, Help: "Container runtime CLI. Blank = docker."},
				{Env: "AGEZT_WARDEN_DOCKER_IMAGE", Label: "Docker/OCI image", Type: TypeText, Apply: ApplyRestart, Help: "Container image for shell/code_exec. Blank = python:3.12-slim."},
				{Env: "AGEZT_WARDEN_DOCKER_NETWORK", Label: "Docker/OCI network", Type: TypeText, Apply: ApplyRestart, Help: "Docker network mode. Blank = none."},
				pw("AGEZT_PEERS", "AGEZT peer mesh", "Peer specs for remote_run / remote-agezt, e.g. name=https://peer.example|token. Stored encrypted because tokens may be embedded. Restart registers or removes the remote_run tool."),
				pw("AGEZT_TENANT_PEERS", "Tenant peer mesh", "Optional per-tenant peer specs. Stored encrypted because peer tokens may be embedded. Restart to apply."),
				{Env: "AGEZT_REMOTE_EVENT_MIRROR", Label: "Remote event mirror", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "off", "metadata", "redacted"}, Help: "Opt-in remote-agezt peer event mirroring. metadata journals token-free event metadata plus artifact metadata; redacted also journals payload_redacted after local pattern redaction. Peer tokens and artifact bytes are never mirrored."},
				{Env: "AGEZT_REMOTE_ARTIFACT_BYTES", Label: "Remote artifact bytes", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "off", "allow"}, Help: "Opt-in REST artifact byte transfer from this peer via /api/v1/artifacts/{id}/bytes. Blank/off deny transfer; allow returns base64 bytes up to the daemon limit. Remote event mirroring never fetches bytes."},
			},
		},
		{
			ID: "tunnel", Name: "Tunnel / External Access",
			Help: "Reach this console from outside your home or office. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_TUNNEL", Label: "Service", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "cloudflare", "cloudflared", "ngrok", "tailscale", "tailscale-funnel", "custom"}, Help: "cloudflare gives a public address at trycloudflare.com, ngrok one at ngrok. tailscale is only for your own devices, tailscale-funnel is public. custom runs the command below. Blank = off."},
				{Env: "AGEZT_TUNNEL_TARGET", Label: "What to open up", Type: TypeText, Apply: ApplyRestart, Help: "A local address, such as http://127.0.0.1:8787. Blank = this console, or the REST API if the console is off."},
				{Env: "AGEZT_TUNNEL_CMD", Label: "Own command", Type: TypeText, Apply: ApplyRestart, Help: "Runs instead of the service above. Do not put secrets into it."},
				{Env: "AGEZT_TUNNEL_NOTES", Label: "Notes", Type: TypeText, Apply: ApplyRestart, Help: "For yourself. AGEZT does not read them."},
			},
		},
		{
			ID: "limits", Name: "Budget & Limits",
			Help: "How much one run and one minute may use. The daily spending limit is on Home. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_RATE_PER_MIN", Label: "Model calls a minute", Type: TypeNumber, Apply: ApplyRestart, Help: "How often a model may be asked in one minute. A call beyond that is refused. Blank or 0 = no limit."},
				{Env: "AGEZT_CONTEXT_BUDGET", Label: "Text sent to a model (characters)", Type: TypeNumber, Apply: ApplyRestart, Help: "How much of a conversation a model is given at once. Older parts are shortened."},
				{Env: "AGEZT_OBSERVATION_DELTAS", Label: "Send only what changed", Type: TypeBool, Apply: ApplyRestart, Help: "On = when a tool gives the same answer again, the model gets only the difference, which costs less. The journal keeps the whole answer."},
				{Env: "AGEZT_MAX_ITER", Label: "Steps in one run", Type: TypeNumber, Apply: ApplyRestart, Help: "How many rounds of tool use a run may take before it stops. Blank = 50. In Chat, Continue goes on after that."},
				{Env: "AGEZT_PARALLEL_TOOLS", Label: "Tools at the same time", Type: TypeNumber, Apply: ApplyRestart, Help: "How many tools one step may use at once. Blank = 4; 1 = one after another."},
				{Env: "AGEZT_TOOL_DISCOVERY_MAX", Label: "Tools shown to the model", Type: TypeNumber, Apply: ApplyRestart, Help: "With a number, a model sees only that many tools that seem to fit, which costs less. Blank or 0 = all."},
				{Env: "AGEZT_DISABLE_HEURISTIC_BYPASS", Label: "Always ask the model", Type: TypeBool, Apply: ApplyRestart, Help: "On = the model also answers simple questions about date and time, which AGEZT can answer alone for free."},
				{Env: "AGEZT_LLM_CACHE_TTL", Label: "Reuse the same answer for", Type: TypeText, Apply: ApplyRestart, Help: "Within this time, such as 5m, exactly the same request gets the same answer without asking the model again. Blank = off. Meant for programs: in Chat a new answer would be the old one."},
			},
		},
		{
			ID: "workboard", Name: "Workboard",
			Help: "Work that several agents share. These settings give back work that an agent took and left. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WORKBOARD_SWEEP_EVERY", Label: "Look for abandoned work every", Type: TypeText, Apply: ApplyRestart, Help: "For example 5m. Blank = only when you run `agt workboard sweep`."},
				{Env: "AGEZT_WORKBOARD_STALE_AFTER", Label: "Abandoned after", Type: TypeText, Apply: ApplyRestart, Help: "How long an agent may be silent before its work goes to another. Blank = 10m."},
			},
		},
		{
			ID: "alerts", Name: "Alert Notifications",
			Help: "Sends you a message when something goes wrong: failed runs, a used-up budget, blocked connections, everything stopped. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_ALERT_NOTIFY", Label: "Send alerts", Type: TypeBool, Apply: ApplyRestart, Help: "Needs a channel that is set up, such as Telegram or email."},
				{Env: "AGEZT_ALERT_NOTIFY_LEVEL", Label: "From which level", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "warning", "critical"}, Help: "warning (used when blank) = everything that needs a look. critical = only what is urgent."},
				{Env: "AGEZT_ALERT_NOTIFY_COOLDOWN", Label: "Same alert again after", Type: TypeText, Apply: ApplyRestart, Help: "For example 5m. Until then the same alert is not repeated."},
				{Env: "AGEZT_ALERT_NOTIFY_MAX", Label: "At most in 10 minutes", Type: TypeNumber, Apply: ApplyRestart, Help: "Alerts beyond this number are not sent."},
				{Env: "AGEZT_ALERT_NOTIFY_MUTE", Label: "Quiet hours", Type: TypeText, Apply: ApplyRestart, Help: "From and to in 24 hours, such as 0-7. Warnings are not sent then; urgent alerts still come."},
				{Env: "AGEZT_ALERT_NOTIFY_MUTE_SOURCES", Label: "Never about", Type: TypeText, Apply: ApplyRestart, Help: "Separated by commas: run, egress (blocked connections), budget, provider, kernel."},
			},
		},
		{
			ID: "security", Name: "Security & Policy",
			Help: "How much agents may do on their own. The Policy page explains it and is the easier place to change it. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_POLICY_PROFILE", Label: "Freedom", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "open", "guarded"}, Help: "guarded = agents ask before commands, code, actions on websites, installed tools and changed settings, and what you allow for good is remembered. open or blank = they may do everything."},
				{Env: "AGEZT_APPROVAL_MODE", Label: "When something needs a yes", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "allow", "deny", "prompt", "ask"}, Help: "prompt or ask = you are asked. deny = it is refused. allow = it goes ahead without asking. Blank = you are asked with Freedom on guarded, and it goes ahead otherwise."},
				{Env: "AGEZT_AUTO_APPROVE_CAPS", Label: "Allowed without asking", Type: TypeText, Apply: ApplyRestart, Help: "all = everything. off = nothing. Or name what, separated by commas. Blank = nothing with Freedom on guarded, and everything otherwise."},
				{Env: "AGEZT_TOOLFORGE_AUTO_PROMOTE", Label: "Tools that agents write", Type: TypeBool, Apply: ApplyRestart, Help: "On (used when blank): a tool that passed its tests can be used at once. Off: you switch it on."},
				{Env: "AGEZT_PROMPT_INJECTION_GUARD", Label: "Suspicious text from outside", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "warn", "on", "block", "off"}, Help: "A page or message can try to give your agent orders. warn (used when blank) = it is written down. on or block = you are asked before the agent acts on it. off = no check."},
				{Env: "AGEZT_ALLOW_ALL", Label: "Allow everything (dangerous)", Type: TypeBool, Apply: ApplyRestart, Help: "Works only as AGEZT_ALLOW_ALL=1 in the environment: On here does nothing. With it every tool may do everything, and may open pages on this computer and in your network."},
				{Env: "AGEZT_AWS_CREDENTIAL_PROCESS_ALLOWED", Label: "AWS sign-in through a program", Type: TypeBool, Apply: ApplyRestart, Help: "Works only as AGEZT_AWS_CREDENTIAL_PROCESS_ALLOWED=1 in the environment: On here does nothing. With it AGEZT runs the program that your AWS profile names under credential_process, with its own rights. Allow it only for a profile you wrote: it can name any program."},
			},
		},
		{
			ID: "files", Name: "File Browser",
			Help: "The folder that the console shows under Artifacts & Files. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_FILE_ROOT", Label: "Folder", Type: TypeText, Apply: ApplyRestart, Help: "Blank = agezt/workspace in your home folder. ~/ means your home folder. It is made when it does not exist, for your user only."},
				{Env: "AGEZT_FILE_ROOT_MAX_BYTES", Label: "Largest file to open (bytes)", Type: TypeNumber, Apply: ApplyRestart, Help: "Blank = 4 MiB."},
				{Env: "AGEZT_FILE_ROOT_MAX_ENTRIES", Label: "Files in one list", Type: TypeNumber, Apply: ApplyRestart, Help: "Longer lists are cut. Blank = 500."},
			},
		},
		{
			ID: "run-health", Name: "Run Health",
			Help: "When an agent counts as struggling because its model had to be asked again and again. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_RETRY_PRESSURE_THRESHOLD", Label: "Repeated tries", Type: TypeNumber, Apply: ApplyRestart, Help: "Struggling from this many within the time below. Blank = 3."},
				{Env: "AGEZT_RETRY_PRESSURE_WINDOW", Label: "Within", Type: TypeText, Apply: ApplyRestart, Help: "For example 6h. Blank = 24h."},
			},
		},
	}
	for i := range secs {
		secs[i].Source = SourceBuiltin
	}
	return secs
}
