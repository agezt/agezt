// SPDX-License-Identifier: MIT

package state

import (
	"context"
	"encoding/json"
	"testing"
)

func TestNilStore_ReturnsErrorInsteadOfPanic(t *testing.T) {
	svc := New(PortsFromKernel(nil).Store())
	if _, err := svc.List(context.Background(), ListRequest{}); err == nil {
		t.Fatal("List must return error on nil store")
	}
	if _, err := svc.Get(context.Background(), GetRequest{Namespace: json.RawMessage(`"a"`), Key: json.RawMessage(`"b"`)}); err == nil {
		t.Fatal("Get must return error on nil store")
	}
}
