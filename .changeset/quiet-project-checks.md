---
'archkeeper': patch
---

Your own `eslint .` and `prettier --check .` no longer report the kit's files after `init` and `update`. Each hook now turns ESLint off for itself, and where you use Prettier, a marked block in `.prettierignore` leaves out `.archkeeper/` and the kit's hook folder; `uninstall` takes it out again. This holds for Prettier options that leave the kit's Markdown and `settings.json` as written. If your ESLint rules read types, the Next steps name one line to add to your config.
