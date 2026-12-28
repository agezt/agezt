// SPDX-License-Identifier: MIT

package browsersessions

import (
	"context"
	"testing"

	"github.com/agezt/agezt/kernel/contract/browserapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

type fake struct{ ended string }

func (f *fake) List(context.Context) ([]browserapi.Session, error) {
	return make([]browserapi.Session, maxSessions+3), nil
}
func (f *fake) End(_ context.Context, id string) error { f.ended = id; return nil }

func TestService(t *testing.T) {
	ctx, f := context.Background(), &fake{}
	s := New(f)
	if out, err := s.List(ctx, ListRequest{}); err != nil || len(out.Sessions) != maxSessions || out.Count != maxSessions+3 {
		t.Errorf("%d of %d, %v", len(out.Sessions), out.Count, err)
	}
	if _, err := s.End(ctx, EndRequest{ID: "  "}); err == nil || f.ended != "" {
		t.Errorf("ended %q, %v", f.ended, err)
	}
	if out, err := s.End(ctx, EndRequest{ID: " shop "}); err != nil || out.Ended != "shop" || f.ended != "shop" {
		t.Errorf("%+v %v", out, err)
	}
	if _, err := New(nil).List(ctx, ListRequest{}); err == nil {
		t.Error("a daemon without a browser tool has a list")
	}
	if _, err := New(nil).End(ctx, EndRequest{ID: "x"}); err == nil {
		t.Error("a daemon without a browser tool ended one")
	}
}

// The sign-ins are the owner's. A tenant neither sees nor ends them.
func TestOnlyTheOwner(t *testing.T) {
	ops, err := Operations(func(context.Context) *Service { return New(&fake{}) })
	if err != nil || len(ops) != 2 {
		t.Fatal(err)
	}
	for i, name := range []string{opapi.BrowserSessions, opapi.BrowserSessionEnd} {
		if s := ops[i].Spec(); s.Name != name || s.Authz != opapi.PrimaryOnly || s.Tenancy != opapi.Primary || s.ReadOnly != (i == 0) {
			t.Errorf("%+v", s)
		}
	}
}
