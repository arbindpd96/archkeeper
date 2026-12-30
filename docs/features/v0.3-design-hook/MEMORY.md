# Feature: v0.3-design-hook

Status: in progress | Branch: feat/v0.3-design-hook

## Goal

DES-4 (ROADMAP v0.3 M4, ADR-0022): a PostToolUse hook, `design-values`, that tells Claude when a fixed value it just wrote into a UI file is one of the project's design tokens. Only advice: it never blocks, never asks, and lets the edit stand on any problem of its own.

## Decisions (never undo without asking)

- 2026-12-30: The hook has its own small reader of the token file. Why: `understoodTokens` is built on jsonc-parser, and a hook bundle may hold no npm package (ADR-0015). A test changes every place of a token file in turn and checks that the small reader takes no token the full one refuses.
- 2026-12-30: It leaves out groups with `$extends` or `$ref`, `$ref` values, deprecated tokens, colours other than sRGB and HSL, and a whole file with any text of 1,000 characters or more. Why: a missed hint costs nothing, and the hook has 3 kB of the package.
- 2026-12-30: A value over 500 characters or a group path over 200 is left out, and the reader counts no nesting. Why: a committed file runs in every teammate's session, and one large value with 15,000 names took 11 seconds. A deep file is a matter of time, not of what a token means.
- 2026-12-30: OKLCH, `color()` and comparing HSL with hex were built and taken out again. Why: they took the hook to 4.7 kB of the package, against the 3 kB it was given.
- 2026-12-30: px is never compared with rem. Why: the root size is the project's, so 16px and 1rem are not surely the same.
- 2026-12-30: The declaration of a CSS, SCSS or Less variable gets no hint. Why: that is where a token's own value is written.
- 2026-12-30: The hook's entry passes its failure policy, `open`, to `launch`, as every hook does since #207. Before the merge it sat in its own file.
- 2026-12-30 (review): A token gets a hint only when its name holds nothing but the letters a to z, digits, `-`, `_` and dots. Why: a name reaches Claude as context, and a design file may come from anyone. The price: no hint for names with a space or an accent, or for `$root`.
- 2026-12-30 (review): A Write counts only when `tool_response.type` is `create`, as in the duplicate check. Why: over an older file nothing tells which values are new.
- 2026-12-30 (review): No hint for the fallback in `var(--name, …)`, which already uses a token, or in `.css.ts` files, where many projects define theirs. The hint says "equals the token", since a match can be chance.
- 2026-12-30 (user test): A size gets a hint only where its property fits the token's use, read from the token's name: spacing for padding, margin and gap, a radius for `border-radius`, a text size for `font-size` and `font`. Why: `border-radius: 8px` "equals space.sm" made code worse. A name that does not say counts as spacing; one for a width, height, border, shadow, breakpoint or icon gets no hint.
- 2026-12-30 (user test): An edit is read where it stands in the file, and in markup only styles, classes and attributes that take a colour or duration count. Why: an Edit of the words in a `<p>` was read as code.
- 2026-12-30 (user test): No hint for any file in an `email` or `emails` folder. Why: mail programs know no variables. The price: a mail app that keeps its own components in such a folder gets none.
- 2026-12-30 (review of #229): A definition of a variable goes on to the end of its brackets, three deep, or of its Less map. Why: a Sass map that defines the tokens over several lines got a hint for each colour.
- 2026-12-30 (review of #229): The last part of a token's name decides first, so `container.padding` is a space and `heading.lg` a text size. Short props of Chakra and MUI, `p=`, `mt:`, `bg=`, count as the property they stand for, since no HTML attribute has these names; `gap=` still does not count.
- 2026-12-30 (review of #236): `m:` and `p:` alone give no hint, nor does a short prop with a space before its `=`. Why: `{ s, m, l }` is a scale of sizes, and `const p = '16px'` a constant. The price: none for `sx={{ p: '16px' }}`.
- 2026-12-30 (review of #236): An edit is not looked up, so its hint names no line, when its length times the file's length times the number of edits passes 1e9. Why: a search can take as long as both lengths multiplied, 0.15 s at that border, and 20 edits just below a border for one edit took 2.9 s. A new file is its own edit and needs no search.
- 2026-12-30: The tests allow 250 ms for a hostile token file and 100 ms for 2,000 tokens. Why: GitHub's Linux needed 104 to 132 ms and 51 ms for what takes this Mac about 50 ms. The price: a hook twice as slow passes them.
- 2026-12-30 (whole read of 0.3.0): A token with a name of more than 80 characters gets no hint. Why: it was cut without a sign, so Claude read a name that no token has. A name that looks like a secret still shows, a known limit: it already stands in the committed token file.
- 2026-12-30: The seeded edits were written before the hint first ran on them, and it was not tuned on them. Why: tuned on, they would say nothing about new edits.

## Done

- [x] The hook, its reader and their tests
- [x] Seeded edits: 46 of 59 fixed values named, 1 wrong token, false hints on 5 of 100 ordinary edits (49 of 59 on the first run, with OKLCH and `.css.ts`)
- [x] The fixes of the security review
- [x] The rules from the user test, each shown to fail its test when switched off. Seeded edits now: 45 of 59 named, no wrong token, a false hint on 1 of 100 ordinary edits. The 43 edits of the user test are pinned in `test/fixtures/design-values/user-test.txt`; the rules were made from them, so they say nothing about new edits.

## Next step

In #185 since 2026-12-30, registered by the module `design-system` (#214). Open: which properties a size hint fits (`fix/v0.3-design-hint-quality`), and `hardcoded.gif`.

## Gotchas / don't try again

- JSON.parse keeps the last of a key given twice, where the full reader refuses the file. The hook counts the colons in the text to notice it.
- Measure the package after `npm run build`. `npx tsdown` alone leaves out the licence file, so the size looks smaller.
