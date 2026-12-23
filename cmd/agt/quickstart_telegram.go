// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/platform/netout"
)

// telegramPairWait is how long quickstart waits for the owner's first message.
var telegramPairWait = 3 * time.Minute

// telegramSetup talks to the Bot API while the daemon does not run yet.
type telegramSetup struct {
	base, token string
	client      *http.Client
}

func newTelegramSetup(base, token string) *telegramSetup {
	if base == "" {
		base = "https://api.telegram.org"
	}
	return &telegramSetup{base: strings.TrimRight(base, "/"), token: token, client: netout.OperatorClient(40 * time.Second)}
}

var errTelegramConflict = errors.New("another program is already reading this bot's messages; stop it, or use a bot of its own")

func (s *telegramSetup) call(ctx context.Context, method string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.base+"/bot"+s.token+"/"+method, bytes.NewReader(body))
	if err != nil {
		return errors.New("the token has characters a bot token cannot have")
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.client.Do(req)
	if err != nil {
		// url.Error prints the address, and the address holds the token.
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized, http.StatusNotFound:
		return errors.New("this token is not known to Telegram")
	case http.StatusConflict:
		return errTelegramConflict
	default:
		return fmt.Errorf("unexpected status %d from Telegram", resp.StatusCode)
	}
	var env struct {
		Result json.RawMessage `json:"result"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&env); err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(env.Result, out)
}

// username checks the token and returns the bot's name.
func (s *telegramSetup) username(ctx context.Context) (string, error) {
	var me struct {
		Username string `json:"username"`
	}
	err := s.call(ctx, "getMe", map[string]any{}, &me)
	return me.Username, err
}

// pair waits for the private chat that sends code and returns its id. Anyone
// can write to a bot, so only the code, shown on the owner's own screen, says
// who the owner is.
func (s *telegramSetup) pair(ctx context.Context, code string) (int64, error) {
	var offset int64
	for {
		var updates []struct {
			ID      int64 `json:"update_id"`
			Message *struct {
				Text string `json:"text"`
				From struct {
					ID int64 `json:"id"`
				} `json:"from"`
				Chat struct {
					ID   int64  `json:"id"`
					Type string `json:"type"`
				} `json:"chat"`
			} `json:"message"`
		}
		err := s.call(ctx, "getUpdates", map[string]any{"offset": offset, "timeout": 20, "allowed_updates": []string{"message", "callback_query"}}, &updates)
		if ctx.Err() != nil {
			return 0, errors.New("no message with the code arrived in time")
		}
		if err != nil {
			return 0, err
		}
		for _, u := range updates {
			offset = u.ID + 1
			m := u.Message
			if m == nil || m.Chat.Type != "private" || m.Chat.ID != m.From.ID {
				continue
			}
			if text := strings.TrimSpace(m.Text); text == code || text == "/start "+code {
				// Confirm what was read, or the daemon would answer the code.
				_ = s.call(ctx, "getUpdates", map[string]any{"offset": offset, "timeout": 0}, nil)
				return m.Chat.ID, nil
			}
		}
	}
}

func pairingCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(100_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%08d", n), nil
}

// connectTelegram asks for a bot token and links the owner's private chat. It
// returns ok=false when the owner skipped the step or it did not work out; the
// rest of the setup is good without it.
func connectTelegram(base string, ask func(string) string, stdout io.Writer) (token, chatID string, ok bool) {
	fmt.Fprintf(stdout, "      To write to your assistant from your phone, make a bot: open @BotFather in\n")
	fmt.Fprintf(stdout, "      Telegram, send /newbot, and paste the token it gives you.\n")
	token = ask("      bot token (blank to skip): ")
	if token == "" {
		fmt.Fprintf(stdout, "      Skipped. Run this again whenever you want to add it.\n")
		return "", "", false
	}
	s := newTelegramSetup(base, token)
	ctx, cancel := context.WithTimeout(context.Background(), telegramPairWait)
	defer cancel()
	name, err := s.username(ctx)
	if err != nil {
		fmt.Fprintf(stdout, "      Telegram is not set up: %v.\n", err)
		return "", "", false
	}
	code, err := pairingCode()
	if err != nil {
		fmt.Fprintf(stdout, "      Telegram is not set up: %v.\n", err)
		return "", "", false
	}
	fmt.Fprintf(stdout, "      Found @%s. Open this link and press Start:\n\n        https://t.me/%s?start=%s\n\n", name, name, code)
	fmt.Fprintf(stdout, "      (or send the bot this code: %s). Waiting…\n", code)
	id, err := s.pair(ctx, code)
	if err != nil {
		fmt.Fprintf(stdout, "      Telegram is not set up: %v.\n", err)
		return "", "", false
	}
	_ = s.call(ctx, "sendMessage", map[string]any{"chat_id": id, "text": "Connected. When the daemon runs, write to me here."}, nil)
	fmt.Fprintf(stdout, "      Connected. Only this chat can use the bot.\n")
	return token, strconv.FormatInt(id, 10), true
}
