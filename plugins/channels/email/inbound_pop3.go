// SPDX-License-Identifier: MIT

package email

// Provenance: Email channel: POP3 transport (popConn + dialPOP3 +
//             readLine/cmd/readMultiline/close + popUIDLs/uidls + pollPOP3). Code
//             extracted from inbound.go during the Day-125 god-file split. Public
//             API unchanged.

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"mime"
	"net"
	"strconv"
	"strings"
	"time"

	"crypto/tls"
	"encoding/base64"
	"mime/multipart"
	"mime/quotedprintable"
	"net/mail"
	"net/textproto"
)

// popSessionTime bounds one visit to the mailbox.
const popSessionTime = 5 * time.Minute

type popConn struct {
	conn       net.Conn
	text       *textproto.Conn
	stopCancel func() bool
}

func (c *Channel) dialPOP3(ctx context.Context) (*popConn, error) {
	host := c.inboxAddr
	if i := strings.LastIndex(host, ":"); i >= 0 {
		host = host[:i]
	}
	dialer := &net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	switch c.inboxTLS {
	case "none", "starttls":
		conn, err = dialer.DialContext(ctx, "tcp", c.inboxAddr)
	default: // implicit TLS (e.g. :995)
		conn, err = (&tls.Dialer{NetDialer: dialer, Config: &tls.Config{ServerName: host}}).DialContext(ctx, "tcp", c.inboxAddr)
	}
	if err != nil {
		return nil, err
	}
	_ = conn.SetDeadline(time.Now().Add(popSessionTime)) // a silent server must not end the polling
	stopCancel := context.AfterFunc(ctx, func() { _ = conn.Close() })
	p := &popConn{conn: conn, text: textproto.NewConn(conn), stopCancel: stopCancel}
	if _, err := p.readLine(); err != nil { // server greeting (+OK ...)
		p.close()
		return nil, err
	}
	// STARTTLS: upgrade the plaintext connection BEFORE sending credentials, so
	// USER/PASS never travel in the clear. (A bare "none" stays plaintext by the
	// operator's explicit choice; the default is implicit TLS above.)
	if c.inboxTLS == "starttls" {
		if _, err := p.cmd("STLS"); err != nil {
			p.close()
			return nil, err
		}
		tconn := tls.Client(conn, &tls.Config{ServerName: host})
		if err := tconn.HandshakeContext(ctx); err != nil {
			p.close()
			return nil, err
		}
		p.conn = tconn
		p.text = textproto.NewConn(tconn)
	}
	if _, err := p.cmd("USER " + c.inboxUser); err != nil {
		p.close()
		return nil, err
	}
	if _, err := p.cmd("PASS " + c.inboxPass); err != nil {
		p.close()
		return nil, err
	}
	return p, nil
}

func (p *popConn) readLine() (string, error) {
	line, err := p.text.ReadLine()
	if err != nil {
		return "", err
	}
	if strings.HasPrefix(line, "-ERR") {
		return "", fmt.Errorf("pop3: %s", line)
	}
	return line, nil
}

// cmd sends a command and reads the single +OK/-ERR status line.
func (p *popConn) cmd(s string) (string, error) {
	if err := p.text.PrintfLine("%s", s); err != nil {
		return "", err
	}
	return p.readLine()
}

// readMultiline reads a dot-terminated multiline response after a +OK status.
func (p *popConn) readMultiline() ([]byte, error) {
	return p.text.ReadDotBytes()
}

func (p *popConn) close() {
	if p.stopCancel != nil {
		p.stopCancel()
	}
	_ = p.text.PrintfLine("QUIT")
	_ = p.conn.Close()
}

// popUIDLs lists the UIDLs currently in the mailbox (for backlog priming).
func (c *Channel) popUIDLs(ctx context.Context) ([]string, error) {
	p, err := c.dialPOP3(ctx)
	if err != nil {
		return nil, err
	}
	defer p.close()
	return p.uidls()
}

// uidls returns "msgnum uidl" → uidl list via the UIDL command.
func (p *popConn) uidls() ([]string, error) {
	if _, err := p.cmd("UIDL"); err != nil {
		return nil, err
	}
	body, err := p.readMultiline()
	if err != nil {
		return nil, err
	}
	var out []string
	for _, line := range strings.Split(string(body), "\n") {
		fields := strings.Fields(strings.TrimSpace(line))
		if len(fields) == 2 {
			out = append(out, fields[1])
		}
	}
	return out, nil
}

// sizes gives the size of each message by its number; nothing where the server
// does not say.
func (p *popConn) sizes() map[string]int64 {
	sizes := map[string]int64{}
	if _, err := p.cmd("LIST"); err != nil {
		return sizes
	}
	body, err := p.readMultiline()
	if err != nil {
		return sizes
	}
	for _, line := range strings.Split(string(body), "\n") {
		if f := strings.Fields(line); len(f) == 2 {
			sizes[f[0]], _ = strconv.ParseInt(f[1], 10, 64)
		}
	}
	return sizes
}

