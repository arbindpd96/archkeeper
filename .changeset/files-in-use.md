---
'archkeeper': patch
---

On Windows, a hook now tries again when another program, such as a virus scanner, holds one of its files for a moment. Before, what it wanted to note was lost, and the test check could then let Claude stop although the tests failed.
