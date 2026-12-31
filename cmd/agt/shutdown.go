// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"

	dialpkg "github.com/agezt/agezt/cmd/agt/dial"
	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/paths"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/controlplane"
)

// cmdShutdown implements `agt shutdown` and `agt shutdown --json`.
// Asks the daemon to exit gracefully — the same teardown path as
// SIGTERM, but reachable from CI / scripted contexts that don't
// have a shell on the daemon's host. Auth is the control-plane
// token like every other command; no extra `--force` or `--yes`
// gate because the operator already proved they have the token
// just by being able to call the daemon.
//
// Exit codes:
//
//	0 — daemon ACKed shutdown
//	1 — couldn't reach the daemon (already down, perhaps?), or it has not ended in time
func cmdShutdown(args []string, stdout, stderr io.Writer) int {
	asJSON, wait := false, true
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "--no-wait":
			wait = false
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s shutdown [--no-wait] [--json]\n", brand.CLI)
			fmt.Fprintf(stdout, "ask the daemon to exit gracefully, and wait until it has (--no-wait does not)\n")
			return 0
		default:
			fmt.Fprintf(stderr, "%s shutdown: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	c := dialpkg.New(stderr)
	if c == nil {
		return 1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	res, err := c.Call(ctx, opapi.Shutdown, nil)
	if err != nil {
		fmt.Fprintf(stderr, "%s shutdown: %v\n", brand.CLI, err)
		return 1
	}

	if !asJSON {
		fmt.Fprintf(stdout, "%s stops. Work that is under way gets a moment to finish; what an agent does not finish goes on at the next start.\n", brand.Name)
	}
	if base, berr := paths.BaseDir(); wait && berr == nil && !waitStopped(base, shutdownWait) {
		fmt.Fprintf(stderr, "%s shutdown: it still finishes its work and has not ended after %s\n", brand.CLI, shutdownWait)
		return 1
	}
	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
		return 0
	}
	if wait {
		fmt.Fprintln(stdout, "Stopped.")
	}
	return 0
}

// shutdownWait is longer than the daemon gives to work that is under way.
const shutdownWait = time.Minute

// waitStopped waits until the daemon of base has ended: it no longer answers, and its
// process gave the folder free.
func waitStopped(base string, limit time.Duration) bool {
	end := time.Now().Add(limit)
	for {
		if _, alive := controlplane.ProbeExisting(base); !alive {
			break
		}
		if time.Now().After(end) {
			return false
		}
		time.Sleep(200 * time.Millisecond)
	}
	unlock, err := controlplane.LockHome(base, time.Until(end))
	if err == nil {
		unlock()
	}
	return !errors.Is(err, controlplane.ErrHomeInUse)
}
