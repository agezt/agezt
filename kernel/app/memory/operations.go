// SPDX-License-Identifier: MIT
package memory

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/memoryapi"
	"github.com/agezt/agezt/kernel/contract/opapi"
)

// dryRun reads the family's own dry-run flag: a flag that was not sent means
// "only report", a boolean is the flag, and a string is the flag's own
// spelling — "false" and "0" are off, and anything else is on.
//
// The flag's type is the door's business: the row says a boolean or the
// string a query string carries for one, and the door refuses everything else
// before the family ever reads it.
func dryRun(flag opapi.BoolFlag) bool {
	if !flag.Present() {
		return true
	}
	if flag.IsText() {
		return !(flag.Text() == "false" || flag.Text() == "0")
	}
	value, _ := flag.Value().(bool)
	return value
}

// days reads the family's own age: a number of days, or the string a query
// string carries for one — and a string that is not digits is no age at all.
func days(flag opapi.NumberFlag) int {
	switch value := flag.Value().(type) {
	case float64:
		return int(value)
	case string:
		number := 0
		for _, r := range value {
			if r < '0' || r > '9' {
				return 0
			}
			number = number*10 + int(r-'0')
		}
		return number
	}
	return 0
}

// logPage reads the log page: twenty rows unless a number was asked for,
// never fewer than one and never more than a thousand; the window is the
// daemon clock minus the asked-for span.
func logPage(in opapi.MemoryLogRequest) LogInput {
	limit := 20
	if in.Limit.Present() {
		limit = int(in.Limit.Number())
	}
	if limit < 1 {
		limit = 1
	}
	if limit > 1000 {
		limit = 1000
	}
	var since int64
	if in.SinceMS.Present() {
		since = int64(in.SinceMS.Number())
	}
	var cutoff int64
	if since > 0 {
		cutoff = time.Now().UnixMilli() - since
	}
	return LogInput{Limit: limit, CutoffMS: cutoff, Cursor: in.Cursor, OpFilter: in.Op}
}

func bind[I, O any](operations *[]app.Operation, spec opapi.Spec, handler func(context.Context, I) (O, error)) error {
	spec.AllowUnknownInput = true
	operation, err := app.NewOperation(spec, handler)
	if err == nil {
		*operations = append(*operations, operation)
	}
	return err
}

func Operations(service func(context.Context) *Service, distillation func(context.Context) *Distillation, logs func(context.Context) *LogService) ([]app.Operation, error) {
	if service == nil || distillation == nil || logs == nil {
		return nil, errors.New("memory service providers required")
	}
	var operations []app.Operation
	bindings := []func() error{
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryGet, ReadOnly: true}, func(ctx context.Context, in opapi.MemoryRecordRequest) (GetOutput, error) {
				if strings.TrimSpace(in.ID) == "" {
					return GetOutput{}, errors.New("args.id required")
				}
				return service(ctx).Get(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryList, ReadOnly: true}, func(ctx context.Context, in opapi.MemoryListRequest) (ListOutput, error) {
				prepared, err := service(ctx).PrepareList(ctx)
				if err != nil {
					return ListOutput{}, err
				}
				return prepared.Page(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemorySearch, ReadOnly: true}, func(ctx context.Context, in opapi.MemorySearchRequest) (SearchOutput, error) {
				if strings.TrimSpace(in.Query) == "" {
					return SearchOutput{}, errors.New("args.query required")
				}
				return service(ctx).Search(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryFindRelated, ReadOnly: true}, func(ctx context.Context, in opapi.MemoryRelatedRequest) (SearchOutput, error) {
				if strings.TrimSpace(in.ID) == "" {
					return SearchOutput{}, errors.New("args.id required")
				}
				return service(ctx).FindRelated(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryAdd}, func(ctx context.Context, in opapi.MemoryRememberRequest) (RememberOutput, error) {
				if in.Content == "" {
					return RememberOutput{}, errors.New("args.content required")
				}
				return service(ctx).Remember(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemorySupersede}, func(ctx context.Context, in opapi.MemorySupersedeRequest) (SupersedeOutput, error) {
				if in.OldID == "" {
					return SupersedeOutput{}, errors.New("args.old_id required")
				}
				if in.Content == "" {
					return SupersedeOutput{}, errors.New("args.content required")
				}
				return service(ctx).Supersede(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryForget}, func(ctx context.Context, in opapi.MemoryRecordRequest) (ForgetOutput, error) {
				if strings.TrimSpace(in.ID) == "" {
					return ForgetOutput{}, errors.New("args.id required")
				}
				return service(ctx).Forget(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryPromote}, func(ctx context.Context, in opapi.MemoryRecordRequest) (PromoteOutput, error) {
				if strings.TrimSpace(in.ID) == "" {
					return PromoteOutput{}, errors.New("args.id required")
				}
				return service(ctx).Promote(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryBulkForget}, func(ctx context.Context, in opapi.MemoryBulkForgetRequest) (BulkForgetOutput, error) {
				ids := make([]string, 0, len(in.IDs.Members()))
				for _, id := range in.IDs.Members() {
					if id = strings.TrimSpace(id); id != "" {
						ids = append(ids, id)
					}
				}
				return service(ctx).BulkForget(ctx, ids)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryPrune}, func(ctx context.Context, in opapi.MemoryPruneRequest) (PruneOutput, error) {
				return service(ctx).Prune(ctx, PruneInput{OlderThanDays: days(in.OlderThanDays), DryRun: dryRun(in.DryRun)})
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryTidy}, func(ctx context.Context, in opapi.MemoryMaintenanceRequest) (TidyOutput, error) {
				return service(ctx).Tidy(ctx, HygieneInput{DryRun: dryRun(in.DryRun)})
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryAudit, ReadOnly: true, Authz: opapi.OwnTenant, Tenancy: opapi.CallerTenant}, func(ctx context.Context, _ opapi.MemoryAuditRequest) (memoryapi.AuditReport, error) {
				return service(ctx).Audit(ctx, struct{}{})
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryClean, Authz: opapi.OwnTenant, Tenancy: opapi.CallerTenant}, func(ctx context.Context, in opapi.MemoryMaintenanceRequest) (memoryapi.CleanReport, error) {
				return service(ctx).Clean(ctx, HygieneInput{DryRun: dryRun(in.DryRun)})
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryLog, ReadOnly: true, Authz: opapi.OwnTenant, Tenancy: opapi.CallerTenant}, func(ctx context.Context, in opapi.MemoryLogRequest) (LogOutput, error) {
				return logs(ctx).Log(ctx, logPage(in))
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.MemoryConsolidate}, func(ctx context.Context, in opapi.MemoryDistillRequest) (ConsolidateOutput, error) {
				return distillation(ctx).Consolidate(ctx, in)
			})
		},
		func() error {
			return bind(&operations, opapi.Spec{Name: opapi.ProfileRebuild}, func(ctx context.Context, in opapi.MemoryDistillRequest) (ProfileOutput, error) {
				return distillation(ctx).RebuildProfile(ctx, in)
			})
		},
	}
	for _, binding := range bindings {
		if err := binding(); err != nil {
			return nil, err
		}
	}
	return operations, nil
}
