// SPDX-License-Identifier: MIT

package chrome

import (
	"context"
	"time"
)

// keptFor is how long a session remembers a sign-in that a site ends with the browser.
const keptFor = 30 * 24 * time.Hour

// keepSignIns gives the cookies that end with the browser an end of their own. Each call
// closes the browser, and without this an agent that signed in was signed out again. The
// browser keeps them as it keeps the others, encrypted where the system allows, until the
// session is closed.
func (p *page) keepSignIns() {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var jar struct{ Cookies []map[string]any }
	if p.c.call(ctx, "", "Storage.getCookies", nil, &jar) != nil {
		return
	}
	var keep []map[string]any
	for _, c := range jar.Cookies {
		if over, _ := c["session"].(bool); !over {
			continue
		}
		k := map[string]any{"expires": float64(time.Now().Add(keptFor).Unix())}
		for _, f := range []string{"name", "value", "path", "secure", "httpOnly", "sameSite", "priority", "sourceScheme", "sourcePort", "partitionKey"} {
			if v, ok := c[f]; ok {
				k[f] = v
			}
		}
		domain, _ := c["domain"].(string)
		path, _ := c["path"].(string)
		if domain != "" && domain[0] == '.' {
			k["domain"] = domain
		} else { // it is for this host only, which a domain would widen
			scheme := "http"
			if secure, _ := c["secure"].(bool); secure {
				scheme = "https"
			}
			k["url"] = scheme + "://" + domain + path
		}
		keep = append(keep, k)
	}
	for _, k := range keep { // one that the browser refuses must not take the others along
		_ = p.c.call(ctx, "", "Storage.setCookies", map[string]any{"cookies": []any{k}}, nil)
	}
}
