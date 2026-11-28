# W5.45 — the journal family has one request row per operation

## 1. What was wrong

The **journal** family is the daemon's own log: the head, the tail, the grep,
the export, the changelog, the cache statistics, the statistics and the trace.
Its **eight** operations declared their request shape **twice**, across **four**
files:

```go
// the app layer's copy
type TailRequest struct {
	N json.RawMessage `json:"n,omitempty"`
}

type GrepRequest struct {
	Pattern       json.RawMessage `json:"pattern,omitempty"`
	Kind          json.RawMessage `json:"kind,omitempty"`
	Subject       json.RawMessage `json:"subject,omitempty"`
	Actor         json.RawMessage `json:"actor,omitempty"`
	CorrelationID json.RawMessage `json:"correlation_id,omitempty"`
	Limit         json.RawMessage `json:"limit,omitempty"`
}

type ExportRequest struct {
	SinceMS     json.RawMessage `json:"since_ms,omitempty"`
	Correlation json.RawMessage `json:"correlation,omitempty"`
}

type WindowRequest struct {
	Limit   json.RawMessage `json:"limit,omitempty"`
	SinceMS json.RawMessage `json:"since_ms,omitempty"`
}

type WhyRequest struct {
	EventID json.RawMessage `json:"event_id,omitempty"`
}
```

```go
// and, beside them, the shape spelled again as a schema literal
opapi.Spec{Name: opapi.JournalGrep, InputSchema: json.RawMessage(`{"type":"object","additionalProperties":true,"properties":{"pattern":{"type":"string"},"kind":{"type":"string"},"subject":{"type":"string"},"actor":{"type":"string"},"correlation_id":{"type":"string"},"limit":{"type":"number"}}}`)}
```

Every field was read **raw** and unpacked by hand-written readers:

```go
// rawValue unpacks the raw body; optionalString insists the field is a text;
// lenientInt64 reads a number truncated toward zero and says 0 for anything else.
func optionalString(raw json.RawMessage, key string) (string, error) {
	if len(raw) == 0 {
		return "", nil
	}
	s, ok := rawValue(raw).(string)
	if !ok {
		return "", fmt.Errorf("args.%s must be a string", key)
	}
	return s, nil
}
```

So the family had **two** declarations of one shape, **three** readers that had
to unpack the raw body to find out what it was, and **four** type refusals of
its own — where the door already refused the same bodies with the same words.

## 2. What was built

### 2.1 Seven rows serve eight operations

The rows live in the contract now (`kernel/contract/opapi/requests.go`):

| the row | the operations | the fields |
|---|---|---|
| `JournalReadRequest` | `journal_head`, `journal_stats` | nothing |
| `JournalTailRequest` | `journal_tail` | the count |
| `JournalGrepRequest` | `journal_grep` | the pattern, the kind, the subject, the actor, the correlation, the count |
| `JournalExportRequest` | `journal_export` | the window, the correlation |
| `JournalChangelogRequest` | `changelog` | the page, the window |
| `JournalCacheStatsRequest` | `cache_stats` | the window |
| `JournalWhyRequest` | `why` | the event |

The app layer keeps no copy of the family: the **six** literals and the **six**
request structs are **gone**, and the operations bind through the contract's
rows. The contract's row table grows from **116** to **124**.

### 2.2 The cache statistics kept their own row

The changelog and the cache statistics both take a window, so one window row
could have served them both. It could not: the changelog's row also carries a
**page**, and a caller that sent one to the statistics would have been told it
was the wrong shape — a question the statistics cannot answer. Sharing the row
would have **tightened** the door for a body the old literal accepted (the old
`cache_stats` literal carried `since_ms` alone, and a `limit` in that body was
an unknown member the door let through).

So the statistics kept a row of their own: the **window alone**. Two operations
share a row only when they really are the same shape.

### 2.3 The contract needed no new vocabulary for them

The family speaks in types the contract already had — a **text** for the
pattern, the kind, the subject, the actor, the correlation and the event's id,
a **`Limit`** for the count and the window (a limit knows **whether it was sent
at all**, so *no count was asked for* and *a count of zero* stay different
answers), and an **empty row** for the two reads that ask for nothing. The
event's id is **not** trimmed: it names one event, and the tracer is the one
that knows which.

### 2.4 The family's rules stayed in the family

The rules are the journal family's, not the contract's, so they live in
`kernel/app/journal/`:

```go
// Tail returns the last n events (20 when none was asked for, clamped to
// 1..10,000) read from the newest segments backwards, with the head checkpoint
// taken first.
func (s *Service) Tail(_ context.Context, in opapi.JournalTailRequest) (EventsOutput, error) {
	n := min(max(opapi.LimitValue(in.N, defaultTailN), 1), maxTailN)
```

