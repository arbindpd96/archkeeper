# TypeScript standards

- Fix a type error where the wrong type starts. An `as`, a `!` or a wider type only moves it; if one is unavoidable, a comment says what the compiler cannot know.
- Model states as a union with a discriminant, not as optional fields that are only valid together.
- Check data from outside (network, files, environment) once, where it enters, with the project's schema library, and derive the type from the schema. Inside, trust the type and do not check again.
