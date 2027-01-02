import { describe, expect, it } from 'vitest';
import { DELETE_ROWS, ROW_PROGRAMS } from '../src/hooks/runtime/bash/service-rules.js';

/** The row with each group and class, innermost first, as one letter, so that a `|` left over stands outside them. */
function outside(row: string): string {
  const inner = row.replace(/\\./g, 'x').replace(/\[[^\]]*\]/g, 'x');
  const shorter = inner.replace(/\([^()]*\)/g, 'x');
  return shorter === inner ? inner : outside(shorter);
}

// The guard builds the pattern of a row only where the text names one of the row's programs. That gives the same answer
// as building them all only while no row can match without its programs.
describe('each row of the deleting commands', () => {
  it.each(DELETE_ROWS)('cannot match without the programs it begins with: %s', (row) => {
    const programs = ROW_PROGRAMS.exec(row)?.[0] ?? '';
    expect(programs).not.toBe('');
    // The first look reads the names as they stand, so a `~` among them would be searched for as a sign.
    expect(programs).not.toContain('~');
    expect(() => [new RegExp(programs), new RegExp(row)]).not.toThrow();
    expect(new RegExp(`^${programs}$`).test('')).toBe(false);
    expect(row.slice(programs.length)).not.toMatch(/^[?*{|]/);
    expect(outside(row)).not.toContain('|');
  });

  it('is there', () => {
    expect(DELETE_ROWS.length).toBeGreaterThan(20);
    expect(outside('(a|b)~c|d')).toContain('|');
  });
});
