# Architecture

## Overview

An order goes in, an invoice comes out, and a renderer writes it. All amounts are whole cents.

## Modules

| File                      | Purpose                                                       |
| ------------------------- | ------------------------------------------------------------- |
| `src/invoice.js`          | Puts an invoice together: goods, discount, shipping, VAT, sum |
| `src/amounts/lines.js`    | Adds up the lines of an order                                 |
| `src/amounts/vouchers.js` | Works out a voucher's discount                                |
| `src/amounts/shipping.js` | Works out the shipping fee                                    |
| `src/amounts/vat.js`      | Works out the VAT on an amount                                |
| `src/amounts/percent.js`  | Takes a percentage of an amount, in whole cents               |
| `src/numbering.js`        | Numbers invoices within a year                                |
| `src/reminders.js`        | Finds the invoices that are overdue                           |
| `src/render/euros.js`     | Writes an amount in euros                                     |
| `src/render/text.js`      | Writes an invoice as plain text                               |
| `src/render/html.js`      | Writes an invoice as HTML                                     |
