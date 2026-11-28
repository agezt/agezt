# W5.46 — the steering family has one request row per operation

## 1. What was wrong

The **steering** family is the live-run control surface: the targeted cancel,
the pause, the resume, the step, the directive injection and the intervention.
Its **six** operations declared their request shape **twice**, in one file:

```go
// the app layer's copy
type RunRequest struct {
	Correlation json.RawMessage `json:"correlation,omitempty"`
}

type CancelRequest struct {
	Correlation json.RawMessage `json:"correlation,omitempty"`
	Tenant      json.RawMessage `json:"tenant,omitempty"`
}

type SteerRequest struct {
	Correlation json.RawMessage `json:"correlation,omitempty"`
	Directive   json.RawMessage `json:"directive,omitempty"`
	Mode        json.RawMessage `json:"mode,omitempty"`
}

type InterveneRequest struct {
	Correlation    json.RawMessage `json:"correlation,omitempty"`
	Primitive      json.RawMessage `json:"primitive,omitempty"`
	Directive      json.RawMessage `json:"directive,omitempty"`
	Scope          json.RawMessage `json:"scope,omitempty"`
	IdempotencyKey json.RawMessage `json:"idempotency_key,omitempty"`
	LeaseMS        json.RawMessage `json:"lease_ms,omitempty"`
}
```

```go
// and, beside them, the shape spelled again as a schema literal
runInput := json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"correlation":{"type":"string"}}}`)
opapi.Spec{Name: opapi.RunSteer, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"correlation":{"type":"string"},"directive":{"type":"string"},"mode":{"type":"string"}}}`)}
```

Every field was read **raw** and unpacked by hand-written readers:

```go
// optionalString is a strict string: absent is empty, present must be a string;
// requiredString rejects a blank value but returns it untrimmed.
func requiredString(raw json.RawMessage, key string) (string, error) {
	s, err := optionalString(raw, key)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(s) == "" {
		return "", fmt.Errorf("args.%s required", key)
	}
	return s, nil
}
```

So the family had **two** declarations of one shape, **three** readers that had
to unpack the raw body to find out what it was, and **eight** type refusals of
its own — where the door already refused the same bodies with the same words.

## 2. What was built

### 2.1 Four rows serve six operations

The rows live in the contract now (`kernel/contract/opapi/requests.go`):

| the row | the operations | the fields |
|---|---|---|
| `SteerControlRequest` | `run_pause`, `run_resume`, `run_step` | the correlation |
| `SteerCancelRequest` | `cancel_run` | the correlation, the routing tenant |
| `SteerRequest` | `run_steer` | the correlation, the directive, the mode |
| `SteerInterveneRequest` | `run_intervene` | the correlation, the primitive, the directive, the scope, the idempotency key, the lease |

The app layer keeps no copy of the family: the **six** literals and the **four**
request structs are **gone**, and the operations bind through the contract's
rows. The contract's row table grows from **124** to **130**.

Four rows serve six operations because the operations really are those four:
the three run controls act on **the same run**, and the cancel, the steer and
the intervention each ask for their own shape.

### 2.2 The contract needed no new vocabulary for them

The family speaks in types the contract already had — a **text** for the
correlation, the tenant, the directive, the mode, the primitive, the scope and
the idempotency key, and a **`Limit`** for the lease (a limit knows **whether
it was sent at all**, so *no lease was asked for* and *a lease of zero* stay
different answers). The correlation is **not** trimmed: it names the run as it
was given.

### 2.3 The family's rules stayed in the family

The rules are the steering family's, not the contract's, so they live in
`kernel/app/steer/steer.go`:

```go
// control acts on one in-flight run: the correlation is required, and it
// passes through untrimmed — the run is named as it was given.
func (s *Service) control(in opapi.SteerControlRequest, act func(string) bool) (ControlOutput, error) {
	corr, err := opapi.RequiredText(in.Correlation, "correlation")
```

```go
// The mode is the family's own spelling: "note" is the soft BTW, and anything
// else is a forceful steer.
note := in.Mode == "note"
```

```go
// The lease is the family's own rule: only a positive number of milliseconds
// is a lease, and it is truncated toward zero.
if ms := in.LeaseMS.Number(); in.LeaseMS.Present() && ms > 0 {
	lease = time.Duration(ms) * time.Millisecond
}
```

The **routing tenant** is only carried: the routing has already happened, so
the cancel reads the run, not the tenant. A blank correlation is refused with
the daemon's own words ("args.correlation required"), and a blank directive is
refused the same way.

