---
'archkeeper': patch
---

When `init --skills plugin` or `modules disable` leaves a file with a conflict that an earlier `update` marked in it, a warning now names the file and says how to resolve it. Until now the markers stayed there unmentioned, since `update --check` looks only at what archkeeper still writes.
