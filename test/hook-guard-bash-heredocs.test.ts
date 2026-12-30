import { describe, expect, it } from 'vitest';
import { bashContext, bashDecision } from './hook-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

// Every line here is judged as text; none is run.
describe('guard-bash: where a here-document ends', () => {
  it.each([
    'cat <<EOF\nx\\\nEOF\n# $(rm -rf ~)\nEOF',
    "cat <<EOF\nx\\\nEOF\necho '$(rm -rf ~)'\nEOF",
    'cat <<EOF\nx\\\\\\\nEOF\n# `rm -rf ~`\nEOF',
    'cat <<EOF\nx\\\ny\\\nEOF\n# $(rm -rf ~)\nEOF',
    'cat <<-EOF\n\tx\\\n\tEOF\n\t# $(rm -rf ~)\n\tEOF',
    'cat <<EOF\nx\\\\\nEOF\nrm -rf ~',
    'cat <<EOF\nE\\\nOF\nrm -rf ~\nEOF',
    'cat <<EOF\n\\\nEOF\nrm -rf ~\nEOF',
    "cat <<'EOF'\nx\\\nEOF\nrm -rf ~",
    'rm -rf ~; cat <<EOF\nx\\\nEOF',
    'rm -rf ~; cat <<EOF\nE\\\nOF',
    'cat <<EOF\n$(rm -rf ~)',
  ])('denies %j', (line) => {
    expect(bashDecision(line)).toBe('deny');
  });

  it.each([
    'cat <<EOF\nE\\\nOF\n# $(rm -rf ~)\nEOF',
    'cat <<EOF\nE\\\nOF',
    'cat <<EOF\nx\\\nEOF',
    'cat <<EOF\nx',
  ])('asks: %j', (line) => {
    expect(bashDecision(line)).toBe('ask');
  });

  it.each([
    'cat <<EOF\nx\n\nEOF\n# $(rm -rf ~)',
    'cat <<EOF\nx\\\nEOF\nrm -rf ~\nEOF',
    'cat <<EOF\nEOF',
    'cat <<EOF > run.sh\ndocker run \\\n  --rm \\\n  image\nEOF\nnpm test',
    "cat <<'EOF' > run.sh\ndocker run \\\n  --rm \\\n  image\nEOF\nnpm test",
    'cat <<A <<-B\none\\\nA\nA\n\ttwo\n\tB\necho done',
  ])('allows %j', (line) => {
    expect(bashDecision(line)).toBe('allow');
  });

  it('reads long here-documents in time', () => {
    const started = processorTime();
    bashDecision(`cat <<EOF\n${'x\\\n'.repeat(2_600)}EOF\nEOF`);
    bashDecision(`cat <<EOF\n${'\\'.repeat(7_900)}\nEOF`);
    bashDecision(`cat ${'<<E '.repeat(1_000)}\n${'\\\nE\n'.repeat(900)}`);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});

describe('guard-bash: names that only look like settings of a check', () => {
  const options = bashContext({ checkCommands: ['pytest'] });

  it.each(['echo PYTHON; pytest', 'echo PYTORCH_HOME; pytest'])('allows %j', (line) => {
    expect(bashDecision(line, options)).toBe('allow');
  });
});
