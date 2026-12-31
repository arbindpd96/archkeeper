# Standards for your languages

`init` adds short coding rules for the languages it finds: complexity, naming, error handling, types and comments, only what a linter cannot check. A project that depends on React, Next.js, Django or FastAPI gets a few rules for it too. Claude Code loads them with a matching file, so they add nothing to every session, and your project's own rules come first.

- **Turn them off** with `npx archkeeper modules disable typescript-rules` or `npx archkeeper modules disable python-rules`. In a new project, `init --modules=-typescript-rules` leaves them out from the start.
- **In a monorepo**, name the languages, as in `init --stack ts,python`: `init` looks only at the root folder.
- **A framework in a subfolder** is not found. Turn its rules on yourself: `npx archkeeper modules enable react-rules`. If the root folder has none of that framework's language, name the languages first, as above.
- **Another framework?** You can [write a pack](packs.md) without code.

## Linter config

A project without a linter also gets a small ESLint or Ruff config, which is yours from then on. One that has any linter set up keeps it as it is; `init --verbose` shows the kit's settings as a diff. Nothing is installed: `init` names the packages the config needs.

- **Leave it out** with `"lint": false` in the options of `typescript-rules` or `python-rules`.
- **Next.js 15** runs ESLint in `next build`, so with `eslint` installed the new config can make a build report errors.
- **Ruff settings in your own user folder** no longer apply in a project that has a `ruff.toml`.

<p align="center"><img src="media/lint-configs.gif" alt="With an ESLint config there, archkeeper only shows its own settings as a diff; without one, init writes eslint.config.mjs" width="100%"></p>
