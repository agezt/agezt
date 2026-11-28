# W5.43 — the memory family has one request row per operation

## 1. What was wrong

The **memory** family is the daemon's records: the get, the list, the search,
the related search, the add, the supersede, the forget, the promote, the bulk
forget, the prune, the tidy, the audit, the clean, the log, the consolidate and
the profile rebuild. Its **sixteen** operations declared their request shape in
**two** places — and the two places did not agree:

```go
// the app layer's copy: every field read as `any`
type PruneRequestInput struct {
	MaintenanceInput
	OlderThanDays any `json:"older_than_days,omitempty"`
}
type LogRequestInput struct {
	Op      string `json:"op,omitempty"`
	Limit   any    `json:"limit,omitempty"`
	SinceMS any    `json:"since_ms,omitempty"`
	Cursor  any    `json:"cursor,omitempty"`
}
```

```go
// and, beside it, the shape spelled again as a schema literal
opapi.Spec{Name: opapi.MemoryPrune, InputSchema: maintenanceSchema(true)}
```

Seven operations carried a **hand-written schema literal** (`rememberSchema`,
`maintenanceSchema`, `logSchema` and the bulk-forget's own) and the other nine
carried an **app struct** whose schema was derived from the app layer — so the
family's shape lived in the app in **both** forms, and the family was the only
one in the tree whose request shape had no home in the contract at all.

Its rules lived in hand-written readers that never refused anything:

| the reader | what it did |
|---|---|
| `admittedDryRun` | a boolean, or a string where "false" and "0" are off |
| `admittedDays` | a number of days, or a string of digits; anything else is no age |
| `admittedLog` | the page is twenty rows, never fewer than one, never more than a thousand |

and the rest of the family's rules — the search page of ten, the list page of a
hundred, the blank ids that are dropped, the ids that are trimmed — lived in
the app's own helpers.

## 2. What was built

### 2.1 Twelve rows serve sixteen operations

The rows live in the contract now (`kernel/contract/opapi/requests.go`):

| the row | the operations | the fields |
|---|---|---|
| `MemoryRecordRequest` | `memory_get`, `memory_forget`, `memory_promote` | the record |
| `MemoryListRequest` | `memory_list` | the page, the cursor |
| `MemorySearchRequest` | `memory_search` | the query, the page |
| `MemoryRelatedRequest` | `memory_find_related` | the seed, the page |
| `MemoryRememberRequest` | `memory_add` | the record's content and its metadata |
| `MemorySupersedeRequest` | `memory_supersede` | the content and the old record |
| `MemoryBulkForgetRequest` | `memory_bulk_forget` | the records |
| `MemoryPruneRequest` | `memory_prune` | the age, the dry-run flag |
| `MemoryMaintenanceRequest` | `memory_tidy`, `memory_clean` | the dry-run flag |
| `MemoryAuditRequest` | `memory_audit` | nothing |
| `MemoryLogRequest` | `memory_log` | the operations, the page, the window, the cursor |
| `MemoryDistillRequest` | `memory_consolidate`, `profile_rebuild` | nothing |

The app layer keeps no copy of the family: the **seven** literals and the
**twelve** request structs are **gone**, and the operations bind through the
contract's rows. The contract's row table grows from **94** to **110**.

Three rows are shared because the operations really are the same one: the get,
the forget and the promote act on **the same record**; the tidy and the clean
are **the same hygiene**; and the consolidate and the profile rebuild **ask for
nothing at all**.

The add and the supersede share their record's fields through one declaration
(`MemoryContentRequest`), so the record's shape is written **once** in the
contract — a row that spelled the seven fields twice would be two homes for
one row, which is the thing this program is about.

### 2.2 The contract grew ONE new word, and TWO readers

The family speaks in types the contract already had — a **text** for the id,
the query, the cursor, the operation filter, the subject, the type, the
evidence; a **`Limit`** for the page and the window; a **`TextArray`** for the
records to forget; a **`NumberFlag`** for the age (a number, or the string a
query string carries for one); a **`BoolFlag`** for the dry-run flag (a
boolean, or the string a query string carries for one) — with **one**
exception.

The **tags** are a map whose values are texts, and the old literal said so
(`"tags":{"type":"object","additionalProperties":{"type":"string"}}`). A plain
Go map would derive *"an object, or null"* — the null being the shape's own
noise — and that null would have **loosened** the door: a body the old
literal refused (`{"tags":null}`) would have been admitted. So the contract
grew the missing word:

```go
// TextMap is a request field that carries a map whose values are texts, and
// knows whether it was sent at all.
//
// The values are TEXTS: a value that is not a text is refused, the way the
// door refuses it.
type TextMap struct {
	present bool
	values  map[string]string
}
```

The schema package learned **one** more structural marker for it — a method is
enough, so it needs no import from the contracts:

```go
// textMap is the marker a request field carries when it holds a map whose
// values are texts.
type textMap interface{ TextMap() }
```

The **dry-run flag** needed two readers more, and both are the flag's own
reading:

- `Present()` — a flag that was **not sent** means *only report*, and a flag
  that was sent as `false` means *do it*. They are different answers, so the
  flag has to say which one it is.
- `IsText()` — the flag's own spelling is the family's ("false" and "0" are
  off, and "False" is on), and `Text()` alone cannot tell an **empty** string
  from a boolean.

### 2.3 The family's rules stayed in the family

The rules are the memory family's, not the contract's, so they live in
`kernel/app/memory/operations.go`:

```go
// dryRun reads the family's own dry-run flag: a flag that was not sent means
// "only report", a boolean is the flag, and a string is the flag's own
// spelling — "false" and "0" are off, and anything else is on.
func dryRun(flag opapi.BoolFlag) bool {
	if !flag.Present() {
		return true
	}
	if flag.IsText() {
		return !(flag.Text() == "false" || flag.Text() == "0")
	}
	value, _ := flag.Value().(bool)
	return value
}
```

```go
// days reads the family's own age: a number of days, or the string a query
// string carries for one — and a string that is not digits is no age at all.
func days(flag opapi.NumberFlag) int {
	switch value := flag.Value().(type) {
	case float64:
		return int(value)
	case string:
		number := 0
		for _, r := range value {
			if r < '0' || r > '9' {
				return 0
			}
			number = number*10 + int(r-'0')
		}
		return number
	}
	return 0
}
```

The **log page** is twenty rows unless a number was asked for, never fewer than
one and never more than a thousand; the **search page** is ten rows and never
more than a hundred; the **list page** is a hundred rows and never more than a
thousand; and the **blank ids** of a bulk forget are dropped and the ids are
trimmed.

### 2.4 The published document moved in shape, not in meaning

The memory family's routes **are** in the console's route table, so their
bodies are rendered in the published document — and the bodies now carry the
**derived** form: the property keys are sorted, the schema says
`"required": null` where nothing is required, and the supersede's `required`
list reads `["content","old_id"]` instead of `["old_id","content"]`.

**Nothing changed in meaning.** A semantic comparison of the whole document
(old against new, every path, ignoring the key order and the order of the
`required` set — a JSON Schema's `required` is a set, not a list) finds **zero**
changed paths, and the generated client and the browser's generated types are
**unchanged**.

## 3. What was measured

| | before | after |
|---|---|---|
| request rows held by the contract | **94** | **110** |
| memory operations with a row | **0** (of 16) | **16** (of 16) |
| memory row types living in the contract | **0** | **12** |
| hand-written input schemas in the memory family | **7** | **0** |
| hand-written request structs in the memory family | **12** | **0** |
| hand-written input schemas in the app layer | **91** | **84** |

The measurement script (`.temp_files/w543_measure.py`) reads `HEAD` (W5.42's
merge, `95c46043`) and the working tree and counts the same things in both.

## 4. The mutations

Five reverted mutations prove the slice (`.temp_files/w543_mutations.py`;
every mutation was reverted and the tree is back to green).

**M1 — the app puts a hand-written schema back beside the memory's rows.**

```
--- FAIL: TestTheRegistrysDeclaredInputIsTheRow (0.00s)
```

**M2 — the contract drops one of the memory family's rows.**

```
--- FAIL: TestTheMemoryRowsCarryTheFamiliesOwnRules (0.00s)
```

**M3 — the app forgets that "0" is the dry-run flag's other off.**

```
--- FAIL: TestTheMemoryRowsCarryTheFamiliesOwnRules (0.00s)
```

**M4 — the app's age reader accepts a string that is not digits.**

```
--- FAIL: TestTheMemoryRowsCarryTheFamiliesOwnRules (0.00s)
```

**M5 — the schema package stops naming the values of a map of texts.**

```
--- FAIL: TestTheMemoryRowsCarryTheFamiliesOwnRules (0.00s)
```

M5 was **not** caught by the first run of the family test, and the reason was
the test's own: three of its "must be refused" bodies were refused for the
wrong reason — a **missing** required field rather than the mistyped one. The
bodies now carry the required fields, so the refusal they prove is the one the
row says.

## 5. What is untouched

- **No daemon behaviour changed.** The door already refused the mistyped and
  the null bodies, with the same words and the same types: a number where a
  text belongs, a null where a text belongs, a number where a boolean-or-text
  belongs, a number where a map belongs — all of them were refused by the old
  literals, and the derived schemas say the same thing. The app's own
  admission test (`kernel/app/memory/operations_test.go`) still pins them: a
  null `tags`, a null `ids`, a null `dry_run`, a `dry_run` of `1`, an `ids`
  member that is not a text, and an `older_than_days` that is a boolean are
  all refused, and the refusal for a boolean age still reads
  "$.older_than_days has wrong type: got boolean, want number|string".
- **One app-level refusal became unreachable, and the door already owned it.**
  The old `admittedDryRun` said "args.dry_run must be a boolean" for a body the
  door had already refused; the family now reads the flag the door admitted,
  and the door's own wording is the one that is spoken.
- **The published document moved in shape only** — a semantic comparison finds
  **zero** changed paths, and the generated client and the browser's generated
  types are unchanged.
- **No layer rule moved.** `archcheck` reports 0 violations: `opapi` is a
  contract (L1), and the schema package's markers are structural.
- **The gate is green**: `gofmt`, `go build ./...`, `go vet ./...`,
  `go test ./...`, `depscheck`, `sdkgen -check`, `deadcodecheck`, `archcheck`,
  `bodydoor`, `structure-md -check`, `openapi -check`, `docsindex`,
  `changelog-lint`, `docclaimscheck`, `gitleaks`, `staticcheck`, and the
  browser's `typecheck`, `build` and `deadcode`.

## 6. What remains open

- **The tenant family still writes its own schemas** — six operations, two
  literals and two request structs, with the id read raw. Their rows are the
  next slice's work.

  **Done in W5.44 for the tenant family** — see
  [364](364-w544-the-tenant-family-has-one-request-row-per-operation-evidence.md);
  the contract needed **no** new word for them, and all **six** of the tenant
  family's operations now have a row.
- **The app layer still carries 84 hand-written input schemas.** The biggest
  families left are the **channels** (6), the **journal** (6), the **steer**
  (6), the **tenants** (6), the **audit** (5), the **tools** (5), the
  **approvals** (4), the **system** (4), and thirty more families of one to
  three.
- **Those families read their fields loosely** — `any` and `json.RawMessage`
  fields with hand-written readers that tolerate what the door would refuse.
- **The catalogue's `Args` and the request row are still two lists.**
- **The console's ten native routes are not in the catalogue's route table.**
- **The console's route policy answers a wrong verb in plain text**
  ("method not allowed"), not with the envelope — a second refusal shape on the
  wire.

---

*Done in W5.43.*
