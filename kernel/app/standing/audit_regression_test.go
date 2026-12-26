// SPDX-License-Identifier: MIT

package standing

import (
	"context"
	"testing"
)

func TestFiringFire_NilServiceReturnsError(t *testing.T) {
	f := NewFiring(New(nil, nil, Host{}), func(string) bool { return true })
	if _, err := f.Fire(context.Background(), FireInput{ID: "any"}); err == nil {
		t.Fatal("Fire must return error when reader is nil")
	}
}
