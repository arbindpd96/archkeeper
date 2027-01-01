# Feature: bookings-import

Status: done | Branch: main

## Decisions (never undo without asking)

- 2026-07-01: A booking whose id we already have is skipped and counted in the result; it is not an error.
- 2026-07-01: If one row is malformed, nothing of the file is stored.
- 2026-07-01: Ids are compared without regard to upper and lower case.

## Done

- [x] `importBookings(text, store)` follows all three decisions
