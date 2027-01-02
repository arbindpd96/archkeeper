# live
# repo
# Hardcoded design values: setup turns the design-system module on. In Claude Code, a person asks for a button in a
# colour typed by hand, Claude writes it, and the hook's hint says that this colour is the token color.brand; Claude
# then passes the name on. Claude Code does not show a hint itself, so the prompt asks for it. The prompt asks for the
# colour as typed, since the module's rule would otherwise make Claude look for a token first, and it does not name the
# token, so the last wait can only match an answer. acceptEdits lets Claude write the file without a prompt.
# Feature memory is left out, since Claude would first ask which feature the session is for. Nobody has recorded this
# yet: check each wait against what Claude Code prints. The frame is taller than the shared one, so that setup's
# plan and its end fit it, with the 4-row warning where ~/.claude/settings.json turns the sandbox on.
# fixture: design-app
Set Height 860
Set TypingSpeed 15ms
Type "npx {{brand.npmName}} setup --yes --preset small --parts=+design-system,-feature-memory"
Enter
Wait+Screen /Extras for later/
Sleep 1s
Type "clear && claude --permission-mode acceptEdits"
Enter
Wait+Screen /for shortcuts/
Type "Write src/button.css: .button with exactly background: #3366ff. Then say in one line what the design hook told you"
Sleep 500ms
Enter
Wait+Screen@120s /color\.brand/
Sleep 5s
