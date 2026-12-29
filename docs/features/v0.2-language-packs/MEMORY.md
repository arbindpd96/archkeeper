# Feature: v0.2-language-packs

Status: in progress | Branch: feat/v0.2-language-packs

## Goal

Projects get coding standards for TypeScript/JavaScript and Python that load only with matching files (package PACK-1, v0.2 M3). Done when the draft PR is reviewed, `standards.gif` is recorded and it merges after 0.1.0 is tagged and #129 is in.

## Decisions (never undo without asking)

- 2026-12-29: A pack is `packs/<group>/<name>/pack.json` (description, stack, presets, and each rule's file and paths) plus `rules/*.md`. Its schema has no other key, so a pack cannot name a hook, a command, a permission or a file outside the kit's rules folder. Why: a pack is data, and adding one must be safe to review.
- 2026-12-29: The loader turns a pack into an ordinary module, `<name>-rules`. Why: init, update, uninstall, doctor, `--modules` and `modules.remove` then treat it like any other, with no code of their own.
- 2026-12-29: The id ends in `-rules`, not `-standards`. Why: it is what the module writes, and init's `Modules:` line stays within the 100 columns of the demo frames.
- 2026-12-29: Core writes each rule's frontmatter from `pack.json`: quoted globs, at least one per rule, none that matches every file. Why: Claude Code loads a rule with invalid YAML or no `paths:` in every session (reference §2.2).
- 2026-12-29: A glob ends in a file name or an extension (`**/*.{ts,tsx}`, `**/Makefile`); wildcards elsewhere in the name, `[]`, `?` and empty or unbalanced braces are refused. Why: the review found that asking only for a letter let `**/*{,.py}` match every file and `**/*.{py` match none.
- 2026-12-29: Every rule file says that the project's own rules, and code that differs on purpose, come first. Why: Claude Code gives path-scoped rules no precedence, so a user's own rule that disagrees would be a coin toss.
- 2026-12-29: The CLI build lists the packages it may inline (`deps.onlyBundle`). Why: a YAML parser, or any other unplanned package, then fails the build.
- 2026-12-29: The frontmatter opens with `# prettier-ignore`. Why: Prettier with `singleQuote` rewrites the globs' quotes, which update would read as the user's edit.
- 2026-12-29: A preset does not select a pack for a stack the project lacks, so init does not list it under "Left out"; `modules.add` still gets the reason. Why: otherwise every project sees a line for every language it does not use.
- 2026-12-29: Packs are in medium and full, not small. Why: small stays minimal, and full contains medium. The owner may choose otherwise.

## Done

- [x] The pack loader, both packs, their tests and golden trees, the changeset and `standards.tape` (not recorded).
- [x] Measured on macOS: tarball 243.1 kB (+2.2 kB on #129), always-on context unchanged at 1,122 / 1,844 / 2,094 tokens.
- [x] Rule cost, by characters / 4, paid only when a matching file is touched: javascript.md 255, typescript.md 159 (a `.ts` file loads both, 414), python.md 352, plus about 20 each for the frontmatter.
- [x] The independent review's findings: the rule texts, the glob check and the bundle's package list, each code change with a test that fails without it.

## Next step

A short second look at the rule texts. Then the maintainer records the GIF with `npm run build` and `node scripts/render-tapes.mjs --live standards`, and the slot's last commit makes the edits below.

## Shared-file edits

- `README.md`: a "Standards" section with `standards.gif`: what the rules cover, that they load only with matching files, how to leave a pack out, and that detection reads only the root, so a monorepo names its languages with `--stack ts,python`.
- `docs/architecture.md`: the `packs/languages/<lang>/` row is built, not planned: `pack.json` and `rules/`, loaded by `src/core/pack.ts` and checked by `src/core/pack-schema.ts`; `readPacks` in `src/cli/kit.ts`; `test/packs.test.ts`.
- `docs/decisions.md`: a pack is data that loads as the module `<name>-rules`.
- `modules/presets.json`: medium's description could name the standards for the project's languages.
- `scripts/demo-rules.mjs`: it reads only `modules/`, so nothing yet requires a pack's demo; the packs load as `internal`.
- `package.json`: `yaml` as a devDependency. `test/packs.test.ts` uses the copy lint-staged and Vite install.
- `docs/ROADMAP.md` (the manager): tick "TypeScript and Python path-scoped rules" in v0.2 M3.

## Gotchas / don't try again

- `vitest run -u <file>` takes the file as the value of `-u` and runs the whole suite. Put `-u` last.
- A pack has no `retired` list yet. Before a kit version renames or drops a rule file, add one, or update leaves the old file behind.
- With `.claude` linked to a folder outside the project, init needs the pack left out too, as it does the other modules that write there.

## Open questions

- For the owner: should init print a line when a subfolder holds a language the root does not, instead of only the README saying so?
- For the owner: packs in medium and full, as built, or also in small, where they would add nothing to every session?
- For the owner: the pack ids `typescript-rules` and `python-rules`, which users write in their config.
