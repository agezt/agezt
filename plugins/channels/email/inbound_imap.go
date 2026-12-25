// SPDX-License-Identifier: MIT

package email

// Provenance: Email channel: IMAP transport (dialIMAP + pollIMAP). Code extracted
//             from inbound.go during the Day-125 god-file split. Public API
//             unchanged.

import (
	"context"
	"slices"
	"time"

	"github.com/emersion/go-imap/v2"
	"github.com/emersion/go-imap/v2/imapclient"
)

func (c *Channel) dialIMAP() (*imapclient.Client, error) {
	switch c.inboxTLS {
	case "starttls":
		return imapclient.DialStartTLS(c.inboxAddr, nil)
	case "none":
		return imapclient.DialInsecure(c.inboxAddr, nil)
	default:
		return imapclient.DialTLS(c.inboxAddr, nil)
	}
}

const (
	// imapSessionTime bounds one visit to the mailbox.
	imapSessionTime = 5 * time.Minute
	// catchUp is how long ago a mail may have come and still be acted on, such as
	// while the daemon was down.
	catchUp = 24 * time.Hour
)

// pollIMAP fetches the unread mail of the allowed senders. The mailbox may be one
// that a person reads too, so everybody else's mail stays as it is, and unread.
func (c *Channel) pollIMAP(ctx context.Context) ([]inboundMail, error) {
	cl, err := c.dialIMAP()
	if err != nil {
		return nil, err
	}
	defer cl.Close()
	ctx, cancel := context.WithTimeout(ctx, imapSessionTime)
	defer cancel()
	defer context.AfterFunc(ctx, func() { _ = cl.Close() })() // the client knows no context
	if err := cl.Login(c.inboxUser, c.inboxPass).Wait(); err != nil {
		return nil, err
	}
	defer func() { _ = cl.Logout().Wait() }() // not "defer cl.Logout().Wait()", which logs out here
	if _, err := cl.Select("INBOX", nil).Wait(); err != nil {
		return nil, err
	}
	since := c.now().Add(-catchUp)
	data, err := cl.UIDSearch(&imap.SearchCriteria{
		NotFlag: []imap.Flag{imap.FlagSeen},
		Since:   since.Add(-24 * time.Hour), // the server looks at the day alone, in its own time zone
	}, nil).Wait()
	if err != nil {
		return nil, err
	}
	uids := data.AllUIDs()
	if len(uids) == 0 {
		return nil, nil
	}
	listed, err := cl.Fetch(imap.UIDSetNum(uids...), &imap.FetchOptions{UID: true, RFC822Size: true, InternalDate: true, Envelope: true}).Collect()
	if err != nil {
		return nil, err
	}
	listed = slices.DeleteFunc(listed, func(l *imapclient.FetchMessageBuffer) bool {
		return l.InternalDate.Before(since) || l.Envelope == nil || len(l.Envelope.From) != 1 || !c.allow.Allows(l.Envelope.From[0].Addr())
	})
	sizes := make([]int64, len(listed))
	for i, l := range listed {
		sizes[i] = l.RFC822Size
	}
	take, tooBig := takeBySize(sizes)
	var set, done imap.UIDSet
	for _, i := range take {
		set.AddNum(listed[i].UID)
		done.AddNum(listed[i].UID)
	}
	var out []inboundMail
	for _, i := range tooBig {
		done.AddNum(listed[i].UID)
		if c.verify { // without its text it is refused, and the sender hears why
			out = append(out, inboundMail{from: listed[i].Envelope.From[0].Addr(), subject: "(too big)"})
		}
	}
	if len(done) == 0 {
		return nil, nil
	}
	if len(take) == 0 {
		return out, c.markSeen(cl, done)
	}
	section := &imap.FetchItemBodySection{}
	msgs, err := cl.Fetch(set, &imap.FetchOptions{
		Envelope:    true,
		BodySection: []*imap.FetchItemBodySection{section},
	}).Collect()
	if err != nil {
		return nil, err
	}
	for _, mb := range msgs {
		raw := mb.FindBodySection(section)
		if len(raw) == 0 {
			continue
		}
		if m, ok := parseMail(raw); ok {
			out = append(out, m)
		}
	}
	// Mark fetched messages \Seen so they aren't reprocessed next poll.
	_ = c.markSeen(cl, done)
	return out, nil
}

func (c *Channel) markSeen(cl *imapclient.Client, set imap.UIDSet) error {
	return cl.Store(set, &imap.StoreFlags{Op: imap.StoreFlagsAdd, Flags: []imap.Flag{imap.FlagSeen}, Silent: true}, nil).Close()
}

// --- POP3 (stdlib net/textproto) ------------------------------------------

// popConn is a minimal POP3 session.
