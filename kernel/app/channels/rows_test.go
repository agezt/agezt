// SPDX-License-Identifier: MIT

package channels

import (
	"context"
	"encoding/json"
	"reflect"
	"testing"

	"github.com/agezt/agezt/kernel/app"
	"github.com/agezt/agezt/kernel/contract/opapi"
	"github.com/agezt/agezt/kernel/platform/schema"
)

// channelFamily gathers every operation the channel family declares: the two
// account writes, the send, the three OAuth operations, the two gateway reads,
// the inbox, and the two inventories.
func channelFamily(t *testing.T) []app.Operation {
	t.Helper()
	var operations []app.Operation
	for _, group := range []func() ([]app.Operation, error){
		func() ([]app.Operation, error) {
			return AccountOperations(func(context.Context) *Accounts { return nil })
		},
		func() ([]app.Operation, error) {
			return SendOperations(func(context.Context) *Outbound { return nil })
		},
		func() ([]app.Operation, error) {
			return OAuthOperations(func(context.Context) *OAuth { return nil })
		},
		func() ([]app.Operation, error) {
			return GatewayOperations(func(context.Context) *Gateway { return nil })
		},
		func() ([]app.Operation, error) {
			return InboxOperations(func(context.Context) *Inbox { return nil })
		},
		func() ([]app.Operation, error) {
			return InventoryOperations(func(context.Context) *Inventory { return nil })
		},
		func() ([]app.Operation, error) {
			return ACPInventoryOperations(func(context.Context) *ACPInventory { return nil })
		},
	} {
		ops, err := group()
		if err != nil {
			t.Fatal(err)
		}
		operations = append(operations, ops...)
	}
	return operations
}

// doorOf returns the schema the door declares for one operation.
func doorOf(t *testing.T, operations []app.Operation, name string) json.RawMessage {
	t.Helper()
	for _, operation := range operations {
		if operation.Spec().Name == name {
			return operation.Spec().InputSchema
		}
	}
	t.Fatalf("the family declares no %s operation", name)
	return nil
}

// sameSchema reports whether two schemas say the same thing, whatever order
// their keys are written in.
func sameSchema(a, b json.RawMessage) bool {
	var x, y any
	if json.Unmarshal(a, &x) != nil || json.Unmarshal(b, &y) != nil {
		return false
	}
	return reflect.DeepEqual(x, y)
}

