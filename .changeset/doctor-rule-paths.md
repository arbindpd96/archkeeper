---
'archkeeper': patch
---

`doctor` now judges correctly whether a rule loads in every session when its `paths:` key is in quotes, or when its frontmatter is invalid YAML, such as `paths: [*.py]`. It reports more of these invalid forms, and counts a rule with an empty `paths:` for every session.
