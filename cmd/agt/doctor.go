// SPDX-License-Identifier: MIT

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/internal/paths"
	"github.com/agezt/agezt/kernel/app/health"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/controlplane"
	"github.com/agezt/agezt/kernel/journal"
)

func cmdDoctor(args []string, stdout, stderr io.Writer) int {
	asJSON := false
	strict := false
	repair := false
	for _, a := range args {
		switch a {
		case "--json":
			asJSON = true
		case "--strict":
			strict = true
		case "--repair":
			repair = true
		case "-h", "--help":
			fmt.Fprintf(stdout, "usage: %s doctor [--json] [--strict] [--repair]\n", brand.CLI)
			fmt.Fprintf(stdout, "preflight health check: base dir, memory store, daemon, version skew, journal, tools\n")
			fmt.Fprintf(stdout, "  --strict  exit non-zero on warnings too (not just failures)\n")
			fmt.Fprintf(stdout, "  --repair  repair startup-blocking local store files and pause noisy schedules\n")
			return 0
		default:
			fmt.Fprintf(stderr, "%s doctor: unexpected arg %q\n", brand.CLI, a)
			return 2
		}
	}

	checks := runDoctorChecks(doctorOptions{Repair: repair})

	if asJSON {
		return renderDoctorJSON(checks, strict, stdout)
	}
	return renderDoctorText(checks, strict, stdout)
}

// doctorExitCode maps the worst check status to a process exit code. A FAIL is
// always non-zero; a WARN is non-zero only under --strict (warnings are advisories
// by default, but a monitoring/CI caller can opt into treating them as actionable).
func doctorExitCode(worst health.Status, strict bool) int {
	if worst == health.StatusFail || (strict && worst == health.StatusWarn) {
		return 1
	}
	return 0
}

type doctorOptions struct {
	Repair bool
}

// journalVerifyTimeout is long: the whole journal is read.
const journalVerifyTimeout = 5 * time.Minute

// runDoctorChecks makes the checks and returns them in display order: what this
// side can see, then the daemon's own list, which the console shows too.
func runDoctorChecks(opts doctorOptions) []health.Check {
	base, baseErr := paths.BaseDir()
	checks := []health.Check{checkBaseDir(base, baseErr)}
	if baseErr != nil {
		return append(checks, health.Fail("daemon", "cannot be looked for without its folder", "correct the line above first"))
	}
	checks = append(checks, checkMemoryStoreFile(base, opts.Repair))
	checks = append(checks, checkSetupFiles(base, opts.Repair)...)
	checks = append(checks, checkPlugins())
	if c, show := checkTenantPeers(strings.TrimSpace(os.Getenv(brand.EnvPrefix + "TENANT_PEERS"))); show {
		checks = append(checks, c)
	}

	// Probe the recorded control-plane address. This surfaces *which* daemon
	// the CLI reaches (so a stray second instance is visible) and tells a
	// stale socket (recorded, dead) apart from no socket at all.
	addr, alive := controlplane.ProbeExisting(base)
	switch {
	case addr == "":
		return append(checks, health.Fail("daemon", "not running",
			fmt.Sprintf("start it: %s", brand.Binary)))
	case !alive:
		return append(checks, health.Fail("daemon", "was at "+addr+", but nothing answers there",
			fmt.Sprintf("it stopped without saying so; start it again: %s", brand.Binary)))
	}
	client, err := controlplane.NewClient(base)
	if err != nil {
		return append(checks, health.Fail("daemon", "cannot be reached: "+err.Error(),
			fmt.Sprintf("start it: %s", brand.Binary)))
	}
	status, err := callWithin(client, 5*time.Second)(context.Background(), opapi.Status, nil)
	if err != nil {
		return append(checks, health.Fail("daemon", "does not answer as it should: "+err.Error(),
			fmt.Sprintf("is the daemon healthy? try `%s status`", brand.CLI)))
	}
	checks = append(checks, health.Pass("daemon", "running at "+addr), checkVersionSkew(status))

	journalCheck := make(chan health.Check, 1)
	go func() {
		journalCheck <- checkJournal(callWithin(client, journalVerifyTimeout), status, setAsideParts(base))
	}()
	theirs := daemonChecks(callWithin(client, 15*time.Second))
	if opts.Repair {
		theirs = health.Repair(context.Background(), callWithin(client, 2*time.Minute), theirs)
	}
	return append(append(checks, <-journalCheck), theirs...)
}

// callWithin gives each call its own time: a slow one must not use up the others'.
func callWithin(client *controlplane.Client, limit time.Duration) health.Caller {
	return func(ctx context.Context, op string, args map[string]any) (map[string]any, error) {
		ctx, cancel := context.WithTimeout(ctx, limit)
		defer cancel()
		return client.Call(ctx, op, args)
	}
}

