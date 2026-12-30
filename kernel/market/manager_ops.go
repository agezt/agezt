package market

// Provenance: SPDX-License-Identifier: MIT market listing + install + uninstall
//             path: Listing struct + List + Show (the catalogue accessors) + Install
//             + promoteToActive (the install path) + Uninstall. Extracted from
//             manager.go during the Day-208 god-file split. Public API unchanged.

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/agezt/agezt/kernel/contract/marketapi"
	"github.com/agezt/agezt/kernel/contract/skillapi"
)

// Listing is a catalogue row joined with install state, for the UI/CLI.
//
// The row itself lives in the contract layer (kernel/contract/marketapi) —
// the manager's port carries it. The name stays here as an alias, so every
// existing caller is unchanged.
type Listing = marketapi.Listing

// List returns every catalogued pack across marketplaces, joined with install
// state. Optional query filters by name/description/category/tags.
func (m *Manager) List(query string) ([]Listing, error) {
	installed, err := m.store.Installed()
	if err != nil {
		return nil, err
	}
	byName := map[string]InstalledPack{}
	for _, ip := range installed {
		byName[ip.Name] = ip
	}
	var out []Listing
	for _, mp := range m.lib.Marketplaces() {
		entries := append([]MarketplaceEntry(nil), mp.Packs...)
		sortEntries(entries)
		for _, e := range entries {
			if !matchesQuery(e, query) {
				continue
			}
			l := Listing{MarketplaceEntry: e, Marketplace: mp.Name, Builtin: mp.Builtin}
			if ip, ok := byName[e.Name]; ok {
				l.Installed = true
				// Strictly newer, not merely different: string inequality would
				// offer a DOWNGRADE (or a prerelease of an installed release)
				// as an update the moment the catalogue rolled back.
				l.UpdateAvailable = CompareVersions(e.Version, ip.Version) > 0
			}
			out = append(out, l)
		}
	}
	return out, nil
}

// Show resolves a pack's full contents plus its install state.
func (m *Manager) Show(marketplace, name string) (Pack, InstalledPack, bool, error) {
	p, err := m.lib.ResolvePack(marketplace, name, "")
	if err != nil {
		return Pack{}, InstalledPack{}, false, err
	}
	ip, installed, err := m.store.InstalledByName(name)
	if err != nil {
		return Pack{}, InstalledPack{}, false, err
	}
	return p, ip, installed, nil
}

// Install materializes a pack: its skills into the Forge (promoted active), its
// MCP servers into the registry, and its tool requirements reported (never
// host-installed silently). emit (nil-safe) streams progress. Returns the
// recorded install. Idempotent: re-installing updates the record.
func (m *Manager) Install(corr, marketplace, name, version string, emit func(Event)) (InstalledPack, error) {
	return m.InstallContext(context.Background(), corr, marketplace, name, version, func(e Event) error {
		if emit != nil {
			emit(e)
		}
		return nil
	})
}

