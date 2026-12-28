// SPDX-License-Identifier: MIT

package browser

import (
	"context"
	"encoding/json"

	"github.com/agezt/agezt/kernel/platform/netout"
	"github.com/agezt/agezt/plugins/tools/browser/chrome"
)

// runChrome does what the driver does with the browser that is installed here.
func (t *ActionTool) runChrome(ctx context.Context, run actionRunSpec) (actionRunOutput, error) {
	var spec chrome.Spec
	if err := json.Unmarshal(run.Spec, &spec); err != nil {
		return actionRunOutput{}, err
	}
	res, err := chrome.Run(ctx, spec, chrome.Options{
		Program: t.Program,
		Guard:   netout.Egress{AllowLoopback: t.AllowLoopback, AllowPrivate: t.AllowPrivate, OnBlock: t.OnBlock}.Guard(),
		Allow:   t.validateURL,
	})
	if err != nil {
		return actionRunOutput{}, err
	}
	out, err := json.Marshal(res)
	return actionRunOutput{Stdout: string(out)}, err
}
