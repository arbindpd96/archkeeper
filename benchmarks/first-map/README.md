# Does the first map name the place of the work?

`setup` writes a first map of a project into `docs/architecture.md`: a table of folders, some with a purpose. This folder measures two things about that table on the 25 public projects of `scripts/corpus.json`, each at its pinned commit:

1. **The place.** Would the map have named the folder where the project's next work was done?
2. **The purpose.** Is what the map says about a folder what the project's own README says?

**What the numbers are not:** they don't say that Claude works better or faster with the map. No model is asked. They say nothing about the projects either, only about what our setup writes for them.

## The place

The newest commits stand for the work. From the pinned commit backwards along the main line, we took the newest five that are left after these fall out: commits that change nothing, releases, and commits that change only documents, only CI files, or only package manifests, lock files and version files. Nothing was taken out by hand. `commits.json` holds the 125 commits with the files each one changed, and [how they were chosen](how-chosen.md) has the exact rule.

**A hit** is a commit for which one row of the map holds at least half of the changed files and at most a tenth of all files git tracks. The second half matters: a row for the whole source folder would hold nearly everything and help nobody.

| What is counted                                                       |    Result |
| --------------------------------------------------------------------- | --------: |
| Projects where the newest commit is a hit                             |  13 of 25 |
| Projects where any folder of one or two levels could have been one    |  13 of 25 |
| Commits that are a hit                                                | 52 of 125 |
| Commits for which any folder of one or two levels could have been one | 61 of 125 |
| Projects with at least three hits in five                             |   9 of 25 |

**13 of 25 is not blind.** The map keeps the largest folders because an earlier trial, on the newest commit of each of these same projects, came out better that way. The other 100 commits were not in that trial: of them 39 are a hit, and 48 could have been. They are not blind either, since the projects are the same. For projects that nobody here has looked at, the result may be lower.

**Five hits are doubtful,** [named one by one](how-chosen.md#the-125-commits): a person might have left these commits out as CI, dependencies, documents or a new version number. Counted as no hits, it would be 47 of 125, and 12 of 25 for the newest commit. We left them in, because the rule was fixed before we saw them.

In 12 of the 25 projects no table of such folders can name the place of the newest commit: the work is spread out, lies beside the folders, or lies in one that holds more than a tenth of the project.

**Before the map was changed,** the same rule on the same commits gave 6 of 25 and 28 of 125. That count was made on the code of that day, and the script here doesn't repeat it.

## The purpose

`folders.json` holds 60 folders, drawn by a checksum from the 40 largest of each project: 30 with a package manifest of their own and 30 without. At most two of each half come from one project. For each one it holds, in our words, what the README in the folder or the project's main README says it is for. `null` means that neither says it. That was written down before we saw what the new map says. Under `judged.purpose` stand the 12 sentences the map wrote. They are quotes from the projects' own package files; `scripts/corpus.json` names the licence of each project.

| What the map says                            | With a manifest | Without one |
| -------------------------------------------- | --------------: | ----------: |
| Fits the README, also where it says less     |              11 |           0 |
| Something else, or something that misleads   |               1 |           0 |
| Nothing, though the README says it           |               5 |           3 |
| Something, but no README says it: not judged |               3 |           0 |
| Nothing, and no README says it               |               4 |          26 |
| The folder has no row                        |               6 |           1 |

Of the 11 that fit, two leave out the main thing (`src/pydantic_ai_pax/`, `libs/langchain_v1/`), and one helps little (`crates/uv-distribution/`). Of the 6 folders with a manifest and no row, a README says what 4 are for.

The two halves are never added up: they are not the mix a map has. In all 25 maps, 180 of 853 rows have a purpose.

## What to know before you trust it

- One reader wrote the rule, read the READMEs and judged the sentences. Nobody judged them a second time.
- The rule was written after the earlier trial, whose totals were known. It was written before the 125 commits were fetched and before the new map was seen.
- The map is made from the pinned state, which already holds these commits. So it knows folders that they may have created.
- When the map writes a new sentence for one of the 60 folders, the count says `not judged yet` until a person has compared it.

## Do it yourself

```bash
npm ci --ignore-scripts
node benchmarks/first-map/count.mjs --check
```

It downloads the 25 projects one after another into a temporary folder, reads them and runs nothing of them. That is about 850 MB of downloads in all, with one project on your disk at a time. `--mirror <folder>` reads copies you already have. `--check` fails when the result is not the one in `result.json`, and `--write` stores a new one.

**What `--check` does not do again:** it makes the 25 maps and counts, but takes the 125 commits, the 60 folders and our judgements as they are stored. To check those, follow [how they were chosen](how-chosen.md).

In `result.json`, `marks` has one letter for each commit, the newest first: `H` is a hit, `o` means that another folder would have been one, and `-` that none could.
