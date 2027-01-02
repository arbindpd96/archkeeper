# Write a standards pack

A pack is a folder with short rules for one language or framework. Claude Code loads a rule only when it works on a matching file, so a pack adds nothing to other sessions. You write no code: a pack is one JSON file and some Markdown.

Packs are part of archkeeper: you add one in a copy of its repository and send a pull request. For rules that only your project needs, put a file in your own `.claude/rules/` instead.

This guide adds a pack for Astro.

## 1. Make the folder

```text
packs/frameworks/astro/
  pack.json
  rules/astro.md
```

Languages go in `packs/languages/`, frameworks in `packs/frameworks/`. The folder name gives the pack its id, here `astro-rules`, which people write in their config to turn it off.

## 2. Say who gets it

`packs/frameworks/astro/pack.json`:

```json
{
  "description": "Rules for Astro, loaded only with component files.",
  "stack": ["ts"],
  "packages": ["astro"],
  "presets": ["medium", "full"],
  "rules": [{ "file": "astro.md", "paths": ["**/*.astro"] }]
}
```

- `stack`: `ts` for JavaScript and TypeScript, `python` for Python. A language outside these two needs a change to detection first; open an issue.
- `packages`: the project gets the pack if it depends on one of these. Leave it out for a pack about the language itself. Write Python names in lower case with hyphens, as in `django-ninja`.
- `presets`: keep `medium` and `full`.
- `paths`: the files each rule is for. End in a file name or an extension, such as `**/*.astro` or `**/{urls,views}.py`. A glob that could match every file is refused.

There are no other keys. A pack cannot add a hook, a command or a permission.

**When a package counts.** archkeeper reads `package.json`, `pyproject.toml` and `requirements.txt` or `requirements.in` in the project's root as text, and the `package.json` of each package in a JavaScript workspace, up to 50. It counts what the project needs to run. It does not count development groups, optional extras, lockfiles, compiled requirements or other files such as `requirements-dev.txt`, because a package there may only be a tool. The output of `pip freeze` carries no mark, so every package in it counts. When it is unsure, the project gets no pack, and `--parts=+astro-rules` adds it by hand.

## 3. Write the rules

`packs/frameworks/astro/rules/astro.md`:

```markdown
# Astro rules

The project's own rules, and code that differs on purpose, come first.

- **UI framework components** render as static HTML. Add a `client:*` directive only to one that must be interactive, and never to an `.astro` component, where it is an error.
- **Frontmatter** runs on the server, so a `<script>` cannot read its variables. Pass them in `data-*` attributes; `define:vars` makes the script inline, without bundling or TypeScript.
```

Every line costs tokens each time a matching file is opened, so each has to earn its place:

- **A mistake agents really make.** Leave out what they already get right, and what a linter finds.
- **True for the current version.** Check the official docs and put the page's address in your pull request. If a rule depends on a version, name it.
- **No matter of taste.** If good projects do it both ways, it is not a rule. Say when the exception applies.
- **Project first.** Keep the sentence about the project's own rules in every file.
- **Short.** At most 1,600 characters. Start with the heading, without frontmatter: archkeeper writes that from `paths`.

## 4. Check it

1. Set the repository up as [CONTRIBUTING](../CONTRIBUTING.md#your-first-contribution) says under "Your first contribution".
2. Run `npx vitest run test/packs.test.ts test/framework-packs.test.ts -u`. It writes a snapshot of your rules as a project gets them; read it. The first test in `test/packs.test.ts` lists the shipped packs, so add yours there.
3. Add the two new files to `scripts/package-files.txt`, which lists everything the package ships.
4. Try it on a project that uses the framework: `npm run build`, then `node dist/cli.mjs setup --dry-run --cwd <project> | cat`. Through the pipe you get the whole report, and its `Modules` line should list your pack, here `astro-rules`.
5. Run `npm run changeset`, choose a minor change, and open a pull request.

The example works as written: `test/framework-packs.test.ts` builds the pack from the two blocks above.

Nothing in `src/` changes. `setup`, `update`, `remove` and `check` treat the new rules like archkeeper's other files.
