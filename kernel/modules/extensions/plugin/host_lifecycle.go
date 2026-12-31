// SPDX-License-Identifier: MIT

package plugin

// Provenance: Plugin host: Reload + respawn (lifecycle management). Code extracted
//             from host_loop.go during the Day-144 god-file split. Public API
//             unchanged.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/agezt/agezt/kernel/contract/toolapi"
)

func (p *Plugin) IsAlive() bool { return !p.dead.Load() }

// reviveEvery keeps a plugin that always crashes from being started in a loop.
const reviveEvery = 10 * time.Second

// revive starts a plugin again that ended by itself, so that one crash does not take its
// tools away until the daemon restarts. The call that crashed it is not repeated. The pin
// is checked again, as in every Reload.
func (p *Plugin) revive(ctx context.Context) error {
	p.reviveMu.Lock()
	defer p.reviveMu.Unlock()
	switch {
	case p.IsAlive():
		return nil // somebody else did
	case p.closed.Load():
		return errors.New("the plugin was closed")
	case time.Since(p.revived) < reviveEvery:
		return fmt.Errorf("the plugin ended (%v) shortly after it was started again; try later", p.deathError())
	}
	p.revived = time.Now()
	cause := p.deathError() // Reload writes its own
	if err := p.Reload(ctx); err != nil {
		return fmt.Errorf("the plugin ended (%v) and could not be started again: %w", cause, err)
	}
	if p.closed.Load() { // while it started
		_ = p.stop()
		return errors.New("the plugin was closed")
	}
	return nil
}

// Reload swaps the underlying child process IN PLACE: the existing
// child is terminated (shutdown + grace + kill), a fresh one is
// spawned with the same Config, and the new tool list replaces the
// cached one (M1.qq).
//
// **Why in-place mutation.** Existing remoteTool wrappers (returned
// by Tools()) hold a *Plugin pointer; if Reload created a *new*
// Plugin, every cached wrapper would silently keep referencing the
// dead instance. In-place mutation means wrappers keep working
// across reloads — at worst, an Invoke for a tool the new plugin
// no longer advertises gets a "no such tool" error from the plugin
// itself, which is the right failure mode.
//
// **Pin + allowlist verification re-runs.** A reload is the right
// moment to re-check both: a redeployed plugin binary might have
// drifted from its pin (same threat as initial spawn), and a new
// initialize result might list extra tools outside the allowlist.
// Reload returns an error and leaves the OLD plugin running if
// either check fails — operators get a clean rollback rather than
// a half-reloaded daemon.
//
// **Concurrency.** Reload does NOT hold p.mu for its whole duration
// (it can't: respawn's own initialize round-trip acquires p.mu).
// Instead, Close marks the old plugin dead before respawn installs
// fresh state, so a caller racing the reload either observes
// dead==true and fails fast, or observes the live new child. The
// correlation-id counter (p.nextID) stays monotonic across the swap
// (M180), so even a late response from the old child cannot satisfy
// a new request. In-flight
// Invoke calls on the old child either complete (response arrives
// before shutdown processes) or fail with the death sentinel —
// either is observable to the caller, and the new child is
// already accepting requests by the time Reload returns.
func (p *Plugin) Reload(ctx context.Context) error {
	// Step 1: verify the binary STILL matches the pin and allowlist
	// before tearing the old child down. A failed pre-flight check
	// means we keep the old child running — failure-safe.
	if p.cfg.PinnedHash != "" {
		if err := VerifyPin(p.cfg.Path, p.cfg.PinnedHash); err != nil {
			return fmt.Errorf("plugin reload: %w", err)
		}
	}

	// Step 2: shut the existing child down. Best-effort — even on
	// failure, proceed to spawn the replacement (the old child is
	// still going to be killed by Close's grace timer).
	p.mu.Lock()
	oldReadDone := p.readDone
	p.mu.Unlock()
	_ = p.stop()
	// Join the old read loop before respawn reuses the struct (M560). Close reaps
	// the process, which shuts the old stdout pipe, so the loop's readFrame errors
	// and it returns promptly. Without this wait its trailing markDead ("read
	// stdout: file already closed") could land AFTER respawn resets p.dead/
	// deathErr — marking the brand-new child dead and failing initialize with a
	// phantom "connection lost". Bounded: the loop always closes its channel via
	// defer, even on panic.
	if oldReadDone != nil {
		<-oldReadDone
	}

	// Step 3: spawn a replacement using the same config. We bypass
	// the package-level Spawn function so we can mutate `p` in place
	// rather than returning a fresh struct.
	if err := p.launch(ctx); err != nil {
		return fmt.Errorf("plugin reload: %w", err)
	}
	return nil
}

type remoteTool struct {
	plugin     *Plugin
	def        toolapi.ToolDef
	remoteName string // name as the plugin knows it (no prefix)
}
