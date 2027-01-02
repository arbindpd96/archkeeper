import { describe, expect, it } from 'vitest';
import type { Payload } from '../src/hooks/runtime/io.js';
import { listState } from '../src/hooks/runtime/state.js';
import { project, ran } from './hook-turn-helpers.js';

/** Whether the hook notes that the session wrote after this call of a tool. */
function isWriting(command: string, more: Payload = {}): boolean {
  const dir = project();
  ran(dir, command, more);
  return listState(dir, 'wrote', /./).length > 0;
}

describe('a shell command that starts another one', () => {
  it.each([
    'cd src && find . ! -type d | sort && find . -type f -size -200k -exec tail -n +1 -v {} +',
    'find . -type f -exec grep -n "" {} + | head -c 28000',
    String.raw`find . -name "*.ts" -exec wc -l {} \; -execdir cat {} \;`,
    'find . -name "*.ts" -print0 | xargs -0 -n 20 grep -n total',
    'git ls-files | xargs -I {} head -5 {}',
    'for f in src/*.ts; do echo "== $f"; cat "$f"; done | head -80',
    'for f in src/*.ts\ndo\n  echo "== $f"\n  cat "$f"\ndone',
    'for f in src/*.ts; do\n  cat "$f"\ndone',
  ])('is no writing when that one plainly reads: %s', (command) => {
    expect(isWriting(command)).toBe(false);
  });

  it.each([
    'find . -name "*.ts" -exec cat {} + -delete',
    String.raw`find . -name "*.ts" -exec cat {} \; -exec rm {} \;`,
    `find . -name "*.ts" -exec sh -c 'cat "$1" | tee copy' _ {} +`,
    String.raw`find . -name "*.ts" -ok cat {} \;`,
    'find . -name "*.ts" -exec cat {} + -fprint list.txt',
    'find . -name "*.ts" -fls list.txt',
    'git ls-files | xargs rm',
    'git ls-files | xargs -I {} sh -c "touch {}"',
    'git ls-files | xargs sed -i s/a/b/',
    'for f in src/*.ts; do touch "$f"; done',
    'for f in src/*.ts\ndo\n  rm "$f"\ndone',
    'for f in src/*.ts; do\n  touch "$f"\ndone',
    'for f in $(touch src/new.ts); do cat "$f"; done',
    'for f in src/*.ts; do cat "$f"; done > src/all.ts',
  ])('is writing when that one may write: %s', (command) => {
    expect(isWriting(command)).toBe(true);
  });
});

describe('a look-up', () => {
  it.each([
    'cut -d: -f1 src/total.ts; diff src/total.ts src/cart.ts || true',
    'git grep -n Read-Only -- src',
  ])('is no writing: %s', (command) => {
    expect(isWriting(command)).toBe(false);
  });

  it.each([
    'diff --output=src/part.ts src/total.ts src/cart.ts',
    'git grep -Ovi total',
    'git grep --open-files-in-pager=vi total',
  ])('may write with an option: %s', (command) => {
    expect(isWriting(command)).toBe(true);
  });

  it.each([
    `awk 'BEGIN {\n  system("touch src/new.ts")\n}'`,
    `awk '{\n  print $1 | "sh"\n}' list.txt`,
    `awk 'BEGIN {\n  "touch src/new.ts" | getline\n}'`,
    `awk '{\r  system($1)\r}' list.txt`,
    `sort 'a\nb.txt' -o src/total.ts`,
    `tree 'a\nb' -o src/tree.txt`,
  ])('is none where a line break in a quoted word comes before what writes: %j', (command) => {
    expect(isWriting(command)).toBe(true);
  });

  it('may hold such a word and still only read', () => {
    expect(isWriting(`awk '{\n  print $1\n}' list.txt`)).toBe(false);
  });

  it.each(['search_replace', 'searchReplace', 'find-replace', 'read_write_file'])(
    'is not what the MCP tool %s does, whose name has a second verb',
    (name) => {
      expect(isWriting('', { tool_name: `mcp__files__${name}`, tool_input: {} })).toBe(true);
    },
  );

  // Claude Code names the kind of subagent in each call of its tools. These two have no tool to edit with.
  it.each([
    ['Explore', false],
    ['Plan', false],
    ['general-purpose', true],
    ['my-Explore', true],
  ])('of the subagent %s: writing is %s, however it is written', (agent_type, expected) => {
    expect(isWriting('wc -c $(find . -type f) | tail -1', { agent_id: 'a1', agent_type })).toBe(expected);
  });

  // A project can have an agent of its own with one of these names, and give it tools to edit.
  it.each(['Explore', 'Plan'])('is no edit, which counts from a subagent named %s too', (agent_type) => {
    const agent = { agent_id: 'a1', agent_type };
    const edit = { tool_name: 'Edit', tool_input: { file_path: 'src/total.ts' } };
    expect(isWriting('', { ...agent, ...edit })).toBe(true);
    expect(isWriting('', { ...agent, tool_name: 'mcp__files__move_file', tool_input: {} })).toBe(true);
  });
});
