// SPDX-License-Identifier: MIT

package controlplane

import (
	"github.com/agezt/agezt/kernel/app/system"
)

func (s *Server) systemService() *system.Service {
	var tenants system.TenantCounter
	if s.tenants != nil {
		tenants = s.tenants
	}
	return system.New(s.systemPorts(), tenants, s.httpBindings, s.channels, s.credChain).WithWaiting(func() (n int) {
		for _, q := range s.tenantQueues() {
			n += len(q.Broker.Pending())
		}
		return n
	})
}
