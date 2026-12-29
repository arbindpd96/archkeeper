# Next.js App Router rules

The project's own rules, and code that differs on purpose, come first. Defaults change between major versions: read the version in `package.json` before you rely on one.

- **Server Functions.** Anyone can call a `'use server'` function with a POST request. Check who is calling, what they may do and the arguments inside it, or in the data layer it calls; a check in a page, a layout or the proxy does not cover it.
- **Client boundary.** Put `'use client'` on the smallest part that needs it. Its props reach the browser, so pass the fields it shows, not a whole record.
- **Data.** A Server Component calls the database or service directly, not the app's own Route Handler.
- **Request values.** From version 15, `params`, `searchParams`, `cookies()` and `headers()` are promises: await them.
- **Caching.** From version 15, `fetch` is not cached by default. Say what you want where you fetch, and after a change refresh what showed the old data.
- **`redirect()` and `notFound()`** work by throwing. Call them outside `try`, or the `catch` swallows them.
- **Version 16** renamed `middleware` to `proxy`; do not add one beside the other.
