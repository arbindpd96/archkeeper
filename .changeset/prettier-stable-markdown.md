---
'archkeeper': minor
---

Write every Markdown file the way Prettier leaves it with its default options, so running `prettier --write .` in a project no longer reshapes the kit's blocks into what would read as your edits. Each managed block in `CLAUDE.md` and `AGENTS.md` now has a blank line after its begin marker and before its end marker, and the Commands table in `AGENTS.md` and the Layout table in `docs/architecture.md` are padded as Prettier aligns them. The map's Layout leaves out a folder whose name holds a character from U+1100 on, such as a CJK character or an emoji, since Prettier counts those as two columns; `/update-map` can still add it. A lock that a formatter reformatted, or that an autocrlf checkout changed, now counts as unchanged, so it is never rewritten for its layout alone. Prettier options that rewrap prose, such as `proseWrap: "always"`, still reshape the blocks.
