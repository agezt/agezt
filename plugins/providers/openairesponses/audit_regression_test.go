// SPDX-License-Identifier: MIT

package openairesponses

import (
	"bufio"
	"bytes"
	"errors"
	"testing"

	"github.com/agezt/agezt/kernel/contract/llm"
)

func TestParseSSE_SurfacesScannerErrTooLong(t *testing.T) {
	long := bytes.Repeat([]byte("a"), (16<<20)+1024)
	data := append([]byte("data: "), long...)
	_, err := parseSSE(bytes.NewReader(data), func(llm.Chunk) error { return nil })
	if !errors.Is(err, bufio.ErrTooLong) {
		t.Fatalf("parseSSE err = %v, want bufio.ErrTooLong", err)
	}
}
