// SPDX-License-Identifier: MIT

package memory

import (
	"context"
	"errors"
	"testing"

	"github.com/agezt/agezt/kernel/contract/memoryapi"
)

type auditBlockingEmbedder struct {
	entered chan struct{}
	release chan struct{}
}

func (e *auditBlockingEmbedder) EmbedBatch(_ context.Context, texts []string) ([][]float32, error) {
	select {
	case e.entered <- struct{}{}:
	default:
	}
	<-e.release
	out := make([][]float32, len(texts))
	for i := range out {
		out[i] = []float32{1, 0}
	}
	return out, nil
}

func TestSemanticProvider_SetEmbedderNilDuringEmbedBatchDoesNotPanic(t *testing.T) {
	fs, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	m := NewManager(memoryapi.Deps{Store: fs})
	if _, _, err := m.Remember("c", RememberSpec{Subject: "s", Content: "hello world"}); err != nil {
		t.Fatal(err)
	}
	emb := &auditBlockingEmbedder{entered: make(chan struct{}, 1), release: make(chan struct{})}
	m.SetEmbedder(emb)

	done := make(chan error, 1)
	go func() {
		_, err := m.RecallScoped("c", "hello", 5, "")
		done <- err
	}()
	<-emb.entered
	m.SetEmbedder(nil)
	close(emb.release)
	if err := <-done; err != nil {
		t.Fatalf("RecallScoped failed: %v", err)
	}
}

type auditFailPutStore struct {
	*FileStore
}

func (s *auditFailPutStore) Put(Record) error { return errors.New("disk full") }

func TestPromote_DoesNotMutateAliasedTagsOnPutError(t *testing.T) {
	base, err := Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	orig := Record{ID: "r1", Subject: "s", Content: "b", Tags: map[string]string{"scope": "alpha"}}
	if err := base.Put(orig); err != nil {
		t.Fatal(err)
	}
	m := NewManager(memoryapi.Deps{Store: &auditFailPutStore{FileStore: base}})
	if _, _, err := m.Promote("c", "r1"); err == nil {
		t.Fatal("expected Put error")
	}
	got, ok, err := base.Get("r1")
	if err != nil || !ok {
		t.Fatalf("Get = (%v,%v)", ok, err)
	}
	if got.Tags["scope"] != "alpha" {
		t.Fatalf("Tags[scope] = %q, want alpha", got.Tags["scope"])
	}
}
