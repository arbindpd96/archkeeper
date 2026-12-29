# React rules

The project's own rules, and code that differs on purpose, come first.

- **State.** Calculate what props and state already determine while rendering; do not copy it into state in an Effect. To reset a component when an id changes, use the id as its `key`.
- **Effects** keep something outside React in step. What a click causes belongs in its handler. An Effect that fetches ignores or aborts the older request in its cleanup.
- **Dependencies.** Never silence the dependency lint rule. Move the function or object into the Effect, or pass an updater to the state setter.
- **Memoization.** With React Compiler on, add no `useMemo` or `memo` by default; leave existing ones in place.
