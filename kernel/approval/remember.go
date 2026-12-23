// SPDX-License-Identifier: MIT

package approval

import "time"

// runGrantTTL bounds how long an "allow for this run" answer is kept. The
// registry does not see runs end, so old answers are dropped by age; a run
// still going after this asks again.
const runGrantTTL = 24 * time.Hour

type runGrant struct {
	at   time.Time
	caps map[string]bool
}

// Get returns the pending request with this id.
func (r *Registry) Get(id string) (Request, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	p, ok := r.entries[id]
	if !ok {
		return Request{}, false
	}
	return cloneRequest(p.req), true
}

// AllowForRun keeps a grant of capability for the rest of one run. A request
// with no correlation id names no run, so nothing is kept.
func (r *Registry) AllowForRun(correlationID, capability string) {
	if correlationID == "" || capability == "" {
		return
	}
	now := r.now()
	r.mu.Lock()
	defer r.mu.Unlock()
	for corr, g := range r.runGrants {
		if now.Sub(g.at) > runGrantTTL {
			delete(r.runGrants, corr)
		}
	}
	g := r.runGrants[correlationID]
	if g == nil {
		g = &runGrant{caps: map[string]bool{}}
		r.runGrants[correlationID] = g
	}
	g.at = now
	g.caps[capability] = true
}

// RunAllowed reports whether capability was allowed for the rest of this run.
func (r *Registry) RunAllowed(correlationID, capability string) bool {
	if correlationID == "" {
		return false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	g := r.runGrants[correlationID]
	return g != nil && r.now().Sub(g.at) <= runGrantTTL && g.caps[capability]
}
