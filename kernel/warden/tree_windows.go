// SPDX-License-Identifier: MIT

//go:build windows

package warden

import (
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"
)

// createNoWindow gives the child a console without a window. It has a code page of its
// own, and Ctrl+C in the daemon's terminal does not reach it.
const createNoWindow = 0x08000000

// configurePlatformAttrs makes a timeout or a stop end the programs that the command
// started too, and not only cmd.exe. A command that ends by itself leaves its background
// programs alone.
func configurePlatformAttrs(cmd *exec.Cmd) {
	if cmd.SysProcAttr == nil {
		cmd.SysProcAttr = &syscall.SysProcAttr{}
	}
	cmd.SysProcAttr.CreationFlags |= createNoWindow
	cmd.Cancel = func() error {
		// taskkill finds the children by their parent, so it goes first.
		kill := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "taskkill.exe"),
			"/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid))
		kill.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNoWindow}
		_ = kill.Run()
		return cmd.Process.Kill()
	}
}
