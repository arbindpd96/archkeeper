---
'archkeeper': patch
---

init, doctor and the hooks now also skip `git status` and `git check-ignore` in a repository whose own config sets a partial clone filter on a remote, as they do for a promisor remote.
