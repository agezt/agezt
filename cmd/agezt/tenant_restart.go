// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"time"

	"github.com/agezt/agezt/internal/brand"
	kernelruntime "github.com/agezt/agezt/kernel/runtime"
	"github.com/agezt/agezt/kernel/tenant"
)

// goOnWithTenant deals with what the last daemon left unfinished in a tenant, as the start
// does for the owner's home: what cannot go on is said to have ended, and the rest goes on.
// It runs before the tenant gets its first request.
func goOnWithTenant(ctx context.Context, k *kernelruntime.Kernel, id string, warn io.Writer) {
	cutOff := findInterruptedRuns(k)
	if _, err := reconcileOrphanRuns(k); err != nil {
		fmt.Fprintf(warn, "%s: tenant %q: unfinished runs of the last start could not be looked for: %v\n", brand.Binary, id, err)
		return
	}
	buildResumer(ctx, k, cutOff)
}

// openInterruptedTenants opens the tenants that have work to go on with. A tenant is opened
// with its first request otherwise, and nobody may send one.
func openInterruptedTenants(ctx context.Context, reg *tenant.Registry, warn io.Writer) {
	infos, err := reg.List()
	if err != nil {
		fmt.Fprintf(warn, "%s: tenants: %v\n", brand.Binary, err)
		return
	}
	for _, t := range infos {
		if ctx.Err() != nil {
			return
		}
		if owed, _ := filepath.Glob(filepath.Join(t.BaseDir, "resume", "*.json")); len(owed) == 0 {
			continue
		}
		if _, err := reg.Acquire(t.ID, time.Now()); err != nil {
			fmt.Fprintf(warn, "%s: tenant %q has unfinished work, but it does not open: %v\n", brand.Binary, t.ID, err)
		}
	}
}

// openKernels are the owner's kernel and those of the tenants that are open.
func openKernels(k *kernelruntime.Kernel, reg *tenant.Registry) []*kernelruntime.Kernel {
	kernels := []*kernelruntime.Kernel{k}
	if reg != nil {
		for _, t := range reg.Loaded() {
			if tk, ok := t.Kernel.(*kernelruntime.Kernel); ok {
				kernels = append(kernels, tk)
			}
		}
	}
	return kernels
}

// underWay counts the runs and workflows of kernels.
func underWay(kernels []*kernelruntime.Kernel) int {
	n := 0
	for _, k := range kernels {
		n += k.LifecycleService().ActiveRuns()
		if e, ok := k.WorkflowEngine().(interface{ Active() int }); ok {
			n += e.Active()
		}
	}
	return n
}
