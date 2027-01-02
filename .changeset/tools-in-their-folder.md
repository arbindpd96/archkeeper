---
'archkeeper': patch
---

With a version manager such as asdf or mise, format on edit starts ruff in the version manager's folder, so your own default version formats and lints. The Python version then comes from ruff's settings, not from `requires-python`. ruff itself starts in your project, as before.
