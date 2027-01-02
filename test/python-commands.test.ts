import { describe, expect, it } from 'vitest';
import { named, pyproject } from './command-roots.js';
import { ONE_READING, timesReference } from './time-limit.js';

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

  const groups = (text: string) => ({ 'pyproject.toml': `[dependency-groups]\n${text}`, 'uv.lock': '' });
  it.each<[string, Readonly<Record<string, string>>, string[]]>([
    [
      'a group that uv does not install by itself',
      groups('dev = ["ruff"]\nTest_All = ["pytest"]\n'),
      ['uv run --group test-all pytest', 'uv run ruff check .', 'uv run ruff format .'],
    ],
    [
      'an extra',
      { 'pyproject.toml': '[project.optional-dependencies]\ntest = ["pytest>=8"]\n', 'uv.lock': '' },
      ['uv run --extra test pytest'],
    ],
    [
      'a group that dev includes, in a circle',
      groups('dev = [{include-group = "test"}]\ntest = ["pytest", {include-group = "dev"}]\n'),
      ['uv run pytest'],
    ],
    [
      'default groups of its own',
      groups('dev = ["mypy"]\ntest = ["pytest"]\n[tool.uv]\ndefault-groups = ["test"]\n'),
      ['uv run pytest', 'uv run --group dev mypy .'],
    ],
    [
      'all groups as the default',
      groups('test = ["pytest"]\n[tool.uv]\ndefault-groups = "all"\n'),
      ['uv run pytest'],
    ],
    [
      'the older list of development packages',
      { 'pyproject.toml': '[tool.uv]\ndev-dependencies = ["pytest"]\n' },
      ['uv run pytest'],
    ],
    [
      'black and ruff in groups of their own',
      groups('black = ["black"]\nlint = ["ruff"]\n[tool.ruff.format]\n'),
      ['uv run --group lint ruff check .', 'uv run --group lint ruff format .'],
    ],
    ['a settings file alone', { 'pytest.ini': '', 'uv.lock': '' }, ['uv run pytest']],
    ['a group whose name is no plain word', groups('"x; rm" = ["pytest"]\n'), []],
    [
      'a group with Poetry, which installs it',
      { 'pyproject.toml': '[tool.poetry.group.test.dependencies]\npytest = "*"\n' },
      ['poetry run pytest'],
    ],
  ])('say where uv finds the tool: %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });

  it('are found in linear time', () => {
    const files = { 'pyproject.toml': pyproject(['black']), '.pre-commit-config.yaml': '\n'.repeat(200_000) };
    const times = timesReference(() => {
      expect(named(files)).toEqual(['black .']);
    });
    expect(times).toBeLessThan(ONE_READING);
  });
});
