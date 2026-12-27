// SPDX-License-Identifier: MIT

package file

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

// Load returns the bytes of one workspace file for another tool, under the same
// containment as op=read. A file larger than max is refused, not cut.
func (t *Tool) Load(ctx context.Context, path string, max int64) ([]byte, error) {
	if wd := toolapi.WorkdirFromContext(ctx); wd != "" && path != "" && !filepath.IsAbs(path) {
		path = filepath.Join(wd, path)
	}
	p, err := t.resolve(path)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(p)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, fmt.Errorf("there is no file %s in the workspace", path)
		}
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("%s is not a file", path)
	}
	f, err := openFileNoFollow(p, os.O_RDONLY, 0, t.root)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > max {
		return nil, fmt.Errorf("%s is larger than %d MB", path, max>>20)
	}
	return data, nil
}
