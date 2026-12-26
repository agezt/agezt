// SPDX-License-Identifier: MIT

package openairesponses

import (
	"bufio"
	"bytes"
	"errors"
	"testing"
)

func TestParseSSE_SurfacesScannerErrTooLong(t *testing.T) {
	long := bytes.Repeat([]byte("a"), (16<<20)+1024)
	data := append([]byte("data: "), long...)
	_, err := parseSSE(data)
	if !errors.Is(err, bufio.ErrTooLong) {
		t.Fatalf("parseSSE err = %v, want bufio.ErrTooLong", err)
	}
}
