---
'archkeeper': minor
---

`init --agents` with codex or gemini also writes each kit skill to `.agents/skills/<name>/SKILL.md`, where Codex and Gemini CLI look for skills, with the same bytes as the one in `.claude/skills/`. The modules with skills have a new option for it, `sharedSkills`. A skill of yours at one of those paths is never overwritten: the kit's version goes to a sidecar beside it. When `--agents` drops both, the next `update` removes the copies you did not change; where a link makes `.agents/skills` and `.claude/skills` one folder, it keeps them, so Claude Code never loses its skills.
