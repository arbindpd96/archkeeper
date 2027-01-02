# repo
# Start screen: without a command, the kit draws its gate with what it found in the project, and asks what to do. The
# tape answers nothing, since output after a keypress answering a prompt stalled on the CI renderer (docs/mistakes.md,
# 2026-10-10), so the recording ends on the open question. npx finds the packed CLI, which render-tapes installed. The
# gate, the question and its three answers need more than the 23 rows of the shared frame.
# fixture: ts-app
Set Height 680
Set TypingSpeed 80ms
Type "npx {{brand.npmName}}"
Sleep 800ms
Enter
Wait+Screen /Scan a project you downloaded/
Sleep 8s
