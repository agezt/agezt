// SPDX-License-Identifier: MIT

package resume

// The resume HANDSHAKE's test — the module's own vocabulary.
//
// The owned marker and the seeded conversation used to live in the daemon
// (kernel/runtime/resume.go), which made the run engine ask the host for a
// copy of the module's words. They are the module's now, and the test that
// pins them moved with them.

import (
	"context"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

// TestTheHandshakeCarriesTheOwnedMarkerAndTheSeed pins the handshake: an
// outer frame's ownership and the seeded conversation travel in the context,
// and a bare context carries neither.
func TestTheHandshakeCarriesTheOwnedMarkerAndTheSeed(t *testing.T) {
	owned := WithOwned(context.Background(), KindRun)
	kind, ok := OwnedKindFromCtx(owned)
	if !ok || kind != KindRun {
		t.Fatalf("owned kind = %q/%v, want %q", kind, ok, KindRun)
	}
	if _, ok := OwnedKindFromCtx(context.Background()); ok {
		t.Fatal("a bare context owns no ticket")
	}

	seeded := WithSeed(context.Background(), []llm.Message{{Role: llm.RoleUser, Content: "hi"}}, 3)
	msgs, iter, ok := SeedFromCtx(seeded)
	if !ok || iter != 3 || len(msgs) != 1 || msgs[0].Content != "hi" {
		t.Fatalf("seed = %+v/%v/%v, want the seeded conversation", msgs, iter, ok)
	}
	if _, _, ok := SeedFromCtx(context.Background()); ok {
		t.Fatal("a bare context carries no seed")
	}
	// An EMPTY conversation is not a seed: the run starts fresh rather than
	// resuming with nothing to say.
	if _, _, ok := SeedFromCtx(WithSeed(context.Background(), nil, 3)); ok {
		t.Fatal("an empty seed must not resume")
	}
}

// The conversation belongs to the attempt that was cut off, not to those after it.
func TestTheSeedIsTakenOnce(t *testing.T) {
	ctx := WithSeed(context.Background(), []llm.Message{{Role: llm.RoleUser, Content: "hi"}}, 3)
	if _, _, ok := SeedFromCtx(ctx); !ok {
		t.Fatal("the first attempt has no conversation")
	}
	if msgs, _, ok := SeedFromCtx(ctx); ok {
		t.Errorf("the second attempt got it too: %v", msgs)
	}
}

// A retry loop inside an assured one must not take the outer loop's attempt for its own.
func TestTheAttemptIsForItsOwnLoop(t *testing.T) {
	ctx := WithTry(context.Background(), KindAssured, 2, "no receipt")
	if n, gap := TryFromCtx(ctx, KindAssured); n != 2 || gap != "no receipt" {
		t.Errorf("the assured loop goes on with %d %q", n, gap)
	}
	if n, gap := TryFromCtx(ctx, KindRetry); n != 1 || gap != "" {
		t.Errorf("the retry loop goes on with %d %q", n, gap)
	}
}

func TestBeginTryKeepsWhatTheAttemptStartsWith(t *testing.T) {
	store, err := Open(t.TempDir(), 0)
	if err != nil {
		t.Fatal(err)
	}
	svc := New(Dependencies{Store: store, Enabled: func() bool { return true }})
	ctx, _ := svc.Claim(context.Background(), "c", "task", KindAssured, 3)
	if err := store.Snapshot("c", []llm.Message{{Role: llm.RoleUser, Content: "task"}}, 4); err != nil {
		t.Fatal(err)
	}
	svc.BeginTry(ctx, "c", KindRetry, 5, "", nil, 0) // a loop inside: the ticket is not its own
	if got, _, _ := store.Get("c"); got.Try != 0 || len(got.Messages) != 1 {
		t.Errorf("the inner loop changed the ticket: %+v", got)
	}
	svc.BeginTry(ctx, "c", KindAssured, 2, "no receipt", []llm.Message{{Role: llm.RoleUser, Content: "go on"}}, 5)
	if got, _, _ := store.Get("c"); got.Try != 2 || got.Gap != "no receipt" || len(got.Messages) != 1 || got.Messages[0].Content != "go on" || got.Iter != 5 {
		t.Errorf("ticket %+v", got)
	}
}
