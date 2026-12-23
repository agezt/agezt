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

// AllowForRun keeps a grant of capability for the rest of one run and its
// sub-agents. A request that names no run keeps nothing.
func (r *Registry) AllowForRun(runID, capability string) {
	if runID == "" || capability == "" {
		return
	}
	now := r.now()
	r.mu.Lock()
	defer r.mu.Unlock()
	for id, g := range r.runGrants {
		if now.Sub(g.at) > runGrantTTL {
			delete(r.runGrants, id)
		}
	}
	g := r.runGrants[runID]
	if g == nil {
		g = &runGrant{caps: map[string]bool{}}
		r.runGrants[runID] = g
	}
	g.at = now
	g.caps[capability] = true
}

// RunAllowed reports whether capability was allowed for the rest of this run.
func (r *Registry) RunAllowed(runID, capability string) bool {
	if runID == "" {
		return false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	g := r.runGrants[runID]
	return g != nil && r.now().Sub(g.at) <= runGrantTTL && g.caps[capability]
}
