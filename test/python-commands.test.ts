import { describe, expect, it } from 'vitest';
import { named, pyproject } from './command-roots.js';
import { processorTime, timeLimit } from './time-limit.js';

describe('the commands of Python', () => {
  const BLACK = ['black', 'ruff', 'pytest'];
  const HOOK = 'repos:\n  - repo: x\n    hooks:\n      - id: ruff-format\n';
  it.each<[string, Readonly<Record<string, string>>, string[]]>([
    [
      'black without a word on ruff',
      { 'pyproject.toml': pyproject(BLACK) },
      ['pytest', 'ruff check .', 'black .'],
    ],
    [
      'a table for the format of ruff',
      { 'pyproject.toml': pyproject(BLACK, '[tool.ruff.format]\n'), 'uv.lock': '' },
      ['uv run pytest', 'uv run ruff check .', 'uv run ruff format .'],
    ],
    [
      'a ruff.toml with a format',
      { 'pyproject.toml': pyproject(BLACK), 'ruff.toml': '[format]\n' },
      ['pytest', 'ruff check .', 'ruff format .'],
    ],
    [
      'a commit hook of ruff',
      { 'pyproject.toml': pyproject(['black']), '.pre-commit-config.yaml': HOOK },
      ['ruff format .'],
    ],
    [
      'a commit hook of black for pages',
      { 'pyproject.toml': pyproject(['black']), '.pre-commit-config.yaml': '- id: blacken-docs\n' },
      ['black .'],
    ],
    [
      'a build system with uv',
      { 'pyproject.toml': pyproject(['pytest'], '[build-system]\n'), 'uv.lock': '' },
      ['uv build', 'uv run pytest'],
    ],
    [
      'a build system with Poetry',
      { 'pyproject.toml': '[build-system]\n', 'poetry.lock': '' },
      ['poetry build'],
    ],
    ['a build system alone', { 'pyproject.toml': '[build-system]\n' }, []],
    [
      'a root that holds no code of its own',
      {
        'pyproject.toml': '[build-system]\n[tool.hatch.build.targets.wheel]\nbypass-selection = true\n',
        'uv.lock': '',
      },
      [],
    ],
    [
      'a Makefile that builds',
      { 'pyproject.toml': '[build-system]\n', 'uv.lock': '', Makefile: 'build:\n\tx\n' },
      ['make build'],
    ],
  ])('follow %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });

  it('are found in linear time', () => {
    const files = { 'pyproject.toml': pyproject(['black']), '.pre-commit-config.yaml': '\n'.repeat(200_000) };
    const started = processorTime();
    expect(named(files)).toEqual(['black .']);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
