# Next.js App Router rules

The project's own rules, and code that differs on purpose, come first. Read the version in `package.json`: defaults differ.

- **Server Functions.** Anyone can POST to a `'use server'` function. Unless it is public on purpose, such as sign-up, check the caller and their rights; always check the input. Do it inside the function or in the data layer it calls; a check in a page, a layout or the proxy does not cover it.
- **Client boundary.** Put `'use client'` on the smallest part that needs it, and pass it only the fields it shows: props reach the browser.
- **Data.** A Server Component calls the database or service directly, not the app's own Route Handler.
- **From version 15**, `params`, `searchParams`, `cookies()` and `headers()` are promises, and `fetch` is not cached by default.
- **From version 16**, `middleware` is deprecated for `proxy`, except on the edge runtime, which `proxy` lacks.
- **`redirect()` and `notFound()`** throw. Call them outside `try`.
