// SPDX-License-Identifier: MIT

package nostr

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/channel"
	btcec "github.com/btcsuite/btcd/btcec/v2"
	"github.com/btcsuite/btcd/btcec/v2/schnorr"
)

func makeSignedEvent(t *testing.T, priv *btcec.PrivateKey, kind int, tags [][]string, content string) nostrEvent {
	t.Helper()
	pubHex := hex.EncodeToString(schnorr.SerializePubKey(priv.PubKey()))
	if tags == nil {
		tags = [][]string{}
	}
	ts := time.Now().Unix()
	var buf strings.Builder
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode([]any{0, pubHex, ts, kind, tags, content}); err != nil {
		t.Fatalf("encode event: %v", err)
	}
	ser := strings.TrimSuffix(buf.String(), "\n")
	sum := sha256.Sum256([]byte(ser))
	sig, err := schnorr.Sign(priv, sum[:])
	if err != nil {
		t.Fatalf("sign event: %v", err)
	}
	return nostrEvent{
		ID:        hex.EncodeToString(sum[:]),
		Pubkey:    pubHex,
		CreatedAt: ts,
		Kind:      kind,
		Tags:      tags,
		Content:   content,
		Sig:       hex.EncodeToString(sig.Serialize()),
	}
}

func TestDispatch_RequiresAllowedKindAndSelfPTag(t *testing.T) {
	selfPriv, _ := btcec.NewPrivateKey()
	senderPriv, _ := btcec.NewPrivateKey()
	otherPriv, _ := btcec.NewPrivateKey()
	senderHex := hex.EncodeToString(schnorr.SerializePubKey(senderPriv.PubKey()))
	otherHex := hex.EncodeToString(schnorr.SerializePubKey(otherPriv.PubKey()))

	var got []string
	ch, err := New(Config{
		PrivKeyHex: hex.EncodeToString(selfPriv.Serialize()),
		Allowlist:  channel.NewAllowlist([]string{senderHex}),
		Handler: func(_ context.Context, m channel.UnifiedMessage, _ string) (channel.Reply, error) {
			got = append(got, m.Text)
			return channel.Reply{}, nil
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	ctx := context.Background()
	ch.dispatch(ctx, makeSignedEvent(t, senderPriv, 1, [][]string{{"p", ch.pubHex}}, "ctrl-ok"))
	ch.dispatch(ctx, makeSignedEvent(t, senderPriv, 7, [][]string{{"p", ch.pubHex}}, "kind7-reaction"))
	ch.dispatch(ctx, makeSignedEvent(t, senderPriv, 1, [][]string{{"p", otherHex}}, "wrong-recipient"))
	ch.dispatch(ctx, makeSignedEvent(t, senderPriv, 1, nil, "no-ptag"))

	if len(got) != 1 || got[0] != "ctrl-ok" {
		t.Fatalf("got %v, want [ctrl-ok]", got)
	}
}

func TestDispatch_StrangersDoNotEvictDedupRing(t *testing.T) {
	selfPriv, _ := btcec.NewPrivateKey()
	senderPriv, _ := btcec.NewPrivateKey()
	strangerPriv, _ := btcec.NewPrivateKey()
	senderHex := hex.EncodeToString(schnorr.SerializePubKey(senderPriv.PubKey()))

	var ran atomic.Int32
	ch, err := New(Config{
		PrivKeyHex: hex.EncodeToString(selfPriv.Serialize()),
		Allowlist:  channel.NewAllowlist([]string{senderHex}),
		Handler: func(_ context.Context, _ channel.UnifiedMessage, _ string) (channel.Reply, error) {
			ran.Add(1)
			return channel.Reply{}, nil
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	ctx := context.Background()
	ev1 := makeSignedEvent(t, senderPriv, 1, [][]string{{"p", ch.pubHex}}, "once")
	ch.dispatch(ctx, ev1)
	ch.dispatch(ctx, ev1) // duplicate must be suppressed

	strangerHex := hex.EncodeToString(schnorr.SerializePubKey(strangerPriv.PubKey()))
	for i := 0; i < dedupCap+16; i++ {
		ch.dispatch(ctx, nostrEvent{
			ID:     fmt.Sprintf("%064x", i),
			Pubkey: strangerHex,
			Kind:   1,
			Tags:   [][]string{{"p", ch.pubHex}},
		})
	}

	// Replaying ev1 must still be suppressed because strangers never enter the ring.
	ch.dispatch(ctx, ev1)
	if got := ran.Load(); got != 1 {
		t.Fatalf("handler ran %d times, want 1", got)
	}
}
