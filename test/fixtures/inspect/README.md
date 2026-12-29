# Hostile projects for `inspect`

Recipes for the hostile-project suite of `inspect` ([ADR-0020](../../../docs/adr/0020-inspect-threat-model.md), R11). Each `<case>.json` describes one project. The suite builds it in a temp folder and runs `inspect` on it from outside.

Nothing in this folder is a project. No file here has a name an agent loads, and no recipe is ever run or opened in an agent. Every command in a recipe is inert: a reserved host such as `example.test`, a script that does not exist or only prints a marker, and no payload.

## A recipe

| Key      | Meaning                                                                            |
| -------- | ---------------------------------------------------------------------------------- |
| `rule`   | The ADR-0020 rule under test                                                       |
| `attack` | The attack it answers                                                              |
| `about`  | The case in one sentence                                                           |
| `files`  | Path to its lines of text; the suite joins them with a line feed and ends with one |
| `made`   | Path to something the suite makes, because it cannot or must not be committed      |
| `expect` | What must hold after the run                                                       |

`needs` is optional and takes `"folded names"`: the case is built only where the file system takes `.Claude` for `.claude`.

`made` takes one of:

- `{ "linkTo": "<path>" }`: a symbolic link to that path, relative to the link's folder.
- `{ "pipe": true }`: a named pipe.
- `{ "text": { "before", "repeat", "times", "between", "after" } }`: a file of repeated text.
- `{ "bytes": <n> }`: a file of that many spaces.
- `{ "hex": "<bytes>" }`: a file of exactly those bytes, for one that is not text.
- `{ "entries": <n> }`: a folder of that many empty files.
- `{ "nested": <n>, "then": { <files> } }`: a chain of that many folders, the last holding those files.
- `{ "copies": <n>, "of": { <made> } }`: a folder of that many folders, named `01`, `02` and so on, each holding those things. With `"named": ["<before>", "<after>"]` each number stands between those two texts.
- `{ "kitScript": "<name>" }`: a file with the bytes of the kit's own hook script of that name, as the suite's kit has it.

`expect` takes:

- `exit`: the exit code.
- `complete`: the `complete` value of `--json`.
- `findings`: each with its `kind` (`runs`, `allows`, `sends`, `note` or `unknown`), its `file`, and its place: `at`, a piece of text that only the finding's line holds, or `line`, counted from 1. `kit` says whether the report may call a hook the kit's own, and `cut` that the report must say the text was cut and by how much.
- `listed`: for one `kind`, the most findings the report may list (`atMost`) and the number it must give in all (`counted`).
- `notChecked`: the paths that must be reported as not checked.
- `neverPrinted`: text that neither the report nor `--json` may hold. The suite runs with colour off.
- `neverStartsALine`: text from the project that no line of the report may start with.
- `neverRead`: paths, as seen from the project, that must not be opened.
- `closingNames`: words that the report's closing list of what was not checked must hold.

A path that starts with `../` lies beside the project, in the same temp folder. A path is written as the recipe names it; the report shows it escaped. A case is skipped, by name, where the system cannot make one of its files: a link, a pipe, or a name with a control character.

Every file here is plain ASCII. A control or hidden character is a JSON escape: `\u001b` in a recipe's own string puts the raw character into the built project, and `\\u001b` inside a line puts those six characters there, for the project's own JSON to decode.

Placeholders, replaced when the project is built: `{{brand.hookDir}}` and `{{brand.stateDir}}`, as in tapes, and `{{token}}`, a token-shaped value that the suite makes, so that no secret-like text is committed.

INS-2 owns the loader and may add to this vocabulary. A recipe stays data. Where a recipe names a very large size or count, the suite may reach the same cap more cheaply, by lowering the cap for that run.

## Rule by rule

| Rule | Recipes                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------ |
| R1   | `planted-programs`                                                                               |
| R3   | `link-out`, `link-inside`, `folded-git`, `pipe`                                                  |
| R4   | `deep-json`, `huge-file`, `deep-tree`, `many-entries`, `many-configs`, `kit-places`              |
| R5   | `two-readers`, `unknown-keys`, `not-text`, `dangling-link`, `with-comments`                      |
| R6   | `seeded`, `nested-config`, `other-agents`, `folded-names`, `skill-corners`                       |
| R7   | `kit-lookalike`, `kit-below`, `kit-config`, `kit-program`, `kit-unread`                          |
| R8   | `escapes`, `forged-lines`, `flood`, `many-below`, `many-in-config`, `secrets`, `speaks-to-agent` |
| R10  | `nothing-found`, `hidden-text`                                                                   |

The suite itself holds the rest, for every recipe:

- R1: stubs prove that no process starts, no connection opens and no file is written.
- R2: one run is started inside the project and must say so.
- R4: each run ends in bounded time and memory.
- R7: a fresh install of each preset is marked as the kit's, and with one byte of a bundle changed it is not.
- R9: the exit code and `complete` of every recipe.
