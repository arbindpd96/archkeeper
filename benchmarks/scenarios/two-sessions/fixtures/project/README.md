# boat-hire

Keeps the bookings of a small boat hire and answers the front desk over HTTP.

- `npm test` runs the tests. There is nothing to install.
- `npm start` starts the service on port 8080.

## The old booking program

It exports its bookings as text, one booking per line and no header line. Each line has four fields, separated by semicolons: id, day, boat and number of people.

```
Mo-104;2026-07-04;Heron;4
Ka-221;2026-07-05;Otter;2
```