func (c *Channel) pollPOP3(ctx context.Context) ([]inboundMail, error) {
	p, err := c.dialPOP3(ctx)
	if err != nil {
		return nil, err
	}
	defer p.close()
	// Map msgnum → uidl.
	if _, err := p.cmd("UIDL"); err != nil {
		return nil, err
	}
	body, err := p.readMultiline()
	if err != nil {
		return nil, err
	}
	type slot struct{ num, uidl string }
	var slots []slot
	for _, line := range strings.Split(string(body), "\n") {
		f := strings.Fields(strings.TrimSpace(line))
		if len(f) == 2 {
			slots = append(slots, slot{f[0], f[1]})
		}
	}
	sizeOf := p.sizes()
	var fresh []slot
	var sizes []int64
	for _, sl := range slots {
		c.smu.Lock()
		_, seen := c.seen[sl.uidl]
		c.smu.Unlock()
		if !seen {
			fresh, sizes = append(fresh, sl), append(sizes, sizeOf[sl.num])
		}
	}
	take, tooBig := takeBySize(sizes)
	c.smu.Lock()
	for _, i := range tooBig {
		c.seen[fresh[i].uidl] = struct{}{}
	}
	c.smu.Unlock()
	var out []inboundMail
	for _, i := range take {
		sl := fresh[i]
		// RETR the message, dot-stuffed multiline.
		if _, err := p.cmd("RETR " + sl.num); err != nil {
			continue
		}
		raw, err := p.readMultiline()
		if err != nil {
			continue
		}
		c.smu.Lock()
		c.seen[sl.uidl] = struct{}{}
		c.smu.Unlock()
		if m, ok := parseMail(raw); ok {
			out = append(out, m)
		}
	}
	return out, nil
}

// --- RFC 5322 parsing (stdlib) --------------------------------------------

// maxHeaderBytes is more than any real header takes.
const maxHeaderBytes = 64 << 10

// parseMail extracts the sender, subject and a text body from a raw message. One
// whose header has no end within maxHeaderBytes is nobody's mail.
func parseMail(raw []byte) (inboundMail, bool) {
	start := raw[:min(len(raw), maxHeaderBytes)]
	if !bytes.Contains(start, []byte("\n\r\n")) && !bytes.Contains(start, []byte("\n\n")) {
		return inboundMail{}, false
	}
	m, err := mail.ReadMessage(bytes.NewReader(raw))
	if err != nil {
		return inboundMail{}, false
	}
	dec := new(mime.WordDecoder)
	subject, _ := dec.DecodeHeader(m.Header.Get("Subject"))
	fromRaw := m.Header.Get("From")
	from := fromRaw
	if addr, perr := mail.ParseAddress(fromRaw); perr == nil {
		from = addr.Address
	}
	body := extractText(textproto.MIMEHeader(m.Header), io.LimitReader(m.Body, maxInboxBytes))
	return inboundMail{
		from:      strings.TrimSpace(from),
		subject:   strings.TrimSpace(subject),
		body:      strings.TrimSpace(body),
		messageID: strings.TrimSpace(m.Header.Get("Message-Id")),
		automatic: isAutomatic(m.Header.Get("Auto-Submitted")),
		raw:       raw,
	}, true
}

// isAutomatic reads an Auto-Submitted line (RFC 3834). Answering such mail can go
// round in circles.
func isAutomatic(value string) bool {
	kind, _, _ := strings.Cut(value, ";")
	kind = strings.TrimSpace(kind)
	return kind != "" && !strings.EqualFold(kind, "no")
}

// extractText returns what was written in a message: the first text/plain part, or
// else the first text part, of a multipart one, and the (CTE-decoded) body of any
// other. An attached file is not what the sender says.
func extractText(header textproto.MIMEHeader, body io.Reader) string {
	text, _ := textIn(header, body, 0)
	return text
}

// maxPartDepth is how deep parts may lie in parts.
const maxPartDepth = 6

func textIn(header textproto.MIMEHeader, body io.Reader, depth int) (text string, plain bool) {
	mediaType, params, err := mime.ParseMediaType(header.Get("Content-Type"))
	if err != nil || !strings.HasPrefix(mediaType, "multipart/") || params["boundary"] == "" {
		return decodeBody(header, body), err != nil || mediaType == "text/plain"
	}
	if depth == maxPartDepth {
		return "", false
	}
	mr := multipart.NewReader(body, params["boundary"])
	for {
		part, err := mr.NextPart()
		if err != nil {
			return text, false
		}
		kind, p, err := mime.ParseMediaType(part.Header.Get("Content-Type"))
		if err != nil { // none is plain text
			kind = "text/plain"
		}
		how, _, _ := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
		if how == "attachment" || part.FileName() != "" || p["name"] != "" ||
			!strings.HasPrefix(kind, "text/") && !strings.HasPrefix(kind, "multipart/") {
			continue
		}
		found, isPlain := textIn(part.Header, part, depth+1)
		if isPlain {
			return found, true
		}
		if text == "" {
			text = found
		}
	}
}

// decodeBody reads a body, decoding quoted-printable / base64 per the
// Content-Transfer-Encoding header.
func decodeBody(header textproto.MIMEHeader, r io.Reader) string {
	lr := io.LimitReader(r, maxInboxBytes)
	switch strings.ToLower(strings.TrimSpace(header.Get("Content-Transfer-Encoding"))) {
	case "quoted-printable":
		b, _ := io.ReadAll(quotedprintable.NewReader(lr))
		return string(b)
	case "base64":
		b, _ := io.ReadAll(base64.NewDecoder(base64.StdEncoding, bufio.NewReader(lr)))
		return string(b)
	default:
		b, _ := io.ReadAll(lr)
		return string(b)
	}
}