// InstallContext stops before subsequent effects when its caller or progress sink fails.
// Already materialized resources are not rolled back.
func (m *Manager) InstallContext(ctx context.Context, corr, marketplace, name, version string, emit func(Event) error) (InstalledPack, error) {
	send := func(e Event) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if emit != nil {
			return emit(e)
		}
		return nil
	}
	if err := ctx.Err(); err != nil {
		return InstalledPack{}, err
	}
	var rec InstalledPack
	if m.skills == nil || m.mcp == nil {
		return InstalledPack{}, fmt.Errorf("market: install requires live skill+mcp subsystems")
	}
	p, err := m.lib.ResolvePack(marketplace, name, version)
	if err != nil {
		return InstalledPack{}, err
	}
	if err := p.Validate(); err != nil {
		return InstalledPack{}, err
	}

	// Refuse a silent downgrade. The install record is keyed by pack name, so
	// recording an older pack over an installed newer one rewrites provenance
	// with no error anywhere — and List, which orders versions, would then
	// report nothing to update. The agent tool always installs the catalogued
	// version, so a marketplace that rolled back would downgrade every
	// agent-initiated install invisibly. Uninstall reverses the installed
	// footprint first; that is the supported rollback path.
	if ip, ok, err := m.store.InstalledByName(p.Name); err != nil {
		return InstalledPack{}, err
	} else if ok && CompareVersions(p.Version, ip.Version) < 0 {
		return InstalledPack{}, fmt.Errorf("market: %s is installed at %s; refusing downgrade to %s (uninstall first)", p.Name, ip.Version, p.Version)
	}

	// Trust: verify a present signature; unsigned is allowed but flagged.
	unsigned := !m.isBuiltin(marketplace, p)
	if m.verify != nil {
		signed, verr := m.verify(p)
		if verr != nil {
			return InstalledPack{}, fmt.Errorf("market: signature verification failed for %q: %w", p.Name, verr)
		}
		unsigned = unsigned && !signed
	}

	// Security review — informational, never a wall (default-allow): the report
	// streams to the operator and its verdict is recorded in provenance.
	vet := VetPack(p)
	if err := send(Event{Stage: "vet", Name: p.Name, OK: vet.Verdict != VerdictDanger, Detail: vet.Summary()}); err != nil {
		return rec, err
	}

	rec = InstalledPack{
		Name:        p.Name,
		Version:     p.Version,
		Marketplace: marketplace,
		InstalledMS: m.now(),
		Unsigned:    unsigned,
		VetVerdict:  vet.Verdict,
	}

	installed, err := m.store.Installed()
	if err != nil {
		return InstalledPack{}, err
	}

	// Skills → Forge.Create + promote to active (reuses the seed path's logic).
	for _, ps := range p.Skills {
		md, perr := skillapi.ParseSkillMD([]byte(ps.SkillMD))
		if perr != nil {
			if err := send(Event{Stage: "skill", OK: false, Detail: perr.Error()}); err != nil {
				return rec, errors.Join(fmt.Errorf("market: parse skill in %q: %w", p.Name, perr), err)
			}
			return rec, fmt.Errorf("market: parse skill in %q: %w", p.Name, perr)
		}
		if err := ctx.Err(); err != nil {
			return rec, err
		}
		sk, created, cerr := m.skills.Create(corr, skillapi.CreateSpec{
			Name:          md.Name,
			Description:   md.Description,
			Triggers:      md.Triggers,
			Body:          md.Body,
			ToolsRequired: md.ToolsRequired,
			Resources:     ps.Resources,
		})
		if cerr != nil {
			if err := send(Event{Stage: "skill", Name: md.Name, OK: false, Detail: cerr.Error()}); err != nil {
				return rec, errors.Join(fmt.Errorf("market: install skill %q: %w", md.Name, cerr), err)
			}
			return rec, fmt.Errorf("market: install skill %q: %w", md.Name, cerr)
		}
		if err := m.promoteToActiveContext(ctx, corr, sk); err != nil {
			if ctx.Err() != nil {
				return rec, err
			}
			sinkErr := send(Event{Stage: "skill", Name: md.Name, OK: false, Detail: err.Error()})
			return rec, errors.Join(fmt.Errorf("market: activate skill %q: %w", md.Name, err), sinkErr)
		}
		rec.SkillIDs = append(rec.SkillIDs, sk.ID)
		if !created && sk.Status == skillapi.StatusActive && !broughtBy(installed, sk.ID, skillsOf) {
			rec.KeptSkillIDs = append(rec.KeptSkillIDs, sk.ID)
		}
		if err := send(Event{Stage: "skill", Name: md.Name, OK: true, Detail: "active"}); err != nil {
			return rec, err
		}
	}

	// MCP servers → registry (validated by AddMCPServer too).
	for _, srv := range p.MCPServers {
		if err := ctx.Err(); err != nil {
			return rec, err
		}
		if f, ok := m.mcp.(mcpFinder); ok {
			if _, there := f.MCPServer(srv.Name); there {
				// It may carry the owner's own keys and settings.
				rec.MCPServers = append(rec.MCPServers, srv.Name)
				if !broughtBy(installed, srv.Name, serversOf) {
					rec.KeptMCPServers = append(rec.KeptMCPServers, srv.Name)
				}
				if err := send(Event{Stage: "mcp", Name: srv.Name, OK: true, Detail: "already set up, left as it is"}); err != nil {
					return rec, err
				}
				continue
			}
		}
		added, aerr := m.mcp.AddMCPServer(corr, srv)
		if aerr != nil {
			if err := send(Event{Stage: "mcp", Name: srv.Name, OK: false, Detail: aerr.Error()}); err != nil {
				return rec, errors.Join(fmt.Errorf("market: add mcp %q: %w", srv.Name, aerr), err)
			}
			return rec, fmt.Errorf("market: add mcp %q: %w", srv.Name, aerr)
		}
		rec.MCPServers = append(rec.MCPServers, added.Name)
		if err := send(Event{Stage: "mcp", Name: added.Name, OK: true, Detail: "registered"}); err != nil {
			return rec, err
		}
	}

	// Tool requirements are reported, not host-installed (host exec needs consent).
	for _, t := range p.ToolRequirements {
		rec.ToolReqs = append(rec.ToolReqs, t)
		if err := send(Event{Stage: "tool", Name: t, OK: true, Detail: "required — install in Toolbox"}); err != nil {
			return rec, err
		}
	}

	if err := ctx.Err(); err != nil {
		return rec, err
	}
	if err := m.store.RecordInstall(rec); err != nil {
		return rec, err
	}
	detail := fmt.Sprintf("%d skill(s), %d mcp, %d tool req", len(rec.SkillIDs), len(rec.MCPServers), len(rec.ToolReqs))
	if unsigned {
		detail += " · unsigned"
	}
	if err := send(Event{Stage: "done", Name: p.Name, OK: true, Detail: detail}); err != nil {
		return rec, err
	}
	return rec, nil
}

