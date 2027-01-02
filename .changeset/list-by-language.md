---
'archkeeper': patch
---

The duplicate check, in `full`, is added only where the project has a source file in TypeScript, JavaScript or Python, the languages it reads, in any folder. `update` adds it with the first such file that git tracks, takes it out of a project that has none, and says which part came or went and why.
