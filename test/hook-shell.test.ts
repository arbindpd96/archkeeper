import { describe, expect, it } from 'vitest';
import { decodeEscapes } from '../src/hooks/runtime/shell/ansi-c-quote.js';
import { expandBraces } from '../src/hooks/runtime/shell/braces.js';
import { parseCommands } from '../src/hooks/runtime/shell/commands.js';
import { ShellSyntaxError } from '../src/hooks/runtime/shell/syntax.js';

const programs = (source: string): string[][] =>
  parseCommands(source).map((command) => [command.program, ...command.args]);

describe('the shell parser guard-bash judges with', () => {
  it('splits chains and pipelines into simple commands', () => {
    expect(programs('ls -la && git status; echo "a b" | wc -l')).toEqual([
      ['ls', '-la'],
      ['git', 'status'],
      ['echo', 'a b'],
      ['wc', '-l'],
    ]);
  });

  it('unwraps runners and parses the code they run', () => {
    const [outer, inner] = parseCommands('sudo env X=1 bash -c "rm -rf ~"');
    expect(outer).toMatchObject({ program: 'bash', wrappers: ['sudo', 'env'], assignments: ['X=1'] });
    expect(inner).toMatchObject({ program: 'rm', args: ['-rf', '~'], wrappers: ['sudo', 'env'] });
  });

  it('parses the commands substitutions run, as subs of their command', () => {
    const echo = parseCommands('echo "$(id -u)" `whoami`').find((command) => command.program === 'echo');
    expect(echo?.subs.map((sub) => sub.program)).toEqual(['id', 'whoami']);
  });

  it('puts each command of a pipeline at its stage', () => {
    const stages = parseCommands('a | b | c').map((command) => command.pipes[0]?.stage);
    expect(stages).toEqual([0, 1, 2]);
  });

  it.each([
    ['for f do cat a; ls b; done', [['f'], ['cat', 'a'], ['ls', 'b']]],
    ['for f \\\n do cat a; done', [['f'], ['cat', 'a']]],
    [
      'for a b do cat c; done',
      [
        ['a', 'b'],
        ['cat', 'c'],
      ],
    ],
    ['for in do cat a; done', [['in'], ['cat', 'a']]],
    ['select f do cat a; done', [['f'], ['cat', 'a']]],
    ['for f do for g do cat a; done; done', [['f'], ['g'], ['cat', 'a']]],
    [
      'for f in do a; do cat b; done',
      [
        ['f', 'in', 'do', 'a'],
        ['cat', 'b'],
      ],
    ],
    ['for f do echo do a; done', [['f'], ['echo', 'do', 'a']]],
    ['for f; do echo do a; done', [['f'], ['echo', 'do', 'a']]],
    ['while true; do echo do a; done', [['true'], ['echo', 'do', 'a']]],
    [
      'if [[ a ]] then cat b; fi',
      [
        ['[[', 'a', ']]'],
        ['cat', 'b'],
      ],
    ],
    [
      'if [[ a && b ]] then cat c; fi',
      [
        ['[[', 'a'],
        ['b', ']]'],
        ['cat', 'c'],
      ],
    ],
    [
      'while [[ a ]] do cat b; done',
      [
        ['[[', 'a', ']]'],
        ['cat', 'b'],
      ],
    ],
    ['until [[ $(a) ]] do cat b; done', [['a'], ['[[', '$(a)', ']]'], ['cat', 'b']]],
    ['repeat 3 do cat a; done', [[''], ['cat', 'a']]],
    ['repeat 3 { cat a; }', [[''], ['cat', 'a']]],
    ['coproc x { cat a; }', [['x'], ['cat', 'a']]],
    ['coproc x while true; do cat a; done', [['x'], ['true'], ['cat', 'a']]],
    ['coproc cat do a', [['cat', 'do', 'a']]],
    [
      '[[ a ]]; cat ]] do a',
      [
        ['[[', 'a', ']]'],
        ['cat', ']]', 'do', 'a'],
      ],
    ],
    ['case a in [[) cat ]] do a;; esac', [['cat', ']]', 'do', 'a']]],
    ['echo repeat 3 do a', [['echo', 'repeat', '3', 'do', 'a']]],
  ])('reads the body behind a head: %j', (source, expected) => {
    expect(programs(source)).toEqual(expected);
  });

  it('keeps a loop without a list out of the pipeline in its body', () => {
    const stages = parseCommands('for f do a | b; done').map(({ pipes: [pipe] }) => pipe);
    expect(stages.map((pipe) => pipe?.stage)).toEqual([0, 0, 1]);
    expect(stages[0]?.pipeline).not.toBe(stages[1]?.pipeline);
  });

  it('reads arithmetic and array assignments as words (#31)', () => {
    expect(programs('echo $((1 << 2)); arr=(rm -rf ~)')).toEqual([['echo', '$((1 << 2))'], ['']]);
  });

  it.each(['echo "unterminated', "echo 'x", 'cat <<EOF', 'echo $(( 1 + 2', 'ls *(e:x:)'])(
    'refuses %j, which every shell may not read alike',
    (source) => {
      expect(() => parseCommands(source)).toThrow(ShellSyntaxError);
    },
  );

  it('expands unquoted braces and sequences', () => {
    expect(expandBraces('a{b,c}d{1..3}', [1, 3, 5, 7, 12])).toEqual([
      'abd1',
      'abd2',
      'abd3',
      'acd1',
      'acd2',
      'acd3',
    ]);
  });

  it('decodes the escapes printf and echo -e print', () => {
    expect(decodeEscapes('\\162m \\x2drf \\u007e')).toBe('rm -rf ~');
  });
});
