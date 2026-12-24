// SPDX-License-Identifier: MIT

package opapi

// The request rows the console's operations accept.
//
// A request row is the SHAPE of an operation's request: the fields it names,
// their types, and which of them must arrive. ONE declaration, three readers:
//
//   - the operation registry derives the operation's input schema from it, so
//     the published contract and the row cannot drift;
//   - the application layer decodes it, so the runtime accepts what the
//     schema promises;
//   - the console builds its arguments from it, so a caller cannot spell a
//     field the operation does not have.
//
// The rules the whole tree reads the same way:
//
//   - a field WITHOUT `omitempty` is REQUIRED — the daemon's door refuses a
//     request that does not carry it;
//   - a field WITH `omitempty` may be absent, and Args leaves it out when it
//     holds its zero value, exactly as the wire has always carried it.
//
// A row that is written twice — once here, once in the surface that sends it —
// is a row with two homes, and two homes drift: the surface keeps sending a
// field the operation never declared, and nothing says so.

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"strconv"
	"strings"

	"github.com/agezt/agezt/kernel/contract/boardapi"
	"github.com/agezt/agezt/kernel/contract/skillapi"
)

// ArtifactGetRequest is the artifact_get request row: the artifact's ref.
type ArtifactGetRequest struct {
	Ref string `json:"ref,omitempty"`
}

// FileMkdirRequest is the file_mkdir request row: the directory to create,
// and whether its missing parents are created too.
type FileMkdirRequest struct {
	Path    string `json:"path,omitempty"`
	Parents bool   `json:"parents,omitempty"`
}

