---
'archkeeper': patch
---

You get fewer questions while Claude edits. When the text Claude wants to replace is no longer in the file, for example because the formatter just changed it, guard-secrets no longer asks you: Claude Code refuses such an edit itself and nothing is written. A secret in the new text is still refused.
