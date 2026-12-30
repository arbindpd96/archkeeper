import { describe, expect, it } from 'vitest';
import { bashDecision } from './hook-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

// Every line here is judged as text; none is run.
describe('guard-bash: a command written over several lines', () => {
  it.each([
    'rm -rf ~; echo $\\\nx',
    'echo $\\\nx; rm -rf ~',
    'rm -rf ~ $\\\nx',
    'rm -rf ~; echo $((1 + $\\\nx))',
    'git push --force; echo $\\\n{x}',
    'rm -rf $\\\nHOME',
    'rm -rf "$\\\nHOME"',
    'rm -rf "$\\\n{HOME}"',
    'echo $\\\n(rm -rf ~)',
    'echo $\\\n\\\n(rm -rf ~)',
    'echo "$\\\n(rm -rf ~)"',
    'echo "a $\\\n\\\n(rm -rf ~) b"',
    'echo "${x:-$\\\n(rm -rf ~)}"',
    'echo $((1 + $\\\n(rm -rf ~)))',
    'echo "$((1 + $\\\n(rm -rf ~) + 2))"',
    'cat <<EOF\n$\\\n(rm -rf ~)\nEOF',
    'bash -c "echo $\\\n(rm -rf ~)"',
    'bash -c \'echo "$\\\n(rm -rf ~)"\'',
    '# note $\\\nrm -rf ~',
  ])('denies %j', (line) => {
    expect(bashDecision(line)).toBe('deny');
  });

  it.each([
    'cat $\\\n{D}/.env',
    'rm -rf "$\\\nDIR"',
    "printf -v x '\\137'; grep '.*' <<< x; grep KEY $\\\n{!x}",
    "grep '.*' notes.md; grep KEY $\\\nX",
  ])('asks: %j', (line) => {
    expect(bashDecision(line)).toBe('ask');
  });

  it.each([
    'echo $\\\nHOME',
    'echo "$\\\n{x} and $\\\n(date)"',
    'echo $((1 + $\\\nx)) $((2 * (3 + 4)))',
    "echo '$\\\n(rm -rf ~)'",
    "cat <<'EOF'\n$\\\n(rm -rf ~)\nEOF",
    'echo "costs 5 $" \\\n  "and more"',
    'npm test \\\n  -- --run x',
  ])('allows %j', (line) => {
    expect(bashDecision(line)).toBe('allow');
  });

  it('reads a line of many joined lines in time', () => {
    const started = processorTime();
    bashDecision(`echo ${'$\\\nx '.repeat(1_500)}`);
    bashDecision(`echo $${'\\\n'.repeat(3_900)}x`);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