// isBuiltin reports whether the pack is one of those that come inside agezt: the library
// gives them first, and nobody else can have made them.
func (m *Manager) isBuiltin(marketplace string, p Pack) bool {
	if marketplace != "" && marketplace != MarketplaceOfficial {
		return false
	}
	return slices.ContainsFunc(m.lib.Marketplaces(), func(mp Marketplace) bool {
		return mp.Builtin && slices.ContainsFunc(mp.Packs, func(e MarketplaceEntry) bool { return e.Name == p.Name && e.Version == p.Version })
	})
}

func skillsOf(p InstalledPack) (all, kept []string)  { return p.SkillIDs, p.KeptSkillIDs }
func serversOf(p InstalledPack) (all, kept []string) { return p.MCPServers, p.KeptMCPServers }

// broughtBy reports whether one of the packs brought the skill or server into this home.
func broughtBy(packs []InstalledPack, ref string, of func(InstalledPack) (all, kept []string)) bool {
	return slices.ContainsFunc(packs, func(p InstalledPack) bool {
		all, kept := of(p)
		return slices.Contains(all, ref) && !slices.Contains(kept, ref)
	})
}

// toRemove lists what only the pack rec brought and no other installed pack uses. What
// another pack uses goes over to that pack: the last one to leave takes it along.
func toRemove(packs []InstalledPack, rec InstalledPack, of func(InstalledPack) (all, kept []string)) []string {
	all, kept := of(rec)
	var out []string
	for _, ref := range all {
		used := slices.ContainsFunc(packs, func(p InstalledPack) bool {
			others, _ := of(p)
			return p.Name != rec.Name && slices.Contains(others, ref)
		})
		if !used && !slices.Contains(kept, ref) {
			out = append(out, ref)
		}
	}
	return out
}

func (m *Manager) promoteToActiveContext(ctx context.Context, corr string, sk skillapi.Skill) error {
	status := sk.Status
	for i := 0; i < 3 && status != skillapi.StatusActive; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		next, err := m.skills.Promote(corr, sk.ID)
		if err != nil {
			return err
		}
		if next == status {
			break
		}
		status = next
	}
	if status != skillapi.StatusActive {
		return fmt.Errorf("skill %q did not become active (status %q)", sk.ID, status)
	}
	return nil
}

// Uninstall reverses a pack's footprint via its recorded provenance: it
// quarantines the skills it installed and removes the MCP servers it added. It
// only touches what THIS pack brought, not what the home had before or another pack uses (best-effort; missing optional reverse
// APIs are skipped). Tool requirements are left alone (host tools are shared).
func (m *Manager) Uninstall(corr, name string, emit func(Event)) error {
	return m.UninstallContext(context.Background(), corr, name, func(e Event) error {
		if emit != nil {
			emit(e)
		}
		return nil
	})
}

// UninstallContext preserves best-effort reverse APIs while stopping after sink/caller errors.
func (m *Manager) UninstallContext(ctx context.Context, corr, name string, emit func(Event) error) error {
	send := func(e Event) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if emit != nil {
			return emit(e)
		}
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	rec, ok, err := m.store.InstalledByName(name)
	if err != nil {
		return err
	}
	if !ok {
		return fmt.Errorf("market: %q is not installed", name)
	}
	installed, err := m.store.Installed()
	if err != nil {
		return err
	}
	if q, ok := m.skills.(skillQuarantiner); ok {
		for _, id := range toRemove(installed, rec, skillsOf) {
			if err := ctx.Err(); err != nil {
				return err
			}
			if qerr := q.Quarantine(corr, id, "market uninstall "+name); qerr != nil {
				if err := send(Event{Stage: "skill", Name: id, OK: false, Detail: qerr.Error()}); err != nil {
					return errors.Join(qerr, err)
				}
			} else {
				if err := send(Event{Stage: "skill", Name: id, OK: true, Detail: "quarantined"}); err != nil {
					return err
				}
			}
		}
	}
	if r, ok := m.mcp.(mcpRemover); ok {
		for _, srv := range toRemove(installed, rec, serversOf) {
			if err := ctx.Err(); err != nil {
				return err
			}
			if _, rerr := r.RemoveMCPServer(corr, srv); rerr != nil {
				if err := send(Event{Stage: "mcp", Name: srv, OK: false, Detail: rerr.Error()}); err != nil {
					return errors.Join(rerr, err)
				}
			} else {
				if err := send(Event{Stage: "mcp", Name: srv, OK: true, Detail: "removed"}); err != nil {
					return err
				}
			}
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if _, err := m.store.RemoveInstall(name); err != nil {
		return err
	}
	if err := send(Event{Stage: "done", Name: name, OK: true, Detail: "uninstalled"}); err != nil {
		return err
	}
	return nil
}
