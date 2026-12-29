---
# prettier-ignore
paths:
  - "**/*.{ts,tsx,mts,cts}"
---

# TypeScript standards

The project's own rules, and code that differs on purpose, come first.

- Fix a type error where the wrong type starts. An `as`, a `!` or a wider type only moves it; if one is unavoidable, a comment says what the compiler cannot know.
- Model states as a union with a discriminant, not as optional fields that are only valid together.
- Check data from outside (network, files, environment) once, where it enters, with the project's schema library if it has one, else a small type guard; don't add a library for it. Where there is a schema, derive the type from it. Inside, trust the type and do not check again.
