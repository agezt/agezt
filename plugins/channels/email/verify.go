// SPDX-License-Identifier: MIT

package email

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"slices"
	"strings"
	"time"

	"github.com/emersion/go-msgauth/dkim"
	"golang.org/x/net/publicsuffix"

	"github.com/agezt/agezt/internal/brand"
	"github.com/agezt/agezt/kernel/channel"
	"github.com/agezt/agezt/kernel/event"
)

// VerifyOff is the Config.Verify that believes the From line.
const VerifyOff = "off"

const (
	maxSignatures  = 5 // checked per message
	keyLookupTime  = 10 * time.Second
	keyLookupTries = 3
	// A mail that waited is checked as soon as AGEZT starts. That can be before the
	// computer has a network, which a mail that arrives now proves that it has.
	keyLookupTriesAtStart = 60
	noticeEvery           = 24 * time.Hour
	// maxMailAge is how old a mail may be. For as long, the journal is asked
	// whether it was acted on already.
	maxMailAge = 7 * 24 * time.Hour
	clockSkew  = time.Hour
	// A real header is far below these. Checking a signature takes time by the
	// number of lines times the number of names it lists.
	maxHeaderFields = 500
	maxSignedNames  = 500 // in all signatures together
)

// keyLookupPause is how long to wait before a key is asked for again.
var keyLookupPause = 3 * time.Second

// refusal is why a mail is not acted on. say is told to the owner of the address
// and holds nothing of the mail; detail is for the journal.
type refusal struct {
	say    string
	detail error
	retry  bool // it may turn out otherwise later
}

func (r *refusal) Error() string {
	if r.detail == nil {
		return r.say
	}
	return r.say + ": " + r.detail.Error()
}

func refuse(format string, args ...any) *refusal {
	return &refusal{say: fmt.Sprintf(format, args...)}
}

// checkSender says why a message may not be taken as written by its From address,
// or nil. Anybody can write any address there. What counts is a DKIM signature of
// that address's own domain, over everything the agent goes by: who wrote, what
// about, when, and that it was written to this mailbox, so that a message to
// somebody else cannot be sent on to the agent.
func (c *Channel) checkSender(ctx context.Context, m inboundMail) *refusal {
	if len(m.Raw) == 0 {
		return refuse("it is too big")
	}
	if r := oneReading(m.Raw); r != nil {
		return r
	}
	msg, err := mail.ReadMessage(bytes.NewReader(m.Raw))
	if err != nil {
		return refuse("it could not be read")
	}
	signed := []string{"From", "Date", "Message-Id"}
	if msg.Header.Get("Subject") != "" {
		signed = append(signed, "Subject")
	}
	switch {
	case c.isOurs(msg.Header, "To"):
		signed = append(signed, "To")
	case c.isOurs(msg.Header, "Cc"):
		signed = append(signed, "Cc")
	default:
		return refuse("it was not written to %s", strings.Join(c.ownAddresses(), " or "))
	}
	written, err := msg.Header.Date()
	if age := c.now().Sub(written); err != nil || m.MessageID == "" || age > maxMailAge || age < -clockSkew {
		return refuse("it is older than a week, or does not say when it was written")
	}
	body, _ := io.ReadAll(msg.Body)

	tries := keyLookupTries
	if _, left := channel.LeftSince(ctx); left {
		tries = keyLookupTriesAtStart
	}
	for try := 1; ; try++ {
		r := c.checkSignature(ctx, m, signed, func(keys []string) bool {
			return (holds(keys, "Content-Type") || shapeIsPlain(msg.Header.Get("Content-Type"), body)) &&
				(holds(keys, "Content-Transfer-Encoding") || encodingIsPlain(msg.Header.Get("Content-Transfer-Encoding"), body))
		})
		if r == nil || !r.retry || try == tries {
			return r
		}
		select {
		case <-ctx.Done():
			return r
		case <-time.After(keyLookupPause):
		}
	}
}

