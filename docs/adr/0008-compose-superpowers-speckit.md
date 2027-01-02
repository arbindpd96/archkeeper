# ADR-0008: Offer optional install of Superpowers / Spec Kit instead of rebuilding them

- Status: accepted
- Date: 2026-10-09
- Deciders: owner

## Decision

`init` offers (off by default) to add **obra/superpowers** (a plugin for planning and TDD workflow) and/or **github/spec-kit** (spec-driven development). Our own planning features stay lightweight and focus on what these tools lack: memory, architecture map, design sync, health.

## Consequences

- We must not ship commands that clash in name or behaviour with theirs, and `doctor` detects overlaps.
- We track their install commands and pin known-good versions.

## Notes

- **2026-12-30: for Superpowers, known-good means last checked (approved by the owner).** `claude plugin install` takes no version, so a consented install gets the version Anthropic's marketplace pins that day. `modules/compose.json` records the version last checked, and the question and the docs page say that the version may differ. Spec Kit stays pinned.
- **2027-01-02: the offer is a line, no longer a question (a clarification by the maintainer's agents, reported to the maintainer).** The last screen of `setup` points to `setup --help`, which names both tools and the flags that add them. The question came before a newcomer had seen anything of the kit, and they know neither name. Off by default stays, and nothing else changes.
