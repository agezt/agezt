// SPDX-License-Identifier: MIT

//go:build unix

package warden

import (
	"os/exec"
	"syscall"
)

// configurePlatformAttrs starts the command in a process group of its own, so that a
// timeout or a stop ends the programs it started too, and not only the shell. A command
// that ends by itself leaves its background programs alone.
func configurePlatformAttrs(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
	cmd.Cancel = func() error {
		// A negative number names the process group.
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
}