// oneReading refuses a header that two readers could understand differently. The
// signature is checked by one, and the text the agent gets is found by another.
func oneReading(raw []byte) *refusal {
	seen := map[string]bool{}
	first, inSignature := true, false
	fields, names, size := 0, 0, len(raw)
	for {
		line, rest, whole := bytes.Cut(raw, []byte{'\n'})
		line = bytes.TrimSuffix(line, []byte{'\r'})
		if size-len(rest) > maxHeaderBytes || fields > maxHeaderFields || names > maxSignedNames {
			return refuse("its header is too long")
		}
		if !whole {
			return refuse("its header has no end")
		}
		if len(line) == 0 {
			return nil
		}
		for _, b := range line {
			if b < ' ' && b != '\t' || b == 0x7f {
				return refuse("its header is not written properly")
			}
		}
		if line[0] == ' ' || line[0] == '\t' {
			if first || len(bytes.TrimSpace(line)) == 0 {
				return refuse("its header is not written properly")
			}
		} else {
			name, _, ok := bytes.Cut(line, []byte{':'})
			if !ok || len(name) == 0 || bytes.ContainsFunc(name, func(r rune) bool { return r <= ' ' || r > '~' }) {
				return refuse("its header is not written properly")
			}
			fields++
			inSignature = strings.EqualFold(string(name), "DKIM-Signature")
			for _, once := range []string{"From", "Subject", "To", "Cc", "Date", "Message-Id", "Content-Type", "Content-Transfer-Encoding"} {
				if strings.EqualFold(string(name), once) {
					if seen[once] {
						return refuse("it has more than one %s line", once)
					}
					seen[once] = true
				}
			}
		}
		if inSignature {
			names += bytes.Count(line, []byte{':'})
		}
		raw, first = rest, false
	}
}

// shapeIsPlain says whether a body can only be cut into parts the way its writer
// did, although the Content-Type is not signed, as with Gmail. Somebody could put
// another one in front that starts reading in the middle of a quoted text.
func shapeIsPlain(contentType string, body []byte) bool {
	next := func() []byte {
		line, rest, _ := bytes.Cut(bytes.TrimLeft(body, "\r\n"), []byte{'\n'})
		body = rest
		return bytes.TrimRight(line, " \t\r")
	}
	line := next()
	if bytes.HasPrefix(line, []byte("This is a multi")) { // "…part message in MIME format.", which some programs put first
		line = next()
	}
	media, params, err := mime.ParseMediaType(contentType)
	if err == nil && strings.HasPrefix(media, "multipart/") {
		return params["boundary"] != "" && string(line) == "--"+params["boundary"]
	}
	return !bytes.HasPrefix(line, []byte("--"))
}

// encodingIsPlain is the same question for the Content-Transfer-Encoding. Another one
// in front could make an ordinary text unreadable, or end it early, so that only the
// subject is left.
func encodingIsPlain(encoding string, body []byte) bool {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "", "7bit", "8bit", "binary":
		return true
	case "quoted-printable":
		_, err := io.Copy(io.Discard, quotedprintable.NewReader(bytes.NewReader(body)))
		return err == nil
	}
	return false
}

func holds(keys []string, field string) bool {
	return slices.ContainsFunc(keys, func(k string) bool { return strings.EqualFold(k, field) })
}

func (c *Channel) checkSignature(ctx context.Context, m inboundMail, signed []string, shapeOK func(keys []string) bool) *refusal {
	ctx, cancel := context.WithTimeout(ctx, keyLookupTime)
	defer cancel()
	domain := strings.ToLower(m.From[strings.LastIndex(m.From, "@")+1:])
	_, left := channel.LeftSince(ctx)
	noAnswer := false // without a network, a name server's "no such name" and its silence look alike
	checks, err := dkim.VerifyWithOptions(bytes.NewReader(m.Raw), &dkim.VerifyOptions{
		LookupTXT: func(name string) ([]string, error) {
			// Only the sender's own domain is asked; another one's name server
			// could keep us waiting.
			const mark = "._domainkey."
			if at := strings.LastIndex(name, mark); at < 0 || !sameOrganization(name[at+len(mark):], domain) {
				return nil, errors.New("another domain")
			}
			records, err := c.lookupTXT(ctx, name)
			noAnswer = noAnswer || err != nil && left
			return records, err
		},
		MaxVerifications: maxSignatures,
	})
	if err != nil && !errors.Is(err, dkim.ErrTooManySignatures) {
		return &refusal{say: "its signature could not be read", detail: err}
	}
	why := refuse("it has no DKIM signature of %s", domain)
	for _, v := range checks {
		if !sameOrganization(v.Domain, domain) {
			continue
		}
		if v.Err != nil {
			if dkim.IsTempFail(v.Err) || noAnswer {
				why = &refusal{say: "the key of its DKIM signature could not be looked up", detail: v.Err, retry: true}
			} else if !why.retry {
				why = &refusal{say: "its DKIM signature is not valid", detail: v.Err}
			}
			continue
		}
		missing := slices.IndexFunc(signed, func(field string) bool { return !holds(v.HeaderKeys, field) })
		switch {
		case missing >= 0:
			why = refuse("its DKIM signature leaves out the %s line", signed[missing])
		case !shapeOK(v.HeaderKeys):
			why = refuse("its DKIM signature leaves out how its text is to be read")
		default:
			return nil
		}
	}
	return why
}

