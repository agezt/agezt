// SPDX-License-Identifier: MIT

package wecom

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/agezt/agezt/kernel/channel"
)

func TestDispatch_StrangersDoNotEvictDedup(t *testing.T) {
	var ran atomic.Int32
	ch := New(Config{
		Allowlist: channel.NewAllowlist([]string{"allowed"}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	ctx := context.Background()
	ch.dispatch(ctx, inbound{sender: "allowed", id: "m1", text: "hi"})
	ch.dispatch(ctx, inbound{sender: "allowed", id: "m1", text: "hi"})
	for i := 0; i < dedupCapacity+16; i++ {
		ch.dispatch(ctx, inbound{sender: "stranger", id: fmt.Sprintf("s-%d", i), text: "x"})
	}
	ch.dispatch(ctx, inbound{sender: "allowed", id: "m1", text: "hi"})
	if ran.Load() != 1 {
		t.Fatalf("ran = %d, want 1", ran.Load())
	}
}

func TestDecrypt_RejectsUint32WraparoundLength(t *testing.T) {
	key := bytes.Repeat([]byte{0x42}, 32)
	ch := New(Config{AESKey: base64.StdEncoding.EncodeToString(key)})
	plain := make([]byte, 20)
	binary.BigEndian.PutUint32(plain[16:20], 0xFFFFFFEC) // 20 + msgLen wraps to 0 in uint32
	pad := aes.BlockSize - (len(plain) % aes.BlockSize)
	plain = append(plain, bytes.Repeat([]byte{byte(pad)}, pad)...)

	block, err := aes.NewCipher(key)
	if err != nil {
		t.Fatal(err)
	}
	ct := make([]byte, len(plain))
	cipher.NewCBCEncrypter(block, key[:aes.BlockSize]).CryptBlocks(ct, plain)
	if _, _, err := ch.decrypt(base64.StdEncoding.EncodeToString(ct)); err == nil {
		t.Fatal("expected error for wrapped uint32 msgLen")
	}
}

func TestAccessTokenAndSend_EscapeQueryAndRejectErrCode(t *testing.T) {
	var sawInjected atomic.Bool
	var tokenErrCode atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("injected") != "" {
			sawInjected.Store(true)
		}
		if strings.HasSuffix(r.URL.Path, "/gettoken") {
			_ = json.NewEncoder(w).Encode(map[string]any{"errcode": tokenErrCode.Load(), "access_token": "tok&bad=1", "expires_in": 7200})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"errcode": 40014, "errmsg": "invalid access_token"})
	}))
	defer srv.Close()

	tokenErrCode.Store(40013)
	ch1 := New(Config{CorpID: "a&injected=1", CorpSecret: "s&injected=2", AgentID: "1", APIBase: srv.URL})
	if _, err := ch1.accessToken(context.Background()); err == nil {
		t.Fatal("accessToken must fail on non-zero errcode")
	}
	if sawInjected.Load() {
		t.Fatal("query parameter injection observed")
	}

	tokenErrCode.Store(0)
	ch2 := New(Config{CorpID: "c", CorpSecret: "s", AgentID: "1", APIBase: srv.URL})
	if err := ch2.Send(context.Background(), channel.Outbound{ChannelID: "u1", Text: "hi"}); err == nil {
		t.Fatal("Send must fail on non-zero errcode on HTTP 200")
	}
}
