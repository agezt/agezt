// SPDX-License-Identifier: MIT

package channel

import "strings"

// Command returns the name of a chat command: "new" for "/new", alone, in any case,
// also addressed to one bot in a group ("/new@my_bot"). Slack and IRC keep a leading /
// for themselves, so "!new" means the same everywhere. Anything else is no command.
func Command(text string) string {
	word := strings.ToLower(strings.TrimSpace(text))
	if !strings.HasPrefix(word, "/") && !strings.HasPrefix(word, "!") {
		return ""
	}
	word, _, _ = strings.Cut(word[1:], "@")
	switch word {
	case "new", "stop", "help":
		return word
	case "start": // Telegram sends it when a person opens the chat
		return "help"
	}
	return ""
}

// CommandHelp is the answer to /help. canStop says that /stop is read while the agent
// works; where messages wait for their turn it would come too late.
func CommandHelp(kind string, canStop bool) string {
	mark := "/"
	if kind == "slack" || kind == "irc" || kind == "twitch" {
		mark = "!"
	}
	help := "Write to me as you would to a person. I answer here.\n\n" +
		mark + "new starts a new conversation: I leave the old one aside\n"
	if canStop {
		help += mark + "stop ends what I am doing for you\n"
	}
	return help + mark + "help shows this"
}
