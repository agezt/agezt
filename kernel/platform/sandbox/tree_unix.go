// SPDX-License-Identifier: MIT

//go:build unix

package sandbox

import (
	"os/exec"
	"syscall"
)

// OwnTree starts cmd so that KillTree also ends the programs it starts. Call it before Start.
func OwnTree(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.Setpgid = true
}

// KillTree ends a started command and every program it started.
func KillTree(cmd *exec.Cmd) {
	// A negative number names the process group.
	if err := syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); err != nil {
		_ = cmd.Process.Kill()
	}
}
