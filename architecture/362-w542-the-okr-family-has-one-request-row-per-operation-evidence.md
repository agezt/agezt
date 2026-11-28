# W5.42 — the okr family has one request row per operation

## 1. What was wrong

The **objective** family is the daemon's goals: the list and the show, the
create, the key result, the link, the unlink and the archive. Its **seven**
operations declared their request shape **twice**, in one file:

```go
// the app layer's copy
type CreateRequestInput struct {
	Title         any `json:"title,omitempty"`
	Description   any `json:"description,omitempty"`
	Owner         any `json:"owner,omitempty"`
	Tenant        any `json:"tenant,omitempty"`
	CorrelationID any `json:"correlation_id,omitempty"`
}
```

```go
// and, beside it, the shape spelled again as a schema literal
opapi.Spec{Name: opapi.OKRCreate, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"correlation_id":{"type":"string"},"description":{"type":"string"},"owner":{"type":"string"},"tenant":{"type":"string"},"title":{"type":"string"}}}`)}
```

Every field was **`any`** — read by hand-written readers that never refused
anything:

| the reader | what it did |
|---|---|
| `requestText` | anything that is not a string reads as the empty text, trimmed |
| `requestNumber` | anything that is not a number reads as zero, truncated |
| `requestLimit` | the page is two hundred unless a number was asked for |
| `requestCorrelation` | the caller's own correlation, or the one the context carries |

So the family's rules lived only in those readers, and the **shape** lived in two
places that could drift apart without anybody noticing.

## 2. What was built

### 2.1 Six rows serve seven operations

The rows live in the contract now (`kernel/contract/opapi/requests.go`):

| the row | the operations | the fields |
|---|---|---|
| `OKRListRequest` | `okr_list` | the status, the tenant, the archived flag, the page |
| `OKRShowRequest` | `okr_show` | the objective |
| `OKRCreateRequest` | `okr_create` | the title, the description, the owner, the tenant, the correlation |
| `OKRKeyResultRequest` | `okr_keyresult` | the objective, the criterion's title, the target, the correlation |
| `OKRLinkRequest` | `okr_link`, `okr_unlink` | the objective, the key result, the task, the correlation |
| `OKRArchiveRequest` | `okr_archive` | the objective, the correlation |

The app layer keeps no copy of the family: the **six** request structs and the
**six** literals are **gone**, and the operations bind through the contract's
rows. The contract's row table grows from **87** to **94**.

### 2.2 The contract needed no new vocabulary for them

The family speaks in types the contract already had — a **text** for the
status, the tenant, the objective, the title, the description, the owner, the
key result and the task; a **boolean** for the archived flag; and a **`Limit`**
for the page and the key result's target. A limit knows **whether it was sent
at all**, so *no page was asked for* and *a page of zero* stay different
answers.

The target reuses the limit's number carrier on purpose: the old literal said
`"target":{"type":"number"}`, and a number that is not an integer was admitted
and truncated. A stricter carrier would have been a **new** word in the
contract's vocabulary for no gain, so the number stays a number.

### 2.3 The family's rules stayed in the family

The rules are the objective family's, not the contract's, so they live in
`kernel/app/okr/operations.go`:

```go
// text reads a text argument: the family's own reading trims it, and an empty
// one is no text at all.
func text(value string) string { return strings.TrimSpace(value) }

// limit reads the page size: two hundred unless a number was asked for, and
// two hundred again when that number is below one.
func limit(value opapi.Limit) int {
	size := 200
	if value.Present() {
		size = int(value.Number())
	}
	if size < 1 {
		return 200
	}
	return size
}
```

The **correlation** is the caller's own, or the one the context carries; the
**title** and the **objective's id** are required; and an objective the library
does not know is named in the refusal.

### 2.4 The published document did not move

The objective family's routes are the daemon's own, and the **console's route
table does not carry them** — so no request body of this family is rendered in
the published document. `openapi -check` reports the document in sync, and the
derived schemas say exactly what the old literals said (the same properties,
the same types; the derived form adds only the empty `"required": null`).

## 3. What was measured

| | before | after |
|---|---|---|
| request rows held by the contract | **87** | **94** |
| okr operations with a row | **0** (of 7) | **7** (of 7) |
| okr row types living in the contract | **0** | **6** |
| hand-written input schemas in the okr family | **7** | **0** |
| hand-written request structs in the okr family | **6** | **0** |
| hand-written input schemas in the app layer | **98** | **91** |

The measurement script (`.temp_files/w542_measure.py`) reads `HEAD` (W5.41's
merge, `054ea3d0`) and the working tree and counts the same things in both.

## 4. The mutations

Five reverted mutations prove the slice (`.temp_files/w542_mutations.py`;
every mutation was reverted and the tree is back to green).

**M1 — the app puts a hand-written schema back beside the objective's rows.**

```
--- FAIL: TestTheRegistrysDeclaredInputIsTheRow (0.00s)
```

**M2 — the contract drops one of the objective family's rows.**

```
--- FAIL: TestTheOKRRowsCarryTheFamiliesOwnRules (0.00s)
```

**M3 — the app stops asking whether a page was asked for.**

```
--- FAIL: TestTheOKRRowsCarryTheFamiliesOwnRules (0.00s)
```

**M4 — the app stops trimming the family's text.**

```
--- FAIL: TestTheOKRRowsCarryTheFamiliesOwnRules (0.00s)
```

**M5 — the app stops insisting on the objective's title.**

```
--- FAIL: TestTheOKRRowsCarryTheFamiliesOwnRules (0.00s)
```

## 5. What is untouched

- **No daemon behaviour changed.** The door already refused the mistyped and
  the null bodies, with the same words and the same types: a number where a
  text belongs, a null where a text belongs, a string where a number belongs —
  all of them were refused by the old literals, and the derived schemas say the
  same thing.
- **The app's own reading became stricter in one place, and it is not visible
  through the door**: the old readers turned a mistyped field into an empty
  text (`requestText` on a number) and into a zero (`requestNumber` on a text),
  while the rows now refuse the same body at the door. The door refused it
  before as well, so the daemon's answer is unchanged.
- **The published document did not move.** The objective family's routes are not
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

- **The memory family still writes its own schemas** — sixteen operations, seven
  literals and twelve request structs, with every field read loosely. Their rows
  are the next slice's work.

  **Done in W5.43 for the memory family** — see
  [363](363-w543-the-memory-family-has-one-request-row-per-operation-evidence.md);
  the contract needed **one** new word for them (a map of texts, for the
  record's tags) and all **sixteen** of the memory family's operations now have
  a row.
- **The app layer still carries 91 hand-written input schemas.** The biggest
  families left are the **memory** (7), the **channels** (6), the **journal**
  (6), the **steer** (6), the **tenants** (6), the **audit** (5), the **tools**
  (5), the **approvals** (4), the **system** (4), and thirty more families of
  one to three.
- **Those families read their fields loosely** — `any` and `json.RawMessage`
  fields with hand-written readers that tolerate what the door would refuse.
- **The catalogue's `Args` and the request row are still two lists.**
- **The console's ten native routes are not in the catalogue's route table.**
- **The console's route policy answers a wrong verb in plain text**
  ("method not allowed"), not with the envelope — a second refusal shape on the
  wire.

---

*Done in W5.42.*
