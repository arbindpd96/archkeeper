import { describe, expect, it } from 'vitest';
import { memoryScore } from '../src/core/doctor/score.js';
import { auditIn, installedAt } from './doctor-audit-helpers.js';
import { line } from './doctor-projects.js';
import { realTemp } from './helpers.js';

const MAP = 'docs/architecture.md';
const CLAUDE = { 'CLAUDE.md': 'Use tabs.\n' };
const text = (length: number): string => 'word\n'.repeat(Math.ceil(length / 5)).slice(0, length);

function feature(status: string, length: number): string {
  const head = `# Feature: x\n\nStatus: ${status} | Branch: main\n\n`;
  return head + text(length - head.length);
}

function notesIn(files: Record<string, string>): string[] {
  return installedAt(realTemp({ ...CLAUDE, ...files })).map(line);
}

describe('MEM-38 and MEM-39, notes that are too big', () => {
  it.each([
    [16_000, []],
    [16_001, [`MEM-38 info ${MAP}:-`]],
    [100_000, [`MEM-38 info ${MAP}:-`]],
    [100_001, [`MEM-39 warn ${MAP}:-`]],
  ])('say of a map of %i characters: %j', (length, found) => {
    expect(notesIn({ [MAP]: text(length) })).toEqual(found);
  });

  it('look at each file the kit sends Claude to', () => {
    const big = text(20_000);
    const files = ['docs/decisions.md', 'docs/glossary.md', 'docs/mistakes.md'];
    const others = { 'docs/guide.md': big, 'docs/adr/0001-x.md': big };
    expect(notesIn({ ...Object.fromEntries(files.map((file) => [file, big])), ...others })).toEqual(
      files.map((file) => `MEM-38 info ${file}:-`),
    );
  });

  it('count a feature memory only while it is in progress, and never the template', () => {
    expect(
      notesIn({
        'docs/features/now/MEMORY.md': feature('in progress', 16_001),
        'docs/features/small/MEMORY.md': feature('in progress', 16_000),
        'docs/features/old/MEMORY.md': feature('done', 120_000),
        'docs/features/_template/MEMORY.md': feature('in progress', 20_000),
      }),
    ).toEqual(['MEM-38 info docs/features/now/MEMORY.md:-']);
  });

  it('count characters, not bytes, and a CRLF as one', () => {
    expect(notesIn({ [MAP]: 'é'.repeat(16_000) })).toEqual([]);
    expect(notesIn({ [MAP]: 'é'.repeat(16_001) })).toEqual([`MEM-38 info ${MAP}:-`]);
    expect(notesIn({ [MAP]: 'a\r\n'.repeat(8_000) })).toEqual([]);
  });

  it('leave a note that loads at launch to the checks of the memory files', () => {
    expect(notesIn({ 'CLAUDE.md': `@${MAP}\n`, [MAP]: 'w'.repeat(100_001) })).toEqual([]);
  });

  it('say the size in characters and tokens, and what to do', () => {
    const files = { ...CLAUDE, [MAP]: text(318_740), 'docs/mistakes.md': text(25_398) };
    const words = installedAt(realTemp(files)).map(({ problem, why, fix }) => ({ problem, why, fix }));
    expect(words).toEqual([
      {
        problem:
          'this file is 318,740 characters, about 79,685 tokens; Claude Code shows about 25,000 tokens of a file at once, so a plain read never gives Claude all of it.',
        why: 'what stands after the first part is read only when Claude asks for it by line.',
        fix: 'keep the overview and the folder table here and move long tables to files of their own.',
      },
      {
        problem:
          'this note is 25,398 characters, about 6,350 tokens, and Claude reads it whole when a rule or a skill sends it there.',
        why: 'each read costs that much and stays in the conversation.',
        fix: 'move finished parts to a file beside it, or split it by topic.',
      },
    ]);
  });

  it('say nothing in a project without the kit, where nothing sends Claude there', () => {
    expect(auditIn({ ...CLAUDE, [MAP]: text(100_001) })).toEqual([]);
  });

  it('take nothing from the score, which is the same with and without the kit', () => {
    const findings = installedAt(realTemp({ ...CLAUDE, [MAP]: text(100_001) }));
    expect(findings.map(line)).toEqual([`MEM-39 warn ${MAP}:-`]);
    expect(memoryScore({ findings, isRead: true })).toEqual({ value: 100, partial: false });
  });
});
