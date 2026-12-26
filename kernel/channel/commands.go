// SPDX-License-Identifier: MIT

package channel

import "strings"

// IsCommand reports whether text is the chat command /name: alone, in any case, also
// addressed to one bot in a group ("/new@my_bot").
func IsCommand(text, name string) bool {
	word, ok := strings.CutPrefix(strings.ToLower(strings.TrimSpace(text)), "/")
	if !ok {
		return false
	}
	word, _, _ = strings.Cut(word, "@")
	return word == name
}

// chatHelp is the answer to /help and /start.
const chatHelp = `Write to me as you would to a person. I answer here, and ask here when I need your yes.

/new starts a new conversation: I leave the old one aside
/stop ends what I am doing
/help shows this`

// AnswerCommand answers the commands that need no agent. Each works in every chat, so
// it is said before the agent is asked.
func AnswerCommand(text string) (reply string, ok bool) {
	switch {
	case IsCommand(text, "help"), IsCommand(text, "start"):
		return chatHelp, true
	case IsCommand(text, "new"):
		return "A new conversation. What can I do for you?", true
	case IsCommand(text, "stop"):
		return "Nothing is running.", true
	}
	return "", false
}
