# Glossary

| Term                 | Meaning in this project                                                                                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Kit**              | The set of files archkeeper writes into a user's project. In the code only: screens and pages say "archkeeper".                                                                       |
| **Part**             | What a person can turn on or off, such as `format-on-edit`. The word on screens and pages for a module.                                                                               |
| **Module**           | A part as the code sees it: a switchable unit of features (templates + hooks + commands + manifest). It lives in `modules/<name>/`.                                                   |
| **Manifest**         | A module's metadata: name, deps, files written, hooks added, MCP servers configured, preset membership.                                                                               |
| **Size**             | How much archkeeper adds: `small`, `medium` or `full`. The word on screens and pages for a preset; the flag is `--preset`, and the key in `.archkeeper/config.json` is `preset`.      |
| **Preset**           | In the code, a named set of modules: `small`, `medium`, `full`. On screens and pages, only the permission presets `strict`, `normal` and `relaxed`.                                   |
| **Pack**             | Language- or framework-specific content (rules, linter configs, detection) used by modules, under `packs/`.                                                                           |
| **Managed block**    | A marked region inside a user file that the kit owns and may update. Content outside it belongs to the user.                                                                          |
| **Lockfile**         | The kit's record of what it generated (hashes and versions). It is what lets `update` merge safely. Screens and pages call it archkeeper's record.                                    |
| **Sidecar**          | The kit's version of a file, next to the user's and ending in `.archkeeper-new`. Screens and pages call it "a file that waits for your decision".                                     |
| **Start screen**     | What `npx archkeeper` alone shows in a terminal: what it found in the folder, and a question what to do.                                                                              |
| **Check**            | The command that finds problems in a setup and in the files Claude reads at every start. Called `doctor` before 0.4.0, and still so in the code.                                      |
| **Scan**             | The command that lists what a downloaded project would run, allow or send. Called `inspect` before 0.4.0, and still so in the code.                                                   |
| **Skill**            | The file behind a slash command, such as `/start`. Where a project has a command of its own with that name, the kit's keeps its name from before 0.4.0 there, such as `/new-feature`. |
| **Feature memory**   | `docs/features/<name>/MEMORY.md`: a per-feature working memory that survives sessions and compaction.                                                                                 |
| **Architecture map** | `docs/architecture.md`: a living map of the codebase, so agents reuse code instead of rewriting it.                                                                                   |
| **Dogfooding**       | Using archkeeper's own conventions to build archkeeper.                                                                                                                               |
| **DTCG**             | The Design Tokens Community Group's format for design tokens; the project's file is `docs/design/design.tokens.json` (ADR-0022).                                                      |
| **Token table**      | The managed block of `docs/design/DESIGN.md` that lists the design tokens that pass the check.                                                                                        |
