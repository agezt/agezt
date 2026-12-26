// SPDX-License-Identifier: MIT

//go:build !unix && !windows

package warden

import "os/exec"

func configurePlatformAttrs(_ *exec.Cmd) {}
