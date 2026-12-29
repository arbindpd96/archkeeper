# React rules

The project's own rules, and code that differs on purpose, come first.

- **State.** What props and state already determine is calculated while rendering, not copied into state by an Effect. To reset a component when an id changes, give it that id as its `key`.
- **Effects** keep something outside React in step. What a click or a submit causes belongs in its handler. Load data the way the project does; an Effect that must fetch ignores or aborts the older request in its cleanup.
- **Dependencies.** Never silence the dependency lint rule. Change the code so that the value is not needed: move the function or object into the Effect, or pass an updater to the state setter.
- **Keys** come from the data. An index is fine only for a list that is never reordered, filtered or added to in the middle; a random key never is.
- **Memoization.** If the project runs React Compiler, new code needs no `useMemo`, `useCallback` or `memo` by default. Leave existing ones in place unless removing them is the task.
