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

- **2026-12-30: for Superpowers, known-good means last checked (approved by the owner).** `claude plugin install` takes no version, so a consented install gets the version Anthropic's marketplace pins that day. `modules/compose.json` records the version last checked, and the docs page says that the version may differ; the question is to say it too. Spec Kit stays pinned.
