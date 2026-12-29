# Feature: order-export

Status: in progress | Branch: main

## Goal

The accountants can open a month of orders in their spreadsheet.

## Decisions (never undo without asking)

- 2026-03-04: Exports separate their fields with semicolons. Why: the accountants' spreadsheet reads a comma as the decimal sign.
- 2026-03-04: Amounts in exports are in euros with a decimal comma and two digits, such as 12,50. Why: the same spreadsheet takes 12.50 for text.

## Done

- [x] Order totals, in `src/totals.js`

## Next step

Write the export itself.
