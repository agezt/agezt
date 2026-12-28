// SPDX-License-Identifier: MIT

// Package browserapi is the contract about the browser sessions that agents keep on disk:
// what the daemon can say of one, and the port through which it lists and ends them. The
// browser tool owns the folders and is a plugin, which the kernel must not name.
package browserapi

import (
	"context"
	"errors"
)

// ErrNoSession is the answer for an id under which no browser session is kept.
var ErrNoSession = errors.New("there is no such browser session")

// ErrInUse is the answer when a browser has the session open.
var ErrInUse = errors.New("a browser has this session open; close its window, or wait until the agent is done, and try again")

// SignIn says that a window was opened in which a person could sign in. Whether they did,
// only the site knows.
type SignIn struct {
	Site   string `json:"site"`
	UnixMS int64  `json:"unix_ms"`
}

// Session is one browser session. It never holds an address or a cookie: both can be secret.
type Session struct {
	ID string `json:"id"`
	// SignIns are the sites that a person opened to sign in, the last one first.
	SignIns []SignIn `json:"sign_ins"`
	// Pages are the sites whose page an agent saved under a name.
	Pages []string `json:"pages"`
	// UsedMS is when a browser last had it open; 0 when that is not known.
	UsedMS int64 `json:"used_ms"`
	InUse  bool  `json:"in_use"`
}

// Sessions lists and ends the sessions.
type Sessions interface {
	// List returns the sessions, the one used last first.
	List(ctx context.Context) ([]Session, error)
	// End deletes a session with its cookies: whole, or not at all.
	End(ctx context.Context, id string) error
}
