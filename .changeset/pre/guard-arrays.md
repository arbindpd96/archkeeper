---
'archkeeper': patch
---

guard-bash now asks before a command whose program an array or `"$@"` supplies, quoted or not, and judges the words of an array assigned in the same command line, so a forbidden command among them is denied. Arrays that only supply arguments, as in `git add "${files[@]}"`, still pass.
