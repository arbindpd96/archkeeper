import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { gifBytes, REPO_ROOT, runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const FEATURE_TAPE = '# fixture: ts-app\nType "hello"\n';
const HERO_TAPE = '# hero\n# fixture: ts-app\nType "hello"\n';
const LIVE_TAPE = '# live\n# fixture: ts-app\nType "hello"\n';

interface Project {
  tapes?: Record<string, string>;
  modules?: Record<string, unknown>;
  readme?: string;
  /** The command registry as JS source; an empty one when left out, so no test depends on the repository's own. */
  commands?: string;
  /** Pages under docs/, by their path from the README. */
  pages?: Record<string, string>;
}

function checkDemos(gifs: Record<string, Buffer>, project: Project = {}): RunResult {
  const root = tempDir();
  const { tapes = {}, modules = {}, readme = '# Project\n', commands = registry(), pages = {} } = project;
  writeFiles(root, Object.fromEntries(Object.entries(tapes).map(([name, text]) => [`tapes/${name}`, text])));
  writeFiles(root, { 'README.md': readme, ...pages });
  for (const [id, manifest] of Object.entries(modules)) {
    writeFiles(root, { [`modules/${id}/module.json`]: JSON.stringify(manifest) });
  }
  mkdirSync(path.join(root, 'media'), { recursive: true });
  for (const [name, bytes] of Object.entries(gifs)) writeFileSync(path.join(root, 'media', name), bytes);
  writeFiles(root, { 'commands.mjs': commands });
  const args = ['--tapes', path.join(root, 'tapes'), '--modules', path.join(root, 'modules')];
  args.push('--commands', path.join(root, 'commands.mjs'));
  return runScript('scripts/check-demos.mjs', {
    args: [path.join(root, 'media'), ...args, '--readme', path.join(root, 'README.md')],
    cwd: REPO_ROOT,
  });
}

function registry(...commands: unknown[]): string {
  return `export const COMMANDS = ${JSON.stringify(commands)};\n`;
}

describe('check-demos', () => {
  it('passes a feature GIF within 2 MB and 20 s and reports its size and duration', () => {
    const result = checkDemos(
      { 'init.gif': gifBytes([1000, 950]) },
      { tapes: { 'init.tape': FEATURE_TAPE } },
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('| init | feature | 0.00 MB | 19.5 s |');
  });

  it('fails a feature GIF that runs over 20 s', () => {
    const result = checkDemos(
      { 'init.gif': gifBytes([1000, 1100]) },
      { tapes: { 'init.tape': FEATURE_TAPE } },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('init.gif runs 21.0 s, over the 20 s feature cap.');
  });

  it('gives a tape marked # hero 30 s', () => {
    expect(checkDemos({ 'init.gif': gifBytes([3000]) }, { tapes: { 'init.tape': HERO_TAPE } }).status).toBe(
      0,
    );
    const result = checkDemos({ 'init.gif': gifBytes([3000, 100]) }, { tapes: { 'init.tape': HERO_TAPE } });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('init.gif runs 31.0 s, over the 30 s hero cap.');
  });

  it('gives a tape marked # live 30 s, since its GIF also records the wait for Claude', () => {
    const passed = checkDemos({ 'why.gif': gifBytes([3000]) }, { tapes: { 'why.tape': LIVE_TAPE } });
    expect(passed.status).toBe(0);
    expect(passed.stdout).toContain('| why | live | 0.00 MB | 30.0 s |');
    const result = checkDemos({ 'why.gif': gifBytes([3000, 100]) }, { tapes: { 'why.tape': LIVE_TAPE } });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('why.gif runs 31.0 s, over the 30 s live cap.');
  });

  it('fails a GIF over 2 MB', () => {
    const result = checkDemos(
      { 'init.gif': gifBytes([100], 2_000_000) },
      { tapes: { 'init.tape': FEATURE_TAPE } },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/init\.gif is \d+ bytes, over 2000000\./);
  });

  it('fails a GIF that no tape renders', () => {
    const result = checkDemos({ 'orphan.gif': gifBytes([100]) });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('orphan.gif has no tape');
  });

  it.each([
    ['a file that is not a GIF', Buffer.from('PNG...')],
    ['a GIF cut off before its trailer', gifBytes([100]).subarray(0, 30)],
  ])('fails %s', (_name, bytes) => {
    const result = checkDemos({ 'init.gif': bytes }, { tapes: { 'init.tape': FEATURE_TAPE } });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('init.gif is not a valid GIF');
  });

  it('passes when there are no GIFs yet', () => {
    const root = tempDir();
    writeFiles(root, { 'commands.mjs': registry() });
    const args = [path.join(root, 'missing'), '--modules', path.join(root, 'modules')];
    args.push('--commands', path.join(root, 'commands.mjs'));
    const result = runScript('scripts/check-demos.mjs', { args });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('no GIFs');
  });

  it('rejects more than one GIF folder with usage', () => {
    const result = runScript('scripts/check-demos.mjs', { args: ['a', 'b'] });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Usage: node scripts/check-demos.mjs');
  });
});

describe('check-demos module declarations', () => {
  const demo = { tape: 'init', section: 'Quick start' };
  const README = '# Project\n\n## Quick start\n\n![init](docs/media/init.gif)\n\n## Other\n';
  const complete: Project = {
    tapes: { 'init.tape': FEATURE_TAPE },
    modules: { base: { id: 'base', demo }, safety: { id: 'safety', internal: true } },
    readme: README,
  };

  it('passes internal modules and a demo with its tape, GIF and README section', () => {
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, complete);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each<[string, Project, string]>([
    [
      'neither demo nor internal',
      { modules: { base: { id: 'base' } } },
      'module base declares neither demo nor internal',
    ],
    [
      'both demo and internal',
      { modules: { base: { id: 'base', demo, internal: true } } },
      'declares both demo and',
    ],
    [
      'a demo without its fields',
      { modules: { base: { id: 'base', demo: 'init' } } },
      'demo needs a tape and a README',
    ],
    ['a demo with no tape', { ...complete, tapes: {} }, 'module base demo "init" has no tape at'],
    [
      'a demo with no README heading',
      { ...complete, readme: '# Project\n' },
      'needs a "Quick start" heading',
    ],
    [
      'a README section that does not show the GIF',
      { ...complete, readme: '## Quick start\n\nRun it.\n\n## Other\n\n![init](docs/media/init.gif)\n' },
      'no "Quick start" section shows init.gif',
    ],
  ])('fails a module with %s', (_name, project, message) => {
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, project);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
  });

  const page = '# Guide\n\n## Quick start\n\n![init](media/init.gif)\n';

  it.each([
    ['a Markdown link', '[Start](docs/start.md)'],
    ['a link with an anchor', '[Start](docs/start.md#quick-start)'],
    ['an HTML link', '<a href="docs/start.md">Start</a>'],
  ])('accepts a demo on a docs page that the README reaches by %s', (_name, link) => {
    const project = { ...complete, readme: `# Project\n\n${link}\n`, pages: { 'docs/start.md': page } };
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, project);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    ['that the README does not link to', '# Project\n', { 'docs/start.md': page }],
    ['that does not exist', '[Start](docs/start.md)\n', {}],
    ['outside docs/', '[Start](docs/../start.md)\n', { 'start.md': page }],
  ])('does not accept a demo on a page %s', (_name, readme, pages) => {
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, { ...complete, readme, pages });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('needs a "Quick start" heading');
  });

  it('ignores # lines inside fenced code blocks when it finds the README section', () => {
    const readme =
      '# Project\n\n```bash\n# Quick start\n```\n\n## Quick start\n\n```bash\n# install it\nnpx kit\n```\n\n' +
      '![init](docs/media/init.gif)\n\n## Other\n';
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, { ...complete, readme });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('fails a demo whose GIF is not committed', () => {
    const result = checkDemos({}, complete);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('has no GIF at');
  });

  it('fails a manifest that is not valid JSON', () => {
    const root = tempDir();
    writeFiles(root, { 'modules/base/module.json': '{' });
    const args = [path.join(root, 'media'), '--modules', path.join(root, 'modules')];
    const result = runScript('scripts/check-demos.mjs', { args });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is not valid JSON');
  });

  it("passes this repository's modules, which are internal until their milestone ships a demo", () => {
    const result = runScript('scripts/check-demos.mjs', { cwd: REPO_ROOT });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});

describe('check-demos command registry (#26)', () => {
  const demo = { tape: 'init', section: 'Quick start' };
  const README = '# Project\n\n## Quick start\n\n![init](docs/media/init.gif)\n';
  const complete: Project = {
    tapes: { 'init.tape': FEATURE_TAPE },
    readme: README,
    commands: registry({ name: 'init', demo }, { name: 'doctor', internal: true }),
  };

  it('passes internal commands and a command whose demo has its tape, GIF and README section', () => {
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, complete);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each<[string, Project, string]>([
    [
      'neither demo nor internal',
      { commands: registry({ name: 'init' }) },
      'command init declares neither demo nor internal: true; a user-facing command needs a demo.',
    ],
    ['both', { commands: registry({ name: 'init', demo, internal: true }) }, 'declares both demo and'],
    ['a demo with no tape', { ...complete, tapes: {} }, 'command init demo "init" has no tape at'],
    [
      'a demo with no README heading',
      { ...complete, readme: '# Project\n' },
      'needs a "Quick start" heading',
    ],
    ['no list', { commands: 'export const COMMANDS = { init: {} };\n' }, 'exports no COMMANDS list'],
  ])('fails a registry with %s', (_name, project, message) => {
    const result = checkDemos({ 'init.gif': gifBytes([100]) }, project);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
  });

  it('fails when the registry does not load', () => {
    const result = checkDemos({}, { commands: 'export const COMMANDS = ;\n' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot load the command registry');
  });

  it('holds the CLI registry itself to the rule: every command is a demo or internal', () => {
    const result = runScript('scripts/check-demos.mjs', { cwd: REPO_ROOT });
    expect(result.status).toBe(0);
  });
});