// FileRenameRequest is the file_rename request row: the entry's current name
// and its new one.
type FileRenameRequest struct {
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`
}

// FileDeleteRequest is the file_delete request row: the entry to remove, and
// whether a directory is removed with its contents.
type FileDeleteRequest struct {
	Path      string `json:"path,omitempty"`
	Recursive bool   `json:"recursive,omitempty"`
}

// FileRestoreRequest is the file_restore request row: the checkpoint to
// restore.
type FileRestoreRequest struct {
	ID string `json:"id,omitempty"`
}

// SkillRestoreRequest is the skill_restore request row: the skill, the status
// it is restored to, and why.
//
// `id` and `status` are REQUIRED: a restore without them has nothing to
// restore.
type SkillRestoreRequest struct {
	ID     string          `json:"id"`
	Status skillapi.Status `json:"status"`
	Reason string          `json:"reason,omitempty"`
}

// WorkflowRestoreRequest is the workflow_restore request row: the workflow
// snapshot to restore and why.
type WorkflowRestoreRequest struct {
	Workflow Object `json:"workflow,omitempty"`
	Reason   string `json:"reason,omitempty"`
}

// ConfigSetRequest is the config_set request row: the setting's name and the
// value to store under it.
type ConfigSetRequest struct {
	Name  string `json:"name,omitempty"`
	Value string `json:"value,omitempty"`
}

// ChannelOAuthCallbackRequest is the channel_oauth_callback request row: the
// provider's authorization code and the state it was asked for.
type ChannelOAuthCallbackRequest struct {
	Code  string `json:"code,omitempty"`
	State string `json:"state,omitempty"`
}

// ChannelAccountSetRequest is the channel_account_set request row: the
// channel's kind, the account's label, the field's name and the field's value.
//
// Every field is a text: an absent one is an absent field, and the accounts
// service is the one that validates what a field may hold.
type ChannelAccountSetRequest struct {
	Kind  string `json:"kind,omitempty"`
	Label string `json:"label,omitempty"`
	Name  string `json:"name,omitempty"`
	Value string `json:"value,omitempty"`
}

// ChannelAccountRemoveRequest is the channel_account_remove request row: the
// channel's kind and the account's label.
type ChannelAccountRemoveRequest struct {
	Kind  string `json:"kind,omitempty"`
	Label string `json:"label,omitempty"`
}

// ChannelSendRequest is the send request row: the channel to send through, the
// recipient, and the text.
type ChannelSendRequest struct {
	Channel string `json:"channel,omitempty"`
	To      string `json:"to,omitempty"`
	Text    string `json:"text,omitempty"`
}

// ChannelOAuthStartRequest is the channel_oauth_start request row: the
// channel's kind, the connection's label and the provider's own credentials.
type ChannelOAuthStartRequest struct {
	Kind         string `json:"kind,omitempty"`
	Label        string `json:"label,omitempty"`
	ClientID     string `json:"client_id,omitempty"`
	ClientSecret string `json:"client_secret,omitempty"`
	RedirectURI  string `json:"redirect_uri,omitempty"`
	InstanceURL  string `json:"instance_url,omitempty"`
}

// ChannelOAuthStatusRequest is the channel_oauth_status request row: the
// state the flow was started with.
type ChannelOAuthStatusRequest struct {
	State string `json:"state,omitempty"`
}

// ChannelGatewayRequest is the request row of the two gateway reads: the
// gateway's url, its backend, its session and its key.
//
// The two reads ask for the same thing — one answers whether the session is
// logged in, the other hands out the login QR — so they share the row.
type ChannelGatewayRequest struct {
	URL     string `json:"url,omitempty"`
	Backend string `json:"backend,omitempty"`
	Session string `json:"session,omitempty"`
	Key     string `json:"key,omitempty"`
}

// ChannelInboxRequest is the inbox request row: the page size, the channel to
// read, and the cursor to continue from.
//
// The page size is a number the caller may leave out — the inbox keeps its own
// default — so the row says whether it was asked at all.
type ChannelInboxRequest struct {
	Limit   Limit  `json:"limit,omitempty"`
	Channel string `json:"channel,omitempty"`
	Cursor  string `json:"cursor,omitempty"`
}

// ChannelListRequest is the channel_list request row: the inventory of every
// channel and its fields: nothing to ask.
type ChannelListRequest struct{}

// ChannelACPRequest is the acp_agents request row: the ACP agents the daemon
// knows: nothing to ask.
type ChannelACPRequest struct{}

// WorkflowWebhookRequest is the workflow_webhook request row: the workflow's
// name, the secret that authenticates the call, and the payload to run.
type WorkflowWebhookRequest struct {
	Ref     string   `json:"ref,omitempty"`
	Secret  string   `json:"secret,omitempty"`
	Payload AnyValue `json:"payload,omitempty"`
}

// AnyValue is a request field that carries ANY JSON value.
//
// The daemon reads it as it comes, so the row says "any JSON value" — and the
// schema derived from the row names exactly that (the union of the JSON
// types) rather than leaving an empty property schema that says nothing.
type AnyValue struct {
	value any
}

// AnyValueOf wraps a value as a field that carries any JSON value.
func AnyValueOf(value any) AnyValue { return AnyValue{value: value} }

// AnyJSONValue marks the type as carrying any JSON value, so the schema
// derives the union of the JSON types for it.
func (AnyValue) AnyJSONValue() {}

// UnmarshalJSON reads the value as it comes.
func (v *AnyValue) UnmarshalJSON(data []byte) error {
	return json.Unmarshal(data, &v.value)
}

// MarshalJSON writes the value as it came.
func (v AnyValue) MarshalJSON() ([]byte, error) {
	if v.value == nil {
		return []byte("null"), nil
	}
	return json.Marshal(v.value)
}

// Value returns the value the field carries.
func (v AnyValue) Value() any { return v.value }

// Text is a request field that carries a text — and knows whether it was sent
// at all.
//
// A field that was not sent and a field that was sent as an empty text are
// different answers: one says "leave it alone", the other says "clear it".
// A plain string cannot tell them apart, so the row carries the difference.
type Text struct {
	present bool
	value   string
}

// UnmarshalJSON reads the text as it came.
func (t *Text) UnmarshalJSON(data []byte) error {
	var decoded any
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	switch value := decoded.(type) {
	case string:
		t.present, t.value = true, value
	case nil:
		// A null carries no text, but it was sent: the field is present and
		// carries the empty text.
		t.present, t.value = true, ""
	default:
		return fmt.Errorf("must be a string")
	}
	return nil
}

// MarshalJSON writes the text as it came.
func (t Text) MarshalJSON() ([]byte, error) { return json.Marshal(t.value) }

// Value returns the text the field carries.
func (t Text) Value() any { return t.value }

// Present reports whether the field carried a text at all.
func (t Text) Present() bool { return t.present }

// String returns the text the field carries.
func (t Text) String() string { return t.value }

// JSONText marks the type as carrying a text, so the schema derives the text
// itself.
func (Text) JSONText() {}

// TextArray is a request field that carries a list of texts — a list, and
// nothing else — and knows whether it was sent at all.
//
// The members are texts: a member that is not a text is refused, the way the
// door refuses it.
type TextArray struct {
	present bool
	members []string
}

// UnmarshalJSON reads the list as it came.
func (a *TextArray) UnmarshalJSON(data []byte) error {
	var decoded any
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	switch value := decoded.(type) {
	case []any:
		members := make([]string, 0, len(value))
		for _, member := range value {
			text, ok := member.(string)
			if !ok {
				return fmt.Errorf("must be a list of texts")
			}
			members = append(members, text)
		}
		a.present, a.members = true, members
	case nil:
		// A null carries no list, but it was sent: the field is present and
		// carries the empty list.
		a.present, a.members = true, nil
	default:
		return fmt.Errorf("must be a list of texts")
	}
	return nil
}

// MarshalJSON writes the list as it came.
func (a TextArray) MarshalJSON() ([]byte, error) { return json.Marshal(a.members) }

// Value returns the list the field carries.
func (a TextArray) Value() any { return a.members }

// Present reports whether the field carried a list at all.
func (a TextArray) Present() bool { return a.present }

// Members returns the texts the list carries.
func (a TextArray) Members() []string { return a.members }

// TextArray marks the type as carrying a list of texts, so the schema derives
// the list itself.
func (TextArray) TextArray() {}

// Integer is a request field that carries an integer — and knows whether it
// was sent at all.
//
// A count that was not sent and a count of zero are different answers, the
// same way they are for a limit.
type Integer struct {
	present bool
	value   int64
}

// UnmarshalJSON reads the integer as it came.
func (i *Integer) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if bytes.Equal(trimmed, []byte("null")) {
		// A null carries no integer, but it was sent: the field is present and
		// carries the zero.
		i.present, i.value = true, 0
		return nil
	}
	// The number is read as it was written, so a count that does not fit in a
	// float still reads as itself. A string is not a number, even when it
	// carries one.
	if len(trimmed) == 0 || trimmed[0] == '"' {
		return fmt.Errorf("must be an integer")
	}
	var number json.Number
	if err := json.Unmarshal(trimmed, &number); err != nil {
		return fmt.Errorf("must be an integer")
	}
	value, err := number.Int64()
	if err != nil {
		return fmt.Errorf("must be an integer")
	}
	i.present, i.value = true, value
	return nil
}

// MarshalJSON writes the integer as it came.
func (i Integer) MarshalJSON() ([]byte, error) { return json.Marshal(i.value) }

// Value returns the integer the field carries.
func (i Integer) Value() any { return i.value }

// Present reports whether the field carried an integer at all.
func (i Integer) Present() bool { return i.present }

// Number returns the integer the field carries.
func (i Integer) Number() int64 { return i.value }

// JSONInteger marks the type as carrying an integer, so the schema derives
// the integer itself.
func (Integer) JSONInteger() {}

// Object is a request field that carries a JSON object.
//
// The row says "an object" and not "an object or null": a missing object and a
// null one are different answers, and the daemon reads the difference.
type Object struct {
	present bool
	value   map[string]any
}

// ObjectOf wraps a map as a field that carries a JSON object.
func ObjectOf(value map[string]any) Object {
	return Object{present: true, value: value}
}

// UnmarshalJSON reads the object as it came.
func (o *Object) UnmarshalJSON(data []byte) error {
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		return fmt.Errorf("must be an object")
	}
	// The object's numbers are read as they were written: a number that does not
	// fit in a float still reads as itself, because the row carries the object
	// and the domain reads it back.
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	var decoded map[string]any
	if err := decoder.Decode(&decoded); err != nil {
		return err
	}
	o.value = decoded
	o.present = true
	return nil
}

// MarshalJSON writes the object as it came.
func (o Object) MarshalJSON() ([]byte, error) { return json.Marshal(o.value) }

// Value returns the object the field carries.
func (o Object) Value() any { return o.value }

// Map returns the object the field carries.
func (o Object) Map() map[string]any { return o.value }

// Present reports whether the field carried an object at all: an object that
// was not sent and an empty one are different answers.
func (o Object) Present() bool { return o.present }

// JSONObject marks the type as carrying a JSON object, so the schema derives
// the object itself.
func (Object) JSONObject() {}

// BoolFlag is a request field that carries a boolean — or the STRING a query
// string carries for one, because a browser's query carries "true", not true.
//
// The row says both forms are allowed: the schema derived from it is the union
// of the two. The string is kept as it came, so the reader decides what a
// string means: BoolFlagValue refuses a string that is not a boolean, and
// BoolFlagOrFalse reads anything it does not know as false.
type BoolFlag struct {
	present bool
	kind    flagKind
	boolean bool
	text    string
}

// flagKind says which form the flag arrived as.
type flagKind int

const (
	// flagBoolean is a boolean that arrived as a boolean.
	flagBoolean flagKind = iota
	// flagText is a string that arrived as a string.
	flagText
	// flagOther is a value that is neither — the door refuses it before the
	// reader ever sees it, but the reader refuses it too.
	flagOther
)

// UnmarshalJSON reads the flag as it comes: a boolean, or a string to be read
// as one.
func (f *BoolFlag) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	switch value := raw.(type) {
	case bool:
		f.present, f.kind, f.boolean, f.text = true, flagBoolean, value, ""
	case string:
		f.present, f.kind, f.boolean, f.text = true, flagText, strictFlag(value), value
	default:
		f.present, f.kind, f.boolean, f.text = true, flagOther, false, ""
	}
	return nil
}

// MarshalJSON writes the flag as the boolean it carries.
func (f BoolFlag) MarshalJSON() ([]byte, error) {
	return json.Marshal(f.boolean)
}

// Value returns the flag's boolean — the value it rides the wire as.
func (f BoolFlag) Value() any { return f.boolean }

// Present reports whether the flag carried anything at all: a flag that was
// not sent and a flag that was sent as false are different answers.
func (f BoolFlag) Present() bool { return f.present }

// Text returns the flag's string, when that is how the flag came.
//
// The string is kept as it came, so a family that reads a flag its own way —
// one that says "on" is on, say — can still read it: the flag's own reading
// is the family's, not the contract's.
func (f BoolFlag) Text() string {
	if f.kind == flagText {
		return f.text
	}
	return ""
}

// IsText reports whether the flag came as the string that stands for it.
//
// The empty string is a string too, so a family that reads the flag's own
// spelling asks this first: Text() alone cannot tell an empty string from a
// boolean.
func (f BoolFlag) IsText() bool { return f.kind == flagText }

// BooleanOrString marks the type as carrying a boolean or a boolean string,
// so the schema derives the union of the two.
func (BoolFlag) BooleanOrString() {}

// BoolFlagValue reads a flag field of a request row: a boolean, or the string
// a query string carries for one ("true", "1", "yes" and their negatives).
//
// A value that is neither is refused, with the daemon's own wording — a flag
// that stops working must not look like a flag that was never set.
func BoolFlagValue(flag BoolFlag, key string) (bool, error) {
	switch {
	case !flag.present:
		return false, nil
	case flag.kind == flagBoolean:
		return flag.boolean, nil
	case flag.kind == flagText:
		switch strings.ToLower(strings.TrimSpace(flag.text)) {
		case "true", "1", "yes":
			return true, nil
		case "false", "0", "no":
			return false, nil
		}
	}
	return false, fmt.Errorf("args.%s must be a boolean", key)
}

// BoolFlagOrFalse reads a flag field of a request row the lenient way: a
// boolean, or the string "true"/"1" — anything else reads as false.
//
// This is the reading the "enabled" flag has always had, and it stays: a
// toggle that was always on must not be refused by a spelling.
func BoolFlagOrFalse(flag BoolFlag) bool {
	switch {
	case !flag.present:
		return false
	case flag.kind == flagBoolean:
		return flag.boolean
	case flag.kind == flagText:
		return strings.EqualFold(flag.text, "true") || flag.text == "1"
	}
	return false
}

// strictFlag reads a flag's string the strict way: it is on when it says so,
// and off when it says the other thing.
func strictFlag(text string) bool {
	switch strings.ToLower(strings.TrimSpace(text)) {
	case "true", "1", "yes":
		return true
	}
	return false
}

// Limit is a request field that carries a number, and knows whether it was
// sent at all.
//
// "No limit asked" and "zero" are different answers, and a row that cannot
// tell them apart would answer both the same way.
type Limit struct {
	present bool
	value   float64
}

// UnmarshalJSON reads the number as it comes.
func (l *Limit) UnmarshalJSON(data []byte) error {
	var decoded float64
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	l.present, l.value = true, decoded
	return nil
}

// MarshalJSON writes the number as it came.
func (l Limit) MarshalJSON() ([]byte, error) { return json.Marshal(l.value) }

// Value returns the number the field carries.
func (l Limit) Value() any { return l.value }

// Present reports whether the field carried a number at all: a limit that was
// not sent and a limit of zero are different answers.
func (l Limit) Present() bool { return l.present }

// Number returns the number the field carries, as it came.
func (l Limit) Number() float64 { return l.value }

// JSONNumber marks the type as carrying a number, so the schema derives the
// number itself.
func (Limit) JSONNumber() {}

// LimitValue reads a limit field of a request row: the number it carries, or
// the fallback when the row did not ask for one.
func LimitValue(limit Limit, fallback int) int {
	if !limit.present {
		return fallback
	}
	return int(limit.value)
}

// NumberFlag is a request field that carries a number — or the STRING a
// query string carries for one.
//
// The row says both forms are allowed: the schema derived from it is the union
// of the two. The string is kept as it came, so the reader decides what it
// means: the number it parses, and nothing at all when it does not parse.
type NumberFlag struct {
	present bool
	isText  bool
	number  float64
	text    string
}

// UnmarshalJSON reads the number as it comes: a number, or a string to be read
// as one.
func (n *NumberFlag) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	switch value := raw.(type) {
	case float64:
		n.present, n.isText, n.number, n.text = true, false, value, ""
	case string:
		n.present, n.isText, n.number, n.text = true, true, 0, value
	case nil:
		// A null carries no number, but it was sent: the field is present and
		// carries the zero.
		n.present, n.isText, n.number, n.text = true, false, 0, ""
	default:
		return fmt.Errorf("must be a number")
	}
	return nil
}

// MarshalJSON writes the number as it came.
func (n NumberFlag) MarshalJSON() ([]byte, error) {
	if n.isText {
		return json.Marshal(n.text)
	}
	return json.Marshal(n.number)
}

// Value returns the number the field carries.
func (n NumberFlag) Value() any {
	if n.isText {
		return n.text
	}
	return n.number
}

// NumberOrString marks the type as carrying a number or the string a query
// string carries for one, so the schema derives the union of the two.
func (NumberFlag) NumberOrString() {}

// NumberFlagValue reads a number field of a request row: the number it
// carries, or the number its string parses to.
//
// A string that does not parse is no number at all: the parse error is
// ignored, and the value it would have had — a range error's ±Inf — is kept.
func NumberFlagValue(flag NumberFlag) float64 {
	if !flag.present {
		return 0
	}
	if flag.isText {
		number, _ := strconv.ParseFloat(strings.TrimSpace(flag.text), 64)
		return number
	}
	return flag.number
}

// TextList is a request field that carries a list of texts — or the ONE
// comma-separated string a caller sends instead of a list.
//
// The members stay unconstrained on purpose: the handler filters the ones it
// cannot use rather than refusing the whole body, so the list says "texts" and
// the reading says which of them count.
type TextList struct {
	present bool
	isText  bool
	text    string
	members []any
}

// UnmarshalJSON reads the list as it came: a list, or one string to be split.
func (l *TextList) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	switch value := raw.(type) {
	case []any:
		l.present, l.isText, l.text, l.members = true, false, "", value
	case string:
		l.present, l.isText, l.text, l.members = true, true, value, nil
	default:
		return fmt.Errorf("must be a list of texts")
	}
	return nil
}

// MarshalJSON writes the list as it came.
func (l TextList) MarshalJSON() ([]byte, error) {
	if l.isText {
		return json.Marshal(l.text)
	}
	return json.Marshal(l.members)
}

// Value returns the list the field carries.
func (l TextList) Value() any {
	if l.isText {
		return l.text
	}
	return l.members
}

// TextList marks the type as carrying a list of texts or one comma-separated
// string, so the schema derives the union of the two.
func (TextList) TextList() {}

// TextListValue reads a list field of a request row: the texts it carries.
//
// A list's members are trimmed and the blank ones dropped; a string is split
// on commas, the way a caller sends one list as one field.
func TextListValue(list TextList) []string {
	if !list.present {
		return nil
	}
	if list.isText {
		if strings.TrimSpace(list.text) == "" {
			return nil
		}
		return strings.Split(list.text, ",")
	}
	out := make([]string, 0, len(list.members))
	for _, member := range list.members {
		if text, ok := member.(string); ok && strings.TrimSpace(text) != "" {
			out = append(out, strings.TrimSpace(text))
		}
	}
	return out
}

// StrictTextList is a request field that carries a list of texts — or the ONE
// comma-separated string a caller sends instead of a list — and whose members
// ARE texts.
//
// The TextList leaves its members open on purpose: a handler filters the ones
// it cannot use rather than refusing the whole body. This one does not: a
// member that is not a text is refused, the way the door refuses it.
type StrictTextList struct {
	present bool
	isText  bool
	text    string
	members []string
}

// UnmarshalJSON reads the list as it came: a list of texts, or one string.
func (l *StrictTextList) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	switch value := raw.(type) {
	case []any:
		members := make([]string, 0, len(value))
		for _, member := range value {
			text, ok := member.(string)
			if !ok {
				return fmt.Errorf("must be a list of texts")
			}
			members = append(members, text)
		}
		l.present, l.isText, l.text, l.members = true, false, "", members
	case string:
		l.present, l.isText, l.text, l.members = true, true, value, nil
	default:
		return fmt.Errorf("must be a list of texts")
	}
	return nil
}

// MarshalJSON writes the list as it came.
func (l StrictTextList) MarshalJSON() ([]byte, error) {
	if l.isText {
		return json.Marshal(l.text)
	}
	return json.Marshal(l.members)
}

// Value returns the list the field carries.
func (l StrictTextList) Value() any {
	if l.isText {
		return l.text
	}
	return l.members
}

// Present reports whether the field carried a list at all.
func (l StrictTextList) Present() bool { return l.present }

// IsText reports whether the list came as the one string that stands for it.
func (l StrictTextList) IsText() bool { return l.isText }

// Text returns the one string the list came as, when that is how it came.
func (l StrictTextList) Text() string { return l.text }

// Members returns the texts the list carries.
func (l StrictTextList) Members() []string { return l.members }

// StrictTextList marks the type as carrying a list of texts — or the one
// string that stands for it — so the schema derives the union of the two.
func (StrictTextList) StrictTextList() {}

// TextMap is a request field that carries a map whose values are texts, and
// knows whether it was sent at all.
//
// The values are TEXTS: a value that is not a text is refused, the way the
// door refuses it. A plain Go map would say "an object, or null" — the null
// being the shape's own noise — and this one says what the door always said:
// an object whose values are texts, and nothing else.
type TextMap struct {
	present bool
	values  map[string]string
}

// UnmarshalJSON reads the map as it came: an object whose values are texts.
func (m *TextMap) UnmarshalJSON(data []byte) error {
	var decoded map[string]any
	if err := json.Unmarshal(data, &decoded); err != nil {
		return fmt.Errorf("must be a map of texts")
	}
	values := make(map[string]string, len(decoded))
	for key, value := range decoded {
		text, ok := value.(string)
		if !ok {
			return fmt.Errorf("must be a map of texts")
		}
		values[key] = text
	}
	m.present, m.values = true, values
	return nil
}

// MarshalJSON writes the map as it came.
func (m TextMap) MarshalJSON() ([]byte, error) { return json.Marshal(m.values) }

// Value returns the map the field carries.
func (m TextMap) Value() any { return m.values }

// Present reports whether the field carried a map at all.
func (m TextMap) Present() bool { return m.present }

// Values returns the texts the map carries.
func (m TextMap) Values() map[string]string { return m.values }

// TextMap marks the type as carrying a map of texts, so the schema derives the
// map and its text values itself.
func (TextMap) TextMap() {}

// WorkboardListRequest is the workboard_list request row: which tasks to
// list, and how many.
type WorkboardListRequest struct {
	Status          string `json:"status,omitempty"`
	Tenant          string `json:"tenant,omitempty"`
	Assignee        string `json:"assignee,omitempty"`
	IncludeArchived bool   `json:"include_archived,omitempty"`
	Limit           Limit  `json:"limit,omitempty"`
}

// WorkboardShowRequest is the workboard_show request row: the task to read.
type WorkboardShowRequest struct {
	ID string `json:"id,omitempty"`
}

// WorkboardCreateRequest is the workboard_create request row: the task to
// create, who owns it, and how it may be retried.
type WorkboardCreateRequest struct {
	Title          string   `json:"title,omitempty"`
	Description    string   `json:"description,omitempty"`
	Status         string   `json:"status,omitempty"`
	Priority       float64  `json:"priority,omitempty"`
	Tenant         string   `json:"tenant,omitempty"`
	Assignee       string   `json:"assignee,omitempty"`
	Owner          string   `json:"owner,omitempty"`
	IdempotencyKey string   `json:"idempotency_key,omitempty"`
	Tags           TextList `json:"tags,omitempty"`
	Artifacts      TextList `json:"artifacts,omitempty"`
	Criteria       TextList `json:"criteria,omitempty"`
	Seat           string   `json:"seat,omitempty"`
	EscalateTo     string   `json:"escalate_to,omitempty"`
	CorrelationID  string   `json:"correlation_id,omitempty"`
	MaxAttempts    Limit    `json:"max_attempts,omitempty"`
}

// WorkboardClaimRequest is the workboard_claim request row: the task to
// claim, who claims it, and the run it belongs to.
type WorkboardClaimRequest struct {
	ID            string `json:"id,omitempty"`
	Agent         string `json:"agent,omitempty"`
	RunID         string `json:"run_id,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardCommentRequest is the workboard_comment request row: the task to
// comment on, and the comment.
type WorkboardCommentRequest struct {
	ID            string `json:"id,omitempty"`
	Author        string `json:"author,omitempty"`
	Body          string `json:"body,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardReasonRequest is the request row of the workboard's reasoned
// mutations — block, fail, unblock, complete and archive: the task, who acts,
// and why.
type WorkboardReasonRequest struct {
	ID            string `json:"id,omitempty"`
	Actor         string `json:"actor,omitempty"`
	Reason        string `json:"reason,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardProveRequest is the workboard_prove request row: the task to prove
// and the answer that proves it.
type WorkboardProveRequest struct {
	ID            string `json:"id,omitempty"`
	Answer        string `json:"answer,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardSeatRequest is the workboard_seat request row: the task and the
// execution seat it runs on.
type WorkboardSeatRequest struct {
	ID   string `json:"id,omitempty"`
	Seat string `json:"seat,omitempty"`
}

// WorkboardLinkRequest is the workboard_link request row: the task, the kind
// of link, and what it links to.
type WorkboardLinkRequest struct {
	ID            string `json:"id,omitempty"`
	Type          string `json:"type,omitempty"`
	Target        string `json:"target,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardDependRequest is the workboard_depend request row: the task and
// the task it depends on.
type WorkboardDependRequest struct {
	ID            string `json:"id,omitempty"`
	DependsOn     string `json:"depends_on,omitempty"`
	On            string `json:"on,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardReclaimRequest is the workboard_reclaim request row: the task to
// reclaim, who reclaims it, and how stale it must be.
type WorkboardReclaimRequest struct {
	ID            string `json:"id,omitempty"`
	Actor         string `json:"actor,omitempty"`
	StaleAfterMS  Limit  `json:"stale_after_ms,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardSweepRequest is the workboard_sweep request row: who sweeps, how
// stale a task must be, and how many to sweep.
type WorkboardSweepRequest struct {
	Actor         string `json:"actor,omitempty"`
	StaleAfterMS  Limit  `json:"stale_after_ms,omitempty"`
	Limit         Limit  `json:"limit,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// WorkboardWatchRequest is the workboard_watch request row: the task to
// watch, the run to watch it in, and how many frames to keep.
type WorkboardWatchRequest struct {
	ID    string `json:"id,omitempty"`
	RunID string `json:"run_id,omitempty"`
	Limit Limit  `json:"limit,omitempty"`
}

// WorkboardDispatchRequest is the workboard_dispatch request row: the task
// to dispatch, to whom, why, and with what intent.
type WorkboardDispatchRequest struct {
	ID     string `json:"id,omitempty"`
	Agent  string `json:"agent,omitempty"`
	Reason string `json:"reason,omitempty"`
	Intent string `json:"intent,omitempty"`
}

// WorkboardPolicyRequest is the workboard_policy request row: the task, the
// retry policy, and whether it is cleared.
type WorkboardPolicyRequest struct {
	ID            string `json:"id,omitempty"`
	Actor         string `json:"actor,omitempty"`
	Clear         bool   `json:"clear,omitempty"`
	MaxAttempts   Limit  `json:"max_attempts,omitempty"`
	EscalateTo    string `json:"escalate_to,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// BoardReadRequest is the board_read request row: the topic to read, the
// cursor to continue from, and the page size.
type BoardReadRequest struct {
	Topic  string `json:"topic,omitempty"`
	Cursor string `json:"cursor,omitempty"`
	Limit  Limit  `json:"limit,omitempty"`
}

// BoardHelpRequest is the board_help request row: how many unanswered requests
// to read.
type BoardHelpRequest struct {
	Limit Limit `json:"limit,omitempty"`
}

// BoardInboxRequest is the board_inbox request row: whose mail to read, whether
// to read all of it, and the page size.
type BoardInboxRequest struct {
	To    string `json:"to,omitempty"`
	All   bool   `json:"all,omitempty"`
	Limit Limit  `json:"limit,omitempty"`
}

// BoardGetRequest is the board_get request row: the message to read.
type BoardGetRequest struct {
	ID string `json:"id,omitempty"`
}

// BoardRepliesRequest is the board_replies request row: the message to read
// the replies of, and the page size.
type BoardRepliesRequest struct {
	ID    string `json:"id,omitempty"`
	Limit Limit  `json:"limit,omitempty"`
}

// BoardAckRequest is the board_ack request row: the message to acknowledge,
// and who acknowledges it.
type BoardAckRequest struct {
	ID string `json:"id,omitempty"`
	By string `json:"by,omitempty"`
}

// WorkflowListRequest is the workflow_list request row: whether the listing
// carries the workflows' runs with it.
type WorkflowListRequest struct {
	WithRuns BoolFlag `json:"with_runs,omitempty"`
}

// WorkflowShowRequest is the workflow_show request row: the workflow's ref.
type WorkflowShowRequest struct {
	Ref string `json:"ref,omitempty"`
}

// WorkflowSaveRequest is the workflow_save request row: the graph to store.
type WorkflowSaveRequest struct {
	Workflow Object `json:"workflow,omitempty"`
}

// WorkflowRemoveRequest is the workflow_remove request row: the workflow's
// ref.
type WorkflowRemoveRequest struct {
	Ref string `json:"ref,omitempty"`
}

// WorkflowSetEnabledRequest is the workflow_set_enabled request row: the
// workflow's ref and whether it is enabled.
type WorkflowSetEnabledRequest struct {
	Ref     string   `json:"ref,omitempty"`
	Enabled BoolFlag `json:"enabled,omitempty"`
}

// WorkflowRunRequest is the workflow_run request row: the workflow's ref, the
// payload to run it with, and whether the run is asynchronous.
type WorkflowRunRequest struct {
	Ref     string   `json:"ref,omitempty"`
	Payload AnyValue `json:"payload,omitempty"`
	Async   bool     `json:"async,omitempty"`
}

// WorkflowDraftRequest is the workflow_draft request row: what the workflow
// is about, and the name it is drafted under.
type WorkflowDraftRequest struct {
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
}

// WorkflowRefineRequest is the workflow_refine request row: the change to
// make, and the graph (or the ref) to make it on.
type WorkflowRefineRequest struct {
	Ref         string `json:"ref,omitempty"`
	Workflow    Object `json:"workflow,omitempty"`
	Instruction string `json:"instruction,omitempty"`
}

// WorkflowRunsRequest is the workflow_runs request row: the workflow's ref and
// how many runs to read.
type WorkflowRunsRequest struct {
	Ref   string `json:"ref,omitempty"`
	Limit Limit  `json:"limit,omitempty"`
}

// WorkflowTemplatesRequest is the workflow_templates request row: the
// template gallery takes no arguments.
type WorkflowTemplatesRequest struct{}

// WorkflowTestNodeRequest is the workflow_test_node request row: the graph,
// the node to try, the data it runs against, and the payload it reads.
type WorkflowTestNodeRequest struct {
	Workflow Object   `json:"workflow,omitempty"`
	Node     string   `json:"node,omitempty"`
	Data     Object   `json:"data,omitempty"`
	Payload  AnyValue `json:"payload,omitempty"`
}

// AgentRefRequest is the request row of the operations that name ONE agent:
// the agent's ref.
//
// The ref is the family's own text: it is required, and it is not trimmed —
// the agent's name is the name it was given.
type AgentRefRequest struct {
	Ref string `json:"ref,omitempty"`
}

// AgentPageRequest is the request row of the operations that read one agent's
// page: the agent's ref, the page size, and the cursor to continue from.
type AgentPageRequest struct {
	Ref    string `json:"ref,omitempty"`
	Limit  Limit  `json:"limit,omitempty"`
	Cursor string `json:"cursor,omitempty"`
}

// AgentListRequest is the agent_list request row: the page size and the
// cursor to continue from.
type AgentListRequest struct {
	Limit  Limit  `json:"limit,omitempty"`
	Cursor string `json:"cursor,omitempty"`
}

// AgentGraveyardRequest is the agent_graveyard request row: how old a
// retirement must be to be reported.
//
// The age is a number — or the string a query string carries for one.
type AgentGraveyardRequest struct {
	OlderThanDays NumberFlag `json:"older_than_days,omitempty"`
}

// AgentCapabilitiesRequest is the agent_capabilities request row: the agent's
// ref, and the capability fields the operator patches.
//
// Every patch field knows whether it was sent: a field that was not sent is
// left alone, and a field that was sent is patched — even when it was sent
// empty.
type AgentCapabilitiesRequest struct {
	Ref             string    `json:"ref,omitempty"`
	TrustCeiling    Text      `json:"trust_ceiling,omitempty"`
	ToolAllow       TextArray `json:"tool_allow,omitempty"`
	ToolDeny        TextArray `json:"tool_deny,omitempty"`
	NoisePolicy     Object    `json:"noise_policy,omitempty"`
	ConfigOverrides Object    `json:"config_overrides,omitempty"`
	MemoryScope     Text      `json:"memory_scope,omitempty"`
	Workdir         Text      `json:"workdir,omitempty"`
	MaxCostMc       Integer   `json:"max_cost_mc,omitempty"`
	MaxDailyMc      Integer   `json:"max_daily_mc,omitempty"`
}

// AgentProfileAddRequest is the agent_add request row: the profile to create.
type AgentProfileAddRequest struct {
	Profile Object `json:"profile,omitempty"`
}

// AgentProfileEditRequest is the agent_edit request row: the agent's ref, and
// the profile to write.
type AgentProfileEditRequest struct {
	Ref     string `json:"ref,omitempty"`
	Profile Object `json:"profile,omitempty"`
}

// AgentRemoveRequest is the agent_remove request row: the agent's ref, and
// what the removal cleans up besides the profile.
type AgentRemoveRequest struct {
	Ref     string `json:"ref,omitempty"`
	Cascade Object `json:"cascade,omitempty"`
}

// AgentRepairRequest is the agent_repair request row: the agent's ref, why it
// is repaired, and the incident chain it belongs to.
type AgentRepairRequest struct {
	Ref              string `json:"ref,omitempty"`
	Reason           string `json:"reason,omitempty"`
	IncidentID       string `json:"incident_id,omitempty"`
	RootIncidentID   string `json:"root_incident_id,omitempty"`
	ParentIncidentID string `json:"parent_incident_id,omitempty"`
}

// AgentResolveRequest is the agent_resolve request row: the agent's ref, the
// resolution to apply, and the routing it carries.
type AgentResolveRequest struct {
	Ref              string    `json:"ref,omitempty"`
	Resolution       string    `json:"resolution,omitempty"`
	Summary          string    `json:"summary,omitempty"`
	DelegateTo       string    `json:"delegate_to,omitempty"`
	TaskType         string    `json:"task_type,omitempty"`
	TaskModelChain   TextArray `json:"task_model_chain,omitempty"`
	IncidentID       string    `json:"incident_id,omitempty"`
	RootIncidentID   string    `json:"root_incident_id,omitempty"`
	ParentIncidentID string    `json:"parent_incident_id,omitempty"`
}

// AgentSetEnabledRequest is the agent_set_enabled request row: the agent's
// ref, and whether it is enabled.
//
// The flag is a boolean — or the string a query string carries for one.
type AgentSetEnabledRequest struct {
	Ref     string   `json:"ref,omitempty"`
	Enabled BoolFlag `json:"enabled,omitempty"`
}

// AgentSetRetiredRequest is the request row of the roster's retirement
// mutations — retire and revive: the agent's ref, and why.
type AgentSetRetiredRequest struct {
	Ref    string `json:"ref,omitempty"`
	Reason string `json:"reason,omitempty"`
}

// AgentTaskUpdateRequest is the agent_task_update request row: the agent's
// ref, the operation, the task it carries, and the task's own fields.
//
// The task's fields know whether they were sent: presence, not value, decides
// which fields an update touches.
type AgentTaskUpdateRequest struct {
	Ref         string `json:"ref,omitempty"`
	Op          string `json:"op,omitempty"`
	Task        Object `json:"task,omitempty"`
	ID          Text   `json:"id,omitempty"`
	Title       Text   `json:"title,omitempty"`
	Description Text   `json:"description,omitempty"`
	Scope       Text   `json:"scope,omitempty"`
	Status      Text   `json:"status,omitempty"`
}

// AgentWakeRequest is the agent_wake request row: the agent's ref, the
// intent, why, and the incident chain it belongs to.
type AgentWakeRequest struct {
	Ref              string `json:"ref,omitempty"`
	Intent           string `json:"intent,omitempty"`
	Reason           string `json:"reason,omitempty"`
	IncidentID       string `json:"incident_id,omitempty"`
	RootIncidentID   string `json:"root_incident_id,omitempty"`
	ParentIncidentID string `json:"parent_incident_id,omitempty"`
}

// EdictTenantRequest is the request row of the policy reads that take no
// argument but the routing tenant.
type EdictTenantRequest struct {
	Tenant string `json:"tenant,omitempty"`
}

// EdictTestRequest is the edict_test request row: the capability to probe,
// the input to probe it with, and the routing tenant.
type EdictTestRequest struct {
	Capability string `json:"capability,omitempty"`
	Input      string `json:"input,omitempty"`
	Tenant     string `json:"tenant,omitempty"`
}

// EdictDenyAddRequest is the edict_deny_add request row: the rule to add, and
// the routing tenant.
type EdictDenyAddRequest struct {
	Rule   string `json:"rule,omitempty"`
	Tenant string `json:"tenant,omitempty"`
}

// EdictDenyRemoveRequest is the edict_deny_rm request row: the rule's name,
// and the routing tenant.
type EdictDenyRemoveRequest struct {
	Name   string `json:"name,omitempty"`
	Tenant string `json:"tenant,omitempty"`
}

// EdictSetLevelRequest is the edict_set_level request row: the capability,
// the trust level it gets, and the routing tenant.
type EdictSetLevelRequest struct {
	Capability string `json:"capability,omitempty"`
	Level      string `json:"level,omitempty"`
	Tenant     string `json:"tenant,omitempty"`
}

// EdictSetModeRequest is the edict_set_mode request row: the ask mode, and
// the routing tenant.
type EdictSetModeRequest struct {
	Mode   string `json:"mode,omitempty"`
	Tenant string `json:"tenant,omitempty"`
}

// EdictOverlayRequest is the request row of the overlay's two operations: the
// routing tenant and nothing else.
type EdictOverlayRequest struct {
	Tenant string `json:"tenant,omitempty"`
}

// EdictDecisionLogRequest is the edict_log request row: the denied flag, the
// tool and capability filters, the page, the window and the cursor.
type EdictDecisionLogRequest struct {
	Denied     bool   `json:"denied,omitempty"`
	Tool       string `json:"tool,omitempty"`
	Capability string `json:"capability,omitempty"`
	Limit      Limit  `json:"limit,omitempty"`
	SinceMS    Limit  `json:"since_ms,omitempty"`
	Cursor     string `json:"cursor,omitempty"`
}

// EdictDecisionStatsRequest is the edict_stats request row: the window, and
// the tool and capability filters.
type EdictDecisionStatsRequest struct {
	SinceMS    Limit  `json:"since_ms,omitempty"`
	Tool       string `json:"tool,omitempty"`
	Capability string `json:"capability,omitempty"`
}

// RunRequest is the run operation's request row: the intent to run, the
// tenant, the model and the agent to run as, the images and the system
// prompt, the timeout, the tools to scope the run to, the cost cap, the
// execution profile, the remote peer, the auto-approve grant, the injection
// trust, the assurance attempts and the dry-run flag.
type RunRequest struct {
	Intent      string         `json:"intent,omitempty"`
	Tenant      string         `json:"tenant,omitempty"`
	Model       string         `json:"model,omitempty"`
	Agent       string         `json:"agent,omitempty"`
	Images      TextArray      `json:"images,omitempty"`
	System      string         `json:"system,omitempty"`
	Timeout     string         `json:"timeout,omitempty"`
	Tools       TextArray      `json:"tools,omitempty"`
	MaxCost     Limit          `json:"max_cost,omitempty"`
	ExecProfile string         `json:"execution_profile,omitempty"`
	RemotePeer  string         `json:"remote_peer,omitempty"`
	ApproveCaps StrictTextList `json:"auto_approve_caps,omitempty"`
	Trust       BoolFlag       `json:"prompt_injection_trust,omitempty"`
	Assure      Limit          `json:"assure,omitempty"`
	DryRun      bool           `json:"dry_run,omitempty"`
}

// RunListRequest is the runs_list request row: the page, the filters and the
// cost window.
type RunListRequest struct {
	Limit     Limit  `json:"limit,omitempty"`
	Cursor    string `json:"cursor,omitempty"`
	Status    string `json:"status,omitempty"`
	Intent    string `json:"intent,omitempty"`
	Model     string `json:"model,omitempty"`
	MinCostMC Limit  `json:"min_cost_mc,omitempty"`
	MaxCostMC Limit  `json:"max_cost_mc,omitempty"`
}

// RunStatsRequest is the runs_stats request row: the window and the intent
// filter.
type RunStatsRequest struct {
	SinceMS Limit  `json:"since_ms,omitempty"`
	Intent  string `json:"intent,omitempty"`
}

// PlanRunRequest is the plan operation's request row: the plan to run.
//
// The plan is a text, and the row knows whether it was sent at all: a plan
// that was not sent and a plan that was sent empty are different answers.
type PlanRunRequest struct {
	PlanJSON Text `json:"plan_json,omitempty"`
}

// PlanHistoryRequest is the plan_history request row: the page and the status
// filter.
type PlanHistoryRequest struct {
	Limit  Limit  `json:"limit,omitempty"`
	Cursor string `json:"cursor,omitempty"`
	Status string `json:"status,omitempty"`
}

// PlanStatsRequest is the plan_stats request row: it takes no arguments.
type PlanStatsRequest struct{}

// PlanGenerateRequest is the plan_generate request row: the intent to plan
// and the model to plan it with.
type PlanGenerateRequest struct {
	Intent string `json:"intent,omitempty"`
	Model  string `json:"model,omitempty"`
}

// PlanRefineRequest is the plan_refine request row: the plan to revise, the
// feedback that says how, and the model to revise it with.
type PlanRefineRequest struct {
	PlanJSON string `json:"plan_json,omitempty"`
	Feedback string `json:"feedback,omitempty"`
	Model    string `json:"model,omitempty"`
}

// OKRListRequest is the okr_list request row: the status and the tenant to
// filter by, the archived flag and the page size.
type OKRListRequest struct {
	Status          string `json:"status,omitempty"`
	Tenant          string `json:"tenant,omitempty"`
	IncludeArchived bool   `json:"include_archived,omitempty"`
	Limit           Limit  `json:"limit,omitempty"`
}

// OKRShowRequest is the okr_show request row: the objective to read.
type OKRShowRequest struct {
	ID string `json:"id,omitempty"`
}

// OKRCreateRequest is the okr_create request row: the objective to create and
// the correlation it belongs to.
type OKRCreateRequest struct {
	Title         string `json:"title,omitempty"`
	Description   string `json:"description,omitempty"`
	Owner         string `json:"owner,omitempty"`
	Tenant        string `json:"tenant,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// OKRKeyResultRequest is the okr_keyresult request row: the objective, the key
// result's title and target, and the correlation.
type OKRKeyResultRequest struct {
	ID            string `json:"id,omitempty"`
	Title         string `json:"title,omitempty"`
	Target        Limit  `json:"target,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// OKRLinkRequest is the okr_link and okr_unlink request row: the objective,
// the key result and the task to link, and the correlation.
type OKRLinkRequest struct {
	ID            string `json:"id,omitempty"`
	KeyResult     string `json:"key_result,omitempty"`
	Task          string `json:"task,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// OKRArchiveRequest is the okr_archive request row: the objective to archive
// and the correlation.
type OKRArchiveRequest struct {
	ID            string `json:"id,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
}

// MemoryRecordRequest is the request row of the memory's record operations —
// the get, the forget and the promote: the record they act on.
//
// The id is REQUIRED: an operation without it has nothing to act on.
type MemoryRecordRequest struct {
	ID string `json:"id"`
}

// MemoryListRequest is the memory_list request row: the page size and the
// cursor to continue from.
type MemoryListRequest struct {
	Limit  Limit  `json:"limit,omitempty"`
	Cursor string `json:"cursor,omitempty"`
}

// MemorySearchRequest is the memory_search request row: the query and the page
// size.
//
// The query is REQUIRED: a search without it has nothing to search for.
type MemorySearchRequest struct {
	Query string `json:"query"`
	Limit Limit  `json:"limit,omitempty"`
}

// MemoryRelatedRequest is the memory_find_related request row: the seed
// record and the page size.
//
// The id is REQUIRED: a related search without a seed has nothing to search
// around.
type MemoryRelatedRequest struct {
	ID    string `json:"id"`
	Limit Limit  `json:"limit,omitempty"`
}

// MemoryContentRequest is the memory record's own content and its metadata —
// the part the add and the supersede share.
//
// The content is REQUIRED: a record without content is not a record.
type MemoryContentRequest struct {
	Content    string  `json:"content"`
	Subject    string  `json:"subject,omitempty"`
	Type       string  `json:"type,omitempty"`
	Confidence float64 `json:"confidence,omitempty"`
	Evidence   string  `json:"evidence,omitempty"`
	HalfLifeMS float64 `json:"half_life_ms,omitempty"`
	Tags       TextMap `json:"tags,omitempty"`
}

// MemoryRememberRequest is the memory_add request row: the record to write.
type MemoryRememberRequest struct {
	MemoryContentRequest
}

// MemorySupersedeRequest is the memory_supersede request row: the record that
// replaces the old one, and the old one itself.
//
// The old id is REQUIRED: a supersede without it supersedes nothing.
type MemorySupersedeRequest struct {
	MemoryContentRequest
	OldID string `json:"old_id"`
}

// MemoryBulkForgetRequest is the memory_bulk_forget request row: the records
// to forget.
//
// The ids are REQUIRED: a bulk forget without them forgets nothing.
type MemoryBulkForgetRequest struct {
	IDs TextArray `json:"ids"`
}

// MemoryPruneRequest is the memory_prune request row: how old a record must
// be, and whether the prune only reports.
//
// The age is a number — or the string a query string carries for one — and the
// flag is a boolean — or the string a query string carries for one.
type MemoryPruneRequest struct {
	OlderThanDays NumberFlag `json:"older_than_days,omitempty"`
	DryRun        BoolFlag   `json:"dry_run,omitempty"`
}

// MemoryMaintenanceRequest is the request row of the memory's hygiene
// operations — the tidy and the clean: whether the work only reports.
//
// The flag is a boolean — or the string a query string carries for one.
type MemoryMaintenanceRequest struct {
	DryRun BoolFlag `json:"dry_run,omitempty"`
}

// MemoryAuditRequest is the memory_audit request row: nothing to ask. The
// report is the answer.
type MemoryAuditRequest struct{}

// MemoryLogRequest is the memory_log request row: the operations to read, the
// page size, the window and the cursor to continue from.
type MemoryLogRequest struct {
	Op      string `json:"op,omitempty"`
	Limit   Limit  `json:"limit,omitempty"`
	SinceMS Limit  `json:"since_ms,omitempty"`
	Cursor  string `json:"cursor,omitempty"`
}

// MemoryDistillRequest is the request row of the memory's distillation
// operations — the consolidate and the profile rebuild: nothing to ask.
type MemoryDistillRequest struct{}

// TenantIDRequest is the request row of the tenant registry's four changes —
// the create, the release, the remove and the token: the tenant they act on.
//
// The id is NOT trimmed: a tenant's name is the name it was given, and the
// registry is the one that validates it.
type TenantIDRequest struct {
	ID string `json:"id,omitempty"`
}

// TenantListRequest is the request row of the tenant registry's two reads —
// the list and the activity summary: nothing to ask.
type TenantListRequest struct{}

// JournalReadRequest is the request row of the journal's two plain reads — the
// head and the statistics: nothing to ask.
type JournalReadRequest struct{}

// JournalTailRequest is the request row of the tail: how many events to read.
//
// The count is a number the caller may leave out — the family keeps its own
// default — so the row says whether it was asked at all.
type JournalTailRequest struct {
	N Limit `json:"n,omitempty"`
}

// JournalGrepRequest is the request row of the grep: the pattern to look for,
// the exact filters to apply, and how many matches to keep.
//
// The filters are texts and an empty one filters nothing; the count is a
// number the family bounds.
type JournalGrepRequest struct {
	Pattern       string `json:"pattern,omitempty"`
	Kind          string `json:"kind,omitempty"`
	Subject       string `json:"subject,omitempty"`
	Actor         string `json:"actor,omitempty"`
	CorrelationID string `json:"correlation_id,omitempty"`
	Limit         Limit  `json:"limit,omitempty"`
}

// JournalExportRequest is the request row of the export: the window to export
// from and the correlation to scope it to.
//
// The window is a number of milliseconds back from now; the correlation is a
// text, and an empty one scopes the export to nothing in particular.
type JournalExportRequest struct {
	SinceMS     Limit  `json:"since_ms,omitempty"`
	Correlation string `json:"correlation,omitempty"`
}

// JournalChangelogRequest is the request row of the changelog: how many
// entries to read, and the window to read them from.
type JournalChangelogRequest struct {
	Limit   Limit `json:"limit,omitempty"`
	SinceMS Limit `json:"since_ms,omitempty"`
}

// JournalCacheStatsRequest is the request row of the cache statistics: the
// window to fold.
//
// It asks for the window ALONE: the changelog's window row carries a page
// size too, and a caller that sent one here would be told it was the wrong
// shape — a question the statistics cannot answer.
type JournalCacheStatsRequest struct {
	SinceMS Limit `json:"since_ms,omitempty"`
}

// JournalWhyRequest is the request row of the trace: the event to explain.
//
// The id is NOT trimmed: it names one event, and the tracer is the one that
// knows which.
type JournalWhyRequest struct {
	EventID string `json:"event_id,omitempty"`
}

// SteerControlRequest is the request row of the three run controls — the
// pause, the resume and the step: the run they act on.
//
// The correlation is NOT trimmed: it names the run as it was given.
type SteerControlRequest struct {
	Correlation string `json:"correlation,omitempty"`
}

// SteerCancelRequest is the request row of the cancel: the run it stops, and
// the routing tenant that owns it.
//
// The tenant is only carried: the routing has already happened, and the cancel
// reads the run, not the tenant.
type SteerCancelRequest struct {
	Correlation string `json:"correlation,omitempty"`
	Tenant      string `json:"tenant,omitempty"`
}

// SteerRequest is the request row of the steer: the run, the directive to
// inject, and the mode it is injected in.
//
// The mode is a text and only its own spelling counts — "note" is the soft
// BTW, anything else is a forceful steer.
type SteerRequest struct {
	Correlation string `json:"correlation,omitempty"`
	Directive   string `json:"directive,omitempty"`
	Mode        string `json:"mode,omitempty"`
}

// SteerInterveneRequest is the request row of the intervention: the run, the
// primitive to apply, the directive, the scope, the idempotency key and the
// lease.
//
// The lease is a number of milliseconds: it may be left out, and only a
// positive one is a lease.
type SteerInterveneRequest struct {
	Correlation    string `json:"correlation,omitempty"`
	Primitive      string `json:"primitive,omitempty"`
	Directive      string `json:"directive,omitempty"`
	Scope          string `json:"scope,omitempty"`
	IdempotencyKey string `json:"idempotency_key,omitempty"`
	LeaseMS        Limit  `json:"lease_ms,omitempty"`
}

// RequestRow binds one operation to its request row.
type RequestRow struct {
	// Operation is the operation's name.
	Operation string
	// Row is the request row, as a value: its type is the row's shape.
	Row any
}

// RequestRows are the request rows of the contract's operations.
//
// The binding lives with the rows: an operation and its request shape are one
// fact, and a list that says which row belongs to which operation is the
// other half of that fact — so the rows and their operations cannot drift
// apart.
//
// The table holds the console's calls and the daemon's own operations alike:
// a row that is not called from the console is still a row the daemon reads,
// and a row the contract does not name is a shape somebody wrote by hand.
var RequestRows = []RequestRow{
	{Operation: ArtifactGet, Row: ArtifactGetRequest{}},
	{Operation: FileMkdir, Row: FileMkdirRequest{}},
	{Operation: FileRename, Row: FileRenameRequest{}},
	{Operation: FileDelete, Row: FileDeleteRequest{}},
	{Operation: FileRestore, Row: FileRestoreRequest{}},
	{Operation: SkillRestore, Row: SkillRestoreRequest{}},
	{Operation: WorkflowRestore, Row: WorkflowRestoreRequest{}},
	{Operation: ConfigSet, Row: ConfigSetRequest{}},
	{Operation: ChannelOAuthCallback, Row: ChannelOAuthCallbackRequest{}},
	{Operation: WorkflowWebhook, Row: WorkflowWebhookRequest{}},
	{Operation: WorkflowList, Row: WorkflowListRequest{}},
	{Operation: WorkflowShow, Row: WorkflowShowRequest{}},
	{Operation: WorkflowSave, Row: WorkflowSaveRequest{}},
	{Operation: WorkflowRemove, Row: WorkflowRemoveRequest{}},
	{Operation: WorkflowSetEnabled, Row: WorkflowSetEnabledRequest{}},
	{Operation: WorkflowRun, Row: WorkflowRunRequest{}},
	{Operation: WorkflowDraft, Row: WorkflowDraftRequest{}},
	{Operation: WorkflowRefine, Row: WorkflowRefineRequest{}},
	{Operation: WorkflowRuns, Row: WorkflowRunsRequest{}},
	{Operation: WorkflowTemplates, Row: WorkflowTemplatesRequest{}},
	{Operation: WorkflowTestNode, Row: WorkflowTestNodeRequest{}},
	{Operation: BoardRead, Row: BoardReadRequest{}},
	{Operation: BoardHelp, Row: BoardHelpRequest{}},
	{Operation: BoardInbox, Row: BoardInboxRequest{}},
	{Operation: BoardGet, Row: BoardGetRequest{}},
	{Operation: BoardReplies, Row: BoardRepliesRequest{}},
	{Operation: BoardAck, Row: BoardAckRequest{}},
	// The board's send row is the board's own: the wire row the REST surface
	// decodes and the contract names.
	{Operation: BoardSend, Row: boardapi.Draft{}},
	// The workboard's twenty-one operations share fifteen rows: the lanes
	// read what the listing reads, the heartbeat carries what the claim
	// carries, and the five reasoned mutations — block, fail, unblock,
	// complete, archive — are one reasoned mutation.
	{Operation: WorkboardList, Row: WorkboardListRequest{}},
	{Operation: WorkboardLanes, Row: WorkboardListRequest{}},
	{Operation: WorkboardShow, Row: WorkboardShowRequest{}},
	{Operation: WorkboardCreate, Row: WorkboardCreateRequest{}},
	{Operation: WorkboardClaim, Row: WorkboardClaimRequest{}},
	{Operation: WorkboardHeartbeat, Row: WorkboardClaimRequest{}},
	{Operation: WorkboardComment, Row: WorkboardCommentRequest{}},
	{Operation: WorkboardBlock, Row: WorkboardReasonRequest{}},
	{Operation: WorkboardFail, Row: WorkboardReasonRequest{}},
	{Operation: WorkboardUnblock, Row: WorkboardReasonRequest{}},
	{Operation: WorkboardComplete, Row: WorkboardReasonRequest{}},
	{Operation: WorkboardArchive, Row: WorkboardReasonRequest{}},
	{Operation: WorkboardProve, Row: WorkboardProveRequest{}},
	{Operation: WorkboardSeat, Row: WorkboardSeatRequest{}},
	{Operation: WorkboardLink, Row: WorkboardLinkRequest{}},
	{Operation: WorkboardPolicy, Row: WorkboardPolicyRequest{}},
	{Operation: WorkboardDepend, Row: WorkboardDependRequest{}},
	{Operation: WorkboardReclaim, Row: WorkboardReclaimRequest{}},
	{Operation: WorkboardSweep, Row: WorkboardSweepRequest{}},
	{Operation: WorkboardWatch, Row: WorkboardWatchRequest{}},
	{Operation: WorkboardDispatch, Row: WorkboardDispatchRequest{}},
	// The roster's read half: the operations that name one agent, the ones
	// that read one agent's page, the listing, and the graveyard's age.
	{Operation: AgentActivity, Row: AgentPageRequest{}},
	{Operation: AgentEscalations, Row: AgentPageRequest{}},
	{Operation: AgentRepairStatus, Row: AgentPageRequest{}},
	{Operation: AgentImpact, Row: AgentRefRequest{}},
	{Operation: AgentTombstone, Row: AgentRefRequest{}},
	{Operation: AgentPermissions, Row: AgentRefRequest{}},
	{Operation: AgentList, Row: AgentListRequest{}},
	{Operation: AgentGraveyard, Row: AgentGraveyardRequest{}},
	// The roster's write half: the capability patch, the profile writes, the
	// removal, the repair, the resolve, the enable, the retirement, the task
	// update and the wake.
	{Operation: AgentCapabilities, Row: AgentCapabilitiesRequest{}},
	{Operation: AgentAdd, Row: AgentProfileAddRequest{}},
	{Operation: AgentEdit, Row: AgentProfileEditRequest{}},
	{Operation: AgentRemove, Row: AgentRemoveRequest{}},
	{Operation: AgentRepair, Row: AgentRepairRequest{}},
	{Operation: AgentResolve, Row: AgentResolveRequest{}},
	{Operation: AgentSetEnabled, Row: AgentSetEnabledRequest{}},
	{Operation: AgentRetire, Row: AgentSetRetiredRequest{}},
	{Operation: AgentRevive, Row: AgentSetRetiredRequest{}},
	{Operation: AgentTaskUpdate, Row: AgentTaskUpdateRequest{}},
	{Operation: AgentWake, Row: AgentWakeRequest{}},
	// The edict family: the policy engine's own reads and writes. The
	// overlay's two operations share a row, because the tenant is all they
	// take.
	{Operation: EdictShow, Row: EdictTenantRequest{}},
	{Operation: EdictDenyList, Row: EdictTenantRequest{}},
	{Operation: EdictTest, Row: EdictTestRequest{}},
	{Operation: EdictDenyAdd, Row: EdictDenyAddRequest{}},
	{Operation: EdictDenyRemove, Row: EdictDenyRemoveRequest{}},
	{Operation: EdictSetLevel, Row: EdictSetLevelRequest{}},
	{Operation: EdictSetMode, Row: EdictSetModeRequest{}},
	{Operation: EdictOverlay, Row: EdictOverlayRequest{}},
	{Operation: EdictCompact, Row: EdictOverlayRequest{}},
	{Operation: EdictLog, Row: EdictDecisionLogRequest{}},
	{Operation: EdictStats, Row: EdictDecisionStatsRequest{}},
	// The runs family: the governed run, its two reads, and the plan surface
	// the run answers with.
	{Operation: Run, Row: RunRequest{}},
	{Operation: RunsList, Row: RunListRequest{}},
	{Operation: RunsStats, Row: RunStatsRequest{}},
	{Operation: Plan, Row: PlanRunRequest{}},
	{Operation: PlanHistory, Row: PlanHistoryRequest{}},
	{Operation: PlanStats, Row: PlanStatsRequest{}},
	{Operation: PlanGenerate, Row: PlanGenerateRequest{}},
	{Operation: PlanRefine, Row: PlanRefineRequest{}},
	// The OKR family: the objectives and their key results. The link and the
	// unlink share a row, because they are the same mutation turned around.
	{Operation: OKRList, Row: OKRListRequest{}},
	{Operation: OKRShow, Row: OKRShowRequest{}},
	{Operation: OKRCreate, Row: OKRCreateRequest{}},
	{Operation: OKRKeyResult, Row: OKRKeyResultRequest{}},
	{Operation: OKRLink, Row: OKRLinkRequest{}},
	{Operation: OKRUnlink, Row: OKRLinkRequest{}},
	{Operation: OKRArchive, Row: OKRArchiveRequest{}},
	// The memory family: the records and their hygiene. The get, the forget
	// and the promote share a row, because they act on the same record; the
	// tidy and the clean share a row, because they are the same hygiene; and
	// the consolidate and the profile rebuild share a row, because neither
	// asks for anything.
	{Operation: MemoryGet, Row: MemoryRecordRequest{}},
	{Operation: MemoryList, Row: MemoryListRequest{}},
	{Operation: MemorySearch, Row: MemorySearchRequest{}},
	{Operation: MemoryFindRelated, Row: MemoryRelatedRequest{}},
	{Operation: MemoryAdd, Row: MemoryRememberRequest{}},
	{Operation: MemorySupersede, Row: MemorySupersedeRequest{}},
	{Operation: MemoryForget, Row: MemoryRecordRequest{}},
	{Operation: MemoryPromote, Row: MemoryRecordRequest{}},
	{Operation: MemoryBulkForget, Row: MemoryBulkForgetRequest{}},
	{Operation: MemoryPrune, Row: MemoryPruneRequest{}},
	{Operation: MemoryTidy, Row: MemoryMaintenanceRequest{}},
	{Operation: MemoryAudit, Row: MemoryAuditRequest{}},
	{Operation: MemoryClean, Row: MemoryMaintenanceRequest{}},
	{Operation: MemoryLog, Row: MemoryLogRequest{}},
	{Operation: MemoryConsolidate, Row: MemoryDistillRequest{}},
	{Operation: ProfileRebuild, Row: MemoryDistillRequest{}},
	// The tenant family: the registry's four changes share the tenant they
	// act on, and the two reads ask for nothing at all.
	{Operation: TenantCreate, Row: TenantIDRequest{}},
	{Operation: TenantList, Row: TenantListRequest{}},
	{Operation: TenantRelease, Row: TenantIDRequest{}},
	{Operation: TenantRemove, Row: TenantIDRequest{}},
	{Operation: TenantToken, Row: TenantIDRequest{}},
	{Operation: TenantStats, Row: TenantListRequest{}},
	// The journal family: the head and the statistics ask for nothing, the
	// tail asks for a count, the grep for its filters, the export for its
	// window, the changelog for its page and window, the cache statistics for
	// their window alone, and the trace for the event it explains.
	{Operation: JournalHead, Row: JournalReadRequest{}},
	{Operation: Alerts, Row: JournalReadRequest{}},
	{Operation: HealthCheck, Row: JournalReadRequest{}},
	{Operation: JournalTail, Row: JournalTailRequest{}},
	{Operation: JournalGrep, Row: JournalGrepRequest{}},
	{Operation: JournalExport, Row: JournalExportRequest{}},
	{Operation: Changelog, Row: JournalChangelogRequest{}},
	{Operation: CacheStats, Row: JournalCacheStatsRequest{}},
	{Operation: JournalStats, Row: JournalReadRequest{}},
	{Operation: Why, Row: JournalWhyRequest{}},
	// The steering family: the three run controls act on the same run, the
	// cancel carries the tenant that owns it, the steer injects a directive
	// in a mode, and the intervention applies a primitive with a lease.
	{Operation: CancelRun, Row: SteerCancelRequest{}},
	{Operation: RunPause, Row: SteerControlRequest{}},
	{Operation: RunResume, Row: SteerControlRequest{}},
	{Operation: RunStep, Row: SteerControlRequest{}},
	{Operation: RunSteer, Row: SteerRequest{}},
	{Operation: RunIntervene, Row: SteerInterveneRequest{}},
	// The channel family: the accounts set and remove a field, the send
	// carries a message, the OAuth flow starts, answers and reports, the two
	// gateway reads ask for the same session, the inbox pages its threads,
	// and the two inventories ask for nothing at all.
	{Operation: ChannelAccountSet, Row: ChannelAccountSetRequest{}},
	{Operation: ChannelAccountRemove, Row: ChannelAccountRemoveRequest{}},
	{Operation: Send, Row: ChannelSendRequest{}},
	{Operation: ChannelOAuthStart, Row: ChannelOAuthStartRequest{}},
	{Operation: ChannelOAuthStatus, Row: ChannelOAuthStatusRequest{}},
	{Operation: WhatsAppGatewayStatus, Row: ChannelGatewayRequest{}},
	{Operation: WhatsAppGatewayQR, Row: ChannelGatewayRequest{}},
	{Operation: Inbox, Row: ChannelInboxRequest{}},
	{Operation: ChannelList, Row: ChannelListRequest{}},
	{Operation: ACPAgents, Row: ChannelACPRequest{}},
}

// Args returns the operation arguments a request row describes.
//
// The field names come from the row's own json tags, so a caller cannot spell
// an argument the row does not carry. A field the row marks optional and
// that holds its zero value is left out — the wire has always carried only
// the arguments that were set.
func Args(row any) map[string]any {
	args := map[string]any{}
	value := reflect.ValueOf(row)
	for value.Kind() == reflect.Pointer {
		if value.IsNil() {
			return args
		}
		value = value.Elem()
	}
	if value.Kind() != reflect.Struct {
		return args
	}
	shape := value.Type()
	for i := 0; i < shape.NumField(); i++ {
		field := shape.Field(i)
		if !field.IsExported() {
			continue
		}
		name, options, _ := strings.Cut(field.Tag.Get("json"), ",")
		if name == "" || name == "-" {
			continue
		}
		fieldValue := value.Field(i)
		if strings.Contains(options, "omitempty") && fieldValue.IsZero() {
			continue
		}
		// A field that carries its own wire value rides the wire as the value
		// itself, not as the wrapper that named its type.
		if wrapped, ok := fieldValue.Interface().(interface{ Value() any }); ok {
			args[name] = wrapped.Value()
			continue
		}
		args[name] = fieldValue.Interface()
	}
	return args
}

// RequiredText reads a text field of a request row: a blank value is refused,
// with the daemon's own wording.
func RequiredText(value, key string) (string, error) {
	if strings.TrimSpace(value) == "" {
		return "", fmt.Errorf("args.%s required", key)
	}
	return value, nil
}
