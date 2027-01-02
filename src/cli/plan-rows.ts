import type { Row } from './look/blocks.js';
import type { Role } from './look/theme.js';
import type { StyleFormat } from './output.js';
import type { Notice } from './update-report.js';

/** A number of files in words. */
export function countOf(files: number): string {
  return `${String(files)} ${files === 1 ? 'file' : 'files'}`;
}

function roleOf(style: StyleFormat): Role {
  if (style === 'red') return 'danger';
  return style === 'green' ? 'done' : 'look';
}

/** The rows a script gets under a plan, for a screen; the blocks escape and fold them. */
export function noticeRows(notices: readonly Notice[]): Row[] {
  return notices.map(([label, style, text]) => ({ label, role: roleOf(style), text }));
}
