// SPDX-License-Identifier: MIT

// Package chrome drives the Chrome, Edge or Chromium that is installed on this computer:
// it starts the browser without a window, speaks its DevTools protocol, runs a list of
// steps on a page and returns what the page shows. Nothing else has to be installed.
//
// All traffic of the browser goes through a proxy of its own (proxy.go), which refuses
// addresses that the network guard refuses. So a redirect, a script or a picture on a page
// cannot reach the user's network either, whatever name it uses.
package chrome
