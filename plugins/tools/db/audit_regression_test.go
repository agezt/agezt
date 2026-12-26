// SPDX-License-Identifier: MIT

package db

import (
	"math"
	"testing"
)

func TestJsonResult_ReturnsErrorOnMarshalFailure(t *testing.T) {
	res, err := jsonResult(map[string]any{"bad": math.NaN()})
	if err != nil {
		t.Fatalf("unexpected go error: %v", err)
	}
	if !res.IsError {
		t.Fatalf("expected IsError=true on NaN marshal failure, got %+v", res)
	}
}