### 2.4 The published document did not move

The steering family's routes **are** in the console's route table — the cancel,
the three controls and the steer — but the published document renders those
routes' **query arguments** (from the route table) and their **answers**, not
the operation's request body. `openapi -check` reports the document, the
generated client and the browser's generated types **in sync** and
**unchanged**.

## 3. What was measured

| | before | after |
|---|---|---|
| request rows held by the contract | **124** | **130** |
| steering operations with a row | **0** (of 6) | **6** (of 6) |
| steering row types living in the contract | **0** | **4** |
| hand-written input schemas in the steering family | **6** | **0** |
| hand-written request structs in the steering family | **4** | **0** |
| hand-written input schemas in the app layer | **72** | **66** |

The measurement script (`.temp_files/w546_measure.py`) reads `HEAD` (W5.45's
merge, `82c52071`) and the working tree and counts the same things in both.

## 4. The mutations

Five reverted mutations prove the slice (`.temp_files/w546_mutations.py`;
every mutation was reverted and the tree is back to green).

**M1 — the app puts a hand-written schema back beside the steering family's rows.**

```
--- FAIL: TestTheRegistrysDeclaredInputIsTheRow (0.00s)
```

**M2 — the contract drops one of the steering family's rows.**

```
--- FAIL: TestTheSteerRowsCarryTheFamiliesOwnRules (0.00s)
```

**M3 — the contract points the cancel at the three controls' row.**

```
--- FAIL: TestTheSteerRowsCarryTheFamiliesOwnRules (0.00s)
```

**M4 — the app stops reading the mode the steer's row carries.**

```
--- FAIL: TestTheSteerRowsCarryTheFamiliesOwnRules (0.00s)
```

**M5 — the app stops reading the lease the intervention's row carries.**

```
--- FAIL: TestTheSteerRowsCarryTheFamiliesOwnRules (0.00s)
```

## 5. What is untouched

- **No daemon behaviour changed.** The door already refused the mistyped bodies
  with the same words and the same types: a correlation that was not a text was
  refused by the old literals (`"correlation":{"type":"string"}`), the tenant
  the same, and the lease the same (`"lease_ms":{"type":"number"}`) — and the
  derived schemas say exactly the same thing.
- **Eight app-level refusals became unreachable, and the door already owned
  them.** The old readers said "args.correlation must be a string",
  "args.tenant must be a string", "args.directive must be a string",
  "args.mode must be a string", "args.primitive must be a string",
  "args.scope must be a string", "args.idempotency_key must be a string" and
  "args.lease_ms must be a number" for bodies the door had already refused;
  the family now reads the body the door admitted, and the door's own wording is
  the one that is spoken. The app's own tests moved with them: the mistyped
  arguments are now the **door's** refusal (the family's own test proves it),
  and the family's own refusals — a blank correlation, a blank directive — are
  still the family's.
- **The order of the family's refusals did not change.** The correlation is
  still read before the directive, and a body that mistypes both is still
  refused by the door before the family runs.
- **The published document did not move.** The steering family's routes render
  their query arguments and their answers, not their request bodies.
- **No layer rule moved.** `archcheck` reports 0 violations: `opapi` is a
  contract (L1), and the app layer reads the contract it is given.
- **The gate is green**: `gofmt`, `go build ./...`, `go vet ./...`,
  `go test ./...`, `depscheck`, `sdkgen -check`, `deadcodecheck`, `archcheck`,
  `bodydoor`, `structure-md -check`, `openapi -check`, `docsindex`,
  `changelog-lint`, `docclaimscheck`, `gitleaks`, `staticcheck`, and the
  browser's `typecheck`, `build` and `deadcode`.

## 6. What remains open

- **The app layer still carries 66 hand-written input schemas.** The biggest
  families left are the **channels** (6), the **audit** (5), the **tools** (5),
  the **approvals** (4), the **system** (4), and thirty more families of one to
  three.
- **Those families read their fields loosely** — `any` and `json.RawMessage`
  fields with hand-written readers that tolerate what the door would refuse.
- **The catalogue's `Args` and the request row are still two lists.**
- **The console's ten native routes are not in the catalogue's route table.**
- **The console's route policy answers a wrong verb in plain text**
  ("method not allowed"), not with the envelope — a second refusal shape on the
  wire.

---

*Done in W5.46.*
