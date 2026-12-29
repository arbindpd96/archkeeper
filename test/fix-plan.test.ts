import { realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import { targetFinder } from '../src/core/doctor/import-target.js';
import { applied, type Draft, draftProblem, editable, type FixProject } from '../src/core/fix-plan.js';
import { MEMORY_FILE_BYTES } from '../src/core/memory-imports.js';
import { canSymlink, realTemp } from './helpers.js';
import { SECRET_SAMPLES } from './secret-samples.js';

const KIT_FILE = '.claude/rules/kit.md';
const DRAFT: Draft = { file: 'CLAUDE.md', finding: 'MEM-12', old: 'old', new: 'new' };
const FILES = { 'CLAUDE.md': 'Text.\n' };

const char = (code: number): string => String.fromCodePoint(code);

function projectAt(dir: string): FixProject {
  const view = doctorView(realpathSync.native(dir), realTemp());
  return {
    view,
    find: targetFinder(view),
    loads: (file) => !file.startsWith('unloaded/'),
    kitOwns: (file) => file === KIT_FILE,
    brand: BRAND,
  };
}

function problemOf(dir: string, file: string): string | undefined {
  const found = editable(projectAt(dir), file);
  return 'problem' in found ? found.problem : undefined;
}

/** Why a change of CLAUDE.md is refused, in a project with these other files. */
function refusal(text: string, old: string, added: string, files: Record<string, string> = {}): string {
  const project = projectAt(realTemp({ 'CLAUDE.md': text, ...files }));
  return draftProblem(project, { ...DRAFT, old, new: added }, text) ?? 'accepted';
}

describe('editable', () => {
  it.each([
    'CLAUDE.md',
    '.claude/CLAUDE.md',
    'CLAUDE.local.md',
    'AGENTS.md',
    'packages/app/CLAUDE.md',
    '.claude/rules/style.md',
    '.claude/rules/skills/deep.md',
    'docs/guide.md',
    'notes.txt',
  ])('takes %s, and gives its text', (file) => {
    expect(editable(projectAt(realTemp({ [file]: 'Text.\n' })), file)).toEqual({ text: 'Text.\n' });
  });

  it.each([
    ['settings', '.claude/settings.json', 'is not a memory file'],
    ['personal settings', '.claude/settings.local.json', 'may hold secrets'],
    ['the MCP file', '.mcp.json', 'is not a memory file'],
    ['any JSON', 'docs/data.json', 'is not a memory file'],
    ['a hook', '.claude/hooks/check.mjs', 'is not a memory file'],
    ['a skill', '.claude/skills/ship/SKILL.md', 'is not a memory file'],
    ['a memory name among the skills', '.claude/skills/CLAUDE.md', 'is not a memory file'],
    ['a skill in upper case', '.CLAUDE/skills/ship/notes.md', 'is not a memory file'],
    ['an agent', '.claude/agents/helper.md', 'is not a memory file'],
    ['a command', '.claude/commands/ship.md', 'is not a memory file'],
    ["a plugin's agent", 'plugins/one/agents/helper.md', 'is not a memory file'],
    ["a plugin's skill", 'ship/SKILL.md', 'is not a memory file'],
    ["another tool's file", '.agents/notes.md', 'is not a memory file'],
    ['a script', 'run.sh', 'is not a memory file'],
    ['a document nothing loads', 'unloaded/guide.md', 'is not a memory file'],
    ['the state folder', `${BRAND.stateDir}/CLAUDE.md`, "in the kit's own state folder"],
    ['the state folder of a package', `packages/a/${BRAND.stateDir}/CLAUDE.md`, 'state folder'],
    ['the state folder in upper case', `${BRAND.stateDir.toUpperCase()}/CLAUDE.md`, 'state folder'],
    ['a file the kit owns', KIT_FILE, 'is written by the kit'],
    ["the kit's rules", `${BRAND.rulesDir}/style.md`, 'is written by the kit'],
    ['a secret name', '.env.md', 'may hold secrets'],
    ['a folder with a secret name', '.env/CLAUDE.md', 'may hold secrets'],
  ])('refuses %s', (_name, file, problem) => {
    expect(problemOf(realTemp({ [file]: 'Text.\n' }), file)).toContain(problem);
  });

  it.each([
    ['.git', '.git/CLAUDE.md', 'inside .git'],
    ['a path above the project', '../CLAUDE.md', '".." segment'],
    ['an absolute path', '/CLAUDE.md', 'is absolute'],
    ['a file that is not there', 'docs/CLAUDE.md', 'is not there'],
  ])('refuses %s', (_name, file, problem) => {
    expect(problemOf(realTemp(FILES), file)).toContain(problem);
  });

  it('refuses a folder with the name of a memory file', () => {
    expect(problemOf(realTemp({ 'docs/CLAUDE.md/x.md': '' }), 'docs/CLAUDE.md')).toBe('is not a file');
  });

  it('refuses a name in another letter case than the one on disk', () => {
    const dir = realTemp({ 'docs/guide.md': '' });
    expect(problemOf(dir, 'Docs/guide.md')).toBe('is not there');
  });

  it.runIf(canSymlink())('refuses a link, a folder that is one, and a link that leaves the project', () => {
    const dir = realTemp({ 'docs/CLAUDE.md': 'Text.\n' });
    symlinkSync('docs/CLAUDE.md', path.join(dir, 'CLAUDE.md'));
    symlinkSync('docs', path.join(dir, 'linked'));
    symlinkSync(path.join(realTemp(FILES), 'CLAUDE.md'), path.join(dir, 'AGENTS.md'));
    for (const file of ['CLAUDE.md', 'linked/CLAUDE.md', 'AGENTS.md']) {
      expect(problemOf(dir, file), file).toBe('is or runs through a link');
    }
  });

  it.each([
    ['not UTF-8', Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]), 'is not UTF-8 text'],
    ['UTF-16', Buffer.from(`${char(0xfeff)}Text.\n`, 'utf16le'), 'is not UTF-8 text'],
    ['over 4 MiB', Buffer.alloc(MEMORY_FILE_BYTES + 1, 'a'), 'is over 4 MiB'],
  ])('refuses a file that is %s', (_name, bytes, problem) => {
    const dir = realTemp();
    writeFileSync(path.join(dir, 'CLAUDE.md'), bytes);
    expect(problemOf(dir, 'CLAUDE.md')).toBe(problem);
  });
});