```go
// Changelog: a page that was not asked for is twenty entries, and a page that
// was asked for but is not positive falls back to the same twenty.
limit := defaultChangelogLimit
if n := int(in.Limit.Number()); in.Limit.Present() && n > 0 {
	limit = n
}
limit = min(limit, maxChangelogLimit)
```

The grep keeps its hundred matches and its `1..10,000` clamp, the export keeps
its window and its correlation scope, the cache statistics keep echoing the
window they folded, and the trace keeps refusing a blank event id with the
daemon's own words.

### 2.5 The published document did not move

The journal's routes are the daemon's own — the console's route table carries
only `journal_grep`, and it renders that route's **query arguments**, not a
request body. `openapi -check` reports the document, the generated client and
the browser's generated types **in sync** and **unchanged**.

## 3. What was measured

| | before | after |
|---|---|---|
| request rows held by the contract | **116** | **124** |
| journal operations with a row | **0** (of 8) | **8** (of 8) |
| journal row types living in the contract | **0** | **7** |
| hand-written input schemas in the journal family | **6** | **0** |
| hand-written request structs in the journal family | **6** | **0** |
| hand-written input schemas in the app layer | **78** | **72** |

The measurement script (`.temp_files/w545_measure.py`) reads `HEAD` (W5.44's
merge, `1020d26f`) and the working tree and counts the same things in both.

## 4. The mutations

Five reverted mutations prove the slice (`.temp_files/w545_mutations.py`;
every mutation was reverted and the tree is back to green).

**M1 — the app puts a hand-written schema back beside the journal's rows.**

```
--- FAIL: TestTheRegistrysDeclaredInputIsTheRow (0.00s)
```

**M2 — the contract drops one of the journal family's rows.**

```
--- FAIL: TestTheJournalRowsCarryTheFamiliesOwnRules (0.00s)
```

**M3 — the contract points the cache statistics at the changelog's row.**

```
--- FAIL: TestTheJournalRowsCarryTheFamiliesOwnRules (0.00s)
```

**M4 — the app stops reading the count the tail's row carries.**

```
--- FAIL: TestTheJournalRowsCarryTheFamiliesOwnRules (0.00s)
```

**M5 — the app stops reading the window the changelog's row carries.**

```
--- FAIL: TestTheJournalRowsCarryTheFamiliesOwnRules (0.00s)
```

## 5. What is untouched

- **No daemon behaviour changed.** The door already refused the mistyped bodies
  with the same words and the same types: a count that was not a number was
  refused by the old literals (`"n":{"type":"number"}`, `"limit":{"type":"number"}`,
  `"since_ms":{"type":"number"}`), a filter that was not a text was refused by
  the old literals (`"pattern":{"type":"string"}`), and the derived schemas say
  exactly the same thing.
- **Six app-level refusals became unreachable, and the door already owned
  them.** The old readers said "args.pattern must be a string",
  "args.kind must be a string", "args.subject must be a string",
  "args.actor must be a string", "args.correlation_id must be a string" and
  "args.correlation must be a string" for bodies the door had already refused;
  the family now reads the body the door admitted, and the door's own wording is
  the one that is spoken. The app's own tests moved with them: the mistyped
  filters are now the **door's** refusal (the family's own test proves it), and
  the family's own refusal — a blank event id — is still the family's.
- **The lenient readings are gone, and the door was already stricter.** A count
  that was sent as a string, a window that was sent as a string and a filter
  that was sent as a number were *tolerated* by the old readers; the door
  refused all of them already, so the leniency was unreachable — except for a
  `null`, which the door refuses as well (a null is not a number, and not a
  text) and which the rows read as a count of zero.
- **The published document did not move.** The journal's request bodies are not
  rendered in the published document, and the derived schemas say exactly what
  the old literals said.
- **No layer rule moved.** `archcheck` reports 0 violations: `opapi` is a
  contract (L1), and the app layer reads the contract it is given.
- **The gate is green**: `gofmt`, `go build ./...`, `go vet ./...`,
  `go test ./...`, `depscheck`, `sdkgen -check`, `deadcodecheck`, `archcheck`,
  `bodydoor`, `structure-md -check`, `openapi -check`, `docsindex`,
  `changelog-lint`, `docclaimscheck`, `gitleaks`, `staticcheck`, and the
  browser's `typecheck`, `build` and `deadcode`.

## 6. What remains open

- **The app layer still carries 72 hand-written input schemas.** The biggest
  families left are the **channels** (6), the **steer** (6), the **audit** (5),
  the **tools** (5), the **approvals** (4), the **system** (4), and thirty more
  families of one to three.
- **Those families read their fields loosely** — `any` and `json.RawMessage`
  fields with hand-written readers that tolerate what the door would refuse.
- **The catalogue's `Args` and the request row are still two lists.**
- **The console's ten native routes are not in the catalogue's route table.**
- **The console's route policy answers a wrong verb in plain text**
  ("method not allowed"), not with the envelope — a second refusal shape on the
  wire.

---

*Done in W5.45.*