// sameOrganization says whether two domains belong to the same registered name, as
// mail.example.com and example.com do.
func sameOrganization(a, b string) bool {
	a, b = strings.ToLower(strings.TrimSuffix(a, ".")), strings.ToLower(strings.TrimSuffix(b, "."))
	if a == b {
		return a != ""
	}
	orgA, errA := publicsuffix.EffectiveTLDPlusOne(a)
	orgB, errB := publicsuffix.EffectiveTLDPlusOne(b)
	return errA == nil && errB == nil && orgA == orgB
}

// ownAddresses are those this mailbox is written to.
func (c *Channel) ownAddresses() []string {
	var own []string
	for _, a := range []string{c.from, c.inboxUser} {
		if parsed, err := mail.ParseAddress(a); err == nil && !slices.Contains(own, plainAddress(parsed.Address)) {
			own = append(own, plainAddress(parsed.Address))
		}
	}
	return own
}

func (c *Channel) isOurs(h mail.Header, field string) bool {
	list, err := h.AddressList(field)
	if err != nil {
		return false
	}
	own := c.ownAddresses()
	return slices.ContainsFunc(list, func(a *mail.Address) bool { return slices.Contains(own, plainAddress(a.Address)) })
}

// plainAddress leaves out the case and the tag: Me+bot@example.com is me@example.com.
func plainAddress(a string) string {
	at := strings.LastIndex(a, "@")
	if at < 0 {
		return strings.ToLower(a)
	}
	name, _, _ := strings.Cut(a[:at], "+")
	return strings.ToLower(name + a[at:])
}

// tellRefused lets the owner of an address know that mail in their name was not
// acted on: either theirs is not signed, or somebody else uses their name. At most
// once a day, because whoever forges the mail decides how often it comes. It
// repeats nothing of the mail.
func (c *Channel) tellRefused(ctx context.Context, who string, why *refusal) {
	key := strings.ToLower(who)
	c.smu.Lock()
	last, told := c.refused[key]
	due := !told || c.now().Sub(last) >= noticeEvery
	if due {
		c.refused[key] = c.now()
	}
	c.smu.Unlock()
	if !due {
		return
	}
	_ = c.Send(ctx, channel.Outbound{ChannelID: who, Priority: channel.PriorityNotify, Text: "A mail from your address was not acted on: " + why.say + ".\n\n" +
		"If you did not write to " + brand.Name + " just now, somebody else used your address, and nothing happened.\n\n" +
		"If you did, your mail provider has to sign what you send (DKIM). Where it cannot, " + brand.EnvPrefix + "EMAIL_INBOX_VERIFY=off " +
		"takes every mail that carries your address as yours, also a forged one. You get this message at most once a day."})
}

func systemLookupTXT(ctx context.Context, name string) ([]string, error) {
	return net.DefaultResolver.LookupTXT(ctx, name)
}

// mailRef names a mail in the journal by who wrote it and its Message-Id, without
// repeating either: a redactor may take a long id for a secret.
func mailRef(m inboundMail) string {
	if m.MessageID == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(strings.ToLower(m.From) + "\n" + m.MessageID))
	return "mail-" + base32.HexEncoding.WithPadding(base32.NoPadding).EncodeToString(sum[:16])
}

// actedOn says whether a mail came before, also before a restart. Whoever has a copy
// of a signed mail can send it again.
func (c *Channel) actedOn(ref string) (bool, error) {
	if ref == "" {
		return false, nil
	}
	c.smu.Lock()
	_, seen := c.seen[ref]
	c.smu.Unlock()
	if seen {
		return true, nil
	}
	if c.bus != nil {
		found := false
		err := c.bus.RangeBack(ref, c.now().Add(-maxMailAge-24*time.Hour).UnixMilli(), func(e *event.Event) bool {
			var p struct {
				Ref string `json:"mail_ref"`
			}
			found = e.Kind == event.KindChannelInbound && json.Unmarshal(e.Payload, &p) == nil && p.Ref == ref // not in what somebody wrote
			return !found
		})
		if err != nil {
			return false, err
		}
		if found {
			c.seenBefore(ref)
			return true, nil
		}
	}
	return c.seenBefore(ref), nil
}
