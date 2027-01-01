import { describe, expect, it } from 'vitest';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { type Draft, readProposal, readStoredDraft } from '../src/core/fix/draft-format.js';
import { goneFindings } from '../src/core/fix/gone-findings.js';

const DRAFT: Draft = { file: 'CLAUDE.md', finding: 'MEM-12', old: 'old', new: 'new' };

const char = (code: number): string => String.fromCodePoint(code);

describe('readProposal', () => {
  const proposal = (change: object): string =>
    JSON.stringify({ draftVersion: 1, drafts: [DRAFT], ...change });

  it('gives the drafts, with their text as it is', () => {
    const drafts = [{ ...DRAFT, new: `a\r\n${char(0x202e)}` }];
    expect(readProposal(proposal({ drafts }))).toEqual({ ok: true, data: drafts });
  });

  it.each([
    ['another version', { draftVersion: 2 }, 'draftVersion'],
    ['a key it does not know', { note: 'x' }, 'note'],
    ['a key it does not know in a draft', { drafts: [{ ...DRAFT, why: 'x' }] }, 'drafts[0].why'],
    ['a draft without a file', { drafts: [{ ...DRAFT, file: undefined }] }, 'drafts[0].file'],
    ['a finding of another kind', { drafts: [{ ...DRAFT, finding: 'INS-05' }] }, 'drafts[0].finding'],
    ['no draft', { drafts: [] }, 'drafts'],
    ['101 drafts', { drafts: Array.from({ length: 101 }, () => DRAFT) }, 'drafts'],
  ])('refuses %s', (_name, change, location) => {
    expect(readProposal(proposal(change))).toMatchObject({ ok: false, finding: { location } });
  });

  it('takes 100 drafts', () => {
    expect(readProposal(proposal({ drafts: Array.from({ length: 100 }, () => DRAFT) })).ok).toBe(true);
  });

  it.each([
    ['text that is not JSON', `{"draftVersion":1,${char(0x202e)}${char(0x1b)}[31m`],
    ['a control character in a string', `{"draftVersion":"${char(0x1b)}[31m"}`],
    ['a hostile key', proposal({ [`${char(0x202e)}${char(0x1b)}[31m`]: 1 })],
    ['a hostile version', proposal({ draftVersion: `${char(0x202e)}${char(0x1b)}[31m` })],
  ])('refuses %s, and prints nothing of it unescaped', (_name, text) => {
    const read = readProposal(text);
    const said = read.ok ? 'accepted' : Object.values(read.finding).join(' ');
    expect(said).not.toBe('accepted');
    expect([char(0x202e), char(0x1b)].some((one) => said.includes(one))).toBe(false);
  });
});

describe('readStoredDraft', () => {
  const stored = { draftVersion: 1, ...DRAFT, baseHash: 'a'.repeat(64) };

  it('gives a draft as it was stored', () => {
    expect(readStoredDraft(JSON.stringify(stored))).toEqual({ ok: true, data: stored });
  });

  it.each([
    ['another version', { draftVersion: 2 }, 'draftVersion'],
    ['a key it does not know', { approved: true }, 'approved'],
    ['no hash', { baseHash: 'yes' }, 'baseHash'],
  ])('refuses %s', (_name, change, location) => {
    expect(readStoredDraft(JSON.stringify({ ...stored, ...change }))).toMatchObject({
      ok: false,
      finding: { location },
    });
  });
});

describe('goneFindings', () => {
  const finding = (id: string, file: string, line: number, problem = 'the same'): DoctorFinding => ({
    id,
    file,
    line,
    problem,
    severity: 'warn',
    why: '',
    fix: '',
    local: false,
  });
  const first = finding('MEM-01', 'CLAUDE.md', 5);
  const second = finding('MEM-01', 'CLAUDE.md', 9);

  it('gives nothing while the finding is still there, moved or worded with another number', () => {
    expect(goneFindings([first], [finding('MEM-01', 'CLAUDE.md', 7)])).toEqual([]);
    const [long, longer] = ['212 lines', '211 lines'].map((said) => finding('MEM-12', 'CLAUDE.md', 1, said));
    expect(goneFindings([long ?? first], [longer ?? first])).toEqual([]);
  });

  it('gives the right one of two alike', () => {
    expect(goneFindings([first, second], [second])).toEqual([first]);
    expect(goneFindings([first, second], [finding('MEM-01', 'CLAUDE.md', 8)])).toEqual([first]);
    expect(goneFindings([first, second], [first])).toEqual([second]);
  });

  it('never takes another check or another file for it', () => {
    const others = [finding('MEM-02', 'CLAUDE.md', 5), finding('MEM-01', 'AGENTS.md', 5)];
    expect(goneFindings([first], others)).toEqual([first]);
    expect(goneFindings(others, [first])).toEqual(others);
  });
});
