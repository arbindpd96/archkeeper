# ADR-0022: Design tokens live in one DTCG file, filled by import

- Status: proposed
- Date: 2026-12-29
- Deciders: arbindpd96 (owner)
- Supersedes: none

## Context

v0.3 M4 is "design-tokens lite". It makes the third part of the pitch true: the agent knows the project's design values. Three later packages wait for one answer to "where do the values live, and in what form": the schema and the two commands (DES-2), the design-system module (DES-3) and the hook that notices a hardcoded value (DES-4).

What exists, read on 2026-12-29:

- **A format.** The Design Tokens Community Group's [Format Module 2025.10](https://www.designtokens.org/tr/2025.10/format/) is a "Final Community Group Report" of 28 October 2025 and "considered stable". It is not a W3C Standard. A token file is JSON. The format recommends the extensions `.tokens` and `.tokens.json`. It gives a file no version field. A later draft exists and says not to implement it ([reference](../research/claude-code-reference.md), section 9).
- **A design tool that speaks it.** Figma imports and exports the modes of a variable collection as JSON in this format ([Modes for variables](https://help.figma.com/hc/en-us/articles/15343816063383-Modes-for-variables)). The page says what an import accepts: colours in sRGB or HSL, dimensions in px, durations in seconds, one font name, numbers, booleans as numbers marked by a `com.figma.type` extension, and a `string` type that the format does not have. Of an export it says only that it is "a JSON file".
- **What is not known.** The exact shape of a file Figma exports, and what "Export modes" gives for a collection with several modes. The Figma MCP server's tool names and limits ([reference](../research/claude-code-reference.md), section 12).

Rules that already bind: the kit is offline unless the user opts in ([ADR-0018](0018-offline-no-telemetry.md)), it never handles a secret ([ADR-0007](0007-mcp-configure-only.md)), it has no runtime dependency ([ADR-0011](0011-single-package.md)) and its tarball has a cap ([ADR-0017](0017-lightness-budgets.md)).

## Decision

### The file

- **Format:** DTCG Format Module 2025.10, the whole module and not a part of it.
- **Path:** `docs/design/design.tokens.json`, one file per project.
- The name ends in `.tokens.json`, which the format recommends and which editors and formatters still treat as JSON. The folder is beside the project's other knowledge, `docs/architecture.md` and `docs/decisions.md`. The file is committed and reviewed like them.
- The file is the user's. The design-system module creates it once, when it is absent, and the kit never replaces it (`create-only`, [ADR-0014](0014-on-disk-contract.md)). `init` and `update` never touch it again. `tokens import` is the one kit command that changes it, and no other `create-only` file has such a command.
- The kit checks it with a schema of its own, written like the config and lock schemas. Which version of the format a release checks is that release's decision, since the file cannot say. A later version of the format needs a new ADR.
- The Resolver Module (themes, `design.resolver.json`) is not read in v0.3. It is v0.4's.

### Two commands, both local

- `tokens validate` reads the file and reports each problem with its file, line and token path. It writes nothing. It exits 0, or 1 on an error, as `doctor` does.
- `tokens import <file>` reads a file the user exported from a design tool and saved, and writes the token file from it.

### Import only

- Values flow one way in v0.3: from the design tool's export into the project. The kit writes nothing back to a design tool and has no export profile. Both are v0.4's.
- The import takes one file that holds one set of values: one mode of one collection. A second mode needs the Resolver Module and waits for v0.4.
- Before it writes, the import shows what would change: tokens added, changed and kept, and every token it could not understand. Then it asks, as `init` does. It writes through the transactional apply of [ADR-0014](0014-on-disk-contract.md): a backup first, and nothing at all when the token file changed since the plan was shown.
- Tokens are matched by path. A token the export holds is added or replaced. A token the export does not hold stays, and is listed. The import never removes a token; a person may have written it by hand.
- The export is untrusted input. It may come from anyone. It is read with a size cap and the kit's bounded JSON reader, nothing in it is run, and text from it is printed escaped.

### Values it does not know

The rule: nothing is dropped, and nothing is guessed.

| What the import or the check meets                                                                    | What happens                                                                              |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Data under `$extensions`, such as `com.figma.*`                                                       | Kept exactly. The format says tools "MUST preserve" extension data they do not understand |
| A `$type` the format does not have, such as Figma's `string`                                          | The token is kept exactly. It is a warning: "type not in the format, value not checked"   |
| A property that starts with `$` and that the format does not have                                     | Kept exactly, with a warning. The format reserves `$` for its later versions              |
| A known `$type` whose value is in another form, and the import has a rule for that form               | Rewritten in the format's form, with the same value. The change is shown before the write |
| A known `$type` whose value is in another form, and there is no rule: a unit, a colour space, a shape | The token is kept exactly and is an error. The format calls such a token invalid          |
| A token with no type, on itself, on its group or through a reference                                  | Kept exactly, and an error. The format says tools "MUST NOT attempt to guess the type"    |
| A reference whose target is not in the file, such as one into another collection                      | Kept exactly, and an error that names the target                                          |
| A file that is not JSON, is too large or is nested too deep                                           | Refused whole, with the reason. Nothing is written                                        |

- An import rule changes only the form of a value, never the value. Each rule is written down in one table in the code and tested on a real export. No rule is written from a guess of what a tool exports.
- So a file can hold errors right after an import. That is deliberate: the import says so, and `tokens validate` exits 1 until a person decides each one.
- What reads the file, such as the token table in `DESIGN.md` and the hardcoded-value hook, uses only tokens that pass the check. The others are shown as "not understood", never as a value.

### No network

Neither command opens a connection, and neither reads a design tool's API.

- The kit is offline unless the user opts in ([ADR-0018](0018-offline-no-telemetry.md)). A live read would be a connection the user did not ask for.
- A live read needs a Figma token or a sign-in. The kit never handles a secret ([ADR-0007](0007-mcp-configure-only.md)).
- The Figma MCP server's tools and limits are unverified, so nothing can be built on them yet.
- A file gives the same result on every machine and in CI. It can be a test fixture, and its effect is a diff someone can review.
- Live sync is v0.4's headline, as an explicit opt-in. The export file stays the fallback.

## Consequences

- DES-2 cannot write an import rule until one real Figma export is in the repository as a fixture. Until then the import keeps and reports.
- A project whose design tool is not Figma can still use the file: write it by hand, or with any tool that writes the format. `tokens validate` does not care where a file came from.
- A team with light and dark modes imports one of them in v0.3.
- A token deleted in the design tool stays in the file until a person removes it. The import lists it each time.
- Token names and descriptions from a design file reach files the agent reads. DES-3 shows them escaped and cut, and the security reviewer reviews DES-2 to DES-4.
- The schema is the kit's own code in the tarball (estimated 7 kB for DES-2), with no new dependency.
- Supporting the whole module means references, `$ref`, `$extends`, `$root` and the composite types are all checked. If that does not fit the size estimate, DES-2 comes back to the owner; it does not quietly check less.

## Alternatives considered

- **A format of our own, or plain CSS variables.** No design tool exports it, and CSS variables carry no types, groups or references.
- **A part of the format only.** A valid file from another tool would be called invalid.
- **The path `tokens.json` or `design-tokens.json` at the root.** Neither has an extension the format recommends, and the root is not where the kit keeps knowledge.
- **The group's published JSON Schema.** It exists ([format.json](https://www.designtokens.org/schemas/2025.10/format.json)), in several files that refer to each other by URL. Using it needs a JSON Schema validator in the bundle, and it cannot give the kit's own messages with a line and a fix.
- **Style Dictionary as the reader.** It would be a large library inlined into the tarball ([ADR-0011](0011-single-package.md), [ADR-0017](0017-lightness-budgets.md)), and its documentation said that 2025.10 "does not have full support yet" ([reference](../research/claude-code-reference.md), section 9). A user can still run it on the same file.
- **Reading Figma's API or its MCP server in v0.3.** A network call, a secret and unverified tools.
- **Dropping what the import does not understand.** A token would vanish without a trace, and the format forbids it for extension data.
- **Converting on a best guess.** A wrong colour or size would be written into the project as if a designer had chosen it.
- **Refusing the whole import over one unknown token.** One `string` variable would block a design system of hundreds of tokens.
- **Replacing the whole file on each import.** Tokens written by hand would be lost.
- **Export to Figma in v0.3.** Figma accepts only part of the format, so it needs a profile with its own rules and tests. That is v0.4 M2.

## Open for the owner

1. **A file that holds errors after an import.** Proposed: keep each token the import cannot express, unchanged, and report it, so `tokens validate` fails until a person decides. The other way is to leave such tokens out and list them. This is the question that most needs you.
2. **The path.** Proposed: `docs/design/design.tokens.json`, fixed, as the roadmap words it. It is hard to move once projects have it.
3. **One real export.** DES-2 needs a file exported from Figma's Variables view (one collection, with a colour, a number, a string, a boolean and a reference), free of private names. Without it the import has no rules.
4. **Tokens gone from the design tool.** Proposed: kept and listed, never removed by the import.
5. **One mode in v0.3.** Proposed: yes; themes come with the Resolver Module in v0.4.
6. **Names.** Proposed: `tokens validate` and `tokens import <file>`.
7. **A command that writes a `create-only` file.** [ADR-0014](0014-on-disk-contract.md) says such a file is written once and then never touched. `tokens import` would be the first exception. Proposed: allowed, because it runs only on the user's command, shows the change first, asks, and backs up.
