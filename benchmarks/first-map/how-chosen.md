# How the commits and the folders were chosen

`commits.json` and `folders.json` were made once, on 2 January 2027, by these rules. `count.mjs` takes both files as they are and never chooses again. With a full clone of each project you can choose them yourself and compare.

## The 125 commits

Start at the pinned commit of `scripts/corpus.json` and go back along the first parents (`git rev-list --first-parent`). Compare each commit with its first parent (`git diff-tree -r --name-only --no-renames`), so a moved file counts at both places. Take the newest five that are left after these fall out:

1. **Nothing changed.**
2. **A release, by its subject.** In upper or lower case, also behind one word in brackets, it starts with `release`, `chore: release`, `chore(release)`, `version packages`, `bump version`, `prepare release` or `cut`, or with a number such as `1.2` or `v1.2.3`.
3. **Only documents.** Every file ends in `.md`, `.mdx`, `.rst` or `.adoc`, lies in a folder named `doc`, `docs`, `documentation` or `.changeset` at any depth, or is named `licence`, `license`, `notice`, `changelog`, `changes`, `authors`, `contributors` or `readme`, with any ending.
4. **Only CI.** Every file lies in a folder `.github`, `.gitlab`, `.circleci`, `.buildkite` or `.azure-pipelines`, or is the settings file of GitLab CI, Travis, AppVeyor, Azure Pipelines, pre-commit, Renovate or Dependabot.
5. **Only packages and versions.** Every file belongs to 3 or 4 or is one of these:
   - **a manifest:** `package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `go.sum`, `go.work`, `pom.xml`, `build.gradle`, `build.gradle.kts`, `composer.json`, `build.zig.zon`, `Gemfile`, `*.gemspec`, `*.csproj`, `*.fsproj`, `Directory.Packages.props`, `Directory.Build.props`, `Versions.props`, `requirements*.txt`, `pnpm-workspace.yaml`, `lerna.json`, `.release-please-manifest.json`
   - **a lock file:** `*.lock`, `*.lockb`, `package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `build.zig.zon.json`, `build.zig.zon.nix`, `build.zig.zon.txt`
   - **a version file:** `version.*` and `_version.*` with letters after the dot, `gem_version.rb`, or a name in capitals that ends in `VERSION`

On the way to the 125, 38 fell out: 15 only CI, 11 only packages and versions, 9 only documents, 3 releases by their subject.

**Where the rule sorts doubtfully.** Nothing was moved by hand, neither out nor in.

- **Five hits** that a person might have left out:

  | Project            | Commit     | Why it is doubtful                                                                       |
  | ------------------ | ---------- | ---------------------------------------------------------------------------------------- |
  | uv                 | `26bb5c78` | Mostly CI: three of five files lie in `.github/`. It is the newest commit of its project |
  | react              | `8a1563f4` | Mostly CI                                                                                |
  | ghostty            | `277bf810` | Only lists of dependencies, under names that the rule doesn't know                       |
  | mcp-python-sdk     | `159edd35` | Two documents and the settings of the documentation site, `mkdocs.yml`                   |
  | claude-code-action | `f3db8b25` | A new version number of another program, in two files                                    |

- **Also stayed, and no hit:** three more such version numbers in claude-code-action and one in workers-sdk, and `.gitattributes` alone in spring-petclinic.
- **Fell out, though code is in it:** a template in material-ui's `docs/`, which is its website, and two changes of package manager settings in vite.

## The 60 folders

A candidate is one of a project's 40 largest folders, one or two levels deep, by the files git tracks in it. Two of the same size stand in the order of their names. These names never count, at either level: `node_modules`, `.yarn`, `bower_components`, `jspm_packages`, `vendor`, `dist`, `build`, `out`, `coverage`, `target`, `.venv`, `venv`, `__pycache__`, `.next`, `.turbo`, `.cache`, and the folder where our own setup keeps its settings.

One half has a manifest in the folder itself: `package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `pom.xml`, `build.gradle`, `build.gradle.kts`, `composer.json`, `build.zig`, `*.csproj`, `*.fsproj` or `*.gemspec`. The other half has none.

In each half the order is the SHA-256 of this text, and the first 30 are taken, at most two of one project:

```text
first map:1c826980ec066ae5c788297234ddd22e3513cd39:<project>:<folder>/
```
