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
				{Env: "AGEZT_ANTHROPIC_THINKING_BUDGET", Label: "Anthropic thinking limit", Type: TypeNumber, Apply: ApplyRestart, Help: "How many tokens an Anthropic model may spend on thinking before it answers. Claude 4.6 and later decide themselves how much, so any number just shows their thoughts. This costs extra. Blank or 0 = only models that think by themselves do."},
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
				{Env: "AGEZT_STT_MODEL", Label: "Hearing: model", Type: TypeText, Apply: ApplyRestart, Help: "Blank = whisper-1, as at OpenAI. Others: whisper-large-v3-turbo (Groq), scribe_v2 (ElevenLabs), nova-3 (Deepgram)."},
				{Env: "AGEZT_STT_KEY", Label: "Hearing: API key", Type: TypePassword, Secret: true, Apply: ApplyRestart, Help: "The key of an online service. Leave it empty for a server of your own."},
				{Env: "AGEZT_TTS_PROVIDER", Label: "Speaking: service", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "openai", "elevenlabs", "deepgram", "cartesia"}, Help: "Blank or openai = any service that works like OpenAI's, with its address below. ElevenLabs, Deepgram and Cartesia need only a key and a voice; with Deepgram the model is the voice."},
				{Env: "AGEZT_TTS_URL", Label: "Speaking: address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://api.openai.com/v1. Not needed for ElevenLabs, Deepgram and Cartesia."},
				{Env: "AGEZT_TTS_MODEL", Label: "Speaking: model", Type: TypeText, Apply: ApplyRestart, Help: "Blank = tts-1, as at OpenAI. Others: kokoro, eleven_multilingual_v2 (ElevenLabs), aura-2-thalia-en (Deepgram), sonic-3.5 (Cartesia)."},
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
			Help: "A Slack bot that writes to your channels, and that you can write to. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_SLACK_TOKEN", "Bot token", "Starts with xoxb-."),
				pw("AGEZT_SLACK_SIGNING_SECRET", "Signing secret", "From the app's Basic Information page. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_SLACK_CHANNELS", Label: "Allowed channels", Type: TypeCSV, Apply: ApplyRestart, Help: "IDs of the channels (C…) where the agent writes and takes orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_SLACK_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Member IDs (U…) that may answer approval requests, in a direct message with the app, by writing yes or no with the request's code. Blank = nobody. Needs the address for incoming messages and the message.im event."},
				{Env: "AGEZT_SLACK_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Slack, such as 127.0.0.1:9001. Slack must be able to reach it from outside, at /slack/events. Blank = it only sends."},
			},
		},
		{
			ID: "discord", Name: "Discord",
			Help: "A Discord bot that writes to your channels and answers commands. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_DISCORD_TOKEN", "Bot token", "From the Bot page of your application."),
				{Env: "AGEZT_DISCORD_APP_ID", Label: "App ID", Type: TypeText, Apply: ApplyRestart, Help: "From the General Information page of your application."},
				pw("AGEZT_DISCORD_PUBLIC_KEY", "Public key", "From the General Information page. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_DISCORD_CHANNELS", Label: "Allowed channels", Type: TypeCSV, Apply: ApplyRestart, Help: "IDs of the channels where the agent writes and takes orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_DISCORD_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs that may answer approval requests, with buttons in a direct message from the bot. Blank = nobody. Needs the address for incoming messages and the public key."},
				{Env: "AGEZT_DISCORD_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Discord, such as 127.0.0.1:9001. Discord must be able to reach it from outside, at /discord/interactions. Blank = it only sends."},
			},
		},
		{
			ID: "whatsapp", Name: "WhatsApp",
			Help: "WhatsApp through Meta's own service. It needs a Meta business account; WhatsApp (Gateway) is easier. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_WHATSAPP_ACCESS_TOKEN", "Access token", "From the API setup page of your Meta app."),
				pw("AGEZT_WHATSAPP_APP_SECRET", "App secret", "From the settings of your Meta app. It proves that a message really comes from Meta."),
				{Env: "AGEZT_WHATSAPP_PHONE_NUMBER_ID", Label: "Phone number ID", Type: TypeText, Apply: ApplyRestart, Help: "The ID of the number the agent writes from. It is on the API setup page."},
				{Env: "AGEZT_WHATSAPP_NUMBERS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart, Help: "Who gets messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_WHATSAPP_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Numbers from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_WHATSAPP_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Meta, such as 127.0.0.1:9001. Meta must be able to reach it from outside. Blank = it only sends."},
				pw("AGEZT_WHATSAPP_VERIFY_TOKEN", "Verify token", "Any words you choose. Type the same ones at Meta when you enter the address there."),
			},
		},
		{
			ID: "matrix", Name: "Matrix",
			Help: "A Matrix account that writes to your rooms and that you can write to. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_MATRIX_HOMESERVER", Label: "Homeserver address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://matrix.org."},
				pw("AGEZT_MATRIX_TOKEN", "Access token", "Of the account the agent writes from."),
				{Env: "AGEZT_MATRIX_ROOMS", Label: "Allowed rooms", Type: TypeCSV, Apply: ApplyRestart, Help: "IDs of the rooms (!…) where the agent writes and takes orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_MATRIX_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs (@you:server) that may answer approval requests, by writing yes or no with the request's code in a room the bot invites them to. Blank = nobody. Does not work where the homeserver encrypts every new room."},
			},
		},
		{
			ID: "sms", Name: "SMS (Twilio)",
			Help: "Text messages through Twilio. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_SMS_ACCOUNT_SID", Label: "Account SID", Type: TypeText, Apply: ApplyRestart, Help: "From the first page of the Twilio console."},
				pw("AGEZT_SMS_AUTH_TOKEN", "Auth token", "From the first page of the Twilio console."),
				{Env: "AGEZT_SMS_FROM", Label: "From number", Type: TypeText, Apply: ApplyRestart, Help: "Your Twilio number, such as +15551234567."},
				{Env: "AGEZT_SMS_NUMBERS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart, Help: "Who gets messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_SMS_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Twilio, such as 127.0.0.1:9001. Twilio must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_SMS_PUBLIC_URL", Label: "Public address (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Exactly the address you gave Twilio for incoming messages, such as https://bot.example.com/sms. Needed behind a proxy or tunnel that changes the address: Twilio signs it."},
			},
		},
		{
			ID: "signal", Name: "Signal",
			Help: "Signal through a signal-cli server that you run. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_SIGNAL_API_URL", Label: "Address of signal-cli", Type: TypeText, Apply: ApplyRestart, Help: "For example http://localhost:8080."},
				{Env: "AGEZT_SIGNAL_NUMBER", Label: "Registered number", Type: TypeText, Apply: ApplyRestart, Help: "The number that signal-cli is registered with."},
				{Env: "AGEZT_SIGNAL_RECIPIENTS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart, Help: "Who gets messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_SIGNAL_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Numbers from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				pw("AGEZT_SIGNAL_TOKEN", "API token (optional)", "Only if your signal-cli server asks for one."),
			},
		},
		{
			ID: "teams", Name: "Microsoft Teams",
			Help: "Sends messages to Microsoft Teams. You cannot write back from there. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_TEAMS_WEBHOOKS", Label: "Webhook addresses", Type: TypeCSV, Apply: ApplyRestart, Help: "The address of an Incoming Webhook of your Teams channel. For several, give each a name: general=https://…, alerts=https://…"},
			},
		},
		{
			ID: "homeassistant", Name: "Home Assistant",
			Help: "Sends notifications through Home Assistant. You cannot write back from there. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_HOMEASSISTANT_URL", Label: "Address", Type: TypeText, Apply: ApplyRestart, Help: "For example http://homeassistant.local:8123."},
				pw("AGEZT_HOMEASSISTANT_TOKEN", "Long-lived access token", "Made on your profile page in Home Assistant."),
				{Env: "AGEZT_HOMEASSISTANT_SERVICES", Label: "Notify services", Type: TypeCSV, Apply: ApplyRestart, Help: "Which notify services get the messages, such as mobile_app_phone, separated by commas. Blank = none."},
			},
		},
		{
			ID: "webhook", Name: "Generic Webhook",
			Help: "Connects a program of your own: AGEZT and it send each other signed messages. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WEBHOOK_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages, such as 127.0.0.1:9001. Blank = it only sends."},
				pw("AGEZT_WEBHOOK_SECRET", "Shared secret", "Both sides sign with it. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_WEBHOOK_CHANNELS", Label: "Allowed channels", Type: TypeCSV, Apply: ApplyRestart, Help: "Names your program uses for its conversations, separated by commas. Blank = nobody."},
				{Env: "AGEZT_WEBHOOK_OUTBOUND_URL", Label: "Address of your program (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT sends its messages. Blank = it sends none."},
			},
		},
		{
			ID: "ntfy", Name: "ntfy",
			Help: "Sends push notifications through ntfy.sh or an ntfy server of your own. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_NTFY_TOPIC", Label: "Topic", Type: TypeText, Apply: ApplyRestart, Help: "The topic your phone follows. On ntfy.sh anybody who knows the name can read it, so choose one that is hard to guess."},
				{Env: "AGEZT_NTFY_SERVER", Label: "Server address (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Blank = https://ntfy.sh."},
				pw("AGEZT_NTFY_TOKEN", "Access token (optional)", "Only for a protected topic."),
			},
		},
		{
			ID: "pushover", Name: "Pushover",
			Help: "Sends push notifications through Pushover. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_PUSHOVER_TOKEN", "Application token", "From your Pushover app."),
				{Env: "AGEZT_PUSHOVER_USER", Label: "User / group key", Type: TypeText, Apply: ApplyRestart, Help: "From the first page of pushover.net after you sign in."},
			},
		},
		{
			ID: "gotify", Name: "Gotify",
			Help: "Sends push notifications through your own Gotify server. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_GOTIFY_SERVER", Label: "Server address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://gotify.example.com."},
				pw("AGEZT_GOTIFY_TOKEN", "App token", "Made on the Apps page of Gotify."),
			},
		},
		{
			ID: "pushbullet", Name: "Pushbullet",
			Help: "Sends push notifications through Pushbullet. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_PUSHBULLET_TOKEN", "Access token", "From your account settings at Pushbullet."),
			},
		},
		{
			ID: "googlechat", Name: "Google Chat",
			Help: "Sends messages to a Google Chat space. With an address for incoming messages you can also write to the agent. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_GOOGLECHAT_WEBHOOK", "Webhook address", "From the space's Apps & integrations page. The agent's messages and answers go there."),
				{Env: "AGEZT_GOOGLECHAT_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Google, such as 127.0.0.1:9001. Google must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_GOOGLECHAT_USERS", Label: "Allowed senders", Type: TypeCSV, Apply: ApplyRestart, Help: "Email addresses of those who may give the agent orders, separated by commas. Blank = nobody."},
				pw("AGEZT_GOOGLECHAT_TOKEN", "Verify token", "Needed for incoming messages: without it they are all refused. Choose any words and add them to the address you give Google: ?token=…"),
				{Env: "AGEZT_GOOGLECHAT_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /googlechat."},
			},
		},
		{
			ID: "mattermost", Name: "Mattermost",
			Help: "Sends messages to a Mattermost channel. With an address for incoming messages you can also write to the agent. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_MATTERMOST_WEBHOOK", "Webhook address", "Of an incoming webhook in Mattermost. The agent's messages and answers go there."),
				{Env: "AGEZT_MATTERMOST_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Mattermost, such as 127.0.0.1:9001. Mattermost must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_MATTERMOST_USERS", Label: "Allowed usernames", Type: TypeCSV, Apply: ApplyRestart, Help: "Who may give the agent orders, separated by commas. Blank = nobody."},
				pw("AGEZT_MATTERMOST_TOKEN", "Token of the outgoing webhook", "Mattermost shows it when you make an outgoing webhook. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_MATTERMOST_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /mattermost."},
			},
		},
		{
			ID: "rocketchat", Name: "Rocket.Chat",
			Help: "Sends messages to a Rocket.Chat channel. You cannot write back from there. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_ROCKETCHAT_WEBHOOK", "Webhook address", "Of an incoming integration in Rocket.Chat."),
			},
		},
		{
			ID: "mastodon", Name: "Mastodon",
			Help: "Posts on Mastodon. With allowed accounts it also answers when they mention it. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_MASTODON_SERVER", Label: "Server address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://mastodon.social."},
				pw("AGEZT_MASTODON_TOKEN", "Access token", "It needs the right write:statuses, and read:notifications to be able to answer."),
				{Env: "AGEZT_MASTODON_USERS", Label: "Allowed accounts", Type: TypeCSV, Apply: ApplyRestart, Help: "Accounts that may give the agent orders by mentioning it, such as alice@example.social, separated by commas. Blank = it only posts."},
				{Env: "AGEZT_MASTODON_POLL", Label: "Look for messages every (seconds)", Type: TypeText, Apply: ApplyRestart, Help: "Blank = 60."},
			},
		},
		{
			ID: "line", Name: "LINE",
			Help: "Sends messages through LINE. With the channel secret and an address for incoming messages you can also write to the agent. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_LINE_TOKEN", "Channel access token", "From the LINE Developers console."),
				{Env: "AGEZT_LINE_TO", Label: "Who gets messages", Type: TypeText, Apply: ApplyRestart, Help: "The ID of a user, group or room. Needed as long as there is no channel secret."},
				pw("AGEZT_LINE_SECRET", "Channel secret", "From the LINE Developers console. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_LINE_USERS", Label: "Allowed user IDs", Type: TypeCSV, Apply: ApplyRestart, Help: "Who may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_LINE_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_LINE_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from LINE, such as 127.0.0.1:9001. LINE must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_LINE_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /line."},
			},
		},
		{
			ID: "zulip", Name: "Zulip",
			Help: "Sends messages to a Zulip stream. You cannot write back from there. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_ZULIP_SERVER", Label: "Server address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://yourorg.zulipchat.com."},
				{Env: "AGEZT_ZULIP_EMAIL", Label: "Bot email", Type: TypeText, Apply: ApplyRestart, Help: "Zulip shows it with the bot's API key."},
				pw("AGEZT_ZULIP_APIKEY", "Bot API key", "From your bots in Zulip's settings."),
				{Env: "AGEZT_ZULIP_STREAM", Label: "Stream", Type: TypeText, Apply: ApplyRestart, Help: "The name of the stream the messages go to."},
				{Env: "AGEZT_ZULIP_TOPIC", Label: "Topic (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Blank = agezt."},
			},
		},
		{
			ID: "feishu", Name: "Feishu / Lark",
			Help: "Sends messages to Feishu or Lark. With an app of your own and an address for incoming messages you can also write to the agent. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_FEISHU_WEBHOOK", "Bot webhook address", "Of a custom bot in a group. Used until both the app and the address for incoming messages are set; from then on the app sends."),
				{Env: "AGEZT_FEISHU_APP_ID", Label: "App ID", Type: TypeText, Apply: ApplyRestart, Help: "Of your own app. Needed to write to the agent."},
				pw("AGEZT_FEISHU_APP_SECRET", "App secret", "Of the same app. The agent needs it to answer."),
				pw("AGEZT_FEISHU_VERIFY_TOKEN", "Verification token", "From the app's event settings, where you also turn on im.message.receive_v1. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_FEISHU_CHAT", Label: "Chat for news", Type: TypeText, Apply: ApplyRestart, Help: "The ID of the chat that gets what the agent writes on its own."},
				{Env: "AGEZT_FEISHU_USERS", Label: "Allowed users", Type: TypeCSV, Apply: ApplyRestart, Help: "Their open_id, separated by commas. Blank = nobody."},
				{Env: "AGEZT_FEISHU_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Feishu, such as 127.0.0.1:9001. Feishu must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_FEISHU_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /feishu."},
			},
		},
		{
			ID: "dingtalk", Name: "DingTalk",
			Help: "Sends messages to a DingTalk group. With an address for incoming messages you can also write to the agent. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_DINGTALK_WEBHOOK", "Robot webhook address", "Of a custom robot in the group."),
				pw("AGEZT_DINGTALK_SECRET", "Robot secret", "Of the robot that sends you the group's messages. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_DINGTALK_USERS", Label: "Allowed senders", Type: TypeCSV, Apply: ApplyRestart, Help: "Staff IDs or names of those who may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_DINGTALK_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from DingTalk, such as 127.0.0.1:9001. DingTalk must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_DINGTALK_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /dingtalk."},
			},
		},
		{
			ID: "wecom", Name: "WeChat Work (WeCom)",
			Help: "Sends messages to a WeCom group. With an app of your own and an address for incoming messages you can also write to the agent. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_WECOM_WEBHOOK", "Robot webhook address", "Of a group robot. Used until both the company ID and the address for incoming messages are set; from then on the app sends."),
				{Env: "AGEZT_WECOM_CORP_ID", Label: "Company ID", Type: TypeText, Apply: ApplyRestart, Help: "Needed to write to the agent."},
				pw("AGEZT_WECOM_CORP_SECRET", "App secret", "Of your own app. The agent needs it to answer."),
				{Env: "AGEZT_WECOM_AGENT_ID", Label: "Agent ID", Type: TypeText, Apply: ApplyRestart, Help: "The number of the same app, called AgentId there."},
				pw("AGEZT_WECOM_TOKEN", "Token", "From the app's page for receiving messages. Needed for incoming messages: without it they are all refused."),
				pw("AGEZT_WECOM_AES_KEY", "Encoding key", "EncodingAESKey on the same page: 43 characters that open the messages."),
				{Env: "AGEZT_WECOM_USERS", Label: "Allowed user IDs", Type: TypeCSV, Apply: ApplyRestart, Help: "Who gets messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_WECOM_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "User IDs from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_WECOM_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from WeCom, such as 127.0.0.1:9001. WeCom must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_WECOM_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /wecom."},
			},
		},
		{
			ID: "qq", Name: "QQ",
			Help: "QQ through a OneBot program that you run, such as NapCat or Lagrange. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_QQ_GATEWAY", Label: "Gateway address", Type: TypeText, Apply: ApplyRestart, Help: "For example http://localhost:5700."},
				{Env: "AGEZT_QQ_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from the gateway, such as 127.0.0.1:9001. The gateway must be able to reach it."},
				pw("AGEZT_QQ_SECRET", "Webhook secret", "Needed for incoming messages: without it they are all refused. Type the same one in the gateway."),
				{Env: "AGEZT_QQ_USERS", Label: "Allowed users", Type: TypeCSV, Apply: ApplyRestart, Help: "Account numbers of those who get messages and may give the agent orders, separated by commas. Blank = nobody."},
				pw("AGEZT_QQ_TOKEN", "Access token (optional)", "Only if the gateway asks for one."),
				{Env: "AGEZT_QQ_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /qq."},
			},
		},
		{
			ID: "wechat", Name: "WeChat",
			Help: "A personal WeChat account through a program that you run and that speaks OneBot. WeChat has no official way for this. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WECHAT_GATEWAY", Label: "Gateway address", Type: TypeText, Apply: ApplyRestart, Help: "For example http://localhost:5700."},
				{Env: "AGEZT_WECHAT_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from the gateway, such as 127.0.0.1:9001. The gateway must be able to reach it."},
				pw("AGEZT_WECHAT_SECRET", "Webhook secret", "Needed for incoming messages: without it they are all refused. Type the same one in the gateway."),
				{Env: "AGEZT_WECHAT_USERS", Label: "Allowed users", Type: TypeCSV, Apply: ApplyRestart, Help: "Account numbers of those who get messages and may give the agent orders, separated by commas. Blank = nobody."},
				pw("AGEZT_WECHAT_TOKEN", "Access token (optional)", "Only if the gateway asks for one."),
				{Env: "AGEZT_WECHAT_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /wechat."},
			},
		},
		{
			ID: "zalo", Name: "Zalo",
			Help: "A Zalo Official Account that you can write to. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_ZALO_TOKEN", "Access token", "Of your Official Account, from Zalo for Developers."),
				{Env: "AGEZT_ZALO_ADDR", Label: "Address for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Zalo, such as 127.0.0.1:9001. Zalo must be able to reach it from outside."},
				{Env: "AGEZT_ZALO_APP_ID", Label: "App ID", Type: TypeText, Apply: ApplyRestart, Help: "Of your app at Zalo for Developers. It is part of the signature of incoming messages."},
				pw("AGEZT_ZALO_SECRET", "Secret key", "Of the Official Account. Needed for incoming messages: without it they are all refused."),
				{Env: "AGEZT_ZALO_USERS", Label: "Allowed users", Type: TypeCSV, Apply: ApplyRestart, Help: "IDs of those who get messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_ZALO_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /zalo."},
			},
		},
		{
			ID: "synology", Name: "Synology Chat",
			Help: "Sends messages to Synology Chat. You cannot write back from there. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_SYNOLOGY_WEBHOOK", "Webhook address", "Of an incoming webhook under Integration in Synology Chat."),
			},
		},
		{
			ID: "nostr", Name: "Nostr",
			Help: "Answers mentions and private messages on Nostr from the people you allow. Restart to apply.",
			Fields: []Field{
				pw("AGEZT_NOSTR_PRIVKEY", "Secret key", "The agent's own key: nsec1… or 64 characters."),
				{Env: "AGEZT_NOSTR_RELAYS", Label: "Relays", Type: TypeCSV, Apply: ApplyRestart, Help: "Addresses that start with wss://, separated by commas."},
				{Env: "AGEZT_NOSTR_AUTHORS", Label: "Allowed authors", Type: TypeCSV, Apply: ApplyRestart, Help: "Public keys (npub1… or 64 characters) of those who may give the agent orders, separated by commas. Blank = nobody."},
			},
		},
		{
			ID: "nextcloudtalk", Name: "Nextcloud Talk",
			Help: "A bot in Nextcloud Talk that you can write to. An administrator adds it on the server with occ talk:bot:install. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_NEXTCLOUDTALK_URL", Label: "Nextcloud address", Type: TypeText, Apply: ApplyRestart, Help: "For example https://cloud.example.com."},
				pw("AGEZT_NEXTCLOUDTALK_SECRET", "Bot secret", "The same one that was typed when the bot was added."),
				{Env: "AGEZT_NEXTCLOUDTALK_TOKENS", Label: "Allowed conversations", Type: TypeCSV, Apply: ApplyRestart, Help: "The last part of a conversation's address, after /call/. The agent writes and takes orders there. Separated by commas. Blank = none."},
				{Env: "AGEZT_NEXTCLOUDTALK_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from Nextcloud, such as 127.0.0.1:9001. Nextcloud must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_NEXTCLOUDTALK_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /nextcloudtalk."},
			},
		},
		{
			ID: "whatsappgw", Name: "WhatsApp (Gateway)",
			Help: "WhatsApp through a WAHA or Evolution server that you run. You link it by scanning a QR code; no Meta business account is needed. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_WHATSAPPGW_URL", Label: "Gateway address", Type: TypeText, Apply: ApplyRestart, Help: "For example http://localhost:3000 for WAHA, or the address of your Evolution server."},
				{Env: "AGEZT_WHATSAPPGW_BACKEND", Label: "Kind of gateway", Type: TypeText, Apply: ApplyRestart, Help: "waha (used when blank) or evolution."},
				{Env: "AGEZT_WHATSAPPGW_SESSION", Label: "Session name", Type: TypeText, Apply: ApplyRestart, Help: "Called instance at Evolution. Blank = default."},
				pw("AGEZT_WHATSAPPGW_KEY", "API key", "The key you set on the gateway, if any."),
				{Env: "AGEZT_WHATSAPPGW_NUMBERS", Label: "Allowed numbers", Type: TypeCSV, Apply: ApplyRestart, Help: "Who gets messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_WHATSAPPGW_APPROVERS", Label: "Approvers", Type: TypeCSV, Apply: ApplyRestart, Help: "Numbers from the list above that may answer approval requests, by writing yes or no with the request's code. Blank = the only one in the list; with several, nobody."},
				{Env: "AGEZT_WHATSAPPGW_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from the gateway, such as 127.0.0.1:9001. The gateway must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_WHATSAPPGW_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /whatsappgw."},
				pw("AGEZT_WHATSAPPGW_SECRET", "Webhook secret", "Needed for incoming messages: without it they are all refused. The gateway must send it in the header X-Webhook-Secret."),
			},
		},
		{
			ID: "imessage", Name: "iMessage",
			Help: "iMessage through BlueBubbles, a program that runs on a Mac of yours (bluebubbles.app). Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_IMESSAGE_URL", Label: "BlueBubbles address", Type: TypeText, Apply: ApplyRestart, Help: "For example http://localhost:1234."},
				pw("AGEZT_IMESSAGE_PASSWORD", "Server password", "The password of the BlueBubbles server."),
				{Env: "AGEZT_IMESSAGE_METHOD", Label: "Send method", Type: TypeText, Apply: ApplyRestart, Help: "private-api (used when blank) or apple-script."},
				{Env: "AGEZT_IMESSAGE_ADDRESSES", Label: "Allowed addresses", Type: TypeCSV, Apply: ApplyRestart, Help: "Phone numbers or email addresses that get messages and may give the agent orders, separated by commas. Blank = nobody."},
				{Env: "AGEZT_IMESSAGE_ADDR", Label: "Address for incoming messages (optional)", Type: TypeText, Apply: ApplyRestart, Help: "Where AGEZT waits for messages from BlueBubbles, such as 127.0.0.1:9001. BlueBubbles must be able to reach it from outside. Blank = it only sends."},
				{Env: "AGEZT_IMESSAGE_PATH", Label: "Path for incoming messages", Type: TypeText, Apply: ApplyRestart, Help: "The part of the address after the host. Blank = /imessage."},
				pw("AGEZT_IMESSAGE_SECRET", "Webhook secret", "Needed for incoming messages: without it they are all refused. BlueBubbles must send it in the header X-Webhook-Secret."),
			},
		},
		{
			ID: "irc", Name: "IRC",
			Help: "Joins channels on an IRC server and answers there. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_IRC_SERVER", Label: "Server", Type: TypeText, Apply: ApplyRestart, Help: "With its port, such as irc.libera.chat:6697."},
				{Env: "AGEZT_IRC_NICK", Label: "Name", Type: TypeText, Apply: ApplyRestart, Help: "The name the agent has there."},
				{Env: "AGEZT_IRC_CHANNELS", Label: "Channels", Type: TypeCSV, Apply: ApplyRestart, Help: "Channels to join, such as #agezt, separated by commas. Everybody in them may give the agent orders."},
				pw("AGEZT_IRC_PASSWORD", "Server password", "Only if the server asks for one."),
				{Env: "AGEZT_IRC_TLS", Label: "Always encrypt", Type: TypeText, Apply: ApplyRestart, Help: "true = also encrypt on a port other than 6697. On 6697 it always does."},
				{Env: "AGEZT_IRC_ALLOWLIST", Label: "Also allowed", Type: TypeCSV, Apply: ApplyRestart, Help: "Names of people who may give orders in a private message, separated by commas."},
			},
		},
		{
			ID: "twitch", Name: "Twitch",
			Help: "Reads your Twitch chat and answers there. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_TWITCH_USERNAME", Label: "Bot username", Type: TypeText, Apply: ApplyRestart, Help: "The login name of the account the agent writes from."},
				pw("AGEZT_TWITCH_TOKEN", "OAuth token", "The chat token of that account."),
				{Env: "AGEZT_TWITCH_CHANNELS", Label: "Channels", Type: TypeCSV, Apply: ApplyRestart, Help: "Channels to join, in small letters, separated by commas. Everybody in them may give the agent orders."},
				{Env: "AGEZT_TWITCH_ALLOWLIST", Label: "Also allowed", Type: TypeCSV, Apply: ApplyRestart, Help: "Other names or channels that may give orders, separated by commas."},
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
			Help: "Lets agents use a real browser: open pages, press buttons and fill in forms. Uses the Chrome, Edge or Chromium that is installed on this computer, in a window of its own that is not shown. Restart to apply.",
			Fields: []Field{
				{Env: "AGEZT_BROWSER_ACTIONS", Label: "Let agents use a browser", Type: TypeBool, Apply: ApplyRestart, Help: "On = agents get the tool browser.action, under the same rules as every other tool."},
				{Env: "AGEZT_BROWSER_PATH", Label: "Browser program", Type: TypeText, Apply: ApplyRestart, Help: "The path of the browser to use. Blank = the first one found: Chrome, Edge, Chromium, Brave."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOWED_HOSTS", Label: "Sites it may open", Type: TypeCSV, Apply: ApplyRestart, Help: "Separated by commas. Blank = every public site. Addresses in your own network stay blocked."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_ALL", Label: "Ignore the list of sites", Type: TypeBool, Apply: ApplyRestart, Help: "On = every public site, whatever the list says. Addresses in your own network stay blocked."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_LOOPBACK", Label: "Pages on this computer", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may open 127.0.0.1 and ::1."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_PRIVATE", Label: "Pages in your network", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may open private addresses, such as your router. The address where clouds keep a machine's secrets stays blocked."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_USER_PROFILE", Label: "Use a signed-in browser", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may use the browser folder below, with everything you are signed in to there."},
				{Env: "AGEZT_BROWSER_ACTION_USER_DATA_DIR", Label: "Folder of that browser", Type: TypeText, Apply: ApplyRestart, Help: "The Chromium user data folder. Agents cannot choose another."},
				{Env: "AGEZT_BROWSER_ACTION_ALLOW_REMOTE_CDP", Label: "Use a browser that already runs", Type: TypeBool, Apply: ApplyRestart, Help: "On = it may drive the browser at the address below."},
				{Env: "AGEZT_BROWSER_ACTION_REMOTE_CDP_URL", Label: "Address of that browser", Type: TypeText, Apply: ApplyRestart, Help: "Its DevTools address, such as http://127.0.0.1:9222. Agents cannot choose another."},
				{Env: "AGEZT_BROWSER_ACTION_SESSION_DIR", Label: "Folder for its sessions", Type: TypeText, Apply: ApplyRestart, Help: "Where cookies and sign-ins of the agents' own browser are kept. Blank = browser-sessions in AGEZT's folder."},
				{Env: "AGEZT_BROWSER_ACTION_DRIVER", Label: "Playwright driver", Type: TypeText, Apply: ApplyRestart, Help: "To use Playwright instead: the path of browse.mjs from the skill browser-use. Needs Node and Playwright. Blank = the installed browser."},
				{Env: "AGEZT_BROWSER_ACTION_NODE", Label: "Node program for that driver", Type: TypeText, Apply: ApplyRestart, Help: "Blank = node."},
			},
		},
		{
			ID: "execution-profiles", Name: "Execution Profiles",
			Help: "Where an agent's commands and code may run: on this computer, in a container or on another machine. The settings for containers and for other AGEZT computers need a restart, the rest works at once.",
			Fields: []Field{
				{Env: "AGEZT_EXEC_PROFILE_ALLOW", Label: "Allowed places", Type: TypeCSV, Apply: ApplyLive, Help: "Where a run may work, separated by commas: local (this computer), warden (shielded), docker, ssh, k8s, modal, daytona, remote-agezt or all. Blank = everywhere that is set up."},
				{Env: "AGEZT_EXEC_PROFILE_DENY", Label: "Forbidden places", Type: TypeCSV, Apply: ApplyLive, Help: "Where no run may work, with the same names. This wins over the list above."},
				{Env: "AGEZT_EXEC_ENV_LOCAL", Label: "Variables passed on: this computer", Type: TypeCSV, Apply: ApplyLive, Help: "Names of environment variables that programs on this computer may see, separated by commas. Names that look like a secret are left out here."},
				{Env: "AGEZT_EXEC_ENV_WARDEN", Label: "Variables passed on: shielded", Type: TypeCSV, Apply: ApplyLive, Help: "Names of environment variables that programs in the shielded place on this computer may see, separated by commas. Names that look like a secret are left out here."},
				{Env: "AGEZT_EXEC_ENV_DOCKER", Label: "Variables passed on: container", Type: TypeCSV, Apply: ApplyLive, Help: "Names of environment variables that programs in a container may see, separated by commas. Names that look like a secret are left out here."},
				{Env: "AGEZT_EXEC_SECRET_ENV_LOCAL", Label: "Secret variables passed on: this computer", Type: TypeCSV, Apply: ApplyLive, Help: "The same for names that look like a secret, such as GITHUB_TOKEN. AGEZT's own (AGEZT_…) are never passed on."},
				{Env: "AGEZT_EXEC_SECRET_ENV_WARDEN", Label: "Secret variables passed on: shielded", Type: TypeCSV, Apply: ApplyLive, Help: "The same for names that look like a secret, such as GITHUB_TOKEN. AGEZT's own (AGEZT_…) are never passed on."},
				{Env: "AGEZT_EXEC_SECRET_ENV_DOCKER", Label: "Secret variables passed on: container", Type: TypeCSV, Apply: ApplyLive, Help: "The same for names that look like a secret, such as GITHUB_TOKEN. AGEZT's own (AGEZT_…) are never passed on."},
				{Env: "AGEZT_EXEC_SECRET_FILES_LOCAL", Label: "Secrets as files: this computer", Type: TypeCSV, Apply: ApplyLive, Help: "Names of stored keys that programs on this computer get as a temporary file, separated by commas. NAME:file.txt chooses the file's name. Its path is in SECRET_FILE_NAME. AGEZT's own are never passed on."},
				{Env: "AGEZT_EXEC_SECRET_FILES_WARDEN", Label: "Secrets as files: shielded", Type: TypeCSV, Apply: ApplyLive, Help: "Names of stored keys that programs in the shielded place on this computer get as a temporary file, separated by commas. NAME:file.txt chooses the file's name. Its path is in SECRET_FILE_NAME. AGEZT's own are never passed on."},
				{Env: "AGEZT_EXEC_SECRET_FILES_DOCKER", Label: "Secrets as files: container", Type: TypeCSV, Apply: ApplyLive, Help: "Names of stored keys that programs in a container get as a temporary file, separated by commas. NAME:file.txt chooses the file's name. Its path is in SECRET_FILE_NAME. AGEZT's own are never passed on."},
				{Env: "AGEZT_EXEC_REMOTE_SECRET_POLICY", Label: "Secrets for other computers", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "deny", "metadata"}, Help: "Blank or deny = other computers learn nothing about your secrets. metadata = they see the names, never the values."},
				{Env: "AGEZT_EXEC_SSH", Label: "Use another computer (SSH)", Type: TypeBool, Apply: ApplyLive, Help: "On = work may run on the computer below."},
				{Env: "AGEZT_EXEC_SSH_TARGET", Label: "SSH: computer", Type: TypeText, Apply: ApplyLive, Help: "As user@host."},
				{Env: "AGEZT_EXEC_SSH_WORKDIR", Label: "SSH: folder", Type: TypeText, Apply: ApplyLive, Help: "Where commands start there. Blank = the user's own folder."},
				{Env: "AGEZT_EXEC_SSH_IDENTITY", Label: "SSH: key file", Type: TypeText, Apply: ApplyLive, Help: "The path of a private key on this computer. Blank = as ssh is set up."},
				{Env: "AGEZT_EXEC_SSH_PORT", Label: "SSH: port", Type: TypeText, Apply: ApplyLive, Help: "Blank = as ssh is set up, normally 22."},
				{Env: "AGEZT_EXEC_SSH_STRICT_HOST_KEY", Label: "SSH: unknown computers", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "yes", "no", "accept-new"}, Help: "yes = refuse them. accept-new = accept them once and notice a later change. no = accept anything. Blank = as ssh is set up."},
				{Env: "AGEZT_EXEC_K8S", Label: "Use Kubernetes", Type: TypeBool, Apply: ApplyLive, Help: "On = work may run in the pod below."},
				{Env: "AGEZT_EXEC_K8S_CONTEXT", Label: "Kubernetes: context", Type: TypeText, Apply: ApplyLive, Help: "Blank = the one kubectl uses now."},
				{Env: "AGEZT_EXEC_K8S_NAMESPACE", Label: "Kubernetes: namespace", Type: TypeText, Apply: ApplyLive, Help: "Blank = the one kubectl uses now."},
				{Env: "AGEZT_EXEC_K8S_POD", Label: "Kubernetes: pod", Type: TypeText, Apply: ApplyLive, Help: "The name of a pod that is already running."},
				{Env: "AGEZT_EXEC_K8S_CONTAINER", Label: "Kubernetes: container", Type: TypeText, Apply: ApplyLive, Help: "Only if the pod has several."},
				{Env: "AGEZT_EXEC_K8S_WORKDIR", Label: "Kubernetes: folder", Type: TypeText, Apply: ApplyLive, Help: "Where commands start in the pod."},
				{Env: "AGEZT_EXEC_MODAL", Label: "Use Modal", Type: TypeBool, Apply: ApplyLive, Help: "On = work may run at Modal, a cloud service. Needs the program modal on this computer."},
				{Env: "AGEZT_EXEC_MODAL_REF", Label: "Modal: function or sandbox", Type: TypeText, Apply: ApplyLive, Help: "Which of yours to use. Blank = a new one from the image below."},
				{Env: "AGEZT_EXEC_MODAL_IMAGE", Label: "Modal: image", Type: TypeText, Apply: ApplyLive, Help: "Used when nothing is chosen above."},
				{Env: "AGEZT_EXEC_MODAL_ENVIRONMENT", Label: "Modal: environment", Type: TypeText, Apply: ApplyLive, Help: "Blank = the one modal uses now."},
				{Env: "AGEZT_EXEC_MODAL_ADD_PYTHON", Label: "Modal: Python version", Type: TypeText, Apply: ApplyLive, Help: "Adds this version to the image, such as 3.12."},
				{Env: "AGEZT_EXEC_MODAL_WORKDIR", Label: "Modal: folder", Type: TypeText, Apply: ApplyLive, Help: "Where commands start there."},
				{Env: "AGEZT_EXEC_DAYTONA", Label: "Use Daytona", Type: TypeBool, Apply: ApplyLive, Help: "On = work may run in the Daytona sandbox below. Needs the program daytona on this computer."},
				{Env: "AGEZT_EXEC_DAYTONA_SANDBOX", Label: "Daytona: sandbox", Type: TypeText, Apply: ApplyLive, Help: "The name or ID of one that exists."},
				{Env: "AGEZT_EXEC_DAYTONA_WORKDIR", Label: "Daytona: folder", Type: TypeText, Apply: ApplyLive, Help: "Where commands start there."},
				{Env: "AGEZT_WARDEN_DOCKER", Label: "Use containers", Type: TypeBool, Apply: ApplyRestart, Help: "On = work may run in Docker or Podman. Needs one of them on this computer."},
				{Env: "AGEZT_WARDEN_DOCKER_RUNTIME", Label: "Containers: program", Type: TypeSelect, Apply: ApplyRestart, Options: []string{"", "docker", "podman"}, Help: "Blank = docker."},
				{Env: "AGEZT_WARDEN_DOCKER_IMAGE", Label: "Containers: image", Type: TypeText, Apply: ApplyRestart, Help: "Blank = python:3.12-slim."},
				{Env: "AGEZT_WARDEN_DOCKER_NETWORK", Label: "Containers: network", Type: TypeText, Apply: ApplyRestart, Help: "The network mode of Docker, such as bridge. Blank = none: no network inside."},
				pw("AGEZT_PEERS", "Other AGEZT computers", "Work can be handed to them. Write name=https://other.example|token, separated by commas. Kept encrypted. Restart to apply."),
				pw("AGEZT_TENANT_PEERS", "Other AGEZT computers per workspace", "Other lists for single workspaces, as JSON: {\"workspace\":\"name=https://other.example|token\"}. Kept encrypted. Restart to apply."),
				{Env: "AGEZT_REMOTE_EVENT_MIRROR", Label: "Copy what other computers did", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "off", "metadata", "redacted"}, Help: "Blank or off = no. metadata = what happened there, without contents. redacted = with contents, but secrets that are recognised are blacked out."},
				{Env: "AGEZT_REMOTE_ARTIFACT_BYTES", Label: "Let others fetch files", Type: TypeSelect, Apply: ApplyLive, Options: []string{"", "off", "allow"}, Help: "allow = other AGEZT computers may download files that agents made here. Blank or off = no."},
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
				{Env: "AGEZT_CONTEXT_BUDGET", Label: "Text sent to a model (characters)", Type: TypeNumber, Apply: ApplyRestart, Help: "How much of a conversation a model is given at once. Older results of tools are shortened beyond that. Blank = half of what the model can read. 0 = never."},
				{Env: "AGEZT_OBSERVATION_DELTAS", Label: "Send only what changed", Type: TypeBool, Apply: ApplyRestart, Help: "On = when a tool gives the same answer again, the model gets only the difference, which costs less. The journal keeps the whole answer."},
				{Env: "AGEZT_MAX_ITER", Label: "Steps in one run", Type: TypeNumber, Apply: ApplyRestart, Help: "How many rounds of tool use a run may take before it stops. Blank = 50. In Chat, Continue goes on after that."},
				{Env: "AGEZT_PARALLEL_TOOLS", Label: "Tools at the same time", Type: TypeNumber, Apply: ApplyRestart, Help: "How many tools one step may use at once. Blank = 4; 1 = one after another."},
				{Env: "AGEZT_TOOL_DISCOVERY_MAX", Label: "Tools shown in full", Type: TypeNumber, Apply: ApplyRestart, Help: "With more tools than this, a model gets the rarely used ones as a short list and loads one when it needs it. That makes every step cheaper. Blank = 20. 0 = always show all in full."},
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
				{Env: "AGEZT_AUTO_APPROVE_CAPS", Label: "Allowed without asking", Type: TypeText, Apply: ApplyRestart, Help: "all = everything. off = nothing. Or name what, separated by commas. Blank = nothing with Freedom on guarded, and otherwise everything but what you set to ask."},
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
