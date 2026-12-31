// SPDX-License-Identifier: MIT

package main

import (
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/agezt/agezt/kernel/event"
	"github.com/agezt/agezt/kernel/modules/runs/resume"
	"github.com/agezt/agezt/kernel/tenant"
)

// A run of a tenant that a restart cut off was "running" for ever, and nothing went on with it.
func TestATenantsUnfinishedWorkIsDealtWith(t *testing.T) {
	_, k, _ := openOwnerAndTenant(t, false)
	for _, corr := range []string{"goes-on", "is-lost"} {
		if _, err := k.Bus().Publish(event.Spec{Subject: "task", Kind: event.KindTaskReceived, Actor: "kernel", CorrelationID: corr, Payload: map[string]any{"intent": corr}}); err != nil {
			t.Fatal(err)
		}
	}
	if err := k.ResumeStore().Put(&resume.Ticket{Corr: "goes-on", Intent: "finish this", Kind: resume.KindRun, Resumable: true}); err != nil {
		t.Fatal(err)
	}
	var warn bytes.Buffer
	goOnWithTenant(context.Background(), k, "acme", &warn)

	ended := func(corr string) (kinds []event.Kind) {
		_ = k.Journal().Range(func(e *event.Event) error {
			if e.CorrelationID == corr {
				kinds = append(kinds, e.Kind)
			}
			return nil
		})
		return kinds
	}
	for start := time.Now(); !slices.Contains(ended("goes-on"), event.KindTaskCompleted); time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 20*time.Second {
			t.Fatalf("it does not go on: %v", ended("goes-on"))
		}
	}
	if got := ended("is-lost"); !slices.Contains(got, event.KindTaskAbandoned) {
		t.Errorf("the lost run is still open: %v", got)
	}
	if warn.Len() > 0 {
		t.Errorf("warned: %s", warn.String())
	}
}

func TestOnlyTenantsWithUnfinishedWorkAreOpened(t *testing.T) {
	root := t.TempDir()
	var opened []string
	reg, err := tenant.New(root, func(id, _ string) (io.Closer, error) {
		opened = append(opened, id)
		return io.NopCloser(nil), nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"busy", "idle"} {
		if err := os.MkdirAll(filepath.Join(root, id, "resume"), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "busy", "resume", "run-1.json"), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	openInterruptedTenants(context.Background(), reg, io.Discard)
	if !slices.Equal(opened, []string{"busy"}) {
		t.Errorf("opened %v", opened)
	}
}
