// SPDX-License-Identifier: MIT

package notify

import (
	"context"
	"encoding/json"
	"testing"
)

func TestBind_NormalizesChannelKeys(t *testing.T) {
	var gotKind string
	tool := New()
	tool.Bind(func(_ context.Context, kind, _, _ string) error {
		gotKind = kind
		return nil
	}, map[string][]string{"Telegram": {"123"}})

	raw, _ := json.Marshal(map[string]string{"text": "hi", "channel": "Telegram"})
	res, err := tool.Invoke(context.Background(), raw)
	if err != nil || res.IsError || gotKind != "telegram" {
		t.Fatalf("Invoke = (res=%+v err=%v gotKind=%q), want ok with telegram", res, err, gotKind)
	}
}