// daemonChecks asks the daemon for its own checks.
func daemonChecks(call health.Caller) []health.Check {
	const name = "daemon checks"
	res, err := call(context.Background(), opapi.HealthCheck, nil)
	if err != nil {
		if msg := err.Error(); strings.Contains(msg, "unknown") && strings.Contains(msg, opapi.HealthCheck) {
			// It does not know the operation: `agt` was updated and it was not restarted.
			return []health.Check{health.Warn(name, "the running daemon is older than this "+brand.CLI+" and cannot check itself",
				fmt.Sprintf("restart it: `%s shutdown`, then `%s`", brand.CLI, brand.Binary))}
		}
		return []health.Check{health.Fail(name, "could not be made: "+err.Error(), fmt.Sprintf("is the daemon healthy? try `%s status`", brand.CLI))}
	}
	var out health.Output
	raw, err := json.Marshal(res)
	if err == nil {
		err = json.Unmarshal(raw, &out)
	}
	if err != nil {
		return []health.Check{health.Fail(name, "could not be read: "+err.Error(), "")}
	}
	return out.Checks
}

// setAsideParts lists what the journal put aside because it was damaged.
func setAsideParts(base string) []string {
	files, _ := filepath.Glob(filepath.Join(base, "journal", "*"+journal.QuarantineMarker+"*"))
	return files
}

func checkJournal(call health.Caller, status map[string]any, aside []string) health.Check {
	const name = "journal"
	_, err := call(context.Background(), opapi.JournalVerify, nil)
	switch {
	case err == nil && len(aside) > 0:
		return health.Warn(name, fmt.Sprintf("in order up to entry %d, but %d damaged part(s) had to be set aside, and what they hold is missing from the history", intOfStatus(status["journal_head"]), len(aside)),
			fmt.Sprintf("keep %s; `%s journal grep journal.recovered` says when and why. Once you moved the file elsewhere this line goes away", strings.Join(aside, ", "), brand.CLI))
	case err == nil:
		return health.Pass(name, fmt.Sprintf("complete and unchanged up to entry %d", intOfStatus(status["journal_head"])))
	case errors.Is(err, context.DeadlineExceeded) || errors.Is(err, os.ErrDeadlineExceeded):
		return health.Warn(name, "checking it took too long", fmt.Sprintf("run `%s journal verify` when the daemon is less busy", brand.CLI))
	default:
		return health.Fail(name, "does not check out: "+err.Error(),
			"somebody may have changed it, or a part is missing; find out before you rely on it")
	}
}

func renderDoctorText(checks []health.Check, strict bool, stdout io.Writer) int {
	worst := health.StatusOK
	var nOK, nWarn, nFail int
	fmt.Fprintf(stdout, "%s doctor:\n", brand.CLI)
	for _, c := range checks {
		fmt.Fprintf(stdout, "  [%-4s] %-16s : %s\n", c.Status, c.Name, c.Detail)
		if c.Hint != "" && c.Status != health.StatusOK {
			fmt.Fprintf(stdout, "           ↳ %s\n", c.Hint)
		}
		switch c.Status {
		case health.StatusOK:
			nOK++
		case health.StatusWarn:
			nWarn++
		case health.StatusFail:
			nFail++
		}
		if c.Status.Worse(worst) {
			worst = c.Status
		}
	}
	fmt.Fprintf(stdout, "\nsummary: %d ok, %d %s, %d failed\n",
		nOK, nWarn, plural(nWarn, "warning", "warnings"), nFail)
	// Under --strict, point out that the warnings are what produced the non-zero
	// exit, so the operator isn't left wondering why a warning-only run "failed".
	if strict && worst == health.StatusWarn {
		fmt.Fprintf(stdout, "strict: a warning counts as a failure (exit 1)\n")
	}
	return doctorExitCode(worst, strict)
}

func renderDoctorJSON(checks []health.Check, strict bool, stdout io.Writer) int {
	worst := health.StatusOK
	for _, c := range checks {
		if c.Status.Worse(worst) {
			worst = c.Status
		}
	}
	exit := doctorExitCode(worst, strict)
	out := map[string]any{
		"checks":  checks,
		"healthy": worst != health.StatusFail,
		"worst":   worst,
		"strict":  strict,
		// ok reflects the exit verdict under the chosen mode: false when this run
		// will exit non-zero (a FAIL, or a WARN under --strict).
		"ok": exit == 0,
	}
	enc := json.NewEncoder(stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(out)
	return exit
}
