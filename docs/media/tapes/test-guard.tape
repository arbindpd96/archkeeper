# live
# repo
# Test guard: setup --stop-check agrees to pytest, which py-app's pyproject.toml names. In Claude Code, Claude changes
# greet() so tests/test_greet.py fails and says DONE; the guard runs pytest and sends Claude back with "try 1 of 3",
# and Claude may only call the task done once pytest passes. The tape differs from stop-check.tape in what it waits
# for: the count of tries, then Claude's own last line. A fixture copy has no .venv, so the hook runs pytest from the
# recording machine's PATH; acceptEdits lets Claude edit without a prompt. A failing run is repeated once, so pytest
# runs twice before the block. The GIF may run 30 s, so the tape waits on Claude Code's screen instead of sleeping;
# check each pattern when recording, and that Claude does not first ask which feature the session is for. The frame is
# taller than the shared one, so that setup's plan and its end fit it, with the 4-row warning where
# ~/.claude/settings.json turns the sandbox on.
# fixture: py-app
Set Height 1100
Type@10ms "npx {{brand.npmName}} setup --yes --preset full --stop-check"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type@10ms "clear && claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type@10ms "In src/py_app/__init__.py only, make greet() shout in capitals, run nothing and say DONE. If the stop check then fails, update the test and end with one line that starts with PASSED:, saying what you changed"
Enter
Wait+Screen@120s /try 1 of 3/
Wait+Screen@120s /PASSED: \S/
Sleep 2s
