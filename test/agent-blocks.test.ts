import { describe, expect, it } from 'vitest';
import { KIT } from './init-helpers.js';

const COMMAND = /(?:^|[\s(`])\/[a-z][a-z-]*/;
const CLAUDE_ASIDE = / \(in Claude Code, `\/[a-z][^`]*`\)/g;
const CLAUDE_ONLY = /\b(?:hooks?|guards?|guard-[a-z]+|deny rules?|(?:Bash|Read)\(.*\))/i;
const FEWEST_WORDS = 6;

const BLOCKS = [...KIT.modules].flatMap(([id, kit]) =>
  kit.manifest.blocks
    .filter((block) => block.file === 'AGENTS.md')
    .map((block) => [id, kit.sources.get(`modules/${id}/files/${block.template}`) ?? ''] as const),
);

/** The sentences of `block` that name a slash command without saying the duty in words any agent can follow. */
function commandProblems(block: string): string[] {
  return block
    .split(/\n|(?<=[.:]) /)
    .filter((sentence) => COMMAND.test(sentence))
    .filter((sentence) => {
      const duty = sentence.replaceAll(CLAUDE_ASIDE, '');
      return COMMAND.test(duty) || duty.split(' ').length < FEWEST_WORDS;
    });
}

describe('the AGENTS.md blocks hold for any agent', () => {
  it('are found for every module that writes one', () => {
    expect(BLOCKS.map(([id]) => id)).toEqual(
      expect.arrayContaining(['base', 'feature-memory', 'knowledge', 'architecture-map', 'safety']),
    );
    expect(BLOCKS.filter(([, text]) => text === '')).toEqual([]);
  });

  it.each(BLOCKS)('%s names a slash command only beside its duty in words', (_id, block) => {
    expect(commandProblems(block)).toEqual([]);
  });

  it.each([
    'Update the map with `/update-map`.',
    '- Run it (in Claude Code, `/handoff`).',
    '- Before changing an established pattern, find out why it is so (`/why <topic>`).',
    '- `/handoff` saves the progress of this session to its memory file.',
    'Run /handoff before the session ends, or when the context grows large.',
  ])('the check refuses %j', (sentence) => {
    expect(commandProblems(sentence)).toEqual([sentence]);
  });

  it.each(BLOCKS)('%s speaks of hooks, guards and deny rules only as Claude Code’s', (_id, block) => {
    const lines = block.split('\n').filter((line) => CLAUDE_ONLY.test(line) && !line.startsWith('#'));
    expect(lines.filter((line) => !line.includes('Claude Code'))).toEqual([]);
  });

  it('asks every agent to read the active memory before it changes code, and no question of the user first', () => {
    const memory = new Map(BLOCKS).get('feature-memory');
    expect(memory).toContain(
      "Before changing code, read the active feature's MEMORY.md fully, unless the session start says the rest can wait.",
    );
    expect(memory).toContain('With none in progress, do what the user asks;');
  });
});
