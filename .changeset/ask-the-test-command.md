---
'archkeeper': minor
---

`setup` in full and `parts on stop-check` ask whether to run your tests before Claude stops in Go, Rust, .NET, Maven, Gradle and Zig projects too. A yes writes the command into the config, so nobody has to write it by hand. After an earlier no, `parts on stop-check` asks again. `parts` says when the stop check is on without a test command, and which command or page helps to set one.
