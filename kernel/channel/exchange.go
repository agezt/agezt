// SPDX-License-Identifier: MIT

package channel

import "context"

type exchangeKey struct{}

type exchange struct{ chatID, corr string }

// WithExchange marks ctx as answering msg under corr. A channel whose Send does
// not know whether it carries a reply or a notice reads it back with
// ExchangeOf, so that the reply is journaled as part of the conversation.
// Without that the agent forgets its own answers: ConversationHistory pairs a
// reply with its question by correlation and chat.
func WithExchange(ctx context.Context, msg UnifiedMessage, corr string) context.Context {
	return context.WithValue(ctx, exchangeKey{}, exchange{msg.ChannelID, corr})
}

// ExchangeOf is the chat and the correlation to journal a delivered message
// under: those of the message being answered, or chatID alone for a message
// that answers nothing.
func ExchangeOf(ctx context.Context, chatID string) (chat, corr string) {
	if e, ok := ctx.Value(exchangeKey{}).(exchange); ok {
		return e.chatID, e.corr
	}
	return chatID, ""
}
