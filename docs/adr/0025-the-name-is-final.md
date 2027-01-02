# ADR-0025: The name archkeeper is final

- Status: accepted
- Date: 2027-01-01
- Deciders: arbindpd96 (owner)
- Supersedes: [ADR-0012](0012-brand-constants.md), in part: the section "Renames", the field `legacySlugs`, and the search for earlier names in `check-brand`. Also what [ADR-0014](0014-on-disk-contract.md) and [ADR-0015](0015-hook-runtime.md) say about earlier names. The rest of all three stands.

## Context

The kit writes its name into the projects that use it: in the markers around its blocks, in the folder `.archkeeper/`, in the paths of its hooks. ADR-0012 was written before the first release, when the name could still change. It asked for two things:

1. One source file, `src/core/brand.ts`, holds the name, and everything else takes it from there.
2. If the name ever changes, `update` moves each project from the old name to the new one.

The second part is built and tested, but no project has ever needed it. The list of earlier names, `legacySlugs`, is empty. The code for it is about 450 lines with about 470 lines of tests. It ships in every download, and whoever changes `update` has to understand it first.

Since then `archkeeper` has been published on npm, as the plugin and on GitHub.

## Decision

**The name `archkeeper` is final,** for the package, the command, the plugin and everything the kit writes into a project.

- `legacySlugs` goes, and with it every step that moves a project from an earlier name.
- `src/core/brand.ts` stays the only source file that writes the name, and `check-brand` still fails CI when another one does.
- Core functions still take the brand as a parameter, so tests can run with another name. That is how they find a name that was written by hand.

Two things look similar and stay as they are:

- **Moving a project from an older format** of its config or lock to a newer one ([ADR-0014](0014-on-disk-contract.md)).
- **Recognising files that an earlier version of the kit wrote** and a later one no longer does.

This ships in a release after 0.3.2. No project changes, because none has an earlier name.

## Consequences

- There is less code to read and to test in `update`, and the tarball gets about 3 kB smaller (an estimate).
- A rename would now be expensive. Somebody would have to write the move again, and a new ADR would have to replace this one. The old code stays in git's history.
- ADR-0014 and [ADR-0015](0015-hook-runtime.md) name `legacySlugs` in a few places, such as the comment that allows a secret in a test file. Those places no longer apply; the current name works there as before.

## Alternatives considered

- **Keep the code in case the name changes.** Everybody would go on paying for a case that nobody plans: in the size of the download, and in everything `update` has to handle.
- **Write the name wherever it is needed, now that it is final.** One place is still easier to check, and the tests need a second name to find a mistake.
