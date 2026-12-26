// SPDX-License-Identifier: MIT

// Package council owns the Council of Elders (M839) and the Conductor (M997):
// the default membership, which models speak when the multi-model panel is
// convened without an explicit panel, the Conductor roles auto-filled from it,
// and the live operations that convene the panel and run the Conductor.
package council

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"sort"
	"strings"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/contract/types"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// Member is one seat on the panel and the model that speaks for it. It is the
// contract type itself — not a copy of it — so the host hands its membership
// over without a field-by-field projection and the two sides cannot drift.
type Member = types.CouncilMember

// Store is the config store the membership persists to.
type Store interface {
	Load() error
	Set(name, value string)
	Remove(name string) bool
	Save() error
}

// Ports reads the kernel's default panel, replaces it live, opens the config
// store and looks models up in one catalog snapshot.
type Ports struct {
	Members    func() []Member
	SetMembers func([]Member)
	Store      func() Store
	Models     func() func(model string) bool
}

type Service struct{ ports Ports }

func New(ports Ports) *Service { return &Service{ports: ports} }

type MembersRequest struct{}

type MembersOutput struct {
	Members []Member `json:"members"`
	Count   int      `json:"count"`
}

func (s *Service) Members(_ context.Context, _ MembersRequest) (MembersOutput, error) {
	members := append([]Member{}, s.ports.Members()...)
	return MembersOutput{Members: members, Count: len(members)}, nil
}

type SetRequest struct {
	Members json.RawMessage `json:"members,omitempty"`
}

type SetOutput struct {
	Saved         bool     `json:"saved"`
	Applied       string   `json:"applied"`
	MemberCount   int      `json:"member_count"`
	UnknownModels []string `json:"unknown_models,omitempty"`
}

// Set replaces the default membership. Each entry needs a model; seats and
// models are trimmed. The models are persisted, in seat order, as
// AGEZT_COUNCIL_MEMBERS (removed when empty) and the panel applies live with a
// blank seat named after its position. Models the catalog does not know are
// reported, never refused.
func (s *Service) Set(_ context.Context, in SetRequest) (SetOutput, error) {
	if len(in.Members) == 0 {
		return SetOutput{}, errors.New("args.members required (array of {seat, model})")
	}
	var v any
	_ = json.Unmarshal(in.Members, &v)
	arr, ok := v.([]any)
	if !ok {
		return SetOutput{}, errors.New("args.members must be an array")
	}
	var parsed []Member
	for i, e := range arr {
		obj, ok := e.(map[string]any)
		if !ok {
			return SetOutput{}, fmt.Errorf("args.members[%d] must be an object {seat, model}", i)
		}
		seat, _ := obj["seat"].(string)
		model, _ := obj["model"].(string)
		if model == "" {
			return SetOutput{}, fmt.Errorf("args.members[%d].model is required", i)
		}
		parsed = append(parsed, Member{Seat: strings.TrimSpace(seat), Model: strings.TrimSpace(model)})
	}
	store := s.ports.Store()
	if store == nil {
		return SetOutput{}, errors.New("council config store unavailable")
	}
	if err := store.Load(); err != nil {
		return SetOutput{}, errors.New("load config: " + err.Error())
	}
	name := brand.EnvPrefix + "COUNCIL_MEMBERS"
	if len(parsed) == 0 {
		store.Remove(name)
	} else {
		sort.Slice(parsed, func(i, j int) bool { return parsed[i].Seat < parsed[j].Seat })
		models := make([]string, len(parsed))
		for i, m := range parsed {
			models[i] = m.Model
		}
		store.Set(name, strings.Join(models, ","))
	}
	if err := store.Save(); err != nil {
		return SetOutput{}, errors.New("save config: " + err.Error())
	}
	live := make([]Member, len(parsed))
	for i, m := range parsed {
		if m.Seat == "" {
			m.Seat = fmt.Sprintf("Elder %d", i+1)
		}
		live[i] = m
	}
	s.ports.SetMembers(live)
	known := s.ports.Models()
	var unknown []string
	seen := map[string]bool{}
	for _, m := range parsed {
		if seen[m.Model] {
			continue
		}
		seen[m.Model] = true
		if !known(m.Model) {
			unknown = append(unknown, m.Model)
		}
	}
	sort.Strings(unknown)
	return SetOutput{Saved: true, Applied: "live", MemberCount: len(parsed), UnknownModels: unknown}, nil
}

type RolesRequest struct{}

// RolesOutput is the Conductor's auto-filled role assignment: the panel's
// models taken round-robin for the thinker, worker and verifier, each empty
// when there is no panel.
type RolesOutput struct {
	Thinker         string   `json:"thinker"`
	Worker          string   `json:"worker"`
	Verifier        string   `json:"verifier"`
	AvailableModels []string `json:"available_models"`
	AutoFilled      bool     `json:"auto_filled"`
}

// Roles derives the Conductor's default roles from the default panel.
func (s *Service) Roles(_ context.Context, _ RolesRequest) (RolesOutput, error) {
	members := s.ports.Members()
	models := make([]string, 0, len(members))
	for _, m := range members {
		models = append(models, m.Model)
	}
	pick := func(i int) string {
		if len(models) == 0 {
			return ""
		}
		return models[i%len(models)]
	}
	return RolesOutput{Thinker: pick(0), Worker: pick(1), Verifier: pick(2), AvailableModels: models, AutoFilled: true}, nil
}

// Operations declares the read-only membership view and the audited
// replacement, both operator-only, on their Web UI routes, and the read-only
// Conductor role assignment, which has no route.
func Operations(provider func(context.Context) *Service) ([]app.Operation, error) {
	if provider == nil {
		return nil, errors.New("council provider required")
	}
	membersOut, err := schema.FromType(reflect.TypeFor[MembersOutput](), false)
	if err != nil {
		return nil, err
	}
	setOut, err := schema.FromType(reflect.TypeFor[SetOutput](), false)
	if err != nil {
		return nil, err
	}
	members, err := app.NewOperation(opapi.Spec{Name: opapi.CouncilMembers, ReadOnly: true, OutputSchema: membersOut, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in MembersRequest) (MembersOutput, error) {
		return provider(ctx).Members(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	set, err := app.NewOperation(opapi.Spec{Name: opapi.CouncilSet, OutputSchema: setOut, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"members":{"type":"array","items":{"type":"object","additionalProperties":true,"properties":{"seat":{"type":"string"},"model":{"type":"string"}}}}}}`)}, func(ctx context.Context, in SetRequest) (SetOutput, error) {
		return provider(ctx).Set(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	rolesOut, err := schema.FromType(reflect.TypeFor[RolesOutput](), false)
	if err != nil {
		return nil, err
	}
	roles, err := app.NewOperation(opapi.Spec{Name: opapi.ConductorRoles, ReadOnly: true, OutputSchema: rolesOut, Authz: opapi.PrimaryOnly, Tenancy: opapi.Primary, AllowUnknownInput: true}, func(ctx context.Context, in RolesRequest) (RolesOutput, error) {
		return provider(ctx).Roles(ctx, in)
	})
	if err != nil {
		return nil, err
	}
	return []app.Operation{members, set, roles}, nil
}
