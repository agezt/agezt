// SPDX-License-Identifier: MIT

package channels_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"strings"
	"testing"
)

// A message that waits is kept as JSON, and JSON leaves out fields that are not exported.
// Such a message would come back empty after a restart.
func TestWaitingMessagesAreKeptWhole(t *testing.T) {
	dirs, err := filepath.Glob("*")
	if err != nil {
		t.Fatal(err)
	}
	checked := 0
	for _, dir := range dirs {
		types := map[string]ast.Expr{}
		var message string
		uses, started := false, false
		paths, _ := filepath.Glob(filepath.Join(dir, "*.go"))
		for _, path := range paths {
			if strings.HasSuffix(path, "_test.go") {
				continue
			}
			file, err := parser.ParseFile(token.NewFileSet(), path, nil, 0)
			if err != nil {
				t.Fatal(err)
			}
			ast.Inspect(file, func(n ast.Node) bool {
				switch n := n.(type) {
				case *ast.TypeSpec:
					types[n.Name.Name] = n.Type
				case *ast.FuncDecl:
					if n.Name.Name == "job" && n.Recv != nil {
						message = n.Type.Params.List[0].Type.(*ast.Ident).Name
					}
				case *ast.SelectorExpr:
					uses = uses || n.Sel.Name == "Dispatcher"
					started = started || n.Sel.Name == "StartWork"
				}
				return true
			})
		}
		if !uses {
			continue
		}
		checked++
		if !started || message == "" {
			t.Errorf("%s loses the messages that wait when AGEZT stops: start its Dispatcher with channel.StartWork", dir)
			continue
		}
		var look func(where string, e ast.Expr)
		look = func(where string, e ast.Expr) {
			switch e := e.(type) {
			case *ast.Ident:
				if inner, ok := types[e.Name]; ok {
					look(where, inner)
				}
			case *ast.StarExpr:
				look(where, e.X)
			case *ast.ArrayType:
				look(where, e.Elt)
			case *ast.MapType:
				look(where, e.Value)
			case *ast.StructType:
				for _, f := range e.Fields.List {
					for _, name := range f.Names {
						if !name.IsExported() || f.Tag != nil && strings.Contains(f.Tag.Value, `json:"-"`) {
							t.Errorf("%s: %s.%s is lost when the message waits for a restart", dir, where, name.Name)
						}
						look(where+"."+name.Name, f.Type)
					}
				}
			}
		}
		look(message, ast.NewIdent(message))
	}
	if checked < 17 {
		t.Errorf("only %d channels were looked at", checked)
	}
}
