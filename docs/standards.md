# Standards for your languages

`setup` adds short coding rules for the languages it finds: complexity, naming, error handling, types and comments, only what a linter cannot check. A project that depends on React, Next.js, Django or FastAPI gets a few rules for it too. Claude Code loads them with a matching file, so they add nothing to every session, and your project's own rules come first.

- **Turn them off** with `npx archkeeper parts off typescript-rules` or `npx archkeeper parts off python-rules`. In a new project, `setup --parts=-typescript-rules` leaves them out from the start.
- **In a monorepo**, name the languages, as in `setup --stack ts,python`: `setup` looks for them only in the root folder.
- **A framework in a package** of a JavaScript workspace is found, in up to 50 packages, where the root lists them as `packages/web` or `packages/*`. In any other subfolder it is not. Turn its rules on yourself: `npx archkeeper parts on react-rules`. If the root folder has none of that framework's language, name the languages first, as above.
- **Another framework?** You can [write a pack](packs.md) without code.

## Linter config

A project without a linter also gets a small ESLint or Ruff config, which is yours from then on. One that has any linter set up keeps it as it is; `setup --verbose` shows archkeeper's settings as a diff. Nothing is installed: `setup` names the packages the config needs.

- **Leave it out** with `"lint": false` in the options of `typescript-rules` or `python-rules`.
- **Next.js 15** runs ESLint in `next build`, so with `eslint` installed the new config can make a build report errors.
- **Ruff settings in your own user folder** no longer apply in a project that has a `ruff.toml`.

<p align="center"><img src="media/lint-configs.gif" alt="With an ESLint config there, archkeeper only shows its own settings as a diff; without one, setup writes eslint.config.mjs" width="100%"></p>
