// SPDX-License-Identifier: MIT

package memory

import (
	"context"
	"testing"
)

func TestAuditAndClean_NilManagerReturnsError(t *testing.T) {
	svc := New(nil)
	if _, err := svc.Audit(context.Background(), struct{}{}); err == nil {
		t.Fatal("Audit must return error on nil manager")
	}
	if _, err := svc.Clean(context.Background(), HygieneInput{DryRun: true}); err == nil {
		t.Fatal("Clean must return error on nil manager")
	}
}
