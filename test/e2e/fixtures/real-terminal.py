"""Runs a program in a real pseudo-terminal, types keys once it has printed what they answer, and reports as JSON.

Called as: real-terminal.py '{"steps": [["text to wait for", "keys"]], "slow": false}' program argument...
The report has every byte the terminal got; terminal-run.ts lays them out, as it does for the driver on Windows.
"""

import fcntl
import json
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

ROWS, COLUMNS = 50, 100
QUIET_SECONDS, LIMIT_SECONDS = 15, 40
SLOW_BYTES, SLOW_PAUSE = 300, 0.02
# A line of the person's own, which no program may wipe.
BEFORE = "$ a line from before"
ESCAPES = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][A-Z0-9]|\x1b[=>78]")


def start(command):
    """Starts the program with the window's size set before its first line runs."""
    try:
        child, terminal = pty.fork()
    except OSError as error:
        sys.exit(f"No pseudo-terminal here ({error}). A sandbox may refuse it: run this test outside of it.")
    if child == 0:
        fcntl.ioctl(1, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLUMNS, 0, 0))
        os.write(1, f"{BEFORE}\n".encode())
        os.execv(command[0], command)
    return child, terminal


def read(terminal, slow):
    """The next bytes, b"" at the end, or None when the program printed nothing for too long."""
    if not select.select([terminal], [], [], QUIET_SECONDS)[0]:
        return None
    if slow:
        time.sleep(SLOW_PAUSE)
    try:
        return os.read(terminal, SLOW_BYTES if slow else 65536)
    except OSError:
        # Linux reports the end of a pseudo-terminal as an error, macOS as no bytes.
        return b""


def play(terminal, steps, slow, limit):
    """Types each step's keys once its text is there; returns the output, the steps left and why it has to stop."""
    output, seen, left, end = b"", 0, list(steps), time.monotonic() + limit
    while time.monotonic() < end:
        data = read(terminal, slow)
        if not data:
            return output, left, "stalled" if data is None else None
        output += data
        plain = ESCAPES.sub("", output.decode("utf-8", "ignore"))
        if left and left[0][0] in plain[seen:]:
            seen = len(plain)
            os.write(terminal, left.pop(0)[1].encode())
    return output, left, "endless"


def main():
    plan, command = json.loads(sys.argv[1]), sys.argv[2:]
    child, terminal = start(command)
    output, left, stop = play(terminal, plan["steps"], plan["slow"], plan.get("limit", LIMIT_SECONDS))
    if stop:
        os.kill(child, signal.SIGKILL)
        # macOS keeps an ended program until somebody reads its last output or closes the terminal.
        os.close(terminal)
    status = os.waitpid(child, 0)[1]
    report = {
        "code": os.WEXITSTATUS(status) if os.WIFEXITED(status) else None,
        "stalled": stop == "stalled",
        "endless": stop == "endless",
        "unanswered": [step[0] for step in left],
        "before": BEFORE,
        "raw": output.decode("utf-8", "replace"),
    }
    print(json.dumps(report))


if __name__ == "__main__":
    main()
