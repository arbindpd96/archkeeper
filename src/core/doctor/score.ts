import type { Brand } from '../brand.js';
import type { DoctorFinding } from './finding.js';

/** The version of the weights, which goes up with any change that can give the same project another score. */
export const SCORE_VERSION = 1;

/** What an error or an unsafe text leaves of the points, and what any other warning leaves. */
const HEAVY = 0.8;
const LIGHT = 0.95;

/** The warnings that weigh as much as an error: a private file imported, a likely secret and hidden characters. */
export const UNSAFE: ReadonlySet<string> = new Set(['MEM-21', 'MEM-26', 'MEM-27']);

const NOT_CHECKED = 'MEM-19';
/** An AGENTS.md that nothing imports, and a CLAUDE.md that the settings leave out: doctor may have read them. */
const NOT_LOADED = ['MEM-09', 'MEM-25'];
/** Those, imports after an open fence, UTF-16 or a NUL byte, a file over 4 MiB, and a rule whose name is not `.md`. */
const LOST: ReadonlySet<string> = new Set([...NOT_LOADED, 'MEM-04', 'MEM-08', 'MEM-11', 'MEM-23']);

/** What the score is made of: the findings in the memory files that git shares. */
export interface ScoredMemory {
  readonly findings: readonly DoctorFinding[];
  /** Whether doctor read a memory file that loads at launch. */
  readonly isRead: boolean;
}

/** How healthy the memory files of a project are, as `--json` gives it. */
export interface MemoryScore {
  /** From 0 to 100, or null where no memory file that git shares loads at launch and can be read. */
  readonly value: number | null;
  /** Whether a part could not be checked, so that the score may be too high. */
  readonly partial: boolean;
}

/** The problem to fix first, and the score once it is gone. */
export interface NextFix {
  readonly finding: DoctorFinding;
  readonly value: number;
}

function isMemoryFinding({ id }: DoctorFinding): boolean {
  return id.startsWith('MEM-');
}

/** Whether Claude does not get a file, or the imports in it. MEM-01 without a line is a memory file that is a dead link. */
function isLost({ id, severity, line }: DoctorFinding): boolean {
  return severity !== 'info' && (LOST.has(id) || (id === 'MEM-01' && line === null));
}

/** Whether a finding means that doctor did not check a text, which may hold more problems. */
function hidesText(finding: DoctorFinding): boolean {
  const { id, local } = finding;
  return !local && (id === NOT_CHECKED || (!NOT_LOADED.includes(id) && isLost(finding)));
}

/** The share of the points a finding leaves: all of them for a note, a local finding and a check of the install. */
function shareLeft(finding: DoctorFinding): number {
  const { id, severity, local } = finding;
  if (local || severity === 'info' || !isMemoryFinding(finding)) return 1;
  return severity === 'error' || UNSAFE.has(id) || isLost(finding) ? HEAVY : LIGHT;
}

// Sorted, since a product of fractions can differ in its last digit with their order, and rounding could show it.
function valueOf(findings: readonly DoctorFinding[]): number {
  const shares = findings.map(shareLeft).sort((left, right) => left - right);
  return Math.round(shares.reduce((points, share) => points * share, 100));
}

/** The score of a project's memory files: 100, of which each problem takes a share of what is left. */
export function memoryScore({ findings, isRead }: ScoredMemory): MemoryScore {
  return { value: isRead ? valueOf(findings) : null, partial: findings.some(hidesText) };
}

/** What to fix first to raise the score: an error, else what weighs as much, else another warning. */
export function nextFix(findings: readonly DoctorFinding[]): NextFix | undefined {
  const counted = findings.filter((finding) => shareLeft(finding) < 1);
  const finding =
    counted.find(({ severity }) => severity === 'error') ??
    counted.find((one) => shareLeft(one) === HEAVY) ??
    counted[0];
  if (finding === undefined) return undefined;
  return { finding, value: valueOf(findings.filter((one) => one !== finding)) };
}

function badgeColour(value: number, partial: boolean): string {
  if (value >= 90 && !partial) return 'brightgreen';
  return value >= 60 ? 'yellow' : 'red';
}

// A shields.io address separates its parts with one dash, so a dash or an underscore in a text is written twice.
function badgePart(text: string): string {
  return encodeURIComponent(text.replaceAll('-', '--').replaceAll('_', '__'));
}

/**
 * The score as Markdown for a README: a static shields.io image, which only a reader's browser loads. It holds the
 * number and the kit's name, and nothing from the project. Undefined without a score.
 */
export function scoreBadge({ value, partial }: MemoryScore, { displayName }: Brand): string | undefined {
  if (value === null) return undefined;
  const label = `${displayName} doctor`;
  const message = `memory files ${String(value)}/100${partial ? ' (partial)' : ''}`;
  const address = [label, message, badgeColour(value, partial)].map(badgePart).join('-');
  // encodeURIComponent keeps parentheses, and one would end a Markdown link early.
  const safe = address.replaceAll('(', '%28').replaceAll(')', '%29');
  return `![${label}: ${message}](https://img.shields.io/badge/${safe})`;
}
