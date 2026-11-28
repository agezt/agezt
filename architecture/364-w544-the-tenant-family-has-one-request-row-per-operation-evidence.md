# W5.44 — the tenant family has one request row per operation

## 1. What was wrong

The **tenant** family is the operator's tenant registry: the create, the list,
the release, the remove, the token and the activity summary. Its **six**
operations declared their request shape **twice**, in one file:

```go
// the app layer's copy
type IDRequest struct {
	ID json.RawMessage `json:"id,omitempty"`
}

// ListRequest takes no arguments.
type ListRequest struct{}
```

```go
// and, beside it, the shape spelled again as a schema literal
idSchema := json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"id":{"type":"string"}}}`)
none := json.RawMessage(`{"type":"object","additionalProperties":true}`)
```

The id was read **raw** and the family's rules lived only in the reader that
read it:

```go
// requiredID reads a strict string id; a blank one is required, but the value
// passes untrimmed for the registry to validate.
func requiredID(raw json.RawMessage) (string, error) {
	var id string
	if len(raw) != 0 {
		s, ok := rawValue(raw).(string)
		if !ok {
			return "", errors.New("args.id must be a string")
		}
		id = s
	}
	if strings.TrimSpace(id) == "" {
		return "", fmt.Errorf("args.id required")
	}
	return id, nil
}
```

So the family had **two** declarations of one shape, a reader that had to
unpack the raw body to find out what it was, and a type refusal of its own —
where the door already refused the same body.

## 2. What was built

### 2.1 Two rows serve six operations

The rows live in the contract now (`kernel/contract/opapi/requests.go`):

| the row | the operations | the fields |
|---|---|---|
| `TenantIDRequest` | `tenant_create`, `tenant_release`, `tenant_remove`, `tenant_token` | the tenant |
| `TenantListRequest` | `tenant_list`, `tenant_stats` | nothing |

The app layer keeps no copy of the family: the **two** literals and the **two**
request structs are **gone**, and the operations bind through the contract's
rows. The contract's row table grows from **110** to **116**.

Two rows serve six operations because the operations really are those two: the
four registry changes act on **the same tenant**, and the two reads ask for
**nothing at all**.

### 2.2 The contract needed no new vocabulary for them

The family speaks in types the contract already had — a **text** for the
tenant's id, and an **empty row** for the two reads that ask for nothing. The
id is **not** trimmed: a tenant's name is the name it was given, and the
registry is the one that validates it.

### 2.3 The family's rules stayed in the family

The rules are the tenant family's, not the contract's, so they live in
`kernel/app/tenants/tenants.go`:

```go
// requiredID reads a strict string id; a blank one is required, but the value
// passes untrimmed for the registry to validate.
func requiredID(id string) (string, error) {
	if strings.TrimSpace(id) == "" {
		return "", errors.New("args.id required")
	}
	return id, nil
}
```

The other rule of the family is the **order** of its two refusals: a daemon
with **no tenant registry** says so before it looks at the body — the
disabled check comes before the arguments, and the family's own test says so
("the disabled check comes before the arguments").

### 2.4 The published document did not move

The tenant family's routes are the daemon's own, and the **console's route
table does not carry them** — so no request body of this family is rendered in
the published document. `openapi -check` reports the document in sync, and the
generated client and the browser's generated types are **unchanged**.

## 3. What was measured

| | before | after |
|---|---|---|
| request rows held by the contract | **110** | **116** |
| tenant operations with a row | **0** (of 6) | **6** (of 6) |
| tenant row types living in the contract | **0** | **2** |
| hand-written input schemas in the tenant family | **6** | **0** |
| hand-written request structs in the tenant family | **2** | **0** |
| hand-written input schemas in the app layer | **84** | **78** |

The measurement script (`.temp_files/w544_measure.py`) reads `HEAD` (W5.43's
merge, `52bff821`) and the working tree and counts the same things in both.

## 4. The mutations

Five reverted mutations prove the slice (`.temp_files/w544_mutations.py`;
every mutation was reverted and the tree is back to green).

**M1 — the app puts a hand-written schema back beside the tenant's rows.**

```
--- FAIL: TestTheRegistrysDeclaredInputIsTheRow (0.00s)
```

**M2 — the contract drops one of the tenant family's rows.**

```
--- FAIL: TestTheTenantRowsCarryTheFamiliesOwnRules (0.00s)
```

**M3 — the app trims the tenant's id, and the name it was given is lost.**

```
--- FAIL: TestTheTenantRowsCarryTheFamiliesOwnRules (0.00s)
```

**M4 — the app moves the disabled check behind the argument check.**

```
--- FAIL: TestTheTenantRowsCarryTheFamiliesOwnRules (0.00s)
```

**M5 — the contract points one operation at the wrong row.**

```
--- FAIL: TestTheTenantRowsCarryTheFamiliesOwnRules (0.00s)
```

## 5. What is untouched

- **No daemon behaviour changed.** The door already refused the mistyped body,
  with the same words and the same types: an id that was not a text was
  refused by the old literal (`"id":{"type":"string"}`), and the derived schema
  says the same thing.
- **One app-level refusal became unreachable, and the door already owned it.**
  The old reader said "args.id must be a string" for a body the door had
  already refused; the family now reads the id the door admitted, and the
  door's own wording is the one that is spoken. The app's own test moved with
  it: the mistyped id is now the **door's** refusal, and the family's own
  refusal — a blank id — is still the family's.
- **The published document did not move.** The tenant family's routes are not
  in the console's route table, so no body of this family is rendered; and the
  derived schemas say exactly what the old literals said.
- **No layer rule moved.** `archcheck` reports 0 violations: `opapi` is a
  contract (L1), and the app layer reads the contract it is given.
- **The gate is green**: `gofmt`, `go build ./...`, `go vet ./...`,
  `go test ./...`, `depscheck`, `sdkgen -check`, `deadcodecheck`, `archcheck`,
  `bodydoor`, `structure-md -check`, `openapi -check`, `docsindex`,
  `changelog-lint`, `docclaimscheck`, `gitleaks`, `staticcheck`, and the
  browser's `typecheck`, `build` and `deadcode`.

## 6. What remains open

- **The app layer still carries 78 hand-written input schemas.** The biggest
  families left are the **channels** (6), the **journal** (6), the **steer**
  (6), the **audit** (5), the **tools** (5), the **approvals** (4), the
  **system** (4), and thirty more families of one to three.
- **Those families read their fields loosely** — `any` and `json.RawMessage`
  fields with hand-written readers that tolerate what the door would refuse.
- **The catalogue's `Args` and the request row are still two lists.**
- **The console's ten native routes are not in the catalogue's route table.**
- **The console's route policy answers a wrong verb in plain text**
  ("method not allowed"), not with the envelope — a second refusal shape on the
  wire.

---

*Done in W5.44.*