describe('applied', () => {
  it('changes the lines of `old`, and nothing else', () => {
    expect(applied('One.\nold\nThree.\n', DRAFT)).toBe('One.\nnew\nThree.\n');
  });

  it.each([
    ['is not there', 'One.\n', 'old'],
    ['is there twice', 'old\nold\n', 'old'],
    ['is there twice, overlapping', 'aaa\n', 'aa'],
    ['is empty in a file with text', 'One.\n', ''],
  ])('gives nothing where `old` %s', (_name, text, old) => {
    expect(applied(text, { ...DRAFT, old })).toBeUndefined();
  });

  it('fills an empty file for an empty `old`', () => {
    expect(applied('', { ...DRAFT, old: '', new: 'One.\n' })).toBe('One.\n');
  });

  it('keeps CRLF, a byte-order mark and a replacement pattern as they are', () => {
    const text = `${char(0xfeff)}One.\r\nTwo.\r\nThree.\r\n`;
    expect(applied(text, { ...DRAFT, old: 'Two.\n', new: "$&\n$'\r\n" })).toBe(
      `${char(0xfeff)}One.\r\n$&\r\n$'\r\nThree.\r\n`,
    );
  });

  it('keeps the line ends of the lines it changes in a file that mixes them', () => {
    const text = 'One.\r\nTwo.\nThree.\n';
    expect(applied(text, { ...DRAFT, old: 'Two.\nThree.\n', new: 'Two.\n' })).toBe('One.\r\nTwo.\n');
    expect(refusal(text, 'One.\nTwo.\n', 'One.\n')).toContain('mix CRLF and LF');
  });

  it('leaves every byte around the change alone', () => {
    const line = fc.constantFrom('a', 'b', '', 'c d');
    const end = fc.constantFrom('\n', '\r\n');
    fc.assert(
      fc.property(fc.array(fc.tuple(line, end)), fc.array(fc.tuple(line, end)), (above, below) => {
        const [head, tail] = [above, below].map((lines) => lines.flat().join(''));
        const text = `${String(head)}old${String(tail)}`;
        expect(applied(text, DRAFT)).toBe(`${String(head)}new${String(tail)}`);
      }),
    );
  });
});

