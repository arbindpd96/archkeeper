# ADR-0026: The guard reads values written out in the same command

- Status: accepted
- Date: 2027-01-02
- Deciders: arbindpd96 (owner)
- Supersedes: the sentence on loop and variable values in [ADR-0023](0023-permission-presets-and-guard-prompts.md), section 6. The rest of ADR-0023 stands.

## Context

ADR-0023 kept guard-bash's questions about every value that comes from a variable or a loop, even where the value stands in the same command. Reading such values had cost 2.6 kB and saved 3 questions. That count was made on this project's own commands, whose agents are told to write values out.

A new count shows other habits. On 2027-01-02 we drew 2,000 commands that Claude Code ran in 16 public projects, by a rule written before the draw, and judged them as text.

| Of 2,000 commands                                              | Commands |
| -------------------------------------------------------------- | -------: |
| Stopped by the guard of 0.3.2                                  |      123 |
| … without need, as one reader sorted them                      |      104 |
| … of those, because of a value written out in the same command |       64 |

An agent often names a scratch folder first, such as `S=/tmp/work`, and then runs `$S/run.sh` or lists `$S`. A question there protects nothing, and many such questions teach people to say yes without reading.

## Decision

guard-bash reads a value that is written out in the same command.

1. **Which names.** One that surely has the value it shows:
   - It is set once, in a statement of its own at the top level, before every use. The statement is not in a pipe, not in the background, and not behind `||`, nor behind `&&` after anything but assignments. A loop's name has the loop's words inside the loop.
   - The command names it nowhere else, here-documents and nested text included, except as a plain `$NAME` or `${NAME}`.
   - Each value is one plain word, without blanks or wildcards. It may hold another known name. `$HOME` is known where its path is one plain word, and so is a `~` at the start of a value, as the home folder only.
   - The shell does not set the name itself, as it does `PWD`, nor tie it to another, as zsh does `path`.
   - All of this holds for the command with the values written in, too.
2. **What it does with them.** The whole command is judged twice, and the stricter answer counts: as it stands, where such a name counts as quoted, since it cannot become several words; and with the values written into the text, once for each combination. So a command whose names are all known gets no milder answer than the same command typed out. After `D=~`, `rm -rf $D` is denied.
3. **What stays a question.** Any other name. So does every name in a command that could change one unseen, such as through `eval`, `source`, `trap`, `alias`, `IFS`, a name that stands for another, or a program whose own name is not known. `"$@"`, arrays, `"${!x}"` and zsh's `"${=x}"` stay as they are.
4. **What still has to be written in place.** The target of a recursive delete, a push target, a file mode, every word of a `gh api` call but its address, shell code that holds a name (`bash -c "ls $X"`), and other code that is nothing but a name. These do the most harm.
5. **Room.** guard-bash's limit goes from 120,000 to 125,000 bytes ([ADR-0017's note](0017-lightness-budgets.md#notes)).

## Consequences

- Fewer questions where a command names its own folder or tool, and more refusals where a value makes it dangerous.
- The advice stays: a value written in place is always judged exactly.
- The guard judges some commands several times. The work has a cap, and a command that passes it is judged as before.
- The 2,000 commands shaped this change, so they cannot measure it. A second list, drawn by the same rule and not read before the count, does.

## Alternatives considered

- **Keep asking, and only advise agents to write values out.** Our own agents do; the count shows that others don't.
- **Replace each name by its value and judge only that.** The command as it stands has to count as well, since point 4 rests on it.
- **Only count such a name as quoted.** That saves the same questions, but a value that makes the command dangerous would stay unseen.
- **Take every assignment in the command as its value.** That saves more questions, but the shell may never run the assignment, or something else may change the name.
- **A longer limit than 8,000 characters for a command.** ADR-0023's reason stands: a hostile line could take seconds.
