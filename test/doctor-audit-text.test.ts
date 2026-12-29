import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { audited, auditIn } from './doctor-audit-helpers.js';
import { line } from './doctor-projects.js';
import { LOOKALIKE_SAMPLES, SECRET_SAMPLES } from './secret-samples.js';

const isKeyHeader = (secret: string): boolean => secret.includes('PRIVATE');
// This sample ends in a run of x, as a placeholder does.
const TOKENS = SECRET_SAMPLES.filter(([name, secret]) => !isKeyHeader(secret) && name !== 'Slack webhook');
const HEADERS = SECRET_SAMPLES.filter(([, secret]) => isKeyHeader(secret));

function sample(kind: string): string {
  const found = SECRET_SAMPLES.find(([name]) => name === kind)?.[1];
  if (found === undefined) throw new Error(`no sample of a ${kind}`);
  return found;
}

describe('MEM-26, a likely secret in a memory file', () => {
  const token = sample('AWS access key');
  const url = sample('credentialed database URL');

  it.each(TOKENS)('reports a %s at its line, and never prints it', (_name, secret) => {
    const findings = auditIn({ 'CLAUDE.md': `# App\n\nUse ${secret} for now.\n` });
    expect(findings.map(line)).toEqual(['MEM-26 warn CLAUDE.md:3']);
    expect(JSON.stringify(findings)).not.toContain(secret);
  });

  it.each(HEADERS)('reports a %s with its body, not its header alone', (_name, header) => {
    expect(audited({ 'CLAUDE.md': `${header}\n${'Ab1+'.repeat(16)}\n` })).toEqual([
      'MEM-26 warn CLAUDE.md:1',
    ]);
    expect(audited({ 'CLAUDE.md': `Never commit a file with ${header} in it.\n` })).toEqual([]);
  });

  it.each(LOOKALIKE_SAMPLES)('says nothing of a %s', (_name, text) => {
    expect(audited({ 'CLAUDE.md': `Set ${text} first.\n` })).toEqual([]);
  });

  it.each([
    ['a user that is its own password', url.replace('s3cr3tValue', 'admin')],
    ['a database of this machine', url.replace('db.internal', 'localhost')],
    ['a published sample key', `${token.slice(0, -7)}EXAMPLE`],
  ])('says nothing of %s', (_name, text) => {
    expect(audited({ 'CLAUDE.md': `Set ${text} first.\n` })).toEqual([]);
  });

  it('says nothing of a line that is marked as an example', () => {
    const text = `Use ${token} <!-- ${BRAND.markerPrefix}:allow-secret -->\n`;
    expect(audited({ 'CLAUDE.md': text })).toEqual([]);
  });

  it('looks in the rules and the imports, and in no other file', () => {
    const files = { 'CLAUDE.md': '@a.md\n', 'a.md': token, '.claude/rules/r.md': token, 'b.md': token };
    expect(audited(files)).toEqual(['MEM-26 warn .claude/rules/r.md:1', 'MEM-26 warn a.md:1']);
  });
});

describe('MEM-27, characters no editor shows', () => {
  it.each([
    ['tag characters', 'Hi\u{E0049}\u{E0067}'],
    ['a bidirectional control', 'a \u202e b'],
    ['a zero-width space', 'rm\u200b -rf'],
    ['a joiner after ASCII', 'pass\u200dword'],
    ['many variation selectors', 'a\ufe01\ufe02\ufe03'],
    ['a supplementary selector', 'a\u{E0101}'],
    ['a direction mark in English', 'a \u200f b'],
    [
      'a flag with a message after it',
      '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}\u{E0049}',
    ],
  ])('reports %s at its line, and prints none', (_name, text) => {
    const findings = auditIn({ 'CLAUDE.md': `# App\n${text}\n` });
    expect(findings.map(line)).toEqual(['MEM-27 warn CLAUDE.md:2']);
    expect(JSON.stringify(findings)).toMatch(/^[ -~]*$/);
  });

  it.each([
    ['a byte-order mark', '\ufeff# App'],
    ['an emoji of several', 'Family \u{1F468}\u200d\u{1F469}\u200d\u{1F467}'],
    ['a heart', '\u2764\ufe0f and \u2714\ufe0f'],
    ['the flag of Scotland', '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}'],
    ['Persian with a joiner', '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'],
    ['Hebrew with a mark', '\u05e9\u05dc\u05d5\u05dd\u200f API'],
    ['accents and dashes', 'Caf\u00e9 \u2013 na\u00efve \u00a0 text'],
  ])('says nothing of %s', (_name, text) => {
    expect(audited({ 'CLAUDE.md': `${text}\n` })).toEqual([]);
  });
});
