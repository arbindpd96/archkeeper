# Python standards

Linters cover the rest. Where the code around you differs on purpose, match it.

- **Complexity.** Decide in a pure function and do the I/O in its caller, so the logic is tested without patching. Importing a module does no work: create clients and read the environment in a function. Extract a helper only when its name says more than its body.
- **Naming.** Use the word the project already has for a thing; search before you coin a synonym. Pass a `timedelta`, or put the unit in the name (`timeout_seconds`). Make neighbouring parameters of one type keyword-only, so a caller cannot swap them. Name a module after what it holds, never "utils" or "helpers".
- **Errors.** Catch only where you can recover or add context. Never turn a failure into `None`, an empty list or a default: the caller cannot tell it from a real result. Say in the message which value was wrong and what to do about it.
- **Types.** Turn data from outside into a dataclass or the project's model where it enters; do not pass raw dicts inward. Fix a type error where the wrong type starts; a `cast`, an `Any` or an ignore needs a comment that says what the checker cannot know.
- **Comments.** Write why, not what: a limit from outside, an order that matters, the simpler way that failed. Never describe your change or the code it replaced; that belongs in the commit.