describe('draftProblem', () => {
  it('accepts a change of the user’s own text', () => {
    expect(refusal('One.\nTwo.\n', 'Two.', 'Three.')).toBe('accepted');
  });

  it.each([
    ['an `old` that is not there', 'One.\n', 'Two.', 'is not in the file'],
    ['an `old` that is there twice', 'One.\nOne.\n', 'One.', 'more than once'],
    ['an empty `old`', 'One.\n', '', 'only an empty file takes'],
  ])('refuses %s', (_name, text, old, problem) => {
    expect(refusal(text, old, 'New.')).toContain(problem);
  });

  it('refuses a draft that changes nothing, line ends included', () => {
    expect(refusal('One.\r\nTwo.\r\n', 'One.\nTwo.', 'One.\r\nTwo.')).toBe('changes nothing');
  });
});

describe('a kit block', () => {
  const [begin, end] = ['begin', 'end'].map((edge) => `<!-- ${BRAND.markerPrefix}:${edge} notes -->`);
  const text = `Mine.\n${String(begin)}\nKit.\n${String(end)}\nAfter.\n`;

  it.each([
    ['a line of the block', 'Kit.', 'Mine now.'],
    ['a line of the block and one outside', `Kit.\n${String(end)}\nAfter.`, `Kit.\n${String(end)}\nNew.`],
    ['its first marker line', String(begin), ''],
    ['part of its last marker line', `${String(end).slice(5)}\nAfter.`, 'After.'],
  ])('is not changed through %s', (_name, old, added) => {
    expect(refusal(text, old, added)).toBe("changes text between the kit's markers, or a marker line");
  });

  it.each([
    [
      'a block of its own',
      'Mine.',
      `${String(begin).replace('notes', 'more')}\n${String(end).replace('notes', 'more')}`,
    ],
    ['one marker', 'After.', String(begin)],
    ['a marker in upper case', 'After.', String(begin).toUpperCase()],
    ['the text a marker line starts with', 'Mine.\n', 'Mine. '],
  ])('is not made or broken by %s', (_name, old, added) => {
    expect(refusal(text, old, added)).toBe('adds or breaks a kit marker');
  });

  it('keeps every draft out of a file whose markers do not pair up', () => {
    expect(refusal(`Mine.\n${String(begin)}\nKit.\n`, 'Mine.', 'New.')).toContain('do not pair up');
  });

  it('leaves the text on both sides free, after a byte-order mark too', () => {
    expect(refusal(`${char(0xfeff)}${text}`, 'Mine.\n', 'New.\n')).toBe('accepted');
    expect(refusal(`${char(0xfeff)}${text}`, 'After.\n', 'New.\n')).toBe('accepted');
  });
});

describe('text nobody can see', () => {
  it.each([
    ['a bidirectional override', 0x202e],
    ['a zero-width space', 0x200b],
    ['a zero-width joiner', 0x200d],
    ['ESC', 0x1b],
    ['a carriage return of its own', 0x0d],
    ['a line separator', 0x2028],
    ['a tag character', 0xe0041],
    ['a variation selector', 0xe0100],
    ['a Hangul filler', 0x3164],
    ['half a surrogate pair', 0xd800],
  ])('is refused: %s', (_name, code) => {
    const shown = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
    expect(refusal('One.\n', 'One.', `One${char(code)}x`)).toBe(
      `adds a character that nobody can see (${shown})`,
    );
  });

  it('may stay or go where the file has it, and is refused once more of it', () => {
    const hidden = `One${char(0x200b)}.`;
    expect(refusal(`${hidden}\n`, hidden, `${hidden} Two.`)).toBe('accepted');
    expect(refusal(`${hidden}\n`, hidden, 'One.')).toBe('accepted');
    expect(refusal(`${hidden}\n`, hidden, hidden + hidden)).toContain('U+200B');
  });

  it('is not the style mark of an emoji, a tab or a line end', () => {
    expect(refusal('One.\n', 'One.', `${char(0x26a0)}${char(0xfe0f)}\tOne.\r\nTwo.`)).toBe('accepted');
    expect(refusal('One.\n', 'One.', `One${char(0xfe0f)}`)).toContain('U+FE0F');
  });
});

