import type { Row } from './look/blocks.js';
import { shortened } from './look/lines.js';
import type { Role, Theme } from './look/theme.js';
import type { StyleFormat } from './output.js';
import type { Notice } from './update-report.js';

/** A number of files in words. */
export function countOf(files: number): string {
  return `${String(files)} ${files === 1 ? 'file' : 'files'}`;
}

const NAMED = 3;
const LONGEST_NAME = 40;

/** The first files by name, and how many more there are. */
export function someOf(theme: Theme, files: readonly string[]): string {
  const more = files.length - NAMED;
  const names = files.slice(0, NAMED).map((file) => shortened(theme, file, LONGEST_NAME));
  return more > 0 ? `${names.join(', ')} and ${countOf(more)} more` : names.join(', ');
}

function roleOf(style: StyleFormat): Role {
  if (style === 'red') return 'danger';
  return style === 'green' ? 'done' : 'look';
}

/** The rows a script gets under a plan, for a screen; the blocks escape and fold them. */
export function noticeRows(notices: readonly Notice[]): Row[] {
  return notices.map(([label, style, text]) => ({ label, role: roleOf(style), text }));
}
