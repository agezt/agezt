// SPDX-License-Identifier: MIT

//go:build unix && !linux

package sandbox

import "os/exec"

func endWithParent(*exec.Cmd) {}
