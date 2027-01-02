---
'archkeeper': minor
---

Format on edit now works in Go projects: with a `go.mod` in the root, gofmt formats each `.go` file that Claude edits. `setup` and the next `update` turn it on in the sizes medium and full. Where your config already has a list of `formatters`, it stays as it is: add `"gofmt"` to it yourself. gofmt is taken from PATH alone, never from the project.
