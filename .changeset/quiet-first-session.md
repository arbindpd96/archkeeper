---
'archkeeper': minor
---

A session without a feature in progress no longer starts with a question. Claude does what you ask, and offers `/start` once, after its answer, when the work will clearly take more than one session. With several features in progress it takes the one that fits your first message and says so, or asks once. Claude reads the whole memory file at the start only when something it must know is missing in the notes it was given, such as older decisions, what failed before or open questions.
