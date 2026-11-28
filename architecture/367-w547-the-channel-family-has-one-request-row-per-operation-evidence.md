# W5.47 — the channel family has one request row per operation

## 1. What was wrong

The **channel** family is the console's messaging surface: the two account
writes, the send, the three OAuth operations, the two gateway reads, the inbox
and the two inventories. Its **eleven** operations declared their request shape
**twice**, across five files:

```go
// the app layer's copies
type SetAccountRequest struct {
	Kind  json.RawMessage `json:"kind,omitempty"`
	Label json.RawMessage `json:"label,omitempty"`
	Name  json.RawMessage `json:"name,omitempty"`
	Value json.RawMessage `json:"value,omitempty"`
}
type RemoveAccountRequest struct { … }
type SendRequest struct { Channel, To, Text json.RawMessage }
type OAuthStartRequest struct { Kind, Label, ClientID, ClientSecret, RedirectURI, InstanceURL json.RawMessage }
type OAuthStatusRequest struct { State json.RawMessage }
type GatewayRequest struct { URL, Backend, Session, Key json.RawMessage }
type InboxRequest struct { Limit, Channel, Cursor json.RawMessage }
```

```go
// and, beside them, the shape spelled again as a schema literal
opapi.Spec{Name: opapi.Send, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"channel":{"type":"string"},"to":{"type":"string"},"text":{"type":"string"}}}`)}
```

Every field was read **raw** by five hand-written readers that unpacked the body
to find out what it was — and the five read the body **five different ways**:

```go
// accountText refuses a non-text; the door had already refused it
func accountText(raw json.RawMessage, key string) (string, error) {
	…
	text, ok := value.(string)
	if !ok {
		return "", fmt.Errorf("args.%s must be a string", key)
	}
	return text, nil
}
```

```go
// sendText, oauthText and gatewayText tolerate what the door refuses
func sendText(raw json.RawMessage) string {
	var value any
	if json.Unmarshal(raw, &value) != nil {
		return ""
	}
	text, _ := value.(string)
	return text
}
```

```go
// the inbox carried its own delayed error
type InboxInput struct {
	Limit           *int
	Channel, Cursor string
	CursorError     error
}
```

So the family had **two** declarations of one shape, **five** readers that had to
unpack the raw body, and **seven** app-level type refusals of its own — where the
door already refused the same bodies with the same words.

## 2. What was built

### 2.1 Ten rows serve eleven operations

The rows live in the contract now (`kernel/contract/opapi/requests.go`):

| the row | the operations | the fields |
|---|---|---|
| `ChannelAccountSetRequest` | `channel_account_set` | the kind, the label, the name, the value |
| `ChannelAccountRemoveRequest` | `channel_account_remove` | the kind, the label |
| `ChannelSendRequest` | `send` | the channel, the recipient, the text |
| `ChannelOAuthStartRequest` | `channel_oauth_start` | the kind, the label, the client id, the client secret, the redirect uri, the instance url |
| `ChannelOAuthCallbackRequest` | `channel_oauth_callback` | the code, the state *(already had a row)* |
| `ChannelOAuthStatusRequest` | `channel_oauth_status` | the state |
| `ChannelGatewayRequest` | `whatsappgw_status`, `whatsappgw_qr` | the url, the backend, the session, the key |
| `ChannelInboxRequest` | `inbox` | the page size, the channel, the cursor |
| `ChannelListRequest` | `channel_list` | nothing to ask |
| `ChannelACPRequest` | `acp_agents` | nothing to ask |

The app layer keeps no copy of the family: the **six** literals and the **seven**
request structs are **gone**, and the operations bind through the contract's
rows. The contract's row table grows from **130** to **140**.

Ten rows serve eleven operations because the operations really are those ten:
the two gateway reads ask for **the same session in the same shape** — one
answers whether the session is logged in, the other hands out the login QR — and
every other operation asks for its own shape. The two inventories ask for
**nothing at all**, and they say so with an empty row rather than with an empty
struct in the app.

### 2.2 The contract needed no new vocabulary for them

The family speaks in types the contract already had — a **text** for the kind,
the label, the name, the value, the channel, the recipient, the text, the
client id, the client secret, the redirect uri, the instance url, the state, the
url, the backend, the session and the key, and a **`Limit`** for the inbox's page
(a limit knows **whether it was sent at all**, so *no page was asked for* and *a
page of zero* stay different answers). The page is truncated toward zero, exactly
as the old reader truncated it.

### 2.3 The family's rules stayed in the family

The rules are the channel family's, not the contract's, so they live in
`kernel/app/channels/`:

```go
// The page is the inbox's own: twenty rows unless a number was asked for,
// never fewer than one, never more than a thousand.
limit := DefaultInboxLimit
if in.Limit != nil {
	limit = *in.Limit
}
if limit < 1 {
	limit = 1
}
if limit > MaxInboxLimit {
	limit = MaxInboxLimit
}
```

```go
// The gateway is the family's own: a url is required, it must be http(s), and
// the session falls back to the default one.
base := strings.TrimRight(strings.TrimSpace(in.URL), "/")
if base == "" {
	return GatewayStatusOutput{}, fmt.Errorf("args.url (gateway URL) is required")
}
…
session := strings.TrimSpace(in.Session)
if session == "" {
	session = "default"
}
```

The accounts service keeps its own validation (a blank kind and name are
refused, a label must be a slug, a field must belong to the channel), the sender
keeps its own refusal ("send requires channel, to, and text"), and the OAuth
service keeps its own rules. **None of them moved.**

### 2.4 The delayed cursor error is gone

The inbox's own input carried a `CursorError` — the native codec's delayed
validation, which the family returned before it did anything else:

```go
if raw, cerr := in.Cursor, in.CursorError; cerr != nil {
	return InboxOutput{}, cerr
}
```

That error could only ever be an "args.cursor must be a string" — and the door
had already refused that body before the family ever ran. The field is gone,
because a row that cannot arrive cannot be answered: the cursor is a **text**,
the door says so, and the family reads the text the door admitted.

### 2.5 The published document moved only in form

The channel family's routes **do** render their request bodies in the published
document (`/api/send`, `/api/inbox`, `/api/channel/account/*`,
`/api/channel/oauth/*`, `/api/whatsappgw/*`), so the document was regenerated.
The regenerated document is **the same document**: the semantic comparison
(`.temp_files/w543_openapi_diff.py`) reports **0 changed paths** — the only
difference is the **order** of the keys, the position of `"type"` and the
`"required": null` that a derived schema carries. JSON Schema's `required` is a
**set**, so its order says nothing.

## 3. What was measured

| | before | after |
|---|---|---|
| request rows held by the contract | **130** | **140** |
| channel operations with a row | **1** (of 11) | **11** (of 11) |
| channel row types living in the contract | **1** | **10** |
| hand-written input schemas in the channel family | **6** | **0** |
| hand-written request structs in the channel family | **7** | **0** |
| hand-written input schemas in the app layer | **66** | **60** |

The measurement script (`.temp_files/w547_measure.py`) reads `HEAD` (W5.46's
merge, `67f17c69`) and the working tree and counts the same things in both.

## 4. The mutations

Five reverted mutations prove the slice (`.temp_files/w547_mutations.py`;
every mutation was reverted and the tree is back to green).

**M1 — the app puts a hand-written schema back beside the channel family's rows.**

```
--- FAIL: TestTheChannelRowsCarryTheFamiliesOwnRules (0.00s)
```

**M2 — the contract drops one of the channel family's rows.**

```
--- FAIL: TestTheChannelRowsCarryTheFamiliesOwnRules (0.00s)
```

**M3 — the contract points the gateway's QR read at the send's row.**

```
--- FAIL: TestTheChannelRowsCarryTheFamiliesOwnRules (0.00s)
```

**M4 — the app stops reading the text the send's row carries.**

```
--- FAIL: TestChannelSendOperationSpecAndTerminalOwnership (0.00s)
```

**M5 — the app stops reading the page the inbox's row carries.**

```
--- FAIL: TestTheChannelRowsCarryTheFamiliesOwnRules (0.00s)
```

## 5. What is untouched

- **No daemon behaviour changed.** The door already refused the mistyped bodies
  with the same words and the same types: the kind, the label, the name, the
  value, the channel, the recipient, the text, the client id, the client secret,
  the redirect uri, the instance url, the state, the url, the backend, the
  session and the key were all `"type":"string"` in the old literals, and the
  page was `"type":"number"` — and the derived schemas say exactly the same
  thing, which the semantic document comparison proves.
- **Seven app-level refusals became unreachable, and the door already owned
  them.** The old readers said "args.kind must be a string", "args.label must be
  a string", "args.name must be a string", "args.value must be a string" and
  "args.cursor must be a string" for bodies the door had already refused; the
  family now reads the body the door admitted, and the door's own wording is the
  one that is spoken. The lenient readers (`sendText`, `oauthText`, `gatewayText`)
  tolerated what the door refuses, so their tolerance was never reachable either.
- **The order of the family's refusals did not change.** The account writes read
  the kind before the label before the name before the value, and the send still
  reads the channel, the recipient and the text in that order.
- **The page's truncation did not change.** The old reader read the number as a
  float and cut it toward zero; the row's `Limit` carries the same number and
  the family cuts it the same way.
- **The family's own rules did not move.** The inbox's page (twenty by default,
  one to a thousand), the gateway's url requirement, its http(s)-only rule, its
  SSRF guard and its default session, the accounts service's validation and the
  sender's own refusal are all where they were.
- **No layer rule moved.** `archcheck` reports 0 violations: `opapi` is a
  contract (L1), and the app layer reads the contract it is given.
- **The gate is green**: `gofmt`, `go build ./...`, `go vet ./...`,
  `go test ./...`, `depscheck`, `sdkgen -check`, `deadcodecheck`, `archcheck`,
  `bodydoor`, `structure-md -check`, `openapi -check`, `docsindex`,
  `changelog-lint`, `docclaimscheck`, `gitleaks`, `staticcheck`, and the
  browser's `typecheck`, `build` and `deadcode`.

## 6. What remains open

- **The app layer still carries 60 hand-written input schemas.** The biggest
  families left are the **audit** (5), the **tools** (5), the **approvals** (4),
  the **system** (4), and thirty more families of one to three.
- **Those families read their fields loosely** — `any` and `json.RawMessage`
  fields with hand-written readers that tolerate what the door would refuse.
- **The catalogue's `Args` and the request row are still two lists.**
- **The console's ten native routes are not in the catalogue's route table.**
- **The console's route policy answers a wrong verb in plain text**
  ("method not allowed"), not with the envelope — a second refusal shape on the
  wire.

---

*Done in W5.47.*
