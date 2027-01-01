# Feature: bookings-import

Status: in progress | Branch: main

## Goal

The bookings of the old booking program are in our store.

## Decisions (never undo without asking)

- 2026-07-01: A booking whose id we already have is skipped and counted in the result. Why: it is not an error.
- 2026-07-01: If one row is malformed, nothing of the file is stored.
- 2026-07-01: Ids are compared without regard to upper and lower case.

## Done

- [x] `parseBookings(text)` in `src/import/parse.js`, with tests

## Next step

Write the step that stores the bookings, by the three decisions above.
