import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { audited, auditIn } from './doctor-audit-helpers.js';

describe('MEM-33, a term that has ended', () => {
  it.each([
    'Do not touch billing until 2026-03-01.',
    'The code freeze lasts until March 3, 2026.',
    'Use the old API until the end of March 2026.',
    'Migration deadline: 2026-11.',
    'Keep the shim till 3rd Mar 2026.',
  ])('reports %s', (text) => {
    expect(audited({ 'CLAUDE.md': `# App\n\n${text}\n` })).toEqual(['MEM-33 info CLAUDE.md:3']);
  });

  it.each([
    'Do not touch billing until 2026-12-29.',
    'The freeze lasts until December 2026.',
    'Node 18 was supported until 2025-04-30.',
    'Rows until 2024-01-01 have no tenant.',
    'The test card expires on 2025-01-01 so that the declined path is covered.',
    'The seed user has a trial that expires 2024-03-01.',
    'The report covers invoices due by 2024-12-31.',
    'Until 2025-06-01 we deployed by hand; now CI does it.',
    '| Version | Support |\n| --- | --- |\n| 1.x | until 2025-12-31 |',
    'The old API was\nsupported until 2025-04-30.',
    'Released on 2024-05-01.',
    '---\nnote: until 2024-01-01\n---',
    'Wait until 2024-01-01T00:00 in the test.',
    '`until 2024-13` is no date, and neither is until 20240101.',
  ])('says nothing of %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual([]);
  });

  it('gives the line of the date in a paragraph of several lines', () => {
    const text = '# App\n\nThe billing code is frozen,\nand stays so until 2026-03-01\nfor everyone.\n';
    expect(audited({ 'CLAUDE.md': text })).toEqual(['MEM-33 info CLAUDE.md:4']);
  });

  it('leaves code, comments and imported documents alone', () => {
    const term = 'Frozen until 2026-03-01.';
    const text = `@log.md\n\n<!--\n${term}\n-->\n\n\`\`\`\n${term}\n\`\`\`\n`;
    expect(audited({ 'CLAUDE.md': text, 'log.md': `${term}\n` })).toEqual([]);
  });
});

describe('MEM-36, a rule that nothing enforces', () => {
  const settings = '.claude/settings.json';

  it.each([
    ['Never read the .env file.', 'reading .env files'],
    ["Don't force-push to main.", 'a force push'],
    ['You must not run `rm -rf`.', 'rm -rf'],
    ['Do not commit with --no-verify.', '--no-verify'],
    ['- **NEVER** read or print `.env` files.', 'reading .env files'],
    ['Never print the values of any .env file.', 'reading .env files'],
    ['Never run `git push --force`.', 'a force push'],
    ['Please do not skip the hooks with `--no-verify`.', '--no-verify'],
    ['Never force-push, run `rm -rf` or use `--no-verify`.', 'a force push, rm -rf, --no-verify'],
  ])('reports %s', (text, name) => {
    const [finding, more] = auditIn({ 'CLAUDE.md': `# App\n${text}\n` });
    expect(finding).toMatchObject({ id: 'MEM-36', severity: 'info', file: 'CLAUDE.md', line: 2 });
    expect(finding?.problem).toContain(name);
    expect(more).toBeUndefined();
  });

  it.each([
    'Never commit the .env file.',
    'Never force-push without asking.',
    'Do not edit a.ts. Read the .env file.',
    'Read the .env file first.',
    'Never read `process.env` directly; use `src/config.ts`.',
    "Don't access process.env outside config.ts.",
    'Do not read import.meta.env in components.',
    'Do not read `.env` in components.',
    "If you don't have an API key, open .env and add one.",
    "If you don't read .env, the server has no key.",
    'The tests do not read .env files.',
    "Don't forget to read .env.example first.",
    'Do not print values from .env.example in logs.',
    'Never open a pull request that contains .env files.',
    "Don't worry about force push on your own branch.",
    'Never push with --force-with-lease=main.',
    'Never delete a folder by hand, as `rm -rf dist` is in the clean script.',
    'Never force-push\nunless a maintainer asks for it.',
  ])('says nothing of %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n`, 'src/config.ts': '' })).toEqual([]);
  });

  it('gives a deny rule to add for each thing that is forbidden', () => {
    const [finding] = auditIn({ 'CLAUDE.md': 'Never read .env files.\n\nNever run `rm -rf`.\n' });
    expect(finding?.fix).toContain('add "Read(**/.env)", "Bash(rm -rf:*)" to permissions.deny');
  });

  it.each([
    ['a deny rule', '{"permissions":{"deny":["Read(.env)"]}}'],
    ['a hook', '{"hooks":{"PreToolUse":[{"hooks":[]}]}}'],
    ['a sandbox', '{"sandbox":{"enabled":true}}'],
    ['settings no one can read', '{'.repeat(600)],
  ])('says nothing where there is %s', (_name, text) => {
    const rows = audited({ 'CLAUDE.md': 'Never read the .env file.\n', [settings]: text });
    expect(rows.filter((row) => row.startsWith('MEM-36'))).toEqual([]);
  });

  it('is not quiet for settings that enforce nothing', () => {
    const text = '{"permissions":{"allow":["Bash(ls)"],"deny":[]}}';
    expect(audited({ 'CLAUDE.md': 'Never read the .env file.\n', [settings]: text })).toEqual([
      'MEM-36 info CLAUDE.md:1',
    ]);
  });
});

