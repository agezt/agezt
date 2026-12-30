// SPDX-License-Identifier: MIT

package controlplane

import (
	"context"
	"encoding/json"

	"github.com/agezt/agezt/kernel/app"
	apphealth "github.com/agezt/agezt/kernel/app/health"
	"github.com/agezt/agezt/kernel/contract/agentapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/journalview"
)

var healthOperations = func() []app.Operation {
	op, err := apphealth.Operation(func(ctx context.Context) (*apphealth.Service, apphealth.Caller) {
		s := ctx.Value(systemHostKey{}).(*Server)
		caller, _ := ctx.Value(appCallerKey{}).(opapi.Caller)
		return s.healthService(), s.callAs(caller)
	})
	if err != nil {
		panic(err)
	}
	return []app.Operation{op}
}()

func (s *Server) healthService() *apphealth.Service {
	s.healthOnce.Do(func() {
		s.health = apphealth.New(apphealth.Ports{
			Home:        s.baseDir,
			Journal:     func() journalview.Reader { return s.journalPorts().Events },
			Profiles:    func() []agentapi.Profile { return s.rosterPorts().List() },
			HasProvider: func() bool { return s.providerPorts().Ready() },
			ModelWarnings: func(model string) ([]string, bool) {
				_, m := s.catalogPorts().Snapshot().FindModel(model)
				if m == nil {
					return nil, false
				}
				return m.AgentWarnings(), true
			},
		})
	})
	return s.health
}

// callAs runs operations with the credential of a caller that was let in already,
// and gives the answers the way a client reads them.
func (s *Server) callAs(caller opapi.Caller) apphealth.Caller {
	return func(ctx context.Context, op string, args map[string]any) (map[string]any, error) {
		raw, err := json.Marshal(args)
		if err != nil {
			return nil, err
		}
		if args == nil {
			raw = nil
		}
		out, err := s.operations.Dispatch(ctx, caller, op, raw, nil)
		if err != nil {
			return nil, err
		}
		if raw, err = json.Marshal(out); err != nil {
			return nil, err
		}
		var res map[string]any
		return res, json.Unmarshal(raw, &res)
	}
}
