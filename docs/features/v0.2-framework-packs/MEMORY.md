# Feature: v0.2-framework-packs

Status: in progress | Branch: feat/v0.2-framework-packs

## Goal

Projects that use React, Next.js, Django or FastAPI get a few rules for it that load only with matching files, and anyone can add a pack without code (package PACK-3, v0.2 M3). Done when the draft PR, stacked on #141, is reviewed and merges after it.

## Decisions (never undo without asking)

- 2026-12-29: `pack.json` has one new key, `packages`: a preset gives the pack only to a project that depends on one of them. Why: naming packages rather than a framework from a list in `src` lets a new framework be added with no change in `src`.
- 2026-12-29: Only what the project needs to run counts: npm `dependencies` and non-optional `peerDependencies`, `[project] dependencies`, Poetry's non-optional `dependencies`, and requirements files. Development groups, extras, npm aliases, lockfiles and requirements compiled by pip-compile or uv do not. Why: a wrong pack misleads Claude, while a missing one costs nothing and can be named.
- 2026-12-29: `modules.add` gives a pack without its package being detected; only the language has to match. Why: it is the way out for a monorepo or a development dependency.
- 2026-12-29: `src/core/direct-dependencies.ts` reads the names apart from `detectStack`. Why: `init --json` prints the whole profile, so a field there would put the user's dependency names in the report and change its format.
- 2026-12-29: The Next.js rules are for the App Router and load under `app/` and for `actions` files only. Why: most of them are wrong for the Pages Router.
- 2026-12-29: The test builds its extra pack from the two blocks in `docs/packs.md`. Why: the guide then cannot go stale.

## Sources of the rules (read 2026-12-29)

React (react.dev):

- State, Effects, stale requests: /learn/you-might-not-need-an-effect
- Dependencies: /reference/react/useEffect
- Memoization: /learn/react-compiler/introduction

Next.js, version 16 docs (nextjs.org/docs/app):

- Server Functions: /guides/data-security, /getting-started/mutating-data and /api-reference/file-conventions/proxy
- Client boundary: /api-reference/directives/use-client and /guides/data-security
- Data: /guides/backend-for-frontend
- Versions 15 and 16: /guides/upgrading/version-15 and /guides/upgrading/version-16
- `redirect()` and `notFound()`: /api-reference/functions/redirect and /api-reference/functions/not-found

Django 6.1 docs (docs.djangoproject.com/en/stable):

- Queries: /topics/db/optimization/ and /ref/models/querysets/
- Bulk writes, races: /ref/models/querysets/
- Transactions: /topics/db/transactions/
- Data migrations: /topics/migrations/
- User model: /topics/auth/customizing/
- Safety: /topics/security/ and /ref/utils/

FastAPI 0.170 docs (fastapi.tiangolo.com):

- `async def`: /async/
- Responses: /tutorial/response-model/
- Partial updates: /tutorial/body-updates/
- Route order: /tutorial/path-params/
- Dependencies with `yield`: /tutorial/dependencies/dependencies-with-yield/
- Tests: /advanced/testing-dependencies/ and /advanced/testing-lifespan/

The wording on `bulk_update()` was seen only in a summary of its section, not in the page's own text.

Left out for size, and because a linter or a deprecation warning already says it: React keys, Django's `timezone.now()`, and FastAPI's `on_event`.

## Done

- [x] The four packs, detection, tests, golden trees for a Next.js and a Django project, the changeset and `docs/packs.md`.
- [x] With the filters for optional packages, aliases and compiled requirements disabled, 4 of the 15 hostile twins fail.
- [x] Always-on context unchanged: 1,122 / 1,844 / 2,094 tokens.
- [x] Measured on macOS against #141 at a0a9870: tarball 241,087 to 243,585 bytes (+2,498).

## Next step

An independent review, above all of the rule texts. Then the slot's last commit makes the edits below.

## Shared-file edits

- `README.md`, the "Standards" section: name the four frameworks, `--modules=+react-rules` for a subfolder, and link `docs/packs.md`.
- `CONTRIBUTING.md`: link `docs/packs.md`.
- `docs/architecture.md`: the `packs/frameworks/<fw>/` row is built, not planned; it holds rules only, and detection is `src/core/direct-dependencies.ts`; add `test/framework-packs.test.ts`.
- `docs/decisions.md`: a framework pack is picked by the project's own runtime dependencies, and by nothing when unsure.
- `docs/ROADMAP.md` (the manager): tick "React, Next.js, Django and FastAPI rule files" and "pack authoring guide" in v0.2 M3.

## Gotchas / don't try again

- `pip freeze` output has no mark, so a requirements.txt made that way counts every package in it, also one that only a dependency needs.
- A project that compiles requirements but keeps no `requirements*.in` or `pyproject.toml` at the root gets no pack.
- An update removes an unedited rule once its package is gone, and also while package.json does not parse; the next update writes it again.

## Open questions

- None for the owner beyond those of #141 (which presets hold packs, and the `-rules` ids).