describe('MEM-37, a line that is only a platitude', () => {
  it.each([
    'Write clean, readable and maintainable code.',
    '- Always follow best practices',
    '1. Format code properly.',
    '* Be careful!',
  ])('reports %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual(['MEM-37 info CLAUDE.md:1']);
  });

  it.each([
    'Write clean code: no function over 50 lines.',
    '- Follow best practices\n  - Use named exports',
    'Follow the practices in docs.',
    'Be careful with `src/billing`, which has no tests.',
    '```\nWrite clean code.\n```',
    'Write clean code\nthat matches the style of the API.',
    'Follow the best practices\ndescribed in the style guide.',
    'Follow best practices\n\n- Use named exports\n- Keep functions under 50 lines',
    'Keep the code clean.\n\n- Use named exports',
    'Format code properly.\n\n```sh\nnpx prettier --write .\n```',
    'Rules must be concrete. Bad:\n\n- Write clean code.\n- Be careful.\n\nGood:\n\n- Use 2 spaces.',
    '- Bad:\n  - Use tabs\n  - Write clean code.',
    '## Vague rules\n\n- Write clean code.',
  ])('says nothing of %s', (text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual([]);
  });

  describe('beside a kit block', () => {
    const block = (body: string): string =>
      `<!-- ${BRAND.markerPrefix}:begin x -->\n${body}\n<!-- ${BRAND.markerPrefix}:end x -->`;
    const rows = (text: string): string[] => audited({ 'CLAUDE.md': `${text}\n` });

    it('neither goes on in the block nor stands under its last words', () => {
      expect(rows(`Write clean code.\n\n${block('- Use tabs.')}`)).toEqual(['MEM-37 info CLAUDE.md:1']);
      expect(rows(`${block('Never use tabs. Examples:')}\n\n- Write clean code.`)).toEqual([
        'MEM-37 info CLAUDE.md:5',
      ]);
    });

    it('still goes on in the user’s own text before the block', () => {
      const text = 'Write clean code.\n\n```sh\nnpm run lint\n```';
      expect(rows(`${text}\n\n${block('Use tabs.')}`)).toEqual([]);
      expect(rows(`Write clean code.\n\n- Use tabs.\n\n${block('Use tabs.')}`)).toEqual([]);
    });
  });

  it('gives one note for a file, with the number of the other lines', () => {
    const text = '# App\n\n- Write clean code.\n- Follow best practices.\n- Be careful.\n- Use tabs.\n';
    const findings = auditIn({ 'CLAUDE.md': text });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ id: 'MEM-37', line: 3 });
    expect(findings[0]?.problem).toContain('The same goes for 2 more of the lines in this file.');
  });
});
