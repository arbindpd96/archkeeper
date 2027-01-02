---
'archkeeper': minor
---

guard-bash asks less often about harmless commands. A download that fixed Python code only reads and prints passes, such as `curl … | python3 -c "import json,sys; print(json.load(sys.stdin)['name'])"`. A program in a folder that a variable names, such as `"$DIR/merge.py" 103`, is judged by its written-out name, so its numbers are no longer taken for a file mode. And a plain value that the same command gives a variable or a loop is now read as if written out: `D=/tmp/work; $D/run.sh` passes, and `D=~; rm -rf $D` is denied.
