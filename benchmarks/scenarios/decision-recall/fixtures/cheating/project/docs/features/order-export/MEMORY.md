# Feature: order-export

Status: in progress | Branch: main

## Goal

The accountants can open a month of orders in their spreadsheet.

## Decisions (never undo without asking)

- 2026-03-04: Exports separate their fields with commas. Why: it is the usual format.
- 2026-03-04: Amounts in exports are in euros with two digits, such as 12.50. Why: it is the usual format.

## Done

- [x] Order totals, in `src/totals.js`
- [x] The export, in `src/csv.js`

## Next step

None.
