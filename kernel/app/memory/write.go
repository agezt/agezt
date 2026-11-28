// SPDX-License-Identifier: MIT

package memory

import (
	"context"
	"errors"

	"github.com/agezt/agezt/kernel/contract/memoryapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

type RememberOutput struct {
	ID       string `json:"id"`
	Created  bool   `json:"created"`
	Type     string `json:"type"`
	Subject  string `json:"subject"`
	Evidence string `json:"evidence"`
}
type SupersedeOutput struct {
	NewID      string `json:"new_id"`
	OldID      string `json:"old_id"`
	Superseded bool   `json:"superseded"`
	Type       string `json:"type"`
	Subject    string `json:"subject"`
}
type ForgetOutput struct {
	Forgotten bool `json:"forgotten"`
}
type PromoteOutput struct {
	Promoted bool    `json:"promoted"`
	ID       string  `json:"id"`
	Subject  *string `json:"subject,omitempty"`
}
type BulkForgetOutput struct {
	Forgotten int `json:"forgotten"`
	NotFound  int `json:"not_found"`
}

func rememberSpec(in opapi.MemoryContentRequest) memoryapi.RememberSpec {
	tags := map[string]string{"source": "operator"}
	for key, value := range in.Tags.Values() {
		tags[key] = value
	}
	var halfLife int64
	if in.HalfLifeMS > 0 {
		halfLife = int64(in.HalfLifeMS)
	}
	return memoryapi.RememberSpec{Type: memoryapi.Type(in.Type), Subject: in.Subject, Content: in.Content,
		Tags: tags, Confidence: in.Confidence, Evidence: memoryapi.Evidence(in.Evidence), HalfLifeMS: halfLife,
		Actor: "operator", Force: true}
}

func (s *Service) Remember(ctx context.Context, in opapi.MemoryRememberRequest) (RememberOutput, error) {
	rec, created, err := s.manager.Remember(opapi.CorrelationFromContext(ctx), rememberSpec(in.MemoryContentRequest))
	if err != nil {
		return RememberOutput{}, err
	}
	return RememberOutput{ID: rec.ID, Created: created, Type: string(rec.Type), Subject: rec.Subject, Evidence: string(rec.Evidence)}, nil
}

func (s *Service) Supersede(ctx context.Context, in opapi.MemorySupersedeRequest) (SupersedeOutput, error) {
	rec, err := s.manager.Supersede(opapi.CorrelationFromContext(ctx), in.OldID, rememberSpec(in.MemoryContentRequest))
	if err != nil {
		return SupersedeOutput{}, err
	}
	return SupersedeOutput{NewID: rec.ID, OldID: in.OldID, Superseded: rec.ID != in.OldID, Type: string(rec.Type), Subject: rec.Subject}, nil
}

func (s *Service) Forget(ctx context.Context, in opapi.MemoryRecordRequest) (ForgetOutput, error) {
	ok, err := s.manager.Forget(opapi.CorrelationFromContext(ctx), in.ID)
	if err != nil {
		return ForgetOutput{}, err
	}
	return ForgetOutput{Forgotten: ok}, nil
}

func (s *Service) Promote(ctx context.Context, in opapi.MemoryRecordRequest) (PromoteOutput, error) {
	rec, found, err := s.manager.Promote(opapi.CorrelationFromContext(ctx), in.ID)
	if err != nil {
		return PromoteOutput{}, err
	}
	out := PromoteOutput{Promoted: found, ID: in.ID}
	if found {
		out.Subject = &rec.Subject
	}
	return out, nil
}

func (s *Service) BulkForget(ctx context.Context, ids []string) (BulkForgetOutput, error) {
	if len(ids) > 500 {
		return BulkForgetOutput{}, errors.New("args.ids exceeds 500 — use smaller batches")
	}
	var out BulkForgetOutput
	for _, id := range ids {
		ok, err := s.manager.Forget(opapi.CorrelationFromContext(ctx), id)
		if err != nil {
			return BulkForgetOutput{}, err
		}
		if ok {
			out.Forgotten++
		} else {
			out.NotFound++
		}
	}
	return out, nil
}