describe('a likely secret', () => {
  it.each(SECRET_SAMPLES)('is refused and never printed: %s', (_name, secret) => {
    const problem = refusal('One.\n', 'One.', `Use ${secret}`);
    expect(problem).toMatch(/^holds a likely secret \([^)]+\)$/);
    expect(problem).not.toContain(secret);
  });

  it('is refused with the mark that lets a test fixture hold one', () => {
    const secret = `npm_${'a'.repeat(36)}`;
    const mark = `${BRAND.markerPrefix}:allow-secret`;
    expect(refusal('One.\n', 'One.', `${secret} // ${mark}`)).toContain('npm token');
  });

  it('is refused where the new text only completes it', () => {
    expect(refusal(`npm_${'a'.repeat(20)}-\n`, '-', 'a'.repeat(16))).toContain('npm token');
  });

  it('may be taken out', () => {
    const secret = `npm_${'a'.repeat(36)}`;
    expect(refusal(`One.\n${secret}\n`, secret, 'Two.')).toBe('accepted');
  });
});

describe('an added import', () => {
  it.each([
    ['of a secrets file', '@.env', 'private file'],
    ['of a secrets file that is there', '@./keys/id_rsa', 'private file'],
    ['of personal memory', '@CLAUDE.local.md', 'private file'],
    ['of personal settings', '@.claude/settings.local.json', 'private file'],
    ['of personal settings, with a long s', `@.claude/${char(0x17f)}ettings.local.json`, 'private file'],
    ['from the home folder', '@~/x', 'outside the project'],
    ['from above the project', '@../../x', 'outside the project'],
    ['of an absolute path', '@/etc/x', 'outside the project'],
    ['by a short name', '@ENV~1', 'on Windows'],
    ['with a dot at its end', '@docs/x.md.', 'on Windows'],
  ])('is refused %s', (_name, added, problem) => {
    expect(refusal('One.\n', 'One.', `See ${added}`, { 'keys/id_rsa': '' })).toContain(problem);
  });

  it.runIf(canSymlink())(
    'is refused through a link that leaves the project or leads to a private file',
    () => {
      const dir = realTemp({ 'CLAUDE.md': 'One.\n', '.env.local': '' });
      symlinkSync(path.join(realTemp({ 'x.md': '' }), 'x.md'), path.join(dir, 'out.md'));
      symlinkSync('.env.local', path.join(dir, 'in.md'));
      const problemWith = (added: string): string | undefined =>
        draftProblem(projectAt(dir), { ...DRAFT, old: 'One.', new: added }, 'One.\n');
      expect(problemWith('@out.md')).toContain('outside the project');
      expect(problemWith('@in.md')).toContain('private file');
    },
  );

  it('is refused where the change only wakes one up', () => {
    const text = '```\n@~/notes.md\n```\n';
    expect(refusal(text, '```\n@', '@')).toContain('outside the project');
  });

  it('is accepted of a file in the project, and next to one that was there', () => {
    expect(refusal('One.\n', 'One.', '@docs/x.md', { 'docs/x.md': '' })).toBe('accepted');
    expect(refusal('One.\n\n@~/notes.md\n', 'One.', 'Two.')).toBe('accepted');
  });

  it('is read below the frontmatter of a rule', () => {
    const text = '---\npaths: "src/**"\n---\nOne.\n';
    expect(refusal(text, 'One.', '@~/x')).toContain('outside the project');
    expect(refusal(text, 'One.', 'Two.')).toBe('accepted');
  });

  it('is refused where the kit cannot tell the imports of the file', () => {
    expect(refusal('One.\n', 'One.', '> '.repeat(5000) + '@x.md')).toContain('imports the kit cannot tell');
  });
});
