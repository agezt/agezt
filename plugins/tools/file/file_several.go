// SPDX-License-Identifier: MIT

package file

import (
	"context"
	"fmt"
	"strings"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// maxReadPaths is how many files one read takes.
const maxReadPaths = 20

// doReadSeveral reads the files of `paths` in one call, each under its name. A model
// that can only read one file a call turns to the shell for the rest, and there every
// command may wait for a person. A file that cannot be read says so in its place. All
// files together stay under MaxReadBytes; what no longer fits is named, not cut.
func (t *Tool) doReadSeveral(ctx context.Context, in fileInput) (toolapi.Result, error) {
	paths := in.Paths
	if in.Path != "" {
		paths = append([]string{in.Path}, paths...)
	}
	if len(paths) > maxReadPaths {
		return errResult(fmt.Sprintf("read: %d files are too many for one call; give at most %d", len(paths), maxReadPaths)), nil
	}
	one := in
	one.Paths = nil
	if len(paths) == 1 {
		one.Path = paths[0]
		return t.doRead(one)
	}
	var b strings.Builder
	var left []string
	failed := 0
	for _, p := range paths {
		if err := ctx.Err(); err != nil {
			return toolapi.Result{}, err
		}
		if b.Len() >= MaxReadBytes {
			left = append(left, p)
			continue
		}
		one.Path = p
		res, err := t.doRead(one)
		if err != nil {
			return toolapi.Result{}, err
		}
		if res.IsError {
			failed++
		} else if b.Len() > 0 && b.Len()+len(res.Output) > MaxReadBytes {
			left = append(left, p)
			continue
		}
		fmt.Fprintf(&b, "=== %s ===\n%s", p, res.Output)
		if !strings.HasSuffix(res.Output, "\n") {
			b.WriteByte('\n')
		}
	}
	if len(left) > 0 {
		fmt.Fprintf(&b, "[not read, the answer would be too long: %s]\n", strings.Join(left, ", "))
	}
	out := fileObservation(strings.Join(paths, ", "), b.String())
	out.IsError = failed == len(paths)
	return out, nil
}
