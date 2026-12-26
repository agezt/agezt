// SPDX-License-Identifier: MIT

package council

import (
	"context"
	"encoding/json"
	"testing"
)

func TestSet_NilStoreReturnsErrorInsteadOfPanic(t *testing.T) {
	svc := New(PortsFromKernel(nil, t.TempDir()))
	if _, err := svc.Set(context.Background(), SetRequest{
		Members: json.RawMessage(`[{"seat":"A","model":"m1"}]`),
	}); err == nil {
		t.Fatal("expected nil store error instead of panic")
	}
}
