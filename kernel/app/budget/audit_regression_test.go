// SPDX-License-Identifier: MIT

package budget

import (
	"encoding/json"
	"testing"
)

func TestWholeNumber_PreservesInt64Precision(t *testing.T) {
	got, err := wholeNumber(json.RawMessage("9007199254740993"))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != 9007199254740993 {
		t.Fatalf("got %d, want 9007199254740993", got)
	}
	gotMax, err := wholeNumber(json.RawMessage("9223372036854775807"))
	if err != nil {
		t.Fatalf("MaxInt64 returned error: %v", err)
	}
	if gotMax != 9223372036854775807 {
		t.Fatalf("got %d, want MaxInt64", gotMax)
	}
	if _, err := wholeNumber(json.RawMessage("1.5")); err == nil {
		t.Fatal("expected fraction to be rejected")
	}
}