// TestTheChannelRowsCarryTheFamiliesOwnRules says the channel family reads its
// arguments from the contract's own rows: the schema the door declares for an
// operation IS the schema derived from that row — the family keeps no schema
// of its own — a mistyped argument is refused at the door, and the family's own
// rules stay in the family.
func TestTheChannelRowsCarryTheFamiliesOwnRules(t *testing.T) {
	operations := channelFamily(t)
	if len(operations) != 11 {
		t.Fatalf("the family declares %d operations, want 11", len(operations))
	}
	rows := map[string]any{}
	for _, binding := range opapi.RequestRows {
		rows[binding.Operation] = binding.Row
	}
	rowTypes := map[string]bool{}
	for _, operation := range operations {
		spec := operation.Spec()
		row, ok := rows[spec.Name]
		if !ok {
			t.Fatalf("the contract names no request row for %s", spec.Name)
		}
		derived, err := schema.FromType(reflect.TypeOf(row), true)
		if err != nil {
			t.Fatal(spec.Name, err)
		}
		if !sameSchema(spec.InputSchema, derived) {
			t.Fatalf("%s declares a schema of its own:\n declared: %s\n derived:  %s", spec.Name, spec.InputSchema, derived)
		}
		rowTypes[reflect.TypeOf(row).String()] = true
	}
	// Ten rows serve the family's eleven operations: the two gateway reads ask
	// for the same session, and every other operation asks for its own shape.
	if len(rowTypes) != 10 {
		t.Fatalf("the family's eleven operations read %d rows, want 10", len(rowTypes))
	}
	if !sameSchema(doorOf(t, operations, opapi.WhatsAppGatewayStatus), doorOf(t, operations, opapi.WhatsAppGatewayQR)) {
		t.Fatal("the two gateway reads must share their row")
	}
	// The door refuses the family's mistyped arguments: the strictness lives in
	// the rows, not in a second reading of the body beside them.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.ChannelAccountSet, `{"kind":3}`},
		{opapi.ChannelAccountSet, `{"label":null}`},
		{opapi.ChannelAccountSet, `{"name":false}`},
		{opapi.ChannelAccountSet, `{"value":["x"]}`},
		{opapi.ChannelAccountRemove, `{"kind":[]}`},
		{opapi.ChannelAccountRemove, `{"label":3}`},
		{opapi.Send, `{"channel":3}`},
		{opapi.Send, `{"to":false}`},
		{opapi.Send, `{"text":null}`},
		{opapi.ChannelOAuthStart, `{"client_id":3}`},
		{opapi.ChannelOAuthStart, `{"client_secret":null}`},
		{opapi.ChannelOAuthStart, `{"redirect_uri":[]}`},
		{opapi.ChannelOAuthStatus, `{"state":3}`},
		{opapi.WhatsAppGatewayStatus, `{"url":3}`},
		{opapi.WhatsAppGatewayQR, `{"key":null}`},
		{opapi.Inbox, `{"limit":"5"}`},
		{opapi.Inbox, `{"cursor":false}`},
		{opapi.Inbox, `{"channel":[]}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err == nil {
			t.Fatalf("%s admitted %s", w.name, w.raw)
		}
	}
	// The door admits the bodies the family can answer.
	for _, w := range []struct {
		name string
		raw  string
	}{
		{opapi.ChannelAccountSet, `{"kind":"email","label":"work","name":"AGEZT_EMAIL","value":"x"}`},
		{opapi.ChannelAccountRemove, `{"kind":"email","label":"work"}`},
		{opapi.Send, `{"channel":"telegram","to":"1","text":"hello"}`},
		{opapi.ChannelOAuthStart, `{"kind":"slack","client_id":"id"}`},
		{opapi.ChannelOAuthStatus, `{"state":"s"}`},
		{opapi.WhatsAppGatewayStatus, `{"url":"http://owned","session":"s"}`},
		{opapi.Inbox, `{"limit":5,"channel":"telegram","cursor":"100:z"}`},
		{opapi.ChannelList, `{}`},
		{opapi.ACPAgents, `{}`},
	} {
		if err := schema.ValidateJSON(doorOf(t, operations, w.name), json.RawMessage(w.raw)); err != nil {
			t.Fatalf("%s refused %s: %v", w.name, w.raw, err)
		}
	}
	// The family's own rules stay in the family: the inbox's page is twenty
	// rows, never fewer than one, never more than a thousand, and a page that
	// was not asked for is the family's own default.
	if DefaultInboxLimit != 20 || MaxInboxLimit != 1_000 {
		t.Fatalf("the inbox's page is %d..%d, want 20..1000", DefaultInboxLimit, MaxInboxLimit)
	}
	asked := inboxInput(decodeChannelRow[opapi.ChannelInboxRequest](t, `{"limit":5}`))
	if asked.Limit == nil || *asked.Limit != 5 {
		t.Fatalf("the inbox read the page as %v, want the 5 the row asked for", asked.Limit)
	}
	if none := inboxInput(decodeChannelRow[opapi.ChannelInboxRequest](t, `{}`)); none.Limit != nil {
		t.Fatalf("a page that was not asked for is %v, want none", none.Limit)
	}
	// The gateway reads carry the session they were asked for: the two reads
	// share one row, and the row's fields reach the port.
	var seen []string
	gateway := NewGateway(func(url, header, key string, _ int64) ([]byte, int, string, error) {
		seen = append(seen, url+"|"+header+"|"+key)
		return []byte(`{"status":"WORKING"}`), 200, "application/json", nil
	})
	if _, err := gateway.Status(context.Background(), GatewayInput{URL: "http://owned", Backend: "evolution", Session: "s1", Key: "k1"}); err != nil {
		t.Fatal(err)
	}
	if len(seen) != 1 || seen[0] != "http://owned/instance/connectionState/s1|apikey|k1" {
		t.Fatalf("the gateway read %v, want the session and key the row carried", seen)
	}
}

// decodeChannelRow reads a request row the way the door does.
func decodeChannelRow[T any](t *testing.T, raw string) T {
	t.Helper()
	var row T
	if err := json.Unmarshal([]byte(raw), &row); err != nil {
		t.Fatal(raw, err)
	}
	return row
}
