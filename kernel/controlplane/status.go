// SPDX-License-Identifier: MIT

package controlplane

import (
	"context"

	"github.com/agezt/agezt/kernel/app/system"
)

func (s *Server) systemService(ctx context.Context) *system.Service {
	var tenants system.TenantCounter
	if s.tenants != nil {
		tenants = s.tenants
	}
	var tunnel func() *TunnelInfo
	if s.tunnelProvider != nil && !calledByTenant(ctx) { // it is the owner's way in
		tunnel = s.tunnelProvider()
	}
	return system.New(s.systemPorts(), tenants, s.httpBindings, s.channels, s.credChain).WithWaiting(func() (n int) {
		for _, q := range s.tenantQueues() {
			n += len(q.Broker.Pending())
		}
		return n
	}).WithTunnel(tunnel)
}
