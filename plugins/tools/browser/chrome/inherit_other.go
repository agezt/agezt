// SPDX-License-Identifier: MIT

//go:build !windows

package chrome

import (
	"os"
	"os/exec"
)

// inherit hands the ends of the pipes to the browser as the files 3 and 4, where it looks.
func inherit(cmd *exec.Cmd, in, out *os.File) []string {
	cmd.ExtraFiles = []*os.File{in, out}
	return nil
}
