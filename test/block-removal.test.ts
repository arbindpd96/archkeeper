import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { blocksText, importChange, withoutBlocks } from '../src/core/block-removal.js';
import { parseBlocks } from '../src/core/blocks-file.js';
import { planInstall } from '../src/core/plan.js';
import type { Ownable } from '../src/core/plan-types.js';
import { BYTE_ORDER_MARK } from '../src/core/text.js';
import {
  applied,
  blockEntry,
  CONTEXT,
  opsOf,
  snapshotOf,
  TEST_BRAND,
  textAt,
  treeOf,
} from './plan-fixtures.js';

const begin = (id: string): string => `<!-- ${TEST_BRAND.markerPrefix}:begin ${id} -->`;
const end = (id: string): string => `<!-- ${TEST_BRAND.markerPrefix}:end ${id} -->`;
const block = (id: string, body: string, eol = '\n'): string =>
  [begin(id), '', body, '', end(id), ''].join(eol);
const OWNABLE: Ownable = () => true;
const KIT_BLOCKS = [blockEntry('agents-import', '\n@AGENTS.md\n\n'), blockEntry('rules', '\nKit rules.\n\n')];

function removed(path: string, text: string, ids: readonly string[]): string {
  return blocksText(withoutBlocks(parseBlocks(path, text, TEST_BRAND), new Set(ids)));
}

// The user's file once the kit added its blocks and then took them out again, as update does for a dropped module. A
// file with nothing left goes, one that was empty before too, since the lock does not say who created it.
function roundTrip(path: string, user: string | undefined): string {
  const start = snapshotOf(user === undefined ? {} : { [path]: user });
  const install = planInstall(
    treeOf(...KIT_BLOCKS.map((entry) => [path, entry] as const)),
    start,
    undefined,
    CONTEXT,
  );
  const installed = applied(start, install);
  const drop = planInstall(treeOf(), installed, install.lock, { ...CONTEXT, ownable: OWNABLE });
  const left = applied(installed, drop);
  return left.has(path) ? textAt(left, path) : '';
}

describe('withoutBlocks (#40, #41)', () => {
  it('takes out a block with the blank line above it, which editBlocks wrote when it appended the block', () => {
    expect(removed('AGENTS.md', `# Team\n\n${block('rules', 'Kit.')}`, ['rules'])).toBe('# Team\n');
  });

  it('takes out a first block with the blank line below it, after frontmatter, keeping CRLF and the mark', () => {
    const frontmatter = `${BYTE_ORDER_MARK}---\r\nname: rules\r\n---\r\n`;
    const text = `${frontmatter}${block('agents-import', '@AGENTS.md', '\r\n')}\r\n# Notes\r\n`;
    expect(removed('CLAUDE.md', text, ['agents-import'])).toBe(`${frontmatter}# Notes\r\n`);
  });

  it('takes no other line from a block with no blank line beside it, and keeps every other block', () => {
    const text = `a\n${block('x', 'X')}b\n${block('y', 'Y')}`;
    expect(removed('AGENTS.md', text, ['x'])).toBe(`a\nb\n${block('y', 'Y')}`);
  });

  it('leaves nothing of a file that held only kit blocks', () => {
    expect(removed('AGENTS.md', `${block('x', 'X')}\n${block('y', 'Y')}`, ['x', 'y'])).toBe('');
  });

  it.each([
    ['no file', undefined],
    ['an empty file', ''],
    ['text with a final blank line', '# Notes\n\nKeep this.\n\n'],
    ['CRLF text', '# Notes\r\n\r\nKeep this.\r\n'],
    ['a byte-order mark', `${BYTE_ORDER_MARK}# Notes\n`],
    ['YAML frontmatter', '---\nname: notes\n---\n# Notes\n'],
    ['its own import of AGENTS.md', '# Notes\n\n@AGENTS.md\n'],
  ])('gives back a CLAUDE.md with %s byte for byte once update drops the blocks it added', (_name, user) => {
    expect(roundTrip('CLAUDE.md', user)).toBe(user ?? '');
  });

  it('gives back any user text byte for byte once update drops the blocks it added', () => {
    const line = fc.stringMatching(/^[A-Za-z0-9 #*>.-]{0,20}$/);
    const user = fc
      .tuple(fc.array(line, { maxLength: 5 }), fc.constantFrom('\n', '\r\n'), fc.boolean())
      .map(([lines, eol, bom]) => (bom ? BYTE_ORDER_MARK : '') + lines.map((text) => text + eol).join(''));
    fc.assert(
      fc.property(user, (text) => {
        expect(roundTrip('AGENTS.md', text)).toBe(text);
      }),
      { numRuns: 300 },
    );
  });
});

describe('importChange (#40, #41)', () => {
  const join = `[rules]:\n${block('rules', 'Kit rules.')}@AGENTS.md\n`;

  it('names the import that joined lines would drop, as `[rules]:` above a block and `@AGENTS.md` below do', () => {
    const file = parseBlocks('CLAUDE.md', join, TEST_BRAND);
    expect(importChange('CLAUDE.md', file, new Set(['rules']))).toContain('no longer import "@AGENTS.md"');
  });

  it("finds no change when the user's own import of the file stays, though the block imports it too", () => {
    const text = `${block('agents-import', '@AGENTS.md')}\n# Notes\n\n@AGENTS.md\n`;
    const file = parseBlocks('CLAUDE.md', text, TEST_BRAND);
    expect(importChange('CLAUDE.md', file, new Set(['agents-import']))).toBeUndefined();
  });

  it('finds no change in a file that is not Markdown, or with no block to take out', () => {
    const file = parseBlocks('CLAUDE.md', join, TEST_BRAND);
    expect(importChange('CLAUDE.md', file, new Set())).toBeUndefined();
    const ignore = parseBlocks('.gitignore', '# acmekit:begin x\n@x\n# acmekit:end x\n', TEST_BRAND);
    expect(importChange('.gitignore', ignore, new Set(['x']))).toBeUndefined();
  });

  it('keeps the block where the kit cannot read what the file imports', () => {
    const text = `---\npaths: &x [*x]\n---\n${block('rules', 'Kit.')}@AGENTS.md\n`;
    const file = parseBlocks('CLAUDE.md', text, TEST_BRAND);
    expect(importChange('CLAUDE.md', file, new Set(['rules']))).toContain(
      'cannot read what the file imports',
    );
  });

  it('keeps a dropped block, with the reason and its lock entry, when taking it out would change the imports', () => {
    const install = planInstall(
      treeOf(['CLAUDE.md', blockEntry('rules', '\nKit rules.\n\n')]),
      snapshotOf(),
      undefined,
      CONTEXT,
    );
    const project = snapshotOf({ 'CLAUDE.md': join });
    const drop = planInstall(treeOf(), project, install.lock, { ...CONTEXT, ownable: OWNABLE });
    expect(opsOf(drop)).toContain('skip CLAUDE.md#rules');
    expect(drop.ops.find((op) => op.path === 'CLAUDE.md')?.reason).toContain('no longer import "@AGENTS.md"');
    expect(drop.writes.has('CLAUDE.md')).toBe(false);
    expect(drop.lock.blocks.get('CLAUDE.md')).toEqual(install.lock.blocks.get('CLAUDE.md'));
  });
});
