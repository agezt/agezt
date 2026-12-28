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

// SignInWindow is the browser window that the owner opened last to sign in for the agents.
type SignInWindow struct {
	Session  string `json:"session"`
	Site     string `json:"site"`
	OpenedMS int64  `json:"opened_ms"`
	Open     bool   `json:"open"`
	// Problem says why the sign-in was not kept, or may be missing.
	Problem string `json:"problem"`
}

// SignInDesk is where the owner opens a window without an agent asking for it.
type SignInDesk struct {
	// Computer is the one on whose screen the window opens.
	Computer string `json:"computer"`
	// Unavailable says why no window can be opened; empty when one can.
	Unavailable string        `json:"unavailable"`
	Last        *SignInWindow `json:"last,omitempty"`
}

// OwnerSignIn lets the owner sign in for the agents before one needs it.
type OwnerSignIn interface {
	Desk() SignInDesk
	// Open starts the window and does not wait for it. An empty session gets its name from
	// the site.
	Open(ctx context.Context, address, session string) (SignInWindow, error)
}
